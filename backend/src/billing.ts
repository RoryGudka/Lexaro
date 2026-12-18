import type Stripe from "stripe";

import type { BillingInterval, CheckoutRequest, CheckoutResponse, Entitlement, PlansResponse } from "./contract";
import { FREE, type StripeDoc, getEntitlement, hasAppStoreHistory, invalidateEntitlement, stripeKey } from "./entitlement";
import type { StripeEvent, StripeGateway, StripeSubscription } from "./stripe";

import { AppError } from "./errors";
import { config } from "./config";
import { store } from "./db";

/*
 * Stripe web checkout (the NimbleDesk pattern): one Stripe customer per Cognito user, created
 * on first checkout and stamped with the user id. Stripe is the source of truth; the derived
 * entitlement is stored next to the App Store one so every lookup reads it from DynamoDB.
 * It's refreshed by the webhook (checkout.session.completed, customer.subscription.*,
 * invoice.paid, invoice.payment_failed) and by GET /v1/me, so a client polling /me right
 * after checkout sees Pro even if the webhook is late.
 *
 *   USER#<sub>        / STRIPE  StripeDoc
 *   STRIPE#<customer> / OWNER   { userId } (or a tombstone after the user deleted their data)
 */

interface OwnerDoc {
  userId?: string;
  deletedAt?: string;
}

const ownerKey = (customerId: string) => [`STRIPE#${customerId}`, "OWNER"] as const;

/** Statuses that still grant Pro until the period ends (past_due: Stripe is retrying the card). */
const ENTITLED = new Set(["active", "trialing", "past_due"]);

const notConfigured = () => new AppError("UPSTREAM", "Web checkout isn't available right now.", 503);

/* ------------------------------------------------------------------ */
/* Pure logic                                                          */
/* ------------------------------------------------------------------ */

const periodEnd = (subscription: StripeSubscription) => {
  const end = Math.max(0, ...subscription.items.data.map((item) => item.current_period_end ?? 0)) * 1000;
  // A scheduled cancellation date before the period end ends access earlier.
  return subscription.cancel_at ? Math.min(end, subscription.cancel_at * 1000) : end;
};

/** Derives the entitlement from the customer's subscriptions: the latest-ending entitled one wins. */
export const entitlementFromSubscriptions = (subscriptions: StripeSubscription[], now = Date.now()): Entitlement => {
  const latest = subscriptions
    .filter((subscription) => ENTITLED.has(subscription.status) && periodEnd(subscription) > now)
    .sort((a, b) => periodEnd(b) - periodEnd(a))[0];
  if (!latest) return FREE;

  const price = latest.items.data[0]?.price;
  return {
    plan: "pro",
    source: "stripe",
    productId: price?.id,
    interval: price?.recurring?.interval === "year" ? "year" : "month",
    expiresAt: new Date(periodEnd(latest)).toISOString(),
    willRenew: !latest.cancel_at_period_end && !latest.cancel_at,
  };
};

/* ------------------------------------------------------------------ */
/* Storage                                                             */
/* ------------------------------------------------------------------ */

const readDoc = (userId: string) => store.getDoc<StripeDoc>(...stripeKey(userId));

const writeDoc = async (userId: string, doc: StripeDoc) => {
  await store.putDoc(...stripeKey(userId), doc);
  await store.putDoc(...ownerKey(doc.customerId), { userId } satisfies OwnerDoc);
  invalidateEntitlement(userId);
};

/** Re-reads the customer's subscriptions from Stripe and stores the result. */
export const syncCustomer = async (userId: string, customerId: string, stripe: StripeGateway): Promise<Entitlement> => {
  const subscriptions = await stripe.listSubscriptions(customerId);
  const entitlement = entitlementFromSubscriptions(subscriptions);
  const previous = await readDoc(userId);
  await writeDoc(userId, {
    customerId,
    entitlement,
    hadSubscription:
      !!previous?.hadSubscription ||
      subscriptions.some((subscription) => !["incomplete", "incomplete_expired"].includes(subscription.status)),
    updatedAt: new Date().toISOString(),
  });
  return entitlement;
};

/**
 * Best-effort refresh for GET /v1/me: users who never opened checkout cost nothing; a Stripe
 * outage keeps the stored state.
 */
export const refreshStripe = async (userId: string, stripe: StripeGateway | null): Promise<void> => {
  if (!stripe) return;
  const doc = await readDoc(userId);
  if (!doc) return;
  try {
    await syncCustomer(userId, doc.customerId, stripe);
  } catch (error) {
    console.warn("Stripe refresh failed; using the stored state", error);
  }
};

