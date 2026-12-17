import SwiftUI

/// First launch: "What are you learning?" with a language search and popular choices.
/// Explanations (and the app's UI) default to the device language and can be changed here.
struct OnboardingView: View {
    @Environment(SettingsStore.self) private var settings
    @Environment(LocalizationManager.self) private var localization
    @Environment(\.horizontalSizeClass) private var sizeClass
    @ScaledMetric(relativeTo: .largeTitle) private var titleSize: CGFloat = 40
    @State private var input = ""
    @State private var choosingNative = false
    @FocusState private var focused: Bool

    var body: some View {
        let native = settings.profile.nativeLanguage
        let locale = localization.locale
        let trimmed = input.trimmingCharacters(in: .whitespacesAndNewlines)
        let suggestions = suggestionsFor(trimmed, excluding: native, locale: locale)

        ScrollView {
            VStack(spacing: 0) {
                Wordmark(showsName: false)
                    .padding(.bottom, 20)

                Text(L("onboarding.welcome"))
                    .foregroundStyle(Theme.accent)
                    .sectionLabelStyle()
                    .padding(.bottom, 12)

                Text(InlineMarkdown.accented(L("onboarding.title"), color: Theme.accent))
                    .font(.system(size: sizeClass == .regular ? titleSize * 1.3 : titleSize, weight: .medium, design: .serif))
                    .multilineTextAlignment(.center)
                    .foregroundStyle(Theme.ink)
                    .accessibilityAddTraits(.isHeader)
                    .padding(.bottom, 12)

                Text(L("onboarding.subtitle"))
                    .font(.body)
                    .foregroundStyle(Theme.inkSecondary)
                    .multilineTextAlignment(.center)
                    .padding(.bottom, 28)

                languageField(trimmed: trimmed)

                if focused && !suggestions.isEmpty {
                    VStack(spacing: 0) {
                        ForEach(suggestions, id: \.self) { language in
                            Button {
                                choose(language)
                            } label: {
                                HStack(spacing: 10) {
                                    Text(Languages.displayName(language, locale: locale))
                                        .foregroundStyle(Theme.ink)
                                    let endonym = Languages.endonym(language)
                                    if !endonym.isEmpty {
                                        Text(endonym).foregroundStyle(Theme.inkSecondary)
                                    }
                                    Spacer(minLength: 0)
                                }
                                .padding(.horizontal, 20)
                                .padding(.vertical, 12)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            if language != suggestions.last {
                                Divider().padding(.leading, 20)
                            }
                        }
                    }
                    .background(Theme.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Theme.hairline, lineWidth: 1))
                    .padding(.top, 8)
                }

                Text(L("onboarding.popular"))
                    .sectionLabelStyle()
                    .padding(.top, 36)
                    .padding(.bottom, 12)

                LazyVGrid(columns: [GridItem(.adaptive(minimum: 140), spacing: 10)], spacing: 10) {
                    ForEach(Languages.popularTargets.filter { $0.lowercased() != native.lowercased() }, id: \.self) { language in
                        Button {
                            choose(language)
                        } label: {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(Languages.displayName(language, locale: locale))
                                    .font(.body.weight(.semibold))
                                    .foregroundStyle(Theme.ink)
                                Text(Languages.endonym(language).isEmpty ? " " : Languages.endonym(language))
                                    .font(.subheadline)
                                    .foregroundStyle(Theme.inkSecondary)
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, 16)
                            .padding(.vertical, 12)
                            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Theme.hairline, lineWidth: 1))
                            .contentShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                        }
                        .buttonStyle(.plain)
                    }
                }

                VStack(spacing: 6) {
                    Text(L("onboarding.explanationsIn", Languages.displayName(native, locale: locale)))
                        .font(.subheadline)
                        .foregroundStyle(Theme.inkSecondary)
                        .multilineTextAlignment(.center)
                    Button(L("common.change")) { choosingNative = true }
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.accent)
                }
                .padding(.top, 36)
            }
            .padding(.top, sizeClass == .regular ? 72 : 40)
            .padding(.bottom, 48)
            .readableWidth(640)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Theme.paper.ignoresSafeArea())
        .sheet(isPresented: $choosingNative) {
            NavigationStack {
                LanguagePickerView(title: L("languages.native.title"), current: native) { language in
                    settings.previewNativeLanguage(language)
                }
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button(L("common.cancel")) { choosingNative = false }
                    }
                }
            }
            .appEnvironment()
        }
    }

    private func languageField(trimmed: String) -> some View {
        HStack(spacing: 10) {
            Image(systemName: "magnifyingglass")
                .font(.title3)
                .foregroundStyle(Theme.inkSecondary)
                .accessibilityHidden(true)
            TextField(L("onboarding.searchPlaceholder"), text: $input)
                .font(.title3)
                .focused($focused)
                .submitLabel(.go)
                .textInputAutocapitalization(.words)
                .autocorrectionDisabled()
                .onSubmit { choose(trimmed) }
                .accessibilityLabel(L("onboarding.searchA11y"))
                .onChange(of: input) { _, value in
                    if value.count > Languages.maxNameLength {
                        input = String(value.prefix(Languages.maxNameLength))
                    }
                }
            Button {
                choose(trimmed)
            } label: {
                Image(systemName: "arrow.right")
                    .font(.body.weight(.semibold))
                    .foregroundStyle(trimmed.isEmpty ? Theme.inkTertiary : Theme.accentContrast)
                    .frame(width: 42, height: 42)
                    .background(Circle().fill(trimmed.isEmpty ? Theme.hover : Theme.accent))
            }
            .buttonStyle(.plain)
            .disabled(trimmed.isEmpty)
            .accessibilityLabel(L("common.continue"))
        }
        .padding(.leading, 20)
        .padding(.trailing, 10)
        .padding(.vertical, 10)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 22, style: .continuous)
                .strokeBorder(focused ? Theme.accent : Theme.hairline, lineWidth: focused ? 1.5 : 1)
        )
        .shadow(color: .black.opacity(0.08), radius: 16, x: 0, y: 8)
    }

    private func suggestionsFor(_ text: String, excluding native: String, locale: Locale) -> [String] {
        let q = text.lowercased()
        guard !q.isEmpty else { return [] }
        let matches = Languages.common.filter { language in
            language.lowercased() != native.lowercased()
                && (language.lowercased().hasPrefix(q)
                    || Languages.displayName(language, locale: locale).lowercased().hasPrefix(q)
                    || Languages.endonym(language).lowercased().hasPrefix(q))
        }
        return Array(matches.prefix(6))
    }

    private func choose(_ raw: String) {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        focused = false
        let target = Languages.canonicalName(trimmed)
        var native = settings.profile.nativeLanguage
        if target.lowercased() == native.lowercased() {
            native = target.lowercased() == "english" ? "Japanese" : "English"
        }
        settings.completeOnboarding(nativeLanguage: native, targetLanguage: target)
    }
}
