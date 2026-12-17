# Staging and production

| | Staging | Production |
|---|---|---|
| Branch | `staging` (default branch) | `production` |
| Website | https://staging.uni-dictionary.com (Vercel, protected) | https://www.uni-dictionary.com (Vercel, public) |
| AWS stack | `UniDictionary-staging` | `UniDictionary-production` (table and user pool are retained and deletion-protected) |
| App secret | `uni-dictionary/staging/app` | `uni-dictionary/production/app` |
| GitHub Environment | `staging` | `production` |
| App Store server environment | Sandbox | Production (also accepts sandbox purchases from TestFlight and App Review) |
| Stripe | test mode | live mode |
| iOS | TestFlight, App Review and Xcode installs (switchable) | App Store installs |

**Flow.** Work lands on `staging`:
- Vercel deploys the staging site.
- Infra Deploy deploys `UniDictionary-staging` when `backend/` or `infra/` changed.

To release, fast-forward `production` to `staging` (`git push origin staging:production`, or open a PR from `staging` into `production`). The same two deploys then run for production.

## How iOS uses both backends

A TestFlight build is the exact binary that later ships on the App Store, so its config can't be chosen at build time. Instead the build carries both configs and picks one at launch (`ios/UniDictionary/Config/AppConfig.swift`):

- **Installed from the App Store** (production receipt): always production.
- **TestFlight, App Review, Xcode** (sandbox receipt or none): the build's `sandbox_default`, which is staging unless you choose otherwise when running the iOS Release workflow. Testers can switch under **Settings › Testing**; the switch applies on the next launch, and each backend keeps its own sign-in.

App Review also installs with a sandbox receipt, so reviewers get `sandbox_default`. Either keep staging healthy while a build is in review, or build your release candidate with `sandbox_default: production`. Testers can still switch that build to staging.

---

## What to set up

### 1. GitHub

1. Make `staging` the default branch: Settings › General › Default branch. Optionally add branch protection to `production`.
2. Create two environments under Settings › Environments: `staging` and `production`. On `production`, optionally require reviewers and limit deployment branches to `production`. If you limit branches, run the iOS Release workflow from the `production` branch, because it reads both environments.
3. Fill in each environment. Use the same names in both, with that stage's values:

   | Name | Kind | Staging | Production |
   |---|---|---|---|
   | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | secret | deploy user's keys | same, or a separate account's |
   | `AWS_REGION` | variable | `us-east-1` | `us-east-1` |
   | `AWS_ACCOUNT_ID` | variable | your account id (a guard against the wrong account) | same |
   | `ANTHROPIC_API_KEY` | secret | a key (a separate workspace key makes spend easy to tell apart) | production key |
   | `APPLE_APP_STORE_PRIVATE_KEY` | secret | In-App Purchase key `.p8` contents | same key |
   | `APPLE_APP_STORE_ISSUER_ID`, `APPLE_APP_STORE_KEY_ID` | variable | from the In-App Purchase key | same |
   | `APPLE_APP_APPLE_ID` | variable | optional | **required**: the app's numeric Apple ID |
   | `STRIPE_SECRET_KEY` | secret | `sk_test_…` | `sk_live_…` (or a restricted key) |
   | `STRIPE_PRICE_ID_MONTHLY`, `STRIPE_PRICE_ID_YEARLY` | variable | test-mode price ids | live price ids |
   | `STRIPE_WEBHOOK_SECRET` | secret | later, once Stripe checkout is built | later |
   | `BUDGET_ALERT_EMAIL` | variable | optional | recommended |

   Optional, in either environment:
   - `AWS_ROLE_ARN` (OIDC instead of access keys).
   - `ALLOWED_ORIGINS`. It overrides `infra/cdk.json`. Staging already allows `https://staging.uni-dictionary.com` and `http://localhost:3000`; production allows `https://www.uni-dictionary.com` and `https://uni-dictionary.com`.
   - `GOOGLE_CLIENT_ID` (variable) with `GOOGLE_CLIENT_SECRET` (secret).
   - `CLAUDE_MODEL`, `LIMIT_*`, `RATE_LIMIT_*`, `MONTHLY_BUDGET_USD`, `RESERVED_CONCURRENCY`.

   Nothing is read from `main`; the Stripe values are stored but unused until Stripe checkout is built.
