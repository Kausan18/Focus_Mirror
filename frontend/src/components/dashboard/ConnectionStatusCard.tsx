import Link from "next/link";
import type { MissingLiveRequirement } from "@/hooks/useDashboardRealtime";
import type { SimulationStatus } from "@/lib/simulation/focusSimulation";
import type { SocketConnectionStatus } from "@/services/ws/sessionSocketClient";

type ConnectionStatusCardProps = {
  mode: "mock" | "live";
  connectionStatus: SocketConnectionStatus;
  simulationStatus?: SimulationStatus;
  reconnectInfo: { attempt: number; maxAttempts: number } | null;
  errorMessage: string | null;
  missingRequirement: MissingLiveRequirement;
  malformedMessageCount: number;
  sessionId: string | null;
  onReconnect: () => void;
};

function getDisplayStatus(
  mode: "mock" | "live",
  connectionStatus: SocketConnectionStatus,
  simulationStatus: SimulationStatus | undefined,
  reconnectInfo: { attempt: number; maxAttempts: number } | null,
): {
  pillClass: string;
  dotClass: string;
  label: string;
} {
  if (mode === "mock") {
    if (simulationStatus === "monitoring") {
      return {
        pillClass: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
        dotClass: "bg-emerald-400 animate-pulse",
        label: "Simulation Active",
      };
    }

    if (simulationStatus === "on_break") {
      return {
        pillClass: "border-sky-400/30 bg-sky-400/10 text-sky-200",
        dotClass: "bg-sky-400",
        label: "On Break",
      };
    }

    if (simulationStatus === "ended") {
      return {
        pillClass: "border-white/[0.12] bg-white/[0.05] text-slate-300",
        dotClass: "bg-slate-400",
        label: "Session Ended",
      };
    }

    return {
      pillClass: "border-white/[0.1] bg-background text-slate-300",
      dotClass: "bg-slate-500",
      label: "Idle · Camera off",
    };
  }

  if (connectionStatus === "connected") {
    return {
      pillClass: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
      dotClass: "bg-emerald-400",
      label: "Connected",
    };
  }

  if (connectionStatus === "reconnecting") {
    const suffix = reconnectInfo
      ? ` (${reconnectInfo.attempt}/${reconnectInfo.maxAttempts})`
      : "";
    return {
      pillClass: "border-amber-400/30 bg-amber-400/10 text-amber-200",
      dotClass: "bg-amber-400 animate-pulse",
      label: `Reconnecting${suffix}`,
    };
  }

  if (connectionStatus === "connecting") {
    return {
      pillClass: "border-amber-400/30 bg-amber-400/10 text-amber-200",
      dotClass: "bg-amber-400 animate-pulse",
      label: "Connecting",
    };
  }

  if (connectionStatus === "error") {
    return {
      pillClass: "border-rose-400/30 bg-rose-400/10 text-rose-200",
      dotClass: "bg-rose-400",
      label: "Disconnected",
    };
  }

  return {
    pillClass: "border-white/[0.1] bg-white/[0.05] text-slate-300",
    dotClass: "bg-slate-400",
    label: "Idle",
  };
}

export function ConnectionStatusCard({
  mode,
  connectionStatus,
  simulationStatus,
  reconnectInfo,
  errorMessage,
  missingRequirement,
  malformedMessageCount,
  sessionId,
  onReconnect,
}: ConnectionStatusCardProps) {
  const statusConfig = getDisplayStatus(
    mode,
    connectionStatus,
    simulationStatus,
    reconnectInfo,
  );
  const canRetry =
    mode === "live" &&
    Boolean(sessionId) &&
    missingRequirement === null &&
    (connectionStatus === "error" || connectionStatus === "disconnected");

  return (
    <section className="fm-card-soft px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-sm font-semibold text-white">
            {mode === "mock" ? "Monitoring Source" : "Live Session Stream"}
          </h2>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusConfig.pillClass}`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${statusConfig.dotClass}`}
            />
            {statusConfig.label}
          </span>
          <span className="rounded-full border border-white/[0.08] bg-background px-2.5 py-0.5 text-xs font-medium text-slate-300">
            {mode === "mock"
              ? "Demo Simulation – Mock Data"
              : "Backend WebSocket"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canRetry ? (
            <button
              type="button"
              onClick={onReconnect}
              className="rounded-lg border border-sky-400/30 bg-sky-400/10 px-3 py-1.5 text-xs font-medium text-sky-200 transition hover:border-sky-400/50 hover:bg-sky-400/20 hover:text-white"
            >
              Retry connection
            </button>
          ) : null}

          <details className="group text-xs text-slate-400">
            <summary className="cursor-pointer list-none rounded-lg border border-white/[0.08] bg-background px-2.5 py-1 text-[11px] font-medium text-slate-400 transition hover:text-slate-200">
              Technical details
            </summary>
            <div className="mt-2 flex flex-wrap gap-3 rounded-xl border border-white/[0.07] bg-background/90 px-3 py-2 text-[11px]">
              <span>
                Session:{" "}
                <code className="font-mono text-slate-200">
                  {sessionId ?? "None"}
                </code>
              </span>
              <span>
                Transport:{" "}
                <span className="text-slate-200">
                  {mode === "live"
                    ? "WS · PING 25s · Max 5 retries"
                    : "Local browser simulation"}
                </span>
              </span>
              {mode === "live" ? (
                <span>
                  Malformed frames:{" "}
                  <code className="font-mono text-slate-200">
                    {malformedMessageCount}
                  </code>
                </span>
              ) : null}
            </div>
          </details>
        </div>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/25 bg-amber-400/10 px-3.5 py-2.5 text-xs leading-5 text-amber-100"
        >
          <p>{errorMessage}</p>
          <div className="flex shrink-0 items-center gap-2">
            {missingRequirement === "jwt" ? (
              <Link
                href="/login"
                className="rounded-lg border border-amber-300/35 bg-amber-300/15 px-2.5 py-1 font-semibold text-amber-100 transition hover:bg-amber-300/25"
              >
                Sign in
              </Link>
            ) : null}
            <Link
              href="/dashboard?mode=mock"
              className="rounded-lg border border-white/[0.14] bg-white/[0.06] px-2.5 py-1 font-medium text-slate-100 transition hover:bg-white/[0.12]"
            >
              Use Demo Simulation
            </Link>
          </div>
        </div>
      ) : null}
    </section>
  );
}
