import SwiftUI

/// Onboarding until a target language is chosen; then a NavigationStack on compact width
/// (iPhone, narrow iPad split view) or a NavigationSplitView with the library sidebar on
/// regular width. Both share the Router's path, so resizing keeps the current search.
struct RootView: View {
    @Environment(SettingsStore.self) private var settings
    @Environment(AuthService.self) private var auth
    @Environment(StoreManager.self) private var store
    @Environment(Router.self) private var router
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        @Bindable var router = router
        Group {
            if !settings.onboarded {
                OnboardingView()
            } else if sizeClass == .regular {
                RegularShell()
            } else {
                CompactShell()
            }
        }
        .background(Theme.paper.ignoresSafeArea())
        .sheet(item: $router.sheet) { sheet in
            Group {
                switch sheet {
                case .library:
                    LibrarySheet()
                case .settings:
                    SettingsView()
                case .paywall:
                    PaywallView()
                case .auth:
                    AuthView()
                }
            }
            .appEnvironment()
        }
        .task {
            await settings.loadPlans()
            if auth.isSignedIn {
                await settings.handleSignIn()
            } else {
                await settings.refreshUsage()
            }
        }
        .onChange(of: auth.isSignedIn) { _, signedIn in
            Task {
                if signedIn {
                    await settings.handleSignIn()
                    await store.retryUnfinished()
                } else {
                    await settings.handleSignOut()
                }
            }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                Task { await settings.refreshAccount() }
            }
        }
    }
}

/// iPhone and compact-width iPad: one stack, library in a sheet.
private struct CompactShell: View {
    @Environment(Router.self) private var router

    var body: some View {
        @Bindable var router = router
        NavigationStack(path: $router.path) {
            HomeView()
                .navigationDestination(for: SearchRoute.self) { route in
                    ResultScreen(query: route.query)
                }
        }
    }
}

/// Regular width: library sidebar + search/results detail.
private struct RegularShell: View {
    @Environment(Router.self) private var router
    @State private var columnVisibility: NavigationSplitViewVisibility = .automatic

    var body: some View {
        @Bindable var router = router
        NavigationSplitView(columnVisibility: $columnVisibility) {
            LibrarySidebar()
                .navigationSplitViewColumnWidth(min: 260, ideal: 300, max: 380)
        } detail: {
            NavigationStack(path: $router.path) {
                HomeView()
                    .navigationDestination(for: SearchRoute.self) { route in
                        ResultScreen(query: route.query)
                    }
            }
        }
        .navigationSplitViewStyle(.balanced)
    }
}

/// Toolbar shared by the home and result screens: language pair, library (compact) and account.
extension View {
    func mainToolbar() -> some View {
        toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                MainToolbarButtons()
            }
        }
    }
}

private struct MainToolbarButtons: View {
    @Environment(Router.self) private var router
    @Environment(AuthService.self) private var auth
    @Environment(\.horizontalSizeClass) private var sizeClass

    var body: some View {
        HStack(spacing: 4) {
            LanguagePairButton()
            if sizeClass != .regular {
                Button {
                    router.sheet = .library
                } label: {
                    Image(systemName: "books.vertical")
                        .frame(minWidth: 36, minHeight: 36)
                }
                .accessibilityLabel(L("library.open"))
            }
            Button {
                router.sheet = .settings
            } label: {
                Image(systemName: auth.isSignedIn ? "person.crop.circle.fill" : "person.crop.circle")
                    .frame(minWidth: 36, minHeight: 36)
            }
            .accessibilityLabel(L("settings.title"))
        }
    }
}
