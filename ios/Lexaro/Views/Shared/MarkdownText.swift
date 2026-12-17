import SwiftUI

/// Inline Markdown (**bold**, *italic*, `code`, links) via AttributedString(markdown:).
enum InlineMarkdown {
    static func attributed(_ text: String) -> AttributedString {
        let options = AttributedString.MarkdownParsingOptions(
            interpretedSyntax: .inlineOnlyPreservingWhitespace,
            failurePolicy: .returnPartiallyParsedIfPossible
        )
        if let parsed = try? AttributedString(markdown: text, options: options) {
            return parsed
        }
        return AttributedString(text)
    }

    /// Markdown with its *emphasized* runs drawn in the accent color (display headings).
    static func accented(_ text: String, color: Color) -> AttributedString {
        var result = attributed(text)
        var ranges: [Range<AttributedString.Index>] = []
        for run in result.runs {
            if let intent = run.inlinePresentationIntent, intent.contains(.emphasized) {
                ranges.append(run.range)
            }
        }
        for range in ranges {
            result[range].foregroundColor = color
        }
        return result
    }
}

/// Short notes with inline Markdown.
struct InlineMarkdownText: View {
    let text: String

    var body: some View {
        Text(InlineMarkdown.attributed(text))
    }
}

/// Block-level Markdown for follow-up answers: headings, paragraphs, bullet and numbered lists,
/// quotes, code blocks and GFM tables. Tolerates partial input while streaming.
struct MarkdownView: View {
    let content: String

    var body: some View {
        let blocks = MarkdownParser.parse(content)
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(blocks.enumerated()), id: \.offset) { _, block in
                blockView(block)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .textSelection(.enabled)
    }

    @ViewBuilder
    private func blockView(_ block: MarkdownBlock) -> some View {
        switch block {
        case let .heading(level, text):
            Text(InlineMarkdown.attributed(text))
                .font(level <= 2 ? Font.headline : Font.subheadline.weight(.semibold))
                .padding(.top, 4)
        case let .paragraph(text):
            Text(InlineMarkdown.attributed(text))
                .font(.body)
                .fixedSize(horizontal: false, vertical: true)
        case let .bullets(items):
            VStack(alignment: .leading, spacing: 6) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(verbatim: "•").foregroundStyle(Theme.accent)
                        Text(InlineMarkdown.attributed(item.text))
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(.leading, CGFloat(item.indent) * 16)
                }
            }
        case let .numbered(items):
            VStack(alignment: .leading, spacing: 6) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(verbatim: "\(item.number).")
                            .monospacedDigit()
                            .foregroundStyle(Theme.accent)
                        Text(InlineMarkdown.attributed(item.text))
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(.leading, CGFloat(item.indent) * 16)
                }
            }
        case let .quote(text):
            HStack(alignment: .top, spacing: 10) {
                Rectangle().fill(Theme.hairline).frame(width: 3)
                Text(InlineMarkdown.attributed(text))
                    .foregroundStyle(Theme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        case let .code(text):
            ScrollView(.horizontal, showsIndicators: false) {
                Text(verbatim: text)
                    .font(.callout.monospaced())
                    .padding(12)
            }
            .background(Theme.hover, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        case let .table(header, rows):
            MarkdownTable(header: header, rows: rows)
        case .rule:
            Divider()
        }
    }
}

private struct MarkdownTable: View {
    let header: [String]
    let rows: [[String]]

    var body: some View {
        let columns = max(header.count, rows.map(\.count).max() ?? 0)
        ScrollView(.horizontal, showsIndicators: false) {
            Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 8) {
                GridRow {
                    ForEach(0..<columns, id: \.self) { column in
                        Text(InlineMarkdown.attributed(cell(header, column)))
                            .font(.subheadline.weight(.semibold))
                    }
                }
                Divider()
                ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                    GridRow {
                        ForEach(0..<columns, id: \.self) { column in
                            Text(InlineMarkdown.attributed(cell(row, column)))
                                .font(.subheadline)
                        }
                    }
                }
            }
            .padding(12)
        }
        .background(Theme.paper, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
    }

    private func cell(_ row: [String], _ index: Int) -> String {
        index < row.count ? row[index] : ""
    }
}

struct MarkdownListItem: Equatable {
    var indent: Int
    var number: Int
    var text: String
}

enum MarkdownBlock: Equatable {
    case heading(level: Int, text: String)
    case paragraph(String)
    case bullets([MarkdownListItem])
    case numbered([MarkdownListItem])
    case quote(String)
    case code(String)
    case table(header: [String], rows: [[String]])
    case rule
}

