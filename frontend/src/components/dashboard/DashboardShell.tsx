"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useAuthState } from "@/hooks/useAuthState";
import {
  resolveDashboardMode,
  useDashboardRealtime,
} from "@/hooks/useDashboardRealtime";
import { getJwt } from "@/lib/auth/jwt";
import { cameraStore } from "@/lib/camera/cameraStore";
import {
  focusSimulation,
  type SimulationTimingProfile,
} from "@/lib/simulation/focusSimulation";
import { getCurrentUser } from "@/services/api/auth";
import type {
  InterventionResponseValue,
  SessionMode,
  UserResponse,
} from "@/types/api";
import {
  getDashboardMetrics,
  getMetricHistory,
  getSessionSummary,
} from "./dashboardData";
import { CameraMonitor } from "./CameraMonitor";
import { ConnectionStatusCard } from "./ConnectionStatusCard";
import { DashboardSidebar } from "./DashboardSidebar";
import { FocusAlertPanel, type DisplayFocusAlert } from "./FocusAlertPanel";
import { InterventionNotification } from "./InterventionNotification";
import { MetricCard } from "./MetricCard";
import { MetricTrendChart } from "./MetricTrendChart";
import { SessionManagerCard } from "./SessionManagerCard";
import { SessionOverview } from "./SessionOverview";
import { StreamEventFeed } from "./StreamEventFeed";

const CHART_COLORS = [
  "text-teal-400",
  "text-violet-400",
  "text-rose-400",
  "text-indigo-400",
] as const;

const EMPTY_METRIC_CARDS = [
  {
    label: "Attention",
    description: "Sustained engagement with your current task",
    surfaceClass: "fm-metric-attention",
  },
  {
    label: "Fatigue",
    description: "Mental tiredness and visual strain buildup",
    surfaceClass: "fm-metric-fatigue",
  },
  {
    label: "Distraction",
    description: "Brief attention drift and off-task shifts",
    surfaceClass: "fm-metric-distraction",
  },
  {
    label: "Cognitive Load",
    description: "Estimated working-memory effort for this task",
    surfaceClass: "fm-metric-load",
  },
] as const;

type DashboardShellProps = {
  modeParam?: string;
};

