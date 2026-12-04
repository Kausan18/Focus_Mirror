import type {
  ActiveIntervention,
  InterventionResponseState,
} from "@/hooks/useDashboardRealtime";
import type { DemoBreakRecommendation } from "@/lib/simulation/focusSimulation";
import type { InterventionResponseValue, InterventionType } from "@/types/api";
import { formatDuration } from "./dashboardData";

type InterventionNotificationProps = {
  mode: "mock" | "live";
  intervention: ActiveIntervention | null;
  demoRecommendation?: DemoBreakRecommendation | null;
  activeBreakActivity?: DemoBreakRecommendation | null;
  breakElapsedSeconds?: number;
  isResumingBreak?: boolean;
  responseState: InterventionResponseState;
  onRespond: (response: InterventionResponseValue) => Promise<void> | void;
  onResumeFromBreak?: () => Promise<void> | void;
};

const INTERVENTION_LABELS: Record<InterventionType, string> = {
  SHORT_WALK: "Short Walk",
  COFFEE_BREAK: "Coffee Break",
  BREATHING: "Meditation & Breathing",
  NOTIFICATION: "Focus Break",
};

const ACTIONS: ReadonlyArray<{
  label: string;
  response: InterventionResponseValue;
  toneClass: string;
}> = [
  {
    label: "Take Break",
    response: "ACCEPTED",
    toneClass:
      "bg-teal-400 text-slate-950 font-semibold hover:bg-teal-300",
  },
  {
    label: "Snooze",
    response: "SNOOZED",
    toneClass:
      "border border-violet-400/35 bg-violet-500/15 text-violet-200 hover:border-violet-400/55 hover:bg-violet-500/25",
  },
  {
    label: "Dismiss",
    response: "DISMISSED",
    toneClass:
      "border border-indigo-300/20 bg-indigo-500/10 text-slate-200 hover:bg-indigo-500/20",
  },
] as const;

export function InterventionNotification({
  mode,
  intervention,
  demoRecommendation,
  activeBreakActivity,
  breakElapsedSeconds = 0,
  isResumingBreak = false,
  responseState,
  onRespond,
  onResumeFromBreak,
}: InterventionNotificationProps) {
  const hasRecommendation =
    mode === "mock" ? demoRecommendation != null : intervention !== null;
  const canInteract = hasRecommendation && responseState.status !== "sending";

  const title =
    mode === "mock" && demoRecommendation
      ? demoRecommendation.activityName
      : intervention
        ? (INTERVENTION_LABELS[intervention.recommendation.type] ??
          intervention.recommendation.type)
        : null;

  const durationText =
    mode === "mock" && demoRecommendation
      ? demoRecommendation.durationLabel
      : intervention
        ? `${intervention.recommendation.duration} minutes`
        : null;

  const reasonText =
    mode === "mock" && demoRecommendation
      ? demoRecommendation.reason
      : intervention?.recommendation.reason ?? null;

  const descriptionText =
    mode === "mock" && demoRecommendation
      ? demoRecommendation.description
      : null;

  return (
    <section className="fm-panel-coach flex h-full flex-col justify-between p-5">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">
              Break &amp; Recovery Coach
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {mode === "mock"
                ? "Personalized break suggestions · Responses saved locally"
                : "Live recommendations · Sends responses over session WebSocket"}
            </p>
          </div>
          <span className="rounded-full border border-indigo-300/20 bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-medium text-indigo-200">
            {mode === "mock" ? "Preview Mode" : "Live"}
          </span>
        </div>

        {mode === "mock" && activeBreakActivity ? (
          <div className="mt-4 space-y-4 rounded-xl border border-teal-400/30 bg-teal-400/[0.07] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-400/35 bg-teal-400/15 px-2.5 py-0.5 text-[11px] font-semibold text-teal-200">
                <span className="h-1.5 w-1.5 rounded-full bg-teal-300 animate-pulse" />
                Break in Progress
              </span>
              <span className="font-mono text-xs font-semibold tabular-nums text-teal-200">
                {formatDuration(breakElapsedSeconds)} elapsed ·{" "}
                {activeBreakActivity.durationLabel}
              </span>
            </div>
            <div>
              <p className="text-lg font-semibold text-white">
                {activeBreakActivity.activityName}
              </p>
              <p className="mt-1 text-sm leading-6 text-slate-300">
                {activeBreakActivity.description}
              </p>
            </div>
            <p className="text-xs text-slate-400">
              Camera is turned off and monitoring is paused. Your current
              session data is preserved—click Resume to restart the camera and
              continue the same session.
            </p>
            {onResumeFromBreak ? (
              <button
                type="button"
                disabled={isResumingBreak}
                onClick={() => {
                  void onResumeFromBreak();
                }}
                className="fm-btn-primary w-full rounded-xl px-4 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-55"
              >
                {isResumingBreak ? "Restarting camera..." : "Resume Monitoring"}
              </button>
            ) : null}
          </div>
        ) : !hasRecommendation ? (
          <div className="mt-4 rounded-xl border border-dashed border-indigo-300/20 bg-[#0a1226]/75 px-4 py-8 text-center">
            <p className="text-sm font-medium text-slate-200">
              No active break recommendation
            </p>
            <p className="mt-1 text-xs text-slate-400">
              {mode === "mock"
                ? "When the camera is active, break suggestions rotate automatically based on your Break Preferences."
                : "Waiting for an INTERVENTION event from the live session stream."}
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="rounded-xl border border-amber-400/25 bg-[#0a1226]/80 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/35 bg-amber-400/12 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-200">
                  Suggested Break
                </span>
                <span className="rounded-full border border-indigo-300/20 bg-indigo-500/15 px-2.5 py-0.5 font-mono text-[11px] text-indigo-100">
                  {durationText}
                </span>
              </div>

              <p className="mt-3 text-lg font-semibold text-white">{title}</p>

              {reasonText ? (
                <p className="mt-1.5 text-sm leading-6 text-slate-200">
                  {reasonText}
                </p>
              ) : null}

              {descriptionText ? (
                <p className="mt-2 text-xs leading-5 text-slate-400">
                  {descriptionText}
                </p>
              ) : null}
            </div>

            <div className="grid gap-2 sm:grid-cols-3">
              {ACTIONS.map((action) => (
                <button
                  key={action.response}
                  type="button"
                  onClick={() => {
                    void onRespond(action.response);
                  }}
                  disabled={!canInteract}
                  className={`rounded-xl px-3.5 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${action.toneClass}`}
                >
                  {responseState.status === "sending"
                    ? "Sending..."
                    : action.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {responseState.status === "sent" && responseState.lastResponse ? (
        <p
          role="status"
          className="mt-4 rounded-xl border border-teal-400/25 bg-teal-400/10 px-3.5 py-2.5 text-xs font-medium text-teal-200"
        >
          {mode === "mock" ? "Recorded: " : "Response sent: "}
          <span className="font-mono">{responseState.lastResponse}</span>
        </p>
      ) : null}

      {responseState.status === "error" && responseState.errorMessage ? (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-rose-400/25 bg-rose-400/10 px-3.5 py-2.5 text-xs font-medium text-rose-200"
        >
          {responseState.errorMessage}
        </p>
      ) : null}
    </section>
  );
}
