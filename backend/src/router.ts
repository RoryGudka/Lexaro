import type {
  AppleVerifyResponse,
  CheckoutResponse,
  DeleteMeResponse,
  MeResponse,
  PlansResponse,
  PortalResponse,
  ProfileResponse,
} from "./contract";
import { AppError, toAppError } from "./errors";
import type { HttpRequest, Responder } from "./http";
import {
  appleNotificationSchema,
  appleVerifySchema,
  checkoutSchema,
  parse,
  parseJsonBody,
  portalSchema,
  profileSchema,
} from "./validation";
import { authenticate, requireUser } from "./auth";
import { deleteEntitlement, getEntitlement, handleAppleNotification, verifyApplePurchase } from "./entitlement";
import { deleteProfile, getProfile, saveProfile } from "./profile";
import { getPlans, getUsage, resolveSubject } from "./usage";
import { handleAsk, handleLookup } from "./generate";

import { config } from "./config";
import { getAppleGateway } from "./apple";
import { createCheckout, createPortal, deleteStripeData, getWebPrices, handleStripeWebhook, refreshStripe } from "./billing";
import { getStripeGateway } from "./stripe";

type Handler = (req: HttpRequest, res: Responder) => Promise<void>;

/** For calls where Stripe is optional: a secrets outage mustn't break /me, /plans or deletion. */
const optionalStripe = () =>
  getStripeGateway().catch((error) => {
    console.warn("Stripe is unavailable", error);
    return null;
  });

const getMe: Handler = async (req, res) => {
  const { userId } = await requireUser(req);
  // Web subscribers: re-read Stripe, so Pro shows right after checkout even if the webhook is late.
  await refreshStripe(userId, await optionalStripe());
  const [profile, entitlement] = await Promise.all([getProfile(userId), getEntitlement(userId)]);
  const body: MeResponse = { userId, profile, entitlement };
  await res.json(200, body);
};

/**
 * Deletes the user's stored data and cancels any Stripe subscription (App Store subscriptions
 * can only be cancelled by the user); the client then deletes the Cognito user itself.
 */
const deleteMe: Handler = async (req, res) => {
  const { userId } = await requireUser(req);
  await Promise.all([
    deleteProfile(userId),
    deleteEntitlement(userId),
    deleteStripeData(userId, await optionalStripe()),
  ]);
  console.info(JSON.stringify({ msg: "delete-me", userId }));
  const body: DeleteMeResponse = { deleted: true };
  await res.json(200, body);
};

const putProfile: Handler = async (req, res) => {
  const { userId } = await requireUser(req);
  const profile = parse(profileSchema, parseJsonBody(req.body));
  const body: ProfileResponse = { profile: await saveProfile(userId, profile) };
  await res.json(200, body);
};

const usage: Handler = async (req, res) => {
  const user = await authenticate(req);
  await res.json(200, await getUsage(await resolveSubject(user?.userId ?? null, req.sourceIp)));
};

const plans: Handler = async (_req, res) => {
  const web = await getWebPrices(await optionalStripe());
  const body: PlansResponse = { ...getPlans(), ...(web ? { web } : {}) };
  await res.json(200, body);
};

const checkout: Handler = async (req, res) => {
  const { userId } = await requireUser(req);
  const request = parse(checkoutSchema, parseJsonBody(req.body));
  const body: CheckoutResponse = await createCheckout(userId, request, await getStripeGateway());
  await res.json(200, body);
};

const portal: Handler = async (req, res) => {
  const { userId } = await requireUser(req);
  const { returnUrl } = parse(portalSchema, parseJsonBody(req.body));
  const body: PortalResponse = { url: await createPortal(userId, returnUrl, await getStripeGateway()) };
  await res.json(200, body);
};

/** Stripe webhook. No auth: verified by the Stripe-Signature header over the raw body. */
const stripeWebhook: Handler = async (req, res) => {
  const outcome = await handleStripeWebhook(req.body, req.headers["stripe-signature"], await getStripeGateway());
  await res.json(200, { received: true, outcome });
};

const verifyApple: Handler = async (req, res) => {
  const { userId } = await requireUser(req);
  const { signedTransaction } = parse(appleVerifySchema, parseJsonBody(req.body));
  const entitlement = await verifyApplePurchase(userId, signedTransaction, await getAppleGateway());
  const body: AppleVerifyResponse = { entitlement };
  await res.json(200, body);
};

/** App Store Server Notifications V2. No auth: the payload is signed by Apple. */
const appleWebhook: Handler = async (req, res) => {
  const { signedPayload } = parse(appleNotificationSchema, parseJsonBody(req.body));
  const outcome = await handleAppleNotification(signedPayload, await getAppleGateway());
  await res.json(200, { ok: true, outcome });
};

const routes: Record<string, Handler> = {
  "GET /health": async (_req, res) => res.json(200, { status: "ok", model: config.model }),
  "GET /v1/me": getMe,
  "DELETE /v1/me": deleteMe,
  "PUT /v1/profile": putProfile,
  "GET /v1/usage": usage,
  "GET /v1/plans": plans,
  "POST /v1/subscriptions/apple": verifyApple,
  "POST /v1/webhooks/apple": appleWebhook,
  "POST /v1/billing/checkout": checkout,
  "POST /v1/billing/portal": portal,
  "POST /v1/webhooks/stripe": stripeWebhook,
  "POST /v1/lookup": handleLookup,
  "POST /v1/ask": handleAsk,
};

export const route = async (req: HttpRequest, res: Responder) => {
  try {
    const path = req.path.replace(/\/+$/, "") || "/";
    // Provider webhooks carry whole objects (Stripe events can exceed the API's usual cap).
    const maxBytes = path.startsWith("/v1/webhooks/") ? config.maxWebhookBodyBytes : config.maxBodyBytes;
    if (Buffer.byteLength(req.body) > maxBytes) {
      throw new AppError("BAD_REQUEST", "Request body is too large", 413);
    }
    const handler = routes[`${req.method} ${path}`];
    if (!handler) throw new AppError("NOT_FOUND", "Not found");
    await handler(req, res);
  } catch (error) {
    const appError = toAppError(error);
    await res.json(appError.status, { error: { code: appError.code, message: appError.message } });
  }
};
