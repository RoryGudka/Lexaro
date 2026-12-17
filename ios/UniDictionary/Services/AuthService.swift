import Foundation
import Observation

/// Errors from the Cognito Identity Provider API (or reaching it).
enum AuthError: Error, Equatable {
    case notConfigured
    case network
    case cognito(type: String, message: String?)
    case unexpected

    var cognitoType: String? {
        if case let .cognito(type, _) = self { return type }
        return nil
    }
}

extension AuthError {
    /// Localized copy for the error (Cognito's own messages are English).
    @MainActor
    var localizedMessage: String {
        switch self {
        case .notConfigured:
            return L("auth.error.notConfigured")
        case .network:
            return L("error.network")
        case .unexpected:
            return L("auth.error.generic")
        case let .cognito(type, _):
            switch type {
            case "NotAuthorizedException", "UserNotFoundException":
                return L("auth.error.incorrectCredentials")
            case "UserNotConfirmedException":
                return L("auth.error.notConfirmed")
            case "UsernameExistsException", "AliasExistsException":
                return L("auth.error.accountExists")
            case "InvalidPasswordException":
                return L("auth.error.passwordTooShort")
            case "CodeMismatchException":
                return L("auth.error.codeMismatch")
            case "ExpiredCodeException":
                return L("auth.error.codeExpired")
            case "LimitExceededException", "TooManyRequestsException", "TooManyFailedAttemptsException":
                return L("auth.error.tooManyAttempts")
            case "InvalidParameterException":
                return L("auth.error.invalidParameter")
            case "CodeDeliveryFailureException":
                return L("auth.error.codeDelivery")
            case "PasswordResetRequiredException":
                return L("auth.error.passwordResetRequired")
            default:
                return L("auth.error.generic")
            }
        }
    }
}

/// Cognito user-pool auth over the public Identity Provider HTTPS API (no SDK), spec section 3.
/// Tokens live in the Keychain; the access token is refreshed before it expires.
@MainActor
@Observable
final class AuthService {
    static let shared = AuthService()

    private(set) var isSignedIn = false
    private(set) var email: String?
    /// Cognito `sub` (a UUID); also the StoreKit appAccountToken.
    private(set) var userId: String?

    @ObservationIgnored private var accessToken: String?
    @ObservationIgnored private var idToken: String?
    @ObservationIgnored private var refreshToken: String?
    @ObservationIgnored private var expiresAt: Date?
    @ObservationIgnored private var refreshTask: Task<String, Error>?

    private enum Keys {
        static let access = "cognito.accessToken"
        static let id = "cognito.idToken"
        static let refresh = "cognito.refreshToken"
        static let expires = "cognito.expiresAt"
        static let email = "cognito.email"
        static let installMarker = "unidict.installed.v1"
    }

    private init() {
        // Keychain items survive reinstalling the app; start signed out on a fresh install.
        let defaults = UserDefaults.standard
        if !defaults.bool(forKey: Keys.installMarker) {
            clearStoredTokens()
            defaults.set(true, forKey: Keys.installMarker)
        }
        restore()
    }

    var enabled: Bool { AppConfig.authEnabled }

    private var endpoint: URL? {
        URL(string: "https://cognito-idp.\(AppConfig.cognitoRegion).amazonaws.com/")
    }

    // MARK: - Tokens for the API

    /// A valid access token (refreshed when it expires within two minutes), or nil when signed out.
    func validAccessToken() async -> String? {
        guard isSignedIn, let accessToken else { return nil }
        if let expiresAt, expiresAt.timeIntervalSinceNow > 120 {
            return accessToken
        }
        return await refreshedAccessToken()
    }

    /// Forces a refresh (after a 401). Nil when signed out or the session can't be renewed.
    func refreshedAccessToken() async -> String? {
        guard isSignedIn else { return nil }
        do {
            return try await refresh()
        } catch let error as AuthError {
            if error.cognitoType == "NotAuthorizedException" {
                // The refresh token expired or was revoked.
                signOut()
                return nil
            }
            return accessToken
        } catch {
            return accessToken
        }
    }

