import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BREAK_ACTIVITIES,
  computeNextMetrics,
  DEFAULT_BREAK_PREFERENCES,
  FAST_DEMO_TIMING_CONFIG,
  FocusSimulationEngine,
  getEffectiveTimingConfig,
  mergeDemoSessionHistory,
  NORMAL_TIMING_CONFIG,
  selectNextBreakActivity,
  shouldTriggerMetricBasedBreak,
  type BreakPreferences,
} from "../lib/simulation/focusSimulation.ts";
import { DEMO_SESSION_HISTORY } from "../mocks/sessionHistory.ts";

describe("FocusSimulationEngine timing and preferences", () => {
  it("defaults to 25s metric updates and ~5-minute break target, with fast-demo option", () => {
    const normal = getEffectiveTimingConfig("normal", "normal");
    assert.equal(normal.metricUpdateIntervalMs, NORMAL_TIMING_CONFIG.metricUpdateIntervalMs);
    assert.equal(normal.breakTargetMonitoringSeconds, NORMAL_TIMING_CONFIG.breakTargetMonitoringSeconds);
    assert.ok(normal.metricUpdateIntervalMs >= 20_000 && normal.metricUpdateIntervalMs <= 30_000);
    assert.equal(normal.breakTargetMonitoringSeconds, 300);
    assert.equal(normal.snoozeDelayMs, 180_000);

    const frequent = getEffectiveTimingConfig("normal", "frequent");
    assert.equal(frequent.breakTargetMonitoringSeconds, 240);

    const fast = getEffectiveTimingConfig("fast-demo", "normal");
    assert.equal(fast.metricUpdateIntervalMs, FAST_DEMO_TIMING_CONFIG.metricUpdateIntervalMs);
    assert.equal(fast.breakTargetMonitoringSeconds, FAST_DEMO_TIMING_CONFIG.breakTargetMonitoringSeconds);
  });

  it("rotates across enabled break activities and never recommends disabled ones", () => {
    assert.equal(BREAK_ACTIVITIES.length, 5);

    const onlyTwo: BreakPreferences = {
      breakRemindersEnabled: true,
      reminderFrequency: "normal",
      enabledActivities: {
        short_walk: true,
        coffee_break: false,
        meditation: false,
        read_book: true,
        play_instrument: false,
      },
    };

    const first = selectNextBreakActivity(onlyTwo, null);
    assert.equal(first?.id, "short_walk");

    const second = selectNextBreakActivity(onlyTwo, first?.id ?? null);
    assert.equal(second?.id, "read_book");

    const third = selectNextBreakActivity(onlyTwo, second?.id ?? null);
    assert.equal(third?.id, "short_walk");

    const noneEnabled: BreakPreferences = {
      ...DEFAULT_BREAK_PREFERENCES,
      enabledActivities: {
        short_walk: false,
        coffee_break: false,
        meditation: false,
        read_book: false,
        play_instrument: false,
      },
    };
    assert.equal(selectNextBreakActivity(noneEnabled, null), null);
  });
});

