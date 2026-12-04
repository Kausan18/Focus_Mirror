"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { useAuthState } from "@/hooks/useAuthState";
import { cameraStore } from "@/lib/camera/cameraStore";

const PRIMARY_LINKS = [
  { href: "/dashboard", match: "/dashboard", label: "Command Center" },
  { href: "/history", match: "/history", label: "History" },
  { href: "/analytics", match: "/analytics", label: "Analytics" },
  { href: "/settings/profile", match: "/settings", label: "Settings" },
] as const;

export function AppHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const auth = useAuthState();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  function handleLogout(): void {
    cameraStore.stopCamera();
    auth.logout();
    setMobileMenuOpen(false);
    router.push("/login?reason=signed_out");
  }

  return (
    <header className="sticky top-0 z-30 border-b border-violet-300/20 bg-[#120d26]/86 backdrop-blur-xl">
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-7">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight text-white transition hover:opacity-90"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-violet-300/40 bg-gradient-to-br from-violet-500/35 via-fuchsia-500/25 to-teal-400/30 text-teal-200 shadow-[0_0_24px_rgba(168,85,247,0.32)]">
              <svg
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
                className="h-4 w-4"
              >
                <circle
                  cx="10"
                  cy="10"
                  r="6.5"
                  stroke="currentColor"
                  strokeWidth="1.6"
                />
                <circle cx="10" cy="10" r="2.25" fill="currentColor" />
              </svg>
            </span>
            <span>
              Focus<span className="bg-gradient-to-r from-teal-300 via-cyan-200 to-fuchsia-300 bg-clip-text text-transparent">Mirror</span>
            </span>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-1 rounded-xl border border-violet-300/20 bg-[#0b081a]/85 p-1 md:flex"
          >
            {PRIMARY_LINKS.map((item) => {
              const isActive =
                pathname === item.match || pathname.startsWith(`${item.match}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`rounded-lg px-3.5 py-1.5 text-[13px] font-medium transition ${
                    isActive
                      ? "bg-gradient-to-r from-violet-600/50 via-purple-500/35 to-teal-500/35 text-white shadow-sm ring-1 ring-violet-300/45"
                      : "text-slate-300/80 hover:bg-violet-400/12 hover:text-white"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2 text-sm">
          {auth.status === "authenticated" || auth.status === "expired" ? (
            <>
              <span
                className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium sm:inline-flex ${
                  auth.status === "authenticated"
                    ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-200"
                    : "border-amber-400/25 bg-amber-400/10 text-amber-200"
                }`}
                title="Checked locally in browser storage; server-side /api/auth/me check is pending."
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    auth.status === "authenticated"
                      ? "bg-emerald-400"
                      : "bg-amber-400"
                  }`}
                />
                {auth.status === "authenticated"
                  ? "Local JWT active"
                  : "Token expired"}
              </span>
              <button
                type="button"
                onClick={handleLogout}
                className="rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-white/[0.2] hover:bg-white/[0.08] hover:text-white"
              >
                Sign out
              </button>
            </>
          ) : (
            <nav
              aria-label="Account navigation"
              className="hidden items-center gap-2 sm:flex"
            >
              <Link
                href="/login"
                className={`rounded-lg px-3 py-1.5 font-medium transition ${
                  pathname === "/login"
                    ? "bg-white/[0.08] text-white"
                    : "text-slate-300 hover:bg-white/[0.05] hover:text-white"
                }`}
              >
                Sign in
              </Link>
              <Link
                href="/register"
                className={`rounded-lg border px-3.5 py-1.5 font-medium transition ${
                  pathname === "/register"
                    ? "border-sky-400/50 bg-sky-400/20 text-sky-100"
                    : "border-sky-400/30 bg-sky-500/15 text-sky-200 hover:border-sky-400/50 hover:bg-sky-500/25 hover:text-white"
                }`}
              >
                Get started
              </Link>
            </nav>
          )}

          <button
            type="button"
            aria-expanded={mobileMenuOpen}
            aria-label="Toggle navigation menu"
            onClick={() => setMobileMenuOpen((open) => !open)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.04] text-slate-300 transition hover:bg-white/[0.08] hover:text-white md:hidden"
          >
            <svg
              viewBox="0 0 20 20"
              fill="none"
              aria-hidden="true"
              className="h-4 w-4"
            >
              {mobileMenuOpen ? (
                <path
                  d="M5 5l10 10M15 5L5 15"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              ) : (
                <path
                  d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              )}
            </svg>
          </button>
        </div>
      </div>

      {mobileMenuOpen ? (
        <div className="border-t border-white/[0.08] bg-[#090d16] px-4 py-3 md:hidden">
          <nav aria-label="Mobile navigation" className="space-y-1">
            {PRIMARY_LINKS.map((item) => {
              const isActive =
                pathname === item.match || pathname.startsWith(`${item.match}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`block rounded-lg px-3 py-2 text-sm font-medium transition ${
                    isActive
                      ? "bg-white/[0.08] text-white"
                      : "text-slate-300 hover:bg-white/[0.05] hover:text-white"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}

            {auth.status !== "authenticated" && auth.status !== "expired" ? (
              <div className="mt-2 flex gap-2 border-t border-white/[0.08] pt-3">
                <Link
                  href="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-center text-sm font-medium text-slate-200"
                >
                  Sign in
                </Link>
                <Link
                  href="/register"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex-1 rounded-lg bg-sky-500 px-3 py-2 text-center text-sm font-semibold text-slate-950"
                >
                  Get started
                </Link>
              </div>
            ) : null}
          </nav>
        </div>
      ) : null}
    </header>
  );
}
