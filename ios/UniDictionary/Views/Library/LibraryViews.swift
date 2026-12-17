import SwiftUI

private enum LibraryTab: String, CaseIterable, Identifiable {
    case saved
    case history

    var id: String { rawValue }
}

/// Saved words and recent searches as a List. Used in the iPad sidebar and the iPhone sheet.
struct LibraryList: View {
    /// Called with the query to show.
    let onSelect: (String) -> Void

    @Environment(LibraryStore.self) private var library
    @State private var tab: LibraryTab = .saved
    @State private var confirmingClear = false

    var body: some View {
        List {
            Section {
                Picker(L("library.sections"), selection: $tab) {
                    Text(library.saved.isEmpty ? L("library.saved") : L("library.savedCount", library.saved.count))
                        .tag(LibraryTab.saved)
                    Text(L("library.recent"))
                        .tag(LibraryTab.history)
                }
                .pickerStyle(.segmented)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
            }

            switch tab {
            case .saved:
                savedSection
            case .history:
                historySection
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Theme.paper)
        .confirmationDialog(L("library.clearConfirm"), isPresented: $confirmingClear, titleVisibility: .visible) {
            Button(L("library.clear"), role: .destructive) { library.clearHistory() }
            Button(L("common.cancel"), role: .cancel) {}
        }
    }

    @ViewBuilder
    private var savedSection: some View {
        if library.saved.isEmpty {
            EmptyLibraryRow(title: L("library.saved.emptyTitle"), message: L("library.saved.emptyBody"))
        } else {
            Section {
                ForEach(library.saved) { word in
                    Button {
                        onSelect(word.headword)
                    } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            HStack(alignment: .firstTextBaseline, spacing: 8) {
                                Text(word.headword)
                                    .font(.serif(.title3))
                                    .foregroundStyle(Theme.ink)
                                if !word.reading.isEmpty && word.reading != word.headword {
                                    Text(word.reading)
                                        .font(.subheadline)
                                        .foregroundStyle(Theme.inkSecondary)
                                        .lineLimit(1)
                                }
                            }
                            if !word.meaning.isEmpty {
                                Text(word.meaning)
                                    .font(.subheadline)
                                    .foregroundStyle(Theme.inkSecondary)
                                    .lineLimit(2)
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .swipeActions(edge: .trailing) {
                        Button(role: .destructive) {
                            library.removeSaved(word)
                        } label: {
                            Label(L("library.unsave"), systemImage: "star.slash")
                        }
                    }
                    .accessibilityAction(named: Text(L("library.unsave"))) {
                        library.removeSaved(word)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private var historySection: some View {
        if library.history.isEmpty {
            EmptyLibraryRow(title: L("library.history.emptyTitle"), message: L("library.history.emptyBody"))
        } else {
            Section {
                ForEach(library.history) { item in
                    Button {
                        onSelect(item.query)
                    } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(item.query)
                                .font(.body.weight(.medium))
                                .foregroundStyle(Theme.ink)
                                .lineLimit(2)
                            if !item.summary.isEmpty {
                                Text(item.summary)
                                    .font(.subheadline)
                                    .foregroundStyle(Theme.inkSecondary)
                                    .lineLimit(1)
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .swipeActions(edge: .trailing) {
                        Button(role: .destructive) {
                            library.removeHistory(item)
                        } label: {
                            Label(L("library.remove"), systemImage: "trash")
                        }
                    }
                    .accessibilityAction(named: Text(L("library.remove"))) {
                        library.removeHistory(item)
                    }
                }
            }
            Section {
                Button(role: .destructive) {
                    confirmingClear = true
                } label: {
                    Label(L("library.clear"), systemImage: "trash")
                        .frame(maxWidth: .infinity)
                }
            }
        }
    }
}

private struct EmptyLibraryRow: View {
    let title: String
    let message: String

    var body: some View {
        Section {
            VStack(spacing: 6) {
                Text(title)
                    .font(.headline)
                    .foregroundStyle(Theme.ink)
                Text(message)
                    .font(.subheadline)
                    .foregroundStyle(Theme.inkSecondary)
                    .multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 32)
            .listRowBackground(Color.clear)
        }
    }
}

/// Regular width: the library as the split view's sidebar.
struct LibrarySidebar: View {
    @Environment(Router.self) private var router

    var body: some View {
        LibraryList { query in
            router.open(query)
        }
        .navigationTitle(L("library.title"))
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Button {
                    router.goHome()
                } label: {
                    Wordmark(showsName: false)
                }
                .accessibilityLabel(L("nav.home"))
            }
        }
    }
}

/// Compact width: the library in a sheet.
struct LibrarySheet: View {
    @Environment(Router.self) private var router
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            LibraryList { query in
                dismiss()
                router.open(query)
            }
            .navigationTitle(L("library.title"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button(L("common.done")) { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}
