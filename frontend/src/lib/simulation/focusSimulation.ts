/**
 * FocusMirror — Independent Frontend Mock Cognitive-Monitoring Simulation Engine.
 *
 * DEMO SIMULATION – MOCK DATA:
 * Strictly frontend-only. Does NOT use AI/ML models, transmit camera frames,
 * or call backend APIs. Designed for a realistic ~5-minute cognitive-monitoring
 * demonstration:
 *   - Metrics update every 25s (within 20–30s) with gradual, correlated shifts.
 *   - Attention declines from a focused baseline while fatigue & distraction rise.
 *   - Low Attention Window tracks actual simulated low-attention duration.
 *   - Focus alerts & break recommendations trigger at ~5 minutes of continuous
 *     monitoring ONLY when simulated metric conditions confirm attention decline.
 *   - Accepting a break pauses monitoring; resuming produces gradual recovery.
 *
 * Live Session mode (SessionSocketClient) does NOT depend on this module.
 */

import {
  DEMO_SESSION_HISTORY,
  type DemoSessionRecord,
} from "../../mocks/sessionHistory.ts";
import type {
  AttentionTrend,
  InterventionResponseValue,
  InterventionType,
  LiveSessionState,
  SessionMode,
} from "../../types/api.ts";

/* -------------------------------------------------------------------------- */
/* Types & Constants                                                          */
/* -------------------------------------------------------------------------- */

export type BreakActivityId =
  | "short_walk"
  | "coffee_break"
  | "meditation"
  | "read_book"
  | "play_instrument";

export type BreakActivityDefinition = {
  id: BreakActivityId;
  name: string;
  durationMinutes: number;
  durationLabel: string;
  description: string;
  interventionType: InterventionType;
};

export type ReminderFrequency = "normal" | "frequent" | "relaxed";

export type SimulationTimingProfile = "normal" | "fast-demo";

export type SimulationTimingConfig = {
  metricUpdateIntervalMs: number;
  breakTargetMonitoringSeconds: number;
  snoozeDelayMs: number;
};

export type BreakPreferences = {
  breakRemindersEnabled: boolean;
  reminderFrequency: ReminderFrequency;
  enabledActivities: Record<BreakActivityId, boolean>;
};

export type SimulationStatus = "idle" | "monitoring" | "on_break" | "ended";

export type DemoBreakRecommendation = {
  interventionId: string;
  activityId: BreakActivityId;
  activityName: string;
  durationMinutes: number;
  durationLabel: string;
  description: string;
  reason: string;
  interventionType: InterventionType;
  receivedAt: string;
};

export type DemoFocusAlert = {
  id: string;
  alertType: string;
  severity: "LOW" | "MEDIUM" | "HIGH";
  title: string;
  message: string;
  payload: Record<string, number | string>;
  receivedAt: string;
  isDemo: true;
};

export type DemoEventItem = {
  id: string;
  type:
    | "SYSTEM"
    | "FOCUS_ALERT"
    | "INTERVENTION"
    | "AGENT_MESSAGE"
    | "SESSION_END";
  message: string;
  technicalDetail?: string;
  time: string;
};

export type SimulationSnapshot = {
  status: SimulationStatus;
  sessionId: string | null;
  selectedMode: SessionMode;
  startedAtIso: string | null;
  endedAtIso: string | null;
  /** Continuous active monitoring seconds (pauses while on break). */
  elapsedSeconds: number;
  /** Elapsed seconds spent in the current active break. */
  breakElapsedSeconds: number;
  series: LiveSessionState[];
  lastUpdatedIso: string | null;
  activeRecommendation: DemoBreakRecommendation | null;
  activeBreakActivity: DemoBreakRecommendation | null;
  lastResponse: {
    status: "idle" | "sent";
    value: InterventionResponseValue | null;
    activityName: string | null;
  };
  focusAlerts: DemoFocusAlert[];
  events: DemoEventItem[];
  totalInterventions: number;
  acceptedInterventions: number;
  acceptedBreakNames: string[];
  completedSessionCount: number;
  timingProfile: SimulationTimingProfile;
  preferences: BreakPreferences;
  history: readonly DemoSessionRecord[];
};

export const BREAK_ACTIVITIES: readonly BreakActivityDefinition[] = [
  {
    id: "short_walk",
    name: "Short Walk",
    durationMinutes: 5,
    durationLabel: "5 minutes",
    description:
      "Step away from your screen and walk around to refresh circulation and visual focus.",
    interventionType: "SHORT_WALK",
  },
  {
    id: "coffee_break",
    name: "Coffee Break",
    durationMinutes: 8,
    durationLabel: "5–10 minutes",
    description:
      "Grab water, tea, or coffee and give your working memory a brief reset.",
    interventionType: "COFFEE_BREAK",
  },
  {
    id: "meditation",
    name: "Meditation",
    durationMinutes: 5,
    durationLabel: "5 minutes",
    description:
      "Close your eyes for slow, steady breathing to lower mental tension and fatigue.",
    interventionType: "BREATHING",
  },
  {
    id: "read_book",
    name: "Read a Book",
    durationMinutes: 10,
    durationLabel: "10 minutes",
    description:
      "Read a few pages of a physical book to shift away from task switching and screen glare.",
    interventionType: "NOTIFICATION",
  },
  {
    id: "play_instrument",
    name: "Play a Musical Instrument",
    durationMinutes: 10,
    durationLabel: "10 minutes",
    description:
      "Spend a few minutes playing music to engage a different cognitive rhythm and recharge.",
    interventionType: "NOTIFICATION",
  },
] as const;

