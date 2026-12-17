import Foundation
import Observation

struct ThreadMessage: Identifiable, Equatable, Sendable {
    enum Role: String, Sendable {
        case user
        case assistant
    }

    let id: Int
    let role: Role
    var content: String
    var pending: Bool
}

/// One lookup and its follow-up thread. Port of the web's useLookup state.
struct LookupState: Equatable, Sendable {
    enum Status: Equatable, Sendable {
        case streaming
        case done
        case error
    }

    let key: String
    /// Identifies this run, so a cancelled run can't overwrite a newer one for the same key.
    let runID: Int
    let query: String
    let languages: Profile
    var status: Status = .streaming
    /// Partial while streaming.
    var result: LookupResult?
    /// The raw JSON text, sent back with follow-up questions.
    var raw: String = ""
    var error: APIError?
    var thread: [ThreadMessage] = []
    var asking = false
    var askError: APIError?
}

/// Runs lookups (POST /v1/lookup) and follow-ups (POST /v1/ask), streaming and parsing the
/// partial JSON as it arrives. Results are kept for the session, so going back is instant.
@MainActor
@Observable
final class LookupStore {
    private(set) var states: [String: LookupState] = [:]

    @ObservationIgnored private var lookupTask: Task<Void, Never>?
    @ObservationIgnored private var activeKey: String?
    @ObservationIgnored private var nextID = 0
    private let library: LibraryStore
    private let settings: SettingsStore

    /// Minimum time between re-parses of the streaming JSON (the web uses one per frame).
    private static let flushInterval: TimeInterval = 0.05

    init(library: LibraryStore, settings: SettingsStore) {
        self.library = library
        self.settings = settings
    }

    static func key(query: String, languages: Profile) -> String {
        "\(languages.nativeLanguage)|\(languages.targetLanguage)|\(query)"
    }

    func state(query: String, languages: Profile) -> LookupState? {
        states[Self.key(query: query, languages: languages)]
    }

    /// Starts (or reuses) the lookup for `query`. A different running lookup is cancelled.
    func lookup(_ rawQuery: String, languages: Profile, force: Bool = false) {
        let query = rawQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return }
        let key = Self.key(query: query, languages: languages)
        if !force, let cached = states[key], cached.status != .error {
            return
        }

        if let activeKey {
            lookupTask?.cancel()
            if activeKey != key { states[activeKey] = nil }
        }

        nextID += 1
        let runID = nextID
        states[key] = LookupState(key: key, runID: runID, query: query, languages: languages)
        activeKey = key
        lookupTask = Task { [weak self] in
            await self?.runLookup(key: key, runID: runID, query: query, languages: languages)
        }
    }

    func retry(_ state: LookupState) {
        lookup(state.query, languages: state.languages, force: true)
    }

    private func runLookup(key: String, runID: Int, query: String, languages: Profile) async {
        var raw = ""
        var lastFlush = Date.distantPast
        let request = LookupRequest(
            query: query,
            nativeLanguage: languages.nativeLanguage,
            targetLanguage: languages.targetLanguage
        )
        do {
            try await APIClient.shared.stream("/v1/lookup", body: request) { text in
                raw += text
                let now = Date()
                guard now.timeIntervalSince(lastFlush) >= Self.flushInterval else { return }
                lastFlush = now
                let snapshot = raw
                patch(key, runID) { state in
                    state.raw = snapshot
                    if let parsed = PartialJSON.parse(snapshot) {
                        state.result = LookupResult(json: parsed)
                    }
                }
            }
            let parsed = PartialJSON.parse(raw)
            let result = parsed.map { LookupResult(json: $0) }
            let finalRaw = raw
            patch(key, runID) { state in
                state.raw = finalRaw
                state.result = result ?? state.result
                state.status = .done
            }
            if let result, let kind = result.kind, kind != .unknown {
                library.addHistory(
                    query: query,
                    targetLanguage: languages.targetLanguage,
                    summary: result.summary(targetLanguage: languages.targetLanguage)
                )
            }
        } catch is CancellationError {
            // Superseded by another lookup; its state was already replaced or removed.
        } catch {
            let apiError = error as? APIError ?? APIError.network
            let finalRaw = raw
            patch(key, runID) { state in
                state.raw = finalRaw
                state.status = .error
                state.error = apiError
            }
        }
        if activeKey == key, states[key]?.runID == runID {
            activeKey = nil
            lookupTask = nil
        }
        await settings.refreshUsage()
    }

    // MARK: - Follow-up questions

    func ask(_ question: String, key: String) {
        guard var state = states[key], state.status == .done, !state.asking else { return }
        let text = String(question.trimmingCharacters(in: .whitespacesAndNewlines).prefix(2000))
        guard !text.isEmpty else { return }

        nextID += 1
        var history = state.thread.filter { !$0.pending && !$0.content.isEmpty }
        history.append(ThreadMessage(id: nextID, role: .user, content: text, pending: false))
        nextID += 1
        let replyID = nextID
        state.thread = history + [ThreadMessage(id: replyID, role: .assistant, content: "", pending: true)]
        state.asking = true
        state.askError = nil
        states[key] = state

        let request = AskRequest(
            query: state.query,
            nativeLanguage: state.languages.nativeLanguage,
            targetLanguage: state.languages.targetLanguage,
            result: state.raw,
            messages: history.suffix(12).map { ChatMessage(role: $0.role.rawValue, content: $0.content) }
        )
        let runID = state.runID
        Task { [weak self] in
            await self?.runAsk(key: key, runID: runID, replyID: replyID, request: request)
        }
    }

    private func runAsk(key: String, runID: Int, replyID: Int, request: AskRequest) async {
        var content = ""
        do {
            try await APIClient.shared.stream("/v1/ask", body: request) { chunk in
                content += chunk
                let snapshot = content
                patch(key, runID) { state in
                    Self.updateReply(&state, id: replyID, content: snapshot, pending: true)
                }
            }
            let finalContent = content
            patch(key, runID) { state in
                Self.updateReply(&state, id: replyID, content: finalContent, pending: false)
                state.asking = false
            }
        } catch {
            let apiError = error as? APIError ?? APIError.network
            let partial = content
            patch(key, runID) { state in
                state.asking = false
                if !(error is CancellationError) { state.askError = apiError }
                // Keep a partial answer; drop an empty one so the question can be retried.
                if partial.isEmpty {
                    state.thread.removeAll { $0.id == replyID }
                } else {
                    Self.updateReply(&state, id: replyID, content: partial, pending: false)
                }
            }
        }
        await settings.refreshUsage()
    }

    private static func updateReply(_ state: inout LookupState, id: Int, content: String, pending: Bool) {
        guard let index = state.thread.firstIndex(where: { $0.id == id }) else { return }
        state.thread[index].content = content
        state.thread[index].pending = pending
    }

    /// Updates the state for `key` if it still belongs to run `runID`.
    private func patch(_ key: String, _ runID: Int, _ update: (inout LookupState) -> Void) {
        guard var state = states[key], state.runID == runID else { return }
        update(&state)
        states[key] = state
    }
}
