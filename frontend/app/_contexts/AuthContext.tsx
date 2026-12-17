"use client";

import "aws-amplify/auth/enable-oauth-listener";

import { authEnabled, configureAuth } from "@/_lib/auth";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { fetchAuthSession, fetchUserAttributes, getCurrentUser, signOut as amplifySignOut } from "aws-amplify/auth";

import { Hub } from "aws-amplify/utils";

configureAuth();

export type AuthStatus = "loading" | "signed-in" | "signed-out";

export interface AuthUser {
  userId: string;
  email: string;
}

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  /** False when no Cognito user pool is configured (sign-in UI is hidden). */
  enabled: boolean;
  /** A fresh access token for the API, or null when signed out. */
  getToken: () => Promise<string | null>;
  signOut: () => Promise<void>;
  /** Re-reads the current user (e.g. right after signing in). */
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider");
  return context;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>(authEnabled ? "loading" : "signed-out");

  const refresh = useCallback(async () => {
    if (!authEnabled) return;
    try {
      const current = await getCurrentUser();
      const attributes = await fetchUserAttributes().catch(() => ({}) as Record<string, string>);
      setUser({
        userId: current.userId,
        email: attributes.email ?? current.signInDetails?.loginId ?? "",
      });
      setStatus("signed-in");
    } catch {
      setUser(null);
      setStatus("signed-out");
    }
  }, []);

  useEffect(() => {
    void refresh();
    if (!authEnabled) return;
    return Hub.listen("auth", ({ payload }) => {
      switch (payload.event) {
        case "signedIn":
        case "signInWithRedirect":
        case "signedOut":
        case "tokenRefresh_failure":
          void refresh();
      }
    });
  }, [refresh]);

  const getToken = useCallback(async () => {
    if (!authEnabled) return null;
    try {
      const session = await fetchAuthSession();
      return session.tokens?.accessToken?.toString() ?? null;
    } catch {
      return null;
    }
  }, []);

  const signOut = useCallback(async () => {
    await amplifySignOut();
    setUser(null);
    setStatus("signed-out");
  }, []);

  const value = useMemo(
    () => ({ status, user, enabled: authEnabled, getToken, signOut, refresh }),
    [status, user, getToken, signOut, refresh]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
