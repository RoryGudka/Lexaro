import SwiftUI

@main
struct LexaroApp: App {
    init() {
        // Start the Transaction.updates listener as early as possible.
        AppServices.shared.start()
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .appEnvironment()
                .onOpenURL { url in
                    CheckoutLink.handle(url)
                }
        }
    }
}

extension Notification.Name {
    /// Posted when lexaro.app's Stripe checkout return page opens the app. The object is
    /// true for lexaro://checkout-success and false for lexaro://checkout-cancel.
    static let checkoutReturned = Notification.Name("lexaro.checkoutReturned")
}

/// Handles lexaro://checkout-success and lexaro://checkout-cancel.
@MainActor
enum CheckoutLink {
    static func handle(_ url: URL) {
        guard url.scheme?.lowercased() == "lexaro" else { return }
        let target = ((url.host ?? "") + url.path).lowercased()
        guard target.contains("checkout") else { return }
        let success = !target.contains("cancel")
        NotificationCenter.default.post(name: .checkoutReturned, object: success)
        if success {
            Task { await AppServices.shared.settings.refreshAccount() }
        }
    }
}