/* ------------------------------------------------------------------ */
/* Checkout and portal                                                 */
/* ------------------------------------------------------------------ */

const priceFor = (interval: BillingInterval) =>
  interval === "year" ? config.stripe.priceIdYearly : config.stripe.priceIdMonthly;

/** Matches the web app (frontend/app/_lib/theme.ts). */
const BRANDING: Stripe.Checkout.SessionCreateParams.BrandingSettings = {
  display_name: "Lexaro",
  background_color: "#f7f5f0",
  button_color: "#3549b8",
  border_style: "rounded",
};

/** POST /v1/billing/checkout */
export const createCheckout = async (
  userId: string,
  { interval, uiMode = "embedded" }: CheckoutRequest,
  stripe: StripeGateway | null
): Promise<CheckoutResponse> => {
  const price = priceFor(interval);
  if (!stripe || !price) throw notConfigured();

  // Don't sell a second subscription to someone who already has Pro (from either store).
  const doc = await readDoc(userId);
  const current = doc ? await syncCustomer(userId, doc.customerId, stripe) : FREE;
  if (current.plan === "pro" || (await getEntitlement(userId)).plan === "pro") {
    throw new AppError("CONFLICT", "This account already has Lexaro Pro.");
  }

  let customerId = doc?.customerId;
  if (!customerId) {
    customerId = await stripe.createCustomer(userId);
    await writeDoc(userId, { customerId, entitlement: FREE, updatedAt: new Date().toISOString() });
  }

  // The yearly plan's free trial, like the App Store's: once per person.
  const trialDays =
    interval === "year" && config.stripe.yearlyTrialDays > 0 && !doc?.hadSubscription && !(await hasAppStoreHistory(userId))
      ? config.stripe.yearlyTrialDays
      : 0;

  const common: Stripe.Checkout.SessionCreateParams = {
    mode: "subscription",
    customer: customerId,
    client_reference_id: userId,
    line_items: [{ price, quantity: 1 }],
    allow_promotion_codes: true,
    // A trial always takes a card; otherwise only when something is due (e.g. not with a 100% promo code).
    payment_method_collection: trialDays ? "always" : "if_required",
    metadata: { userId },
    subscription_data: { metadata: { userId }, ...(trialDays ? { trial_period_days: trialDays } : {}) },
    // Stripe Tax applies only to sessions that opt in; customer_update saves the billing
    // address onto the customer so renewals are taxed too.
    ...(config.stripe.automaticTax
      ? { automatic_tax: { enabled: true }, customer_update: { address: "auto", name: "auto" } }
      : {}),
  };

  if (uiMode === "hosted") {
    const session = await stripe.createCheckoutSession({
      ...common,
      ui_mode: "hosted_page",
      success_url: `${config.siteUrl}/checkout/success`,
      cancel_url: `${config.siteUrl}/checkout/cancel`,
    });
    if (!session.url) throw new AppError("UPSTREAM", "Stripe didn't return a checkout page.");
    console.info(JSON.stringify({ msg: "stripe-checkout", userId, interval, uiMode, trialDays }));
    return { url: session.url };
  }

  const session = await stripe.createCheckoutSession({
    ...common,
    ui_mode: "embedded_page",
    redirect_on_completion: "never",
    branding_settings: BRANDING,
  });
  if (!session.clientSecret) throw new AppError("UPSTREAM", "Stripe didn't return a checkout session.");
  console.info(JSON.stringify({ msg: "stripe-checkout", userId, interval, uiMode, trialDays }));
  return { clientSecret: session.clientSecret };
};

/** Only the web app's own pages may be a return URL (no open redirect through Stripe). */
const safeReturnUrl = (returnUrl: string | undefined) => {
  if (!returnUrl) return config.siteUrl;
  try {
    const { origin } = new URL(returnUrl);
    return origin === config.siteUrl || config.allowedOrigins.includes(origin) ? returnUrl : config.siteUrl;
  } catch {
    return config.siteUrl;
  }
};

/** POST /v1/billing/portal */
export const createPortal = async (
  userId: string,
  returnUrl: string | undefined,
  stripe: StripeGateway | null
): Promise<string> => {
  if (!stripe) throw notConfigured();
  const doc = await readDoc(userId);
  if (!doc) throw new AppError("NOT_FOUND", "This account has no web subscription.");
  return stripe.createPortalSession(
    doc.customerId,
    safeReturnUrl(returnUrl),
    config.stripe.portalConfigurationId || undefined
  );
};