/**
 * Default 5-minute demonstration cadence:
 * - Metric updates every 25 seconds (12 visible updates in 5 minutes).
 * - First break recommendation after ~5 minutes (300s) of continuous monitoring
 *   once simulated attention decline conditions are met.
 * - Snooze postpones reminder by 3 minutes (180,000 ms).
 */
export const NORMAL_TIMING_CONFIG: SimulationTimingConfig = {
  metricUpdateIntervalMs: 25 * 1000,
  breakTargetMonitoringSeconds: 300,
  snoozeDelayMs: 180 * 1000,
};

/**
 * Optional accelerated timing for rapid testing or short live walkthroughs.
 */
export const FAST_DEMO_TIMING_CONFIG: SimulationTimingConfig = {
  metricUpdateIntervalMs: 10 * 1000,
  breakTargetMonitoringSeconds: 60,
  snoozeDelayMs: 25 * 1000,
};

const LOW_ATTENTION_THRESHOLD = 0.56;
const ALERT_ATTENTION_THRESHOLD = 0.54;
const RECOVERY_CLEAR_THRESHOLD = 0.62;
const MIN_LOW_ATTENTION_SECONDS_FOR_ALERT = 50;

const PREFERENCES_STORAGE_KEY = "focusmirror.demo.breakPreferences.v1";
const HISTORY_STORAGE_KEY = "focusmirror.demo.sessionHistory.v1";
const MAX_SERIES_POINTS = 24;
const MAX_EVENTS = 12;
const MAX_ALERTS = 5;

export const DEFAULT_BREAK_PREFERENCES: BreakPreferences = {
  breakRemindersEnabled: true,
  reminderFrequency: "normal",
  enabledActivities: {
    short_walk: true,
    coffee_break: true,
    meditation: true,
    read_book: true,
    play_instrument: true,
  },
};

/* -------------------------------------------------------------------------- */
/* Pure Helper Functions (exported for unit tests)                            */
/* -------------------------------------------------------------------------- */

function clampUnit(value: number, min: number, max: number): number {
  return Math.round(Math.max(min, Math.min(max, value)) * 100) / 100;
}

function formatShortDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins > 0) {
    return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  }
  return `${secs}s`;
}

export function getEffectiveTimingConfig(
  profile: SimulationTimingProfile,
  frequency: ReminderFrequency,
  override?: Partial<SimulationTimingConfig>,
): SimulationTimingConfig {
  const base =
    profile === "fast-demo" ? FAST_DEMO_TIMING_CONFIG : NORMAL_TIMING_CONFIG;

  const frequencyMultiplier =
    frequency === "frequent" ? 0.8 : frequency === "relaxed" ? 1.2 : 1;

  return {
    metricUpdateIntervalMs:
      override?.metricUpdateIntervalMs ?? base.metricUpdateIntervalMs,
    breakTargetMonitoringSeconds:
      override?.breakTargetMonitoringSeconds ??
      Math.round(base.breakTargetMonitoringSeconds * frequencyMultiplier),
    snoozeDelayMs: override?.snoozeDelayMs ?? base.snoozeDelayMs,
  };
}

export function getEnabledBreakActivities(
  preferences: BreakPreferences,
): BreakActivityDefinition[] {
  return BREAK_ACTIVITIES.filter(
    (activity) => preferences.enabledActivities[activity.id] === true,
  );
}

/**
 * Selects the next enabled break activity, rotating so the same activity is not
 * repeated consecutively whenever 2 or more activities are enabled.
 */
export function selectNextBreakActivity(
  preferences: BreakPreferences,
  lastActivityId: BreakActivityId | null,
): BreakActivityDefinition | null {
  const enabled = getEnabledBreakActivities(preferences);
  if (enabled.length === 0) {
    return null;
  }

  if (enabled.length === 1 || !lastActivityId) {
    return enabled[0];
  }

  const lastIndex = enabled.findIndex((item) => item.id === lastActivityId);
  if (lastIndex === -1) {
    return enabled[0];
  }

  return enabled[(lastIndex + 1) % enabled.length];
}

export function getModeBaseline(mode: SessionMode): {
  attention: number;
  fatigue: number;
  distraction: number;
  cognitiveLoad: number;
} {
  switch (mode) {
    case "DEEP_WORK":
      return {
        attention: 0.82,
        fatigue: 0.22,
        distraction: 0.14,
        cognitiveLoad: 0.54,
      };
    case "STUDY":
      return {
        attention: 0.79,
        fatigue: 0.24,
        distraction: 0.17,
        cognitiveLoad: 0.5,
      };
    case "VIGILANCE":
      return {
        attention: 0.81,
        fatigue: 0.25,
        distraction: 0.15,
        cognitiveLoad: 0.56,
      };
    case "MEETING":
      return {
        attention: 0.76,
        fatigue: 0.24,
        distraction: 0.2,
        cognitiveLoad: 0.44,
      };
    case "CUSTOM":
      return {
        attention: 0.78,
        fatigue: 0.23,
        distraction: 0.17,
        cognitiveLoad: 0.48,
      };
    case "WORK":
    default:
      return {
        attention: 0.78,
        fatigue: 0.23,
        distraction: 0.18,
        cognitiveLoad: 0.49,
      };
  }
}

