import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  endSession,
  getCurrentSession,
  getSessionHistory,
  startSession,
  type SessionResponse,
} from "../services/api/session.ts";
import { ApiError } from "../services/api/client.ts";

const session: SessionResponse = {
  sessionId: "session-123",
  userId: "user-123",
  mode: "STUDY",
  status: "ACTIVE",
  taskType: null,
  startTime: "2026-12-07T10:00:00.000Z",
  endTime: null,
  durationSeconds: null,
  averageAttention: null,
  averageFatigue: null,
  averageDistraction: null,
  averageCognitiveLoad: null,
  totalInterventions: 0,
  acceptedInterventions: 0,
  liveState: null,
};

async function withMockedFetch<T>(
  mockFetch: typeof fetch,
  run: () => Promise<T>,
): Promise<T> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockFetch;

  try {
    return await run();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("session API", () => {
  it("starts a session with its mode and bearer token", async () => {
    await withMockedFetch(async (input, init) => {
      assert.ok(String(input).endsWith("/api/session/start"));
      assert.equal(init?.method, "POST");
      assert.equal(init?.headers && new Headers(init.headers).get("Authorization"), "Bearer jwt");
      assert.deepEqual(JSON.parse(String(init?.body)), { mode: "DEEP_WORK" });
      return jsonResponse(session);
    }, async () => {
      assert.deepEqual(await startSession("DEEP_WORK", "jwt"), session);
    });
  });

  it("ends a session with POST and no request body", async () => {
    await withMockedFetch(async (input, init) => {
      assert.ok(String(input).endsWith("/api/session/end/session-123"));
      assert.equal(init?.method, "POST");
      assert.equal(init?.body, undefined);
      return jsonResponse({ ...session, status: "ENDED" });
    }, async () => {
      assert.equal((await endSession("session-123", "jwt")).status, "ENDED");
    });
  });

  it("returns null only when the current-session endpoint responds with 404", async () => {
    await withMockedFetch(async () => jsonResponse({ detail: "Not found" }, 404), async () => {
      assert.equal(await getCurrentSession("jwt"), null);
    });

    await withMockedFetch(async () => jsonResponse({ detail: "Server error" }, 500), async () => {
      await assert.rejects(getCurrentSession("jwt"), ApiError);
    });
  });

  it("returns the session history array", async () => {
    await withMockedFetch(async (input, init) => {
      assert.ok(String(input).endsWith("/api/session/history"));
      assert.equal(init?.method, "GET");
      return jsonResponse([session]);
    }, async () => {
      assert.deepEqual(await getSessionHistory("jwt"), [session]);
    });
  });
});
