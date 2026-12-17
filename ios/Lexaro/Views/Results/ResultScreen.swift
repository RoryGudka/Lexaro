import SwiftUI

/// A search result: the pinned search box, then entries / sentence / message as they stream in,
/// then the follow-up chat. Port of the web's DictionaryApp result layout.
struct ResultScreen: View {
    let query: String

    @Environment(SettingsStore.self) private var settings
    @Environment(LookupStore.self) private var lookups
    @Environment(LocalizationManager.self) private var localization
    @Environment(Router.self) private var router

    var body: some View {
        let languages = settings.profile
        let key = LookupStore.key(query: query, languages: languages)
        let state = lookups.states[key]
        let locale = localization.locale

        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                content(state: state, languages: languages)
            }
            .padding(.top, 8)
            .padding(.bottom, 48)
            .readableWidth()
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Theme.paper.ignoresSafeArea())
        .safeAreaInset(edge: .top, spacing: 0) {
            SearchField(
                initialText: query,
                placeholder: L("result.placeholder",
                               Languages.displayName(languages.targetLanguage, locale: locale),
                               Languages.displayName(languages.nativeLanguage, locale: locale))
            ) { next in
                router.search(next)
            }
            .id(query)
            .readableWidth()
            .padding(.top, 8)
            .padding(.bottom, 12)
            .background(Theme.paper)
        }
        .navigationTitle(Text(verbatim: query))
        .navigationBarTitleDisplayMode(.inline)
        .mainToolbar()
        .task(id: key) {
            lookups.lookup(query, languages: languages)
        }
    }

    @ViewBuilder
    private func content(state: LookupState?, languages: Profile) -> some View {
        let result = state?.result
        let streaming = state?.status == .streaming
        let targetLanguage = state?.languages.targetLanguage ?? languages.targetLanguage
        let entries = result?.kind == .word ? (result?.entries ?? []).filter { !$0.headword.isEmpty } : []

        if let state, let error = state.error, result == nil {
            ErrorNoticeView(error: error) { lookups.retry(state) }
        }

        if state == nil || (streaming && (result == nil || result?.kind == nil || (result?.kind == .word && entries.isEmpty))) {
            ResultSkeleton()
        }

        ForEach(Array(entries.enumerated()), id: \.offset) { index, entry in
            WordEntryView(
                entry: entry,
                targetLanguage: targetLanguage,
                streaming: streaming && index == entries.count - 1
            ) { word in
                router.search(word)
            }
        }

        if let result, result.kind == .sentence {
            SentenceView(result: result, targetLanguage: targetLanguage) { chunk in
                router.search(chunk)
            }
        }

        if let result, result.kind == .unknown, !streaming {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: "info.circle")
                    .foregroundStyle(Theme.accent)
                    .accessibilityHidden(true)
                Text(result.message.isEmpty ? L("result.unknown") : result.message)
                    .foregroundStyle(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .card(padding: 16)
        }

        if let state, let error = state.error, result != nil {
            ErrorNoticeView(error: error) { lookups.retry(state) }
        }

        if let state, state.status == .done, let result, result.kind != nil, result.kind != .unknown {
            AskPanel(state: state) { question in
                lookups.ask(question, key: state.key)
            }
            .padding(.top, 16)
        }

        if streaming, result?.kind != nil {
            Text(L("result.writing"))
                .font(.footnote)
                .foregroundStyle(Theme.inkTertiary)
                .frame(maxWidth: .infinity)
                .accessibilityHidden(true)
        }
    }
}
