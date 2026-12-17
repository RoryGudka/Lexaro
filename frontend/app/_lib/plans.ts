"use client";

import { useEffect, useState } from "react";

import type { PlansResponse } from "@/_lib/contract";
import { apiGet } from "@/_lib/api";

/** App Store page of the iOS app, where Pro is sold. Empty hides the link. */
export const APP_STORE_URL = (process.env.NEXT_PUBLIC_APP_STORE_URL ?? "").trim();

/** Used until (or if) GET /v1/plans answers; mirrors the defaults in the spec. */
export const DEFAULT_PLANS: PlansResponse = {
  guest: { dailySearches: 10 },
  free: { dailySearches: 25 },
  pro: { dailySearches: 125, monthlySearches: 1000 },
};

let cached: PlansResponse | null = null;
let pending: Promise<PlansResponse> | null = null;

const isPlans = (value: unknown): value is PlansResponse =>
  typeof (value as PlansResponse | null)?.pro?.dailySearches === "number" &&
  typeof (value as PlansResponse | null)?.pro?.monthlySearches === "number";

/** Plan allowances for upgrade copy, fetched once per page load. */
export function usePlans(enabled = true): PlansResponse {
  const [plans, setPlans] = useState<PlansResponse>(cached ?? DEFAULT_PLANS);

  useEffect(() => {
    if (!enabled || cached) return;
    let cancelled = false;
    pending ??= apiGet<unknown>("/v1/plans").then(
      (value) => (cached = isPlans(value) ? value : DEFAULT_PLANS),
      () => {
        pending = null;
        return DEFAULT_PLANS;
      }
    );
    void pending.then((value) => {
      if (!cancelled) setPlans(value);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return plans;
}
