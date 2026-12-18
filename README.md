# Lexaro

A dictionary and translator for language learners, served by Claude. Type a word, phrase or whole sentence in either of your languages:

- **Words and short phrases** return structured dictionary entries: reading, part of speech, senses with natural examples, key forms, a usage note and related words. Searching in your own language returns the 1–3 best equivalents and explains how they differ.
- **Sentences** return a translation and a word-by-word breakdown. Tap any chunk to look it up.
- **Every result has a follow-up chat** for questions about nuance, grammar, conjugations and so on, with suggested questions.
- **Library**: recent searches and starred words, stored in the browser.

```
frontend/  Next.js app (MUI, Amplify Auth for Cognito). Deploy anywhere that runs Next.js, e.g. Vercel.
backend/   API: one Node.js Lambda with a streaming Function URL (also runs locally).
infra/     AWS CDK app: Cognito, DynamoDB, Secrets Manager, Lambda + Function URL, optional budget alarm.
```

## How it works

- `POST /v1/lookup` asks Claude for JSON matching `backend/src/ai/schema.ts` (structured outputs) and streams it as newline-delimited JSON events. The frontend parses the incomplete JSON as it arrives (`frontend/app/_lib/partialJson.ts`), so entries render progressively.
- `POST /v1/ask` streams Markdown answers to follow-up questions about a result.
- `backend/src/contract.ts` is the wire contract. The frontend keeps an identical copy.
- **Model**: every request uses the server's Anthropic API key and `CLAUDE_MODEL` (default `claude-sonnet-5-5`, at low effort, with server-side refusal fallbacks). There is no bring-your-own-key.
- **Plans** (details and pricing rationale in [`docs/SPEC-ios-pro-i18n.md`](docs/SPEC-ios-pro-i18n.md)). Usage is metered in model spend; clients show it as "searches" (one lookup or follow-up is about $0.012), using `approxSearches` from the API:

  | Plan  | Who                          | Daily          | Monthly (UTC calendar month) | Rate limit |
  |-------|------------------------------|----------------|------------------------------|------------|
  | Guest | signed out (per IP)          | $0.12 (~10)    | –                            | 8/min      |
  | Free  | signed in                    | $0.30 (~25)    | –                            | 20/min     |
  | Pro   | active App Store or Stripe subscription | $1.50 (~125)   | $12 (~1,000)                 | 40/min     |

  Pro is $6.99/month or $59.99/year on the web (Stripe) and $8.99/month or $69.99/year on the App Store. Yearly has a 1-week free trial in both. `GET /v1/plans` returns the allowances for paywall copy; `GET /v1/usage` returns the caller's plan with daily (and, for Pro, monthly) windows.
- **Spend protection**: every model call reserves its worst-case cost against these budgets using atomic conditional writes, then settles to the actual cost:
  - a weekly budget shared by guests and free users (default $25), with a cap on the share all signed-out users can use (default 40%),
  - a separate weekly safety ceiling for Pro (default $500), so paying users are never blocked by free traffic,
  - the per-user or per-IP daily allowance, plus Pro's monthly allowance.

  Requests are also rate limited per user or IP, output tokens are capped, and inputs are size-limited.
- **Accounts** are optional and live in a Cognito user pool (email + password with emailed codes, plus optional Google). The frontend uses Amplify Auth with its own sign-in screens; the iOS app calls the Cognito API directly (`USER_PASSWORD_AUTH`). The API verifies Cognito access tokens. Signing in gives a bigger daily allowance, syncs your language pair, and is required to subscribe (so Pro follows the account to the web). `DELETE /v1/me` deletes a user's stored data before the client deletes the Cognito user.
- **Subscriptions** (Pro) are bought in the iOS app with StoreKit 2. The app sends the signed transaction to `POST /v1/subscriptions/apple`; the API verifies it against Apple Root CA G3 with `@apple/app-store-server-library`, checks that the purchase's `appAccountToken` is the caller's Cognito `sub` and isn't owned by another account, then takes the truth from the App Store Server API (`getAllSubscriptionStatuses`). App Store Server Notifications V2 (`POST /v1/webhooks/apple`) keep it current (renewals, expiry, refunds). Entitlements are stored in DynamoDB, so the web shows Pro for accounts that subscribed on iOS.
- **Web subscriptions** use Stripe Checkout:
  - `POST /v1/billing/checkout` creates a session for the caller's Stripe customer (one per account). The website's `/pro` page embeds it; the iOS app opens the hosted page in Safari on the US storefront and comes back via `lexaro://checkout-success`.
  - `POST /v1/billing/portal` opens Stripe's customer portal.
  - Signed webhooks (`POST /v1/webhooks/stripe`) keep the stored subscription current, and `GET /v1/me` re-syncs it.
  - An account's plan is the best of its App Store and Stripe entitlements. Deleting an account cancels its Stripe subscription and deletes the customer.

