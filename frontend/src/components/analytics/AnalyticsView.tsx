"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { MetricTrendChart } from "@/components/dashboard/MetricTrendChart";
import {
  formatDuration,
  formatPercentage,
} from "@/components/dashboard/dashboardData";
import { SESSION_MODE_METADATA } from "@/lib/session/demoSession";
import { focusSimulation } from "@/lib/simulation/focusSimulation";
import type { SessionMode } from "@/types/api";

type DateRangeKey = "7d" | "14d" | "all";

const DATE_RANGES: ReadonlyArray<{
  key: DateRangeKey;
  label: string;
  maxDays: number | null;
}> = [
  { key: "7d", label: "Last 7 days", maxDays: 7 },
  { key: "14d", label: "Last 14 days", maxDays: 14 },
  { key: "all", label: "All demo sessions", maxDays: null },
];

export function AnalyticsView() {
  const simulation = useSyncExternalStore(
    focusSimulation.subscribe,
    focusSimulation.getSnapshot,
    focusSimulation.getServerSnapshot,
  );

  const [range, setRange] = useState<DateRangeKey>("14d");

  const scopedSessions = useMemo(() => {
    const config = DATE_RANGES.find((item) => item.key === range);
    const maxDays = config?.maxDays ?? null;
    const filtered =
      maxDays === null
        ? [...simulation.history]
        : simulation.history.filter((session) => session.daysAgo <= maxDays);

    return filtered.reverse();
  }, [range, simulation.history]);

  const summary = useMemo(() => {
    if (scopedSessions.length === 0) {
      return {
        avgAttention: 0,
        avgFatigue: 0,
        avgDistraction: 0,
        avgCognitiveLoad: 0,
        totalSeconds: 0,
        totalInterventions: 0,
        acceptedInterventions: 0,
      };
    }

    const totals = scopedSessions.reduce(
      (acc, session) => {
        acc.attention += session.averageAttention;
        acc.fatigue += session.averageFatigue;
        acc.distraction += session.averageDistraction;
        acc.cognitiveLoad += session.averageCognitiveLoad;
        acc.totalSeconds += session.durationSeconds;
        acc.totalInterventions += session.totalInterventions;
        acc.acceptedInterventions += session.acceptedInterventions;
        return acc;
      },
      {
        attention: 0,
        fatigue: 0,
        distraction: 0,
        cognitiveLoad: 0,
        totalSeconds: 0,
        totalInterventions: 0,
        acceptedInterventions: 0,
      },
    );

    const count = scopedSessions.length;
    return {
      avgAttention: totals.attention / count,
      avgFatigue: totals.fatigue / count,
      avgDistraction: totals.distraction / count,
      avgCognitiveLoad: totals.cognitiveLoad / count,
      totalSeconds: totals.totalSeconds,
      totalInterventions: totals.totalInterventions,
      acceptedInterventions: totals.acceptedInterventions,
    };
  }, [scopedSessions]);

  const modeBreakdown = useMemo(() => {
    const grouped = new Map<
      SessionMode,
      { count: number; totalSeconds: number; attentionSum: number }
    >();

    for (const session of scopedSessions) {
      const existing = grouped.get(session.mode) ?? {
        count: 0,
        totalSeconds: 0,
        attentionSum: 0,
      };
      existing.count += 1;
      existing.totalSeconds += session.durationSeconds;
      existing.attentionSum += session.averageAttention;
      grouped.set(session.mode, existing);
    }

    return Array.from(grouped.entries())
      .map(([mode, stats]) => ({
        mode,
        label: SESSION_MODE_METADATA[mode].label,
        count: stats.count,
        totalSeconds: stats.totalSeconds,
        avgAttention: stats.attentionSum / stats.count,
      }))
      .sort((a, b) => b.totalSeconds - a.totalSeconds);
  }, [scopedSessions]);

  const sessionTimestamps = useMemo(
    () => scopedSessions.map((s) => s.startTime),
    [scopedSessions],
  );

  const acceptanceRate =
    summary.totalInterventions > 0
      ? summary.acceptedInterventions / summary.totalInterventions
      : 0;

  return (
    <div className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="fm-hero-panel flex flex-wrap items-end justify-between gap-4 p-6">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-400">
              Cognitive Insights
            </p>
            <span className="rounded-full border border-amber-400/25 bg-amber-400/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-200">
              Historical Demo Data
            </span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            Focus Analytics
          </h1>
          <p className="max-w-2xl text-sm text-slate-400">
            Multi-session attention, fatigue, distraction, and cognitive-load
            trends computed from historical demo data (including completed demo
            sessions) until{" "}
            <code className="font-mono text-xs text-slate-300">
              /api/focus/*
            </code>{" "}
            and{" "}
            <code className="font-mono text-xs text-slate-300">
              /api/session/history
            </code>{" "}
            are integrated.
          </p>
        </div>

        <div
          role="group"
          aria-label="Date range"
          className="inline-flex rounded-xl border border-white/[0.08] bg-surface p-1"
        >
          {DATE_RANGES.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setRange(item.key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                range === item.key
                  ? "bg-sky-500/20 text-sky-200"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <section
        aria-label="Summary metrics"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
      >
        <article className="fm-metric-sky p-4">
          <p className="text-xs font-medium text-slate-300">Avg Attention</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-sky-200">
            {formatPercentage(summary.avgAttention)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            Across {scopedSessions.length} sessions
          </p>
        </article>

        <article className="fm-metric-amber p-4">
          <p className="text-xs font-medium text-slate-300">Avg Fatigue</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-amber-200">
            {formatPercentage(summary.avgFatigue)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">Target below 50%</p>
        </article>

        <article className="fm-metric-rose p-4">
          <p className="text-xs font-medium text-slate-300">Avg Distraction</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-rose-200">
            {formatPercentage(summary.avgDistraction)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">Off-task drift index</p>
        </article>

        <article className="fm-metric-teal p-4">
          <p className="text-xs font-medium text-slate-300">Cognitive Load</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-teal-200">
            {formatPercentage(summary.avgCognitiveLoad)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">Mean workload score</p>
        </article>

        <article className="fm-card p-4">
          <p className="text-xs font-medium text-slate-300">
            Monitoring Duration
          </p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-white">
            {formatDuration(summary.totalSeconds)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            {scopedSessions.length} demo sessions
          </p>
        </article>

        <article className="fm-card p-4">
          <p className="text-xs font-medium text-slate-300">Break Acceptance</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-indigo-200">
            {formatPercentage(acceptanceRate)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            {summary.acceptedInterventions} of {summary.totalInterventions}{" "}
            accepted
          </p>
        </article>
      </section>

      <section className="fm-card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-white">
                Time-Based Cognitive Trends
              </h2>
              <span className="rounded-full border border-white/[0.08] bg-background px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
                {DATE_RANGES.find((item) => item.key === range)?.label} ·{" "}
                {scopedSessions.length} sessions
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Chronological per-session averages (Historical Demo Data · hover
              any point for details)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-sky-400" />
              Attention
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-400" />
              Fatigue
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-rose-400" />
              Distraction
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              Cognitive Load
            </span>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <MetricTrendChart
            label="Attention Trend"
            values={scopedSessions.map((s) => s.averageAttention)}
            timestamps={sessionTimestamps}
            colorClass="text-sky-400"
          />
          <MetricTrendChart
            label="Fatigue Trend"
            values={scopedSessions.map((s) => s.averageFatigue)}
            timestamps={sessionTimestamps}
            colorClass="text-amber-400"
          />
          <MetricTrendChart
            label="Distraction Trend"
            values={scopedSessions.map((s) => s.averageDistraction)}
            timestamps={sessionTimestamps}
            colorClass="text-rose-400"
          />
          <MetricTrendChart
            label="Cognitive Load Trend"
            values={scopedSessions.map((s) => s.averageCognitiveLoad)}
            timestamps={sessionTimestamps}
            colorClass="text-emerald-400"
          />
        </div>
      </section>

      <section className="rounded-2xl border border-white/[0.08] bg-surface p-5 shadow-[0_14px_32px_rgba(2,6,23,0.3)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">
              Performance by Session Mode
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Average attention and cumulative duration grouped by{" "}
              <code className="font-mono text-[11px]">SessionMode</code>
            </p>
          </div>
          <span className="text-xs text-slate-500">Historical Demo Data</span>
        </div>

        <div className="mt-4 space-y-3">
          {modeBreakdown.map((item) => {
            const widthPercent = Math.max(
              8,
              Math.round(item.avgAttention * 100),
            );
            return (
              <div
                key={item.mode}
                className="rounded-xl border border-white/[0.07] bg-background/70 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-white">
                      {item.label}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {item.count} {item.count === 1 ? "session" : "sessions"}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 font-mono tabular-nums">
                    <span className="text-slate-400">
                      {formatDuration(item.totalSeconds)}
                    </span>
                    <span className="font-semibold text-sky-300">
                      {formatPercentage(item.avgAttention)} avg attention
                    </span>
                  </div>
                </div>
                <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                  <div
                    className="h-full rounded-full bg-sky-400 transition-all duration-500"
                    style={{ width: `${widthPercent}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
