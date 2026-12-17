import SwiftUI

/// Toolbar pill "EN → JA" (full names on regular width) that opens the language pair editor.
struct LanguagePairButton: View {
    @Environment(SettingsStore.self) private var settings
    @Environment(LocalizationManager.self) private var localization
    @Environment(\.horizontalSizeClass) private var sizeClass
    @State private var showing = false

    var body: some View {
        let profile = settings.profile
        let locale = localization.locale
        let native = Languages.displayName(profile.nativeLanguage, locale: locale)
        let target = Languages.displayName(profile.targetLanguage, locale: locale)
        let compact = sizeClass != .regular

        Button {
            showing = true
        } label: {
            HStack(spacing: 6) {
                Text(compact ? Languages.short(profile.nativeLanguage) : native)
                    .foregroundStyle(Theme.inkSecondary)
                Image(systemName: "arrow.right")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(Theme.inkTertiary)
                Text(compact ? Languages.short(profile.targetLanguage) : target)
                    .foregroundStyle(Theme.ink)
                Image(systemName: "chevron.down")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(Theme.inkSecondary)
            }
            .font(.subheadline.weight(.medium))
            .lineLimit(1)
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .background(Capsule().fill(Theme.surface))
            .overlay(Capsule().strokeBorder(Theme.hairline, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(L("languages.a11y.pair", native, target))
        .popover(isPresented: $showing) {
            LanguagePairEditor()
                .frame(minWidth: 340, idealWidth: 380, minHeight: 360, idealHeight: 460)
                .appEnvironment()
        }
    }
}

/// "I'm learning" / "I speak" rows plus swap; each row opens the language picker.
struct LanguagePairEditor: View {
    @Environment(SettingsStore.self) private var settings
    @Environment(LocalizationManager.self) private var localization
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let profile = settings.profile
        NavigationStack {
            List {
                Section {
                    NavigationLink {
                        LanguagePickerView(title: L("languages.learning.title"), current: profile.targetLanguage) { language in
                            settings.setTargetLanguage(language)
                        }
                    } label: {
                        LanguageRow(label: L("languages.learning"), language: profile.targetLanguage)
                    }
                    NavigationLink {
                        LanguagePickerView(title: L("languages.native.title"), current: profile.nativeLanguage) { language in
                            settings.setNativeLanguage(language)
                        }
                    } label: {
                        LanguageRow(label: L("languages.native"), language: profile.nativeLanguage)
                    }
                } footer: {
                    Text(L("languages.native.footer"))
                }
                Section {
                    Button {
                        settings.swapLanguages()
                    } label: {
                        Label(L("languages.swap"), systemImage: "arrow.up.arrow.down")
                    }
                }
            }
            .navigationTitle(L("languages.title"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button(L("common.done")) { dismiss() }
                }
            }
        }
    }
}

struct LanguageRow: View {
    let label: String
    let language: String
    @Environment(LocalizationManager.self) private var localization

    var body: some View {
        let endonym = Languages.endonym(language)
        VStack(alignment: .leading, spacing: 2) {
            Text(label)
                .font(.caption)
                .foregroundStyle(Theme.inkSecondary)
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(Languages.displayName(language, locale: localization.locale))
                    .font(.body.weight(.semibold))
                    .foregroundStyle(Theme.ink)
                if !endonym.isEmpty {
                    Text(endonym)
                        .font(.subheadline)
                        .foregroundStyle(Theme.inkSecondary)
                }
            }
        }
        .padding(.vertical, 2)
        .accessibilityElement(children: .combine)
    }
}

/// Searchable list of languages; a name we don't list can be used as typed.
struct LanguagePickerView: View {
    let title: String
    let current: String
    let onPick: (String) -> Void

    @Environment(LocalizationManager.self) private var localization
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""

    var body: some View {
        let locale = localization.locale
        let items = filtered(locale: locale)
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        List {
            ForEach(items, id: \.self) { language in
                Button {
                    pick(language)
                } label: {
                    HStack(spacing: 8) {
                        Text(Languages.displayName(language, locale: locale))
                            .foregroundStyle(Theme.ink)
                            .fontWeight(language == current ? Font.Weight.semibold : Font.Weight.regular)
                        let endonym = Languages.endonym(language)
                        if !endonym.isEmpty {
                            Text(endonym)
                                .font(.subheadline)
                                .foregroundStyle(Theme.inkSecondary)
                        }
                        Spacer(minLength: 0)
                        if language == current {
                            Image(systemName: "checkmark")
                                .foregroundStyle(Theme.accent)
                                .accessibilityLabel(L("common.selected"))
                        }
                    }
                    .contentShape(Rectangle())
                }
            }
            if items.isEmpty && !trimmed.isEmpty {
                Button {
                    pick(Languages.canonicalName(trimmed))
                } label: {
                    Text(L("languages.useCustom", String(trimmed.prefix(Languages.maxNameLength))))
                        .foregroundStyle(Theme.accent)
                }
            }
        }
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: Text(L("languages.search")))
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
    }

    private func filtered(locale: Locale) -> [String] {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !q.isEmpty else { return Languages.common }
        let matches = Languages.common.filter { language in
            language.lowercased().contains(q)
                || Languages.endonym(language).lowercased().contains(q)
                || Languages.displayName(language, locale: locale).lowercased().contains(q)
        }
        return matches.sorted { a, b in
            let aPrefix = a.lowercased().hasPrefix(q) || Languages.displayName(a, locale: locale).lowercased().hasPrefix(q)
            let bPrefix = b.lowercased().hasPrefix(q) || Languages.displayName(b, locale: locale).lowercased().hasPrefix(q)
            if aPrefix != bPrefix { return aPrefix }
            return false
        }
    }

    private func pick(_ language: String) {
        onPick(language)
        dismiss()
    }
}
