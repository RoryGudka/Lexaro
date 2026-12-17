import SwiftUI

/// Placeholder card while the first fields stream in.
struct ResultSkeleton: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var dim = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            bar(width: 0.38, height: 34)
            bar(width: 0.22, height: 12)
                .padding(.bottom, 14)
            ForEach(0..<2, id: \.self) { index in
                HStack(alignment: .top, spacing: 12) {
                    Circle().fill(Theme.hover).frame(width: 24, height: 24)
                    VStack(alignment: .leading, spacing: 8) {
                        bar(width: index == 0 ? 0.7 : 0.55, height: 16)
                        bar(width: 0.85, height: 12)
                        bar(width: 0.6, height: 12)
                    }
                }
                .padding(.bottom, 10)
            }
        }
        .opacity(dim ? 0.55 : 1)
        .animation(reduceMotion ? nil : Animation.easeInOut(duration: 0.9).repeatForever(), value: dim)
        .onAppear { dim = true }
        .card()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(L("result.loading"))
    }

    private func bar(width fraction: CGFloat, height: CGFloat) -> some View {
        GeometryReader { proxy in
            RoundedRectangle(cornerRadius: 6, style: .continuous)
                .fill(Theme.hover)
                .frame(width: proxy.size.width * fraction, height: height)
        }
        .frame(height: height)
    }
}

/// A failed lookup or follow-up. Usage limits get the upsell card instead.
struct ErrorNoticeView: View {
    let error: APIError
    let onRetry: (() -> Void)?

    var body: some View {
        if error.isLimit {
            LimitUpsellCard(code: error.code)
        } else {
            HStack(alignment: .center, spacing: 12) {
                Image(systemName: "exclamationmark.triangle")
                    .foregroundStyle(Theme.warm)
                    .accessibilityHidden(true)
                Text(error.localizedMessage)
                    .font(.callout)
                    .foregroundStyle(Theme.ink)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .fixedSize(horizontal: false, vertical: true)
                if let onRetry, error.isRetryable {
                    Button(L("common.tryAgain"), action: onRetry)
                        .font(.callout.weight(.semibold))
                        .foregroundStyle(Theme.accent)
                }
            }
            .card(padding: 16)
            .accessibilityElement(children: .contain)
        }
    }
}

/// Friendly card shown when a lookup hits DAILY_LIMIT / MONTHLY_LIMIT:
/// guest -> sign in; free -> Pro; pro -> when the allowance resets.
struct LimitUpsellCard: View {
    let code: APIErrorCode

    @Environment(SettingsStore.self) private var settings
    @Environment(LocalizationManager.self) private var localization
    @Environment(Router.self) private var router
    @Environment(AuthService.self) private var auth

    var body: some View {
        let plan = settings.plan
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 10) {
                Image(systemName: plan == .pro ? "hourglass" : "sparkles")
                    .foregroundStyle(Theme.accent)
                    .accessibilityHidden(true)
                Text(title(plan: plan))
                    .font(.headline)
                    .foregroundStyle(Theme.ink)
            }
            Text(message(plan: plan))
                .font(.callout)
                .foregroundStyle(Theme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)

            switch plan {
            case .guest:
                if auth.enabled {
                    Button(L("limit.signIn")) { router.sheet = .auth }
                        .buttonStyle(PrimaryButtonStyle())
                }
                Button(L("limit.seePro")) { router.sheet = .paywall }
                    .font(.callout.weight(.semibold))
                    .foregroundStyle(Theme.accent)
                    .frame(maxWidth: .infinity)
            case .free:
                Button(L("limit.upgrade")) { router.sheet = .paywall }
                    .buttonStyle(PrimaryButtonStyle())
            case .pro:
                EmptyView()
            }
        }
        .card(padding: 20)
        .overlay(
            RoundedRectangle(cornerRadius: Theme.cardRadius, style: .continuous)
                .strokeBorder(Theme.accent.opacity(0.35), lineWidth: 1)
        )
    }

    private func title(plan: Plan) -> String {
        switch plan {
        case .guest, .free: return L("limit.title")
        case .pro: return code == .monthlyLimit ? L("limit.pro.monthlyTitle") : L("limit.pro.dailyTitle")
        }
    }

    private func message(plan: Plan) -> String {
        let plans = settings.plans
        switch plan {
        case .guest:
            return L("limit.guest.message", plans.free.dailySearches)
        case .free:
            return L("limit.free.message", plans.pro.dailySearches)
        case .pro:
            let window = code == .monthlyLimit ? settings.usage?.monthly : settings.usage?.daily
            guard let date = window?.resetsDate else { return L("limit.pro.resetsSoon") }
            return L("limit.pro.resets", Self.relative(date, locale: localization.locale))
        }
    }

    static func relative(_ date: Date, locale: Locale) -> String {
        let style = Date.RelativeFormatStyle(
            presentation: .named,
            unitsStyle: .wide,
            locale: locale,
            calendar: .current,
            capitalizationContext: .middleOfSentence
        )
        return style.format(date)
    }
}
