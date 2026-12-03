import type { ActiveFocusAlert } from "@/hooks/useDashboardRealtime";
import { formatDuration, formatTimestampUtc } from "./dashboardData";

export type DisplayFocusAlert = ActiveFocusAlert & {
  title?: string;
  message?: string;
};

type FocusAlertPanelProps = {
  alerts: DisplayFocusAlert[];
  onDismiss: (id: string) => void;
};

const KNOWN_ALERT_TITLES: Record<string, string> = {
  SUSTAINED_DROP: "Sustained Attention Decline",
  SUSTAINED_ATTENTION_DROP: "Sustained Attention Decline",
  HIGH_FATIGUE: "Elevated Fatigue Detected",
  RECOVERY_DETECTED: "Attention Recovery Detected",
};

function formatAlertTitle(alertType: string): string {
  const known = KNOWN_ALERT_TITLES[alertType.toUpperCase()];
  if (known) {
    return known;
  }

  return alertType
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

function getSeverityStyles(severity: string): {
  container: string;
  badge: string;
} {
  const normalized = severity.toUpperCase();
  if (normalized === "HIGH") {
    return {
      container: "border-rose-400/25 border-l-2 border-l-rose-400 bg-rose-400/[0.06]",
      badge: "border-rose-400/40 bg-rose-400/15 text-rose-200",
    };
  }

  if (normalized === "MEDIUM") {
    return {
      container: "border-amber-400/25 border-l-2 border-l-amber-400 bg-amber-400/[0.06]",
      badge: "border-amber-400/40 bg-amber-400/15 text-amber-200",
    };
  }

  if (normalized === "LOW") {
    return {
      container: "border-sky-400/25 border-l-2 border-l-sky-400 bg-sky-400/[0.06]",
      badge: "border-sky-400/40 bg-sky-400/15 text-sky-200",
    };
  }

  return {
    container: "border-white/[0.1] bg-background/80",
    badge: "border-white/[0.14] bg-white/[0.06] text-slate-200",
  };
}

function extractPayloadEntries(
  payload: unknown,
): Array<{ key: string; value: string }> {
  if (payload === null || payload === undefined) {
    return [];
  }

  if (
    typeof payload === "string" ||
    typeof payload === "number" ||
    typeof payload === "boolean"
  ) {
    return [{ key: "Detail", value: String(payload) }];
  }

  if (typeof payload !== "object" || Array.isArray(payload)) {
    return [];
  }

  const entries: Array<{ key: string; value: string }> = [];
  for (const [key, rawValue] of Object.entries(
    payload as Record<string, unknown>,
  )) {
    const label = key
      .replace(/([A-Z])/g, " $1")
      .replace(/_/g, " ")
      .replace(/^\w/, (c) => c.toUpperCase());

    if (typeof rawValue === "string" || typeof rawValue === "boolean") {
      entries.push({ key: label, value: String(rawValue) });
    } else if (typeof rawValue === "number" && Number.isFinite(rawValue)) {
      const lowerKey = key.toLowerCase();
      if (
        (lowerKey.includes("attention") ||
          lowerKey.includes("fatigue") ||
          lowerKey.includes("distraction") ||
          lowerKey.includes("load")) &&
        rawValue >= 0 &&
        rawValue <= 1
      ) {
        entries.push({ key: label, value: `${Math.round(rawValue * 100)}%` });
      } else if (lowerKey.includes("duration")) {
        entries.push({ key: label, value: formatDuration(Math.round(rawValue)) });
      } else {
        entries.push({ key: label, value: String(rawValue) });
      }
    }
  }

  return entries.slice(0, 6);
}

export function FocusAlertPanel({ alerts, onDismiss }: FocusAlertPanelProps) {
  return (
    <section className="rounded-2xl border border-white/[0.08] bg-surface p-5 shadow-[0_14px_32px_rgba(2,6,23,0.3)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-white">Focus Alerts</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Timely notices when sustained attention drops or fatigue rises
          </p>
        </div>
        <span className="rounded-full border border-white/[0.08] bg-background px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-slate-300">
          {alerts.length} active
        </span>
      </div>

      {alerts.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-white/[0.1] bg-background/70 px-4 py-5 text-center text-xs text-slate-500">
          No active focus alerts. Notifications will appear here during an
          active monitoring session.
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {alerts.map((alert) => {
            const tone = getSeverityStyles(alert.severity);
            const payloadEntries = extractPayloadEntries(alert.payload);

            return (
              <li
                key={alert.id}
                role="alert"
                className={`rounded-xl border p-4 ${tone.container}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide ${tone.badge}`}
                      >
                        {alert.severity}
                      </span>
                      {alert.isDemo ? (
                        <span className="rounded-full border border-amber-400/25 bg-amber-400/10 px-2 py-0.5 text-[10px] font-medium text-amber-200">
                          Demo Simulation
                        </span>
                      ) : null}
                    </div>
                    <p className="text-sm font-semibold text-white">
                      {alert.title ?? formatAlertTitle(alert.alertType)}
                    </p>
                    {alert.message ? (
                      <p className="text-xs leading-5 text-slate-300">
                        {alert.message}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 items-center gap-2.5">
                    <time
                      dateTime={alert.receivedAt}
                      className="font-mono text-[11px] tabular-nums text-slate-400"
                    >
                      {formatTimestampUtc(alert.receivedAt)}
                    </time>
                    <button
                      type="button"
                      onClick={() => onDismiss(alert.id)}
                      aria-label={`Dismiss ${alert.alertType} alert`}
                      className="rounded-lg border border-white/[0.12] bg-white/[0.05] px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:bg-white/[0.12] hover:text-white"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>

                {payloadEntries.length > 0 ? (
                  <dl className="mt-3 flex flex-wrap gap-2">
                    {payloadEntries.map((entry) => (
                      <div
                        key={entry.key}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-background/70 px-2.5 py-1 text-xs"
                      >
                        <dt className="text-[11px] text-slate-400">
                          {entry.key}:
                        </dt>
                        <dd className="font-mono font-semibold text-slate-100">
                          {entry.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
