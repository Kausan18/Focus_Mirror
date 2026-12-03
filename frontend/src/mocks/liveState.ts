/**
 * MOCK DATA — NOT a backend response.
 *
 * Sample `LiveSessionState` snapshots for dashboard development.
 * Uses ONLY the fields documented in Build_Log L217-230.
 * The first snapshot uses the example score values from Build_Log L266-270.
 * The sequence simulates a gradual attention decline (Build_Log L329 describes
 * the backend mock generator's decline; these values are hand-written, not
 * produced by that generator).
 */

import type { LiveSessionState } from "@/types/api";

export const MOCK_LIVE_STATES: readonly LiveSessionState[] = [
  {
    attention: 0.72,
    fatigue: 0.31,
    distraction: 0.18,
    cognitiveLoad: 0.54,
    attentionTrend: "STABLE",
    lowAttentionDuration: 0,
    lastIntervention: null,
    interventionsIgnored: 0,
    lastUpdated: "2026-01-01T10:00:00.000Z",
  },
  {
    attention: 0.61,
    fatigue: 0.42,
    distraction: 0.27,
    cognitiveLoad: 0.58,
    attentionTrend: "DECLINING",
    lowAttentionDuration: 0,
    lastIntervention: null,
    interventionsIgnored: 0,
    lastUpdated: "2026-01-01T10:20:00.000Z",
  },
  {
    attention: 0.41,
    fatigue: 0.63,
    distraction: 0.44,
    cognitiveLoad: 0.66,
    attentionTrend: "DECLINING",
    lowAttentionDuration: 135,
    lastIntervention: null,
    interventionsIgnored: 0,
    lastUpdated: "2026-01-01T10:40:00.000Z",
  },
  {
    attention: 0.64,
    fatigue: 0.48,
    distraction: 0.22,
    cognitiveLoad: 0.5,
    attentionTrend: "IMPROVING",
    lowAttentionDuration: 0,
    lastIntervention: null,
    interventionsIgnored: 0,
    lastUpdated: "2026-01-01T10:50:00.000Z",
  },
] as const;
