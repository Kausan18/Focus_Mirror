import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildSocketUrl,
  computeReconnectDelayMs,
  parseServerMessage,
  SessionSocketClient,
} from "../services/ws/sessionSocketClient.ts";

describe("WebSocket protocol parsing and client lifecycle", () => {
  it("builds encoded session socket URLs with JWT query auth", () => {
    const url = buildSocketUrl("sess/123", "a.b.c+d", "ws://localhost:80/");
    assert.equal(url, "ws://localhost:80/ws/session/sess%2F123?token=a.b.c%2Bd");
  });

  it("parses all documented server message types safely", () => {
    assert.deepEqual(
      parseServerMessage(
        JSON.stringify({
          type: "CONNECTED",
          sessionId: "s1",
          message: "WebSocket connection established",
        }),
      ),
      {
        type: "CONNECTED",
        sessionId: "s1",
        message: "WebSocket connection established",
      },
    );

    const stateUpdate = parseServerMessage(
      JSON.stringify({
        type: "STATE_UPDATE",
        payload: { attention: 0.72, fatigue: 0.31, distraction: 0.18 },
      }),
    );
    assert.equal(stateUpdate?.type, "STATE_UPDATE");

    const focusAlert = parseServerMessage(
      JSON.stringify({
        type: "FOCUS_ALERT",
        alertType: "SUSTAINED_DROP",
        severity: "HIGH",
        payload: { attention: 0.41, duration: 135 },
      }),
    );
    assert.equal(focusAlert?.type, "FOCUS_ALERT");

    const intervention = parseServerMessage(
      JSON.stringify({
        type: "INTERVENTION",
        interventionId: "int-1",
        recommendation: { type: "SHORT_WALK", duration: 5 },
      }),
    );
    assert.equal(intervention?.type, "INTERVENTION");

    assert.deepEqual(parseServerMessage(JSON.stringify({ type: "PONG" })), {
      type: "PONG",
    });
  });

  it("rejects malformed JSON and incomplete frames", () => {
    assert.equal(parseServerMessage("not json {"), null);
    assert.equal(parseServerMessage(JSON.stringify({ type: "UNKNOWN" })), null);
    assert.equal(
      parseServerMessage(
        JSON.stringify({ type: "STATE_UPDATE", payload: { attention: "bad" } }),
      ),
      null,
    );
    assert.equal(
      parseServerMessage(
        JSON.stringify({ type: "FOCUS_ALERT", alertType: "DROP" }),
      ),
      null,
    );
  });

  it("computes bounded exponential backoff delays", () => {
    assert.equal(computeReconnectDelayMs(1, 1000, 16000), 1000);
    assert.equal(computeReconnectDelayMs(2, 1000, 16000), 2000);
    assert.equal(computeReconnectDelayMs(3, 1000, 16000), 4000);
    assert.equal(computeReconnectDelayMs(5, 1000, 16000), 16000);
    assert.equal(computeReconnectDelayMs(8, 1000, 16000), 16000);
  });

  it("sends INTERVENTION_RESPONSE and cleans up on disconnect", () => {
    const sentPayloads: string[] = [];
    let closedCount = 0;

    class MockWebSocket {
      static readonly CONNECTING = 0;
      static readonly OPEN = 1;
      readyState = MockWebSocket.OPEN;
      onopen: (() => void) | null = null;
      onclose: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onmessage: ((event: { data: string }) => void) | null = null;
      readonly url: string;

      constructor(url: string) {
        this.url = url;
      }

      send(data: string): void {
        sentPayloads.push(data);
      }

      close(): void {
        closedCount += 1;
      }
    }

    const originalWebSocket = globalThis.WebSocket;
    Object.defineProperty(globalThis, "WebSocket", {
      value: MockWebSocket,
      configurable: true,
    });

    try {
      const statuses: string[] = [];
      const client = new SessionSocketClient({
        sessionId: "sess-1",
        jwt: "a.b.c",
        pingIntervalMs: 0,
        onStatusChange: (status) => statuses.push(status),
      });

      client.connect();
      const didSend = client.sendInterventionResponse("int-42", "ACCEPTED");
      assert.equal(didSend, true);
      assert.deepEqual(JSON.parse(sentPayloads[0] ?? "{}"), {
        type: "INTERVENTION_RESPONSE",
        payload: {
          interventionId: "int-42",
          response: "ACCEPTED",
        },
      });

      client.disconnect();
      assert.equal(closedCount, 1);
      assert.equal(client.sendInterventionResponse("int-42", "DISMISSED"), false);
      assert.ok(statuses.includes("connecting"));
    } finally {
      Object.defineProperty(globalThis, "WebSocket", {
        value: originalWebSocket,
        configurable: true,
      });
    }
  });
});
