import Foundation

/// Swift port of frontend/app/_lib/partialJson.ts.
///
/// Parses a JSON document that is still streaming in, returning the most complete value it
/// can (or nil). An unterminated string value is kept so text appears as it streams; anything
/// else incomplete (a half-written key, a dangling comma) is dropped back to the last
/// complete value.
///
/// Works on UTF-8 bytes: every structural character is ASCII and never appears inside a
/// multi-byte sequence, so byte positions taken at structural characters are valid cut points.
enum PartialJSON {
    private struct Frame {
        /// True for "}" (object), false for "]" (array).
        var isObject: Bool
        var expectKey: Bool
    }

    private static let quote = UInt8(ascii: "\"")
    private static let backslash = UInt8(ascii: "\\")
    private static let openBrace = UInt8(ascii: "{")
    private static let closeBrace = UInt8(ascii: "}")
    private static let openBracket = UInt8(ascii: "[")
    private static let closeBracket = UInt8(ascii: "]")
    private static let colon = UInt8(ascii: ":")
    private static let comma = UInt8(ascii: ",")

    static func parse(_ text: String) -> Any? {
        let bytes = Array(text.utf8)
        var stack: [Frame] = []
        var inString = false
        var stringIsKey = false
        var escaped = false
        var safePos: Int?
        var safeClosers = ""

        func closers() -> String {
            var result = ""
            for frame in stack.reversed() {
                result += frame.isObject ? "}" : "]"
            }
            return result
        }

        for i in 0..<bytes.count {
            let ch = bytes[i]
            if inString {
                if escaped {
                    escaped = false
                } else if ch == backslash {
                    escaped = true
                } else if ch == quote {
                    inString = false
                    if !stringIsKey {
                        safePos = i + 1
                        safeClosers = closers()
                    }
                }
                continue
            }
            switch ch {
            case quote:
                inString = true
                if let top = stack.last {
                    stringIsKey = top.isObject && top.expectKey
                } else {
                    stringIsKey = false
                }
            case openBrace, openBracket:
                let isObject = ch == openBrace
                stack.append(Frame(isObject: isObject, expectKey: isObject))
                safePos = i + 1
                safeClosers = closers()
            case closeBrace, closeBracket:
                if !stack.isEmpty { stack.removeLast() }
                safePos = i + 1
                safeClosers = closers()
            case colon:
                if !stack.isEmpty { stack[stack.count - 1].expectKey = false }
            case comma:
                if let top = stack.last, top.isObject {
                    stack[stack.count - 1].expectKey = true
                }
            default:
                break
            }
        }

        if stack.isEmpty && !inString, let whole = attempt(bytes) {
            return whole
        }

        if inString && !stringIsKey {
            // Drop a dangling escape (or a partial \u sequence) before closing the string.
            var body = Array(bytes[0..<droppingDanglingEscape(bytes)])
            body.append(quote)
            body.append(contentsOf: Array(closers().utf8))
            if let closed = attempt(body) { return closed }
        }

        if let safePos {
            var trimmed = Array(bytes[0..<safePos])
            trimTrailingComma(&trimmed)
            trimmed.append(contentsOf: Array(safeClosers.utf8))
            if let fallback = attempt(trimmed) { return fallback }
        }
        return nil
    }

    private static func attempt(_ bytes: [UInt8]) -> Any? {
        guard !bytes.isEmpty else { return nil }
        return try? JSONSerialization.jsonObject(with: Data(bytes), options: [.fragmentsAllowed])
    }

    /// Mirrors `text.replace(/\\u[0-9a-fA-F]{0,3}$|\\$/, "")`: returns the length to keep.
    private static func droppingDanglingEscape(_ bytes: [UInt8]) -> Int {
        let n = bytes.count
        // Leftmost match wins, so prefer "\u" plus 0-3 hex digits at the end.
        var hexCount = 0
        var j = n - 1
        while j >= 0, hexCount < 3, isHex(bytes[j]) {
            hexCount += 1
            j -= 1
        }
        // Try every split so that "\u" + k hex digits (k <= hexCount) ends the text.
        for k in stride(from: hexCount, through: 0, by: -1) {
            let uIndex = n - 1 - k
            let slashIndex = uIndex - 1
            if slashIndex >= 0, bytes[uIndex] == UInt8(ascii: "u"), bytes[slashIndex] == backslash {
                return slashIndex
            }
        }
        if n > 0, bytes[n - 1] == backslash {
            return n - 1
        }
        return n
    }

    private static func isHex(_ byte: UInt8) -> Bool {
        (byte >= 48 && byte <= 57) || (byte >= 65 && byte <= 70) || (byte >= 97 && byte <= 102)
    }

    /// Mirrors `.replace(/,\s*$/, "")`.
    private static func trimTrailingComma(_ bytes: inout [UInt8]) {
        var j = bytes.count - 1
        while j >= 0, isWhitespace(bytes[j]) { j -= 1 }
        if j >= 0, bytes[j] == comma {
            bytes.removeSubrange(j..<bytes.count)
        }
    }

    private static func isWhitespace(_ byte: UInt8) -> Bool {
        byte == 0x20 || byte == 0x09 || byte == 0x0A || byte == 0x0D || byte == 0x0B || byte == 0x0C
    }
}
