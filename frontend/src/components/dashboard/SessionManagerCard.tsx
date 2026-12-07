"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { getJwt } from "@/lib/auth/jwt";
import { endSession, startSession } from "@/services/api/session";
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
  selectedSessionMode?: SessionMode;
  simulation?: SimulationSnapshot;
  onSelectMode?: (mode: SessionMode) => void;
  onSelectTimingProfile?: (profile: SimulationTimingProfile) => void;
};

export function SessionManagerCard({
  mode,
  liveSessionId,
  selectedSessionMode,
  simulation,
  onSelectMode,
  onSelectTimingProfile,
}: SessionManagerCardProps) {
  const router = useRouter();
  const [liveSelectedMode, setLiveSelectedMode] = useState<SessionMode>(
    selectedSessionMode ?? simulation?.selectedMode ?? "DEEP_WORK",
  );
  const [isStarting, setIsStarting] = useState(false);
  const [isEnding, setIsEnding] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);

  const handleStartLiveSession = async () => {
    setIsStarting(true);
    setLiveError(null);

    try {
      const jwt = getJwt();
      if (!jwt) {
        setLiveError("Your sign-in session is unavailable. Please sign in again.");
        return;
      }

      const session = await startSession(liveSelectedMode, jwt);
      router.push(
        `/dashboard?mode=live&sessionId=${encodeURIComponent(session.sessionId)}`,
      );
    } catch (error) {
      setLiveError(
        error instanceof Error ? error.message : "Unable to start the session.",
      );
    } finally {
      setIsStarting(false);
    }
  };

  const handleEndLiveSession = async () => {
    if (!liveSessionId) {
      return;
    }

    setIsEnding(true);
    setLiveError(null);

    try {
      const jwt = getJwt();
      if (!jwt) {
        setLiveError("Your sign-in session is unavailable. Please sign in again.");
        return;
      }

      await endSession(liveSessionId, jwt);
      router.push("/history");
    } catch (error) {
      setLiveError(
        error instanceof Error ? error.message : "Unable to end the session.",
      );
    } finally {
      setIsEnding(false);
    }
  };

  if (mode === "live") {
    return (
      <section
        id="session"
        className="fm-card p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              Session Management
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Choose a focus mode, then start or end a live backend session.
            </p>
          </div>
          <span className="rounded-full border border-sky-400/25 bg-sky-400/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-200">
            Live Mode
          </span>
        </div>

        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-white/[0.07] bg-background/70 px-3.5 py-2.5">
            <dt className="text-xs text-slate-400">Live Session ID</dt>
            <dd className="mt-0.5 truncate font-mono text-xs font-semibold text-white">
              {liveSessionId ?? "Not started"}
            </dd>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-background/70 px-3.5 py-2.5">
            <dt className="text-xs text-slate-400">Selected Focus Mode</dt>
            <dd className="mt-0.5 text-xs font-medium text-slate-300">
              {SESSION_MODE_METADATA[liveSelectedMode].label}
            </dd>
          </div>
        </dl>

        <div className="mt-4">
          <p className="text-xs font-medium text-slate-300">Focus Mode</p>
          <div
            role="radiogroup"
            aria-label="Live session mode"
            className="mt-2 grid gap-2 sm:grid-cols-3 lg:grid-cols-6"
          >
            {SESSION_MODES.map((sessionMode) => {
              const meta = SESSION_MODE_METADATA[sessionMode];
              const isSelected = liveSelectedMode === sessionMode;

              return (
                <button
                  key={sessionMode}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  disabled={Boolean(liveSessionId) || isStarting || isEnding}
                  onClick={() => setLiveSelectedMode(sessionMode)}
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

        {liveError ? (
          <p
            role="alert"
            className="mt-4 rounded-xl border border-rose-400/25 bg-rose-400/10 px-3.5 py-2.5 text-xs text-rose-100"
          >
            {liveError}
          </p>
        ) : null}

        <div className="mt-4 flex justify-end">
          {liveSessionId ? (
            <button
              type="button"
              onClick={handleEndLiveSession}
              disabled={isStarting || isEnding}
              className="rounded-xl border border-rose-400/30 bg-rose-400/10 px-4 py-2 text-sm font-semibold text-rose-100 transition hover:bg-rose-400/20 disabled:cursor-not-allowed disabled:opacity-55"
            >
              {isEnding ? "Ending Session…" : "End Session"}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStartLiveSession}
              disabled={isStarting || isEnding}
              className="fm-btn-primary rounded-xl px-4 py-2 text-sm"
            >
              {isStarting ? "Starting Session…" : "Start Session"}
            </button>
          )}
        </div>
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
                onClick={() => {
                  setLiveSelectedMode(sessionMode);
                  onSelectMode?.(sessionMode);
                }}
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
