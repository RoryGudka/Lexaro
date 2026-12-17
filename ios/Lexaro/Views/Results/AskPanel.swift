import SwiftUI

/// Follow-up chat about a result, streamed from POST /v1/ask, with suggested questions.
/// Port of the web's AskPanel.
struct AskPanel: View {
    let state: LookupState
    let onAsk: (String) -> Void

    @State private var input = ""
    @FocusState private var focused: Bool
    @ScaledMetric(relativeTo: .body) private var sendSize: CGFloat = 34

    var body: some View {
        let asked = Set(state.thread.filter { $0.role == .user }.map(\.content))
        let suggestions = suggestionsFor(state).filter { !asked.contains($0) }
        let canSend = !input.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !state.asking

        VStack(alignment: .leading, spacing: 14) {
            Label(L("ask.title"), systemImage: "sparkles")
                .font(.body.weight(.semibold))
                .foregroundStyle(Theme.ink)
                .labelStyle(AccentIconLabelStyle())
                .accessibilityAddTraits(.isHeader)

            if !state.thread.isEmpty {
                VStack(alignment: .leading, spacing: 14) {
                    ForEach(state.thread) { message in
                        bubble(message)
                    }
                }
            }

            if let askError = state.askError {
                ErrorNoticeView(error: askError, onRetry: nil)
            }

            if !state.asking && !suggestions.isEmpty {
                FlowLayout(spacing: 8, lineSpacing: 8) {
                    ForEach(suggestions, id: \.self) { suggestion in
                        Button(suggestion) { send(suggestion) }
                            .buttonStyle(ChipButtonStyle())
                    }
                }
            }

            HStack(alignment: .bottom, spacing: 8) {
                TextField(L("ask.placeholder"), text: $input, axis: .vertical)
                    .lineLimit(1...6)
                    .focused($focused)
                    .padding(.vertical, 8)
                    .accessibilityLabel(L("ask.a11y"))
                    .onChange(of: input) { _, value in
                        if value.count > 2000 { input = String(value.prefix(2000)) }
                    }
                Button {
                    send(input)
                } label: {
                    Image(systemName: "arrow.up")
                        .font(.body.weight(.semibold))
                        .foregroundStyle(canSend ? Theme.accentContrast : Theme.inkTertiary)
                        .frame(width: sendSize, height: sendSize)
                        .background(Circle().fill(canSend ? Theme.accent : Theme.hover))
                }
                .buttonStyle(.plain)
                .disabled(!canSend)
                .accessibilityLabel(L("ask.send"))
            }
            .padding(.leading, 16)
            .padding(.trailing, 6)
            .padding(.vertical, 6)
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .strokeBorder(focused ? Theme.accent : Theme.hairline, lineWidth: focused ? 1.5 : 1)
            )
        }
    }

    @ViewBuilder
    private func bubble(_ message: ThreadMessage) -> some View {
        switch message.role {
        case .user:
            HStack {
                Spacer(minLength: 48)
                Text(message.content)
                    .foregroundStyle(Theme.accentContrast)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(
                        UnevenRoundedRectangle(
                            topLeadingRadius: 18,
                            bottomLeadingRadius: 18,
                            bottomTrailingRadius: 4,
                            topTrailingRadius: 18,
                            style: .continuous
                        )
                        .fill(Theme.accent)
                    )
                    .textSelection(.enabled)
            }
        case .assistant:
            Group {
                if message.content.isEmpty {
                    TypingDots()
                } else {
                    MarkdownView(content: message.content)
                        .foregroundStyle(Theme.ink)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                UnevenRoundedRectangle(
                    topLeadingRadius: 4,
                    bottomLeadingRadius: 18,
                    bottomTrailingRadius: 18,
                    topTrailingRadius: 18,
                    style: .continuous
                )
                .fill(Theme.surface)
            )
            .overlay(
                UnevenRoundedRectangle(
                    topLeadingRadius: 4,
                    bottomLeadingRadius: 18,
                    bottomTrailingRadius: 18,
                    topTrailingRadius: 18,
                    style: .continuous
                )
                .stroke(Theme.hairline, lineWidth: 1)
            )
        }
    }

    private func send(_ text: String) {
        let question = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !question.isEmpty, !state.asking else { return }
        onAsk(question)
        input = ""
        focused = false
    }

    /// Suggested questions, chosen like the web: they depend on the result's shape.
    private func suggestionsFor(_ state: LookupState) -> [String] {
        guard let result = state.result else { return [] }
        if result.kind == .word {
            let entries = result.entries
            let entry = entries.first
            let other = entry?.related.first(where: { !$0.isEmpty })
            return [
                entries.count > 1 ? L("ask.suggest.whenEach") : L("ask.suggest.moreExamples"),
                other.map { L("ask.suggest.difference", $0) } ?? L("ask.suggest.formality"),
                (entry?.forms.isEmpty == false) ? L("ask.suggest.formsTable") : L("ask.suggest.collocations"),
                L("ask.suggest.origin"),
            ]
        }
        return [
            L("ask.suggest.grammar"),
            L("ask.suggest.casual"),
            L("ask.suggest.polite"),
            L("ask.suggest.similar"),
        ]
    }
}

/// Label with the icon tinted in the accent color.
struct AccentIconLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 8) {
            configuration.icon.foregroundStyle(Theme.accent)
            configuration.title
        }
    }
}
