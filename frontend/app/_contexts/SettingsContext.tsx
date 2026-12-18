"use client";

import type { Entitlement, MeResponse, Profile, ProfileResponse, UsageResponse } from "@/_lib/contract";
import { STORAGE_KEYS, readJson, writeJson } from "@/_lib/storage";
import { browserLanguage } from "@/_lib/languages";
import { apiGet, apiPut } from "@/_lib/api";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { type AuthStatus, useAuth } from "@/_contexts/AuthContext";

export type AuthState = AuthStatus;

interface SettingsContextValue {
  profile: Profile;
  /** False until the stored profile has been read (avoids flashing defaults). */
  ready: boolean;
  /** True once the learner has chosen their languages (on this device or their account). */
  onboarded: boolean;
  authState: AuthState;
  updateProfile: (next: Partial<Profile>) => void;
  /** Swaps native and target languages. */
  swapLanguages: () => void;
  getToken: () => Promise<string | null>;
  usage: UsageResponse | null;
  refreshUsage: () => Promise<void>;
  /** The signed-in user's plan (from GET /v1/me); null when signed out or not loaded. */
  entitlement: Entitlement | null;
  /** Re-reads the plan (after checkout or returning from the billing portal). Null on failure. */
  refreshAccount: () => Promise<Entitlement | null>;
}

const DEFAULT_PROFILE: Profile = { nativeLanguage: "English", targetLanguage: "Japanese" };

const parseProfile = (value: unknown): Profile | null => {
  if (typeof value !== "object" || value === null) return null;
  const { nativeLanguage, targetLanguage } = value as Record<string, unknown>;
  if (typeof nativeLanguage !== "string" || typeof targetLanguage !== "string") return null;
  if (!nativeLanguage.trim() || !targetLanguage.trim()) return null;
  return { nativeLanguage: nativeLanguage.slice(0, 40), targetLanguage: targetLanguage.slice(0, 40) };
};

/** Reads the v1 profile shape so existing users keep their languages. */
const legacyProfile = (): Profile | null => {
  const old = readJson("lexaro:profile:v1") as { nativeLanguage?: unknown; learningLanguage?: unknown } | null;
  return parseProfile(old && { nativeLanguage: old.nativeLanguage, targetLanguage: old.learningLanguage });
};

const SettingsContext = createContext<SettingsContextValue | undefined>(undefined);

export function useSettings() {
  const context = useContext(SettingsContext);
  if (!context) throw new Error("useSettings must be used within a SettingsProvider");
  return context;
}

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const { status: authState, user, getToken: authGetToken } = useAuth();
  const isSignedIn = authState === "signed-in";
  const userId = user?.userId;
  const [profile, setProfile] = useState<Profile>(DEFAULT_PROFILE);
  const [ready, setReady] = useState(false);
  const [onboarded, setOnboarded] = useState(false);
  const [usage, setUsage] = useState<UsageResponse | null>(null);
  const [entitlement, setEntitlement] = useState<Entitlement | null>(null);
  const profileRef = useRef(profile);
  profileRef.current = profile;

  const tokenRef = useRef(authGetToken);
  tokenRef.current = authGetToken;
  const signedInRef = useRef(false);
  signedInRef.current = !!isSignedIn;

  const getToken = useCallback(async () => {
    if (!signedInRef.current) return null;
    try {
      return await tokenRef.current();
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    const stored = parseProfile(readJson(STORAGE_KEYS.profile)) ?? legacyProfile();
    // New visitors are asked what they're learning; explanations default to the browser's language.
    setProfile(stored ?? { ...DEFAULT_PROFILE, nativeLanguage: browserLanguage() ?? "English" });
    setOnboarded(!!stored);
    setReady(true);
  }, []);

  const save = useCallback(
    (next: Profile) => {
      profileRef.current = next;
      setProfile(next);
      setOnboarded(true);
      writeJson(STORAGE_KEYS.profile, next);
      if (!signedInRef.current) return;
      void getToken().then((token) =>
        apiPut<ProfileResponse>("/v1/profile", { token, body: next }).catch((error) =>
          console.warn("Couldn't sync languages", error)
        )
      );
    },
    [getToken]
  );

  // On sign-in, adopt the account's languages, or seed the account with the local ones.
  useEffect(() => {
    if (!isSignedIn) setEntitlement(null);
    if (!ready || !isSignedIn || !userId) return;
    let cancelled = false;
    void (async () => {
      try {
        const token = await getToken();
        const me = await apiGet<MeResponse>("/v1/me", { token });
        if (cancelled) return;
        setEntitlement(me.entitlement ?? null);
        const remote = parseProfile(me.profile);
        if (remote) {
          profileRef.current = remote;
          setProfile(remote);
          setOnboarded(true);
          writeJson(STORAGE_KEYS.profile, remote);
        } else {
          const local = parseProfile(readJson(STORAGE_KEYS.profile));
          if (local) await apiPut<ProfileResponse>("/v1/profile", { token, body: local });
        }
      } catch (error) {
        console.warn("Couldn't load account settings", error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, isSignedIn, userId, getToken]);

  const updateProfile = useCallback(
    (patch: Partial<Profile>) => save({ ...profileRef.current, ...patch }),
    [save]
  );

  const swapLanguages = useCallback(() => {
    const { nativeLanguage, targetLanguage } = profileRef.current;
    save({ nativeLanguage: targetLanguage, targetLanguage: nativeLanguage });
  }, [save]);

  const refreshUsage = useCallback(async () => {
    try {
      setUsage(await apiGet<UsageResponse>("/v1/usage", { token: await getToken() }));
    } catch {
      setUsage(null);
    }
  }, [getToken]);

  const refreshAccount = useCallback(async () => {
    if (!signedInRef.current) return null;
    try {
      const me = await apiGet<MeResponse>("/v1/me", { token: await getToken() });
      setEntitlement(me.entitlement ?? null);
      return me.entitlement ?? null;
    } catch (error) {
      console.warn("Couldn't refresh the plan", error);
      return null;
    }
  }, [getToken]);

  const value = useMemo(
    () => ({
      profile,
      ready,
      onboarded,
      authState,
      updateProfile,
      swapLanguages,
      getToken,
      usage,
      refreshUsage,
      entitlement,
      refreshAccount,
    }),
    [
      profile,
      ready,
      onboarded,
      authState,
      updateProfile,
      swapLanguages,
      getToken,
      usage,
      refreshUsage,
      entitlement,
      refreshAccount,
    ]
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}
