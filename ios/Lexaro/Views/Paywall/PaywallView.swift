import StoreKit
import SwiftUI

/// Lexaro Pro paywall: plan cards, Free vs Pro comparison from GET /v1/plans, restore, manage,
/// legal links and the auto-renewal disclosure App Review needs. Purchasing requires an
/// account; signed-out users sign in first and the purchase continues.
///
/// On the US App Store (where apps may link out to web purchases) the main option is Stripe
/// Checkout at the web price, opened in Safari, with In-App Purchase offered underneath. The
/// checkout return page sends people back through lexaro://checkout-success, and the paywall
/// also re-checks whenever the app becomes active, polling briefly because Stripe's webhook can
/// land a moment after the browser returns. Everywhere else it's In-App Purchase only.
struct PaywallView: View {
    @Environment(StoreManager.self) private var store
    @Environment(SettingsStore.self) private var settings
    @Environment(AuthService.self) private var auth
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.horizontalSizeClass) private var sizeClass
    @ScaledMetric(relativeTo: .largeTitle) private var titleSize: CGFloat = 34

    @State private var interval: BillingInterval = .year
    @State private var showAuth = false
    @State private var pendingRoute: PurchaseRoute?
    @State private var message: PaywallMessage?
    @State private var usStorefront = false
    /// Set while a Stripe Checkout page is open in Safari.
    @State private var webCheckoutURL: URL?
    @State private var openingWeb = false
    @State private var confirmingWeb = false
    @State private var openingPortal = false

    private enum BillingInterval: String {
        case year
        case month
    }

    private enum PurchaseRoute {
        case apple
        case web
    }

    private struct PaywallMessage: Identifiable, Equatable {
        let id = UUID()
        let title: String
        let body: String
        let closesPaywall: Bool
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 24) {
                    header
                    if settings.isPro {
                        proStatus
                    } else {
                        plansSection
                    }
                    comparison
                    footerLinks
                    disclosure
                }
                .padding(.top, 8)
                .padding(.bottom, 32)
                .readableWidth(560)
            }
            .background(Theme.paper.ignoresSafeArea())
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button {
                        dismiss()
                    } label: {
                        Image(systemName: "xmark")
                    }
                    .accessibilityLabel(L("common.close"))
                }
            }
            .task {
                usStorefront = await Self.isUSStorefront()
                await store.loadProducts()
                await settings.loadPlans()
                if store.yearly == nil, store.monthly != nil, !offersWebCheckout {
                    interval = .month
                }
            }
            .sheet(isPresented: $showAuth, onDismiss: {
                if !auth.isSignedIn { pendingRoute = nil }
            }) {
                AuthView().appEnvironment()
            }
            .onChange(of: auth.isSignedIn) { _, signedIn in
                guard signedIn, let route = pendingRoute else { return }
                pendingRoute = nil
                showAuth = false
                Task { await continuePurchase(route) }
            }
            .onReceive(NotificationCenter.default.publisher(for: .checkoutReturned)) { note in
                guard webCheckoutURL != nil, !confirmingWeb else { return }
                if (note.object as? Bool) == false {
                    webCheckoutURL = nil
                } else {
                    Task { await confirmWebCheckout(reportSlow: true) }
                }
            }
            .onChange(of: scenePhase) { _, phase in
                // Fallback for when the return page's redirect doesn't reach the app.
                guard phase == .active, webCheckoutURL != nil, !confirmingWeb else { return }
                Task { await confirmWebCheckout(reportSlow: false) }
            }
            .alert(
                message?.title ?? "",
                isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } }),
                presenting: message
            ) { item in
                Button(L("common.ok"), role: .cancel) {
                    message = nil
                    if item.closesPaywall { dismiss() }
                }
            } message: { item in
                Text(item.body)
            }
        }
    }

    // MARK: - Sections

    private var header: some View {
        VStack(spacing: 10) {
            Image(systemName: "sparkles")
                .font(.largeTitle)
                .foregroundStyle(Theme.accent)
                .accessibilityHidden(true)
            Text(InlineMarkdown.accented(L("paywall.title"), color: Theme.accent))
                .font(.system(size: titleSize, weight: .medium, design: .serif))
                .multilineTextAlignment(.center)
                .foregroundStyle(Theme.ink)
                .accessibilityAddTraits(.isHeader)
            Text(L("paywall.subtitle"))
                .font(.body)
                .foregroundStyle(Theme.inkSecondary)
                .multilineTextAlignment(.center)
        }
        .padding(.top, 8)
    }

    private var proStatus: some View {
        VStack(spacing: 12) {
            Label(L("paywall.youArePro"), systemImage: "checkmark.seal.fill")
                .font(.headline)
                .foregroundStyle(Theme.accent)
            Button {
                Task { await manageTapped() }
            } label: {
                HStack(spacing: 8) {
                    if openingPortal { ProgressView() }
                    Text(L("paywall.manage"))
                }
            }
            .buttonStyle(SecondaryButtonStyle())
            .disabled(openingPortal)
            if settings.entitlement?.isStripe == true {
                Text(L("paywall.web.billedByStripe"))
                    .font(.footnote)
                    .foregroundStyle(Theme.inkSecondary)
                    .multilineTextAlignment(.center)
            }
        }
        .card(padding: 20)
    }

    // MARK: Web checkout (US storefront)

    private var offersWebCheckout: Bool { usStorefront && settings.plans.web != nil }

    @ViewBuilder
    private var webPlansSection: some View {
        if let web = settings.plans.web {
            let locale = LocalizationManager.shared.locale
            let saving = WebPrice.savingsPercent(web)
            VStack(spacing: 12) {
                PlanCard(
                    title: L("paywall.yearly"),
                    priceLine: L("paywall.perYear", WebPrice.format(web.yearly, locale: locale)),
                    detail: L("paywall.perMonthEquivalent", WebPrice.format(web.yearly, dividedBy: 12, locale: locale)),
                    badge: saving > 0 ? L("paywall.save", saving) : nil,
                    trial: web.yearlyTrialDays > 0 ? L("paywall.trialDays", web.yearlyTrialDays) : nil,
                    selected: interval == .year
                ) { interval = .year }
                PlanCard(
                    title: L("paywall.monthly"),
                    priceLine: L("paywall.perMonth", WebPrice.format(web.monthly, locale: locale)),
                    detail: nil,
                    badge: nil,
                    trial: nil,
                    selected: interval == .month
                ) { interval = .month }

                if let url = webCheckoutURL {
                    webWaiting(url)
                } else {
                    Button {
                        webSubscribeTapped()
                    } label: {
                        HStack(spacing: 8) {
                            if openingWeb { ProgressView().tint(Theme.accentContrast) }
                            Text(webCTATitle(web))
                        }
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(openingWeb || store.purchasingProductID != nil)
                    .padding(.top, 4)

                    Text(webBillingSummary(web, locale: locale))
                        .font(.footnote)
                        .foregroundStyle(Theme.inkSecondary)
                        .multilineTextAlignment(.center)

                    if let product = selectedProduct {
                        Button {
                            subscribeTapped()
                        } label: {
                            HStack(spacing: 8) {
                                if store.purchasingProductID != nil { ProgressView() }
                                Text(L("paywall.web.orApple", interval == .year
                                       ? L("paywall.perYear", product.displayPrice)
                                       : L("paywall.perMonth", product.displayPrice)))
                            }
                        }
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.accent)
                        .disabled(openingWeb || store.purchasingProductID != nil || store.restoring)
                        .padding(.top, 4)
                    }
                }
            }
        }
    }

    private func webWaiting(_ url: URL) -> some View {
        VStack(spacing: 12) {
            Label(L("paywall.web.waiting.title"), systemImage: "safari")
                .font(.headline)
                .foregroundStyle(Theme.ink)
            Text(L("paywall.web.waiting.body"))
                .font(.subheadline)
                .foregroundStyle(Theme.inkSecondary)
                .multilineTextAlignment(.center)
            if confirmingWeb {
                HStack(spacing: 8) {
                    ProgressView()
                    Text(L("paywall.web.confirming"))
                        .font(.subheadline)
                        .foregroundStyle(Theme.inkSecondary)
                }
                .padding(.vertical, 8)
            } else {
                Button(L("paywall.web.alreadyPaid")) {
                    Task { await confirmWebCheckout(reportSlow: true) }
                }
                .buttonStyle(PrimaryButtonStyle())
                Button(L("paywall.web.returnToCheckout")) {
                    openURL(url)
                }
                .buttonStyle(SecondaryButtonStyle())
                Button(L("paywall.web.startOver")) {
                    webCheckoutURL = nil
                }
                .font(.subheadline)
                .foregroundStyle(Theme.inkSecondary)
            }
        }
        .card(padding: 20)
    }

    @ViewBuilder
    private var plansSection: some View {
        if offersWebCheckout {
            webPlansSection
        } else {
            applePlansSection
        }
    }

    @ViewBuilder
    private var applePlansSection: some View {
        VStack(spacing: 12) {
            switch store.loadState {
            case .idle, .loading:
                ProgressView()
                    .frame(maxWidth: .infinity, minHeight: 160)
            case .failed:
                VStack(spacing: 12) {
                    Text(L("paywall.error.unavailable"))
                        .font(.callout)
                        .foregroundStyle(Theme.inkSecondary)
                        .multilineTextAlignment(.center)
                    Button(L("common.tryAgain")) {
                        Task { await store.loadProducts() }
                    }
                    .buttonStyle(SecondaryButtonStyle())
                }
                .card(padding: 20)
            case .loaded:
                if let yearly = store.yearly {
                    PlanCard(
                        title: L("paywall.yearly"),
                        priceLine: L("paywall.perYear", yearly.displayPrice),
                        detail: store.yearlyMonthlyEquivalent.map { L("paywall.perMonthEquivalent", $0) },
                        badge: store.yearlySavingsPercent.map { L("paywall.save", $0) },
                        trial: store.trialEligible ? store.freeTrial(for: yearly).map { trialText($0) } : nil,
                        selected: interval == .year
                    ) { interval = .year }
                }
                if let monthly = store.monthly {
                    PlanCard(
                        title: L("paywall.monthly"),
                        priceLine: L("paywall.perMonth", monthly.displayPrice),
                        detail: nil,
                        badge: nil,
                        trial: nil,
                        selected: interval == .month
                    ) { interval = .month }
                }

                Button {
                    subscribeTapped()
                } label: {
                    HStack(spacing: 8) {
                        if store.purchasingProductID != nil {
                            ProgressView().tint(Theme.accentContrast)
                        }
                        Text(ctaTitle)
                    }
                }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(selectedProduct == nil || store.purchasingProductID != nil || store.restoring)
                .padding(.top, 4)

                if let product = selectedProduct {
                    Text(billingSummary(for: product))
                        .font(.footnote)
                        .foregroundStyle(Theme.inkSecondary)
                        .multilineTextAlignment(.center)
                }
            }
        }
    }

    private var comparison: some View {
        let plans = settings.plans
        let locale = LocalizationManager.shared.locale
        return VStack(spacing: 0) {
            ComparisonRow(label: "", free: L("plan.free"), pro: L("plan.pro"), isHeader: true)
            Divider()
            ComparisonRow(
                label: L("paywall.compare.daily"),
                free: plans.free.dailySearches.formatted(.number.locale(locale)),
                pro: plans.pro.dailySearches.formatted(.number.locale(locale))
            )
            Divider()
            ComparisonRow(
                label: L("paywall.compare.monthly"),
                free: "–",
                pro: plans.pro.monthlySearches.formatted(.number.locale(locale))
            )
            Divider()
            ComparisonRow(label: L("paywall.compare.followUps"), free: "✓", pro: "✓")
            Divider()
            ComparisonRow(label: L("paywall.compare.busy"), free: "–", pro: "✓")
            Divider()
            ComparisonRow(label: L("paywall.compare.web"), free: "✓", pro: "✓")
        }
        .card(padding: 16)
    }

    private var footerLinks: some View {
        VStack(spacing: 14) {
            HStack(spacing: 20) {
                Button(L("paywall.restore")) {
                    Task { await restoreTapped() }
                }
                .disabled(store.restoring || store.purchasingProductID != nil)
                if auth.isSignedIn {
                    Button(L("paywall.manage")) {
                        Task { await manageTapped() }
                    }
                    .disabled(openingPortal)
                }
            }
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(Theme.accent)

            HStack(spacing: 20) {
                Link(L("legal.terms"), destination: AppConfig.termsOfUseURL)
                Link(L("legal.privacy"), destination: AppConfig.privacyPolicyURL)
            }
            .font(.footnote)
            .foregroundStyle(Theme.inkSecondary)
        }
    }

    private var disclosure: some View {
        Text(L("paywall.disclosure"))
            .font(.caption)
            .foregroundStyle(Theme.inkTertiary)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
    }

    // MARK: - Logic

    private var selectedProduct: Product? {
        interval == .year ? store.yearly : store.monthly
    }

    /// Link-outs to web purchases are allowed on the US App Store. Falls back to the device
    /// region when the storefront can't be read (e.g. no App Store account in the simulator).
    private static func isUSStorefront() async -> Bool {
        if let storefront = await Storefront.current {
            return storefront.countryCode == "USA"
        }
        return Locale.current.region?.identifier == "US"
    }

    private func webCTATitle(_ web: PlansResponse.Web) -> String {
        if !auth.isSignedIn { return L("paywall.signInToSubscribe") }
        if interval == .year, web.yearlyTrialDays > 0 { return L("paywall.startTrial") }
        return L("paywall.subscribe")
    }

    private func webBillingSummary(_ web: PlansResponse.Web, locale: Locale) -> String {
        if interval == .year {
            let price = WebPrice.format(web.yearly, locale: locale)
            if web.yearlyTrialDays > 0 {
                return L("paywall.trialThenYearly", L("paywall.trialDays", web.yearlyTrialDays), price) + " " + L("paywall.web.note")
            }
            return L("paywall.billedYearly", price) + " " + L("paywall.web.note")
        }
        return L("paywall.billedMonthly", WebPrice.format(web.monthly, locale: locale)) + " " + L("paywall.web.note")
    }

    private var ctaTitle: String {
        if !auth.isSignedIn { return L("paywall.signInToSubscribe") }
        if let product = selectedProduct, product.id == store.yearly?.id, store.trialEligible,
           store.freeTrial(for: product) != nil {
            return L("paywall.startTrial")
        }
        return L("paywall.subscribe")
    }

    private func billingSummary(for product: Product) -> String {
        let isYearly = product.id == store.yearly?.id
        if isYearly, store.trialEligible, let offer = store.freeTrial(for: product) {
            return L("paywall.trialThenYearly", trialText(offer), product.displayPrice)
        }
        return isYearly ? L("paywall.billedYearly", product.displayPrice) : L("paywall.billedMonthly", product.displayPrice)
    }

    private func trialText(_ offer: Product.SubscriptionOffer) -> String {
        let period = offer.period
        switch period.unit {
        case .day: return L("paywall.trialDays", period.value)
        case .week: return L("paywall.trialDays", period.value * 7)
        case .month: return L("paywall.trialMonths", period.value)
        case .year: return L("paywall.trialMonths", period.value * 12)
        @unknown default: return L("paywall.trialDays", period.value)
        }
    }

    private func subscribeTapped() {
        guard let product = selectedProduct else { return }
        guard auth.isSignedIn else {
            pendingRoute = .apple
            showAuth = true
            return
        }
        Task { await purchase(product) }
    }

    private func webSubscribeTapped() {
        guard auth.isSignedIn else {
            pendingRoute = .web
            showAuth = true
            return
        }
        Task { await openWebCheckout() }
    }

    private func continuePurchase(_ route: PurchaseRoute) async {
        // The account may already be Pro (e.g. subscribed on another device).
        await settings.refreshAccount()
        if settings.isPro {
            message = PaywallMessage(title: L("paywall.alreadyPro.title"), body: L("paywall.alreadyPro.body"), closesPaywall: true)
            return
        }
        switch route {
        case .apple:
            guard let product = selectedProduct else { return }
            await purchase(product)
        case .web:
            await openWebCheckout()
        }
    }

    /// Creates a Stripe Checkout session and opens it in Safari. Apple requires purchases
    /// outside In-App Purchase to happen in the browser, not in an in-app web view.
    private func openWebCheckout() async {
        openingWeb = true
        defer { openingWeb = false }
        do {
            let url = try await settings.createCheckoutURL(interval: interval.rawValue)
            webCheckoutURL = url
            openURL(url) { accepted in
                if !accepted {
                    webCheckoutURL = nil
                    message = PaywallMessage(title: L("common.error"), body: L("paywall.web.openFailed"), closesPaywall: false)
                }
            }
        } catch let error as APIError where error.code == .conflict {
            await settings.refreshAccount()
            message = PaywallMessage(title: L("paywall.alreadyPro.title"), body: L("paywall.alreadyPro.body"), closesPaywall: true)
        } catch let error as APIError where error.code == .upstream || error.code == .capacity {
            message = PaywallMessage(title: L("common.error"), body: L("paywall.web.unavailable"), closesPaywall: false)
        } catch is CancellationError {
            // Paywall closed.
        } catch {
            message = PaywallMessage(title: L("common.error"), body: L("paywall.error.generic"), closesPaywall: false)
        }
    }

    /// After returning from Safari: waits up to 20 seconds for the subscription to show up.
    private func confirmWebCheckout(reportSlow: Bool) async {
        confirmingWeb = true
        let active = await settings.waitForPro()
        confirmingWeb = false
        if active {
            webCheckoutURL = nil
            message = PaywallMessage(title: L("paywall.success.title"), body: L("paywall.success.body"), closesPaywall: true)
        } else if reportSlow {
            message = PaywallMessage(title: L("paywall.web.slow.title"), body: L("paywall.web.slow.body"), closesPaywall: false)
        }
    }

    /// Stripe subscriptions are managed in Stripe's customer portal; App Store ones in Apple's sheet.
    private func manageTapped() async {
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
            message = PaywallMessage(title: L("common.error"), body: L("paywall.web.portalFailed"), closesPaywall: false)
        }
    }

    private func purchase(_ product: Product) async {
        do {
            switch try await store.purchase(product) {
            case .purchased:
                message = PaywallMessage(title: L("paywall.success.title"), body: L("paywall.success.body"), closesPaywall: true)
            case .pending:
                message = PaywallMessage(title: L("paywall.pending.title"), body: L("paywall.pending.body"), closesPaywall: false)
            case .cancelled:
                break
            }
        } catch let error as StoreError {
            message = PaywallMessage(title: L("common.error"), body: error.localizedMessage, closesPaywall: false)
        } catch {
            message = PaywallMessage(title: L("common.error"), body: L("paywall.error.generic"), closesPaywall: false)
        }
    }

    private func restoreTapped() async {
        guard auth.isSignedIn else {
            showAuth = true
            return
        }
        do {
            let restored = try await store.restore()
            if restored && settings.isPro {
                message = PaywallMessage(title: L("paywall.restored.title"), body: L("paywall.restored.body"), closesPaywall: true)
            } else {
                message = PaywallMessage(title: L("paywall.nothingToRestore.title"), body: L("paywall.nothingToRestore.body"), closesPaywall: false)
            }
        } catch let error as StoreError {
            message = PaywallMessage(title: L("common.error"), body: error.localizedMessage, closesPaywall: false)
        } catch {
            message = PaywallMessage(title: L("common.error"), body: L("paywall.error.generic"), closesPaywall: false)
        }
    }
}