enum MarkdownParser {
    static func parse(_ content: String) -> [MarkdownBlock] {
        var blocks: [MarkdownBlock] = []
        var paragraph: [String] = []
        var bullets: [MarkdownListItem] = []
        var numbered: [MarkdownListItem] = []
        var quote: [String] = []
        var tableLines: [String] = []
        var code: [String]?

        func flush() {
            if !paragraph.isEmpty {
                blocks.append(.paragraph(paragraph.joined(separator: "\n")))
                paragraph = []
            }
            if !bullets.isEmpty {
                blocks.append(.bullets(bullets))
                bullets = []
            }
            if !numbered.isEmpty {
                blocks.append(.numbered(numbered))
                numbered = []
            }
            if !quote.isEmpty {
                blocks.append(.quote(quote.joined(separator: "\n")))
                quote = []
            }
            if !tableLines.isEmpty {
                blocks.append(contentsOf: table(from: tableLines))
                tableLines = []
            }
        }

        let lines = content.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n")
        for rawLine in lines {
            let trimmed = rawLine.trimmingCharacters(in: .whitespaces)

            if var codeLines = code {
                if trimmed.hasPrefix("```") {
                    blocks.append(.code(codeLines.joined(separator: "\n")))
                    code = nil
                } else {
                    codeLines.append(rawLine)
                    code = codeLines
                }
                continue
            }
            if trimmed.hasPrefix("```") {
                flush()
                code = []
                continue
            }
            if trimmed.isEmpty {
                flush()
                continue
            }
            if trimmed.hasPrefix("|") {
                if tableLines.isEmpty { flush() }
                tableLines.append(trimmed)
                continue
            } else if !tableLines.isEmpty {
                flush()
            }
            if let heading = heading(trimmed) {
                flush()
                blocks.append(heading)
                continue
            }
            if trimmed == "---" || trimmed == "***" || trimmed == "___" {
                flush()
                blocks.append(.rule)
                continue
            }
            let indent = leadingSpaces(rawLine) / 2
            if let text = bulletText(trimmed) {
                if bullets.isEmpty { flush() }
                bullets.append(MarkdownListItem(indent: min(indent, 3), number: 0, text: text))
                continue
            }
            if let item = numberedText(trimmed) {
                if numbered.isEmpty { flush() }
                numbered.append(MarkdownListItem(indent: min(indent, 3), number: item.number, text: item.text))
                continue
            }
            if trimmed.hasPrefix(">") {
                if quote.isEmpty { flush() }
                quote.append(String(trimmed.dropFirst()).trimmingCharacters(in: .whitespaces))
                continue
            }
            // A continuation line of a list item joins that item.
            if !bullets.isEmpty, indent > 0 {
                bullets[bullets.count - 1].text += " " + trimmed
                continue
            }
            if !numbered.isEmpty, indent > 0 {
                numbered[numbered.count - 1].text += " " + trimmed
                continue
            }
            if !bullets.isEmpty || !numbered.isEmpty || !quote.isEmpty { flush() }
            paragraph.append(trimmed)
        }
        if let codeLines = code {
            blocks.append(.code(codeLines.joined(separator: "\n")))
        }
        flush()
        return blocks
    }

    private static func heading(_ line: String) -> MarkdownBlock? {
        var level = 0
        for character in line {
            if character == "#" { level += 1 } else { break }
        }
        guard level >= 1, level <= 6 else { return nil }
        let rest = line.dropFirst(level)
        guard rest.first == " " else { return nil }
        return .heading(level: level, text: rest.trimmingCharacters(in: .whitespaces))
    }

    private static func bulletText(_ line: String) -> String? {
        for marker in ["- ", "* ", "+ ", "• "] where line.hasPrefix(marker) {
            return String(line.dropFirst(marker.count))
        }
        return nil
    }

    private static func numberedText(_ line: String) -> (number: Int, text: String)? {
        var digits = ""
        var index = line.startIndex
        while index < line.endIndex, line[index].isASCII, line[index].isNumber, digits.count < 4 {
            digits.append(line[index])
            index = line.index(after: index)
        }
        guard !digits.isEmpty, index < line.endIndex, line[index] == "." || line[index] == ")" else { return nil }
        let afterMarker = line.index(after: index)
        guard afterMarker < line.endIndex, line[afterMarker] == " " else { return nil }
        let text = String(line[line.index(after: afterMarker)...])
        return (number: Int(digits) ?? 1, text: text)
    }

    private static func leadingSpaces(_ line: String) -> Int {
        var count = 0
        for character in line {
            if character == " " { count += 1 } else if character == "\t" { count += 4 } else { break }
        }
        return count
    }

    private static func table(from lines: [String]) -> [MarkdownBlock] {
        let rows = lines.map(cells)
        guard rows.count >= 2, isSeparator(rows[1]) else {
            return [.paragraph(lines.joined(separator: "\n"))]
        }
        let body = rows.dropFirst(2).filter { !isSeparator($0) }
        return [.table(header: rows[0], rows: Array(body))]
    }

    private static func cells(_ line: String) -> [String] {
        var text = line.trimmingCharacters(in: .whitespaces)
        if text.hasPrefix("|") { text.removeFirst() }
        if text.hasSuffix("|") { text.removeLast() }
        return text.components(separatedBy: "|").map { $0.trimmingCharacters(in: .whitespaces) }
    }

    private static func isSeparator(_ cells: [String]) -> Bool {
        !cells.isEmpty && cells.allSatisfy { cell in
            !cell.isEmpty && cell.allSatisfy { $0 == "-" || $0 == ":" || $0 == " " }
        }
    }
}
