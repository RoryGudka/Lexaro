// Deploys a Uni-Dictionary stage: CDK stack (with config from env) + app secret values.
//
//   node scripts/deploy.mjs [--stage staging|production] [--bootstrap] [--diff] [--skip-secrets] [--secrets-only] [-- <cdk args>]
//
// Configuration is read from the environment, layered as:
//   process environment  <  infra/.env  <  infra/.env.<stage>
// so locally you keep everything in .env files, and in CI (no .env files) the workflow's
// environment is used as-is. See infra/.env.example for every variable.
//
// - AWS credentials: AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY (/ AWS_SESSION_TOKEN), or AWS_PROFILE.
//   AWS_REGION picks the region; AWS_ACCOUNT_ID (optional) aborts if the credentials belong to
//   a different account.
// - Stack config (ALLOWED_ORIGINS, APPLE_*, CLAUDE_MODEL, LIMIT_*, ...) overrides cdk.json; see
//   lib/env-config.ts.
// - Secrets (ANTHROPIC_API_KEY, ...) are merged into the stage's Secrets Manager secret after the
//   deploy. Empty values leave the stored value unchanged. NAME_FILE=path reads a value from a file
//   (handy for the App Store .p8 key).
import { GetCallerIdentityCommand, STSClient } from "@aws-sdk/client-sts";
import { GetSecretValueCommand, PutSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const infraDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Keys stored in the app secret (uni-dictionary/<stage>/app). */
const SECRET_KEYS = [
  "ANTHROPIC_API_KEY",
  "GOOGLE_CLIENT_SECRET",
  "APPLE_APP_STORE_PRIVATE_KEY",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
];

// ---------------------------------------------------------------- arguments

const argv = process.argv.slice(2);
const passthroughIndex = argv.indexOf("--");
const own = passthroughIndex === -1 ? argv : argv.slice(0, passthroughIndex);
const cdkExtra = passthroughIndex === -1 ? [] : argv.slice(passthroughIndex + 1);

const flags = new Set();
let stageArg;
for (let i = 0; i < own.length; i++) {
  const arg = own[i];
  if (arg === "--stage" || arg === "-s") stageArg = own[++i];
  else if (arg.startsWith("--stage=")) stageArg = arg.slice("--stage=".length);
  // Also accepts `-c stage=<stage>` like cdk itself.
  else if (arg === "-c" && own[i + 1]?.startsWith("stage=")) stageArg = own[++i].slice("stage=".length);
  else if (["--bootstrap", "--diff", "--skip-secrets", "--secrets-only", "--help", "-h"].includes(arg)) flags.add(arg);
  else fail(`Unknown argument: ${arg} (put CDK arguments after "--")`);
}

if (flags.has("--help") || flags.has("-h")) {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").filter((l) => l.startsWith("//")).map((l) => l.slice(3)).join("\n"));
  process.exit(0);
}

// ---------------------------------------------------------------- environment

function fail(message) {
  console.error(`\n✖ ${message}`);
  process.exit(1);
}

function parseEnvFile(file) {
  const out = {};
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    let raw = match[2].trim();
    const quoted = raw.match(/^(['"])([\s\S]*)\1$/);
    if (quoted) raw = quoted[2];
    else raw = raw.startsWith("#") ? "" : raw.replace(/\s+#.*$/, ""); // inline comment on an unquoted value
    out[match[1]] = raw;
  }
  return out;
}

const fileEnv = {};
const loaded = [];
const loadFile = (name) => {
  const file = path.join(infraDir, name);
  if (!fs.existsSync(file)) return;
  Object.assign(fileEnv, parseEnvFile(file));
  loaded.push(name);
};
loadFile(".env");
const stage = stageArg || fileEnv.STAGE || process.env.STAGE || "staging";
if (!/^[a-z0-9-]+$/.test(stage)) fail(`Invalid stage "${stage}"`);
loadFile(`.env.${stage}`);

const env = { ...process.env };
for (const [key, value] of Object.entries(fileEnv)) {
  if (value !== "") env[key] = value;
}

// Credentials from the files win over whatever the shell has configured.
if (fileEnv.AWS_ACCESS_KEY_ID) {
  delete env.AWS_PROFILE;
  if (!fileEnv.AWS_SESSION_TOKEN) delete env.AWS_SESSION_TOKEN;
} else if (fileEnv.AWS_PROFILE) {
  delete env.AWS_ACCESS_KEY_ID;
  delete env.AWS_SECRET_ACCESS_KEY;
  delete env.AWS_SESSION_TOKEN;
}

// NAME_FILE=path -> NAME=<file contents>
for (const key of Object.keys(env)) {
  if (!key.endsWith("_FILE") || !env[key]) continue;
  const name = key.slice(0, -"_FILE".length);
  if (env[name]) continue;
  const file = path.resolve(infraDir, env[key]);
  if (!fs.existsSync(file)) fail(`${key} points to a missing file: ${file}`);
  env[name] = fs.readFileSync(file, "utf8").trim();
}

const region = env.AWS_REGION || env.AWS_DEFAULT_REGION;
if (!region) fail("Set AWS_REGION (in infra/.env or the environment).");
env.AWS_REGION = region;
env.AWS_DEFAULT_REGION = region;
env.STAGE = stage;

// ---------------------------------------------------------------- helpers

const awsConfig = { region };
// The SDK reads credentials from process.env, so expose the resolved environment to it.
const applyEnvToProcess = () => {
  for (const key of ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AWS_PROFILE"]) {
    if (env[key]) process.env[key] = env[key];
    else delete process.env[key];
  }
  process.env.AWS_REGION = region;
};

const run = (args) => {
  console.log(`\n$ cdk ${args.join(" ")}`);
  const result = spawnSync("npx", ["cdk", ...args], {
    cwd: infraDir,
    env,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.status !== 0) fail(`cdk ${args[0]} failed`);
};

/**
 * Merges the provided values into the app secret. Returns false when the secret doesn't exist yet
 * (the first deploy creates it). Also runs before the deploy, because CloudFormation resolves
 * GOOGLE_CLIENT_SECRET from the secret at deploy time.
 */
async function updateSecrets({ allowMissing }) {
  const secretId = `uni-dictionary/${stage}/app`;
  const provided = Object.fromEntries(
    SECRET_KEYS.filter((key) => env[key]?.trim()).map((key) => [key, env[key].trim()])
  );
  if (!Object.keys(provided).length) {
    console.log(`\nNo secret values set; ${secretId} left unchanged.`);
    return true;
  }

  const client = new SecretsManagerClient(awsConfig);
  let current = {};
  try {
    const { SecretString } = await client.send(new GetSecretValueCommand({ SecretId: secretId }));
    current = JSON.parse(SecretString || "{}");
  } catch (error) {
    if (error?.name === "ResourceNotFoundException") {
      if (allowMissing) return false;
      fail(`Secret ${secretId} doesn't exist yet. Deploy the stack first (without --secrets-only).`);
    }
    throw error;
  }

  const changed = Object.keys(provided).filter((key) => current[key] !== provided[key]);
  if (!changed.length) {
    console.log(`\nSecret ${secretId} is up to date (${Object.keys(provided).join(", ")}).`);
    return true;
  }
  await client.send(
    new PutSecretValueCommand({ SecretId: secretId, SecretString: JSON.stringify({ ...current, ...provided }) })
  );
  console.log(`\nUpdated ${secretId}: ${changed.join(", ")}. The API picks it up within 5 minutes.`);
  return true;
}

function printOutputs(outputsFile) {
  if (!fs.existsSync(outputsFile)) return;
  const outputs = Object.values(JSON.parse(fs.readFileSync(outputsFile, "utf8")))[0] ?? {};
  console.log("\nStack outputs:");
  for (const [key, value] of Object.entries(outputs)) console.log(`  ${key.padEnd(22)} ${value}`);
  if (outputs.ApiUrl) {
    console.log(
      `\nNext: set NEXT_PUBLIC_API_URL (web) and API_URL (iOS) to ${String(outputs.ApiUrl).replace(/\/+$/, "")}` +
        (outputs.AppleNotificationUrl
          ? `\n      App Store Server Notifications V2 URL: ${outputs.AppleNotificationUrl}`
          : "")
    );
  }
}

// ---------------------------------------------------------------- main

applyEnvToProcess();
console.log(`Stage: ${stage}   Region: ${region}   Env files: ${loaded.length ? loaded.join(", ") : "none (using environment)"}`);

let identity;
try {
  identity = await new STSClient(awsConfig).send(new GetCallerIdentityCommand({}));
} catch (error) {
  fail(`AWS credentials don't work: ${error?.message ?? error}`);
}
console.log(`Account: ${identity.Account}   Identity: ${identity.Arn}`);
if (env.AWS_ACCOUNT_ID && env.AWS_ACCOUNT_ID.trim() !== identity.Account) {
  fail(`These credentials are for account ${identity.Account}, but AWS_ACCOUNT_ID is ${env.AWS_ACCOUNT_ID}.`);
}
env.CDK_DEFAULT_ACCOUNT = identity.Account;
env.CDK_DEFAULT_REGION = region;

const context = ["-c", `stage=${stage}`];

if (flags.has("--bootstrap")) run(["bootstrap", `aws://${identity.Account}/${region}`, ...context]);

if (flags.has("--diff")) {
  run(["diff", ...context, ...cdkExtra]);
  process.exit(0);
}

const withSecrets = !flags.has("--skip-secrets");
// Before deploying (if the secret exists): CloudFormation resolves GOOGLE_CLIENT_SECRET at deploy time.
if (withSecrets && !flags.has("--secrets-only")) await updateSecrets({ allowMissing: true });

if (!flags.has("--secrets-only")) {
  const outputsFile = path.join(infraDir, `cdk-outputs.${stage}.json`);
  const ci = env.CI === "true" ? ["--require-approval", "never", "--ci"] : [];
  run(["deploy", ...context, "--outputs-file", outputsFile, ...ci, ...cdkExtra]);
  printOutputs(outputsFile);
}

// Always (re)write after deploying too: on the first deploy the secret only exists now, and a
// change to the secret's generator template makes CloudFormation regenerate its value.
if (withSecrets) await updateSecrets({ allowMissing: false });
console.log("\n✔ Done");
