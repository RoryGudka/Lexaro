import Foundation

/// The backend stage the app talks to. One binary carries both configurations (TestFlight builds
/// are promoted to the App Store unchanged), so the choice is made at launch:
///
/// - Installed from the App Store: always `production`.
/// - Anything else (TestFlight, App Review, Xcode): the tester's choice from Settings, else the
///   build's `SANDBOX_DEFAULT_ENVIRONMENT` (default `staging`).
///
/// Changing the choice applies on the next launch. Tokens are kept per environment.
enum BackendEnvironment: String, CaseIterable, Identifiable {
    case staging
    case production

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .staging: return "Staging"
        case .production: return "Production"
        }
    }
}

/// Runtime configuration read from `Config.plist` (copy `Config.plist.example`).
enum AppConfig {
    // MARK: - Environment

    /// True when installed from the App Store (production receipt). TestFlight, App Review and
    /// Xcode builds have a sandbox receipt or none.
    static let isAppStoreInstall: Bool = {
        #if DEBUG
        return false
        #else
        // Deprecated in iOS 18 but still the only synchronous signal; it's read once at launch.
        return Bundle.main.appStoreReceiptURL?.lastPathComponent == "receipt"
        #endif
    }()

    /// Testers can pick the environment; App Store installs can't.
    static var canSwitchEnvironment: Bool { !isAppStoreInstall && BackendEnvironment.allCases.filter(isConfigured).count > 1 }

    private static let overrideKey = "unidictionary.environmentOverride"

    /// The environment chosen for the next launch (testers only).
    static var selectedEnvironment: BackendEnvironment {
        get { environmentForLaunch() }
        set { UserDefaults.standard.set(newValue.rawValue, forKey: overrideKey) }
    }

    /// The environment this launch uses. Fixed for the app's lifetime.
    static let environment: BackendEnvironment = environmentForLaunch()

    private static func environmentForLaunch() -> BackendEnvironment {
        if isAppStoreInstall { return .production }
        let override = UserDefaults.standard.string(forKey: overrideKey).flatMap(BackendEnvironment.init(rawValue:))
        let fallback = BackendEnvironment(rawValue: string("SANDBOX_DEFAULT_ENVIRONMENT")) ?? .staging
        for candidate in [override, fallback, .staging, .production].compactMap({ $0 }) where isConfigured(candidate) {
            return candidate
        }
        return fallback
    }

    private static func isConfigured(_ environment: BackendEnvironment) -> Bool {
        !envString("API_URL", in: environment).isEmpty
    }

    // MARK: - Per-environment values

    /// API base URL (CDK output `ApiUrl`) without a trailing slash, or nil when not configured.
    static var apiBaseURL: URL? {
        var value = envString("API_URL", in: environment)
        while value.hasSuffix("/") { value.removeLast() }
        guard !value.isEmpty else { return nil }
        return URL(string: value)
    }

    static var cognitoRegion: String {
        let value = envString("COGNITO_REGION", in: environment)
        return value.isEmpty ? "us-east-1" : value
    }

    static var cognitoClientId: String { envString("COGNITO_CLIENT_ID", in: environment) }

    /// False when no Cognito app client is configured: account UI is hidden.
    static var authEnabled: Bool { !cognitoClientId.isEmpty }

    // MARK: - Shared values

    static var productIdMonthly: String {
        string("PRODUCT_ID_MONTHLY", fallback: "com.unidictionary.pro.monthly")
    }

    static var productIdYearly: String {
        string("PRODUCT_ID_YEARLY", fallback: "com.unidictionary.pro.yearly")
    }

    static var productIds: [String] {
        [productIdMonthly, productIdYearly].filter { !$0.isEmpty }
    }

    static var privacyPolicyURL: URL {
        URL(string: string("PRIVACY_URL", fallback: "https://www.uni-dictionary.com/privacy"))
            ?? URL(string: "https://www.uni-dictionary.com/privacy")!
    }

    static var supportURL: URL {
        URL(string: string("SUPPORT_URL", fallback: "https://www.uni-dictionary.com"))
            ?? URL(string: "https://www.uni-dictionary.com")!
    }

    /// Apple's standard Licensed Application End User License Agreement.
    static let termsOfUseURL = URL(string: "https://www.apple.com/legal/internet-services/itunes/dev/stdeula/")!

    static var appVersion: String {
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
        let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "1"
        let suffix = environment == .production ? "" : " · \(environment.displayName)"
        return "\(version) (\(build))\(suffix)"
    }

    // MARK: - Config.plist

    private static let dictionary: [String: Any] = {
        guard let url = Bundle.main.url(forResource: "Config", withExtension: "plist"),
              let dict = NSDictionary(contentsOf: url) as? [String: Any]
        else { return [:] }
        return dict
    }()

    private static func string(_ key: String, fallback: String = "") -> String {
        if let value = (dictionary[key] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !value.isEmpty {
            return value
        }
        return fallback
    }

    /// A value from the environment's sub-dictionary. A flat top-level key (older single-environment
    /// Config.plist files) counts as production.
    private static func envString(_ key: String, in environment: BackendEnvironment) -> String {
        if let section = dictionary[environment.rawValue] as? [String: Any],
           let value = (section[key] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !value.isEmpty {
            return value
        }
        return environment == .production ? string(key) : ""
    }
}
