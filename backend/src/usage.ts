import type { Plan, PlansResponse, UsageResponse, UsageWindow } from "./contract";

import { AppError } from "./errors";
import { config } from "./config";
import { createHash } from "node:crypto";
import { getPlan } from "./entitlement";
import { store } from "./db";

const DAY_MS = 24 * 60 * 60 * 1000;
const usdToMicros = (usd: number) => Math.round(usd * 1_000_000);

export type Subject =
  | { kind: "user"; userId: string; plan: "free" | "pro" }
  | { kind: "anonymous"; ipHash: string };

/** IPv6 clients usually control a whole /64, so treat that prefix as one client. */
const normalizeIp = (ip: string) => {
  if (!ip.includes(":")) return ip;
  const [head = "", tail = ""] = ip.toLowerCase().split("::");
  const headParts = head ? head.split(":") : [];
  const tailParts = tail ? tail.split(":") : [];
  const missing = Math.max(0, 8 - headParts.length - tailParts.length);
  const full = [...headParts, ...Array(missing).fill("0"), ...tailParts];
  return `${full.slice(0, 4).join(":")}::/64`;
};

export const subjectFor = (userId: string | null, ip: string, plan: "free" | "pro" = "free"): Subject =>
  userId
    ? { kind: "user", userId, plan }
    : {
        kind: "anonymous",
        ipHash: createHash("sha256").update(normalizeIp(ip)).digest("hex").slice(0, 24),
      };

/** Like subjectFor, with the signed-in user's plan read from their (cached) entitlement. */
export const resolveSubject = async (userId: string | null, ip: string): Promise<Subject> =>
  subjectFor(userId, ip, userId ? await getPlan(userId) : "free");

export const planOf = (subject: Subject): Plan => (subject.kind === "user" ? subject.plan : "guest");

const subjectKey = (subject: Subject) =>
  subject.kind === "user" ? `user#${subject.userId}` : `ip#${subject.ipHash}`;

const dayStart = (now = new Date()) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

/** Weeks start Monday 00:00 UTC. */
const weekStart = (now = new Date()) => {
  const day = dayStart(now);
  return new Date(day.getTime() - ((day.getUTCDay() + 6) % 7) * DAY_MS);
};

const monthStart = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
const nextMonthStart = (now = new Date()) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));

const dateKey = (date: Date) => date.toISOString().slice(0, 10);

interface Bucket {
  pk: string;
  sk: string;
  limitMicros: number;
  ttlSeconds: number;
  error: () => AppError;
  resetsAt: Date;
}

const DAILY_MESSAGES: Record<Plan, string> = {
  guest: "You've reached today's limit for guests. Sign in to keep going, or come back tomorrow.",
  free: "You've reached today's free limit. It resets at midnight UTC, or upgrade to Pro for more.",
  pro: "You've reached today's Pro limit. It resets at midnight UTC.",
};

const capacityError = () =>
  new AppError("CAPACITY", "Uni-Dictionary is at capacity right now. Please try again later.");

const monthlyLimitError = () =>
  new AppError("MONTHLY_LIMIT", "You've used this month's Pro allowance. It resets on the 1st (UTC).");

/** Allowances per plan, in USD. */
const allowances = () => {
  const { limits } = config;
  return {
    guest: { daily: limits.dailyAnonymousUsd },
    free: { daily: limits.dailyUserUsd },
    pro: { daily: limits.dailyProUsd, monthly: limits.monthlyProUsd },
  };
};

const approxSearches = (usd: number) => Math.round(usd / config.searchCostUsd);

const buckets = (subject: Subject) => {
  const plan = planOf(subject);
  const { limits } = config;
  const now = new Date();
  const week = weekStart(now);
  const weekly = (pk: string, usd: number): Bucket => ({
    pk,
    sk: `WEEK#${dateKey(week)}`,
    limitMicros: usdToMicros(usd),
    ttlSeconds: 21 * 24 * 3600,
    error: capacityError,
    resetsAt: new Date(week.getTime() + 7 * DAY_MS),
  });
  const daily: Bucket = {
    // Free and Pro share the counter (only the limit differs), so upgrading mid-day carries over.
    pk: `SPEND#${subjectKey(subject)}`,
    sk: `DAY#${dateKey(dayStart(now))}`,
    limitMicros: usdToMicros(allowances()[plan].daily),
    ttlSeconds: 3 * 24 * 3600,
    error: () => new AppError("DAILY_LIMIT", DAILY_MESSAGES[plan]),
    resetsAt: new Date(dayStart(now).getTime() + DAY_MS),
  };

  if (plan === "pro") {
    const monthly: Bucket = {
      pk: `SPEND#${subjectKey(subject)}`,
      sk: `MONTH#${dateKey(monthStart(now)).slice(0, 7)}`,
      limitMicros: usdToMicros(limits.monthlyProUsd),
      ttlSeconds: 40 * 24 * 3600,
      error: monthlyLimitError,
      resetsAt: nextMonthStart(now),
    };
    // Pro has its own weekly safety ceiling instead of the shared guest/free pool.
    return { daily, monthly, all: [weekly("SPEND#GLOBAL_PRO", limits.weeklyProGlobalUsd), monthly, daily] };
  }

  const global = weekly("SPEND#GLOBAL", limits.weeklyGlobalUsd);
  const all = [global];
  if (plan === "guest") {
    all.push({
      ...global,
      pk: "SPEND#ANONYMOUS",
      limitMicros: Math.floor(global.limitMicros * limits.anonymousWeeklyShare),
    });
  }
  all.push(daily);
  return { daily, monthly: undefined, all };
};

