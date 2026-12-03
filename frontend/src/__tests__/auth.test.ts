import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clearJwt,
  evaluateLocalAuthStatus,
  findJwtInUnknownPayload,
  getJwt,
  inspectJwtLocally,
  isJwtLike,
  saveJwt,
} from "../lib/auth/jwt.ts";

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.signature_segment`;
}

describe("JWT & local authentication utilities", () => {
  it("recognizes valid 3-segment JWT strings and rejects invalid ones", () => {
    const token = makeJwt({ sub: "user-123" });
    assert.equal(isJwtLike(token), true);
    assert.equal(isJwtLike("not-a-jwt"), false);
    assert.equal(isJwtLike("only.two"), false);
  });

  it("extracts JWT from unknown login response payloads", () => {
    const token = makeJwt({ sub: "user-456" });
    assert.equal(findJwtInUnknownPayload({ access_token: token, user: {} }), token);
    assert.equal(findJwtInUnknownPayload({ token }), token);
    assert.equal(findJwtInUnknownPayload({ user: { name: "Alex" } }), null);
    assert.equal(findJwtInUnknownPayload(null), null);
  });

  it("detects locally expired vs active JWTs via exp claim", () => {
    const nowMs = 1_800_000_000_000;
    const futureToken = makeJwt({ sub: "u1", exp: Math.floor(nowMs / 1000) + 3600 });
    const pastToken = makeJwt({ sub: "u1", exp: Math.floor(nowMs / 1000) - 60 });

    const futureInfo = inspectJwtLocally(futureToken, nowMs);
    assert.equal(futureInfo.isValidFormat, true);
    assert.equal(futureInfo.isExpired, false);
    assert.equal(evaluateLocalAuthStatus(futureToken, nowMs), "authenticated");

    const pastInfo = inspectJwtLocally(pastToken, nowMs);
    assert.equal(pastInfo.isValidFormat, true);
    assert.equal(pastInfo.isExpired, true);
    assert.equal(evaluateLocalAuthStatus(pastToken, nowMs), "expired");

    assert.equal(evaluateLocalAuthStatus(null, nowMs), "unauthenticated");
    assert.equal(evaluateLocalAuthStatus("bad-token", nowMs), "expired");
  });

  it("saves, reads, and clears JWT cleanly in localStorage", () => {
    const store = new Map<string, string>();
    const dispatchedEvents: string[] = [];

    const mockWindow = {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
      dispatchEvent: (event: Event) => {
        dispatchedEvents.push(event.type);
        return true;
      },
    };

    const originalWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      value: mockWindow,
      configurable: true,
    });

    try {
      const token = makeJwt({ sub: "u-local" });
      assert.equal(getJwt(), null);
      saveJwt(token);
      assert.equal(getJwt(), token);
      clearJwt();
      assert.equal(getJwt(), null);
      assert.equal(dispatchedEvents.length, 2);
    } finally {
      Object.defineProperty(globalThis, "window", {
        value: originalWindow,
        configurable: true,
      });
    }
  });
});
