import type {
  BillingInterval,
  CheckoutRequest,
  CheckoutResponse,
  PlansResponse,
  PortalResponse,
  WebPrice,
} from "@/_lib/contract";

import { apiPost } from "@/_lib/api";

/** Stripe publishable key (pk_test_… on staging, pk_live_… in production). Empty hides web checkout. */
export const STRIPE_PUBLISHABLE_KEY = (process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "").trim();

export type WebPrices = NonNullable<PlansResponse["web"]>;

/** Shown until GET /v1/plans answers (docs/SPEC-ios-pro-i18n.md); the checkout session sets the real charge. */
export const DEFAULT_WEB_PRICES: WebPrices = {
  monthly: { amount: 699, currency: "usd" },
  yearly: { amount: 5999, currency: "usd" },
  yearlyTrialDays: 7,
};

/** Currencies Stripe bills in whole units (no cents). */
const ZERO_DECIMAL = new Set(["bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg", "rwf", "ugx", "vnd", "vuv", "xaf", "xof", "xpf"]);

export const formatPrice = (price: WebPrice, locale: string, divideBy = 1) => {
  const currency = price.currency.toLowerCase();
  const units = (ZERO_DECIMAL.has(currency) ? price.amount : price.amount / 100) / divideBy;
  return new Intl.NumberFormat(locale, { style: "currency", currency: currency.toUpperCase() }).format(units);
};

/** Whole-percent saving of yearly over twelve months of monthly. */
export const yearlySaving = (prices: WebPrices) => {
  const twelve = prices.monthly.amount * 12;
  return twelve > 0 ? Math.max(0, Math.floor((1 - prices.yearly.amount / twelve) * 100)) : 0;
};

export const createCheckoutSession = (token: string | null, interval: BillingInterval) =>
  apiPost<CheckoutResponse>("/v1/billing/checkout", {
    token,
    body: { interval, uiMode: "embedded" } satisfies CheckoutRequest,
  });

export const createPortalSession = (token: string | null, returnUrl: string) =>
  apiPost<PortalResponse>("/v1/billing/portal", { token, body: { returnUrl } });

/** Stripe.js locale for the app's UI language (Stripe falls back to English). */
export const stripeLocale = (locale: string) =>
  locale === "zh-Hans" ? "zh" : locale === "zh-Hant" ? "zh-TW" : locale;
