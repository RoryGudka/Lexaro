# Spec: iOS app, Pro subscription, localized copy

Shared contract for the three workstreams (backend, web, iOS). Subscriptions follow the
NimbleDesk pattern (StoreKit 2 directly, server verifies the JWS with
`@apple/app-store-server-library` and is the source of truth), with its known gaps fixed.

## 1. Plans and usage

Usage is metered in model spend (micro-dollars) exactly as today. Clients show it as
"searches" so it means something: one lookup or follow-up costs about $0.012 on
`claude-sonnet-5-5` (≈1.5k input + ≈0.8k output tokens at $2/$10 per 1M). The server always
enforces in dollars and returns `approxSearches` so clients never do the math.

| Plan  | Who                  | Daily allowance | Monthly allowance | Rate limit |
|-------|----------------------|-----------------|-------------------|------------|
| Guest | signed out (per IP)  | $0.12 (~10)     | –                 | 8/min      |
| Free  | signed in            | $0.30 (~25)     | –                 | 20/min     |
| Pro   | active subscription  | $1.50 (~125)    | $12 (~1,000)      | 40/min     |

- Pro's daily cap only stops runaway scripts; the monthly cap is the real ceiling. Monthly
  window = calendar month, UTC (simple and predictable; resets 1st of the month).
- `LIMIT_WEEKLY_GLOBAL_USD` (and the anonymous share) now apply to Guest + Free only. Pro has its
  own safety ceiling `LIMIT_WEEKLY_PRO_GLOBAL_USD` (default $500) so paying users are never
  blocked by free traffic.
- All numbers are env-configurable (`LIMIT_DAILY_PRO_USD`, `LIMIT_MONTHLY_PRO_USD`,
  `RATE_LIMIT_PRO_PER_MINUTE`, plus the existing ones with new defaults).

### Pricing

Reference (non-Apple) price: **$6.99 / month, $59.99 / year**. The App Store price must be at
least 15% higher, rounded up to an Apple price point:

- $6.99 × 1.15 = $8.04 → **$8.99 / month** (+28.6%)
- $59.99 × 1.15 = $68.99 → **$69.99 / year** (+16.7%, ≈35% cheaper than 12× monthly)

Net per subscriber: 15% Small Business rate → $7.64 / mo, $59.49 / yr; 30% rate → $6.29 / mo,
$48.99 / yr. Worst case (allowance fully used) costs $12/mo in AI; realistic heavy users use ~50%
($6), median 10–20% ($1.20–$2.40). Profitable for heavy users at the 15% rate.
Yearly gets a 1-week free trial (introductory offer, configured in App Store Connect).
Web checkout (Stripe at the reference price) is built: Stripe Embedded Checkout on `/pro`,
and in the iOS app on the US storefront, Stripe's hosted page opened in Safari, with In-App
Purchase as the secondary option (In-App Purchase only elsewhere). Yearly web subscriptions get a
7-day trial for accounts that never subscribed anywhere. Setup: docs/ENVIRONMENTS.md, section 4.

Product IDs (App Store Connect, subscription group "Lexaro Pro"):
`com.lexaro.pro.monthly`, `com.lexaro.pro.yearly` ("year" in the id marks yearly).
Bundle id: `com.lexaro.app`.

## 2. Wire contract additions (backend/src/contract.ts + frontend copy + Swift models)

```ts
export type Plan = "guest" | "free" | "pro";

export interface Entitlement {
  plan: Plan;                      // "free" or "pro" for signed-in users
  source?: "app_store" | "stripe"; // when plan === "pro"
  productId?: string;              // App Store product id or Stripe price id
  interval?: "month" | "year";
  /** ISO; end of the current paid period. */
  expiresAt?: string;
  /** False when the user turned off auto-renew (still Pro until expiresAt). */
  willRenew?: boolean;
}

export interface UsageWindow {
  usedFraction: number;            // 0..1
  resetsAt: string;                // ISO
  approxSearches: number;          // allowance size expressed as searches, rounded
}

/** GET /v1/usage (auth optional) */
export interface UsageResponse {
  signedIn: boolean;
  plan: Plan;
  /** Binding (most-used) window; kept for older clients. */
  usedFraction: number;
  resetsAt: string;
  daily: UsageWindow;
  monthly?: UsageWindow;           // Pro only
}

/** GET /v1/me */
export interface MeResponse { userId: string; profile: Profile | null; entitlement: Entitlement; }

/** GET /v1/plans (no auth): allowances for paywall copy. */
export interface PlansResponse {
  guest: { dailySearches: number };
  free:  { dailySearches: number };
  pro:   { dailySearches: number; monthlySearches: number };
}

/** POST /v1/subscriptions/apple (signed in) */
export interface AppleVerifyRequest { signedTransaction: string; }
export interface AppleVerifyResponse { entitlement: Entitlement; }

// New ErrorCodes: "MONTHLY_LIMIT" (429), "CONFLICT" (409: purchase belongs to another account).
```

