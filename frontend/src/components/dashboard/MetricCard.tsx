import { formatPercentage, formatTimestampUtc } from "./dashboardData";
import type {
  DashboardMetric,
  DashboardMetricKey,
  MetricBadgeTone,
} from "./types";

type MetricCardProps = {
  metric: DashboardMetric;
};

function getBadgeClass(tone: MetricBadgeTone): string {
  if (tone === "positive") {
    return "border-emerald-400/25 bg-emerald-400/10 text-emerald-300";
  }

  if (tone === "warning") {
    return "border-amber-400/25 bg-amber-400/10 text-amber-300";
  }

  if (tone === "danger") {
    return "border-rose-400/25 bg-rose-400/10 text-rose-300";
  }

  return "border-white/[0.1] bg-white/[0.05] text-slate-300";
}

function getBarColor(key: DashboardMetricKey): string {
  if (key === "attention") {
    return "bg-gradient-to-r from-teal-400 to-cyan-300";
  }

  if (key === "fatigue") {
    return "bg-gradient-to-r from-violet-400 to-fuchsia-300";
  }

  if (key === "distraction") {
    return "bg-gradient-to-r from-rose-400 to-amber-300";
  }

  return "bg-gradient-to-r from-indigo-400 to-sky-300";
}

function getSurfaceClass(key: DashboardMetricKey): string {
  if (key === "attention") {
    return "fm-metric-attention";
  }

  if (key === "fatigue") {
    return "fm-metric-fatigue";
  }

  if (key === "distraction") {
    return "fm-metric-distraction";
  }

  return "fm-metric-load";
}

function getValueColor(key: DashboardMetricKey): string {
  if (key === "attention") {
    return "text-teal-200";
  }

  if (key === "fatigue") {
    return "text-violet-200";
  }

  if (key === "distraction") {
    return "text-rose-200";
  }

  return "text-indigo-200";
}

function getTrendColor(trendLabel: DashboardMetric["trendLabel"]): string {
  if (trendLabel === "Improving") {
    return "text-emerald-300";
  }

  if (trendLabel === "Declining") {
    return "text-amber-300";
  }

  return "text-slate-400";
}

export function MetricCard({ metric }: MetricCardProps) {
  const clampedPercent = Math.max(
    0,
    Math.min(100, Math.round(metric.value * 100)),
  );

  return (
    <article
      className={`${getSurfaceClass(metric.key)} flex h-full flex-col justify-between p-5 transition duration-200 hover:-translate-y-0.5`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-white">{metric.label}</p>
          <p className="mt-0.5 text-xs leading-4 text-slate-300/75">
            {metric.description}
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${getBadgeClass(metric.badgeTone)}`}
        >
          {metric.badgeLabel}
        </span>
      </div>

      <div className="mt-4 flex items-baseline justify-between gap-2">
        <p
          className={`text-3xl font-semibold tracking-tight tabular-nums transition-all duration-300 ${getValueColor(metric.key)}`}
        >
          {formatPercentage(metric.value)}
        </p>
        <span className={`text-xs font-medium ${getTrendColor(metric.trendLabel)}`}>
          {metric.trendLabel}
          {metric.delta !== null && metric.delta !== 0
            ? ` (${metric.delta > 0 ? `+${metric.delta}` : metric.delta}%)`
            : ""}
        </span>
      </div>

      <div
        className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]"
        aria-hidden="true"
      >
        <div
          className={`h-full rounded-full transition-all duration-500 ease-out ${getBarColor(metric.key)}`}
          style={{ width: `${clampedPercent}%` }}
        />
      </div>

      <p className="mt-2.5 font-mono text-[10px] tabular-nums text-slate-500">
        Updated {formatTimestampUtc(metric.lastUpdated)}
      </p>
    </article>
  );
}
