import type {
  JWSRenewalInfoDecodedPayload,
  JWSTransactionDecodedPayload,
} from "@apple/app-store-server-library";

import { AppError } from "./errors";
import type { Entitlement } from "./contract";
import { store } from "./db";

/*
 * Entitlements: what a signed-in user has paid for. The server is the source of truth:
 * StoreKit transactions are verified with Apple and re-checked against the App Store
 * Server API; App Store Server Notifications keep the stored state current. Stripe (web
 * checkout) is stored alongside by billing.ts. Either provider grants Pro; when both are
 * active, the one that runs longer wins.
 *
 *   USER#<sub>  / ENTITLEMENT  StoredEntitlement (App Store)
 *   USER#<sub>  / STRIPE       StripeDoc (billing.ts)
 *   APPLE#<otid> / OWNER       { userId } (or a tombstone after the user deleted their data)
 */

/** Apple's subscription status values (getAllSubscriptionStatuses / notifications). */
const STATUS = { ACTIVE: 1, EXPIRED: 2, BILLING_RETRY: 3, GRACE_PERIOD: 4, REVOKED: 5 } as const;

export type AppleEnvironment = "Production" | "Sandbox";

export interface SubscriptionStatusItem {
  status?: number;
  transaction: JWSTransactionDecodedPayload;
  renewal?: JWSRenewalInfoDecodedPayload;
}

export interface AppleNotification {
  notificationType?: string;
  subtype?: string;
  environment?: string;
  status?: number;
  transaction?: JWSTransactionDecodedPayload;
  renewal?: JWSRenewalInfoDecodedPayload;
}

/**
 * The App Store operations entitlements need, already verified and decoded.
 * The real implementation lives in apple.ts; tests inject a fake.
 */
export interface AppleGateway {
  /** Verifies a StoreKit 2 JWS transaction (picking the verifier by its environment). */
  verifyTransaction(signedTransaction: string): Promise<JWSTransactionDecodedPayload>;
  verifyNotification(signedPayload: string): Promise<AppleNotification>;
  /** getAllSubscriptionStatuses, with every signed transaction/renewal verified. */
  getStatuses(originalTransactionId: string, environment: AppleEnvironment): Promise<SubscriptionStatusItem[]>;
}

interface StoredEntitlement {
  entitlement: Entitlement;
  originalTransactionId?: string;
  environment?: string;
  updatedAt: string;
}

interface OwnerDoc {
  userId?: string;
  deletedAt?: string;
}

/** Stripe customer and subscription state for a user (written by billing.ts). */
export interface StripeDoc {
  customerId: string;
  entitlement: Entitlement;
  /** The customer has had a subscription before (no second free trial). */
  hadSubscription?: boolean;
  updatedAt: string;
}

export const FREE: Entitlement = { plan: "free" };

const entitlementKey = (userId: string) => [`USER#${userId}`, "ENTITLEMENT"] as const;
export const stripeKey = (userId: string) => [`USER#${userId}`, "STRIPE"] as const;
const ownerKey = (originalTransactionId: string) => [`APPLE#${originalTransactionId}`, "OWNER"] as const;

const sameId = (a: string | undefined, b: string) => !!a && a.toLowerCase() === b.toLowerCase();

const toEnvironment = (value: string | undefined): AppleEnvironment =>
  value === "Sandbox" ? "Sandbox" : "Production";

/* ------------------------------------------------------------------ */
/* Pure logic                                                          */
/* ------------------------------------------------------------------ */

/** When the user stops being entitled: the period end, or the grace period end while in grace. */
const effectiveExpiry = (item: SubscriptionStatusItem) => {
  const expires = item.transaction.expiresDate ?? 0;
  const grace =
    item.status === STATUS.GRACE_PERIOD || item.renewal?.isInBillingRetryPeriod
      ? (item.renewal?.gracePeriodExpiresDate ?? 0)
      : 0;
  return Math.max(expires, grace);
};

/**
 * Derives the entitlement from Apple's subscription statuses: the latest-expiring
 * transaction wins; a revoked (refunded) one, or one past its end, is not entitled.
 * Transactions bought for a different account (appAccountToken) are ignored.
 */