/**
 * Computes the next internally consistent cognitive state sample.
 * - During continuous monitoring, attention gradually declines (~3–4 pts/tick)
 *   so that over ~12 ticks (5 minutes at 25s/tick) it moves smoothly from ~80%
 *   to ~42%, crossing the low-attention threshold around 2.5–3 minutes and
 *   accumulating a realistic Low Attention Window before the ~5-minute alert.
 * - Fatigue rises steadily with session duration; distraction rises gently with
 *   periodic fluctuation; cognitive load responds to simulated workload.
 * - After resuming from a break, recovery ticks gradually improve attention and
 *   lower fatigue and distraction.
 */
export function computeNextMetrics(
  previous: LiveSessionState,
  tickIndex: number,
  mode: SessionMode,
  recoveryTicksRemaining: number,
  timestampIso: string,
  elapsedStepSeconds: number,
): LiveSessionState {
  const modeBase = getModeBaseline(mode);
  const wave = Math.sin(tickIndex * 0.95);
  const secondaryWave = Math.cos(tickIndex * 0.7);

  let nextAttention: number;
  let nextFatigue: number;
  let nextDistraction: number;
  let nextCognitiveLoad: number;

  if (recoveryTicksRemaining > 0) {
    nextAttention = clampUnit(
      previous.attention + 0.08 + 0.015 * Math.max(0, wave),
      0.35,
      0.88,
    );
    nextFatigue = clampUnit(previous.fatigue - 0.075, 0.2, 0.84);
    nextDistraction = clampUnit(
      previous.distraction - 0.045 + 0.015 * secondaryWave,
      0.12,
      0.64,
    );
    nextCognitiveLoad = clampUnit(
      previous.cognitiveLoad * 0.65 + modeBase.cognitiveLoad * 0.35 + 0.025 * wave,
      0.32,
      0.82,
    );
  } else {
    const attentionStep = -0.036 + 0.008 * wave;
    nextAttention = clampUnit(previous.attention + attentionStep, 0.34, 0.88);

    const fatigueStep = 0.038 + 0.008 * Math.abs(secondaryWave);
    nextFatigue = clampUnit(previous.fatigue + fatigueStep, 0.2, 0.84);

    const distractionTarget =
      0.16 + (0.84 - nextAttention) * 0.52 + 0.045 * wave;
    nextDistraction = clampUnit(
      previous.distraction * 0.5 + distractionTarget * 0.5,
      0.12,
      0.64,
    );

    const workloadDrift =
      0.065 * secondaryWave + (nextFatigue - 0.25) * 0.22;
    nextCognitiveLoad = clampUnit(
      modeBase.cognitiveLoad + workloadDrift,
      0.34,
      0.84,
    );
  }

  const delta = nextAttention - previous.attention;
  let attentionTrend: AttentionTrend = "STABLE";
  if (delta >= 0.025) {
    attentionTrend = "IMPROVING";
  } else if (delta <= -0.025) {
    attentionTrend = "DECLINING";
  }

  const stepSecs = Math.max(10, Math.round(elapsedStepSeconds));
  const lowAttentionDuration =
    nextAttention < LOW_ATTENTION_THRESHOLD
      ? previous.lowAttentionDuration + stepSecs
      : nextAttention >= RECOVERY_CLEAR_THRESHOLD
        ? 0
        : previous.lowAttentionDuration;

  return {
    attention: nextAttention,
    fatigue: nextFatigue,
    distraction: nextDistraction,
    cognitiveLoad: nextCognitiveLoad,
    attentionTrend,
    lowAttentionDuration,
    lastIntervention: null,
    interventionsIgnored: previous.interventionsIgnored,
    lastUpdated: timestampIso,
  };
}

/**
 * Determines whether current simulated metrics and continuous monitoring time
 * justify generating a sustained-attention-decline alert + break recommendation.
 */
export function shouldTriggerMetricBasedBreak(params: {
  latest: LiveSessionState | undefined;
  monitoringSecondsSinceLastBreak: number;
  targetMonitoringSeconds: number;
  minLowAttentionSeconds?: number;
}): boolean {
  const { latest, monitoringSecondsSinceLastBreak, targetMonitoringSeconds } =
    params;
  if (!latest) {
    return false;
  }

  const minLowWindow =
    params.minLowAttentionSeconds ??
    Math.min(
      MIN_LOW_ATTENTION_SECONDS_FOR_ALERT,
      Math.max(20, Math.round(targetMonitoringSeconds * 0.2)),
    );

  const reachedTimeTarget =
    monitoringSecondsSinceLastBreak >= targetMonitoringSeconds;
  const attentionDeclined =
    latest.attention <= ALERT_ATTENTION_THRESHOLD &&
    latest.lowAttentionDuration >= minLowWindow;

  return reachedTimeTarget && attentionDeclined;
}

