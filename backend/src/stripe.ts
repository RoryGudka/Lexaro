import Stripe from "stripe";

import { getSecrets } from "./secrets";

/** The Stripe subscription fields billing needs (a subset of Stripe.Subscription). */
export interface StripeSubscription {
  id: string;
  status: string;
  cancel_at_period_end: boolean;
  cancel_at: number | null;
  items: {
    data: {
      current_period_end: number;
      price: { id: string; recurring: { interval: string } | null };
    }[];
  };
}

/** The Stripe event fields billing needs. */
export interface StripeEvent {
  id: string;
  type: string;
  data: { object: { customer?: string | { id: string } | null; metadata?: Record<string, string> | null } };
}

export interface StripePrice {
  unit_amount: number | null;
  currency: string;
}

/**
 * The Stripe operations billing needs. The real implementation wraps the SDK; tests inject a
 * fake. Each call maps to one permission of a restricted key:
 * Customers (write), Checkout Sessions (write), Customer portal (write),
 * Subscriptions (write: account deletion cancels them), Prices (read).
 */
export interface StripeGateway {
  createCustomer(userId: string): Promise<string>;
  deleteCustomer(customerId: string): Promise<void>;
  createCheckoutSession(params: Stripe.Checkout.SessionCreateParams): Promise<{ url: string | null; clientSecret: string | null }>;
  createPortalSession(customerId: string, returnUrl: string, configuration?: string): Promise<string>;
  /** Every subscription of the customer, any status. */
  listSubscriptions(customerId: string): Promise<StripeSubscription[]>;
  cancelSubscription(subscriptionId: string): Promise<void>;
  getPrice(priceId: string): Promise<StripePrice>;
  /** Verifies the Stripe-Signature header against the webhook secret; throws when invalid. */
  verifyEvent(payload: string, signature: string): StripeEvent;
}

const createGateway = (secretKey: string, webhookSecret: string | undefined): StripeGateway => {
  const stripe = new Stripe(secretKey, { maxNetworkRetries: 2, timeout: 15_000 });

  return {
    async createCustomer(userId) {
      const customer = await stripe.customers.create(
        { metadata: { userId } },
        // A retried request for the same user must not create a second customer.
        { idempotencyKey: `customer-${userId}` }
      );
      return customer.id;
    },
    async deleteCustomer(customerId) {
      await stripe.customers.del(customerId);
    },
    async createCheckoutSession(params) {
      const session = await stripe.checkout.sessions.create(params);
      return { url: session.url, clientSecret: session.client_secret };
    },
    async createPortalSession(customerId, returnUrl, configuration) {
      const session = await stripe.billingPortal.sessions.create({
        customer: customerId,
        return_url: returnUrl,
        ...(configuration ? { configuration } : {}),
      });
      return session.url;
    },
    async listSubscriptions(customerId) {
      const subscriptions: StripeSubscription[] = [];
      for await (const subscription of stripe.subscriptions.list({ customer: customerId, status: "all", limit: 100 })) {
        subscriptions.push(subscription as unknown as StripeSubscription);
      }
      return subscriptions;
    },
    async cancelSubscription(subscriptionId) {
      await stripe.subscriptions.cancel(subscriptionId);
    },
    async getPrice(priceId) {
      const price = await stripe.prices.retrieve(priceId);
      return { unit_amount: price.unit_amount, currency: price.currency };
    },
    verifyEvent(payload, signature) {
      if (!webhookSecret) throw new Error("STRIPE_WEBHOOK_SECRET is not set");
      return stripe.webhooks.constructEvent(payload, signature, webhookSecret) as unknown as StripeEvent;
    },
  };
};

let cached: { key: string; webhookSecret: string | undefined; gateway: StripeGateway } | undefined;

/** The Stripe gateway, or null when no secret key is configured (web checkout disabled). */
export const getStripeGateway = async (): Promise<StripeGateway | null> => {
  const { STRIPE_SECRET_KEY: key, STRIPE_WEBHOOK_SECRET: webhookSecret } = await getSecrets();
  if (!key) return null;
  if (cached?.key !== key || cached.webhookSecret !== webhookSecret) {
    cached = { key, webhookSecret, gateway: createGateway(key, webhookSecret) };
  }
  return cached.gateway;
};
