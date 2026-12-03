import type { AttentionTrend, SessionStatus } from "@/types/api";

export type DashboardMetricKey =
  | "attention"
  | "fatigue"
  | "distraction"
  | "cognitiveLoad";

export type MetricBadgeTone = "positive" | "neutral" | "warning" | "danger";

export type DashboardMetric = {
  key: DashboardMetricKey;
  label: string;
  description: string;
  value: number;
  delta: number | null;
  trend: AttentionTrend;
  trendLabel: "Improving" | "Declining" | "Stable";
  badgeLabel: string;
  badgeTone: MetricBadgeTone;
  lastUpdated: string;
};

export type SessionSummary = {
  status: SessionStatus | "IDLE" | "ON_BREAK";
  durationSeconds: number;
  lowAttentionDuration: number;
  interventionsIgnored: number;
  sampleCount: number;
  lastUpdated: string | null;
};
