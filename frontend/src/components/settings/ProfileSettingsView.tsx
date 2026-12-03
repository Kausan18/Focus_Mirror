"use client";

import { useState } from "react";
import { useAuthState } from "@/hooks/useAuthState";
import { SettingsShell } from "./SettingsShell";

type ProfileFormState = {
  name: string;
  email: string;
  role: string;
  timezone: string;
};

const INITIAL_PROFILE: ProfileFormState = {
  name: "Alex Morgan (Sample User)",
  email: "alex.morgan@example.com",
  role: "Staff Software Engineer",
  timezone: "UTC",
};

export function ProfileSettingsView() {
  const auth = useAuthState();
  const [savedProfile, setSavedProfile] =
    useState<ProfileFormState>(INITIAL_PROFILE);
  const [draft, setDraft] = useState<ProfileFormState>(INITIAL_PROFILE);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const isDirty =
    draft.name !== savedProfile.name ||
    draft.email !== savedProfile.email ||
    draft.role !== savedProfile.role ||
    draft.timezone !== savedProfile.timezone;

  function handleSave(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    if (!draft.name.trim()) {
      setErrorMessage("Display name is required.");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim())) {
      setErrorMessage("Enter a valid email address.");
      return;
    }

    const nextProfile: ProfileFormState = {
      name: draft.name.trim(),
      email: draft.email.trim(),
      role: draft.role.trim(),
      timezone: draft.timezone.trim() || "UTC",
    };

    setSavedProfile(nextProfile);
    setDraft(nextProfile);
    setStatusMessage(
      "Updated in local frontend state only. Backend persistence awaits GET/PUT /api/user/profile.",
    );
  }

  function handleCancel(): void {
    setDraft(savedProfile);
    setErrorMessage(null);
    setStatusMessage(null);
  }

  return (
    <SettingsShell
      title="Profile"
      subtitle="Manage your FocusMirror account identity and workspace details."
      endpointNote="GET /api/auth/me, GET /api/user/profile, PUT /api/user/profile (Step 6 stubs)"
    >
      <section className="fm-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
          <div>
            <h2 className="text-base font-semibold text-white">
              Account Information
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Sample values shown below are local placeholders until backend
              profile endpoints are implemented.
            </p>
          </div>
          <span className="rounded-full border border-white/[0.1] bg-background px-2.5 py-0.5 font-mono text-[11px] text-slate-300">
            Local token: {auth.status}
          </span>
        </div>

        <form className="mt-5 space-y-4" onSubmit={handleSave} noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="profile-name"
                className="block text-sm font-medium text-slate-200"
              >
                Full name
              </label>
              <input
                id="profile-name"
                type="text"
                value={draft.name}
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, name: event.target.value }))
                }
                className="w-full rounded-xl border border-white/[0.1] bg-background px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-sky-400/70 focus:ring-2 focus:ring-sky-400/20"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="profile-email"
                className="block text-sm font-medium text-slate-200"
              >
                Email address
              </label>
              <input
                id="profile-email"
                type="email"
                value={draft.email}
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, email: event.target.value }))
                }
                className="w-full rounded-xl border border-white/[0.1] bg-background px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-sky-400/70 focus:ring-2 focus:ring-sky-400/20"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="profile-role"
                className="block text-sm font-medium text-slate-200"
              >
                Work focus / role
              </label>
              <input
                id="profile-role"
                type="text"
                value={draft.role}
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, role: event.target.value }))
                }
                className="w-full rounded-xl border border-white/[0.1] bg-background px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-sky-400/70 focus:ring-2 focus:ring-sky-400/20"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="profile-timezone"
                className="block text-sm font-medium text-slate-200"
              >
                Display timezone
              </label>
              <select
                id="profile-timezone"
                value={draft.timezone}
                onChange={(event) =>
                  setDraft((prev) => ({
                    ...prev,
                    timezone: event.target.value,
                  }))
                }
                className="w-full rounded-xl border border-white/[0.1] bg-background px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-sky-400/70 focus:ring-2 focus:ring-sky-400/20"
              >
                <option value="UTC">UTC</option>
                <option value="America/New_York">America/New_York</option>
                <option value="America/Los_Angeles">America/Los_Angeles</option>
                <option value="Europe/London">Europe/London</option>
                <option value="Asia/Kolkata">Asia/Kolkata</option>
              </select>
            </div>
          </div>

          {errorMessage ? (
            <p
              role="alert"
              className="rounded-xl border border-rose-400/25 bg-rose-400/10 px-3.5 py-2.5 text-xs text-rose-200"
            >
              {errorMessage}
            </p>
          ) : null}

          {statusMessage ? (
            <p
              role="status"
              className="rounded-xl border border-emerald-400/25 bg-emerald-400/10 px-3.5 py-2.5 text-xs text-emerald-200"
            >
              {statusMessage}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-white/[0.08] pt-4">
            <button
              type="button"
              disabled={!isDirty}
              onClick={handleCancel}
              className="rounded-xl border border-white/[0.12] bg-white/[0.04] px-4 py-2 text-sm font-medium text-slate-200 transition hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-45"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!isDirty}
              className="fm-btn-primary rounded-xl px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-45"
            >
              Save locally
            </button>
          </div>
        </form>
      </section>
    </SettingsShell>
  );
}
