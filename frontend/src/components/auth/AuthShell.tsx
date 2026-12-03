import type { ReactNode } from "react";
import Link from "next/link";

type AuthShellProps = {
  title: string;
  subtitle: string;
  alternateCtaText: string;
  alternateCtaHref: string;
  alternateCtaLabel: string;
  children: ReactNode;
};

export function AuthShell({
  title,
  subtitle,
  alternateCtaText,
  alternateCtaHref,
  alternateCtaLabel,
  children,
}: AuthShellProps) {
  return (
    <section className="mx-auto flex w-full max-w-7xl flex-1 items-center justify-center px-4 py-12 sm:px-6 lg:px-8">
      <div className="fm-hero-panel w-full max-w-[456px] p-7 sm:p-9">
        <div className="mb-7 space-y-2.5">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-400/35 bg-indigo-500/15 px-3 py-1 text-xs font-medium text-indigo-200">
            <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
            FocusMirror Account
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-[1.75rem]">
            {title}
          </h1>
          <p className="text-sm leading-6 text-slate-300/80">{subtitle}</p>
        </div>

        {children}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-5 text-sm text-slate-400">
          <span>
            {alternateCtaText}{" "}
            <Link
              href={alternateCtaHref}
              className="font-medium text-sky-400 transition hover:text-sky-300"
            >
              {alternateCtaLabel}
            </Link>
          </span>
          <Link
            href="/dashboard?mode=mock"
            className="text-xs font-medium text-slate-400 transition hover:text-slate-200"
          >
            Demo Replay →
          </Link>
        </div>
      </div>
    </section>
  );
}
