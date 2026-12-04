"use client";

import { SESSION_MODES, type SessionMode } from "@/types/api";
import { SESSION_MODE_METADATA } from "@/lib/session/demoSession";
import type {
  SimulationSnapshot,
  SimulationTimingProfile,
} from "@/lib/simulation/focusSimulation";
import { formatDuration } from "./dashboardData";

type SessionManagerCardProps = {
  mode: "mock" | "live";
  liveSessionId: string | null;
  simulation?: SimulationSnapshot;
  onSelectMode?: (mode: SessionMode) => void;
  onSelectTimingProfile?: (profile: SimulationTimingProfile) => void;
};

export function SessionManagerCard({
  mode,
  liveSessionId,
  simulation,
  onSelectMode,
  onSelectTimingProfile,
}: SessionManagerCardProps) {
  if (mode === "live") {
    return (
      <section
        id="session"
        className="rounded-2xl border border-white/[0.08] bg-surface p-5 shadow-[0_14px_32px_rgba(2,6,23,0.3)]"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              Session Management
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Live session start/end controls will connect to{" "}
              <code className="font-mono text-[11px] text-slate-300">
                POST /api/session/start
              </code>
              ,{" "}
              <code className="font-mono text-[11px] text-slate-300">
                GET /api/session/current
              </code>
              , and{" "}
              <code className="font-mono text-[11px] text-slate-300">
                POST /api/session/end/{"{id}"}
              </code>{" "}
              once <code className="font-mono">SessionResponse</code> is
              confirmed.
            </p>
          </div>
          <span className="rounded-full border border-sky-400/25 bg-sky-400/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-200">
            Live Mode
          </span>
        </div>

        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-white/[0.07] bg-background/70 px-3.5 py-2.5">
            <dt className="text-xs text-slate-400">Active Query Session ID</dt>
            <dd className="mt-0.5 truncate font-mono text-xs font-semibold text-white">
              {liveSessionId ?? "Not provided in URL"}
            </dd>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-background/70 px-3.5 py-2.5">
            <dt className="text-xs text-slate-400">Session REST Integration</dt>
            <dd className="mt-0.5 text-xs font-medium text-slate-300">
              Awaiting backend SessionResponse contract
            </dd>
          </div>
        </dl>
      </section>
    );
  }

  const simStatus = simulation?.status ?? "idle";
  const selectedMode = simulation?.selectedMode ?? "DEEP_WORK";
  const isRunning = simStatus === "monitoring" || simStatus === "on_break";
  const timingProfile = simulation?.timingProfile ?? "normal";

  const statusBadge =
    simStatus === "monitoring"
      ? {
          label: "Monitoring Active",
          className:
            "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
        }
      : simStatus === "on_break"
        ? {
            label: "On Break",
            className: "border-sky-400/30 bg-sky-400/10 text-sky-200",
          }
        : simStatus === "ended"
          ? {
              label: "Session Ended",
              className: "border-white/[0.12] bg-white/[0.05] text-slate-300",
            }
          : {
              label: "Idle",
              className: "border-white/[0.1] bg-background text-slate-400",
            };

  return (
    <section id="session" className="fm-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-white">
              Session Management
            </h2>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${statusBadge.className}`}
            >
              {statusBadge.label}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            {isRunning
              ? "Monitoring is synchronized with your active local camera preview. Stop the camera to end and save this session."
              : "Choose a focus mode below, then switch on the Camera Monitor to begin monitoring."}
          </p>
        </div>

        <span className="rounded-full border border-violet-400/25 bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-medium text-violet-200">
          Preview Mode
        </span>
      </div>

      <div className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-medium text-slate-300">Focus Mode</p>
          {onSelectTimingProfile ? (
            <div
              role="group"
              aria-label="Demo pacing"
              className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-background p-0.5 text-[11px]"
            >
              <button
                type="button"
                onClick={() => onSelectTimingProfile("normal")}
                className={`rounded-md px-2 py-0.5 font-medium transition ${
                  timingProfile === "normal"
                    ? "bg-white/[0.1] text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
                title="Demo cadence: metrics every 25s, break alert after ~5 minutes of sustained decline"
              >
                5-min demo
              </button>
              <button
                type="button"
                onClick={() => onSelectTimingProfile("fast-demo")}
                className={`rounded-md px-2 py-0.5 font-medium transition ${
                  timingProfile === "fast-demo"
                    ? "bg-sky-500/20 text-sky-200"
                    : "text-slate-400 hover:text-slate-200"
                }`}
                title="Fast test cadence: metrics every 10s, break alert after ~1 minute"
              >
                Fast (1m)
              </button>
            </div>
          ) : null}
        </div>

        <div
          role="radiogroup"
          aria-label="Session mode"
          className="mt-2 grid gap-2 sm:grid-cols-3 lg:grid-cols-6"
        >
          {SESSION_MODES.map((sessionMode) => {
            const meta = SESSION_MODE_METADATA[sessionMode];
            const isSelected = selectedMode === sessionMode;

            return (
              <button
                key={sessionMode}
                type="button"
                role="radio"
                aria-checked={isSelected}
                disabled={isRunning}
                onClick={() => onSelectMode?.(sessionMode)}
                title={meta.description}
                className={`rounded-xl border px-3 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-55 ${
                  isSelected
                    ? "border-violet-300/60 bg-gradient-to-br from-violet-600/40 via-fuchsia-500/20 to-teal-500/25 text-white shadow-[0_6px_20px_rgba(139,92,246,0.22)]"
                    : "border-violet-300/12 bg-background/70 text-slate-300 hover:border-violet-300/30 hover:text-white"
                }`}
              >
                <p className="text-xs font-semibold">{meta.label}</p>
                <p className="mt-0.5 truncate text-[10px] text-slate-400">
                  {meta.description}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      <dl className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-white/[0.07] bg-background/70 px-3.5 py-2.5">
          <dt className="text-xs text-slate-400">Selected Mode</dt>
          <dd className="mt-0.5 text-sm font-semibold text-white">
            {SESSION_MODE_METADATA[selectedMode].label}
          </dd>
        </div>

        <div className="rounded-xl border border-white/[0.07] bg-background/70 px-3.5 py-2.5">
          <dt className="text-xs text-slate-400">Session Duration</dt>
          <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-white">
            {simStatus === "idle"
              ? "Waiting for camera"
              : formatDuration(simulation?.elapsedSeconds ?? 0)}
          </dd>
        </div>

        <div className="rounded-xl border border-white/[0.07] bg-background/70 px-3.5 py-2.5">
          <dt className="text-xs text-slate-400">Session ID</dt>
          <dd className="mt-0.5 truncate font-mono text-xs font-medium text-slate-200">
            {simulation?.sessionId ?? "Not started"}
          </dd>
        </div>
      </dl>

      {simStatus === "ended" && simulation?.sessionId ? (
        <div
          role="status"
          className="mt-4 rounded-xl border border-emerald-400/25 bg-emerald-400/10 px-3.5 py-2.5 text-xs text-emerald-100"
        >
          Demo session <code className="font-mono">{simulation.sessionId}</code>{" "}
          ended after{" "}
          <span className="font-mono font-semibold">
            {formatDuration(simulation.elapsedSeconds)}
          </span>{" "}
          and was saved to local Session History &amp; Analytics.
        </div>
      ) : null}
    </section>
  );
}