export const entitlementFromStatuses = (
  items: SubscriptionStatusItem[],
  userId: string,
  now = Date.now()
): Entitlement => {
  const candidates = items.filter(
    (item) => !item.transaction.appAccountToken || sameId(item.transaction.appAccountToken, userId)
  );
  const latest = candidates.reduce<SubscriptionStatusItem | undefined>(
    (best, item) => (!best || effectiveExpiry(item) > effectiveExpiry(best) ? item : best),
    undefined
  );
  if (!latest) return FREE;
  if (latest.transaction.revocationDate || latest.status === STATUS.REVOKED) return FREE;

  const expiresAt = effectiveExpiry(latest);
  if (expiresAt <= now) return FREE;

  const productId = latest.transaction.productId;
  return {
    plan: "pro",
    source: "app_store",
    productId,
    interval: productId?.toLowerCase().includes("year") ? "year" : "month",
    expiresAt: new Date(expiresAt).toISOString(),
    willRenew: latest.renewal ? latest.renewal.autoRenewStatus === 1 : undefined,
  };
};

/** A stored Pro entitlement lapses on its own once expiresAt passes. */
const effective = (entitlement: Entitlement | undefined, now = Date.now()): Entitlement => {
  if (entitlement?.plan !== "pro") return FREE;
  if (!entitlement.expiresAt || Date.parse(entitlement.expiresAt) <= now) return FREE;
  return entitlement;
};

/** The longer-running of the providers' Pro entitlements, or free. */
export const combineEntitlements = (entitlements: (Entitlement | undefined)[], now = Date.now()): Entitlement =>
  entitlements
    .map((entitlement) => effective(entitlement, now))
    .filter((entitlement) => entitlement.plan === "pro")
    .sort((a, b) => Date.parse(b.expiresAt ?? "") - Date.parse(a.expiresAt ?? ""))[0] ?? FREE;

/* ------------------------------------------------------------------ */
/* Storage, with a short in-process cache (one read per user per ~30s) */
/* ------------------------------------------------------------------ */

interface StoredState {
  apple: StoredEntitlement | null;
  stripe: StripeDoc | null;
}

const CACHE_MS = 30_000;
const cache = new Map<string, { value: StoredState; expiresAt: number }>();

const readStored = async (userId: string): Promise<StoredState> => {
  const hit = cache.get(userId);
  if (hit && hit.expiresAt > Date.now()) return hit.value;
  const [apple, stripe] = await Promise.all([
    store.getDoc<StoredEntitlement>(...entitlementKey(userId)),
    store.getDoc<StripeDoc>(...stripeKey(userId)),
  ]);
  const value = { apple, stripe };
  if (cache.size > 10_000) cache.clear();
  cache.set(userId, { value, expiresAt: Date.now() + CACHE_MS });
  return value;
};

export const invalidateEntitlement = (userId: string) => {
  cache.delete(userId);
};

export const getEntitlement = async (userId: string): Promise<Entitlement> => {
  const { apple, stripe } = await readStored(userId);
  return combineEntitlements([apple?.entitlement, stripe?.entitlement]);
};

/** Whether the user ever had an App Store subscription stored (used to withhold a second free trial). */
export const hasAppStoreHistory = async (userId: string): Promise<boolean> =>
  !!(await readStored(userId)).apple?.originalTransactionId;

export const getPlan = async (userId: string): Promise<"free" | "pro"> =>
  (await getEntitlement(userId)).plan === "pro" ? "pro" : "free";

const saveEntitlement = async (
  userId: string,
  entitlement: Entitlement,
  originalTransactionId: string,
  environment: AppleEnvironment
) => {
  const doc: StoredEntitlement = {
    entitlement,
    originalTransactionId,
    environment,
    updatedAt: new Date().toISOString(),
  };
  await store.putDoc(...entitlementKey(userId), doc);
  await store.putDoc(...ownerKey(originalTransactionId), { userId } satisfies OwnerDoc);
  invalidateEntitlement(userId);
};

/** Removes the user's entitlement and its owner link (account deletion). */
export const deleteEntitlement = async (userId: string) => {
  const stored = await store.getDoc<StoredEntitlement>(...entitlementKey(userId));
  if (stored?.originalTransactionId) {
    // A tombstone without the user id, so late notifications for this
    // subscription don't recreate data for a deleted account.
    await store.putDoc(...ownerKey(stored.originalTransactionId), {
      deletedAt: new Date().toISOString(),
    } satisfies OwnerDoc);
  }
  await store.deleteDoc(...entitlementKey(userId));
  invalidateEntitlement(userId);
};

/* ------------------------------------------------------------------ */
/* Flows                                                               */
/* ------------------------------------------------------------------ */

