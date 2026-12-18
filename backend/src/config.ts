const env = process.env;

const num = (name: string, fallback: number) => {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`Environment variable ${name} must be a non-negative number`);
  }
  return value;
};

const list = (name: string, fallback: string[] = []) => {
  const raw = env[name];
  if (!raw) return fallback;
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
};

const stage = env.STAGE ?? "staging";

export const config = {
  stage,
  /** DynamoDB table. When empty (local dev) an in-memory store is used instead. */
  tableName: env.TABLE_NAME ?? "",
  /** Secrets Manager secret holding the Anthropic key. Falls back to process.env when unset. */
  secretArn: env.SECRET_ARN ?? "",
  /** Browser origins allowed to call the API. */
  allowedOrigins: list("ALLOWED_ORIGINS", ["http://localhost:3000"]),
  /** Cognito user pool whose access tokens identify signed-in users. Sign-in is disabled when unset. */
  cognito: {
    userPoolId: env.COGNITO_USER_POOL_ID ?? "",
    clientId: env.COGNITO_CLIENT_ID ?? "",
  },
  maxBodyBytes: 64 * 1024,
  maxWebhookBodyBytes: 1024 * 1024,
  /** The Claude model that serves every request. */
  model: env.CLAUDE_MODEL || "claude-sonnet-5-5",
  /**
   * Spend limits protect the server's API key. Every model call reserves its
   * worst-case cost against all of them, then settles to the actual cost.
   * Plans: guest (signed out, per IP), free (signed in), pro (active subscription).
   */
  limits: {
    /** Weekly ceiling for guest + free traffic combined. */
    weeklyGlobalUsd: num("LIMIT_WEEKLY_GLOBAL_USD", 25),
    /** Fraction of the weekly pool that signed-out users may consume in total. */
    anonymousWeeklyShare: Math.min(1, num("LIMIT_ANON_WEEKLY_SHARE", 0.4)),
    /** Separate weekly safety ceiling for Pro, so paying users are never blocked by free traffic. */
    weeklyProGlobalUsd: num("LIMIT_WEEKLY_PRO_GLOBAL_USD", 500),
    dailyAnonymousUsd: num("LIMIT_DAILY_ANON_USD", 0.12),
    dailyUserUsd: num("LIMIT_DAILY_USER_USD", 0.3),
    dailyProUsd: num("LIMIT_DAILY_PRO_USD", 1.5),
    /** Calendar month, UTC. */
    monthlyProUsd: num("LIMIT_MONTHLY_PRO_USD", 12),
    requestsPerMinuteAnonymous: num("RATE_LIMIT_ANON_PER_MINUTE", 8),
    requestsPerMinuteUser: num("RATE_LIMIT_USER_PER_MINUTE", 20),
    requestsPerMinutePro: num("RATE_LIMIT_PRO_PER_MINUTE", 40),
  },
  /**
   * Typical cost of one lookup or follow-up (~1.5k input + ~0.8k output tokens on
   * claude-sonnet-5-5). Only used to express allowances as "searches" for clients.
   */
  searchCostUsd: num("SEARCH_COST_USD", 0.012) || 0.012,
  /** App Store in-app purchases. Missing settings (or private key) disable IAP cleanly. */
  apple: {
    bundleId: env.APPLE_BUNDLE_ID || "com.lexaro.app",
    /** Numeric App Apple ID; required to verify Production transactions. */
    appAppleId: env.APPLE_APP_APPLE_ID ? Number(env.APPLE_APP_APPLE_ID) : undefined,
    /** "Production" or "Sandbox". A Production server also accepts Sandbox (TestFlight, App Review). */
    environment: (env.APPLE_APP_STORE_ENVIRONMENT ||
      (stage === "production" ? "Production" : "Sandbox")) as "Production" | "Sandbox",
    issuerId: env.APPLE_APP_STORE_ISSUER_ID ?? "",
    keyId: env.APPLE_APP_STORE_KEY_ID ?? "",
  },
  /** The web app's origin. Stripe Checkout and the billing portal send people back here. */
  siteUrl: (env.SITE_URL || (stage === "production" ? "https://lexaro.app" : "https://staging.lexaro.app")).replace(
    /\/+$/,
    ""
  ),
  /** Stripe web checkout. Missing prices (or secret key) disable it cleanly. */
  stripe: {
    priceIdMonthly: env.STRIPE_PRICE_ID_MONTHLY ?? "",
    priceIdYearly: env.STRIPE_PRICE_ID_YEARLY ?? "",
    /** Free-trial days on the yearly plan, for customers who never subscribed before. 0 turns it off. */
    yearlyTrialDays: Math.floor(num("STRIPE_TRIAL_DAYS_YEARLY", 7)),
    /** Stripe Tax: needs a registration and origin address set up in the Stripe Dashboard first. */
    automaticTax: env.STRIPE_AUTOMATIC_TAX === "true",
    /** Optional billing portal configuration (bpc_...); the Dashboard's default one otherwise. */
    portalConfigurationId: env.STRIPE_PORTAL_CONFIGURATION_ID ?? "",
  },
};

if (!["Production", "Sandbox"].includes(config.apple.environment)) {
  throw new Error("APPLE_APP_STORE_ENVIRONMENT must be Production or Sandbox");
}
if (config.apple.appAppleId !== undefined && !Number.isInteger(config.apple.appAppleId)) {
  throw new Error("APPLE_APP_APPLE_ID must be the numeric App Apple ID");
}
