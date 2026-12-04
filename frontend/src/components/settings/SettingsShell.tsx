"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const SETTINGS_NAV = [
  {
    href: "/settings/profile",
    label: "Profile",
    description: "Account identity & local editing",
  },
  {
    href: "/settings/preferences",
    label: "Preferences",
    description: "Sessions, monitoring & alerts",
  },
  {
    href: "/settings/privacy",
    label: "Privacy",
    description: "Camera, telemetry & data controls",
  },
] as const;

type SettingsShellProps = {
  title: string;
  subtitle: string;
  endpointNote: string;
  children: ReactNode;
};

export function SettingsShell({
  title,
  subtitle,
  endpointNote,
  children,
}: SettingsShellProps) {
  const pathname = usePathname();

  return (
    <div className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="grid gap-6 lg:grid-cols-[248px_minmax(0,1fr)]">
        <aside className="fm-card p-4 lg:sticky lg:top-20 lg:self-start lg:p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
            Workspace Settings
          </p>
          <nav
            aria-label="Settings sections"
            className="mt-3 flex gap-1.5 overflow-x-auto pb-1 lg:flex-col lg:gap-1.5 lg:overflow-visible lg:pb-0"
          >
            {SETTINGS_NAV.map((item) => {
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`shrink-0 rounded-xl border px-3 py-2.5 transition ${
                    isActive
                      ? "border-violet-400/40 bg-gradient-to-r from-violet-500/20 to-teal-500/10 text-white"
                      : "border-transparent text-slate-300 hover:border-violet-300/15 hover:bg-violet-400/[0.06] hover:text-white"
                  }`}
                >
                  <p className="text-sm font-medium">{item.label}</p>
                  <p className="mt-0.5 hidden text-[11px] text-slate-400 lg:block">
                    {item.description}
                  </p>
                </Link>
              );
            })}
          </nav>

          <div className="mt-4 hidden rounded-xl border border-amber-400/20 bg-amber-400/[0.07] p-3 text-xs leading-5 text-amber-100/90 lg:block">
            Frontend-only state. Changes made here are not persisted to the
            backend yet.
          </div>
        </aside>

        <div className="min-w-0 space-y-6">
          <header className="fm-hero-panel p-6">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-400">
                Settings
              </p>
              <span className="rounded-full border border-amber-400/25 bg-amber-400/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-200">
                Local State Only
              </span>
            </div>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              {title}
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-400">{subtitle}</p>
            <p className="mt-2 font-mono text-[11px] text-slate-500">
              Pending backend contract: {endpointNote}
            </p>
          </header>

          {children}
        </div>
      </div>
    </div>
  );
}
