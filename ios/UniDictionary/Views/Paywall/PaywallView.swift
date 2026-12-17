import StoreKit
import SwiftUI

/// Uni-Dictionary Pro paywall: plan cards with StoreKit prices, Free vs Pro comparison from
/// GET /v1/plans, restore, manage, legal links and the auto-renewal disclosure App Review needs.
/// Purchasing requires an account; signed-out users sign in first and the purchase continues.
struct PaywallView: View {
    @Environment(StoreManager.self) private var store
    @Environment(SettingsStore.self) private var settings
    @Environment(AuthService.self) private var auth
    @Environment(\.dismiss) private var dismiss
    @Environment(\.horizontalSizeClass) private var sizeClass
    @ScaledMetric(relativeTo: .largeTitle) private var titleSize: CGFloat = 34

    @State private var selectedID: String?
    @State private var showAuth = false
    @State private var pendingProductID: String?
    @State private var message: PaywallMessage?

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
                await store.loadProducts()
                await settings.loadPlans()
                if selectedID == nil {
                    selectedID = store.yearly?.id ?? store.monthly?.id
                }
            }
            .sheet(isPresented: $showAuth, onDismiss: {
                if !auth.isSignedIn { pendingProductID = nil }
            }) {
                AuthView().appEnvironment()
            }
            .onChange(of: auth.isSignedIn) { _, signedIn in
                guard signedIn, let id = pendingProductID else { return }
                pendingProductID = nil
                showAuth = false
                Task { await continuePurchase(productID: id) }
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
            Button(L("paywall.manage")) {
                Task { await store.showManageSubscriptions() }
            }
            .buttonStyle(SecondaryButtonStyle())
        }
        .card(padding: 20)
    }

    @ViewBuilder
    private var plansSection: some View {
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
                        product: yearly,
                        title: L("paywall.yearly"),
                        priceLine: L("paywall.perYear", yearly.displayPrice),
                        detail: store.yearlyMonthlyEquivalent.map { L("paywall.perMonthEquivalent", $0) },
                        badge: store.yearlySavingsPercent.map { L("paywall.save", $0) },
                        trial: store.trialEligible ? store.freeTrial(for: yearly).map { trialText($0) } : nil,
                        selected: selectedID == yearly.id
                    ) { selectedID = yearly.id }
                }
                if let monthly = store.monthly {
                    PlanCard(
                        product: monthly,
                        title: L("paywall.monthly"),
                        priceLine: L("paywall.perMonth", monthly.displayPrice),
                        detail: nil,
                        badge: nil,
                        trial: nil,
                        selected: selectedID == monthly.id
                    ) { selectedID = monthly.id }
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
                        Task { await store.showManageSubscriptions() }
                    }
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
        guard let selectedID else { return nil }
        return store.products.first { $0.id == selectedID }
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
            pendingProductID = product.id
            showAuth = true
            return
        }
        Task { await purchase(product) }
    }

    private func continuePurchase(productID: String) async {
        // The account may already be Pro (e.g. subscribed on another device).
        await settings.refreshAccount()
        if settings.isPro {
            message = PaywallMessage(title: L("paywall.alreadyPro.title"), body: L("paywall.alreadyPro.body"), closesPaywall: true)
            return
        }
        guard let product = store.products.first(where: { $0.id == productID }) else { return }
        await purchase(product)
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
    let product: Product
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
