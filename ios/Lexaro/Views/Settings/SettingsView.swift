import SwiftUI

/// Account, plan and usage, languages, appearance and about.
struct SettingsView: View {
    @Environment(SettingsStore.self) private var settings
    @Environment(AuthService.self) private var auth
    @Environment(StoreManager.self) private var store
    @Environment(LocalizationManager.self) private var localization
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL

    @State private var showAuth = false
    @State private var showPaywall = false
    @State private var confirmingSignOut = false
    @State private var confirmingDelete = false
    @State private var deleting = false
    @State private var errorMessage: String?
    @State private var openingPortal = false

    var body: some View {
        let locale = localization.locale
        let profile = settings.profile

        NavigationStack {
            List {
                accountSection
                planSection(locale: locale)

                Section {
                    NavigationLink {
                        LanguagePickerView(title: L("languages.learning.title"), current: profile.targetLanguage) { language in
                            settings.setTargetLanguage(language)
                        }
                    } label: {
                        LanguageRow(label: L("languages.learning"), language: profile.targetLanguage)
                    }
                    NavigationLink {
                        LanguagePickerView(title: L("languages.native.title"), current: profile.nativeLanguage) { language in
                            settings.setNativeLanguage(language)
                        }
                    } label: {
                        LanguageRow(label: L("languages.native"), language: profile.nativeLanguage)
                    }
                    Button {
                        settings.swapLanguages()
                    } label: {
                        Label(L("languages.swap"), systemImage: "arrow.up.arrow.down")
                    }
                } header: {
                    Text(L("languages.title"))
                } footer: {
                    Text(L("languages.native.footer"))
                }

                Section {
                    Picker(L("settings.appearance"), selection: Binding(
                        get: { settings.appearance },
                        set: { settings.setAppearance($0) }
                    )) {
                        Text(L("settings.appearance.system")).tag(Appearance.system)
                        Text(L("settings.appearance.light")).tag(Appearance.light)
                        Text(L("settings.appearance.dark")).tag(Appearance.dark)
                    }
                } header: {
                    Text(L("settings.display"))
                }

                Section {
                    Link(destination: AppConfig.privacyPolicyURL) {
                        Label(L("legal.privacy"), systemImage: "hand.raised")
                    }
                    Link(destination: AppConfig.termsOfUseURL) {
                        Label(L("legal.terms"), systemImage: "doc.text")
                    }
                    Link(destination: AppConfig.supportURL) {
                        Label(L("settings.website"), systemImage: "globe")
                    }
                    HStack {
                        Text(L("settings.version"))
                        Spacer()
                        Text(verbatim: AppConfig.appVersion)
                            .foregroundStyle(Theme.inkSecondary)
                    }
                    .accessibilityElement(children: .combine)
                } header: {
                    Text(L("settings.about"))
                } footer: {
                    Text(L("settings.poweredBy"))
                }

                if AppConfig.canSwitchEnvironment {
                    TesterEnvironmentSection()
                }

                if auth.isSignedIn {
                    Section {
                        Button(role: .destructive) {
                            confirmingDelete = true
                        } label: {
                            HStack {
                                Text(L("account.delete"))
                                if deleting {
                                    Spacer()
                                    ProgressView()
                                }
                            }
                        }
                        .disabled(deleting)
                    } footer: {
                        Text(!settings.isPro ? L("account.delete.footer")
                             : settings.entitlement?.isStripe == true ? L("account.delete.footerProStripe")
                             : L("account.delete.footerPro"))
                    }
                }
            }
            .navigationTitle(L("settings.title"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button(L("common.done")) { dismiss() }
                }
            }
            .refreshable {
                await settings.refreshAccount()
            }
            .task {
                await settings.refreshAccount()
            }
            .sheet(isPresented: $showAuth) {
                AuthView().appEnvironment()
            }
            .sheet(isPresented: $showPaywall) {
                PaywallView().appEnvironment()
            }
            .confirmationDialog(L("account.signOut.confirm"), isPresented: $confirmingSignOut, titleVisibility: .visible) {
                Button(L("account.signOut"), role: .destructive) { auth.signOut() }
                Button(L("common.cancel"), role: .cancel) {}
            }
            .confirmationDialog(L("account.delete.confirmTitle"), isPresented: $confirmingDelete, titleVisibility: .visible) {
                Button(L("account.delete.confirm"), role: .destructive) {
                    Task { await deleteAccount() }
                }
                Button(L("common.cancel"), role: .cancel) {}
            } message: {
                Text(L("account.delete.confirmMessage"))
            }
            .alert(L("common.error"), isPresented: Binding(
                get: { errorMessage != nil },
                set: { if !$0 { errorMessage = nil } }
            )) {
                Button(L("common.ok"), role: .cancel) { errorMessage = nil }
            } message: {
                Text(errorMessage ?? "")
            }
        }
    }

