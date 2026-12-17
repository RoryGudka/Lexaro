import SwiftUI

/// The rounded search box from the web (hero on Home, compact above results).
struct SearchField: View {
    enum Size {
        case hero
        case compact
    }

    let placeholder: String
    var size: Size = .compact
    let onSubmit: (String) -> Void

    @State private var text: String
    @FocusState private var focused: Bool
    @ScaledMetric(relativeTo: .body) private var buttonSize: CGFloat = 36

    private static let maxLength = 500

    init(initialText: String = "", placeholder: String, size: Size = .compact, onSubmit: @escaping (String) -> Void) {
        _text = State(initialValue: initialText)
        self.placeholder = placeholder
        self.size = size
        self.onSubmit = onSubmit
    }

    private var hero: Bool { size == .hero }
    private var radius: CGFloat { hero ? 22 : 16 }
    private var canSubmit: Bool { !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: "magnifyingglass")
                .font(hero ? Font.title3 : Font.body)
                .foregroundStyle(Theme.inkSecondary)
                .accessibilityHidden(true)

            TextField(placeholder, text: $text)
                .font(hero ? Font.title3 : Font.body)
                .foregroundStyle(Theme.ink)
                .focused($focused)
                .submitLabel(.search)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .onSubmit(submit)
                .accessibilityLabel(L("search.a11y"))
                .onChange(of: text) { _, newValue in
                    if newValue.count > Self.maxLength {
                        text = String(newValue.prefix(Self.maxLength))
                    }
                }

            if !text.isEmpty {
                Button {
                    text = ""
                    focused = true
                } label: {
                    Image(systemName: "xmark.circle.fill")
                        .foregroundStyle(Theme.inkTertiary)
                        .frame(minWidth: 32, minHeight: 32)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(L("search.clear"))
            }

            Button(action: submit) {
                Image(systemName: "arrow.right")
                    .font(.body.weight(.semibold))
                    .foregroundStyle(canSubmit ? Theme.accentContrast : Theme.inkTertiary)
                    .frame(width: hero ? buttonSize * 1.15 : buttonSize, height: hero ? buttonSize * 1.15 : buttonSize)
                    .background(Circle().fill(canSubmit ? Theme.accent : Theme.hover))
            }
            .buttonStyle(.plain)
            .disabled(!canSubmit)
            .accessibilityLabel(L("search.submit"))
        }
        .padding(.leading, hero ? 20 : 16)
        .padding(.trailing, 8)
        .padding(.vertical, hero ? 12 : 8)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: radius, style: .continuous)
                .strokeBorder(focused ? Theme.accent : Theme.hairline, lineWidth: focused ? 1.5 : 1)
        )
        .shadow(color: .black.opacity(hero ? 0.08 : 0.03), radius: hero ? 16 : 2, x: 0, y: hero ? 8 : 1)
        .contentShape(Rectangle())
        .onTapGesture { focused = true }
    }

    private func submit() {
        let query = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return }
        focused = false
        onSubmit(query)
        if hero { text = "" }
    }
}