## Deploy

Staging and production are two copies of the stack (`Lexaro-staging`, `Lexaro-production`), deployed from the `staging` and `production` branches. **[docs/ENVIRONMENTS.md](docs/ENVIRONMENTS.md) lists everything to set up, and where.**

Prerequisites: AWS credentials, Node 22+, an Anthropic API key.

All deploys go through `infra/scripts/deploy.mjs`, which deploys the CDK stack and then merges your secret values into the stage's Secrets Manager secret (`lexaro/<stage>/app`). It reads its settings from the environment, layered as shell < `infra/.env` < `infra/.env.<stage>`:

- **AWS account and region**: `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` (or `AWS_PROFILE`), `AWS_REGION`, and optionally `AWS_ACCOUNT_ID`, which aborts the deploy if the credentials belong to another account.
- **Stack config**: `ALLOWED_ORIGINS`, `APPLE_*`, `CLAUDE_MODEL`, `LIMIT_*`, `STRIPE_PRICE_ID_*` and so on. These override the stage's values in `infra/cdk.json` (see `infra/lib/env-config.ts`).
- **Secrets**: `ANTHROPIC_API_KEY`, `APPLE_APP_STORE_PRIVATE_KEY` (or `APPLE_APP_STORE_PRIVATE_KEY_FILE=./AuthKey_X.p8`), `GOOGLE_CLIENT_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`. Empty values keep what's stored. Keys you don't list are kept too.

1. `cp infra/.env.example infra/.env` and fill it in. Put stage-only values in `infra/.env.staging` / `infra/.env.production`.
2. Deploy:
   ```bash
   cd backend && npm ci && cd ../infra && npm ci
   node scripts/deploy.mjs --stage staging --bootstrap   # --bootstrap only once per account/region
   node scripts/deploy.mjs --stage production            # = npm run deploy:production
   ```
   Other modes: `--diff` (preview changes only), `--secrets-only` (update secret values without deploying), `--skip-secrets`. CDK arguments go after `--`. The outputs are printed and saved to `infra/cdk-outputs.<stage>.json`.

   The Lambda re-reads the secret every 5 minutes, so changing a secret doesn't need a redeploy. If the secret's generator template changes, CloudFormation may regenerate the stored value. The script writes your values again after every deploy, but keep every key in your `.env` (or GitHub secrets) so none are lost.
3. **CI**: `.github/workflows/infra-deploy.yml` runs the API tests and then the same script. A push to the `staging` branch that touches `backend/` or `infra/` deploys staging, and a push to `production` deploys production; "Run workflow" deploys either. Create GitHub Environments `staging` and `production` holding the same names as above, with secrets for the keys and variables for the rest; the workflow header lists them. Use `AWS_ROLE_ARN` for OIDC instead of access keys if you prefer.
4. Deploy the frontend with these variables (see `frontend/.env.example`): `NEXT_PUBLIC_API_URL` set to the `ApiUrl` output without the trailing slash, plus `NEXT_PUBLIC_COGNITO_USER_POOL_ID` and `NEXT_PUBLIC_COGNITO_CLIENT_ID` from the `UserPoolId` and `UserPoolClientId` outputs, and `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` for web checkout.