/* ------------------------------------------------------------------ */
/* Webhook                                                             */
/* ------------------------------------------------------------------ */

const HANDLED = new Set([
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "invoice.paid",
  "invoice.payment_failed",
]);

export type WebhookOutcome = "ignored" | "updated";

/**
 * POST /v1/webhooks/stripe. A bad signature is a 400. Our own failures propagate (500) so
 * Stripe redelivers; handling is idempotent because it always re-reads Stripe's current state.
 */
export const handleStripeWebhook = async (
  payload: string,
  signature: string | undefined,
  stripe: StripeGateway | null
): Promise<WebhookOutcome> => {
  if (!stripe) {
    console.warn("Stripe webhook received but Stripe is not configured");
    return "ignored";
  }

  let event: StripeEvent;
  try {
    event = stripe.verifyEvent(payload, signature ?? "");
  } catch (error) {
    console.warn("Stripe webhook signature verification failed", error);
    throw new AppError("BAD_REQUEST", "Invalid Stripe signature");
  }
  if (!HANDLED.has(event.type)) return "ignored";

  const object = event.data.object;
  const customerId = typeof object.customer === "string" ? object.customer : object.customer?.id;
  if (!customerId) return "ignored";

  const owner = await store.getDoc<OwnerDoc>(...ownerKey(customerId));
  if (owner?.deletedAt) return "ignored";
  const userId = owner?.userId ?? object.metadata?.userId;
  if (!userId) {
    console.warn(JSON.stringify({ msg: "stripe-webhook", type: event.type, customerId, ignored: "no owner" }));
    return "ignored";
  }

  const entitlement = await syncCustomer(userId, customerId, stripe);
  console.info(JSON.stringify({ msg: "stripe-webhook", type: event.type, eventId: event.id, userId, plan: entitlement.plan }));
  return "updated";
};

/* ------------------------------------------------------------------ */
/* Account deletion and prices                                         */
/* ------------------------------------------------------------------ */

/**
 * Cancels the user's Stripe subscriptions and deletes the customer (best-effort: never blocks
 * account deletion), then removes the stored state and tombstones the customer so late
 * webhooks don't recreate data for a deleted account.
 */
export const deleteStripeData = async (userId: string, stripe: StripeGateway | null): Promise<void> => {
  const doc = await readDoc(userId);
  if (!doc) return;
  if (stripe) {
    try {
      const subscriptions = await stripe.listSubscriptions(doc.customerId);
      await Promise.all(
        subscriptions
          .filter((subscription) => !["canceled", "incomplete_expired"].includes(subscription.status))
          .map((subscription) => stripe.cancelSubscription(subscription.id))
      );
      await stripe.deleteCustomer(doc.customerId);
    } catch (error) {
      console.error("Stripe cleanup failed during account deletion", error);
    }
  } else {
    console.warn("Stripe is not configured; the Stripe customer was left in place", { userId });
  }
  await store.putDoc(...ownerKey(doc.customerId), { deletedAt: new Date().toISOString() } satisfies OwnerDoc);
  await store.deleteDoc(...stripeKey(userId));
  invalidateEntitlement(userId);
};

const PRICE_TTL_MS = 60 * 60 * 1000;
let priceCache: { value: PlansResponse["web"]; expiresAt: number } | undefined;

/** Web prices for GET /v1/plans, cached for an hour; undefined when web checkout is off. */
export const getWebPrices = async (stripe: StripeGateway | null): Promise<PlansResponse["web"]> => {
  const { priceIdMonthly, priceIdYearly, yearlyTrialDays } = config.stripe;
  if (!stripe || !priceIdMonthly || !priceIdYearly) return undefined;
  if (priceCache && priceCache.expiresAt > Date.now()) return priceCache.value;
  try {
    const [monthly, yearly] = await Promise.all([stripe.getPrice(priceIdMonthly), stripe.getPrice(priceIdYearly)]);
    const value =
      monthly.unit_amount === null || yearly.unit_amount === null
        ? undefined
        : {
            monthly: { amount: monthly.unit_amount, currency: monthly.currency },
            yearly: { amount: yearly.unit_amount, currency: yearly.currency },
            yearlyTrialDays,
          };
    priceCache = { value, expiresAt: Date.now() + PRICE_TTL_MS };
    return value;
  } catch (error) {
    console.warn("Couldn't read Stripe prices", error);
    return priceCache?.value;
  }
};
