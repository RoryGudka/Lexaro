import Foundation
import Observation
import StoreKit
import UIKit

enum StoreError: Error, Equatable {
    /// Purchases are tied to the account (spec section 3).
    case signInRequired
    /// StoreKit couldn't verify the transaction's signature.
    case unverified
    /// The App Store charged the user but our server couldn't confirm it yet.
    case verificationFailed(APIError)
    case productUnavailable
    case storeKit
}

extension StoreError {
    @MainActor
    var localizedMessage: String {
        switch self {
        case .signInRequired: return L("paywall.error.signInRequired")
        case .unverified: return L("paywall.error.unverified")
        case let .verificationFailed(error):
            return error.code == .conflict ? L("error.conflict") : L("paywall.error.verificationFailed")
        case .productUnavailable: return L("paywall.error.unavailable")
        case .storeKit: return L("paywall.error.generic")
        }
    }
}

/// StoreKit 2 subscriptions (spec section 1). The server verifies every transaction and is the
/// source of truth for the entitlement; a transaction is finished only after the server has
/// accepted it (or permanently rejected it as belonging to another account).
@MainActor
@Observable
final class StoreManager {
    static let shared = StoreManager()

    enum LoadState: Equatable {
        case idle
        case loading
        case loaded
        case failed
    }

    enum PurchaseOutcome: Equatable {
        case purchased
        case pending
        case cancelled
    }

    private(set) var products: [Product] = []
    private(set) var loadState: LoadState = .idle
    /// The yearly plan's free trial applies to this Apple Account.
    private(set) var trialEligible = false
    private(set) var purchasingProductID: String?
    private(set) var restoring = false

    /// Called after the server accepted a transaction, to refresh /v1/me and /v1/usage.
    @ObservationIgnored var onEntitlementChanged: (@MainActor () async -> Void)?

    @ObservationIgnored private var updatesTask: Task<Void, Never>?
    private let auth: AuthService

    private init() {
        auth = AuthService.shared
    }

    /// Starts listening for transactions made outside the app's purchase flow (renewals,
    /// Ask to Buy approvals, purchases on other devices, refunds). Call once at launch.
    func start() {
        guard updatesTask == nil else { return }
        updatesTask = Task { [weak self] in
            for await result in Transaction.updates {
                guard let self else { return }
                await self.process(result)
            }
        }
        Task { await retryUnfinished() }
    }

    /// Re-submits transactions that were never finished (e.g. the server was unreachable, or the
    /// user was signed out). Called at launch and after signing in.
    func retryUnfinished() async {
        guard auth.isSignedIn else { return }
        for await result in Transaction.unfinished {
            await process(result)
        }
    }

    // MARK: - Products

    var monthly: Product? { products.first { $0.id == AppConfig.productIdMonthly } }
    var yearly: Product? { products.first { $0.id == AppConfig.productIdYearly } }

    func loadProducts() async {
        if loadState == .loading { return }
        if !products.isEmpty {
            await updateTrialEligibility()
            return
        }
        loadState = .loading
        do {
            let loaded = try await Product.products(for: AppConfig.productIds)
            products = loaded.sorted { $0.price > $1.price }
            loadState = loaded.isEmpty ? .failed : .loaded
            await updateTrialEligibility()
        } catch {
            loadState = .failed
        }
    }

    /// Whole-percent saving of the yearly plan over twelve months of the monthly plan.
    var yearlySavingsPercent: Int? {
        guard let monthly, let yearly else { return nil }
        let twelveMonths = NSDecimalNumber(decimal: monthly.price).doubleValue * 12
        let year = NSDecimalNumber(decimal: yearly.price).doubleValue
        guard twelveMonths > 0, year < twelveMonths else { return nil }
        let percent = Int(((1 - year / twelveMonths) * 100).rounded(.down))
        return percent > 0 ? percent : nil
    }

    /// The yearly price spread over twelve months, formatted in the storefront's currency.
    var yearlyMonthlyEquivalent: String? {
        guard let yearly else { return nil }
        let perMonth = yearly.price / Decimal(12)
        return perMonth.formatted(yearly.priceFormatStyle)
    }

