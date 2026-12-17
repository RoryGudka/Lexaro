import SwiftUI
import UIKit

/// Email + password accounts with emailed codes: sign in, create account, confirm, forgot and
/// reset password. Port of the web's AuthFlow. Dismisses itself once signed in.
struct AuthView: View {
    private enum Mode: Equatable {
        case signIn
        case signUp
        case confirm
        case forgot
        case reset
    }

    private enum Field: Hashable {
        case email
        case password
        case code
        case newPassword
    }

    @Environment(AuthService.self) private var auth
    @Environment(SettingsStore.self) private var settings
    @Environment(\.dismiss) private var dismiss
    @ScaledMetric(relativeTo: .largeTitle) private var titleSize: CGFloat = 32

    @State private var mode: Mode = .signIn
    @State private var email = ""
    @State private var password = ""
    @State private var code = ""
    @State private var newPassword = ""
    @State private var busy = false
    @State private var errorMessage: String?
    @State private var infoMessage: String?
    /// Password to sign in with once an unconfirmed account is confirmed.
    @State private var pendingPassword: String?
    @FocusState private var focus: Field?

    private static let minPasswordLength = 8

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    Text(InlineMarkdown.accented(title, color: Theme.accent))
                        .font(.system(size: titleSize, weight: .medium, design: .serif))
                        .foregroundStyle(Theme.ink)
                        .accessibilityAddTraits(.isHeader)
                    if let subtitle {
                        Text(subtitle)
                            .font(.body)
                            .foregroundStyle(Theme.inkSecondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }

                    if !auth.enabled {
                        notice(L("auth.error.notConfigured"), isError: true)
                    }
                    if let infoMessage {
                        notice(infoMessage, isError: false)
                    }
                    if let errorMessage {
                        notice(errorMessage, isError: true)
                    }

                    fields

                    Button {
                        Task { await submit() }
                    } label: {
                        HStack(spacing: 8) {
                            if busy { ProgressView().tint(Theme.accentContrast) }
                            Text(submitTitle)
                        }
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(!canSubmit || busy || !auth.enabled)
                    .padding(.top, 4)

                    secondaryActions
                }
                .padding(.top, 16)
                .padding(.bottom, 32)
                .readableWidth(460)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Theme.paper.ignoresSafeArea())
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L("common.cancel")) { dismiss() }
                }
                ToolbarItem(placement: .topBarLeading) {
                    if mode != .signIn && mode != .signUp {
                        Button {
                            switchMode(.signIn)
                        } label: {
                            Label(L("common.back"), systemImage: "chevron.backward")
                        }
                    }
                }
            }
            .onChange(of: auth.isSignedIn) { _, signedIn in
                if signedIn { dismiss() }
            }
        }
    }

    // MARK: - Pieces

    private var title: String {
        switch mode {
        case .signIn: return L("auth.signIn.title")
        case .signUp: return L("auth.signUp.title")
        case .confirm: return L("auth.confirm.title")
        case .forgot: return L("auth.forgot.title")
        case .reset: return L("auth.reset.title")
        }
    }

    private var subtitle: String? {
        switch mode {
        case .signIn: return L("auth.signIn.subtitle", settings.plans.free.dailySearches)
        case .signUp: return L("auth.signUp.subtitle")
        case .confirm: return L("auth.confirm.subtitle", email)
        case .forgot: return L("auth.forgot.subtitle")
        case .reset: return L("auth.reset.subtitle", email)
        }
    }

    private var submitTitle: String {
        switch mode {
        case .signIn: return L("auth.signIn.submit")
        case .signUp: return L("auth.signUp.submit")
        case .confirm: return L("auth.confirm.submit")
        case .forgot: return L("auth.forgot.submit")
        case .reset: return L("auth.reset.submit")
        }
    }

    private var emailValid: Bool {
        let trimmed = email.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let at = trimmed.firstIndex(of: "@") else { return false }
        return at != trimmed.startIndex && trimmed[trimmed.index(after: at)...].contains(".")
    }

    private var codeValid: Bool {
        code.trimmingCharacters(in: .whitespacesAndNewlines).count >= 6
    }

    private var canSubmit: Bool {
        switch mode {
        case .signIn: return emailValid && !password.isEmpty
        case .signUp: return emailValid && password.count >= Self.minPasswordLength
        case .confirm: return codeValid
        case .forgot: return emailValid
        case .reset: return codeValid && newPassword.count >= Self.minPasswordLength
        }
    }

    @ViewBuilder
    private var fields: some View {
        VStack(spacing: 12) {
            if mode == .signIn || mode == .signUp || mode == .forgot {
                TextField(L("auth.email"), text: $email)
                    .modifier(AuthFieldStyle())
                    .textContentType(UITextContentType.username)
                    .keyboardType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .focused($focus, equals: .email)
                    .submitLabel(mode == .forgot ? .send : .next)
                    .onSubmit {
                        if mode == .forgot { Task { await submit() } } else { focus = .password }
                    }
            }
            if mode == .signIn || mode == .signUp {
                SecureField(L("auth.password"), text: $password)
                    .modifier(AuthFieldStyle())
                    .textContentType(mode == .signIn ? UITextContentType.password : UITextContentType.newPassword)
                    .focused($focus, equals: .password)
                    .submitLabel(.go)
                    .onSubmit { Task { await submit() } }
                if mode == .signUp {
                    Text(L("auth.passwordHint"))
                        .font(.footnote)
                        .foregroundStyle(Theme.inkSecondary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            if mode == .confirm || mode == .reset {
                TextField(L("auth.code"), text: $code)
                    .modifier(AuthFieldStyle())
                    .textContentType(UITextContentType.oneTimeCode)
                    .keyboardType(.numberPad)
                    .focused($focus, equals: .code)
            }
            if mode == .reset {
                SecureField(L("auth.newPassword"), text: $newPassword)
                    .modifier(AuthFieldStyle())
                    .textContentType(UITextContentType.newPassword)
                    .focused($focus, equals: .newPassword)
                    .submitLabel(.go)
                    .onSubmit { Task { await submit() } }
            }
        }
    }

    @ViewBuilder
    private var secondaryActions: some View {
        VStack(spacing: 14) {
            switch mode {
            case .signIn:
                Button(L("auth.forgotPassword")) { switchMode(.forgot) }
                HStack(spacing: 4) {
                    Text(L("auth.noAccount"))
                        .foregroundStyle(Theme.inkSecondary)
                    Button(L("auth.createAccount")) { switchMode(.signUp) }
                }
            case .signUp:
                HStack(spacing: 4) {
                    Text(L("auth.haveAccount"))
                        .foregroundStyle(Theme.inkSecondary)
                    Button(L("auth.signIn.submit")) { switchMode(.signIn) }
                }
            case .confirm, .reset:
                Button(L("auth.resendCode")) { Task { await resend() } }
                    .disabled(busy)
            case .forgot:
                Button(L("auth.backToSignIn")) { switchMode(.signIn) }
            }
        }
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(Theme.accent)
        .frame(maxWidth: .infinity)
    }

    private func notice(_ text: String, isError: Bool) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: isError ? "exclamationmark.circle" : "envelope")
                .foregroundStyle(isError ? Theme.warm : Theme.accent)
                .accessibilityHidden(true)
            Text(text)
                .font(.callout)
                .foregroundStyle(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .strokeBorder(isError ? Theme.warm.opacity(0.5) : Theme.hairline, lineWidth: 1)
        )
        .accessibilityElement(children: .combine)
    }

    // MARK: - Actions

    private func switchMode(_ next: Mode, info: String? = nil) {
        mode = next
        errorMessage = nil
        infoMessage = info
        code = ""
        newPassword = ""
    }

    private func submit() async {
        guard canSubmit, !busy else { return }
        busy = true
        errorMessage = nil
        defer { busy = false }
        do {
            switch mode {
            case .signIn:
                do {
                    try await auth.signIn(email: email, password: password)
                } catch let error as AuthError where error.cognitoType == "UserNotConfirmedException" {
                    try await auth.resendConfirmationCode(email: email)
                    pendingPassword = password
                    switchMode(.confirm, info: L("auth.info.notConfirmed"))
                } catch let error as AuthError where error.cognitoType == "PasswordResetRequiredException" {
                    try await auth.forgotPassword(email: email)
                    switchMode(.reset, info: L("auth.info.resetRequired"))
                }
            case .signUp:
                let needsConfirmation = try await auth.signUp(email: email, password: password)
                if needsConfirmation {
                    pendingPassword = password
                    switchMode(.confirm)
                } else {
                    try await auth.signIn(email: email, password: password)
                }
            case .confirm:
                try await auth.confirmSignUp(email: email, code: code)
                if let pendingPassword {
                    try await auth.signIn(email: email, password: pendingPassword)
                    self.pendingPassword = nil
                } else {
                    password = ""
                    switchMode(.signIn, info: L("auth.info.confirmed"))
                }
            case .forgot:
                try await auth.forgotPassword(email: email)
                switchMode(.reset)
            case .reset:
                try await auth.confirmForgotPassword(email: email, code: code, newPassword: newPassword)
                try await auth.signIn(email: email, password: newPassword)
            }
        } catch let error as AuthError {
            errorMessage = error.localizedMessage
        } catch {
            errorMessage = L("auth.error.generic")
        }
    }

    private func resend() async {
        busy = true
        errorMessage = nil
        defer { busy = false }
        do {
            if mode == .reset {
                try await auth.forgotPassword(email: email)
            } else {
                try await auth.resendConfirmationCode(email: email)
            }
            infoMessage = L("auth.info.codeSent")
        } catch let error as AuthError {
            errorMessage = error.localizedMessage
        } catch {
            errorMessage = L("auth.error.generic")
        }
    }
}

private struct AuthFieldStyle: ViewModifier {
    func body(content: Content) -> some View {
        content
            .font(.body)
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Theme.hairline, lineWidth: 1))
    }
}
