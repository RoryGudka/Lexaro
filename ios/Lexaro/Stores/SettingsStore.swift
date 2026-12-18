import Foundation
import Observation
import SwiftUI

enum Appearance: String, CaseIterable, Identifiable, Sendable {
    case system
    case light
    case dark

    var id: String { rawValue }

    var colorScheme: ColorScheme? {
        switch self {
        case .system: return nil
        case .light: return .light
        case .dark: return .dark
        }
    }
}

/// The learner's languages, plan, usage and preferences. Port of the web's SettingsContext:
/// the profile is stored locally and, when signed in, synced with GET /v1/me + PUT /v1/profile.
/// Changing `profile.nativeLanguage` also switches the UI language (spec section 4).
@MainActor
@Observable
final class SettingsStore {
    private(set) var profile: Profile
    /// True once the learner has chosen what they're learning (here or on their account).
    private(set) var onboarded: Bool
    private(set) var usage: UsageResponse?
    /// Nil while signed out or before /v1/me has loaded.
    private(set) var entitlement: Entitlement?
    private(set) var plans: PlansResponse = .fallback
    private(set) var appearance: Appearance
    private let auth: AuthService
    private let localization: LocalizationManager

    private enum Keys {
        static let profile = "lexaro.profile.v1"
        static let onboarded = "lexaro.onboarded.v1"
        static let appearance = "lexaro.appearance.v1"
    }

    init(auth: AuthService, localization: LocalizationManager) {
        self.auth = auth
        self.localization = localization
        let defaults = UserDefaults.standard
        if let data = defaults.data(forKey: Keys.profile),
           let stored = try? JSONDecoder().decode(Profile.self, from: data),
           let valid = Self.validated(stored) {
            profile = valid
            onboarded = defaults.bool(forKey: Keys.onboarded)
        } else {
            // New learners are asked what they're learning; explanations (and the UI) default to
            // the device language, which reflects the per-app language in iOS Settings.
            let native = Languages.deviceLanguage() ?? "English"
            let target = native.lowercased() == "japanese" ? "English" : "Japanese"
            profile = Profile(nativeLanguage: native, targetLanguage: target)
            onboarded = false
        }
        let rawAppearance = defaults.string(forKey: Keys.appearance) ?? Appearance.system.rawValue
        appearance = Appearance(rawValue: rawAppearance) ?? .system
        localization.apply(languageName: profile.nativeLanguage)
    }

    func setAppearance(_ value: Appearance) {
        appearance = value
        UserDefaults.standard.set(value.rawValue, forKey: Keys.appearance)
    }

    /// Guest when signed out; otherwise the server's entitlement (free until it loads).
    var plan: Plan {
        guard auth.isSignedIn else { return .guest }
        return entitlement?.plan ?? usage?.plan ?? .free
    }

    var isPro: Bool { plan == .pro }

    // MARK: - Languages

    /// Saves both languages and finishes onboarding.
    func completeOnboarding(nativeLanguage: String, targetLanguage: String) {
        save(Profile(nativeLanguage: nativeLanguage, targetLanguage: targetLanguage), markOnboarded: true)
    }

    /// Changes the explanations language before onboarding is finished (switches the UI live).
    func previewNativeLanguage(_ language: String) {
        var next = profile
        next.nativeLanguage = language
        if next.targetLanguage.lowercased() == language.lowercased() {
            next.targetLanguage = profile.nativeLanguage
        }
        save(next, markOnboarded: false)
    }

    /// Sets one side of the pair; picking the other side's language swaps instead.
    func setTargetLanguage(_ language: String) {
        if language.lowercased() == profile.nativeLanguage.lowercased() {
            swapLanguages()
        } else {
            save(Profile(nativeLanguage: profile.nativeLanguage, targetLanguage: language), markOnboarded: true)
        }
    }

    func setNativeLanguage(_ language: String) {
        if language.lowercased() == profile.targetLanguage.lowercased() {
            swapLanguages()
        } else {
            save(Profile(nativeLanguage: language, targetLanguage: profile.targetLanguage), markOnboarded: true)
        }
    }

    func swapLanguages() {
        save(Profile(nativeLanguage: profile.targetLanguage, targetLanguage: profile.nativeLanguage), markOnboarded: true)
    }

