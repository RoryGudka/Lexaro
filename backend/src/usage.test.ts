import assert from "node:assert/strict";
import { test } from "node:test";

// Use the in-memory store and small, predictable limits.
process.env.TABLE_NAME = "";
process.env.LIMIT_DAILY_ANON_USD = "0.01"; // 10_000 µ$
process.env.LIMIT_DAILY_USER_USD = "0.02"; // 20_000 µ$
process.env.LIMIT_DAILY_PRO_USD = "0.1"; // 100_000 µ$
process.env.LIMIT_MONTHLY_PRO_USD = "0.04"; // 40_000 µ$ (below daily so the monthly cap binds here)
process.env.LIMIT_WEEKLY_GLOBAL_USD = "0.1"; // 100_000 µ$ for guest + free
process.env.LIMIT_WEEKLY_PRO_GLOBAL_USD = "100";
process.env.RATE_LIMIT_ANON_PER_MINUTE = "2";
process.env.RATE_LIMIT_USER_PER_MINUTE = "3";
process.env.RATE_LIMIT_PRO_PER_MINUTE = "5";
process.env.SEARCH_COST_USD = "0.01";

const { reserve, getUsage, getPlans, consumeRateLimit, subjectFor } = await import("./usage");

test("reservations settle to the actual cost and enforce the daily limit", async () => {
  const subject = subjectFor(null, "203.0.113.7");
  const first = await reserve(subject, 6_000);
  await first.settle(2_000);
  assert.equal((await getUsage(subject)).usedFraction, 0.2);

  await reserve(subject, 6_000); // 8_000 of 10_000 reserved
  await assert.rejects(reserve(subject, 6_000), { code: "DAILY_LIMIT" });
  // A failed reservation is rolled back.
  assert.equal((await getUsage(subject)).usedFraction, 0.8);
});

test("rate limits per subject", async () => {
  const subject = subjectFor(null, "2001:db8:1:2::9");
  await consumeRateLimit(subject);
  await consumeRateLimit(subject);
  await assert.rejects(consumeRateLimit(subject), { code: "RATE_LIMITED" });
  // Same IPv6 /64 counts as the same client.
  await assert.rejects(consumeRateLimit(subjectFor(null, "2001:db8:1:2::abcd")), { code: "RATE_LIMITED" });
});

test("rate limits per plan", async () => {
  const free = subjectFor("rate-free", "198.51.100.1");
  for (let i = 0; i < 3; i++) await consumeRateLimit(free);
  await assert.rejects(consumeRateLimit(free), { code: "RATE_LIMITED" });

  const pro = subjectFor("rate-pro", "198.51.100.1", "pro");
  for (let i = 0; i < 5; i++) await consumeRateLimit(pro);
  await assert.rejects(consumeRateLimit(pro), { code: "RATE_LIMITED" });
});

test("plans expose allowances as searches", () => {
  assert.deepEqual(getPlans(), {
    guest: { dailySearches: 1 },
    free: { dailySearches: 2 },
    pro: { dailySearches: 10, monthlySearches: 4 },
  });
});

test("usage reports the plan, windows and approximate searches", async () => {
  const guest = await getUsage(subjectFor(null, "192.0.2.50"));
  assert.equal(guest.plan, "guest");
  assert.equal(guest.signedIn, false);
  assert.equal(guest.daily.approxSearches, 1);
  assert.equal(guest.monthly, undefined);

  const free = await getUsage(subjectFor("usage-free", "192.0.2.50"));
  assert.equal(free.plan, "free");
  assert.equal(free.daily.approxSearches, 2);
  assert.equal(free.monthly, undefined);

  const proSubject = subjectFor("usage-pro", "192.0.2.50", "pro");
  await reserve(proSubject, 10_000);
  const pro = await getUsage(proSubject);
  assert.equal(pro.plan, "pro");
  assert.equal(pro.daily.usedFraction, 0.1);
  assert.equal(pro.monthly?.usedFraction, 0.25);
  assert.equal(pro.monthly?.approxSearches, 4);
  // The monthly window is the more-used one, so it is the binding window.
  assert.equal(pro.usedFraction, 0.25);
  assert.equal(pro.resetsAt, pro.monthly?.resetsAt);
  const reset = new Date(pro.monthly!.resetsAt);
  assert.equal(reset.getUTCDate(), 1);
  assert.equal(reset.getUTCHours(), 0);
});

test("free users get the free daily budget", async () => {
  const subject = subjectFor("budget-free", "192.0.2.60");
  await reserve(subject, 15_000);
  await assert.rejects(reserve(subject, 10_000), (error: Error & { code?: string }) => {
    assert.equal(error.code, "DAILY_LIMIT");
    assert.match(error.message, /free limit/);
    return true;
  });
  // The same user on Pro shares the day's counter but gets the Pro limit.
  await reserve(subjectFor("budget-free", "192.0.2.60", "pro"), 10_000);
});

test("pro users hit the monthly limit", async () => {
  const subject = subjectFor("budget-pro", "192.0.2.70", "pro");
  await reserve(subject, 30_000);
  await assert.rejects(reserve(subject, 20_000), { code: "MONTHLY_LIMIT" });
  const usage = await getUsage(subject);
  assert.equal(usage.monthly?.usedFraction, 0.75);
});

// Runs last: it exhausts the shared guest + free weekly pool.
test("pro is not blocked when the guest + free weekly pool is exhausted", async () => {
  let blocked = false;
  for (let i = 0; i < 20 && !blocked; i++) {
    try {
      await reserve(subjectFor(`pool-free-${i}`, "192.0.2.80"), 19_000);
    } catch (error) {
      assert.equal((error as { code?: string }).code, "CAPACITY");
      blocked = true;
    }
  }
  assert.ok(blocked, "the weekly pool should run out");
  await assert.rejects(reserve(subjectFor("pool-free-late", "192.0.2.80"), 2_000), { code: "CAPACITY" });
  await assert.rejects(reserve(subjectFor(null, "192.0.2.81"), 2_000), { code: "CAPACITY" });
  await reserve(subjectFor("pool-pro", "192.0.2.80", "pro"), 19_000);
});
