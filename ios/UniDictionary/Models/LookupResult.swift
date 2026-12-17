import Foundation

// The lookup result Claude streams as JSON (backend/src/ai/schema.ts). Every field may be
// missing while the JSON is still streaming in, so these are built leniently from the
// `Any` that PartialJSON returns, with "" / [] for anything not there yet.

struct LookupExample: Equatable, Sendable {
    var text: String
    var reading: String
    var translation: String
}

struct LookupSense: Equatable, Sendable {
    var meaning: String
    var note: String
    var examples: [LookupExample]
}

struct LookupForm: Equatable, Sendable {
    var label: String
    var value: String
}

struct LookupEntry: Equatable, Sendable {
    var headword: String
    var reading: String
    var partOfSpeech: String
    var senses: [LookupSense]
    var forms: [LookupForm]
    var related: [String]
    var usage: String
}

struct BreakdownToken: Equatable, Sendable {
    var text: String
    var reading: String
    var gloss: String
}

struct LookupResult: Equatable, Sendable {
    enum Kind: String, Sendable {
        case word
        case sentence
        case unknown
    }

    /// Nil until the "kind" string has fully streamed in.
    var kind: Kind?
    var queryLanguage: String
    var entries: [LookupEntry]
    var translation: String
    var targetText: String
    var targetReading: String
    var breakdown: [BreakdownToken]
    var notes: [String]
    var message: String

    init(json: Any?) {
        let d = json as? [String: Any] ?? [:]
        kind = (d["kind"] as? String).flatMap(Kind.init(rawValue:))
        queryLanguage = Self.string(d["queryLanguage"])
        entries = Self.array(d["entries"]).map(Self.entry)
        translation = Self.string(d["translation"])
        targetText = Self.string(d["targetText"])
        targetReading = Self.string(d["targetReading"])
        breakdown = Self.array(d["breakdown"]).map { item in
            let t = item as? [String: Any] ?? [:]
            return BreakdownToken(
                text: Self.string(t["text"]),
                reading: Self.string(t["reading"]),
                gloss: Self.string(t["gloss"])
            )
        }
        notes = Self.array(d["notes"]).compactMap { $0 as? String }
        message = Self.string(d["message"])
    }

    /// The query was written in the target language (so the translation goes the other way).
    func queryIsInTarget(_ targetLanguage: String) -> Bool {
        queryLanguage.lowercased() == targetLanguage.lowercased()
    }

    /// Short summary for the history list: the first meaning, or the translation.
    func summary(targetLanguage: String) -> String {
        switch kind {
        case .word:
            guard let entry = entries.first else { return "" }
            let meaning = entry.senses.first?.meaning ?? ""
            return [entry.reading, meaning].filter { !$0.isEmpty }.joined(separator: " · ")
        case .sentence:
            return queryIsInTarget(targetLanguage) ? translation : targetText
        case .unknown, .none:
            return ""
        }
    }

    private static func string(_ value: Any?) -> String {
        value as? String ?? ""
    }

    private static func array(_ value: Any?) -> [Any] {
        value as? [Any] ?? []
    }

    private static func entry(_ value: Any) -> LookupEntry {
        let e = value as? [String: Any] ?? [:]
        return LookupEntry(
            headword: string(e["headword"]),
            reading: string(e["reading"]),
            partOfSpeech: string(e["partOfSpeech"]),
            senses: array(e["senses"]).map { item in
                let s = item as? [String: Any] ?? [:]
                return LookupSense(
                    meaning: string(s["meaning"]),
                    note: string(s["note"]),
                    examples: array(s["examples"]).map { ex in
                        let x = ex as? [String: Any] ?? [:]
                        return LookupExample(
                            text: string(x["text"]),
                            reading: string(x["reading"]),
                            translation: string(x["translation"])
                        )
                    }
                )
            },
            forms: array(e["forms"]).map { item in
                let f = item as? [String: Any] ?? [:]
                return LookupForm(label: string(f["label"]), value: string(f["value"]))
            },
            related: array(e["related"]).compactMap { $0 as? String },
            usage: string(e["usage"])
        )
    }
}
