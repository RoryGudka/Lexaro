import Foundation

/// Language names (English, as sent to the API) and helpers. Port of frontend/app/_lib/languages.ts.
enum Languages {
    /// Language name -> BCP-47 tag, used for speech synthesis and display names. Order matters for
    /// `deviceLanguage()` (first match per language code wins), like the web's object order.
    static let tagPairs: [(name: String, tag: String)] = [
        ("English", "en-US"),
        ("Japanese", "ja-JP"),
        ("Chinese", "zh-CN"),
        ("Chinese (Mandarin)", "zh-CN"),
        ("Chinese (Cantonese)", "zh-HK"),
        ("Cantonese", "zh-HK"),
        ("Korean", "ko-KR"),
        ("Spanish", "es-ES"),
        ("French", "fr-FR"),
        ("German", "de-DE"),
        ("Italian", "it-IT"),
        ("Portuguese", "pt-BR"),
        ("Russian", "ru-RU"),
        ("Arabic", "ar-SA"),
        ("Hindi", "hi-IN"),
        ("Bengali", "bn-IN"),
        ("Urdu", "ur-PK"),
        ("Turkish", "tr-TR"),
        ("Vietnamese", "vi-VN"),
        ("Thai", "th-TH"),
        ("Indonesian", "id-ID"),
        ("Malay", "ms-MY"),
        ("Tagalog", "fil-PH"),
        ("Dutch", "nl-NL"),
        ("Swedish", "sv-SE"),
        ("Norwegian", "nb-NO"),
        ("Danish", "da-DK"),
        ("Finnish", "fi-FI"),
        ("Polish", "pl-PL"),
        ("Czech", "cs-CZ"),
        ("Slovak", "sk-SK"),
        ("Hungarian", "hu-HU"),
        ("Romanian", "ro-RO"),
        ("Bulgarian", "bg-BG"),
        ("Greek", "el-GR"),
        ("Ukrainian", "uk-UA"),
        ("Hebrew", "he-IL"),
        ("Persian", "fa-IR"),
        ("Swahili", "sw-KE"),
        ("Tamil", "ta-IN"),
        ("Telugu", "te-IN"),
        ("Marathi", "mr-IN"),
        ("Gujarati", "gu-IN"),
        ("Punjabi", "pa-IN"),
        ("Croatian", "hr-HR"),
        ("Serbian", "sr-RS"),
        ("Catalan", "ca-ES"),
        ("Icelandic", "is-IS"),
        ("Irish", "ga-IE"),
        ("Welsh", "cy-GB"),
        ("Latin", "la"),
        ("Esperanto", "eo"),
    ]

    private static let tagsByLowercasedName: [String: String] = {
        var map: [String: String] = [:]
        for pair in tagPairs where map[pair.name.lowercased()] == nil {
            map[pair.name.lowercased()] = pair.tag
        }
        return map
    }()

    /// Every known language name, alphabetical.
    static let common: [String] = tagPairs.map { $0.name }.sorted {
        $0.localizedCaseInsensitiveCompare($1) == .orderedAscending
    }

    /// Languages offered as one-tap choices when a new learner picks what they're studying.
    static let popularTargets = [
        "Japanese", "Spanish", "French", "Korean", "Chinese", "German", "Italian", "Portuguese",
    ]

    static let maxNameLength = 40

    static func tag(for name: String) -> String? {
        tagsByLowercasedName[name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()]
    }