    // MARK: - Sign in / up

    func signIn(email rawEmail: String, password: String) async throws {
        let email = Self.normalize(rawEmail)
        let json = try await call("InitiateAuth", body: [
            "AuthFlow": "USER_PASSWORD_AUTH",
            "ClientId": AppConfig.cognitoClientId,
            "AuthParameters": ["USERNAME": email, "PASSWORD": password],
        ])
        if json["ChallengeName"] is String {
            // No MFA / new-password challenges are configured on this pool.
            throw AuthError.unexpected
        }
        try applyAuthenticationResult(json, email: email)
    }

    /// Returns true when the account needs an emailed confirmation code.
    func signUp(email rawEmail: String, password: String) async throws -> Bool {
        let email = Self.normalize(rawEmail)
        let json = try await call("SignUp", body: [
            "ClientId": AppConfig.cognitoClientId,
            "Username": email,
            "Password": password,
            "UserAttributes": [["Name": "email", "Value": email]],
        ])
        return (json["UserConfirmed"] as? Bool) != true
    }

    func confirmSignUp(email: String, code: String) async throws {
        _ = try await call("ConfirmSignUp", body: [
            "ClientId": AppConfig.cognitoClientId,
            "Username": Self.normalize(email),
            "ConfirmationCode": code.trimmingCharacters(in: .whitespacesAndNewlines),
        ])
    }

    func resendConfirmationCode(email: String) async throws {
        _ = try await call("ResendConfirmationCode", body: [
            "ClientId": AppConfig.cognitoClientId,
            "Username": Self.normalize(email),
        ])
    }

    func forgotPassword(email: String) async throws {
        _ = try await call("ForgotPassword", body: [
            "ClientId": AppConfig.cognitoClientId,
            "Username": Self.normalize(email),
        ])
    }

    func confirmForgotPassword(email: String, code: String, newPassword: String) async throws {
        _ = try await call("ConfirmForgotPassword", body: [
            "ClientId": AppConfig.cognitoClientId,
            "Username": Self.normalize(email),
            "ConfirmationCode": code.trimmingCharacters(in: .whitespacesAndNewlines),
            "Password": newPassword,
        ])
    }

    func signOut() {
        if let refreshToken {
            // Best effort: revoke the refresh token so it can't be reused.
            let clientId = AppConfig.cognitoClientId
            Task { [weak self] in
                _ = try? await self?.call("RevokeToken", body: ["Token": refreshToken, "ClientId": clientId])
            }
        }
        clearSession()
    }

    /// Deletes the Cognito user with the current access token, then clears the session.
    /// Call DELETE /v1/me on the API first (spec section 2).
    func deleteUser() async throws {
        guard let token = await validAccessToken() else { throw AuthError.unexpected }
        _ = try await call("DeleteUser", body: ["AccessToken": token])
        clearSession()
    }

    // MARK: - Internals

    private func refresh() async throws -> String {
        if let refreshTask {
            return try await refreshTask.value
        }
        let task = Task { () async throws -> String in
            try await self.performRefresh()
        }
        refreshTask = task
        defer { refreshTask = nil }
        return try await task.value
    }

    private func performRefresh() async throws -> String {
        guard let refreshToken else { throw AuthError.cognito(type: "NotAuthorizedException", message: nil) }
        let json = try await call("InitiateAuth", body: [
            "AuthFlow": "REFRESH_TOKEN_AUTH",
            "ClientId": AppConfig.cognitoClientId,
            "AuthParameters": ["REFRESH_TOKEN": refreshToken],
        ])
        try applyAuthenticationResult(json, email: email)
        guard let accessToken else { throw AuthError.unexpected }
        return accessToken
    }

