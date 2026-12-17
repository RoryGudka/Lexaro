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
        }
    }
}
