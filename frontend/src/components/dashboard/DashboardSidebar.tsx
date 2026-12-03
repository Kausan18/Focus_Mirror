"use client";

import Link from "next/link";
import type { SimulationStatus } from "@/lib/simulation/focusSimulation";

const SECTION_LINKS = [
  { href: "#overview", label: "Overview" },
  { href: "#session", label: "Session & Mode" },
  { href: "#monitor", label: "Camera & Coach" },
  { href: "#trends", label: "Cognitive Trends" },
  { href: "#events", label: "Activity Timeline" },
] as const;

type DashboardSidebarProps = {
  mode: "mock" | "live";
  sessionId: string | null;
  simulationStatus?: SimulationStatus;
};

export function DashboardSidebar({
  mode,
  sessionId,
  simulationStatus,
}: DashboardSidebarProps) {
  const liveHref = sessionId
    ? `/dashboard?mode=live&sessionId=${encodeURIComponent(sessionId)}`
    : "/dashboard?mode=live";

  const statusText =
    mode === "mock"
      ? simulationStatus === "monitoring"
        ? "Demo monitoring active (local mock data)"
        : simulationStatus === "on_break"
          ? "Demo paused for break recovery"
          : simulationStatus === "ended"
            ? "Demo session saved to local History"
            : "Idle · Turn on Camera Monitor to begin"
      : "Listening to live backend WebSocket events";

  return (
    <aside className="fm-card p-4 lg:sticky lg:top-20 lg:self-start lg:p-5">
      <div className="flex items-center justify-between gap-3 lg:block">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
            Command Center
          </p>
          <h2 className="mt-1 text-base font-semibold tracking-tight text-white">
            Monitoring Controls
          </h2>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium lg:mt-2.5 ${
            mode === "mock"
              ? "border-amber-400/25 bg-amber-400/10 text-amber-200"
              : "border-sky-400/25 bg-sky-400/10 text-sky-200"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              mode === "mock" ? "bg-amber-400" : "bg-sky-400"
            }`}
          />
          {mode === "mock" ? "Demo Simulation" : "Live Session"}
        </span>
      </div>

      <div className="mt-4 lg:mt-5">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
          Mode
        </p>
        <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/[0.08] bg-background p-1">
          <Link
            href="/dashboard?mode=mock"
            className={`rounded-lg px-2.5 py-1.5 text-center text-xs font-medium transition ${
              mode === "mock"
                ? "bg-white/[0.1] text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Demo
          </Link>
          <Link
            href={liveHref}
            className={`rounded-lg px-2.5 py-1.5 text-center text-xs font-medium transition ${
              mode === "live"
                ? "bg-sky-500/20 text-sky-200 shadow-sm"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Live
          </Link>
        </div>
      </div>

      <nav
        aria-label="Dashboard sections"
        className="mt-4 flex gap-1.5 overflow-x-auto pb-1 lg:mt-5 lg:flex-col lg:gap-1 lg:overflow-visible lg:pb-0"
      >
        <p className="mb-1 hidden text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500 lg:block">
          Jump To
        </p>
        {SECTION_LINKS.map((item) => (
          <a
            key={item.href}
            href={item.href}
            className="shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-white/[0.06] hover:text-white lg:text-sm"
          >
            {item.label}
          </a>
        ))}
      </nav>

      <div className="mt-4 hidden rounded-xl border border-white/[0.07] bg-background/80 p-3 text-xs leading-5 text-slate-400 lg:block">
        <p className="font-medium text-slate-200">Current State</p>
        <p className="mt-1">{statusText}</p>
      </div>
    </aside>
  );
}