const conflict = () =>
  new AppError("CONFLICT", "This purchase belongs to a different Lexaro account.");

const notConfigured = () =>
  new AppError("UPSTREAM", "In-app purchases aren't available on this server right now.", 503);

/** POST /v1/subscriptions/apple: verifies a StoreKit transaction and stores the entitlement. */
export const verifyApplePurchase = async (
  userId: string,
  signedTransaction: string,
  apple: AppleGateway | null
): Promise<Entitlement> => {
  if (!apple) throw notConfigured();

  let transaction: JWSTransactionDecodedPayload;
  try {
    transaction = await apple.verifyTransaction(signedTransaction);
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.warn("Apple transaction verification failed", error);
    if ((error as { retryable?: boolean }).retryable) {
      throw new AppError("UPSTREAM", "Couldn't reach the App Store. Please try again.");
    }
    throw new AppError("BAD_REQUEST", "Couldn't verify this purchase with the App Store.");
  }

  const originalTransactionId = transaction.originalTransactionId;
  if (!originalTransactionId) {
    throw new AppError("BAD_REQUEST", "This purchase has no original transaction id.");
  }
  // iOS sets appAccountToken to the Cognito sub at purchase time.
  if (!sameId(transaction.appAccountToken, userId)) throw conflict();

  const owner = await store.getDoc<OwnerDoc>(...ownerKey(originalTransactionId));
  if (owner?.userId && !sameId(owner.userId, userId)) throw conflict();

  const environment = toEnvironment(transaction.environment);
  let statuses: SubscriptionStatusItem[];
  try {
    statuses = await apple.getStatuses(originalTransactionId, environment);
  } catch (error) {
    console.error("App Store Server API request failed", error);
    throw new AppError("UPSTREAM", "Couldn't reach the App Store. Please try again.");
  }

  const entitlement = entitlementFromStatuses(statuses, userId);
  await saveEntitlement(userId, entitlement, originalTransactionId, environment);
  console.info(
    JSON.stringify({ msg: "apple-verify", userId, originalTransactionId, environment, plan: entitlement.plan })
  );
  return entitlement;
};

export type NotificationOutcome = "ignored" | "updated";

/**
 * POST /v1/webhooks/apple (App Store Server Notifications V2). Never throws for
 * bad or irrelevant payloads (the route answers 200); our own storage failures
 * and transient verification failures propagate (500), so Apple retries those.
 */
export const handleAppleNotification = async (
  signedPayload: string,
  apple: AppleGateway | null
): Promise<NotificationOutcome> => {
  if (!apple) {
    console.warn("Apple notification received but in-app purchases are not configured");
    return "ignored";
  }

  let notification: AppleNotification;
  try {
    notification = await apple.verifyNotification(signedPayload);
  } catch (error) {
    // Transient (e.g. revocation check couldn't reach Apple): fail so Apple redelivers.
    if ((error as { retryable?: boolean }).retryable) throw error;
    console.warn("Apple notification verification failed", error);
    return "ignored";
  }

  const { transaction, notificationType, subtype } = notification;
  const originalTransactionId = transaction?.originalTransactionId;
  if (!transaction || !originalTransactionId) {
    console.info(JSON.stringify({ msg: "apple-notification", notificationType, subtype, ignored: "no transaction" }));
    return "ignored";
  }

  const owner = await store.getDoc<OwnerDoc>(...ownerKey(originalTransactionId));
  if (owner?.deletedAt) return "ignored";
  const userId = owner?.userId ?? transaction.appAccountToken;
  if (!userId) {
    console.warn(JSON.stringify({ msg: "apple-notification", notificationType, originalTransactionId, ignored: "no owner" }));
    return "ignored";
  }

  const environment = toEnvironment(transaction.environment ?? notification.environment);
  let statuses: SubscriptionStatusItem[];
  try {
    statuses = await apple.getStatuses(originalTransactionId, environment);
  } catch (error) {
    // Fall back to the (verified) state carried by the notification itself.
    console.warn("App Store Server API request failed; using the notification's data", error);
    statuses = [{ status: notification.status, transaction, renewal: notification.renewal }];
  }

  const entitlement = entitlementFromStatuses(statuses, userId);
  await saveEntitlement(userId, entitlement, originalTransactionId, environment);
  console.info(
    JSON.stringify({
      msg: "apple-notification",
      notificationType,
      subtype,
      userId,
      originalTransactionId,
      plan: entitlement.plan,
    })
  );
  return "updated";
};
