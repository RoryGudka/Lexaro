import Foundation

/// Error codes from the API contract, plus client-side NETWORK.
enum APIErrorCode: String, Sendable {
    case badRequest = "BAD_REQUEST"
    case unauthorized = "UNAUTHORIZED"
    case notFound = "NOT_FOUND"
    case dailyLimit = "DAILY_LIMIT"
    case monthlyLimit = "MONTHLY_LIMIT"
    case capacity = "CAPACITY"
    case rateLimited = "RATE_LIMITED"
    case upstream = "UPSTREAM"
    case internalError = "INTERNAL"
    case conflict = "CONFLICT"
    /// Client-side: the request never got a response.
    case network = "NETWORK"
    /// Client-side: the API is not configured in Config.plist.
    case notConfigured = "NOT_CONFIGURED"
    case unknown = "UNKNOWN"

    init(raw: String) {
        self = APIErrorCode(rawValue: raw) ?? .unknown
    }

    static func forStatus(_ status: Int) -> APIErrorCode {
        switch status {
        case 400, 413: return .badRequest
        case 401: return .unauthorized
        case 404: return .notFound
        case 409: return .conflict
        case 429: return .rateLimited
        case 502: return .upstream
        case 503: return .capacity
        default: return .internalError
        }
    }
}

/// A failed API call. `message` is the server's English text (for logs); the UI shows
/// localized copy chosen by `code` (spec: server messages stay English).
struct APIError: Error, Equatable, Sendable {
    var status: Int
    var code: APIErrorCode
    var message: String

    static let network = APIError(status: 0, code: .network, message: "Couldn't reach the service.")
    static let notConfigured = APIError(status: 0, code: .notConfigured, message: "API_URL is not configured.")

    var isLimit: Bool { code == .dailyLimit || code == .monthlyLimit }

    /// Worth offering "Try again" for.
    var isRetryable: Bool {
        switch code {
        case .badRequest, .dailyLimit, .monthlyLimit, .conflict, .notConfigured: return false
        default: return true
        }
    }
}

extension APIError {
    @MainActor
    var localizedMessage: String {
        switch code {
        case .badRequest: return L("error.badRequest")
        case .unauthorized: return L("error.unauthorized")
        case .notFound: return L("error.notFound")
        case .dailyLimit: return L("error.dailyLimit")
        case .monthlyLimit: return L("error.monthlyLimit")
        case .capacity: return L("error.capacity")
        case .rateLimited: return L("error.rateLimited")
        case .upstream: return L("error.upstream")
        case .internalError: return L("error.internal")
        case .conflict: return L("error.conflict")
        case .network: return L("error.network")
        case .notConfigured: return L("error.notConfigured")
        case .unknown: return L("error.internal")
        }
    }
}
