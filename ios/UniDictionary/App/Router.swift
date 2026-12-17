import Foundation
import Observation

/// A pushed search. Each push is distinct, so searching the same text twice still navigates.
struct SearchRoute: Hashable, Identifiable {
    let id: UUID
    let query: String

    init(query: String) {
        id = UUID()
        self.query = query
    }
}

enum AppSheet: String, Identifiable {
    case library
    case settings
    case paywall
    case auth

    var id: String { rawValue }
}

/// Navigation state shared by the compact (stack) and regular (split view) layouts, so rotating
/// or resizing an iPad window keeps the current search.
@MainActor
@Observable
final class Router {
    var path: [SearchRoute] = []
    var sheet: AppSheet?

    /// Pushes a search (from the search field, a related word or a breakdown chunk).
    func search(_ raw: String) {
        let query = String(raw.trimmingCharacters(in: .whitespacesAndNewlines).prefix(500))
        guard !query.isEmpty else { return }
        if path.last?.query == query { return }
        path.append(SearchRoute(query: query))
    }

    /// Shows a search from the library, replacing the current stack.
    func open(_ raw: String) {
        let query = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return }
        path = [SearchRoute(query: query)]
    }

    func goHome() {
        path.removeAll()
    }
}