    /// The free-trial offer on a product, if it has one.
    func freeTrial(for product: Product) -> Product.SubscriptionOffer? {
        guard let offer = product.subscription?.introductoryOffer, offer.paymentMode == .freeTrial else { return nil }
        return offer
    }

    private func updateTrialEligibility() async {
        guard let yearly, let subscription = yearly.subscription, freeTrial(for: yearly) != nil else {
            trialEligible = false
            return
        }
        trialEligible = await subscription.isEligibleForIntroOffer
    }

    // MARK: - Purchasing

    func purchase(_ product: Product) async throws -> PurchaseOutcome {
        guard auth.isSignedIn, let sub = auth.userId, let accountToken = UUID(uuidString: sub) else {
            throw StoreError.signInRequired
        }
        purchasingProductID = product.id
        defer { purchasingProductID = nil }

        let result: Product.PurchaseResult
        do {
            result = try await product.purchase(options: [.appAccountToken(accountToken)])
        } catch {
            throw StoreError.storeKit
        }

        switch result {
        case let .success(verification):
            switch verification {
            case let .unverified(transaction, _):
                await transaction.finish()
                throw StoreError.unverified
            case let .verified(transaction):
                do {
                    try await submit(jws: verification.jwsRepresentation)
                } catch let error as APIError {
                    if error.code == .conflict {
                        // Owned by another account: retrying can never succeed.
                        await transaction.finish()
                    }
                    // Otherwise leave it unfinished so it's retried at launch / after sign-in.
                    throw StoreError.verificationFailed(error)
                }
                await transaction.finish()
                await onEntitlementChanged?()
                return .purchased
            }
        case .pending:
            return .pending
        case .userCancelled:
            return .cancelled
        @unknown default:
            return .cancelled
        }
    }

    /// Syncs with the App Store and re-submits active subscriptions to the server.
    /// Returns true when an active subscription was found and accepted.
    func restore() async throws -> Bool {
        guard auth.isSignedIn else { throw StoreError.signInRequired }
        restoring = true
        defer { restoring = false }
        do {
            try await AppStore.sync()
        } catch {
            throw StoreError.storeKit
        }
        var accepted = false
        var lastError: APIError?
        for await result in Transaction.currentEntitlements {
            guard case let .verified(transaction) = result,
                  AppConfig.productIds.contains(transaction.productID)
            else { continue }
            do {
                try await submit(jws: result.jwsRepresentation)
                accepted = true
            } catch let error as APIError {
                lastError = error
            } catch {
                lastError = APIError.network
            }
        }
        await onEntitlementChanged?()
        if !accepted, let lastError { throw StoreError.verificationFailed(lastError) }
        return accepted
    }

    /// Opens Apple's subscription management sheet.
    func showManageSubscriptions() async {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        guard let scene = scenes.first(where: { $0.activationState == .foregroundActive }) ?? scenes.first else { return }
        do {
            try await AppStore.showManageSubscriptions(in: scene)
        } catch {
            // Nothing to do: the sheet failed to open.
        }
        await onEntitlementChanged?()
    }

    // MARK: - Internals

    private func process(_ result: VerificationResult<Transaction>) async {
        switch result {
        case let .unverified(transaction, _):
            // Never grant anything for a transaction that fails verification.
            await transaction.finish()
        case let .verified(transaction):
            guard AppConfig.productIds.contains(transaction.productID) else {
                await transaction.finish()
                return
            }
            // Server-verify before finishing; when signed out, keep it for after sign-in.
            guard auth.isSignedIn else { return }
            do {
                try await submit(jws: result.jwsRepresentation)
                await transaction.finish()
                await onEntitlementChanged?()
            } catch let error as APIError {
                if error.code == .conflict { await transaction.finish() }
            } catch {
                // Retried at next launch.
            }
        }
    }

    private func submit(jws: String) async throws {
        let _: AppleVerifyResponse = try await APIClient.shared.post(
            "/v1/subscriptions/apple",
            body: AppleVerifyRequest(signedTransaction: jws)
        )
    }
}