export function DashboardShell({ modeParam }: DashboardShellProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const mode = resolveDashboardMode(modeParam ?? null);
  const sessionId = searchParams.get("sessionId");
  const hasSession = !!sessionId;
  const auth = useAuthState();
  const [verifiedUser, setVerifiedUser] = useState<UserResponse | null>(null);
  const [isVerifyingUser, setIsVerifyingUser] = useState(
    mode === "live" && hasSession,
  );
  const verificationRequest = useRef<Promise<UserResponse> | null>(null);
  const missingJwtRedirected = useRef(false);

  const simulation = useSyncExternalStore(
    focusSimulation.subscribe,
    focusSimulation.getSnapshot,
    focusSimulation.getServerSnapshot,
  );

  const requiresAuth = mode === "live" && hasSession;
  const isCheckingLiveAuth = requiresAuth && auth.status === "checking";
  const isBlockedLiveAuth =
    requiresAuth &&
    (auth.status === "unauthenticated" || auth.status === "expired");

  useEffect(() => {
    if (mode !== "live" || !hasSession) {
      return;
    }

    let isActive = true;
    const verifyUser = async () => {
      try {
        const jwt = getJwt();
        if (!jwt) {
          if (isActive && !missingJwtRedirected.current) {
            missingJwtRedirected.current = true;
            router.replace("/login?reason=session_expired");
          }
          return;
        }

        verificationRequest.current ??= getCurrentUser(jwt);
        const user = await verificationRequest.current;
        if (isActive) {
          setVerifiedUser(user);
          setIsVerifyingUser(false);
        }
      } catch {
        if (isActive) {
          router.replace("/login?reason=session_expired");
        }
      }
    };

    void verifyUser();
    return () => {
      isActive = false;
    };
    // The dashboard page keys this component by mode and session presence.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isBlockedLiveAuth) {
      return;
    }

    const reason =
      auth.status === "expired" ? "session_expired" : "auth_required";
    const targetPath = sessionId
      ? `/dashboard?mode=live&sessionId=${encodeURIComponent(sessionId)}`
      : "/dashboard?mode=live";
    router.replace(
      `/login?reason=${reason}&redirect=${encodeURIComponent(targetPath)}`,
    );
  }, [auth.status, isBlockedLiveAuth, router, sessionId]);

  const liveStream = useDashboardRealtime({
    mode: "live",
    sessionId,
    enabled: mode === "live" && hasSession && auth.status === "authenticated",
  });

  const [isResumingBreak, setIsResumingBreak] = useState(false);

  const handleCameraStarted = useCallback(() => {
    if (mode === "mock") {
      const currentStatus = focusSimulation.getSnapshot().status;
      if (currentStatus === "idle" || currentStatus === "ended") {
        focusSimulation.startMonitoring();
      }
    }
  }, [mode]);

  const handleCameraStopped = useCallback(() => {
    if (mode === "mock") {
      focusSimulation.stopMonitoring();
    }
  }, [mode]);

  const handleSelectMode = useCallback((nextMode: SessionMode) => {
    focusSimulation.setMode(nextMode);
  }, []);

  const handleSelectTimingProfile = useCallback(
    (profile: SimulationTimingProfile) => {
      focusSimulation.setTimingProfile(profile);
    },
    [],
  );

  const handleDemoRespond = useCallback(
    (response: InterventionResponseValue) => {
      if (response === "ACCEPTED") {
        cameraStore.pauseForBreak();
      }
      focusSimulation.respondToBreak(response);
    },
    [],
  );

  const handleResumeFromBreak = useCallback(async () => {
    setIsResumingBreak(true);
    try {
      const restarted = await cameraStore.startCamera();
      if (restarted) {
        focusSimulation.resumeFromBreak();
      }
    } finally {
      setIsResumingBreak(false);
    }
  }, []);

  const handleDismissAlert = useCallback(
    (id: string) => {
      if (mode === "mock") {
        focusSimulation.dismissAlert(id);
      } else {
        liveStream.dismissFocusAlert(id);
      }
    },
    [liveStream, mode],
  );

  const activeSeries = mode === "mock" ? simulation.series : liveStream.series;

  const metrics = useMemo(
    () => getDashboardMetrics(activeSeries),
    [activeSeries],
  );

  const histories = useMemo(
    () => getMetricHistory(activeSeries),
    [activeSeries],
  );

  const summary = useMemo(() => {
    if (mode === "mock") {
      if (simulation.status === "idle") {
        return null;
      }
      const mappedStatus =
        simulation.status === "monitoring"
          ? "ACTIVE"
          : simulation.status === "on_break"
            ? "ON_BREAK"
            : "ENDED";
      return getSessionSummary(
        simulation.series,
        mappedStatus,
        simulation.elapsedSeconds,
      );
    }

    return getSessionSummary(liveStream.series, liveStream.sessionStatus);
  }, [
    liveStream.series,
    liveStream.sessionStatus,
    mode,
    simulation.elapsedSeconds,
    simulation.series,
    simulation.status,
  ]);

  const displayAlerts: DisplayFocusAlert[] =
    mode === "mock" ? simulation.focusAlerts : liveStream.focusAlerts;

  const displayEvents =
    mode === "mock" ? simulation.events : liveStream.events;

  const demoResponseState = useMemo(
    () => ({
      status: simulation.lastResponse.status,
      lastResponse: simulation.lastResponse.value,
      errorMessage: null,
    }),
    [simulation.lastResponse],
  );

  const demoNextStep = useMemo(() => {
    if (simulation.status === "idle") {
      return "Switch on Camera Monitor to start the 5-minute demo.";
    }
    if (simulation.status === "on_break") {
      return `On ${simulation.activeBreakActivity?.activityName ?? "break"} · Click Resume Monitoring when ready.`;
    }
    if (simulation.activeRecommendation) {
      return `Suggested: ${simulation.activeRecommendation.activityName} (${simulation.activeRecommendation.durationLabel}).`;
    }
    if (simulation.status === "ended") {
      return "Session saved to History & Analytics. Turn on camera for a new session.";
    }
    return simulation.timingProfile === "fast-demo"
      ? "Monitoring active · Metrics update every 10s."
      : "Monitoring active · Metrics update every 25s.";
  }, [
    simulation.activeBreakActivity?.activityName,
    simulation.activeRecommendation,
    simulation.status,
    simulation.timingProfile,
  ]);

  const demoCognitiveSummary = useMemo(() => {
    const latest = simulation.series[simulation.series.length - 1];
    if (!latest || simulation.status === "idle") {
      return "Not monitoring";
    }
    if (simulation.status === "on_break") {
      return "Resting · Break in progress";
    }
    if (latest.attentionTrend === "IMPROVING") {
      return `Recovering (${Math.round(latest.attention * 100)}% attention)`;
    }
    if (latest.attention <= 0.54) {
      return `Attention declining (${Math.round(latest.attention * 100)}%)`;
    }
    if (latest.fatigue >= 0.55) {
      return `Fatigue rising (${Math.round(latest.fatigue * 100)}%)`;
    }
    return `Focused (${Math.round(latest.attention * 100)}% attention)`;
  }, [simulation.series, simulation.status]);

  if (mode === "live" && !hasSession) {
    return (
      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center gap-5 px-4 py-10 sm:px-6 lg:px-8">
        <header className="fm-hero-panel p-6">
          <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            Start a Live Session
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-300/85">
            Select your focus mode and start a session to begin real-time
            monitoring.
          </p>
        </header>
        <SessionManagerCard
          mode="live"
          liveSessionId={null}
          selectedSessionMode={simulation.selectedMode}
        />
      </main>
    );
  }

  if (requiresAuth && isVerifyingUser) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="mx-auto flex w-full max-w-2xl flex-1 items-center justify-center px-4 py-16"
      >
        <section className="w-full rounded-2xl border border-white/[0.08] bg-surface p-7 text-center shadow-[0_20px_50px_rgba(2,6,23,0.45)]">
          <span className="inline-flex items-center gap-2 rounded-full border border-teal-400/25 bg-teal-400/10 px-3 py-1 text-xs font-medium text-teal-200">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-teal-400" />
            Verifying session…
          </span>
          <p className="mt-4 text-sm text-slate-400">
            Confirming your account with FocusMirror.
          </p>
        </section>
      </div>
    );
  }

  if (isCheckingLiveAuth || isBlockedLiveAuth) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-1 items-center justify-center px-4 py-16">
        <section className="w-full rounded-2xl border border-white/[0.08] bg-surface p-7 text-center shadow-[0_20px_50px_rgba(2,6,23,0.45)]">
          <span className="inline-flex items-center gap-2 rounded-full border border-sky-400/25 bg-sky-400/10 px-3 py-1 text-xs font-medium text-sky-300">
            <span className="h-1.5 w-1.5 rounded-full bg-sky-400 animate-pulse" />
            {isCheckingLiveAuth
              ? "Checking local authentication"
              : "Authentication required for Live Session"}
          </span>
          <h1 className="mt-4 text-xl font-semibold text-white">
            {isCheckingLiveAuth
              ? "Verifying local session token..."
              : "Redirecting to Sign in"}
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            {isCheckingLiveAuth
              ? "Inspecting browser storage for an active FocusMirror JWT."
              : "Live WebSocket streaming requires a locally stored JWT. Preview Mode remains available without signing in."}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/login?reason=auth_required"
              className="rounded-xl bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-sky-400"
            >
              Go to Sign in
            </Link>
            <Link
              href="/dashboard"
              className="rounded-xl border border-white/[0.12] bg-white/[0.04] px-4 py-2 text-sm font-medium text-slate-200 transition hover:bg-white/[0.08]"
            >
              Open Preview Mode
            </Link>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="grid gap-6 lg:grid-cols-[232px_minmax(0,1fr)]">
        <DashboardSidebar
          mode={mode}
          sessionId={sessionId}
          simulationStatus={mode === "mock" ? simulation.status : undefined}
        />

        <div className="min-w-0 space-y-5">
          <header id="overview" className="fm-hero-panel p-6">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <p className="fm-eyebrow text-sky-300">
                  FocusMirror Command Center
                </p>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                    mode === "mock"
                      ? "border-violet-400/35 bg-violet-500/15 text-violet-200"
                      : "border-teal-400/35 bg-teal-400/15 text-teal-200"
                  }`}
                >
                  {mode === "mock" ? "Preview Mode" : "Live Session"}
                </span>
              </div>
              <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                {mode === "mock"
                  ? "Focus Session Command Center"
                  : "Live Focus Session"}
              </h1>
              {mode === "live" && verifiedUser ? (
                <p className="text-sm font-medium text-teal-200">
                  Welcome, {verifiedUser.name}
                </p>
              ) : null}
              <p className="max-w-2xl text-sm text-slate-300/85">
                {mode === "mock"
                  ? "Local preview monitoring driven by your browser camera. Metrics and break cues are simulated locally."
                  : "Real-time cognitive telemetry and break recommendations streamed over your authenticated session WebSocket."}
              </p>
            </div>

            {mode === "mock" ? (
              <div
                aria-label="Monitoring summary"
                className="mt-5 grid gap-4 border-t border-indigo-300/15 pt-4 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-indigo-300/15"
              >
                <div className="sm:pr-5">
                  <p className="fm-eyebrow text-indigo-300/80">
                    Cognitive State
                  </p>
                  <p className="mt-1 text-sm font-semibold text-white">
                    {demoCognitiveSummary}
                  </p>
                </div>
                <div className="sm:px-5">
                  <p className="fm-eyebrow text-indigo-300/80">Active Alerts</p>
                  <p className="mt-1 text-sm font-semibold text-white">
                    {simulation.focusAlerts.length === 0
                      ? "None"
                      : `${simulation.focusAlerts.length} active alert${simulation.focusAlerts.length === 1 ? "" : "s"}`}
                  </p>
                </div>
                <div className="sm:pl-5">
                  <p className="fm-eyebrow text-indigo-300/80">Next Step</p>
                  <p className="mt-1 text-xs leading-5 text-sky-300">
                    {demoNextStep}
                  </p>
                </div>
              </div>
            ) : null}
          </header>

          <ConnectionStatusCard
            mode={mode}
            connectionStatus={
              mode === "mock" ? "disconnected" : liveStream.connectionStatus
            }
            simulationStatus={mode === "mock" ? simulation.status : undefined}
            reconnectInfo={mode === "live" ? liveStream.reconnectInfo : null}
            errorMessage={mode === "live" ? liveStream.errorMessage : null}
            missingRequirement={
              mode === "live" ? liveStream.missingRequirement : null
            }
            malformedMessageCount={
              mode === "live" ? liveStream.malformedMessageCount : 0
            }
            sessionId={
              mode === "mock" ? simulation.sessionId : sessionId
            }
            onReconnect={liveStream.reconnect}
          />

          <SessionManagerCard
            mode={mode}
            liveSessionId={sessionId}
            selectedSessionMode={simulation.selectedMode}
            simulation={mode === "mock" ? simulation : undefined}
            onSelectMode={handleSelectMode}
            onSelectTimingProfile={handleSelectTimingProfile}
          />

          <section
            aria-label="Cognitive metrics"
            className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
          >
            {metrics.length > 0
              ? metrics.map((metric) => (
                  <MetricCard key={metric.key} metric={metric} />
                ))
              : EMPTY_METRIC_CARDS.map((card) => (
                  <article
                    key={card.label}
                    className={`${card.surfaceClass} p-5`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-white">
                          {card.label}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-300/75">
                          {card.description}
                        </p>
                      </div>
                      <span className="rounded-full border border-white/[0.12] bg-black/25 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                        Inactive
                      </span>
                    </div>
                    <p className="mt-4 font-mono text-2xl font-semibold text-slate-400/70">
                      —
                    </p>
                    <div className="mt-3 h-1.5 w-full rounded-full bg-white/[0.08]" />
                    <p className="mt-2.5 text-[11px] text-slate-300/70">
                      {mode === "mock"
                        ? "Turn on camera to start"
                        : "Waiting for live data"}
                    </p>
                  </article>
                ))}
          </section>

          <div id="monitor" className="grid items-stretch gap-5 xl:grid-cols-2">
            <CameraMonitor
              isPreviewMode={mode === "mock"}
              onCameraStarted={handleCameraStarted}
              onCameraStopped={handleCameraStopped}
            />
            <InterventionNotification
              mode={mode}
              intervention={
                mode === "live" ? liveStream.activeIntervention : null
              }
              demoRecommendation={
                mode === "mock" ? simulation.activeRecommendation : null
              }
              activeBreakActivity={
                mode === "mock" ? simulation.activeBreakActivity : null
              }
              breakElapsedSeconds={
                mode === "mock" ? simulation.breakElapsedSeconds : 0
              }
              isResumingBreak={isResumingBreak}
              responseState={
                mode === "mock"
                  ? demoResponseState
                  : liveStream.interventionResponseState
              }
              onRespond={
                mode === "mock"
                  ? handleDemoRespond
                  : liveStream.respondToIntervention
              }
              onResumeFromBreak={
                mode === "mock" ? handleResumeFromBreak : undefined
              }
            />
          </div>

          <FocusAlertPanel
            alerts={displayAlerts}
            onDismiss={handleDismissAlert}
          />

          <SessionOverview
            summary={summary}
            idleMessage={
              mode === "mock"
                ? "Session is inactive. Switch on the Camera Monitor above to start a simulated focus session."
                : "No live telemetry received yet. Session metrics will populate once STATE_UPDATE events arrive."
            }
          />

          <section id="trends" className="fm-card space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-white">
                  Cognitive Trends
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  {mode === "mock"
                    ? "Session cognitive trajectory in Preview Mode. Hover any point to inspect values."
                    : "Live rolling timeline from incoming STATE_UPDATE WebSocket events."}
                </p>
              </div>
              <span className="rounded-full border border-white/[0.08] bg-background px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-slate-400">
                {activeSeries.length} / 24 samples
              </span>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {histories.map((history, index) => (
                <MetricTrendChart
                  key={history.key}
                  label={history.label}
                  values={history.values}
                  timestamps={history.timestamps}
                  colorClass={CHART_COLORS[index] ?? "text-sky-400"}
                />
              ))}
            </div>
          </section>

          <StreamEventFeed events={displayEvents} />
        </div>
      </div>
    </div>
  );
}
