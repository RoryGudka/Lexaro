import SwiftUI

/// A sentence result: the translation (or the target-language version), a tappable word-by-word
/// breakdown and short grammar notes. Port of the web's SentenceView.
struct SentenceView: View {
    let result: LookupResult
    let targetLanguage: String
    let onSearch: (String) -> Void

    @Environment(LocalizationManager.self) private var localization
    @ScaledMetric(relativeTo: .title) private var displaySize: CGFloat = 28
    @ScaledMetric(relativeTo: .body) private var chipMaxWidth: CGFloat = 200

    var body: some View {
        let queryInTarget = result.queryIsInTarget(targetLanguage)
        let breakdown = result.breakdown.filter { !$0.text.isEmpty }
        let notes = result.notes.filter { !$0.isEmpty }

        VStack(alignment: .leading, spacing: 0) {
            if queryInTarget {
                Text(L("sentence.translation")).sectionLabelStyle()
                HStack(alignment: .top, spacing: 4) {
                    Text(result.translation.isEmpty ? " " : result.translation)
                        .font(.system(size: displaySize, weight: .regular, design: .serif))
                        .foregroundStyle(Theme.ink)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .fixedSize(horizontal: false, vertical: true)
                    CopyButton(text: result.translation, label: L("sentence.copyTranslation"))
                }
                .padding(.top, 8)
            } else {
                Text(L("sentence.inLanguage", Languages.displayName(targetLanguage, locale: localization.locale)))
                    .sectionLabelStyle()
                HStack(alignment: .top, spacing: 0) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(displayTarget)
                            .font(.system(size: displaySize, weight: .regular, design: .serif))
                            .foregroundStyle(Theme.ink)
                            .fixedSize(horizontal: false, vertical: true)
                        if !result.targetReading.isEmpty && result.targetReading != result.targetText {
                            Text(result.targetReading)
                                .foregroundStyle(Theme.inkSecondary)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    SpeakButton(text: result.targetText, language: targetLanguage)
                    CopyButton(text: result.targetText)
                }
                .padding(.top, 8)
            }

            if !breakdown.isEmpty {
                HStack(spacing: 4) {
                    Text(L("sentence.wordByWord")).sectionLabelStyle()
                    if queryInTarget {
                        SpeakButton(text: result.targetText, language: targetLanguage)
                    }
                }
                .padding(.top, 28)
                .padding(.bottom, 8)

                FlowLayout(spacing: 6, lineSpacing: 6, maxItemWidth: chipMaxWidth) {
                    ForEach(Array(breakdown.enumerated()), id: \.offset) { _, token in
                        if Self.isPunctuation(token.text) {
                            Text(token.text)
                                .font(.title3)
                                .foregroundStyle(Theme.inkSecondary)
                                .padding(.horizontal, 2)
                                .padding(.vertical, 18)
                                .accessibilityHidden(true)
                        } else {
                            Button {
                                onSearch(token.text)
                            } label: {
                                BreakdownChip(token: token)
                            }
                            .buttonStyle(BreakdownButtonStyle())
                            .accessibilityElement(children: .ignore)
                            .accessibilityLabel(token.gloss.isEmpty ? token.text : "\(token.text), \(token.gloss)")
                            .accessibilityHint(L("a11y.lookUpHint"))
                        }
                    }
                }
            }

            if !notes.isEmpty {
                Text(L("sentence.notes"))
                    .sectionLabelStyle()
                    .padding(.top, 28)
                    .padding(.bottom, 8)
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(Array(notes.enumerated()), id: \.offset) { _, note in
                        HStack(alignment: .firstTextBaseline, spacing: 10) {
                            Text(verbatim: "•")
                                .foregroundStyle(Theme.accent)
                                .accessibilityHidden(true)
                            InlineMarkdownText(text: note)
                                .font(.callout)
                                .foregroundStyle(Theme.ink)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
            }
        }
        .textSelection(.enabled)
        .card()
    }

    private var displayTarget: String {
        if !result.targetText.isEmpty { return result.targetText }
        if !result.translation.isEmpty { return result.translation }
        return " "
    }

    static func isPunctuation(_ text: String) -> Bool {
        let set = CharacterSet.punctuationCharacters.union(.symbols).union(.whitespacesAndNewlines)
        return !text.isEmpty && text.unicodeScalars.allSatisfy { set.contains($0) }
    }
}

private struct BreakdownChip: View {
    let token: BreakdownToken

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(token.reading.isEmpty || token.reading == token.text ? " " : token.reading)
                .font(.caption)
                .foregroundStyle(Theme.inkSecondary)
                .lineLimit(1)
            Text(token.text)
                .font(.title3.weight(.medium))
                .foregroundStyle(Theme.ink)
            if !token.gloss.isEmpty {
                Text(token.gloss)
                    .font(.caption)
                    .foregroundStyle(Theme.accent)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .multilineTextAlignment(.leading)
        .padding(.horizontal, 10)
        .padding(.vertical, 7)
    }
}

private struct BreakdownButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(
                RoundedRectangle(cornerRadius: Theme.chipRadius, style: .continuous)
                    .fill(configuration.isPressed ? Theme.accentSoft : Color.clear)
            )
            .overlay(
                RoundedRectangle(cornerRadius: Theme.chipRadius, style: .continuous)
                    .strokeBorder(configuration.isPressed ? Theme.accent : Theme.hairline, lineWidth: 1)
            )
            .contentShape(RoundedRectangle(cornerRadius: Theme.chipRadius, style: .continuous))
    }
}
