import Foundation
import Observation

/// Resolves UI strings for the in-app language, which follows the explanations language
/// (`profile.nativeLanguage`, spec section 4) rather than the system language, and switches
/// live without a relaunch.
///
/// Xcode compiles the String Catalogs into `<locale>.lproj/Localizable.strings(dict)`, so the
/// manager loads the matching `.lproj` bundle and looks keys up there. Every UI string goes
/// through `L(_:)`, which reads the observable `localeIdentifier`, so SwiftUI views that call it
/// re-render when the language changes. Formatting uses `locale`, which is also injected as
/// `.environment(\.locale, ...)` at the root.
@MainActor
@Observable
final class LocalizationManager {
    static let shared = LocalizationManager()

    static let supportedLocales = [
        "en", "es", "fr", "de", "it", "pt", "ru", "tr", "ja", "ko", "zh-Hans", "zh-Hant", "vi", "id",
    ]

    private(set) var localeIdentifier: String = "en"

    @ObservationIgnored private var bundle: Bundle
    private let fallbackBundle: Bundle
    private static let missing = "__unidictionary_missing__"

    var locale: Locale { Locale(identifier: localeIdentifier) }

    private init() {
        let english = Self.lprojBundle(for: "en") ?? Bundle.main
        fallbackBundle = english
        bundle = english
    }

    /// Switches the UI to the locale for an explanations language (English when unsupported).
    func apply(languageName: String) {
        setLocale(Languages.uiLocale(for: languageName) ?? "en")
    }

    func setLocale(_ identifier: String) {
        let id = Self.supportedLocales.contains(identifier) ? identifier : "en"
        guard id != localeIdentifier else { return }
        bundle = Self.lprojBundle(for: id) ?? fallbackBundle
        localeIdentifier = id
    }

    func string(_ key: String) -> String {
        // Reading the observable property makes calling views depend on the language.
        _ = localeIdentifier
        let value = bundle.localizedString(forKey: key, value: Self.missing, table: nil)
        if value != Self.missing { return value }
        let fallback = fallbackBundle.localizedString(forKey: key, value: Self.missing, table: nil)
        return fallback == Self.missing ? key : fallback
    }

    func format(_ key: String, _ arguments: [CVarArg]) -> String {
        // The looked-up format keeps its plural rules (from the compiled .stringsdict), which
        // String(format:locale:arguments:) applies for %lld arguments.
        String(format: string(key), locale: locale, arguments: arguments)
    }

    private static func lprojBundle(for identifier: String) -> Bundle? {
        let candidates = [identifier, identifier.lowercased(), identifier.replacingOccurrences(of: "-", with: "_")]
        for candidate in candidates {
            if let path = Bundle.main.path(forResource: candidate, ofType: "lproj"),
               let bundle = Bundle(path: path) {
                return bundle
            }
        }
        return nil
    }
}

/// Localized UI string for `key` in the in-app language.
@MainActor
func L(_ key: String) -> String {
    LocalizationManager.shared.string(key)
}

/// Localized format string for `key`, filled with `arguments` (%@ for strings, %lld for Int).
@MainActor
func L(_ key: String, _ arguments: CVarArg...) -> String {
    LocalizationManager.shared.format(key, arguments)
}