    /// Short label for compact UI, e.g. "Japanese" -> "JA".
    static func short(_ name: String) -> String {
        if let tag = tag(for: name), let code = tag.split(separator: "-").first {
            return String(code).uppercased()
        }
        return String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(3)).uppercased()
    }

    /// The canonical spelling of a typed language name, or the typed name capitalized.
    static func canonicalName(_ typed: String) -> String {
        let trimmed = String(typed.trimmingCharacters(in: .whitespacesAndNewlines).prefix(maxNameLength))
        if let known = common.first(where: { $0.lowercased() == trimmed.lowercased() }) {
            return known
        }
        guard let first = trimmed.first else { return trimmed }
        return String(first).uppercased() + trimmed.dropFirst()
    }

    /// Example searches shown on the home screen: a word, an expression and a sentence.
    static func samples(for targetLanguage: String) -> [String] {
        let samples: [String: [String]] = [
            "japanese": ["木漏れ日", "to miss someone", "お疲れ様です", "雨が降りそうだから傘を持っていこう"],
            "chinese": ["加油", "to miss someone", "马马虎虎", "我们明天一起去吃火锅吧"],
            "korean": ["눈치", "to miss someone", "수고하셨습니다", "주말에 뭐 할 거예요?"],
            "spanish": ["sobremesa", "to miss someone", "echar de menos", "¿Me podrías recomendar un buen restaurante?"],
            "french": ["flâner", "to miss someone", "avoir le cafard", "On se retrouve devant le café à midi ?"],
            "german": ["Feierabend", "to miss someone", "Schadenfreude", "Ich hätte gern einen Kaffee zum Mitnehmen."],
            "italian": ["magari", "to miss someone", "in bocca al lupo", "Ci vediamo stasera per un aperitivo?"],
            "portuguese": ["saudade", "to miss someone", "fazer um lanche", "Você sabe onde fica a estação de metrô?"],
        ]
        let key = targetLanguage.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return samples[key] ?? ["hello", "to miss someone", "thank you very much", "Where is the nearest station?"]
    }

    /// The device's preferred language as a language name we know, e.g. "ja-JP" -> "Japanese".
    /// `Locale.preferredLanguages` reflects the per-app language chosen in iOS Settings.
    static func deviceLanguage(preferred: [String] = Locale.preferredLanguages) -> String? {
        for identifier in preferred {
            let lower = identifier.lowercased()
            let parts = lower.split(separator: "-").map(String.init)
            guard let code = parts.first else { continue }
            if code == "zh" {
                // Spec: Traditional Chinese UI is tied to Cantonese; Hong Kong / Macau users get it.
                if parts.contains("hk") || parts.contains("mo") { return "Chinese (Cantonese)" }
                return "Chinese"
            }
            if code == "yue" { return "Chinese (Cantonese)" }
            let normalizedCode = code == "no" || code == "nn" ? "nb" : (code == "tl" ? "fil" : code)
            if let match = tagPairs.first(where: { $0.tag.split(separator: "-").first.map(String.init) == normalizedCode }) {
                return match.name
            }
        }
        return nil
    }

    /// UI locale for an explanations language (spec section 4), or nil for languages the app
    /// has no translation for (English UI is used then).
    static func uiLocale(for languageName: String) -> String? {
        switch languageName.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
        case "english": return "en"
        case "spanish": return "es"
        case "french": return "fr"
        case "german": return "de"
        case "italian": return "it"
        case "portuguese": return "pt"
        case "russian": return "ru"
        case "turkish": return "tr"
        case "japanese": return "ja"
        case "korean": return "ko"
        case "chinese", "chinese (mandarin)", "mandarin": return "zh-Hans"
        case "chinese (cantonese)", "cantonese": return "zh-Hant"
        case "vietnamese": return "vi"
        case "indonesian": return "id"
        default: return nil
        }
    }

    /// A language's name in its own language, e.g. "Japanese" -> "日本語". "" when unknown or identical.
    static func endonym(_ name: String) -> String {
        guard let tag = tag(for: name) else { return "" }
        let code = languageCode(for: name, tag: tag)
        let locale = Locale(identifier: tag)
        guard let native = locale.localizedString(forLanguageCode: code), !native.isEmpty else { return "" }
        let capitalized = capitalizeFirst(native, locale: locale)
        return capitalized.lowercased() == name.lowercased() ? "" : capitalized
    }

    /// The language's name in the UI language, e.g. "Japanese" -> "japonés" -> "Japonés".
    /// Falls back to the stored English name.
    static func displayName(_ name: String, locale: Locale) -> String {
        guard let tag = tag(for: name) else { return name }
        let code = languageCode(for: name, tag: tag)
        guard let localized = locale.localizedString(forLanguageCode: code), !localized.isEmpty else { return name }
        return capitalizeFirst(localized, locale: locale)
    }

    private static func languageCode(for name: String, tag: String) -> String {
        let lower = name.lowercased()
        if lower == "chinese (cantonese)" || lower == "cantonese" { return "yue" }
        return tag.split(separator: "-").first.map(String.init) ?? tag
    }

    private static func capitalizeFirst(_ text: String, locale: Locale) -> String {
        guard let first = text.first else { return text }
        return String(first).uppercased(with: locale) + text.dropFirst()
    }
}
