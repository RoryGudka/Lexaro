"use client";

import { Suspense, useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";

import { PostHogProvider as Provider } from "posthog-js/react";
import posthog from "posthog-js";
import { useAuth } from "@/_contexts/AuthContext";

const POSTHOG_KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY;
// Analytics run in production only, so staging and local testing never pollute the data.
const enabled = !!POSTHOG_KEY && process.env.NEXT_PUBLIC_ENVIRONMENT === "production";

// Initialized at module load so it's ready before any child effect captures.
if (enabled && typeof window !== "undefined") {
  posthog.init(POSTHOG_KEY!, {
    api_host: "https://www.uni-dictionary.com/ingest",
    capture_pageview: false,
    session_recording: { maskInputOptions: { password: true } },
  });
}

function PageViewTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (!enabled || !pathname) return;
    const query = searchParams.toString();
    posthog.capture("$pageview", {
      $current_url: `${window.location.origin}${pathname}${query ? `?${query}` : ""}`,
    });
  }, [pathname, searchParams]);

  return null;
}

function UserIdentifier() {
  const { status, user } = useAuth();
  const identifiedId = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled || status === "loading") return;
    if (user && identifiedId.current !== user.userId) {
      posthog.identify(user.userId, { email: user.email || undefined });
      identifiedId.current = user.userId;
    } else if (!user && identifiedId.current) {
      posthog.reset();
      identifiedId.current = null;
    }
  }, [status, user]);

  return null;
}

export default function PostHogProvider({ children }: { children: React.ReactNode }) {
  if (!enabled) return <>{children}</>;
  return (
    <Provider client={posthog}>
      <Suspense fallback={null}>
        <PageViewTracker />
      </Suspense>
      <UserIdentifier />
      {children}
    </Provider>
  );
}
