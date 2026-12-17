import SwiftUI

@main
struct UniDictionaryApp: App {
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