**Google sign-in (optional):** create an OAuth client in Google Cloud with the redirect URI `https://<AuthDomain>/oauth2/idpresponse`, put its secret in `GOOGLE_CLIENT_SECRET` in the app secret, then set `googleClientId` (and optionally `authDomainPrefix`) on the stage in `cdk.json` and redeploy. Set `NEXT_PUBLIC_COGNITO_DOMAIN` to the `AuthDomain` output. The frontend shows "Continue with Google" only when that variable is set.

**App Store subscriptions (Pro):** in-app purchases stay disabled until the steps below are done (`POST /v1/subscriptions/apple` returns 503 and the webhook ignores notifications).
1. In App Store Connect, create the app with bundle id `com.lexaro.app`, then under Monetization > Subscriptions create the subscription group **Lexaro Pro** with two auto-renewable products: `com.lexaro.pro.monthly` ($8.99 / month) and `com.lexaro.pro.yearly` ($69.99 / year, with a 1-week free-trial introductory offer).
2. Under Users and Access > Integrations > In-App Purchase, generate a key. Note the **Issuer ID** and **Key ID** and download the `.p8` file (it can only be downloaded once).
3. Put the `.p8` contents in `APPLE_APP_STORE_PRIVATE_KEY` in the app secret (step 3 above; newlines may be written as `\n`).
4. Set `APPLE_APP_APPLE_ID`, `APPLE_APP_STORE_ISSUER_ID` and `APPLE_APP_STORE_KEY_ID` in `infra/.env.<stage>` / GitHub variables (or `appleAppAppleId` (the numeric Apple ID from App Information; required for Production), `appleIssuerId`, `appleKeyId` on the stage in `cdk.json`). Optional: `appleBundleId` (default `com.lexaro.app`) and `appleEnvironment` (default `Production` on prod, `Sandbox` otherwise; a Production server also accepts sandbox purchases from TestFlight and App Review). Redeploy.
5. Under App Information > App Store Server Notifications, set **both** the Production and Sandbox server URLs to the `AppleNotificationUrl` output, Version 2. Use "Request a Test Notification" to check the endpoint (the logs show `apple-notification` with type `TEST`).

**Stripe (web checkout):** off until `STRIPE_SECRET_KEY` and both `STRIPE_PRICE_ID_*` are set. Checkout returns 503 and `/v1/plans` omits web prices. Products, the restricted key's permissions, the webhook and the publishable key are listed in [docs/ENVIRONMENTS.md](docs/ENVIRONMENTS.md#4-stripe).

**Email:** Cognito's built-in email sender is limited to a small number of messages per day. Before launch, configure Amazon SES for the user pool's verification emails.

To change the model or limits, set the variables in `infra/.env.<stage>` / GitHub variables, or `lambdaEnv` on a stage in `cdk.json`, e.g. `{ "CLAUDE_MODEL": "claude-haiku-5-5", "LIMIT_WEEKLY_GLOBAL_USD": "10", "LIMIT_MONTHLY_PRO_USD": "15" }`, then redeploy. See `backend/.env.example` for every option.

## Local development

```bash
# API on http://localhost:8787 (copy backend/.env.example to backend/.env and set ANTHROPIC_API_KEY)
cd backend && npm install && npm run dev

# Frontend on http://localhost:3000 (copy frontend/.env.example to frontend/.env.local)
cd frontend && npm install && npm run dev
```

With `TABLE_NAME` empty the API uses an in-memory store, so you only need an Anthropic key. Set `TABLE_NAME` to a deployed dev stack's table to use DynamoDB.

Sign-in works locally against a deployed stage's user pool: set `COGNITO_USER_POOL_ID` / `COGNITO_CLIENT_ID` in `backend/.env` and the matching `NEXT_PUBLIC_COGNITO_*` values in `frontend/.env.local`. `http://localhost:3000` is in the staging stage's `allowedOrigins`, which also makes it a valid Google redirect. Leave the pool id empty to run without accounts.

Useful checks:
- `npm test` (in `backend/`) runs the unit tests.
- `node scripts/invoke-bundle.mjs` (in `infra/`, after `npx cdk synth`) exercises the bundled Lambda.
