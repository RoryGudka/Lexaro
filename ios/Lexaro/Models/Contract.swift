import Foundation

// Swift mirror of backend/src/contract.ts (spec: docs/SPEC-ios-pro-i18n.md).
// Decoding is lenient where the server may add fields or older servers omit them.

/// The languages a learner works with. Language names are English, e.g. "Japanese".
struct Profile: Codable, Equatable, Hashable, Sendable {
    /// The language explanations (and the app's UI) are written in.
    var nativeLanguage: String
    /// The language being learned.
    var targetLanguage: String
}

enum Plan: String, Codable, Sendable {
    case guest
    case free
    case pro

    init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = Plan(rawValue: raw) ?? .free
    }
}

struct Entitlement: Codable, Equatable, Sendable {
    var plan: Plan
    /// "app_store" or "stripe" (bought on the web or through web checkout from this app).
    var source: String?
    var productId: String?
    /// "month" or "year".
    var interval: String?
    /// ISO 8601; end of the current paid period.
    var expiresAt: String?
    /// False when auto-renew is off (still Pro until `expiresAt`).
    var willRenew: Bool?

    var expiresDate: Date? { expiresAt.flatMap(ISODate.parse) }

    /// Billed through Stripe: managed in the Stripe customer portal, not in Apple's settings.
    var isStripe: Bool { source == "stripe" }
}

/// GET /v1/me
struct MeResponse: Decodable, Sendable {
    var userId: String
    var profile: Profile?
    var entitlement: Entitlement?
}

/// PUT /v1/profile -> { profile }
struct ProfileResponse: Decodable, Sendable {
    var profile: Profile
}

struct UsageWindow: Decodable, Equatable, Sendable {
    var usedFraction: Double
    var resetsAt: String
    var approxSearches: Int

    enum CodingKeys: String, CodingKey { case usedFraction, resetsAt, approxSearches }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        usedFraction = (try? c.decode(Double.self, forKey: .usedFraction)) ?? 0
        resetsAt = (try? c.decode(String.self, forKey: .resetsAt)) ?? ""
        let approx = (try? c.decode(Double.self, forKey: .approxSearches)) ?? 0
        approxSearches = Int(approx.rounded())
    }

    var resetsDate: Date? { ISODate.parse(resetsAt) }
}

/// GET /v1/usage (auth optional)
struct UsageResponse: Decodable, Equatable, Sendable {
    var signedIn: Bool
    var plan: Plan?
    var usedFraction: Double
    var resetsAt: String
    var daily: UsageWindow?
    var monthly: UsageWindow?
}

/// GET /v1/plans (no auth)
struct PlansResponse: Decodable, Equatable, Sendable {
    struct Daily: Decodable, Equatable, Sendable { var dailySearches: Int }
    struct Pro: Decodable, Equatable, Sendable {
        var dailySearches: Int
        var monthlySearches: Int
    }

    /// Stripe price in minor units (cents; whole units for zero-decimal currencies like JPY).
    struct WebPrice: Decodable, Equatable, Sendable {
        var amount: Int
        var currency: String
    }

    /// Web checkout prices; absent when the server has no Stripe configuration.
    struct Web: Decodable, Equatable, Sendable {
        var monthly: WebPrice
        var yearly: WebPrice
        var yearlyTrialDays: Int
    }

    var guest: Daily
    var free: Daily
    var pro: Pro
    var web: Web? = nil

    /// Used until /v1/plans has loaded (spec section 1).
    static let fallback = PlansResponse(
        guest: Daily(dailySearches: 10),
        free: Daily(dailySearches: 25),
        pro: Pro(dailySearches: 125, monthlySearches: 1000)
    )
}

/// POST /v1/billing/checkout. The app uses Stripe's hosted page, opened in Safari.
struct CheckoutRequest: Encodable, Sendable {
    /// "month" or "year".
    var interval: String
    var uiMode = "hosted"
}

struct CheckoutResponse: Decodable, Sendable {
    var url: String?
    var clientSecret: String?
}

/// POST /v1/billing/portal
struct PortalRequest: Encodable, Sendable {
    var returnUrl: String?
}

struct PortalResponse: Decodable, Sendable {
    var url: String
}

/// POST /v1/subscriptions/apple
struct AppleVerifyRequest: Encodable, Sendable {
    var signedTransaction: String
}

struct AppleVerifyResponse: Decodable, Sendable {
    var entitlement: Entitlement
}

/// POST /v1/lookup
struct LookupRequest: Encodable, Sendable {
    var query: String
    var nativeLanguage: String
    var targetLanguage: String
}

struct ChatMessage: Codable, Equatable, Sendable {
    var role: String
    var content: String
}

/// POST /v1/ask
struct AskRequest: Encodable, Sendable {
    var query: String
    var nativeLanguage: String
    var targetLanguage: String
    /// The LookupResult JSON the question is about.
    var result: String
    /// Conversation so far; the last message is from the user.
    var messages: [ChatMessage]
}

enum ISODate {
    static func parse(_ text: String) -> Date? {
        guard !text.isEmpty else { return nil }
        if let date = try? Date.ISO8601FormatStyle(includingFractionalSeconds: true).parse(text) {
            return date
        }
        return try? Date.ISO8601FormatStyle().parse(text)
    }
}