    @ViewBuilder
    private var accountSection: some View {
        if auth.enabled {
            Section {
                if auth.isSignedIn {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(L("account.signedInAs"))
                            .font(.caption)
                            .foregroundStyle(Theme.inkSecondary)
                        Text(auth.email ?? "")
                            .font(.body.weight(.semibold))
                            .foregroundStyle(Theme.ink)
                            .lineLimit(1)
                            .truncationMode(.middle)
                    }
                    .accessibilityElement(children: .combine)
                    Button(L("account.signOut")) { confirmingSignOut = true }
                } else {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(L("account.signedOut.title"))
                            .font(.headline)
                        Text(L("account.signedOut.body", settings.plans.free.dailySearches))
                            .font(.subheadline)
                            .foregroundStyle(Theme.inkSecondary)
                    }
                    .padding(.vertical, 4)
                    Button(L("account.signInOrCreate")) { showAuth = true }
                        .fontWeight(.semibold)
                }
            } header: {
                Text(L("account.title"))
            }
        }
    }

    @ViewBuilder
    private func planSection(locale: Locale) -> some View {
        Section {
            HStack {
                Text(L("plan.current"))
                Spacer()
                PlanBadge(plan: settings.plan)
            }

            if let usage = settings.usage {
                if let daily = usage.daily {
                    UsageMeter(title: L("usage.today"), window: daily, locale: locale, perDay: true)
                } else {
                    UsageMeter(
                        title: L("usage.today"),
                        fraction: usage.usedFraction,
                        approx: nil,
                        resets: ISODate.parse(usage.resetsAt),
                        locale: locale,
                        perDay: true
                    )
                }
                if let monthly = usage.monthly {
                    UsageMeter(title: L("usage.month"), window: monthly, locale: locale, perDay: false)
                }
            }

            if settings.isPro {
                if let entitlement = settings.entitlement, let expires = entitlement.expiresDate {
                    Text(entitlement.willRenew == false
                         ? L("plan.pro.endsOn", expires.formatted(Date.FormatStyle(date: .long, time: .omitted).locale(locale)))
                         : L("plan.pro.renewsOn", expires.formatted(Date.FormatStyle(date: .long, time: .omitted).locale(locale))))
                        .font(.footnote)
                        .foregroundStyle(Theme.inkSecondary)
                }
                Button(L("paywall.manage")) {
                    Task { await manageSubscription() }
                }
                .disabled(openingPortal)
            } else {
                Button {
                    showPaywall = true
                } label: {
                    Label(L("plan.upgrade"), systemImage: "sparkles")
                        .fontWeight(.semibold)
                }
            }
        } header: {
            Text(L("plan.title"))
        }
    }

    /// Stripe subscriptions are managed in Stripe's customer portal; App Store ones in Apple's sheet.
    private func manageSubscription() async {
        guard settings.entitlement?.isStripe == true else {
            await store.showManageSubscriptions()
            return
        }
        openingPortal = true
        defer { openingPortal = false }
        do {
            let url = try await settings.createPortalURL()
            openURL(url)
        } catch {
            errorMessage = L("paywall.web.portalFailed")
        }
    }

    private func deleteAccount() async {
        deleting = true
        defer { deleting = false }
        do {
            try await settings.deleteAccount()
        } catch let error as APIError {
            errorMessage = error.localizedMessage
        } catch let error as AuthError {
            errorMessage = error.localizedMessage
        } catch {
            errorMessage = L("auth.error.generic")
        }
    }
}

struct PlanBadge: View {
    let plan: Plan

    var body: some View {
        Text(name)
            .font(.caption.weight(.semibold))
            .foregroundStyle(plan == .pro ? Theme.accentContrast : Theme.ink)
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .background(Capsule().fill(plan == .pro ? Theme.accent : Theme.hover))
    }

    private var name: String {
        switch plan {
        case .guest: return L("plan.guest")
        case .free: return L("plan.free")
        case .pro: return L("plan.pro")
        }
    }
}

/// "Today: 40% used · resets in 5 hours" with a progress bar.
struct UsageMeter: View {
    let title: String
    let fraction: Double
    let approx: Int?
    let resets: Date?
    let locale: Locale
    let perDay: Bool

    init(title: String, window: UsageWindow, locale: Locale, perDay: Bool) {
        self.init(
            title: title,
            fraction: window.usedFraction,
            approx: window.approxSearches,
            resets: window.resetsDate,
            locale: locale,
            perDay: perDay
        )
    }

    init(title: String, fraction: Double, approx: Int?, resets: Date?, locale: Locale, perDay: Bool) {
        self.title = title
        self.fraction = fraction
        self.approx = approx
        self.resets = resets
        self.locale = locale
        self.perDay = perDay
    }

    var body: some View {
        let clamped = min(max(fraction, 0), 1)
        let percent = clamped.formatted(.percent.precision(.fractionLength(0)).locale(locale))
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(title)
                    .font(.subheadline.weight(.semibold))
                Spacer()
                Text(L("usage.used", percent))
                    .font(.subheadline)
                    .foregroundStyle(Theme.inkSecondary)
                    .monospacedDigit()
            }
            ProgressView(value: clamped)
                .tint(clamped >= 0.9 ? Theme.warm : Theme.accent)
            HStack {
                if let approx, approx > 0 {
                    Text(perDay ? L("usage.approxDaily", approx) : L("usage.approxMonthly", approx))
                }
                Spacer()
                if let resets {
                    Text(L("usage.resets", LimitUpsellCard.relative(resets, locale: locale)))
                }
            }
            .font(.caption)
            .foregroundStyle(Theme.inkSecondary)
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }
}

/// TestFlight / App Review / Xcode builds only: which backend to use. English only on purpose;
/// App Store users never see it. Applies on the next launch (tokens are kept per environment).
private struct TesterEnvironmentSection: View {
    @State private var selection = AppConfig.selectedEnvironment

    var body: some View {
        Section {
            Picker(selection: $selection) {
                ForEach(BackendEnvironment.allCases) { environment in
                    Text(verbatim: environment.displayName).tag(environment)
                }
            } label: {
                Text(verbatim: "Backend")
            }
            .onChange(of: selection) { _, newValue in
                AppConfig.selectedEnvironment = newValue
            }
        } header: {
            Text(verbatim: "Testing")
        } footer: {
            if selection != AppConfig.environment {
                Text(verbatim: "Close the app from the app switcher and reopen it to use \(selection.displayName).")
            } else {
                Text(verbatim: "Using \(AppConfig.environment.displayName). App Store installs always use Production.")
            }
        }
    }
}
