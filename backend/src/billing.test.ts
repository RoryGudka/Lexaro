import type { StripeEvent, StripeGateway, StripeSubscription } from "./stripe";

import assert from "node:assert/strict";
import { test } from "node:test";

// In-memory store and fixed prices; Stripe itself is faked.
process.env.TABLE_NAME = "";
process.env.STAGE = "staging";
process.env.STRIPE_PRICE_ID_MONTHLY = "price_month";
process.env.STRIPE_PRICE_ID_YEARLY = "price_year";
process.env.STRIPE_TRIAL_DAYS_YEARLY = "7";

const {
  entitlementFromSubscriptions,
  createCheckout,
  createPortal,
  handleStripeWebhook,
  refreshStripe,
  deleteStripeData,
  getWebPrices,
} = await import("./billing");
const { getEntitlement } = await import("./entitlement");
const { resolveSubject } = await import("./usage");
const { store } = await import("./db");

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.now();
const sec = (ms: number) => Math.floor(ms / 1000);

const sub = (overrides: {
  id?: string;
  status?: string;
  end: number;
  interval?: "month" | "year";
  cancelAtPeriodEnd?: boolean;
  cancelAt?: number;
}): StripeSubscription => ({
  id: overrides.id ?? "sub_1",
  status: overrides.status ?? "active",
  cancel_at_period_end: overrides.cancelAtPeriodEnd ?? false,
  cancel_at: overrides.cancelAt ? sec(overrides.cancelAt) : null,
  items: {
    data: [
      {
        current_period_end: sec(overrides.end),
        price: {
          id: overrides.interval === "year" ? "price_year" : "price_month",
          recurring: { interval: overrides.interval ?? "month" },
        },
      },
    ],
  },
});

/** Fake Stripe: subscriptions per customer; "signed" webhook payloads are JSON with signature "ok". */
const fakeStripe = (subscriptions: Record<string, StripeSubscription[]> = {}) => {
  let customers = 0;
  const log: string[] = [];
  const sessions: Parameters<StripeGateway["createCheckoutSession"]>[0][] = [];
  const gateway: StripeGateway = {
    async createCustomer(userId) {
      log.push(`create-customer:${userId}`);
      return `cus_${++customers}`;
    },
    async deleteCustomer(customerId) {
      log.push(`delete-customer:${customerId}`);
    },
    async createCheckoutSession(params) {
      sessions.push(params);
      return params.ui_mode === "hosted_page"
        ? { url: "https://checkout.stripe.com/c/pay/cs_test", clientSecret: null }
        : { url: null, clientSecret: "cs_test_secret" };
    },
    async createPortalSession(customerId, returnUrl) {
      return `https://billing.stripe.com/p/session?customer=${customerId}&return=${encodeURIComponent(returnUrl)}`;
    },
    async listSubscriptions(customerId) {
      return subscriptions[customerId] ?? [];
    },
    async cancelSubscription(id) {
      log.push(`cancel:${id}`);
    },
    async getPrice(id) {
      return { unit_amount: id === "price_year" ? 5999 : 699, currency: "usd" };
    },
    verifyEvent(payload, signature): StripeEvent {
      if (signature !== "ok") throw new Error("No signatures found matching the expected signature");
      return JSON.parse(payload);
    },
  };
  return { gateway, subscriptions, log, sessions };
};

const event = (type: string, customer: string, metadata?: Record<string, string>) =>
  JSON.stringify({ id: `evt_${type}`, type, data: { object: { customer, ...(metadata ? { metadata } : {}) } } });

test("an active subscription grants Pro until its period ends", () => {
  const entitlement = entitlementFromSubscriptions([sub({ end: NOW + 300 * DAY, interval: "year" })], NOW);
  assert.deepEqual(entitlement, {
    plan: "pro",
    source: "stripe",
    productId: "price_year",
    interval: "year",
    expiresAt: new Date(sec(NOW + 300 * DAY) * 1000).toISOString(),
    willRenew: true,
  });
});

test("trialing and past_due still count; canceled, unpaid, incomplete and ended ones don't", () => {
  for (const status of ["trialing", "past_due"]) {
    assert.equal(entitlementFromSubscriptions([sub({ status, end: NOW + DAY })], NOW).plan, "pro", status);
  }
  for (const status of ["canceled", "unpaid", "incomplete", "incomplete_expired", "paused"]) {
    assert.equal(entitlementFromSubscriptions([sub({ status, end: NOW + DAY })], NOW).plan, "free", status);
  }
  assert.equal(entitlementFromSubscriptions([sub({ end: NOW - 1000 })], NOW).plan, "free");
  assert.deepEqual(entitlementFromSubscriptions([], NOW), { plan: "free" });
});

