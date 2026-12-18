/**
 * Wire contract between the API and its clients.
 * The frontend keeps an identical copy at frontend/app/_lib/contract.ts and the iOS app mirrors it
 * in Swift; change them together. Spec: docs/SPEC-ios-pro-i18n.md.
 */

/** The languages a learner works with. */
export interface Profile {
  /** The language explanations are written in, e.g. "English". */
  nativeLanguage: string;
  /** The language being learned, e.g. "Japanese". */
  targetLanguage: string;
}

/** Guest = signed out (per IP), free = signed in, pro = active subscription. */
export type Plan = "guest" | "free" | "pro";

export type BillingInterval = "month" | "year";

export interface Entitlement {
  /** "free" or "pro" for signed-in users. */
  plan: Plan;
  /** Set when plan === "pro": where the subscription is billed (and managed). */
  source?: "app_store" | "stripe";
  /** App Store product id, or Stripe price id. */
  productId?: string;
  /** Billing period of the subscription. */
  interval?: BillingInterval;
  /** ISO; end of the current paid period. */
  expiresAt?: string;
  /** False when the user turned off auto-renew (still Pro until expiresAt). */
  willRenew?: boolean;
}

/** GET /v1/me (signed in). DELETE /v1/me -> { deleted: true } */
export interface MeResponse {
  userId: string;
  profile: Profile | null;
  entitlement: Entitlement;
}

/** PUT /v1/profile with a Profile -> { profile } */
export interface ProfileResponse {
  profile: Profile;
}

export interface UsageWindow {
  /** 0..1 */
  usedFraction: number;
  /** ISO timestamp of the next reset. */
  resetsAt: string;
  /** The window's allowance expressed as searches, rounded. */
  approxSearches: number;
}

/** GET /v1/usage (auth optional): the caller's allowances. */
export interface UsageResponse {
  signedIn: boolean;
  plan: Plan;
  /** Binding (most-used) window; kept for older clients. */
  usedFraction: number;
  resetsAt: string;
  daily: UsageWindow;
  /** Pro only; calendar month, UTC. */
  monthly?: UsageWindow;
}

export interface WebPrice {
  /** In the currency's smallest unit, e.g. 699 = $6.99. */
  amount: number;
  /** ISO 4217, lower case, e.g. "usd". */
  currency: string;
}

/** GET /v1/plans (no auth): allowances for paywall copy. */
export interface PlansResponse {
  guest: { dailySearches: number };
  free: { dailySearches: number };
  pro: { dailySearches: number; monthlySearches: number };
  /** Stripe web checkout prices; absent when web checkout isn't available. */
  web?: { monthly: WebPrice; yearly: WebPrice; yearlyTrialDays: number };
}

/** POST /v1/billing/checkout (signed in): starts Stripe Checkout for Pro. */
export interface CheckoutRequest {
  interval: BillingInterval;
  /** "embedded" (default, web: Stripe.js mounts it) or "hosted" (iOS: opened in Safari). */
  uiMode?: "embedded" | "hosted";
}

/** Embedded: clientSecret. Hosted: url. 409 CONFLICT when the account already has Pro. */
export interface CheckoutResponse {
  clientSecret?: string;
  url?: string;
}

/** POST /v1/billing/portal (signed in): a Stripe billing portal session for web subscribers. */
export interface PortalRequest {
  /** Where "Return to Lexaro" goes; must be on the web app's origin. Defaults to the site. */
  returnUrl?: string;
}

export interface PortalResponse {
  url: string;
}

/** POST /v1/subscriptions/apple (signed in) */
export interface AppleVerifyRequest {
  /** StoreKit 2 Transaction.jwsRepresentation. */
  signedTransaction: string;
}

export interface AppleVerifyResponse {
  entitlement: Entitlement;
}

/** DELETE /v1/me (signed in) */
export interface DeleteMeResponse {
  deleted: true;
}

/* ------------------------------------------------------------------ */
/* Lookup result: produced by Claude as JSON matching this shape.      */
/* The stream sends the JSON text incrementally; the client renders    */
/* partial objects as they arrive, so field order matters.             */
/* ------------------------------------------------------------------ */

export interface Example {
  /** The example in the target language. */
  text: string;
  /** Reading aid (kana, pinyin, romanization) or "". */
  reading: string;
  /** Translation into the native language. */
  translation: string;
}

export interface Sense {
  /** The meaning, in the native language. */
  meaning: string;
  /** Register, nuance or usage hint, or "". */
  note: string;
  examples: Example[];
}

export interface Form {
  label: string;
  value: string;
}

export interface Entry {
  headword: string;
  reading: string;
  /** e.g. "Noun · Suru verb" (in the native language). */
  partOfSpeech: string;
  senses: Sense[];
  /** Key inflections / conjugations / plural / gender. May be empty. */
  forms: Form[];
  /** Synonyms, antonyms, or commonly confused words in the target language. */
  related: string[];
  /** One or two sentences on nuance or how natives use it, or "". */
  usage: string;
}

export interface BreakdownToken {
  /** A word or chunk of the target-language sentence. */
  text: string;
  reading: string;
  /** Short gloss in the native language. "" for punctuation. */
  gloss: string;
}

export interface LookupResult {
  /**
   * "word": a word or short phrase, answered with dictionary entries.
   * "sentence": a sentence or longer text, answered with a translation and breakdown.
   * "unknown": not recognisable as language input.
   */
  kind: "word" | "sentence" | "unknown";
  /** Language the query was written in. */
  queryLanguage: string;
  entries: Entry[];
  /** Sentence: the translation (into the other language of the pair). */
  translation: string;
  /** Sentence: the target-language version, which the breakdown covers. */
  targetText: string;
  /** Sentence: reading aid for targetText, or "". */
  targetReading: string;
  breakdown: BreakdownToken[];
  /** Sentence: short grammar / nuance notes (inline Markdown allowed). */
  notes: string[];
  /** Unknown: a short helpful message, e.g. a spelling suggestion. */
  message: string;
}

/* ------------------------------------------------------------------ */
/* Requests and streaming                                              */
/* ------------------------------------------------------------------ */

interface Languages {
  nativeLanguage: string;
  targetLanguage: string;
}

/** POST /v1/lookup. Streams newline-delimited JSON StreamEvents. */
export interface LookupRequest extends Languages {
  query: string;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/** POST /v1/ask. Streams newline-delimited JSON StreamEvents (Markdown text). */
export interface AskRequest extends Languages {
  query: string;
  /** The LookupResult (JSON) the question is about. */
  result: string;
  /** Conversation so far; the last message must be from the user. */
  messages: ChatMessage[];
}

export type ErrorCode =
  | "BAD_REQUEST"
  | "UNAUTHORIZED"
  | "NOT_FOUND"
  /** 409: the purchase belongs to another account, or the account already has Pro (checkout). */
  | "CONFLICT"
  | "DAILY_LIMIT"
  /** 429: Pro's calendar-month allowance is used up. */
  | "MONTHLY_LIMIT"
  | "CAPACITY"
  | "RATE_LIMITED"
  | "UPSTREAM"
  | "INTERNAL";

/** Body of every non-2xx JSON response. */
export interface ErrorResponse {
  error: { code: ErrorCode; message: string };
}

export type StreamEvent =
  | { type: "start" }
  /** A chunk of output: JSON text for /lookup, Markdown for /ask. */
  | { type: "delta"; text: string }
  /** A failure mid-stream. */
  | { type: "error"; code: ErrorCode; message: string }
  /** Always the final event of a stream. */
  | { type: "done" };