describe("FocusSimulationEngine 5-minute coherent demo flow", () => {
  it("does not trigger an attention-decline alert when attention is still high", () => {
    const highAttention = {
      attention: 0.82,
      fatigue: 0.22,
      distraction: 0.14,
      cognitiveLoad: 0.54,
      attentionTrend: "STABLE" as const,
      lowAttentionDuration: 0,
      lastIntervention: null,
      interventionsIgnored: 0,
      lastUpdated: "2026-12-03T10:05:00.000Z",
    };

    assert.equal(
      shouldTriggerMetricBasedBreak({
        latest: highAttention,
        monitoringSecondsSinceLastBreak: 300,
        targetMonitoringSeconds: 300,
      }),
      false,
    );
  });

  it("visibly declines attention over 5 minutes, builds lowAttentionDuration, and triggers a consistent alert + break", () => {
    const engine = new FocusSimulationEngine({
      metricUpdateIntervalMs: 25_000,
      breakTargetMonitoringSeconds: 300,
      snoozeDelayMs: 180_000,
    });

    engine.startMonitoring("DEEP_WORK");
    const initial = engine.getSnapshot().series[0];
    assert.equal(initial.attention, 0.82);
    assert.equal(initial.lowAttentionDuration, 0);

    // Simulate 12 ticks x 25s = 300s (5 minutes)
    for (let i = 0; i < 12; i += 1) {
      engine.stepMetrics(25);
    }

    const snap = engine.getSnapshot();
    const latest = snap.series[snap.series.length - 1];
    assert.ok(latest.attention < 0.55, `Expected attention < 0.55, got ${latest.attention}`);
    assert.ok(latest.fatigue > initial.fatigue, "Expected fatigue to increase");
    assert.ok(latest.distraction > initial.distraction, "Expected distraction to increase");
    assert.ok(latest.lowAttentionDuration >= 50, `Expected lowAttentionDuration >= 50, got ${latest.lowAttentionDuration}`);

    // Break recommendation & alert must have triggered consistently with metric values
    assert.ok(snap.activeRecommendation, "Expected break recommendation at ~5 minutes");
    const dropAlert = snap.focusAlerts.find((a) => a.alertType === "SUSTAINED_DROP");
    assert.ok(dropAlert, "Expected SUSTAINED_DROP alert");
    assert.equal(dropAlert.payload.attention, latest.attention);
    assert.equal(dropAlert.payload.lowAttentionDuration, latest.lowAttentionDuration);

    // Accept break -> pauses monitoring, preserves sessionId & data -> resume -> same session continues
    const sessionIdBeforeBreak = snap.sessionId;
    const seriesCountBeforeBreak = snap.series.length;
    const firstActivityId = snap.activeRecommendation.activityId;
    const firstActivityName = snap.activeRecommendation.activityName;
    engine.respondToBreak("ACCEPTED");
    assert.equal(engine.getSnapshot().status, "on_break");
    assert.equal(engine.getSnapshot().sessionId, sessionIdBeforeBreak);
    assert.equal(engine.getSnapshot().series.length, seriesCountBeforeBreak);

    const attentionBeforeResume =
      engine.getSnapshot().series[engine.getSnapshot().series.length - 1].attention;
    engine.resumeFromBreak();
    assert.equal(engine.getSnapshot().status, "monitoring");
    assert.equal(engine.getSnapshot().sessionId, sessionIdBeforeBreak);

    const attentionAfterResume =
      engine.getSnapshot().series[engine.getSnapshot().series.length - 1].attention;
    assert.ok(attentionAfterResume > attentionBeforeResume, "Expected attention to improve after resuming from break");

    // Rotate next break activity & dismiss
    engine.triggerBreakRecommendation();
    const secondRec = engine.getSnapshot().activeRecommendation;
    assert.ok(secondRec);
    assert.notEqual(secondRec.activityId, firstActivityId);
    engine.respondToBreak("DISMISSED");
    assert.equal(engine.getSnapshot().activeRecommendation, null);

    // Stop monitoring -> saves session with accepted break activity & no duplicates
    const activeId = engine.getSnapshot().sessionId;
    engine.stopMonitoring();
    assert.equal(engine.getSnapshot().status, "ended");
    const savedRecord = engine.getSnapshot().history.find((item) => item.id === activeId);
    assert.ok(savedRecord);
    assert.deepEqual(savedRecord.breakActivities, [firstActivityName]);

    const merged = mergeDemoSessionHistory([savedRecord, savedRecord], DEMO_SESSION_HISTORY);
    assert.equal(merged.filter((item) => item.id === activeId).length, 1);
  });

  it("generates correlated recovery ticks after a break", () => {
    const fatigued = {
      attention: 0.44,
      fatigue: 0.66,
      distraction: 0.42,
      cognitiveLoad: 0.68,
      attentionTrend: "DECLINING" as const,
      lowAttentionDuration: 125,
      lastIntervention: null,
      interventionsIgnored: 0,
      lastUpdated: "2026-12-03T10:05:00.000Z",
    };

    const recovered = computeNextMetrics(
      fatigued,
      13,
      "DEEP_WORK",
      4,
      "2026-12-03T10:05:25.000Z",
      25,
    );

    assert.ok(recovered.attention > fatigued.attention);
    assert.ok(recovered.fatigue < fatigued.fatigue);
    assert.equal(recovered.attentionTrend, "IMPROVING");
  });

  it("snoozes for exactly 3 minutes (180,000 ms), keeps monitoring active, and prevents duplicate timers", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const engine = new FocusSimulationEngine();

    engine.startMonitoring("DEEP_WORK");
    const activeSessionId = engine.getSnapshot().sessionId;
    engine.triggerBreakRecommendation();
    const initialRec = engine.getSnapshot().activeRecommendation;
    assert.ok(initialRec);

    engine.respondToBreak("SNOOZED");
    assert.equal(engine.getSnapshot().activeRecommendation, null);
    assert.equal(engine.getSnapshot().status, "monitoring");
    assert.equal(engine.getSnapshot().sessionId, activeSessionId);

    // Advance 2 minutes 59 seconds: suggestion must not reappear yet
    t.mock.timers.tick(179_000);
    assert.equal(engine.getSnapshot().activeRecommendation, null);

    // Trigger another recommendation and snooze again before first timer fires -> replaces previous timer
    engine.triggerBreakRecommendation(initialRec.activityId);
    engine.respondToBreak("SNOOZED");
    assert.equal(engine.getSnapshot().activeRecommendation, null);

    // Advance 1 second (when the first timer would have fired): must NOT fire
    t.mock.timers.tick(1_000);
    assert.equal(engine.getSnapshot().activeRecommendation, null);

    // Advance remaining 179 seconds to complete the second 180,000 ms snooze
    t.mock.timers.tick(179_000);
    const resumedRec = engine.getSnapshot().activeRecommendation;
    assert.ok(resumedRec);
    assert.equal(resumedRec.activityId, initialRec.activityId);
    assert.equal(engine.getSnapshot().status, "monitoring");
    assert.equal(engine.getSnapshot().sessionId, activeSessionId);

    engine.stopMonitoring();
  });
});