test("a scheduled cancellation ends Pro early and turns off renewal", () => {
  const atPeriodEnd = entitlementFromSubscriptions([sub({ end: NOW + 20 * DAY, cancelAtPeriodEnd: true })], NOW);
  assert.equal(atPeriodEnd.willRenew, false);
  const early = entitlementFromSubscriptions([sub({ end: NOW + 20 * DAY, cancelAt: NOW + 5 * DAY })], NOW);
  assert.equal(early.willRenew, false);
  assert.equal(early.expiresAt, new Date(sec(NOW + 5 * DAY) * 1000).toISOString());
});

test("without a Stripe key, web checkout is off", async () => {
  await assert.rejects(createCheckout("u-off", { interval: "month" }, null), { code: "UPSTREAM", status: 503 });
  await assert.rejects(createPortal("u-off", undefined, null), { code: "UPSTREAM" });
  assert.equal(await handleStripeWebhook("{}", "ok", null), "ignored");
  assert.equal(await getWebPrices(null), undefined);
});

test("embedded checkout creates the customer once and offers the yearly trial to new customers", async () => {
  const user = "user-embedded";
  const { gateway, log, sessions } = fakeStripe();

  const yearly = await createCheckout(user, { interval: "year" }, gateway);
  assert.deepEqual(yearly, { clientSecret: "cs_test_secret" });
  const session = sessions[0]!;
  assert.equal(session.ui_mode, "embedded_page");
  assert.equal(session.redirect_on_completion, "never");
  assert.equal(session.customer, "cus_1");
  assert.deepEqual(session.line_items, [{ price: "price_year", quantity: 1 }]);
  assert.equal(session.subscription_data?.trial_period_days, 7);
  assert.equal(session.payment_method_collection, "always");
  assert.deepEqual(session.metadata, { userId: user });
  assert.deepEqual(session.subscription_data?.metadata, { userId: user });
  assert.equal(session.automatic_tax, undefined);

  await createCheckout(user, { interval: "month" }, gateway);
  assert.equal(sessions[1]!.customer, "cus_1");
  assert.equal(sessions[1]!.subscription_data?.trial_period_days, undefined);
  assert.equal(sessions[1]!.payment_method_collection, "if_required");
  assert.deepEqual(log, [`create-customer:${user}`]);
});

test("hosted checkout returns a URL that comes back to the site", async () => {
  const { gateway, sessions } = fakeStripe();
  const result = await createCheckout("user-hosted", { interval: "month", uiMode: "hosted" }, gateway);
  assert.deepEqual(result, { url: "https://checkout.stripe.com/c/pay/cs_test" });
  assert.equal(sessions[0]!.ui_mode, "hosted_page");
  assert.equal(sessions[0]!.success_url, "https://staging.lexaro.app/checkout/success");
  assert.equal(sessions[0]!.cancel_url, "https://staging.lexaro.app/checkout/cancel");
});

test("the webhook stores Pro for the customer's owner, and /me refreshes it", async () => {
  const user = "user-webhook";
  const { gateway, subscriptions } = fakeStripe();
  await createCheckout(user, { interval: "year" }, gateway); // cus_1 for this fake

  subscriptions.cus_1 = [sub({ status: "trialing", end: NOW + 7 * DAY, interval: "year" })];
  assert.equal(await handleStripeWebhook(event("checkout.session.completed", "cus_1"), "ok", gateway), "updated");
  const entitlement = await getEntitlement(user);
  assert.equal(entitlement.plan, "pro");
  assert.equal(entitlement.source, "stripe");
  const subject = await resolveSubject(user, "192.0.2.1");
  assert.equal(subject.kind === "user" && subject.plan, "pro");

  // Already Pro: no second checkout.
  await assert.rejects(createCheckout(user, { interval: "month" }, gateway), { code: "CONFLICT", status: 409 });

  // Cancelled in the portal and ended: the next /me refresh sees it without a webhook.
  subscriptions.cus_1 = [sub({ status: "canceled", end: NOW + 7 * DAY, interval: "year" })];
  await refreshStripe(user, gateway);
  assert.deepEqual(await getEntitlement(user), { plan: "free" });

  // Returning customers don't get a second trial.
  const { sessions } = await (async () => {
    const again = fakeStripe({ cus_1: subscriptions.cus_1 ?? [] });
    await createCheckout(user, { interval: "year" }, again.gateway);
    return again;
  })();
  assert.equal(sessions[0]!.customer, "cus_1");
  assert.equal(sessions[0]!.subscription_data?.trial_period_days, undefined);
});

test("webhook signatures are checked and unrelated events ignored", async () => {
  const { gateway } = fakeStripe();
  await assert.rejects(handleStripeWebhook(event("invoice.paid", "cus_x"), "forged", gateway), {
    code: "BAD_REQUEST",
    status: 400,
  });
  assert.equal(await handleStripeWebhook(event("payment_intent.created", "cus_x"), "ok", gateway), "ignored");
  // Unknown customer and no metadata: nothing to attach it to.
  assert.equal(await handleStripeWebhook(event("invoice.paid", "cus_unknown"), "ok", gateway), "ignored");
});

