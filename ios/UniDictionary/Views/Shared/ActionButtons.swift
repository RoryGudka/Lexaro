import SwiftUI
import UIKit

/// Pronounces text with the target language's voice; shows "stop" while speaking.
struct SpeakButton: View {
    let text: String
    let language: String
    @Environment(SpeechService.self) private var speech

    var body: some View {
        if !text.isEmpty {
            let speaking = speech.isSpeaking(text)
            Button {
                speech.toggle(text, language: language)
            } label: {
                Image(systemName: speaking ? "stop.circle" : "speaker.wave.2")
                    .font(.body)
                    .foregroundStyle(Theme.inkSecondary)
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(speaking ? L("a11y.stopSpeaking") : L("a11y.pronounce", text))
        }
    }
}

/// Copies text to the clipboard and briefly shows a checkmark.
struct CopyButton: View {
    let text: String
    var label: String?
    @State private var copied = false

    var body: some View {
        Button {
            UIPasteboard.general.string = text
            copied = true
            UIAccessibility.post(notification: .announcement, argument: L("common.copied"))
            Task {
                try? await Task.sleep(for: .seconds(1.5))
                copied = false
            }
        } label: {
            Image(systemName: copied ? "checkmark" : "doc.on.doc")
                .font(.body)
                .foregroundStyle(copied ? Color.green : Theme.inkSecondary)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(text.isEmpty)
        .accessibilityLabel(label ?? L("common.copy"))
    }
}

/// Animated "thinking" dots for a reply that hasn't started streaming.
struct TypingDots: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var animating = false

    var body: some View {
        HStack(spacing: 5) {
            ForEach(0..<3, id: \.self) { index in
                Circle()
                    .fill(Theme.inkTertiary)
                    .frame(width: 6, height: 6)
                    .opacity(animating && !reduceMotion ? 0.25 : 1)
                    .animation(
                        reduceMotion ? nil : Animation.easeInOut(duration: 0.6).repeatForever().delay(Double(index) * 0.2),
                        value: animating
                    )
            }
        }
        .padding(.vertical, 8)
        .onAppear { animating = true }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(L("a11y.thinking"))
    }
}

/// The "u" mark plus the app name.
struct Wordmark: View {
    var showsName = true
    @ScaledMetric(relativeTo: .headline) private var markSize: CGFloat = 28

    var body: some View {
        HStack(spacing: 8) {
            Text(verbatim: "u")
                .font(.system(size: markSize * 0.66, weight: .semibold, design: .serif))
                .italic()
                .foregroundStyle(Theme.accentContrast)
                .frame(width: markSize, height: markSize)
                .background(Theme.accent, in: RoundedRectangle(cornerRadius: markSize * 0.3, style: .continuous))
                .accessibilityHidden(true)
            if showsName {
                Text(verbatim: "Uni-Dictionary")
                    .font(.serif(.headline))
                    .foregroundStyle(Theme.ink)
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel(Text(verbatim: "Uni-Dictionary"))
    }
}
