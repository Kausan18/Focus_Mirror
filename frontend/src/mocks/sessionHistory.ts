/**
 * DEMO SAMPLE DATA — NOT live backend records.
 *
 * Internally consistent sample focus sessions aligned with the MongoDB
 * `sessions` collection fields documented in Build_Log.md (L524-542).
 * Used exclusively by History and Analytics demo views until
 * GET /api/session/history and /api/focus/* are integrated.
 */

import type { SessionMode, SessionStatus } from "../types/api";

export type DemoSessionRecord = {
  id: string;
  mode: SessionMode;
  status: SessionStatus;
  taskType: string;
  startTime: string;
  endTime: string | null;
  durationSeconds: number;
  averageAttention: number;
  averageFatigue: number;
  averageDistraction: number;
  averageCognitiveLoad: number;
  totalInterventions: number;
  acceptedInterventions: number;
  breakActivities?: string[];
  daysAgo: number;
};

export const DEMO_SESSION_HISTORY: readonly DemoSessionRecord[] = [
  {
    id: "demo-ses-2026-10",
    mode: "DEEP_WORK",
    status: "ENDED",
    taskType: "Distributed systems architecture review",
    startTime: "2026-12-01T09:00:00.000Z",
    endTime: "2026-12-01T10:25:00.000Z",
    durationSeconds: 5100,
    averageAttention: 0.78,
    averageFatigue: 0.34,
    averageDistraction: 0.16,
    averageCognitiveLoad: 0.64,
    totalInterventions: 2,
    acceptedInterventions: 2,
    daysAgo: 1,
  },
  {
    id: "demo-ses-2026-09",
    mode: "MEETING",
    status: "ENDED",
    taskType: "Weekly product & engineering sync",
    startTime: "2026-12-01T14:00:00.000Z",
    endTime: "2026-12-01T14:50:00.000Z",
    durationSeconds: 3000,
    averageAttention: 0.69,
    averageFatigue: 0.41,
    averageDistraction: 0.24,
    averageCognitiveLoad: 0.52,
    totalInterventions: 1,
    acceptedInterventions: 1,
    daysAgo: 1,
  },
  {
    id: "demo-ses-2026-08",
    mode: "STUDY",
    status: "ENDED",
    taskType: "Signal processing & EMA smoothing notes",
    startTime: "2026-11-30T10:15:00.000Z",
    endTime: "2026-11-30T11:30:00.000Z",
    durationSeconds: 4500,
    averageAttention: 0.74,
    averageFatigue: 0.38,
    averageDistraction: 0.19,
    averageCognitiveLoad: 0.61,
    totalInterventions: 2,
    acceptedInterventions: 1,
    daysAgo: 2,
  },
  {
    id: "demo-ses-2026-07",
    mode: "WORK",
    status: "ENDED",
    taskType: "API contract verification & triage",
    startTime: "2026-11-29T15:30:00.000Z",
    endTime: "2026-11-29T16:40:00.000Z",
    durationSeconds: 4200,
    averageAttention: 0.63,
    averageFatigue: 0.52,
    averageDistraction: 0.31,
    averageCognitiveLoad: 0.58,
    totalInterventions: 3,
    acceptedInterventions: 2,
    daysAgo: 3,
  },
  {
    id: "demo-ses-2026-06",
    mode: "DEEP_WORK",
    status: "ENDED",
    taskType: "WebSocket protocol state machine",
    startTime: "2026-11-28T08:45:00.000Z",
    endTime: "2026-11-28T10:15:00.000Z",
    durationSeconds: 5400,
    averageAttention: 0.82,
    averageFatigue: 0.29,
    averageDistraction: 0.14,
    averageCognitiveLoad: 0.67,
    totalInterventions: 1,
    acceptedInterventions: 1,
    daysAgo: 4,
  },
  {
    id: "demo-ses-2026-05",
    mode: "VIGILANCE",
    status: "ENDED",
    taskType: "Production telemetry monitoring shift",
    startTime: "2026-11-27T13:00:00.000Z",
    endTime: "2026-11-27T14:30:00.000Z",
    durationSeconds: 5400,
    averageAttention: 0.71,
    averageFatigue: 0.47,
    averageDistraction: 0.22,
    averageCognitiveLoad: 0.62,
    totalInterventions: 2,
    acceptedInterventions: 2,
    daysAgo: 5,
  },
  {
    id: "demo-ses-2026-04",
    mode: "STUDY",
    status: "ENDED",
    taskType: "Cognitive ergonomics literature review",
    startTime: "2026-11-25T16:00:00.000Z",
    endTime: "2026-11-25T17:05:00.000Z",
    durationSeconds: 3900,
    averageAttention: 0.66,
    averageFatigue: 0.54,
    averageDistraction: 0.28,
    averageCognitiveLoad: 0.59,
    totalInterventions: 2,
    acceptedInterventions: 1,
    daysAgo: 7,
  },
  {
    id: "demo-ses-2026-03",
    mode: "WORK",
    status: "ENDED",
    taskType: "Sprint planning & backlog grooming",
    startTime: "2026-11-23T10:00:00.000Z",
    endTime: "2026-11-23T11:00:00.000Z",
    durationSeconds: 3600,
    averageAttention: 0.68,
    averageFatigue: 0.43,
    averageDistraction: 0.26,
    averageCognitiveLoad: 0.49,
    totalInterventions: 1,
    acceptedInterventions: 1,
    daysAgo: 9,
  },
  {
    id: "demo-ses-2026-02",
    mode: "DEEP_WORK",
    status: "ENDED",
    taskType: "Frontend accessibility & hydration audit",
    startTime: "2026-11-21T09:15:00.000Z",
    endTime: "2026-11-21T10:45:00.000Z",
    durationSeconds: 5400,
    averageAttention: 0.76,
    averageFatigue: 0.36,
    averageDistraction: 0.18,
    averageCognitiveLoad: 0.63,
    totalInterventions: 2,
    acceptedInterventions: 2,
    daysAgo: 11,
  },
  {
    id: "demo-ses-2026-01",
    mode: "CUSTOM",
    status: "ENDED",
    taskType: "Design system token calibration",
    startTime: "2026-11-19T14:20:00.000Z",
    endTime: "2026-11-19T15:10:00.000Z",
    durationSeconds: 3000,
    averageAttention: 0.72,
    averageFatigue: 0.39,
    averageDistraction: 0.21,
    averageCognitiveLoad: 0.51,
    totalInterventions: 1,
    acceptedInterventions: 0,
    daysAgo: 13,
  },
] as const;

export function formatUtcDate(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) {
    return "—";
  }

  const d = new Date(parsed);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  const hours = String(d.getUTCHours()).padStart(2, "0");
  const minutes = String(d.getUTCMinutes()).padStart(2, "0");
  return `${year}-${month}-${day} ${hours}:${minutes} UTC`;
}