private struct PlanCard: View {
    let title: String
    let priceLine: String
    let detail: String?
    let badge: String?
    let trial: String?
    let selected: Bool
    let onSelect: () -> Void

    var body: some View {
        Button(action: onSelect) {
            HStack(alignment: .center, spacing: 14) {
                Image(systemName: selected ? "checkmark.circle.fill" : "circle")
                    .font(.title2)
                    .foregroundStyle(selected ? Theme.accent : Theme.inkTertiary)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 8) {
                        Text(title)
                            .font(.headline)
                            .foregroundStyle(Theme.ink)
                        if let badge {
                            Text(badge)
                                .font(.caption.weight(.bold))
                                .foregroundStyle(Theme.accentContrast)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .background(Capsule().fill(Theme.accent))
                        }
                    }
                    Text(priceLine)
                        .font(.body)
                        .foregroundStyle(Theme.ink)
                    if let detail {
                        Text(detail)
                            .font(.subheadline)
                            .foregroundStyle(Theme.inkSecondary)
                    }
                    if let trial {
                        Label(trial, systemImage: "gift")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(Theme.warm)
                    }
                }
                Spacer(minLength: 0)
            }
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .fill(selected ? Theme.accentSoft : Theme.surface)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .strokeBorder(selected ? Theme.accent : Theme.hairline, lineWidth: selected ? 2 : 1)
            )
            .contentShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(selected ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
    }
}

