import Foundation

/// HTTP client for the Uni-Dictionary API. Attaches the Cognito access token when signed in,
/// retries once with a refreshed token after a 401, and maps failures to `APIError`.
/// Throws only `APIError` or `CancellationError`.
@MainActor
final class APIClient {
    static let shared = APIClient()

    private let session: URLSession
    private let decoder = JSONDecoder()
    private let encoder = JSONEncoder()
    private let auth: AuthService

    private init() {
        let configuration = URLSessionConfiguration.default
        // Idle timeout between packets; streams send events continuously.
        configuration.timeoutIntervalForRequest = 90
        configuration.waitsForConnectivity = false
        session = URLSession(configuration: configuration)
        auth = AuthService.shared
    }

    // MARK: - JSON endpoints

    func get<T: Decodable>(_ path: String, as type: T.Type = T.self) async throws -> T {
        let data = try await send("GET", path, body: nil)
        return try decode(type, from: data)
    }

    func put<T: Decodable, Body: Encodable>(_ path: String, body: Body, as type: T.Type = T.self) async throws -> T {
        let data = try await send("PUT", path, body: try encode(body))
        return try decode(type, from: data)
    }

    func post<T: Decodable, Body: Encodable>(_ path: String, body: Body, as type: T.Type = T.self) async throws -> T {
        let data = try await send("POST", path, body: try encode(body))
        return try decode(type, from: data)
    }

    func delete(_ path: String) async throws {
        _ = try await send("DELETE", path, body: nil)
    }

    // MARK: - Streaming (newline-delimited JSON StreamEvents)

    /// POSTs to a streaming endpoint and calls `onText` with each text delta.
    /// Pre-flight and mid-stream failures throw APIError; cancellation throws CancellationError.
    func stream<Body: Encodable>(_ path: String, body: Body, onText: (String) -> Void) async throws {
        let bodyData = try encode(body)
        let token = await auth.validAccessToken()
        var (bytes, http) = try await openStream(path, body: bodyData, token: token)
        if http.statusCode == 401, token != nil, let fresh = await auth.refreshedAccessToken() {
            bytes.task.cancel()
            (bytes, http) = try await openStream(path, body: bodyData, token: fresh)
        }

        guard (200..<300).contains(http.statusCode) else {
            var data = Data()
            do {
                for try await byte in bytes {
                    data.append(byte)
                    if data.count > 65_536 { break }
                }
            } catch {
                throw Self.transportError(error)
            }
            throw errorFrom(data: data, status: http.statusCode)
        }

        var streamError: APIError?
        do {
            for try await line in bytes.lines {
                try Task.checkCancellation()
                guard !line.isEmpty,
                      let lineData = line.data(using: .utf8),
                      let event = (try? JSONSerialization.jsonObject(with: lineData)) as? [String: Any],
                      let type = event["type"] as? String
                else { continue }
                switch type {
                case "delta":
                    if let text = event["text"] as? String { onText(text) }
                case "error":
                    let code = APIErrorCode(raw: event["code"] as? String ?? "")
                    streamError = APIError(status: 200, code: code, message: event["message"] as? String ?? "")
                default:
                    break
                }
            }
        } catch {
            throw Self.transportError(error)
        }
        if let streamError { throw streamError }
    }

    // MARK: - Internals

    private func url(for path: String) throws -> URL {
        guard let base = AppConfig.apiBaseURL, let url = URL(string: base.absoluteString + path) else {
            throw APIError.notConfigured
        }
        return url
    }

    private func makeRequest(_ method: String, _ path: String, body: Data?, token: String?) throws -> URLRequest {
        var request = URLRequest(url: try url(for: path))
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        if let token {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        return request
    }

    private func send(_ method: String, _ path: String, body: Data?) async throws -> Data {
        let token = await auth.validAccessToken()
        var (data, http) = try await perform(try makeRequest(method, path, body: body, token: token))
        if http.statusCode == 401, token != nil, let fresh = await auth.refreshedAccessToken() {
            (data, http) = try await perform(try makeRequest(method, path, body: body, token: fresh))
        }
        guard (200..<300).contains(http.statusCode) else {
            throw errorFrom(data: data, status: http.statusCode)
        }
        return data
    }

    private func perform(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        do {
            let (data, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse else { throw APIError.network }
            return (data, http)
        } catch {
            throw Self.transportError(error)
        }
    }

    private func openStream(_ path: String, body: Data, token: String?) async throws -> (URLSession.AsyncBytes, HTTPURLResponse) {
        var request = try makeRequest("POST", path, body: body, token: token)
        request.setValue("application/x-ndjson, application/json", forHTTPHeaderField: "Accept")
        do {
            let (bytes, response) = try await session.bytes(for: request)
            guard let http = response as? HTTPURLResponse else { throw APIError.network }
            return (bytes, http)
        } catch {
            throw Self.transportError(error)
        }
    }

    private func encode<Body: Encodable>(_ body: Body) throws -> Data {
        do {
            return try encoder.encode(body)
        } catch {
            throw APIError(status: 0, code: .badRequest, message: "Couldn't encode the request.")
        }
    }

    private func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
        do {
            return try decoder.decode(type, from: data)
        } catch {
            throw APIError(status: 200, code: .internalError, message: "Unexpected response from the service.")
        }
    }

    private func errorFrom(data: Data, status: Int) -> APIError {
        if let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
           let error = json["error"] as? [String: Any],
           let code = error["code"] as? String {
            return APIError(status: status, code: APIErrorCode(raw: code), message: error["message"] as? String ?? "")
        }
        return APIError(status: status, code: APIErrorCode.forStatus(status), message: "Request failed with status \(status)")
    }

    /// Maps URLSession / cancellation failures; passes APIError through.
    private static func transportError(_ error: Error) -> Error {
        if let apiError = error as? APIError { return apiError }
        if error is CancellationError { return CancellationError() }
        if let urlError = error as? URLError, urlError.code == .cancelled { return CancellationError() }
        if Task.isCancelled { return CancellationError() }
        return APIError.network
    }
}