export function buildCompletedDemoSessionRecord(params: {
  sessionId: string;
  mode: SessionMode;
  startedAtIso: string;
  endedAtIso: string;
  elapsedSeconds: number;
  series: readonly LiveSessionState[];
  totalInterventions: number;
  acceptedInterventions: number;
  breakActivities?: readonly string[];
}): DemoSessionRecord {
  const count = Math.max(1, params.series.length);
  const sums = params.series.reduce(
    (acc, sample) => {
      acc.attention += sample.attention;
      acc.fatigue += sample.fatigue;
      acc.distraction += sample.distraction;
      acc.cognitiveLoad += sample.cognitiveLoad;
      return acc;
    },
    { attention: 0, fatigue: 0, distraction: 0, cognitiveLoad: 0 },
  );

  return {
    id: params.sessionId,
    mode: params.mode,
    status: "ENDED",
    taskType: `Demo Monitoring Session (${params.mode.replace("_", " ").toLowerCase()})`,
    startTime: params.startedAtIso,
    endTime: params.endedAtIso,
    durationSeconds: Math.max(1, params.elapsedSeconds),
    averageAttention: clampUnit(sums.attention / count, 0, 1),
    averageFatigue: clampUnit(sums.fatigue / count, 0, 1),
    averageDistraction: clampUnit(sums.distraction / count, 0, 1),
    averageCognitiveLoad: clampUnit(sums.cognitiveLoad / count, 0, 1),
    totalInterventions: params.totalInterventions,
    acceptedInterventions: params.acceptedInterventions,
    breakActivities: params.breakActivities
      ? [...params.breakActivities]
      : undefined,
    daysAgo: 0,
  };
}

export function mergeDemoSessionHistory(
  savedLocalSessions: readonly DemoSessionRecord[],
  baselineSessions: readonly DemoSessionRecord[] = DEMO_SESSION_HISTORY,
): DemoSessionRecord[] {
  const seenIds = new Set<string>();
  const merged: DemoSessionRecord[] = [];

  for (const record of [...savedLocalSessions, ...baselineSessions]) {
    if (!seenIds.has(record.id)) {
      seenIds.add(record.id);
      merged.push(record);
    }
  }

  return merged;
}

/* -------------------------------------------------------------------------- */
/* Local Storage Persistence Helpers                                          */
/* -------------------------------------------------------------------------- */

function loadStoredPreferences(): BreakPreferences {
  if (typeof window === "undefined") {
    return DEFAULT_BREAK_PREFERENCES;
  }

  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_BREAK_PREFERENCES;
    }

    const parsed = JSON.parse(raw) as Partial<BreakPreferences>;
    const enabledActivities: Record<BreakActivityId, boolean> = {
      ...DEFAULT_BREAK_PREFERENCES.enabledActivities,
    };

    if (
      parsed.enabledActivities &&
      typeof parsed.enabledActivities === "object"
    ) {
      for (const activity of BREAK_ACTIVITIES) {
        const val = parsed.enabledActivities[activity.id];
        if (typeof val === "boolean") {
          enabledActivities[activity.id] = val;
        }
      }
    }

    const frequency: ReminderFrequency =
      parsed.reminderFrequency === "frequent" ||
      parsed.reminderFrequency === "relaxed" ||
      parsed.reminderFrequency === "normal"
        ? parsed.reminderFrequency
        : "normal";

    return {
      breakRemindersEnabled:
        typeof parsed.breakRemindersEnabled === "boolean"
          ? parsed.breakRemindersEnabled
          : DEFAULT_BREAK_PREFERENCES.breakRemindersEnabled,
      reminderFrequency: frequency,
      enabledActivities,
    };
  } catch {
    return DEFAULT_BREAK_PREFERENCES;
  }
}

function saveStoredPreferences(preferences: BreakPreferences): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(
      PREFERENCES_STORAGE_KEY,
      JSON.stringify(preferences),
    );
  } catch {
    // Ignore storage quota errors in restricted browsing modes.
  }
}

function loadStoredLocalSessions(): DemoSessionRecord[] {
  if (typeof window === "undefined") {
    return [];
  }

  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) {
      return [];
    }

    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed.filter(
      (item): item is DemoSessionRecord =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as DemoSessionRecord).id === "string" &&
        typeof (item as DemoSessionRecord).startTime === "string",
    );
  } catch {
    return [];
  }
}

function saveStoredLocalSessions(sessions: readonly DemoSessionRecord[]): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(sessions));
  } catch {
    // Ignore storage quota errors.
  }
}

/* -------------------------------------------------------------------------- */
/* Singleton Simulation Controller                                            */
/* -------------------------------------------------------------------------- */