    private func save(_ next: Profile, markOnboarded: Bool) {
        guard let valid = Self.validated(next) else { return }
        applyLocally(valid, onboarded: markOnboarded || onboarded)
        guard markOnboarded || onboarded, auth.isSignedIn else { return }
        Task { [weak self] in
            await self?.pushProfile(valid)
        }
    }

    private func applyLocally(_ next: Profile, onboarded nextOnboarded: Bool) {
        profile = next
        onboarded = nextOnboarded
        let defaults = UserDefaults.standard
        if let data = try? JSONEncoder().encode(next) {
            defaults.set(data, forKey: Keys.profile)
        }
        defaults.set(nextOnboarded, forKey: Keys.onboarded)
        localization.apply(languageName: next.nativeLanguage)
    }

    private func pushProfile(_ profile: Profile) async {
        do {
            let _: ProfileResponse = try await APIClient.shared.put("/v1/profile", body: profile)
        } catch {
            // Best effort, like the web: the local copy stays authoritative on this device.
        }
    }

    // MARK: - Account sync

    /// On sign-in: adopt the account's languages, or seed the account with the local ones.
    func handleSignIn() async {
        do {
            let me: MeResponse = try await APIClient.shared.get("/v1/me")
            entitlement = me.entitlement
            if let remote = me.profile.flatMap(Self.validated) {
                applyLocally(remote, onboarded: true)
            } else if onboarded {
                await pushProfile(profile)
            }
        } catch {
            // Keep local settings; usage below still reflects the signed-in plan.
        }
        await refreshUsage()
    }

    func handleSignOut() async {
        entitlement = nil
        await refreshUsage()
    }

    /// Re-reads the entitlement and usage (after a purchase, restore or returning to the app).
    func refreshAccount() async {
        if auth.isSignedIn {
            if let me: MeResponse = try? await APIClient.shared.get("/v1/me") {
                entitlement = me.entitlement
            }
        }
        await refreshUsage()
    }

    /// After web checkout: polls GET /v1/me for up to `timeout` seconds, since Stripe's webhook
    /// can arrive a moment after the browser returns. True once the account is Pro.
    func waitForPro(timeout: TimeInterval = 20) async -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while true {
            if auth.isSignedIn, let me: MeResponse = try? await APIClient.shared.get("/v1/me") {
                entitlement = me.entitlement
            }
            if isPro {
                await refreshUsage()
                return true
            }
            if Date() >= deadline || Task.isCancelled { return false }
            try? await Task.sleep(for: .seconds(1))
        }
    }

    /// Stripe Checkout for web subscriptions, opened in Safari.
    func createCheckoutURL(interval: String) async throws -> URL {
        let response: CheckoutResponse = try await APIClient.shared.post(
            "/v1/billing/checkout", body: CheckoutRequest(interval: interval)
        )
        guard let raw = response.url, let url = URL(string: raw) else {
            throw APIError(status: 200, code: .internalError, message: "Unexpected response from the service.")
        }
        return url
    }

    /// Stripe's customer portal, for subscriptions bought through web checkout.
    func createPortalURL() async throws -> URL {
        let response: PortalResponse = try await APIClient.shared.post("/v1/billing/portal", body: PortalRequest(returnUrl: nil))
        guard let url = URL(string: response.url) else {
            throw APIError(status: 200, code: .internalError, message: "Unexpected response from the service.")
        }
        return url
    }

    func refreshUsage() async {
        do {
            usage = try await APIClient.shared.get("/v1/usage", as: UsageResponse.self)
        } catch {
            // Keep the last known usage on failure.
        }
    }

    func loadPlans() async {
        if let loaded: PlansResponse = try? await APIClient.shared.get("/v1/plans") {
            plans = loaded
        }
    }

    /// Deletes the account: our stored data first (DELETE /v1/me), then the Cognito user.
    func deleteAccount() async throws {
        try await APIClient.shared.delete("/v1/me")
        try await auth.deleteUser()
        entitlement = nil
        await refreshUsage()
    }

    private static func validated(_ profile: Profile) -> Profile? {
        let native = String(profile.nativeLanguage.trimmingCharacters(in: .whitespacesAndNewlines).prefix(Languages.maxNameLength))
        let target = String(profile.targetLanguage.trimmingCharacters(in: .whitespacesAndNewlines).prefix(Languages.maxNameLength))
        guard !native.isEmpty, !target.isEmpty else { return nil }
        return Profile(nativeLanguage: native, targetLanguage: target)
    }
}
