import SwiftUI

/// A dictionary entry: headword, reading, part of speech, numbered senses with examples, a usage
/// note, forms and tappable related words. Port of the web's WordEntry.
struct WordEntryView: View {
    let entry: LookupEntry
    let targetLanguage: String
    /// This entry is still streaming in.
    let streaming: Bool
    let onSearch: (String) -> Void

    @Environment(LibraryStore.self) private var library
    @ScaledMetric(relativeTo: .largeTitle) private var headwordSize: CGFloat = 36
    @ScaledMetric(relativeTo: .caption) private var badgeSize: CGFloat = 24

    var body: some View {
        let saved = library.isSaved(headword: entry.headword, targetLanguage: targetLanguage)

        VStack(alignment: .leading, spacing: 0) {
            header(saved: saved)

            if !entry.senses.isEmpty {
                VStack(alignment: .leading, spacing: 18) {
                    ForEach(Array(entry.senses.enumerated()), id: \.offset) { index, sense in
                        senseRow(index: index, sense: sense)
                    }
                }
                .padding(.top, 20)
            }

            if !entry.usage.isEmpty {
                HStack(alignment: .top, spacing: 10) {
                    Image(systemName: "lightbulb")
                        .foregroundStyle(Theme.accent)
                        .accessibilityHidden(true)
                    InlineMarkdownText(text: entry.usage)
                        .font(.subheadline)
                        .foregroundStyle(Theme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(16)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.accentSoft, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                .padding(.top, 24)
                .accessibilityElement(children: .combine)
            }

            let forms = entry.forms.filter { !$0.label.isEmpty && !$0.value.isEmpty }
            if !forms.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    Text(L("entry.forms")).sectionLabelStyle()
                    FlowLayout(spacing: 8, lineSpacing: 8) {
                        ForEach(Array(forms.enumerated()), id: \.offset) { _, form in
                            HStack(alignment: .firstTextBaseline, spacing: 8) {
                                Text(form.label)
                                    .font(.caption)
                                    .foregroundStyle(Theme.inkSecondary)
                                Text(form.value)
                                    .font(.body.weight(.medium))
                                    .foregroundStyle(Theme.ink)
                            }
                            .padding(.horizontal, 12)
                            .padding(.vertical, 6)
                            .overlay(
                                RoundedRectangle(cornerRadius: Theme.chipRadius, style: .continuous)
                                    .strokeBorder(Theme.hairline, lineWidth: 1)
                            )
                            .accessibilityElement(children: .combine)
                        }
                    }
                }
                .padding(.top, 24)
            }

            let related = entry.related.filter { !$0.isEmpty }
            if !related.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    Text(L("entry.seeAlso")).sectionLabelStyle()
                    FlowLayout(spacing: 8, lineSpacing: 8) {
                        ForEach(Array(related.enumerated()), id: \.offset) { _, word in
                            Button(word) { onSearch(word) }
                                .buttonStyle(ChipButtonStyle(prominent: true))
                                .accessibilityHint(L("a11y.lookUpHint"))
                        }
                    }
                }
                .padding(.top, 24)
            }
        }
        .textSelection(.enabled)
        .card()
    }

    private func header(saved: Bool) -> some View {
        HStack(alignment: .top, spacing: 8) {
            VStack(alignment: .leading, spacing: 6) {
                FlowLayout(spacing: 10, lineSpacing: 4) {
                    Text(entry.headword.isEmpty ? " " : entry.headword)
                        .font(.system(size: headwordSize, weight: .medium, design: .serif))
                        .foregroundStyle(Theme.ink)
                        .accessibilityAddTraits(.isHeader)
                    if !entry.reading.isEmpty && entry.reading != entry.headword {
                        Text(entry.reading)
                            .font(.title3)
                            .foregroundStyle(Theme.inkSecondary)
                    }
                    SpeakButton(text: entry.headword, language: targetLanguage)
                }
                if !entry.partOfSpeech.isEmpty {
                    Text(entry.partOfSpeech)
                        .foregroundStyle(Theme.accent)
                        .sectionLabelStyle()
                }
            }
            Spacer(minLength: 0)
            if !entry.headword.isEmpty && !streaming {
                Button {
                    library.toggleSaved(
                        headword: entry.headword,
                        reading: entry.reading,
                        meaning: entry.senses.first?.meaning ?? "",
                        targetLanguage: targetLanguage
                    )
                } label: {
                    Image(systemName: saved ? "star.fill" : "star")
                        .font(.title3)
                        .foregroundStyle(saved ? Theme.star : Theme.inkSecondary)
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(saved ? L("entry.unsave", entry.headword) : L("entry.save", entry.headword))
                .accessibilityAddTraits(saved ? AccessibilityTraits.isSelected : AccessibilityTraits())
                .sensoryFeedback(.selection, trigger: saved)
            }
        }
    }

    private func senseRow(index: Int, sense: LookupSense) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Text(verbatim: "\(index + 1)")
                .font(.caption.weight(.semibold))
                .foregroundStyle(Theme.accent)
                .frame(width: badgeSize, height: badgeSize)
                .background(Circle().fill(Theme.accentSoft))
                .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(sense.meaning)
                        .font(.body.weight(.medium))
                        .foregroundStyle(Theme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    if !sense.note.isEmpty {
                        Text(sense.note)
                            .font(.caption.weight(.medium))
                            .foregroundStyle(Theme.inkSecondary)
                            .padding(.horizontal, 7)
                            .padding(.vertical, 2)
                            .background(Theme.hover, in: RoundedRectangle(cornerRadius: 4, style: .continuous))
                    }
                }
                ForEach(Array(sense.examples.enumerated()), id: \.offset) { _, example in
                    if !example.text.isEmpty {
                        ExampleLine(example: example, language: targetLanguage)
                    }
                }
            }
        }
    }
}

private struct ExampleLine: View {
    let example: LookupExample
    let language: String

    var body: some View {
        HStack(alignment: .top, spacing: 4) {
            VStack(alignment: .leading, spacing: 2) {
                Text(example.text)
                    .font(.body)
                    .foregroundStyle(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                if !example.reading.isEmpty && example.reading != example.text {
                    Text(example.reading)
                        .font(.footnote)
                        .foregroundStyle(Theme.inkSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if !example.translation.isEmpty {
                    Text(example.translation)
                        .font(.subheadline)
                        .foregroundStyle(Theme.inkSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            SpeakButton(text: example.text, language: language)
                .opacity(0.8)
        }
        .padding(.leading, 14)
        .overlay(alignment: .leading) {
            Rectangle().fill(Theme.hairline).frame(width: 2)
        }
        .padding(.top, 8)
    }
}