Other endpoints:

- `POST /v1/webhooks/apple` (no auth) body `{ signedPayload }` – App Store Server Notifications V2.
  Always 200 after handling (500 only if our own storage fails, so Apple retries).
- `DELETE /v1/me` (signed in) – deletes the user's stored data (profile, entitlement link docs);
  the client then deletes the Cognito user itself (`DeleteUser` with the access token).
  Required by App Review guideline 5.1.1(v). Returns 204/`{ deleted: true }`.

Server-side rules:
- Verify with Apple Root CA G3, bundle id, `APPLE_APP_APPLE_ID` in production. If a transaction's
  `environment` is Sandbox, verify/query with a Sandbox verifier/client even on a production
  server (App Review and TestFlight use sandbox).
- `appAccountToken` must equal the caller's Cognito `sub` (already a UUID; iOS passes it at purchase).
  Reject otherwise with `CONFLICT`. Also reject if `APPLE#<originalTransactionId>` is already owned
  by a different user.
- Truth comes from `getAllSubscriptionStatuses(originalTransactionId)`: pick the latest-expiring
  transaction; treat `revocationDate` as not entitled.
- Storage: `USER#<sub> / ENTITLEMENT` doc, and `APPLE#<otid> / OWNER` doc `{ userId }` for webhooks.
- Config: `APPLE_BUNDLE_ID`, `APPLE_APP_APPLE_ID`, `APPLE_APP_STORE_ENVIRONMENT`,
  `APPLE_APP_STORE_ISSUER_ID`, `APPLE_APP_STORE_KEY_ID` (env), `APPLE_APP_STORE_PRIVATE_KEY`
  (Secrets Manager, alongside ANTHROPIC_API_KEY). Missing config disables IAP cleanly.

## 3. Auth on iOS

Same Cognito user pool and app client as the web. iOS talks to the Cognito IdP HTTPS API directly
(no SDK): `SignUp`, `ConfirmSignUp`, `ResendConfirmationCode`, `InitiateAuth`
(`USER_PASSWORD_AUTH` and `REFRESH_TOKEN_AUTH`), `ForgotPassword`, `ConfirmForgotPassword`,
`DeleteUser`. Infra enables `userPassword: true` on the client. Tokens live in the Keychain.
Signing in is optional for searching but required to subscribe (so Pro follows the account to
the web).

## 4. Localized copy

- Locales: `en, es, fr, de, it, pt, ru, tr, ja, ko, zh-Hans, zh-Hant, vi, id`.
- **The UI language follows the "explanations language" (`profile.nativeLanguage`)**, which
  defaults to the device/browser language. Changing that one setting switches the app copy and the
  dictionary explanations together, live. Unsupported languages get English UI copy (explanations
  still use the chosen language).
- Name → locale: English→en, Spanish→es, French→fr, German→de, Italian→it, Portuguese→pt,
  Russian→ru, Turkish→tr, Japanese→ja, Korean→ko, Chinese / Chinese (Mandarin)→zh-Hans,
  Chinese (Cantonese) / Cantonese→zh-Hant, Vietnamese→vi, Indonesian→id.
- Server error messages stay English; clients show localized copy chosen by `error.code`.
- Web: `frontend/app/_i18n/` with `locales/<locale>.json` (flat keys, `{name}` placeholders,
  `_one`/`_other` plurals); `<html lang>` follows the UI locale; SEO metadata stays English.
- iOS: `Localizable.xcstrings` + `InfoPlist.xcstrings`; `CFBundleLocalizations` lists all locales so
  iOS Settings offers the per-app language, which (via `Locale.preferredLanguages`) seeds
  `nativeLanguage` on first launch.
- Translations are machine-written; have a native speaker review before marketing in a locale.
