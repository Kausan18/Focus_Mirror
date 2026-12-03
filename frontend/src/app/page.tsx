import Link from "next/link";

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Local Camera Sensing",
    description:
      "Start an on-device browser camera preview with local WebRTC track preparation. Raw video frames stay strictly on your machine.",
  },
  {
    step: "02",
    title: "Real-Time Cognitive Signals",
    description:
      "Track Attention, Fatigue, Distraction, and Cognitive Load continuously over authenticated WebSocket streams or local Demo Simulation.",
  },
  {
    step: "03",
    title: "Timely Break Recovery",
    description:
      "Receive structured break recommendations when sustained attention declines, pause to recharge, and review trends in History and Analytics.",
  },
] as const;

const CAPABILITIES = [
  {
    title: "Live Cognitive Telemetry",
    status: "WebSocket Ready",
    accent: "bg-sky-400",
    detail:
      "Tracks attention, fatigue, distraction, and cognitive load in real time over authenticated session streams, with an interactive Demo Simulation for offline evaluation.",
  },
  {
    title: "Actionable Break Coaching",
    status: "Interactive",
    accent: "bg-emerald-400",
    detail:
      "Surfaces break recommendations (walks, coffee breaks, meditation, reading, music) with Take Break, Snooze, and Dismiss controls plus gradual recovery.",
  },
  {
    title: "Privacy-First Local Camera",
    status: "On-Device Only",
    accent: "bg-amber-400",
    detail:
      "Runs browser camera preview and local RTCPeerConnection track preparation on your device. Webcam frames are never uploaded to the backend or AI agent.",
  },
  {
    title: "JWT Account Authentication",
    status: "REST Integrated",
    accent: "bg-sky-400",
    detail:
      "Connects directly to /api/auth/register and /api/auth/login with explicit validation, local JWT session management, and graceful offline feedback.",
  },
] as const;

export default function Home() {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col justify-center gap-8 px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      <section className="fm-hero-panel relative overflow-hidden p-8 sm:p-10 lg:p-12">
        <div className="max-w-3xl space-y-5">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-400/35 bg-indigo-500/15 px-3.5 py-1 text-xs font-medium text-indigo-200">
            <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
            Real-Time Attention &amp; Cognitive-Load Platform
          </div>

          <h1 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl lg:text-[2.95rem] lg:leading-[1.1]">
            Sustained focus, guided by{" "}
            <span className="bg-gradient-to-r from-sky-300 via-cyan-200 to-indigo-300 bg-clip-text text-transparent">
              live cognitive telemetry.
            </span>
          </h1>

          <p className="max-w-2xl text-[15px] leading-7 text-slate-300/90 sm:text-base">
            FocusMirror pairs privacy-preserving local camera sensing with
            real-time session analytics and timely break recommendations so deep
            work stays sustainable.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link
              href="/dashboard?mode=mock"
              className="fm-btn-primary inline-flex items-center justify-center rounded-xl px-5 py-2.5 text-sm"
            >
              Open Interactive Demo
            </Link>
            <Link
              href="/dashboard"
              className="inline-flex items-center justify-center rounded-xl border border-indigo-300/25 bg-indigo-500/15 px-5 py-2.5 text-sm font-medium text-indigo-100 transition hover:border-sky-400/40 hover:bg-indigo-500/25"
            >
              Live Command Center
            </Link>
            <Link
              href="/register"
              className="inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-sm font-medium text-sky-300 transition hover:text-white"
            >
              Create account →
            </Link>
          </div>
        </div>

        <div className="mt-10 grid gap-6 border-t border-indigo-300/15 pt-8 md:grid-cols-3 md:gap-0 md:divide-x md:divide-indigo-300/15">
          {WORKFLOW_STEPS.map((item, idx) => (
            <div
              key={item.step}
              className={idx === 0 ? "md:pr-6" : idx === 1 ? "md:px-6" : "md:pl-6"}
            >
              <span className="inline-flex rounded-md border border-sky-400/25 bg-sky-400/10 px-2 py-0.5 font-mono text-xs font-semibold text-sky-300">
                {item.step}
              </span>
              <h2 className="mt-2.5 text-sm font-semibold text-white">
                {item.title}
              </h2>
              <p className="mt-1.5 text-xs leading-6 text-slate-300/80">
                {item.description}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section aria-label="Platform capabilities" className="grid gap-4 sm:grid-cols-2">
        {CAPABILITIES.map((item) => (
          <article
            key={item.title}
            className="fm-card flex flex-col justify-between p-6 transition hover:border-sky-400/30"
          >
            <div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className={`h-2.5 w-2.5 rounded-full ${item.accent}`} />
                  <h2 className="text-[15px] font-semibold text-white">
                    {item.title}
                  </h2>
                </div>
                <span className="rounded-full border border-indigo-300/20 bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-medium text-indigo-200">
                  {item.status}
                </span>
              </div>
              <p className="mt-3 text-sm leading-6 text-slate-300/80">
                {item.detail}
              </p>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
