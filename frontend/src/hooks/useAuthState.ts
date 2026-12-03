"use client";

import { useCallback, useSyncExternalStore } from "react";
import {
  AUTH_CHANGE_EVENT,
  clearJwt,
  evaluateLocalAuthStatus,
  getJwt,
  type LocalAuthStatus,
} from "@/lib/auth/jwt";

const SERVER_TOKEN_SENTINEL = "__SSR_AUTH_CHECKING__";

function subscribeAuth(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  const handler = () => {
    onStoreChange();
  };

  window.addEventListener("storage", handler);
  window.addEventListener(AUTH_CHANGE_EVENT, handler);

  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener(AUTH_CHANGE_EVENT, handler);
  };
}

function getClientTokenSnapshot(): string | null {
  return getJwt();
}

function getServerTokenSnapshot(): string | null {
  return SERVER_TOKEN_SENTINEL;
}

export type AuthState = {
  status: LocalAuthStatus;
  token: string | null;
  hasLocalToken: boolean;
  logout: () => void;
};

/**
 * Hydration-safe local authentication state hook.
 * Checks local JWT presence and optional `exp` claim only — does not claim
 * server-side verification (`GET /api/auth/me` is pending backend confirmation).
 */
export function useAuthState(): AuthState {
  const snapshot = useSyncExternalStore(
    subscribeAuth,
    getClientTokenSnapshot,
    getServerTokenSnapshot,
  );

  const logout = useCallback(() => {
    clearJwt();
  }, []);

  if (snapshot === SERVER_TOKEN_SENTINEL) {
    return {
      status: "checking",
      token: null,
      hasLocalToken: false,
      logout,
    };
  }

  const status = evaluateLocalAuthStatus(snapshot);

  return {
    status,
    token: status === "authenticated" ? snapshot : null,
    hasLocalToken: Boolean(snapshot),
    logout,
  };
}