test("a webhook for a customer we haven't stored yet uses the subscription's userId metadata", async () => {
  const user = "user-metadata";
  const { gateway } = fakeStripe({ cus_meta: [sub({ end: NOW + 30 * DAY })] });
  const payload = event("customer.subscription.created", "cus_meta", { userId: user });
  assert.equal(await handleStripeWebhook(payload, "ok", gateway), "updated");
  assert.equal((await getEntitlement(user)).source, "stripe");
  assert.deepEqual(await store.getDoc("STRIPE#cus_meta", "OWNER"), { userId: user });
});

test("with both stores active, the longer-running subscription wins", async () => {
  const user = "user-both";
  await store.putDoc(`USER#${user}`, "ENTITLEMENT", {
    entitlement: { plan: "pro", source: "app_store", expiresAt: new Date(NOW + 10 * DAY).toISOString() },
    originalTransactionId: "9000",
    updatedAt: new Date().toISOString(),
  });
  const { gateway } = fakeStripe({ cus_both: [sub({ end: NOW + 40 * DAY })] });
  await handleStripeWebhook(event("invoice.paid", "cus_both", { userId: user }), "ok", gateway);
  assert.equal((await getEntitlement(user)).source, "stripe");
});

test("App Store subscribers can't start a second subscription or trial on the web", async () => {
  const user = "user-apple";
  await store.putDoc(`USER#${user}`, "ENTITLEMENT", {
    entitlement: { plan: "pro", source: "app_store", expiresAt: new Date(NOW + 10 * DAY).toISOString() },
    originalTransactionId: "9100",
    updatedAt: new Date().toISOString(),
  });
  const { gateway, sessions } = fakeStripe();
  await assert.rejects(createCheckout(user, { interval: "year" }, gateway), { code: "CONFLICT" });

  // Expired App Store subscription: checkout works, but without a free trial.
  await store.putDoc(`USER#${user}`, "ENTITLEMENT", {
    entitlement: { plan: "free" },
    originalTransactionId: "9100",
    updatedAt: new Date().toISOString(),
  });
  const { invalidateEntitlement } = await import("./entitlement");
  invalidateEntitlement(user);
  await createCheckout(user, { interval: "year" }, gateway);
  assert.equal(sessions[0]!.subscription_data?.trial_period_days, undefined);
});

test("the portal only returns to the web app's own origins", async () => {
  const { gateway } = fakeStripe();
  await assert.rejects(createPortal("user-no-customer", undefined, gateway), { code: "NOT_FOUND" });

  const user = "user-portal";
  await createCheckout(user, { interval: "month" }, gateway);
  const returnOf = (url: string) => new URL(url).searchParams.get("return");
  assert.equal(returnOf(await createPortal(user, undefined, gateway)), "https://staging.lexaro.app");
  assert.equal(
    returnOf(await createPortal(user, "https://staging.lexaro.app/?account=billing", gateway)),
    "https://staging.lexaro.app/?account=billing"
  );
  assert.equal(returnOf(await createPortal(user, "http://localhost:3000/", gateway)), "http://localhost:3000/");
  assert.equal(returnOf(await createPortal(user, "https://evil.example/phish", gateway)), "https://staging.lexaro.app");
});

test("deleting an account cancels Stripe, removes the customer and ignores later webhooks", async () => {
  const user = "user-delete";
  const { gateway, subscriptions, log } = fakeStripe();
  await createCheckout(user, { interval: "month" }, gateway); // cus_1
  subscriptions.cus_1 = [sub({ id: "sub_live", end: NOW + 20 * DAY }), sub({ id: "sub_old", status: "canceled", end: NOW - DAY })];
  await handleStripeWebhook(event("invoice.paid", "cus_1"), "ok", gateway);
  assert.equal((await getEntitlement(user)).plan, "pro");

  await deleteStripeData(user, gateway);
  assert.deepEqual(log.slice(1), ["cancel:sub_live", "delete-customer:cus_1"]);
  assert.deepEqual(await getEntitlement(user), { plan: "free" });
  assert.equal(await store.getDoc(`USER#${user}`, "STRIPE"), null);
  assert.equal(await handleStripeWebhook(event("customer.subscription.deleted", "cus_1", { userId: user }), "ok", gateway), "ignored");
  assert.equal(await store.getDoc(`USER#${user}`, "STRIPE"), null);
});

test("plans include the web prices from Stripe", async () => {
  const { gateway } = fakeStripe();
  assert.deepEqual(await getWebPrices(gateway), {
    monthly: { amount: 699, currency: "usd" },
    yearly: { amount: 5999, currency: "usd" },
    yearlyTrialDays: 7,
  });
});
