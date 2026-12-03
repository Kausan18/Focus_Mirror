const JWT_STORAGE_KEY = "focusmirror.jwt";
export const AUTH_CHANGE_EVENT = "focusmirror:auth-change";

export type LocalAuthStatus =
  | "checking"
  | "authenticated"
  | "expired"
  | "unauthenticated";

export type LocalJwtInspection = {
  isValidFormat: boolean;
  isExpired: boolean;
  expiresAtMs: number | null;
};

export function isJwtLike(value: string): boolean {
  return /^[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+$/.test(value);
}

export function findJwtInUnknownPayload(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  for (const value of Object.values(payload as Record<string, unknown>)) {
    if (typeof value === "string" && isJwtLike(value)) {
      return value;
    }
  }

  return null;
}

function decodeBase64Url(segment: string): string | null {
  try {
    const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(
      normalized.length + ((4 - (normalized.length % 4)) % 4),
      "=",
    );

    if (typeof atob === "function") {
      return atob(padded);
    }

    if (typeof Buffer !== "undefined") {
      return Buffer.from(padded, "base64").toString("utf8");
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Inspects a JWT string locally (format + optional numeric `exp` claim).
 * NOTE: This does NOT verify cryptographic signatures or server revocation.
 */
export function inspectJwtLocally(
  token: string,
  nowMs: number = Date.now(),
): LocalJwtInspection {
  if (!isJwtLike(token)) {
    return { isValidFormat: false, isExpired: false, expiresAtMs: null };
  }

  const parts = token.split(".");
  const decoded = decodeBase64Url(parts[1] ?? "");
  if (!decoded) {
    return { isValidFormat: true, isExpired: false, expiresAtMs: null };
  }

  try {
    const parsed = JSON.parse(decoded) as Record<string, unknown>;
    if (typeof parsed.exp === "number" && Number.isFinite(parsed.exp)) {
      const expiresAtMs = parsed.exp * 1000;
      return {
        isValidFormat: true,
        isExpired: expiresAtMs <= nowMs,
        expiresAtMs,
      };
    }
  } catch {
    // Non-JSON payload; treat format as valid and expiry unknown.
  }

  return { isValidFormat: true, isExpired: false, expiresAtMs: null };
}

export function evaluateLocalAuthStatus(
  token: string | null,
  nowMs: number = Date.now(),
): Exclude<LocalAuthStatus, "checking"> {
  if (!token) {
    return "unauthenticated";
  }

  const inspection = inspectJwtLocally(token, nowMs);
  if (!inspection.isValidFormat || inspection.isExpired) {
    return "expired";
  }

  return "authenticated";
}

function notifyAuthChange(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(AUTH_CHANGE_EVENT));
  }
}

export function saveJwt(token: string): void {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.setItem(JWT_STORAGE_KEY, token);
  notifyAuthChange();
}

export function getJwt(): string | null {
  if (typeof window === "undefined") {
    return null;
  }

  return window.localStorage.getItem(JWT_STORAGE_KEY);
}

export function clearJwt(): void {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.removeItem(JWT_STORAGE_KEY);
  notifyAuthChange();
}
