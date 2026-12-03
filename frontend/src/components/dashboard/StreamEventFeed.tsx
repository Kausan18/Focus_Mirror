import { formatTimestampUtc } from "./dashboardData";

export type DisplayStreamEvent = {
  id: string;
  type:
    | "CONNECTED"
    | "INTERVENTION"
    | "FOCUS_ALERT"
    | "AGENT_MESSAGE"
    | "SESSION_END"
    | "SYSTEM";
  message: string;
  technicalDetail?: string;
  time: string;
};

type StreamEventFeedProps = {
  events: DisplayStreamEvent[];
};

function getEventPresentation(type: DisplayStreamEvent["type"]): {
  label: string;
  badgeClass: string;
} {
  if (type === "INTERVENTION") {
    return {
      label: "Break Suggestion",
      badgeClass: "border-amber-400/25 bg-amber-400/10 text-amber-200",
    };
  }

  if (type === "FOCUS_ALERT") {
    return {
      label: "Focus Alert",
      badgeClass: "border-rose-400/30 bg-rose-400/15 text-rose-200",
    };
  }

  if (type === "AGENT_MESSAGE") {
    return {
      label: "Coach",
      badgeClass: "border-sky-400/25 bg-sky-400/10 text-sky-200",
    };
  }

  if (type === "SESSION_END") {
    return {
      label: "Session Ended",
      badgeClass: "border-white/[0.15] bg-white/[0.06] text-slate-200",
    };
  }

  if (type === "CONNECTED") {
    return {
      label: "Connected",
      badgeClass: "border-emerald-400/25 bg-emerald-400/10 text-emerald-200",
    };
  }

  return {
    label: "Session",
    badgeClass: "border-white/[0.1] bg-white/[0.05] text-slate-300",
  };
}

export function StreamEventFeed({ events }: StreamEventFeedProps) {
  return (
    <section id="events" className="fm-card-soft p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-white">
            Activity &amp; Event Timeline
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Readable log of monitoring milestones, focus alerts, and break
            responses
          </p>
        </div>
        <span className="rounded-full border border-white/[0.08] bg-background px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-slate-300">
          {events.length} {events.length === 1 ? "event" : "events"}
        </span>
      </div>

      {events.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-white/[0.1] bg-background/70 px-4 py-6 text-center text-xs text-slate-500">
          No activity recorded yet. Start monitoring to see session events here.
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-background/70">
          {events.map((event) => {
            const presentation = getEventPresentation(event.type);
            return (
              <li
                key={event.id}
                className="flex flex-col gap-1.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-semibold tracking-wide ${presentation.badgeClass}`}
                    >
                      {presentation.label}
                    </span>
                    <p className="text-sm text-slate-200">{event.message}</p>
                  </div>
                  {event.technicalDetail ? (
                    <p className="font-mono text-[10px] text-slate-500">
                      {event.technicalDetail}
                    </p>
                  ) : null}
                </div>
                <time
                  dateTime={event.time}
                  className="shrink-0 font-mono text-xs tabular-nums text-slate-500"
                >
                  {formatTimestampUtc(event.time)}
                </time>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
