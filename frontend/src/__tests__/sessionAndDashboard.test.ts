import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatDuration,
  formatPercentage,
  formatTimestampUtc,
  getDashboardMetrics,
  getSessionSummary,
} from "../components/dashboard/dashboardData.ts";
import {
  createInitialDemoSessionState,
  reduceDemoSession,
} from "../lib/session/demoSession.ts";
import { MOCK_LIVE_STATES } from "../mocks/liveState.ts";

describe("Demo session state machine", () => {
  it("handles mode selection, start, elapsed ticks, end confirmation, and reset", () => {
    let state = createInitialDemoSessionState("DEEP_WORK");
    assert.equal(state.phase, "idle");
    assert.equal(state.selectedMode, "DEEP_WORK");

    state = reduceDemoSession(state, { type: "selectMode", mode: "STUDY" });
    assert.equal(state.selectedMode, "STUDY");

    state = reduceDemoSession(state, { type: "startRequested" });
    assert.equal(state.phase, "starting");

    state = reduceDemoSession(state, {
      type: "startSucceeded",
      sessionId: "demo-study-1",
      startedAtIso: "2026-12-02T10:00:00.000Z",
    });
    assert.equal(state.phase, "active");
    assert.equal(state.activeSessionId, "demo-study-1");

    state = reduceDemoSession(state, { type: "tick" });
    state = reduceDemoSession(state, { type: "tick" });
    assert.equal(state.elapsedSeconds, 2);

    // Mode cannot change while active
    state = reduceDemoSession(state, { type: "selectMode", mode: "MEETING" });
    assert.equal(state.selectedMode, "STUDY");

    state = reduceDemoSession(state, { type: "openEndConfirm" });
    assert.equal(state.confirmingEnd, true);

    state = reduceDemoSession(state, { type: "cancelEndConfirm" });
    assert.equal(state.confirmingEnd, false);

    state = reduceDemoSession(state, { type: "endRequested" });
    assert.equal(state.phase, "ending");

    state = reduceDemoSession(state, {
      type: "endSucceeded",
      endedAtIso: "2026-12-02T10:00:02.000Z",
    });
    assert.equal(state.phase, "ended");

    state = reduceDemoSession(state, { type: "reset" });
    assert.equal(state.phase, "idle");
    assert.equal(state.elapsedSeconds, 0);
  });
});

describe("Dashboard data selectors and mock replay", () => {
  it("derives accurate metrics, deltas, badges, and session summary from MOCK_LIVE_STATES", () => {
    const series = [...MOCK_LIVE_STATES];
    const metrics = getDashboardMetrics(series);
    assert.equal(metrics.length, 4);

    const attention = metrics.find((m) => m.key === "attention");
    assert.ok(attention);
    assert.equal(formatPercentage(attention.value), "64%");
    assert.equal(attention.badgeLabel, "IMPROVING");
    assert.equal(attention.delta, 23);

    const fatigue = metrics.find((m) => m.key === "fatigue");
    assert.ok(fatigue);
    assert.equal(fatigue.badgeLabel, "MODERATE");

    const summary = getSessionSummary(series, "ACTIVE");
    assert.ok(summary);
    assert.equal(summary.durationSeconds, 3000);
    assert.equal(summary.sampleCount, 4);
    assert.equal(formatDuration(summary.durationSeconds), "50m 0s");
    assert.ok(summary.lastUpdated);
    assert.equal(formatTimestampUtc(summary.lastUpdated), "10:50 UTC");
  });
});