function createServerSnapshot(): SimulationSnapshot {
  return {
    status: "idle",
    sessionId: null,
    selectedMode: "DEEP_WORK",
    startedAtIso: null,
    endedAtIso: null,
    elapsedSeconds: 0,
    breakElapsedSeconds: 0,
    series: [],
    lastUpdatedIso: null,
    activeRecommendation: null,
    activeBreakActivity: null,
    lastResponse: { status: "idle", value: null, activityName: null },
    focusAlerts: [],
    events: [],
    totalInterventions: 0,
    acceptedInterventions: 0,
    acceptedBreakNames: [],
    completedSessionCount: 0,
    timingProfile: "normal",
    preferences: DEFAULT_BREAK_PREFERENCES,
    history: DEMO_SESSION_HISTORY,
  };
}

const SERVER_SNAPSHOT: SimulationSnapshot = createServerSnapshot();

export class FocusSimulationEngine {
  private snapshot: SimulationSnapshot;

  private localSessions: DemoSessionRecord[] = [];

  private hydratedFromStorage = false;

  private listeners = new Set<() => void>();

  private elapsedTimer: ReturnType<typeof setInterval> | null = null;

  private metricTimer: ReturnType<typeof setInterval> | null = null;

  private snoozeTimer: ReturnType<typeof setTimeout> | null = null;

  private tickIndex = 0;

  private monitoringSecondsSinceLastBreak = 0;

  private recoveryTicksRemaining = 0;

  private lastRecommendedActivityId: BreakActivityId | null = null;

  private timingOverride?: Partial<SimulationTimingConfig>;

  private eventCounter = 0;

  constructor(timingOverride?: Partial<SimulationTimingConfig>) {
    this.timingOverride = timingOverride;
    this.snapshot = createServerSnapshot();
  }

