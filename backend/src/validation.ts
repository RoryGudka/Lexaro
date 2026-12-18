import type { AppleVerifyRequest, AskRequest, CheckoutRequest, LookupRequest, PortalRequest, Profile } from "./contract";

import { AppError } from "./errors";
import { z } from "zod";

const text = (max: number) => z.string().trim().max(max);
const required = (max: number) => text(max).min(1);
const language = required(40);

export const profileSchema = z
  .object({ nativeLanguage: language, targetLanguage: language })
  .strip();

const languages = { nativeLanguage: language, targetLanguage: language };

export const lookupRequestSchema = z.object({ ...languages, query: required(500) });

export const askSchema = z.object({
  ...languages,
  query: required(500),
  result: required(16_000),
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: required(6000) }))
    .min(1)
    .max(20)
    .refine((messages) => messages.at(-1)?.role === "user", "The last message must be from the user"),
});

/** StoreKit 2 JWS (header.payload.signature, with an x5c chain in the header). */
const jws = z
  .string()
  .trim()
  .min(1)
  .max(32_000)
  .regex(/^[\w-]+\.[\w-]+\.[\w-]+$/, "Expected a signed JWS");

export const appleVerifySchema = z.object({ signedTransaction: jws });

export const appleNotificationSchema = z.object({ signedPayload: jws });

export const checkoutSchema = z.object({
  interval: z.enum(["month", "year"]),
  uiMode: z.enum(["embedded", "hosted"]).optional(),
});

export const portalSchema = z.object({ returnUrl: z.string().trim().url().max(2000).optional() });

export const parse = <T>(schema: z.ZodType<T>, value: unknown): T => {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    const path = issue?.path.length ? `${issue.path.join(".")}: ` : "";
    throw new AppError("BAD_REQUEST", `${path}${issue?.message ?? "Invalid request"}`);
  }
  return result.data;
};

export const parseJsonBody = (body: string): unknown => {
  if (!body) return {};
  try {
    return JSON.parse(body);
  } catch {
    throw new AppError("BAD_REQUEST", "Request body must be valid JSON");
  }
};

// Compile-time checks that the schemas produce the contract types.
type Assert<T extends true> = T;
type _Profile = Assert<z.infer<typeof profileSchema> extends Profile ? true : false>;
type _Lookup = Assert<z.infer<typeof lookupRequestSchema> extends LookupRequest ? true : false>;
type _Ask = Assert<z.infer<typeof askSchema> extends AskRequest ? true : false>;
type _AppleVerify = Assert<z.infer<typeof appleVerifySchema> extends AppleVerifyRequest ? true : false>;
type _Checkout = Assert<z.infer<typeof checkoutSchema> extends CheckoutRequest ? true : false>;
type _Portal = Assert<z.infer<typeof portalSchema> extends PortalRequest ? true : false>;