4. Add these at the repository level (Settings › Secrets and variables › Actions); they're used by iOS Release:
   - Secrets:
     - `APP_STORE_CONNECT_API_KEY`: an App Store Connect **API** key `.p8` with the App Manager role. This is a different key from the In-App Purchase key.
     - `IOS_DISTRIBUTION_CERTIFICATE_P12`: the base64 of your Apple Distribution `.p12`.
     - `IOS_DISTRIBUTION_CERTIFICATE_PASSWORD`.
   - Variables:
     - `APPLE_TEAM_ID`, `APP_STORE_CONNECT_KEY_ID`, `APP_STORE_CONNECT_ISSUER_ID`.
     - Optional: `APPLE_BUNDLE_ID` (default `com.unidictionary.app`), `APPLE_PRODUCT_ID_MONTHLY` / `_YEARLY`, `PRIVACY_URL`, `SUPPORT_URL`, `IOS_RUNNER`, `MIN_IOS_SDK_MAJOR`.

**IAM.** The deploy user needs to assume the CDK bootstrap roles (`cdk-*`), plus `secretsmanager:GetSecretValue` / `PutSecretValue` on `uni-dictionary/*` and `cloudformation:DescribeStacks`. `AdministratorAccess` is the simple option for a personal account.

### 2. First deploy

1. Actions › Infra Deploy › Run workflow, with stage `staging` and **bootstrap** ticked. The account is already bootstrapped (a `CDKToolkit` stack exists), so bootstrap only refreshes it. Then do the same for `production`, without bootstrap.
2. Each run's summary shows the stack outputs and the exact Vercel variables to copy.
3. Cleanup, when you're ready: the old `UniDictionary-dev` stack and the `UnidictionaryUsers` table come from the previous version and are no longer used.

### 3. Vercel

Use two projects on the same repo, both with Root Directory `frontend`.

| Setting | Staging project | Production project |
|---|---|---|
| Production Branch (Settings › Git) | `staging` | `production` |
| Ignored Build Step (Settings › Git) | `[ "$VERCEL_GIT_COMMIT_REF" != "staging" ]` | `[ "$VERCEL_GIT_COMMIT_REF" != "production" ]` |
| Domain | `staging.uni-dictionary.com` | `www.uni-dictionary.com` (+ redirect from `uni-dictionary.com`) |
| Deployment Protection | Vercel Authentication on **all deployments**, including the production domain | Standard (public) |

The Ignored Build Step stops each project from building the other branch.

Environment variables (Production scope in each project; values from the Infra Deploy summary):

| Variable | Staging project | Production project |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | staging `ApiUrl`, no trailing slash | production `ApiUrl` |
| `NEXT_PUBLIC_COGNITO_USER_POOL_ID` | staging `UserPoolId` | production `UserPoolId` |
| `NEXT_PUBLIC_COGNITO_CLIENT_ID` | staging `UserPoolClientId` | production `UserPoolClientId` |
| `NEXT_PUBLIC_COGNITO_DOMAIN` | staging `AuthDomain` (only with Google) | production `AuthDomain` (only with Google) |
| `NEXT_PUBLIC_ENVIRONMENT` | `staging` (no analytics, `noindex`) | `production` (analytics and indexing on) |
| `NEXT_PUBLIC_APP_STORE_URL` | optional | App Store link once live |
| `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST`, `GA_MEASUREMENT_ID` | not needed | your analytics |

**Local frontend against staging:** copy the staging values into `frontend/.env.local` (with `NEXT_PUBLIC_ENVIRONMENT=staging`). `http://localhost:3000` is already an allowed origin on staging.

### 4. App Store Connect

1. Create the app (bundle id `com.unidictionary.app`) and the subscription group **Uni-Dictionary Pro** with `com.unidictionary.pro.monthly` ($8.99) and `com.unidictionary.pro.yearly` ($69.99, 1-week free trial). One set of products serves both environments.
2. Generate an In-App Purchase key under Users and Access › Integrations › In-App Purchase. It provides the `APPLE_APP_STORE_*` values in both GitHub environments.
3. Under App Information › App Store Server Notifications (Version 2), set:
   - **Production Server URL** to the production `AppleNotificationUrl` output;
   - **Sandbox Server URL** to the staging `AppleNotificationUrl` output.
4. Create sandbox testers (Users and Access › Sandbox) for TestFlight purchase testing.

### 5. Releasing iOS

Actions › iOS Release › Run workflow. Enter the marketing version and pick `sandbox_default`. Both stacks must be deployed first; staging is optional, and without it TestFlight uses production. The build appears in TestFlight. Submit that same build for review when it's ready.
