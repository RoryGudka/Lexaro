import SwiftUI

/// Owns the app's long-lived models. Created once at launch.
@MainActor
final class AppServices {
    static let shared = AppServices()

    let localization: LocalizationManager
    let auth: AuthService
    let settings: SettingsStore
    let library: LibraryStore
    let lookups: LookupStore
    let store: StoreManager
    let speech: SpeechService
    let router: Router

    private var started = false

    private init() {
        localization = LocalizationManager.shared
        auth = AuthService.shared
        library = LibraryStore()
        settings = SettingsStore(auth: AuthService.shared, localization: LocalizationManager.shared)
        lookups = LookupStore(library: library, settings: settings)
        store = StoreManager.shared
        speech = SpeechService()
        router = Router()
    }

    /// Starts the StoreKit transaction listener (at launch, so renewals and purchases from other
    /// devices are never missed) and wires entitlement refreshes.
    func start() {
        guard !started else { return }
        started = true
        let settings = self.settings
        store.onEntitlementChanged = {
            await settings.refreshAccount()
        }
        store.start()
    }
}

/// Injects the app's models, the UI locale and the color scheme. Applied at the root and on
/// every sheet / popover root, since those are separate presentations.
@MainActor
struct AppEnvironment: ViewModifier {
    func body(content: Content) -> some View {
        let services = AppServices.shared
        return content
            .environment(services.localization)
            .environment(services.auth)
            .environment(services.settings)
            .environment(services.library)
            .environment(services.lookups)
            .environment(services.store)
            .environment(services.speech)
            .environment(services.router)
            .environment(\.locale, services.localization.locale)
            .preferredColorScheme(services.settings.appearance.colorScheme)
            .tint(Theme.accent)
    }
}

extension View {
    func appEnvironment() -> some View {
        modifier(AppEnvironment())
    }
}