    private func applyAuthenticationResult(_ json: [String: Any], email: String?) throws {
        guard let result = json["AuthenticationResult"] as? [String: Any],
              let access = result["AccessToken"] as? String
        else { throw AuthError.unexpected }
        let id = result["IdToken"] as? String
        let expiresIn = (result["ExpiresIn"] as? NSNumber)?.doubleValue ?? 3600

        accessToken = access
        if let id { idToken = id }
        // REFRESH_TOKEN_AUTH doesn't return a new refresh token; keep the old one.
        if let refresh = result["RefreshToken"] as? String { refreshToken = refresh }
        expiresAt = Date().addingTimeInterval(expiresIn)

        let claims = Self.claims(of: idToken ?? access)
        userId = claims["sub"] as? String ?? Self.claims(of: access)["sub"] as? String
        self.email = (claims["email"] as? String) ?? email ?? self.email
        isSignedIn = true
        persist()
    }

    private func persist() {
        if let accessToken { KeychainStore.set(Keys.access, value: accessToken) }
        if let idToken { KeychainStore.set(Keys.id, value: idToken) }
        if let refreshToken { KeychainStore.set(Keys.refresh, value: refreshToken) }
        if let expiresAt { KeychainStore.set(Keys.expires, value: String(expiresAt.timeIntervalSince1970)) }
        if let email { KeychainStore.set(Keys.email, value: email) }
    }

    private func restore() {
        accessToken = KeychainStore.get(Keys.access)
        idToken = KeychainStore.get(Keys.id)
        refreshToken = KeychainStore.get(Keys.refresh)
        email = KeychainStore.get(Keys.email)
        if let raw = KeychainStore.get(Keys.expires), let seconds = Double(raw) {
            expiresAt = Date(timeIntervalSince1970: seconds)
        }
        guard refreshToken != nil, let token = idToken ?? accessToken else { return }
        userId = Self.claims(of: token)["sub"] as? String
        isSignedIn = userId != nil && AppConfig.authEnabled
    }

    private func clearSession() {
        accessToken = nil
        idToken = nil
        refreshToken = nil
        expiresAt = nil
        email = nil
        userId = nil
        isSignedIn = false
        clearStoredTokens()
    }

    private func clearStoredTokens() {
        for key in [Keys.access, Keys.id, Keys.refresh, Keys.expires, Keys.email] {
            KeychainStore.remove(key)
        }
    }

    /// POSTs to the Cognito IdP API. Throws AuthError.
    private func call(_ action: String, body: [String: Any]) async throws -> [String: Any] {
        guard AppConfig.authEnabled, let endpoint else { throw AuthError.notConfigured }
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.timeoutInterval = 30
        request.setValue("application/x-amz-json-1.1", forHTTPHeaderField: "Content-Type")
        request.setValue("AWSCognitoIdentityProviderService.\(action)", forHTTPHeaderField: "X-Amz-Target")
        request.httpBody = try JSONSerialization.data(withJSONObject: body)

        let (data, response): (Data, URLResponse)
        do {
            (data, response) = try await URLSession.shared.data(for: request)
        } catch {
            throw AuthError.network
        }
        let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
        if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
            let rawType = (json["__type"] as? String) ?? "UnknownError"
            let type = rawType.components(separatedBy: "#").last ?? rawType
            throw AuthError.cognito(type: type, message: json["message"] as? String)
        }
        return json
    }

    private static func normalize(_ email: String) -> String {
        email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    /// Decodes a JWT's payload (no verification: the API verifies tokens).
    private static func claims(of jwt: String) -> [String: Any] {
        let parts = jwt.split(separator: ".")
        guard parts.count >= 2 else { return [:] }
        var base64 = String(parts[1])
            .replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
        while base64.count % 4 != 0 { base64.append("=") }
        guard let data = Data(base64Encoded: base64),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        else { return [:] }
        return json
    }
}