  private ensureHydrated(): void {
    if (this.hydratedFromStorage || typeof window === "undefined") {
      return;
    }

    this.hydratedFromStorage = true;
    const preferences = loadStoredPreferences();
    this.localSessions = loadStoredLocalSessions();
    this.snapshot = {
      ...this.snapshot,
      preferences,
      history: mergeDemoSessionHistory(this.localSessions),
      completedSessionCount: this.localSessions.length,
    };
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private update(patch: Partial<SimulationSnapshot>): void {
    this.snapshot = {
      ...this.snapshot,
      ...patch,
    };
    this.emit();
  }

  private clearAllTimers(): void {
    if (this.elapsedTimer !== null) {
      clearInterval(this.elapsedTimer);
      this.elapsedTimer = null;
    }
    if (this.metricTimer !== null) {
      clearInterval(this.metricTimer);
      this.metricTimer = null;
    }
    if (this.snoozeTimer !== null) {
      clearTimeout(this.snoozeTimer);
      this.snoozeTimer = null;
    }
  }

  private pushEvent(
    type: DemoEventItem["type"],
    message: string,
    technicalDetail?: string,
    timeIso?: string,
  ): DemoEventItem[] {
    this.eventCounter += 1;
    const item: DemoEventItem = {
      id: `sim-evt-${this.eventCounter}`,
      type,
      message,
      technicalDetail,
      time: timeIso ?? new Date().toISOString(),
    };
    return [item, ...this.snapshot.events].slice(0, MAX_EVENTS);
  }

  private getTiming(): SimulationTimingConfig {
    return getEffectiveTimingConfig(
      this.snapshot.timingProfile,
      this.snapshot.preferences.reminderFrequency,
      this.timingOverride,
    );
  }

  private startMetricTimer(): void {
    if (this.metricTimer !== null) {
      clearInterval(this.metricTimer);
      this.metricTimer = null;
    }

    const timing = this.getTiming();
    this.metricTimer = setInterval(() => {
      this.stepMetrics();
    }, timing.metricUpdateIntervalMs);
  }

  private startElapsedTimer(): void {
    if (this.elapsedTimer !== null) {
      clearInterval(this.elapsedTimer);
      this.elapsedTimer = null;
    }

    this.elapsedTimer = setInterval(() => {
      // Monitoring timer runs ONLY during active monitoring; break timer runs ONLY during a break.
      if (this.snapshot.status === "monitoring") {
        this.monitoringSecondsSinceLastBreak += 1;
        this.update({
          elapsedSeconds: this.snapshot.elapsedSeconds + 1,
        });
      } else if (this.snapshot.status === "on_break") {
        this.update({
          breakElapsedSeconds: this.snapshot.breakElapsedSeconds + 1,
        });
      }
    }, 1000);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.ensureHydrated();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): SimulationSnapshot => {
    this.ensureHydrated();
    return this.snapshot;
  };

  getServerSnapshot = (): SimulationSnapshot => {
    return SERVER_SNAPSHOT;
  };

  setMode(mode: SessionMode): void {
    if (
      this.snapshot.status === "monitoring" ||
      this.snapshot.status === "on_break"
    ) {
      return;
    }
    this.update({ selectedMode: mode });
  }

  setTimingProfile(profile: SimulationTimingProfile): void {
    this.ensureHydrated();
    if (this.snapshot.timingProfile === profile) {
      return;
    }

    this.update({ timingProfile: profile });
    if (this.snapshot.status === "monitoring") {
      this.startMetricTimer();
    }
  }

  updatePreferences(nextPreferences: BreakPreferences): void {
    this.ensureHydrated();
    saveStoredPreferences(nextPreferences);

    let activeRecommendation = this.snapshot.activeRecommendation;
    if (
      activeRecommendation &&
      (!nextPreferences.breakRemindersEnabled ||
        !nextPreferences.enabledActivities[activeRecommendation.activityId])
    ) {
      activeRecommendation = null;
    }

    if (
      !nextPreferences.breakRemindersEnabled ||
      getEnabledBreakActivities(nextPreferences).length === 0
    ) {
      if (this.snoozeTimer !== null) {
        clearTimeout(this.snoozeTimer);
        this.snoozeTimer = null;
      }
    }

    this.update({
      preferences: nextPreferences,
      activeRecommendation,
    });
  }

  /**
   * Starts the demo monitoring simulation. Must only be invoked after
   * local camera startup (`getUserMedia`) succeeds.
   */
  startMonitoring(modeOverride?: SessionMode): void {
    this.ensureHydrated();
    this.clearAllTimers();

    const mode = modeOverride ?? this.snapshot.selectedMode;
    const nowIso = new Date().toISOString();
    const sessionId = `demo-sim-${Date.now().toString(36)}`;
    const baseline = getModeBaseline(mode);

    const initialSample: LiveSessionState = {
      attention: baseline.attention,
      fatigue: baseline.fatigue,
      distraction: baseline.distraction,
      cognitiveLoad: baseline.cognitiveLoad,
      attentionTrend: "STABLE",
      lowAttentionDuration: 0,
      lastIntervention: null,
      interventionsIgnored: 0,
      lastUpdated: nowIso,
    };

    this.tickIndex = 0;
    this.monitoringSecondsSinceLastBreak = 0;
    this.recoveryTicksRemaining = 0;

    const events = this.pushEvent(
      "SYSTEM",
      `Camera active. Demo monitoring started in ${mode.replace("_", " ")} mode.`,
      `LOCAL_DEMO_START · ${sessionId}`,
      nowIso,
    );

    this.update({
      status: "monitoring",
      sessionId,
      selectedMode: mode,
      startedAtIso: nowIso,
      endedAtIso: null,
      elapsedSeconds: 0,
      breakElapsedSeconds: 0,
      series: [initialSample],
      lastUpdatedIso: nowIso,
      activeRecommendation: null,
      activeBreakActivity: null,
      lastResponse: { status: "idle", value: null, activityName: null },
      focusAlerts: [],
      events,
      totalInterventions: 0,
      acceptedInterventions: 0,
      acceptedBreakNames: [],
    });

    this.startElapsedTimer();
    this.startMetricTimer();
  }

  stepMetrics(elapsedStepOverrideSeconds?: number): void {
    if (this.snapshot.status !== "monitoring") {
      return;
    }

    const previous = this.snapshot.series[this.snapshot.series.length - 1];
    if (!previous) {
      return;
    }

    this.tickIndex += 1;
    const nowIso = new Date().toISOString();
    const timing = this.getTiming();
    const stepSeconds =
      elapsedStepOverrideSeconds ??
      Math.round(timing.metricUpdateIntervalMs / 1000);

    // Keep monitoring clock in sync when stepMetrics is invoked manually in tests.
    if (elapsedStepOverrideSeconds !== undefined) {
      this.monitoringSecondsSinceLastBreak += stepSeconds;
    }

    const nextSample = computeNextMetrics(
      previous,
      this.tickIndex,
      this.snapshot.selectedMode,
      this.recoveryTicksRemaining,
      nowIso,
      stepSeconds,
    );

    if (this.recoveryTicksRemaining > 0) {
      this.recoveryTicksRemaining -= 1;
    }

    const nextSeries = [...this.snapshot.series, nextSample].slice(
      -MAX_SERIES_POINTS,
    );

    let nextAlerts = this.snapshot.focusAlerts;
    let nextEvents = this.snapshot.events;

    if (nextSample.fatigue >= 0.65 && previous.fatigue < 0.65) {
      const fatiguePct = Math.round(nextSample.fatigue * 100);
      const attentionPct = Math.round(nextSample.attention * 100);
      const fatigueAlert: DemoFocusAlert = {
        id: `demo-alert-fatigue-${this.tickIndex}`,
        alertType: "HIGH_FATIGUE",
        severity: "MEDIUM",
        title: "Elevated Fatigue Detected (Demo)",
        message: `Simulated fatigue reached ${fatiguePct}% while attention sits at ${attentionPct}%. Pacing your work or taking a short break can help.`,
        payload: {
          fatigue: nextSample.fatigue,
          attention: nextSample.attention,
        },
        receivedAt: nowIso,
        isDemo: true,
      };
      nextAlerts = [fatigueAlert, ...nextAlerts].slice(0, MAX_ALERTS);
      nextEvents = this.pushEvent(
        "FOCUS_ALERT",
        `Simulated fatigue rose to ${fatiguePct}% (elevated threshold).`,
        "HIGH_FATIGUE (MEDIUM)",
        nowIso,
      );
    }

    this.update({
      series: nextSeries,
      lastUpdatedIso: nowIso,
      focusAlerts: nextAlerts,
      events: nextEvents,
    });

    // Metric-driven break recommendation check (consistent with actual values & ~5 min window).
    if (
      this.snapshot.activeRecommendation === null &&
      this.snoozeTimer === null &&
      shouldTriggerMetricBasedBreak({
        latest: nextSample,
        monitoringSecondsSinceLastBreak: this.monitoringSecondsSinceLastBreak,
        targetMonitoringSeconds: timing.breakTargetMonitoringSeconds,
      })
    ) {
      this.triggerBreakRecommendation();
    }
  }

  triggerBreakRecommendation(forcedActivityId?: BreakActivityId): void {
    if (this.snapshot.status !== "monitoring") {
      return;
    }

    if (!this.snapshot.preferences.breakRemindersEnabled) {
      return;
    }

    if (this.snapshot.activeRecommendation !== null) {
      return;
    }

    const activity = forcedActivityId
      ? getEnabledBreakActivities(this.snapshot.preferences).find(
          (item) => item.id === forcedActivityId,
        ) ?? null
      : selectNextBreakActivity(
          this.snapshot.preferences,
          this.lastRecommendedActivityId,
        );

    if (!activity) {
      return;
    }

    this.lastRecommendedActivityId = activity.id;
    const nowIso = new Date().toISOString();
    const interventionId = `demo-int-${Date.now().toString(36)}-${this.snapshot.totalInterventions + 1}`;
    const latest = this.snapshot.series[this.snapshot.series.length - 1];
    const attentionPct = latest ? Math.round(latest.attention * 100) : 46;
    const fatiguePct = latest ? Math.round(latest.fatigue * 100) : 64;
    const lowWindow = latest ? latest.lowAttentionDuration : 0;

    const reasonText =
      lowWindow > 0
        ? `Simulated attention has declined to ${attentionPct}% (${formatShortDuration(lowWindow)} in low attention) with fatigue at ${fatiguePct}%. Taking a short break may help you regain focus.`
        : `Simulated attention has declined to ${attentionPct}% with fatigue at ${fatiguePct}%. Taking a short break may help you regain focus.`;

    const recommendation: DemoBreakRecommendation = {
      interventionId,
      activityId: activity.id,
      activityName: activity.name,
      durationMinutes: activity.durationMinutes,
      durationLabel: activity.durationLabel,
      description: activity.description,
      reason: reasonText,
      interventionType: activity.interventionType,
      receivedAt: nowIso,
    };

    const alert: DemoFocusAlert = {
      id: `demo-alert-drop-${interventionId}`,
      alertType: "SUSTAINED_DROP",
      severity: "HIGH",
      title: "Sustained Attention Decline (Demo)",
      message: reasonText,
      payload: {
        attention: latest ? latest.attention : 0.46,
        fatigue: latest ? latest.fatigue : 0.64,
        lowAttentionDuration: lowWindow,
        suggestedActivity: activity.name,
      },
      receivedAt: nowIso,
      isDemo: true,
    };

    const events = this.pushEvent(
      "INTERVENTION",
      `Attention at ${attentionPct}% — suggested break: ${activity.name} (${activity.durationLabel}).`,
      `INTERVENTION · ${activity.interventionType}`,
      nowIso,
    );

    this.update({
      activeRecommendation: recommendation,
      lastResponse: { status: "idle", value: null, activityName: null },
      focusAlerts: [alert, ...this.snapshot.focusAlerts].slice(0, MAX_ALERTS),
      events,
      totalInterventions: this.snapshot.totalInterventions + 1,
    });
  }

  respondToBreak(response: InterventionResponseValue): void {
    const recommendation = this.snapshot.activeRecommendation;
    if (!recommendation) {
      return;
    }

    const nowIso = new Date().toISOString();

    if (response === "ACCEPTED") {
      if (this.metricTimer !== null) {
        clearInterval(this.metricTimer);
        this.metricTimer = null;
      }
      if (this.snoozeTimer !== null) {
        clearTimeout(this.snoozeTimer);
        this.snoozeTimer = null;
      }

      const events = this.pushEvent(
        "AGENT_MESSAGE",
        `Break started: ${recommendation.activityName} (${recommendation.durationLabel}). Monitoring paused until you resume.`,
        "DEMO_RESPONSE · ACCEPTED",
        nowIso,
      );

      this.update({
        status: "on_break",
        breakElapsedSeconds: 0,
        activeRecommendation: null,
        activeBreakActivity: recommendation,
        lastResponse: {
          status: "sent",
          value: "ACCEPTED",
          activityName: recommendation.activityName,
        },
        acceptedInterventions: this.snapshot.acceptedInterventions + 1,
        acceptedBreakNames: [
          ...this.snapshot.acceptedBreakNames,
          recommendation.activityName,
        ],
        events,
      });
      return;
    }

    if (response === "DISMISSED") {
      this.monitoringSecondsSinceLastBreak = 0;

      const events = this.pushEvent(
        "SYSTEM",
        `Dismissed ${recommendation.activityName}. Continuing demo monitoring.`,
        "DEMO_RESPONSE · DISMISSED",
        nowIso,
      );

      this.update({
        activeRecommendation: null,
        lastResponse: {
          status: "sent",
          value: "DISMISSED",
          activityName: recommendation.activityName,
        },
        events,
      });
      return;
    }

    // SNOOZED
    const timing = this.getTiming();
    const snoozeLabel =
      timing.snoozeDelayMs < 60000
        ? `${Math.round(timing.snoozeDelayMs / 1000)} seconds`
        : `${Math.max(1, Math.round(timing.snoozeDelayMs / 60000))} minutes`;

    const events = this.pushEvent(
      "SYSTEM",
      `Snoozed ${recommendation.activityName}. Reminder will return in ${snoozeLabel} if monitoring continues.`,
      "DEMO_RESPONSE · SNOOZED",
      nowIso,
    );

    this.update({
      activeRecommendation: null,
      lastResponse: {
        status: "sent",
        value: "SNOOZED",
        activityName: recommendation.activityName,
      },
      events,
    });

    if (this.snoozeTimer !== null) {
      clearTimeout(this.snoozeTimer);
      this.snoozeTimer = null;
    }

    const snoozedActivityId = recommendation.activityId;
    this.snoozeTimer = setTimeout(() => {
      this.snoozeTimer = null;
      if (this.snapshot.status === "monitoring") {
        this.triggerBreakRecommendation(snoozedActivityId);
      }
    }, timing.snoozeDelayMs);
  }

  resumeFromBreak(): void {
    if (this.snapshot.status !== "on_break") {
      return;
    }

    const nowIso = new Date().toISOString();
    const completedBreak = this.snapshot.activeBreakActivity;
    this.monitoringSecondsSinceLastBreak = 0;
    this.recoveryTicksRemaining = 4;

    const events = this.pushEvent(
      "AGENT_MESSAGE",
      completedBreak
        ? `Resumed monitoring after ${completedBreak.activityName}. Simulated attention is recovering gradually.`
        : "Resumed demo monitoring. Simulated attention is recovering gradually.",
      "DEMO_BREAK_RESUMED",
      nowIso,
    );

    this.update({
      status: "monitoring",
      breakElapsedSeconds: 0,
      activeBreakActivity: null,
      focusAlerts: [],
      events,
    });

    // Apply an immediate gentle post-break recovery step so the user sees feedback right away.
    this.stepMetrics();
    this.startMetricTimer();
  }

  dismissAlert(id: string): void {
    this.update({
      focusAlerts: this.snapshot.focusAlerts.filter((item) => item.id !== id),
    });
  }

  /**
   * Stops the simulation and cleans up all timers (called when the camera
   * turns off or unmounts). Persists the completed session summary to local
   * demo history without creating duplicates.
   */
  stopMonitoring(
    reason = "Camera turned off. Demo monitoring stopped and saved to local history.",
  ): void {
    this.clearAllTimers();

    if (
      this.snapshot.status !== "monitoring" &&
      this.snapshot.status !== "on_break"
    ) {
      return;
    }

    const nowIso = new Date().toISOString();
    const sessionId = this.snapshot.sessionId;
    let nextHistory = this.snapshot.history;
    let completedCount = this.snapshot.completedSessionCount;

    if (sessionId && this.snapshot.startedAtIso) {
      const alreadySaved = this.localSessions.some((s) => s.id === sessionId);
      if (!alreadySaved) {
        const record = buildCompletedDemoSessionRecord({
          sessionId,
          mode: this.snapshot.selectedMode,
          startedAtIso: this.snapshot.startedAtIso,
          endedAtIso: nowIso,
          elapsedSeconds: this.snapshot.elapsedSeconds,
          series: this.snapshot.series,
          totalInterventions: this.snapshot.totalInterventions,
          acceptedInterventions: this.snapshot.acceptedInterventions,
          breakActivities: this.snapshot.acceptedBreakNames,
        });
        this.localSessions = [record, ...this.localSessions];
        saveStoredLocalSessions(this.localSessions);
        nextHistory = mergeDemoSessionHistory(this.localSessions);
        completedCount = this.localSessions.length;
      }
    }

    const events = this.pushEvent(
      "SESSION_END",
      reason,
      sessionId ? `LOCAL_DEMO_END · ${sessionId}` : "LOCAL_DEMO_END",
      nowIso,
    );

    this.update({
      status: "ended",
      endedAtIso: nowIso,
      breakElapsedSeconds: 0,
      activeRecommendation: null,
      activeBreakActivity: null,
      events,
      history: nextHistory,
      completedSessionCount: completedCount,
    });
  }

  resetToIdle(): void {
    this.clearAllTimers();
    this.monitoringSecondsSinceLastBreak = 0;
    this.tickIndex = 0;
    this.recoveryTicksRemaining = 0;
    this.update({
      status: "idle",
      sessionId: null,
      startedAtIso: null,
      endedAtIso: null,
      elapsedSeconds: 0,
      breakElapsedSeconds: 0,
      series: [],
      lastUpdatedIso: null,
      activeRecommendation: null,
      activeBreakActivity: null,
      lastResponse: { status: "idle", value: null, activityName: null },
      focusAlerts: [],
      events: [],
      totalInterventions: 0,
      acceptedInterventions: 0,
      acceptedBreakNames: [],
    });
  }
}

export const focusSimulation = new FocusSimulationEngine();
