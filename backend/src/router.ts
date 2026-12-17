import type {
  AppleVerifyResponse,
  DeleteMeResponse,
  MeResponse,
  PlansResponse,
  ProfileResponse,
} from "./contract";
import { AppError, toAppError } from "./errors";
import type { HttpRequest, Responder } from "./http";
import { appleNotificationSchema, appleVerifySchema, parse, parseJsonBody, profileSchema } from "./validation";
import { authenticate, requireUser } from "./auth";
import { deleteEntitlement, getEntitlement, handleAppleNotification, verifyApplePurchase } from "./entitlement";
import { deleteProfile, getProfile, saveProfile } from "./profile";
import { getPlans, getUsage, resolveSubject } from "./usage";
import { handleAsk, handleLookup } from "./generate";

import { config } from "./config";
import { getAppleGateway } from "./apple";

type Handler = (req: HttpRequest, res: Responder) => Promise<void>;

const getMe: Handler = async (req, res) => {
  const { userId } = await requireUser(req);
  const [profile, entitlement] = await Promise.all([getProfile(userId), getEntitlement(userId)]);
  const body: MeResponse = { userId, profile, entitlement };
  await res.json(200, body);
};

/** Deletes the user's stored data; the client then deletes the Cognito user itself. */
const deleteMe: Handler = async (req, res) => {
  const { userId } = await requireUser(req);
  await Promise.all([deleteProfile(userId), deleteEntitlement(userId)]);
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
  const body: PlansResponse = getPlans();
  await res.json(200, body);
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
  "POST /v1/lookup": handleLookup,
  "POST /v1/ask": handleAsk,
};

export const route = async (req: HttpRequest, res: Responder) => {
  try {
    if (Buffer.byteLength(req.body) > config.maxBodyBytes) {
      throw new AppError("BAD_REQUEST", "Request body is too large", 413);
    }
    const path = req.path.replace(/\/+$/, "") || "/";
    const handler = routes[`${req.method} ${path}`];
    if (!handler) throw new AppError("NOT_FOUND", "Not found");
    await handler(req, res);
  } catch (error) {
    const appError = toAppError(error);
    await res.json(appError.status, { error: { code: appError.code, message: appError.message } });
  }
};