private struct ComparisonRow: View {
    let label: String
    let free: String
    let pro: String
    var isHeader = false
    @ScaledMetric(relativeTo: .body) private var columnWidth: CGFloat = 72

    var body: some View {
        HStack(spacing: 8) {
            Text(label)
                .font(.subheadline)
                .foregroundStyle(Theme.ink)
                .frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
            Text(free)
                .font(isHeader ? Font.subheadline.weight(.semibold) : Font.subheadline)
                .foregroundStyle(Theme.inkSecondary)
                .frame(width: columnWidth)
            Text(pro)
                .font(isHeader ? Font.subheadline.weight(.bold) : Font.subheadline.weight(.semibold))
                .foregroundStyle(Theme.accent)
                .frame(width: columnWidth)
        }
        .padding(.vertical, 10)
        .accessibilityElement(children: .combine)
    }
}

/// Formats Stripe prices from GET /v1/plans (minor units) in the UI locale.
enum WebPrice {
    private static let zeroDecimal: Set<String> = [
        "bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg", "rwf", "ugx", "vnd", "vuv", "xaf", "xof", "xpf",
    ]

    static func format(_ price: PlansResponse.WebPrice, dividedBy divisor: Int = 1, locale: Locale) -> String {
        let code = price.currency.lowercased()
        let unit: Decimal = zeroDecimal.contains(code) ? 1 : 100
        let value = Decimal(price.amount) / unit / Decimal(max(divisor, 1))
        return value.formatted(.currency(code: code.uppercased()).locale(locale))
    }

    /// Whole-percent saving of yearly over twelve monthly payments (matches the web).
    static func savingsPercent(_ web: PlansResponse.Web) -> Int {
        let twelve = Double(web.monthly.amount) * 12
        guard twelve > 0, web.monthly.currency == web.yearly.currency else { return 0 }
        return max(0, Int((1 - Double(web.yearly.amount) / twelve) * 100))
    }
}
