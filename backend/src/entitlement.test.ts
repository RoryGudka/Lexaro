import type { AppleGateway, AppleNotification, SubscriptionStatusItem } from "./entitlement";
import { X509Certificate, createHash } from "node:crypto";

import assert from "node:assert/strict";
import { test } from "node:test";

// In-memory store; no Apple credentials, so the real gateway is disabled.
process.env.TABLE_NAME = "";
process.env.APPLE_APP_STORE_ISSUER_ID = "";
process.env.APPLE_APP_STORE_KEY_ID = "";

const {
  entitlementFromStatuses,
  verifyApplePurchase,
  handleAppleNotification,
  getEntitlement,
  deleteEntitlement,
} = await import("./entitlement");
const { resolveSubject } = await import("./usage");
const { store } = await import("./db");

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.now();

const USER = "6f1c2a4e-1b2c-4d3e-8f90-0123456789ab";
const OTHER = "0b9e8d7c-6a5b-4c3d-9e1f-fedcba987654";

const item = (overrides: {
  otid?: string;
  expires: number;
  token?: string;
  revoked?: boolean;
  status?: number;
  autoRenew?: boolean;
  productId?: string;
  grace?: number;
}): SubscriptionStatusItem => ({
  status: overrides.status ?? 1,
  transaction: {
    originalTransactionId: overrides.otid ?? "1000",
    productId: overrides.productId ?? "com.unidictionary.pro.monthly",
    expiresDate: overrides.expires,
    appAccountToken: overrides.token ?? USER,
    environment: "Sandbox",
    ...(overrides.revoked ? { revocationDate: NOW - DAY } : {}),
  },
  renewal: {
    autoRenewStatus: overrides.autoRenew === false ? 0 : 1,
    ...(overrides.grace ? { gracePeriodExpiresDate: overrides.grace } : {}),
  },
});

/** Fake App Store: "signed" strings are just JSON. */
const fakeApple = (statuses: Record<string, SubscriptionStatusItem[]>) => {
  const calls: string[] = [];
  const gateway: AppleGateway = {
    async verifyTransaction(signed) {
      if (signed === "bad") throw new Error("invalid signature");
      return JSON.parse(signed);
    },
    async verifyNotification(signed): Promise<AppleNotification> {
      if (signed === "bad") throw new Error("invalid signature");
      if (signed === "flaky") throw Object.assign(new Error("OCSP unreachable"), { retryable: true });
      return JSON.parse(signed);
    },
    async getStatuses(otid, environment) {
      calls.push(`${otid}:${environment}`);
      return statuses[otid] ?? [];
    },
  };
  return { gateway, calls };
};

const signedTx = (otid: string, token: string) =>
  JSON.stringify({ originalTransactionId: otid, appAccountToken: token, environment: "Sandbox" });

test("the embedded Apple root is Apple Root CA - G3", async () => {
  const { APPLE_ROOT_CA_G3 } = await import("./apple");
  const der = Buffer.from(APPLE_ROOT_CA_G3, "base64");
  assert.equal(
    createHash("sha256").update(der).digest("hex").toUpperCase(),
    "63343ABFB89A6A03EBB57E9B3F5FA7BE7C4F5C756F3017B3A8C488C3653E9179"
  );
  assert.match(new X509Certificate(der).subject, /Apple Root CA - G3/);
});

test("missing Apple configuration disables in-app purchases", async () => {
  const { getAppleGateway } = await import("./apple");
  assert.equal(await getAppleGateway(), null);
  await assert.rejects(verifyApplePurchase(USER, "x", null), { code: "UPSTREAM", status: 503 });
  assert.equal(await handleAppleNotification("x", null), "ignored");
});

test("the latest-expiring transaction wins", () => {
  const entitlement = entitlementFromStatuses(
    [
      item({ expires: NOW + 2 * DAY, productId: "com.unidictionary.pro.monthly" }),
      item({ expires: NOW + 300 * DAY, productId: "com.unidictionary.pro.yearly", autoRenew: false }),
      item({ expires: NOW - 10 * DAY }),
    ],
    USER,
    NOW
  );
  assert.equal(entitlement.plan, "pro");
  assert.equal(entitlement.source, "app_store");
  assert.equal(entitlement.productId, "com.unidictionary.pro.yearly");
  assert.equal(entitlement.expiresAt, new Date(NOW + 300 * DAY).toISOString());
  assert.equal(entitlement.willRenew, false);
});

test("revoked, expired and other accounts' transactions are not entitled", () => {
  assert.deepEqual(entitlementFromStatuses([item({ expires: NOW + DAY, revoked: true })], USER, NOW), {
    plan: "free",
  });
  assert.deepEqual(entitlementFromStatuses([item({ expires: NOW + DAY, status: 5 })], USER, NOW), {
    plan: "free",
  });
  assert.deepEqual(entitlementFromStatuses([item({ expires: NOW - 1 })], USER, NOW), { plan: "free" });
  assert.deepEqual(entitlementFromStatuses([item({ expires: NOW + DAY, token: OTHER })], USER, NOW), {
    plan: "free",
  });
  assert.deepEqual(entitlementFromStatuses([], USER, NOW), { plan: "free" });
  // A refund of the latest transaction isn't masked by an older, still-valid one.
  assert.equal(
    entitlementFromStatuses(
      [item({ expires: NOW + DAY }), item({ expires: NOW + 30 * DAY, revoked: true })],
      USER,
      NOW
    ).plan,
    "free"
  );
});

