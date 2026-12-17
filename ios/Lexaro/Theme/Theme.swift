import SwiftUI

/// Warm paper palette from the web (frontend/app/_lib/theme.ts). Every color is a named asset
/// with a dark variant.
enum Theme {
    static let paper = Color("Paper")
    static let surface = Color("Surface")
    static let ink = Color("Ink")
    static let inkSecondary = Color("InkSecondary")
    static let inkTertiary = Color("InkTertiary")
    static let hairline = Color("Hairline")
    static let accent = Color("AccentColor")
    static let accentSoft = Color("AccentSoft")
    static let accentContrast = Color("AccentContrast")
    static let warm = Color("Warm")
    static let star = Color("Star")
    static let hover = Color("Hover")

    /// Readable line length on wide screens.
    static let maxContentWidth: CGFloat = 720
    static let cardRadius: CGFloat = 20
    static let chipRadius: CGFloat = 10
}

extension Font {
    /// Editorial serif (New York) for headwords and display text; scales with Dynamic Type.
    static func serif(_ style: Font.TextStyle, weight: Font.Weight = .medium) -> Font {
        .system(style, design: .serif, weight: weight)
    }
}

/// Centers content at a readable width with size-class-aware side margins.
private struct ReadableWidth: ViewModifier {
    @Environment(\.horizontalSizeClass) private var sizeClass
    var maxWidth: CGFloat

    func body(content: Content) -> some View {
        content
            .frame(maxWidth: maxWidth)
            .padding(.horizontal, sizeClass == .regular ? 32 : 16)
            .frame(maxWidth: .infinity)
    }
}

/// White (dark: warm charcoal) rounded card with a hairline border, like the web's result cards.
private struct CardStyle: ViewModifier {
    @Environment(\.horizontalSizeClass) private var sizeClass
    var padding: CGFloat?

    func body(content: Content) -> some View {
        content
            .padding(padding ?? (sizeClass == .regular ? 32 : 20))
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: Theme.cardRadius, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: Theme.cardRadius, style: .continuous)
                    .strokeBorder(Theme.hairline, lineWidth: 1)
            )
    }
}

extension View {
    func readableWidth(_ maxWidth: CGFloat = Theme.maxContentWidth) -> some View {
        modifier(ReadableWidth(maxWidth: maxWidth))
    }

    func card(padding: CGFloat? = nil) -> some View {
        modifier(CardStyle(padding: padding))
    }

    /// Small uppercase section label ("FORMS", "NOTES").
    func sectionLabelStyle() -> some View {
        self
            .font(.caption.weight(.semibold))
            .textCase(.uppercase)
            .tracking(0.8)
            .foregroundStyle(Theme.inkSecondary)
    }
}

/// Capsule chip used for samples, suggestions and related words.
struct ChipButtonStyle: ButtonStyle {
    var prominent = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.subheadline)
            .foregroundStyle(prominent ? Theme.accent : Theme.ink)
            .padding(.horizontal, 14)
            .padding(.vertical, 8)
            .background(
                Capsule().fill(prominent ? Theme.accentSoft : (configuration.isPressed ? Theme.accentSoft : Theme.surface))
            )
            .overlay(
                Capsule().strokeBorder(prominent ? Color.clear : (configuration.isPressed ? Theme.accent : Theme.hairline), lineWidth: 1)
            )
            .contentShape(Capsule())
    }
}

/// Filled pill button in the accent color.
struct PrimaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.semibold))
            .foregroundStyle(isEnabled ? Theme.accentContrast : Theme.inkTertiary)
            .padding(.horizontal, 20)
            .padding(.vertical, 14)
            .frame(maxWidth: .infinity)
            .background(Capsule().fill(isEnabled ? Theme.accent : Theme.hover))
            .opacity(configuration.isPressed ? 0.85 : 1)
            .contentShape(Capsule())
    }
}

/// Outlined pill button.
struct SecondaryButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.semibold))
            .foregroundStyle(Theme.ink)
            .padding(.horizontal, 20)
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity)
            .background(Capsule().fill(configuration.isPressed ? Theme.hover : Theme.surface))
            .overlay(Capsule().strokeBorder(Theme.hairline, lineWidth: 1))
            .contentShape(Capsule())
    }
}
