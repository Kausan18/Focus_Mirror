import type { AttentionTrend, LiveSessionState, SessionStatus } from "../../types/api.ts";
import type {
  DashboardMetric,
  DashboardMetricKey,
  MetricBadgeTone,
  SessionSummary,
} from "./types.ts";

export type MetricHistory = {
  key: DashboardMetricKey;
  label: string;
  values: number[];
  timestamps: string[];
};

const METRIC_CONFIG: ReadonlyArray<{
  key: DashboardMetricKey;
  label: string;
  description: string;
  higherIsBetter: boolean;
}> = [
  {
    key: "attention",
    label: "Attention",
    description: "Sustained engagement with your current task",
    higherIsBetter: true,
  },
  {
    key: "fatigue",
    label: "Fatigue",
    description: "Mental tiredness and visual strain buildup",
    higherIsBetter: false,
  },
  {
    key: "distraction",
    label: "Distraction",
    description: "Brief attention drift and off-task shifts",
    higherIsBetter: false,
  },
  {
    key: "cognitiveLoad",
    label: "Cognitive Load",
    description: "Estimated working-memory effort for this task",
    higherIsBetter: false,
  },
];

function toDurationSeconds(startIso: string, endIso: string): number {
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    return 0;
  }

  return Math.floor((end - start) / 1000);
}

export function formatPercentage(value: number): string {
  return `${Math.round(value * 100)}%`;
}

export function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;

  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }

  if (minutes > 0) {
    return `${minutes}m ${remainingSeconds}s`;
  }

  return `${remainingSeconds}s`;
}

/**
 * Deterministic UTC timestamp formatter (`HH:MM UTC`) so SSR and client
 * hydration always produce identical output regardless of local timezone.
 */
export function formatTimestampUtc(iso: string): string {
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) {
    return "—";
  }

  const date = new Date(timestamp);
  const hours = String(date.getUTCHours()).padStart(2, "0");
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  return `${hours}:${minutes} UTC`;
}

function getAttentionBadge(trend: AttentionTrend): {
  badgeLabel: string;
  badgeTone: MetricBadgeTone;
  trendLabel: "Improving" | "Declining" | "Stable";
} {
  if (trend === "IMPROVING") {
    return {
      badgeLabel: "IMPROVING",
      badgeTone: "positive",
      trendLabel: "Improving",
    };
  }

  if (trend === "DECLINING") {
    return {
      badgeLabel: "DECLINING",
      badgeTone: "warning",
      trendLabel: "Declining",
    };
  }

  return {
    badgeLabel: "STABLE",
    badgeTone: "neutral",
    trendLabel: "Stable",
  };
}

function getLoadLevelBadge(
  value: number,
  delta: number | null,
): {
  badgeLabel: string;
  badgeTone: MetricBadgeTone;
  trendLabel: "Improving" | "Declining" | "Stable";
} {
  let trendLabel: "Improving" | "Declining" | "Stable" = "Stable";
  if (delta !== null && delta <= -3) {
    trendLabel = "Improving";
  } else if (delta !== null && delta >= 3) {
    trendLabel = "Declining";
  }

  if (value >= 0.7) {
    return { badgeLabel: "HIGH", badgeTone: "danger", trendLabel };
  }

  if (value >= 0.55) {
    return { badgeLabel: "ELEVATED", badgeTone: "warning", trendLabel };
  }

  if (value >= 0.35) {
    return { badgeLabel: "MODERATE", badgeTone: "neutral", trendLabel };
  }

  return { badgeLabel: "LOW", badgeTone: "positive", trendLabel };
}

export function getDashboardMetrics(
  series: LiveSessionState[],
): DashboardMetric[] {
  const latest = series[series.length - 1];
  const previous = series.length >= 2 ? series[series.length - 2] : null;

  if (!latest) {
    return [];
  }

  return METRIC_CONFIG.map((metric) => {
    const value = latest[metric.key];
    const delta = previous
      ? Math.round((value - previous[metric.key]) * 100)
      : null;

    const badge =
      metric.key === "attention"
        ? getAttentionBadge(latest.attentionTrend)
        : getLoadLevelBadge(value, delta);

    return {
      key: metric.key,
      label: metric.label,
      description: metric.description,
      value,
      delta,
      trend: latest.attentionTrend,
      trendLabel: badge.trendLabel,
      badgeLabel: badge.badgeLabel,
      badgeTone: badge.badgeTone,
      lastUpdated: latest.lastUpdated,
    };
  });
}

export function getMetricHistory(series: LiveSessionState[]): MetricHistory[] {
  const timestamps = series.map((entry) => entry.lastUpdated);
  return METRIC_CONFIG.map((metric) => ({
    key: metric.key,
    label: metric.label,
    values: series.map((entry) => entry[metric.key]),
    timestamps,
  }));
}

export function getSessionSummary(
  series: LiveSessionState[],
  status: SessionStatus | "IDLE" | "ON_BREAK",
  elapsedOverrideSeconds?: number,
): SessionSummary | null {
  const first = series[0];
  const latest = series[series.length - 1];

  if (!first || !latest) {
    return null;
  }

  return {
    status,
    durationSeconds:
      elapsedOverrideSeconds !== undefined
        ? elapsedOverrideSeconds
        : toDurationSeconds(first.lastUpdated, latest.lastUpdated),
    lowAttentionDuration: latest.lowAttentionDuration,
    interventionsIgnored: latest.interventionsIgnored,
    sampleCount: series.length,
    lastUpdated: latest.lastUpdated,
  };
}

export function getDataPointLabels(series: LiveSessionState[]): string[] {
  return series.map((entry) => formatTimestampUtc(entry.lastUpdated));
}