test("billing grace period keeps Pro until the grace period ends", () => {
  const entitlement = entitlementFromStatuses(
    [item({ expires: NOW - DAY, status: 4, grace: NOW + 5 * DAY })],
    USER,
    NOW
  );
  assert.equal(entitlement.plan, "pro");
  assert.equal(entitlement.expiresAt, new Date(NOW + 5 * DAY).toISOString());
});

test("verify stores the entitlement from Apple's statuses", async () => {
  const { gateway, calls } = fakeApple({ "2000": [item({ otid: "2000", expires: NOW + 30 * DAY })] });
  const entitlement = await verifyApplePurchase(USER, signedTx("2000", USER.toUpperCase()), gateway);
  assert.equal(entitlement.plan, "pro");
  assert.deepEqual(calls, ["2000:Sandbox"]);
  assert.equal((await getEntitlement(USER)).plan, "pro");
  assert.deepEqual(await store.getDoc("APPLE#2000", "OWNER"), { userId: USER });
  const subject = await resolveSubject(USER, "192.0.2.1");
  assert.equal(subject.kind === "user" && subject.plan, "pro");
});

test("verify rejects purchases for another account", async () => {
  const { gateway } = fakeApple({ "2000": [item({ otid: "2000", expires: NOW + 30 * DAY, token: OTHER })] });
  // appAccountToken doesn't match the caller.
  await assert.rejects(verifyApplePurchase(OTHER, signedTx("3000", USER), gateway), { code: "CONFLICT" });
  // The original transaction is already owned by USER (previous test).
  await assert.rejects(verifyApplePurchase(OTHER, signedTx("2000", OTHER), gateway), {
    code: "CONFLICT",
    status: 409,
  });
  await assert.rejects(verifyApplePurchase(OTHER, "bad", gateway), { code: "BAD_REQUEST" });
});

test("notifications refresh the owner's entitlement", async () => {
  const { gateway } = fakeApple({ "2000": [item({ otid: "2000", expires: NOW + 30 * DAY, revoked: true })] });
  const notification = JSON.stringify({
    notificationType: "REFUND",
    // No appAccountToken: the owner is found through APPLE#2000 / OWNER.
    transaction: { originalTransactionId: "2000", environment: "Sandbox" },
  });
  assert.equal(await handleAppleNotification(notification, gateway), "updated");
  assert.deepEqual(await getEntitlement(USER), { plan: "free" });

  assert.equal(await handleAppleNotification("bad", gateway), "ignored");
  // Transient verification failures surface so the route answers 500 and Apple retries.
  await assert.rejects(handleAppleNotification("flaky", gateway), /OCSP/);
  assert.equal(
    await handleAppleNotification(JSON.stringify({ notificationType: "TEST" }), gateway),
    "ignored"
  );
});

test("notifications fall back to appAccountToken, and to their own data if Apple is unreachable", async () => {
  const user = "11111111-2222-4333-8444-555555555555";
  const { gateway } = fakeApple({});
  gateway.getStatuses = async () => {
    throw new Error("network down");
  };
  const tx = item({ otid: "4000", expires: NOW + 30 * DAY, token: user });
  const notification = JSON.stringify({
    notificationType: "SUBSCRIBED",
    status: 1,
    transaction: tx.transaction,
    renewal: tx.renewal,
  });
  assert.equal(await handleAppleNotification(notification, gateway), "updated");
  assert.equal((await getEntitlement(user)).plan, "pro");
});

test("deleting a user removes the entitlement and stops later notifications", async () => {
  const user = "11111111-2222-4333-8444-555555555555";
  await deleteEntitlement(user);
  assert.deepEqual(await getEntitlement(user), { plan: "free" });
  assert.equal(await store.getDoc(`USER#${user}`, "ENTITLEMENT"), null);
  assert.equal((await store.getDoc<{ userId?: string }>("APPLE#4000", "OWNER"))?.userId, undefined);

  const { gateway } = fakeApple({ "4000": [item({ otid: "4000", expires: NOW + 30 * DAY, token: user })] });
  const notification = JSON.stringify({
    notificationType: "DID_RENEW",
    transaction: { originalTransactionId: "4000", appAccountToken: user, environment: "Sandbox" },
  });
  assert.equal(await handleAppleNotification(notification, gateway), "ignored");
  assert.equal(await store.getDoc(`USER#${user}`, "ENTITLEMENT"), null);
});

test("a stored Pro entitlement lapses after it expires", async () => {
  const user = "99999999-8888-4777-8666-555555555555";
  await store.putDoc(`USER#${user}`, "ENTITLEMENT", {
    entitlement: { plan: "pro", source: "app_store", expiresAt: new Date(NOW - 1000).toISOString() },
    updatedAt: new Date().toISOString(),
  });
  assert.deepEqual(await getEntitlement(user), { plan: "free" });
});
