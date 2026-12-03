import { formatDuration, formatTimestampUtc } from "./dashboardData";
import type { SessionSummary } from "./types";

type SessionOverviewProps = {
  summary: SessionSummary | null;
  idleMessage?: string;
};

export function SessionOverview({ summary, idleMessage }: SessionOverviewProps) {
  if (!summary || summary.status === "IDLE") {
    return (
      <section className="rounded-2xl border border-white/[0.08] bg-surface p-5 shadow-[0_14px_32px_rgba(2,6,23,0.3)]">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-white">Session Overview</h2>
          <span className="rounded-full border border-white/[0.1] bg-background px-2.5 py-0.5 text-[11px] font-medium text-slate-400">
            Inactive
          </span>
        </div>
        <p className="mt-3 text-sm text-slate-400">
          {idleMessage ??
            "No active session yet. Session duration and metrics will populate once monitoring begins."}
        </p>
      </section>
    );
  }

  const badgeConfig =
    summary.status === "ACTIVE"
      ? {
          label: "Active",
          pillClass: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
          dotClass: "bg-emerald-400",
        }
      : summary.status === "ON_BREAK"
        ? {
            label: "On Break",
            pillClass: "border-sky-400/30 bg-sky-400/10 text-sky-200",
            dotClass: "bg-sky-400",
          }
        : {
            label: "Ended",
            pillClass: "border-white/[0.12] bg-white/[0.06] text-slate-300",
            dotClass: "bg-slate-400",
          };

  return (
    <section className="fm-card p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-white">Session Overview</h2>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${badgeConfig.pillClass}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${badgeConfig.dotClass}`} />
          {badgeConfig.label}
        </span>
      </div>

      <dl className="fm-inset mt-4 grid grid-cols-2 divide-y divide-white/[0.06] text-sm lg:grid-cols-4 lg:divide-x lg:divide-y-0">
        <div className="px-4 py-3">
          <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Session Duration
          </dt>
          <dd className="mt-1 text-base font-semibold tabular-nums text-white">
            {formatDuration(summary.durationSeconds)}
          </dd>
        </div>

        <div className="px-4 py-3">
          <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Low Attention Window
          </dt>
          <dd className="mt-1 text-base font-semibold tabular-nums text-white">
            {formatDuration(summary.lowAttentionDuration)}
          </dd>
        </div>

        <div className="px-4 py-3">
          <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Samples Recorded
          </dt>
          <dd className="mt-1 text-base font-semibold tabular-nums text-white">
            {summary.sampleCount}
          </dd>
        </div>

        <div className="px-4 py-3">
          <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Last Updated
          </dt>
          <dd className="mt-1 font-mono text-sm font-semibold tabular-nums text-white">
            {summary.lastUpdated ? formatTimestampUtc(summary.lastUpdated) : "—"}
          </dd>
        </div>
      </dl>
    </section>
  );
}
