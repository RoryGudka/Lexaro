import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";

import { config } from "./config";

export interface AppSecrets {
  ANTHROPIC_API_KEY?: string;
  /** App Store Connect In-App Purchase key (.p8 contents, PEM). */
  APPLE_APP_STORE_PRIVATE_KEY?: string;
  /** Stripe secret or restricted key (sk_/rk_, test mode on staging). */
  STRIPE_SECRET_KEY?: string;
  /** Signing secret (whsec_...) of the Stripe webhook endpoint for this stage. */
  STRIPE_WEBHOOK_SECRET?: string;
}

const SECRET_NAMES: (keyof AppSecrets)[] = [
  "ANTHROPIC_API_KEY",
  "APPLE_APP_STORE_PRIVATE_KEY",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
];

/** Re-read periodically so rotating a secret doesn't require a redeploy. */
const TTL_MS = 5 * 60 * 1000;

let client: SecretsManagerClient | undefined;
let cached: { value: AppSecrets; expiresAt: number } | undefined;
let inflight: Promise<AppSecrets> | undefined;

const clean = (raw: Record<string, unknown>): AppSecrets => {
  const secrets: AppSecrets = {};
  for (const name of SECRET_NAMES) {
    const value = raw[name];
    // PEM keys pasted into JSON or .env files often carry literal "\n" sequences.
    if (typeof value === "string" && value.trim()) secrets[name] = value.replace(/\\n/g, "\n").trim();
  }
  return secrets;
};

const load = async (): Promise<AppSecrets> => {
  if (!config.secretArn) return clean(process.env);
  client ??= new SecretsManagerClient({});
  const { SecretString } = await client.send(new GetSecretValueCommand({ SecretId: config.secretArn }));
  return clean(JSON.parse(SecretString ?? "{}"));
};

export const getSecrets = async (): Promise<AppSecrets> => {
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  inflight ??= load()
    .then((value) => {
      cached = { value, expiresAt: Date.now() + TTL_MS };
      return value;
    })
    .finally(() => {
      inflight = undefined;
    });
  try {
    return await inflight;
  } catch (error) {
    if (cached) return cached.value;
    throw error;
  }
};
