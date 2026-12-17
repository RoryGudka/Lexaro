import Foundation
import Observation

/// A recent search.
struct HistoryItem: Codable, Identifiable, Equatable, Hashable, Sendable {
    var query: String
    var targetLanguage: String
    /// Short summary shown under the query, e.g. the first meaning or the translation.
    var summary: String
    var at: Date

    var id: String { "\(targetLanguage.lowercased())|\(query)" }
}

/// A word the learner starred.
struct SavedWord: Codable, Identifiable, Equatable, Hashable, Sendable {
    var headword: String
    var reading: String
    var meaning: String
    var targetLanguage: String
    var at: Date

    var id: String { "\(targetLanguage.lowercased())|\(headword)" }
}

/// Recent searches and starred words, persisted locally (like the web's localStorage library).
@MainActor
@Observable
final class LibraryStore {
    private(set) var history: [HistoryItem] = []
    private(set) var saved: [SavedWord] = []

    private static let maxHistory = 60
    private static let maxSaved = 500
    private static let historyKey = "unidict.history.v1"
    private static let savedKey = "unidict.saved.v1"

    init() {
        history = Self.load([HistoryItem].self, key: Self.historyKey)
        saved = Self.load([SavedWord].self, key: Self.savedKey)
    }

    func addHistory(query: String, targetLanguage: String, summary: String) {
        var next = history.filter { !($0.query == query && $0.targetLanguage == targetLanguage) }
        next.insert(HistoryItem(query: query, targetLanguage: targetLanguage, summary: summary, at: Date()), at: 0)
        history = Array(next.prefix(Self.maxHistory))
        Self.store(history, key: Self.historyKey)
    }

    func removeHistory(_ item: HistoryItem) {
        history.removeAll { $0.id == item.id }
        Self.store(history, key: Self.historyKey)
    }

    func clearHistory() {
        history = []
        Self.store(history, key: Self.historyKey)
    }

    func isSaved(headword: String, targetLanguage: String) -> Bool {
        saved.contains { Self.sameWord($0, headword: headword, targetLanguage: targetLanguage) }
    }

    /// Stars or un-stars a word. Returns true when it is now saved.
    @discardableResult
    func toggleSaved(headword: String, reading: String, meaning: String, targetLanguage: String) -> Bool {
        if isSaved(headword: headword, targetLanguage: targetLanguage) {
            saved.removeAll { Self.sameWord($0, headword: headword, targetLanguage: targetLanguage) }
            Self.store(saved, key: Self.savedKey)
            return false
        }
        let word = SavedWord(headword: headword, reading: reading, meaning: meaning, targetLanguage: targetLanguage, at: Date())
        saved = Array(([word] + saved).prefix(Self.maxSaved))
        Self.store(saved, key: Self.savedKey)
        return true
    }

    func removeSaved(_ word: SavedWord) {
        saved.removeAll { $0.id == word.id }
        Self.store(saved, key: Self.savedKey)
    }

    private static func sameWord(_ word: SavedWord, headword: String, targetLanguage: String) -> Bool {
        word.headword == headword && word.targetLanguage.lowercased() == targetLanguage.lowercased()
    }

    private static func load<T: Decodable>(_ type: T.Type, key: String) -> T where T: RangeReplaceableCollection {
        guard let data = UserDefaults.standard.data(forKey: key),
              let value = try? JSONDecoder().decode(type, from: data)
        else { return T() }
        return value
    }

    private static func store<T: Encodable>(_ value: T, key: String) {
        guard let data = try? JSONEncoder().encode(value) else { return }
        UserDefaults.standard.set(data, forKey: key)
    }
}
