import SwiftUI

/// "Look up anything." with the hero search box, sample searches and recent searches.
struct HomeView: View {
    @Environment(SettingsStore.self) private var settings
    @Environment(LibraryStore.self) private var library
    @Environment(LocalizationManager.self) private var localization
    @Environment(Router.self) private var router
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @ScaledMetric(relativeTo: .largeTitle) private var titleSize: CGFloat = 44

    var body: some View {
        let profile = settings.profile
        let locale = localization.locale
        let recent = Array(library.history.filter { $0.targetLanguage == profile.targetLanguage }.prefix(6))

        ScrollView {
            VStack(spacing: 0) {
                Text(InlineMarkdown.accented(L("home.title"), color: Theme.accent))
                    .font(.system(size: sizeClass == .regular ? titleSize * 1.3 : titleSize, weight: .medium, design: .serif))
                    .multilineTextAlignment(.center)
                    .foregroundStyle(Theme.ink)
                    .accessibilityAddTraits(.isHeader)
                    .padding(.bottom, 12)

                Text(L("home.subtitle",
                       Languages.displayName(profile.targetLanguage, locale: locale),
                       Languages.displayName(profile.nativeLanguage, locale: locale)))
                    .font(.body)
                    .foregroundStyle(Theme.inkSecondary)
                    .multilineTextAlignment(.center)
                    .padding(.bottom, 32)

                SearchField(placeholder: L("home.placeholder"), size: .hero) { query in
                    router.search(query)
                }

                VStack(spacing: 10) {
                    Text(L("home.try"))
                        .sectionLabelStyle()
                    FlowLayout(spacing: 8, lineSpacing: 8, alignment: .center) {
                        ForEach(Languages.samples(for: profile.targetLanguage), id: \.self) { sample in
                            Button(sample) { router.search(sample) }
                                .buttonStyle(ChipButtonStyle())
                                .lineLimit(1)
                        }
                    }
                }
                .padding(.top, 32)

                if !recent.isEmpty {
                    VStack(spacing: 10) {
                        Label(L("home.recent"), systemImage: "clock.arrow.circlepath")
                            .sectionLabelStyle()
                        FlowLayout(spacing: 8, lineSpacing: 8, alignment: .center) {
                            ForEach(recent) { item in
                                Button(item.query) { router.search(item.query) }
                                    .buttonStyle(ChipButtonStyle())
                                    .lineLimit(1)
                            }
                        }
                    }
                    .padding(.top, 36)
                }
            }
            .padding(.top, sizeClass == .regular ? 72 : 32)
            .padding(.bottom, 48)
            .readableWidth(680)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Theme.paper.ignoresSafeArea())
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Wordmark(showsName: sizeClass == .regular || !dynamicTypeSize.isAccessibilitySize)
            }
        }
        .mainToolbar()
    }
}
