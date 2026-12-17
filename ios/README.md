# Uni-Dictionary for iOS

Native SwiftUI app (iPhone + iPad, iOS 17+) with feature parity with the web app: streaming
dictionary lookups, sentence breakdowns, follow-up chat, text-to-speech, a local library,
optional Cognito accounts and a StoreKit 2 **Uni-Dictionary Pro** subscription.
No third-party dependencies. Contract: [`docs/SPEC-ios-pro-i18n.md`](../docs/SPEC-ios-pro-i18n.md)
and [`backend/src/contract.ts`](../backend/src/contract.ts).

## Setup

Requirements: macOS with Xcode 16 or later, [XcodeGen](https://github.com/yonaskolb/XcodeGen)
2.38+ (String Catalog support). If a language is missing at runtime, check Project → Info →
Localizations lists all 14 locales (add any missing one there; the catalogs already contain it).

```bash
brew install xcodegen
cd ios
cp UniDictionary/Config/Config.plist.example UniDictionary/Config/Config.plist
# fill in API_URL (CDK output ApiUrl, no trailing slash), COGNITO_REGION, COGNITO_CLIENT_ID
xcodegen generate
open UniDictionary.xcodeproj
```

Set your signing team (Signing & Capabilities, or `DEVELOPMENT_TEAM` in `project.yml`), then run.
`Config.plist` and the generated `UniDictionary.xcodeproj` are git-ignored; re-run
`xcodegen generate` after adding or removing files.

Notes:
- The Cognito app client must allow `USER_PASSWORD_AUTH` (`authFlows.userPassword: true` in infra).
  Leave `COGNITO_CLIENT_ID` empty to hide accounts.
- The local API (`http://localhost:8787`) works from the Simulator; plain HTTP to other hosts would
  need an App Transport Security exception.
- The app icon set has a single 1024 × 1024 slot and **no image yet**: add
  `UniDictionary/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon.png` and reference it as
  `"filename"` in that folder's `Contents.json` before archiving.

## Project layout

```
ios/
  project.yml                 XcodeGen spec (targets, Info.plist keys, schemes)
  Uni-Dictionary.storekit     Local StoreKit configuration (scheme "UniDictionary")
  scripts/check_strings.py    String Catalog validator
  UniDictionary/
    App/            entry point, AppServices (model graph), Router
    Config/         AppConfig + Config.plist(.example)
    Models/         Contract.swift (wire types), LookupResult (lenient partial-JSON model)
    Services/       APIClient (JSON + NDJSON streaming), AuthService (Cognito over HTTPS),
                    StoreManager (StoreKit 2), PartialJSON, SpeechService, Keychain
    Stores/         SettingsStore (profile/usage/plan), LibraryStore, LookupStore
    Localization/   LocalizationManager (in-app language), Languages
    Theme/          palette, typography, card/chip/button styles
    Views/          Root shells, Home, Search, Results, Library, Languages, Onboarding,
                    Settings, Auth, Paywall, Shared components
    Resources/      Assets, Localizable.xcstrings, InfoPlist.xcstrings, PrivacyInfo.xcprivacy
```

## Localization

UI copy follows the in-app **explanations language** (`profile.nativeLanguage`), not the system
language, and switches live: `LocalizationManager` loads the matching `<locale>.lproj` bundle that
Xcode compiles from `Localizable.xcstrings`, and every UI string goes through `L("key")` /
`L("key", args...)`. The first-launch default comes from `Locale.preferredLanguages`, which follows
the per-app language in iOS Settings (enabled by `CFBundleLocalizations`). Unsupported explanation
languages get English UI copy. Server error messages are never shown; copy is chosen by error code.

All 14 locales (en, es, fr, de, it, pt, ru, tr, ja, ko, zh-Hans, zh-Hant, vi, id) are fully
translated (machine-written; have native speakers review before marketing in a locale). After
editing strings, run:

```bash
python ios/scripts/check_strings.py
```

It verifies every key is translated in every locale (including plural forms), placeholder parity,
and that every `L("…")` key used in Swift exists with the right number of arguments.
`SWIFT_EMIT_LOC_STRINGS` is off and keys are marked `manual`, so Xcode won't rewrite the catalog.

## Subscriptions (StoreKit 2)

- Products: `com.unidictionary.pro.monthly` ($8.99) and `com.unidictionary.pro.yearly` ($69.99,
  1-week free trial), group "Uni-Dictionary Pro".
- Purchasing requires sign-in. The purchase passes `appAccountToken` = the Cognito `sub`.
- Each verified transaction is POSTed to `/v1/subscriptions/apple` and **finished only after the
  server accepts it** (or rejects it with `CONFLICT`, i.e. it belongs to another account).
  Unfinished transactions are retried at launch and after sign-in.
- `Transaction.updates` is observed from app launch (renewals, refunds, Ask to Buy, other devices).
- The server is the source of truth: the app refreshes `GET /v1/me` and `GET /v1/usage` afterwards.

### Testing

- **Scheme `UniDictionary`** uses `Uni-Dictionary.storekit` (Xcode's local StoreKit environment):
  good for paywall UI, prices, trial eligibility, cancel/pending/failure states (Debug → StoreKit →
  Manage Transactions). Locally signed transactions can't be verified by the server, so a purchase
  there ends with "couldn't confirm" unless the backend accepts Xcode-signed transactions.
- **Scheme `UniDictionary-Sandbox`** has no StoreKit configuration: purchases go to the App Store
  sandbox (sign in with a Sandbox Apple Account under Settings → App Store) and are verified end to
  end by the backend. TestFlight builds also use the sandbox.

## App Store Connect checklist

1. **App record**: bundle id `com.unidictionary.app`; note the Apple ID (numeric) for the backend's
   `APPLE_APP_APPLE_ID`.
2. **Subscription group** "Uni-Dictionary Pro" with two auto-renewable subscriptions at the same
   level: `com.unidictionary.pro.monthly` ($8.99, 1 month) and `com.unidictionary.pro.yearly`
   ($69.99, 1 year). Add display names/descriptions (at least English) and a review screenshot of
   the paywall for each.
3. **Introductory offer** on the yearly product: Free trial, 1 week, all territories.
4. **In-App Purchase key** (Users and Access → Integrations → In-App Purchase): download the `.p8`;
   set `APPLE_APP_STORE_ISSUER_ID`, `APPLE_APP_STORE_KEY_ID` and put the key in the app secret as
   `APPLE_APP_STORE_PRIVATE_KEY` (see backend `.env.example`).
5. **App Store Server Notifications V2**: Production and Sandbox URL = the CDK `ApiUrl` output +
   `/v1/webhooks/apple` (or the dedicated notification URL output, if the stack exposes one).
6. **Paid Apps agreement**, tax and banking completed (products stay "Missing Metadata" otherwise).
7. **App Privacy labels** (matches `PrivacyInfo.xcprivacy`): Email Address, User ID, Purchase
   History, Other User Content (searches and questions) — all linked to the user, used for App
   Functionality, not used for tracking.
8. **Account deletion** (guideline 5.1.1(v)): Settings → Delete account calls `DELETE /v1/me` and
   then Cognito `DeleteUser`. Mention it in review notes and provide a demo account.
9. **Subscription disclosures**: the paywall shows title, length and price per plan, the
   auto-renewal terms, Restore Purchases, and links to the Terms of Use (Apple's standard EULA) and
   the Privacy Policy (`PRIVACY_URL`). Add the same two links to the App Store description.
10. **Screenshots**: 6.9" iPhone (iPhone 16/17 Pro Max, 1320 × 2868) and 13" iPad (iPad Pro M4,
    2064 × 2752), light and dark; include Home, a word entry, a sentence breakdown, follow-up chat
    and the paywall. Localize screenshots for the locales you market in.
11. **Export compliance**: `ITSAppUsesNonExemptEncryption = NO` is set (HTTPS only).
12. Provide the 1024 × 1024 app icon (see Setup).

## Releasing from GitHub Actions

`.github/workflows/ios-release.yml` builds, signs and uploads a TestFlight build. Run it from the Actions tab with a marketing version. Every build contains both the staging and the production config, which it reads from each stack's outputs using the `staging` and `production` GitHub Environments. App Store installs always use production. TestFlight, App Review and Xcode installs use the `sandbox_default` input (staging unless you choose otherwise), and testers can switch under Settings › Testing. The build number is the workflow run number. See [docs/ENVIRONMENTS.md](../docs/ENVIRONMENTS.md).

One-time setup (the workflow header lists every name):

1. **Repository variables:** `APPLE_TEAM_ID`, `APP_STORE_CONNECT_KEY_ID` and `APP_STORE_CONNECT_ISSUER_ID`. The API URLs and Cognito client IDs come from the stacks automatically.
2. **Secret `APP_STORE_CONNECT_API_KEY`:** the `.p8` of an App Store Connect **API** key with the App Manager role (Users and Access → Integrations → App Store Connect API). This is not the In-App Purchase key the server uses.
3. **Secrets `IOS_DISTRIBUTION_CERTIFICATE_P12` and `IOS_DISTRIBUTION_CERTIFICATE_PASSWORD`:** export your Apple Distribution certificate from Keychain Access as a `.p12`, then run `base64 -i dist.p12 | pbcopy`.
4. The app record with the bundle ID must exist in App Store Connect. The workflow creates or refreshes the "Uni-Dictionary AppStore" provisioning profile itself.

Without a 1024×1024 image in `AppIcon.appiconset`, the workflow falls back to an upscaled web icon and warns. Add a real icon before submitting.