/** Fails fast, before a stream starts, when any budget is already exhausted. */
export const assertHeadroom = async (subject: Subject) => {
  const { all } = buckets(subject);
  const spent = await Promise.all(all.map((b) => store.getNumber(b.pk, b.sk)));
  all.forEach((bucket, i) => {
    if (spent[i]! >= bucket.limitMicros) throw bucket.error();
  });
};

export interface Reservation {
  settle(actualMicros: number): Promise<void>;
}

/**
 * Atomically reserves the worst-case cost of one model call against every
 * budget. Conditional writes keep concurrent invocations from overspending;
 * the difference is refunded when the call settles.
 */
export const reserve = async (subject: Subject, micros: number): Promise<Reservation> => {
  const { all } = buckets(subject);
  const reserved: Bucket[] = [];
  const opts = (b: Bucket) => ({ ttlSeconds: b.ttlSeconds });
  try {
    for (const bucket of all) {
      const max = bucket.limitMicros - micros;
      if (max < 0) throw bucket.error();
      const ok = await store.add(bucket.pk, bucket.sk, micros, { ...opts(bucket), max });
      if (!ok) throw bucket.error();
      reserved.push(bucket);
    }
  } catch (error) {
    await Promise.allSettled(reserved.map((b) => store.add(b.pk, b.sk, -micros, opts(b))));
    throw error;
  }

  let settled = false;
  return {
    async settle(actualMicros) {
      if (settled) return;
      settled = true;
      const delta = Math.ceil(actualMicros) - micros;
      if (delta === 0) return;
      await Promise.allSettled(reserved.map((b) => store.add(b.pk, b.sk, delta, opts(b))));
    },
  };
};

/** Fixed one-minute window counter. */
export const consumeRateLimit = async (subject: Subject) => {
  const { limits } = config;
  const limit = {
    guest: limits.requestsPerMinuteAnonymous,
    free: limits.requestsPerMinuteUser,
    pro: limits.requestsPerMinutePro,
  }[planOf(subject)];
  const minute = Math.floor(Date.now() / 60_000);
  const ok = await store.add(`RATE#${subjectKey(subject)}`, `MIN#${minute}`, 1, {
    ttlSeconds: 180,
    max: limit - 1,
  });
  if (!ok) {
    throw new AppError("RATE_LIMITED", "You're going a little fast. Wait a moment and try again.");
  }
};

const usageWindow = async (bucket: Bucket, allowanceUsd: number): Promise<UsageWindow> => {
  const spent = Math.max(0, await store.getNumber(bucket.pk, bucket.sk));
  return {
    usedFraction: bucket.limitMicros ? Math.min(1, spent / bucket.limitMicros) : 1,
    resetsAt: bucket.resetsAt.toISOString(),
    approxSearches: approxSearches(allowanceUsd),
  };
};

export const getUsage = async (subject: Subject): Promise<UsageResponse> => {
  const plan = planOf(subject);
  const { daily, monthly } = buckets(subject);
  const [dailyWindow, monthlyWindow] = await Promise.all([
    usageWindow(daily, allowances()[plan].daily),
    monthly ? usageWindow(monthly, config.limits.monthlyProUsd) : undefined,
  ]);
  const binding =
    monthlyWindow &&
    (monthlyWindow.usedFraction >= 1 || monthlyWindow.usedFraction > dailyWindow.usedFraction)
      ? monthlyWindow
      : dailyWindow;
  return {
    signedIn: subject.kind === "user",
    plan,
    usedFraction: binding.usedFraction,
    resetsAt: binding.resetsAt,
    daily: dailyWindow,
    ...(monthlyWindow ? { monthly: monthlyWindow } : {}),
  };
};

export const getPlans = (): PlansResponse => {
  const plans = allowances();
  return {
    guest: { dailySearches: approxSearches(plans.guest.daily) },
    free: { dailySearches: approxSearches(plans.free.daily) },
    pro: { dailySearches: approxSearches(plans.pro.daily), monthlySearches: approxSearches(plans.pro.monthly) },
  };
};
