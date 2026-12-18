import type { StageConfig } from "./stack";

/**
 * Deploy-time configuration from environment variables. `scripts/deploy.mjs` loads them from
 * infra/.env (+ infra/.env.<stage>); the GitHub workflow sets them from repository/environment
 * variables. Anything set here overrides the stage's values in cdk.json; empty values are ignored.
 */

/** Variables passed straight through to the Lambda environment (see backend/.env.example). */
export const LAMBDA_ENV_KEYS = [
  "CLAUDE_MODEL",
  "SEARCH_COST_USD",
  "LIMIT_WEEKLY_GLOBAL_USD",
  "LIMIT_ANON_WEEKLY_SHARE",
  "LIMIT_WEEKLY_PRO_GLOBAL_USD",
  "LIMIT_DAILY_ANON_USD",
  "LIMIT_DAILY_USER_USD",
  "LIMIT_DAILY_PRO_USD",
  "LIMIT_MONTHLY_PRO_USD",
  "RATE_LIMIT_ANON_PER_MINUTE",
  "RATE_LIMIT_USER_PER_MINUTE",
  "RATE_LIMIT_PRO_PER_MINUTE",
  "STRIPE_PRICE_ID_MONTHLY",
  "STRIPE_PRICE_ID_YEARLY",
  "STRIPE_TRIAL_DAYS_YEARLY",
  "STRIPE_AUTOMATIC_TAX",
  "STRIPE_PORTAL_CONFIGURATION_ID",
  "SITE_URL",
] as const;

const value = (env: NodeJS.ProcessEnv, name: string) => {
  const raw = env[name]?.trim();
  return raw ? raw : undefined;
};

const number = (env: NodeJS.ProcessEnv, name: string) => {
  const raw = value(env, name);
  if (raw === undefined) return undefined;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`${name} must be a non-negative number`);
  return parsed;
};

const list = (env: NodeJS.ProcessEnv, name: string) =>
  value(env, name)
    ?.split(",")
    .map((item) => item.trim())
    .filter(Boolean);

const defined = <T extends object>(obj: T): Partial<T> =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>;

export const stageConfigFromEnv = (base: StageConfig | undefined, env = process.env): StageConfig => {
  const appleEnvironment = value(env, "APPLE_APP_STORE_ENVIRONMENT");
  if (appleEnvironment && appleEnvironment !== "Production" && appleEnvironment !== "Sandbox") {
    throw new Error('APPLE_APP_STORE_ENVIRONMENT must be "Production" or "Sandbox"');
  }

  const overrides = defined({
    allowedOrigins: list(env, "ALLOWED_ORIGINS"),
    googleClientId: value(env, "GOOGLE_CLIENT_ID"),
    authDomainPrefix: value(env, "AUTH_DOMAIN_PREFIX"),
    budgetAlertEmail: value(env, "BUDGET_ALERT_EMAIL"),
    monthlyBudgetUsd: number(env, "MONTHLY_BUDGET_USD"),
    reservedConcurrency: number(env, "RESERVED_CONCURRENCY"),
    appleBundleId: value(env, "APPLE_BUNDLE_ID"),
    appleAppAppleId: value(env, "APPLE_APP_APPLE_ID"),
    appleEnvironment: appleEnvironment as StageConfig["appleEnvironment"],
    appleIssuerId: value(env, "APPLE_APP_STORE_ISSUER_ID"),
    appleKeyId: value(env, "APPLE_APP_STORE_KEY_ID"),
  });

  const lambdaEnv = defined(Object.fromEntries(LAMBDA_ENV_KEYS.map((key) => [key, value(env, key)])));

  const merged: StageConfig = {
    allowedOrigins: [],
    ...base,
    ...overrides,
    lambdaEnv: { ...base?.lambdaEnv, ...(lambdaEnv as Record<string, string>) },
  };
  if (!merged.allowedOrigins.length) {
    throw new Error("No allowed origins: set stages.<stage>.allowedOrigins in cdk.json or ALLOWED_ORIGINS");
  }
  return merged;
};
