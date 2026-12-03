"use client";

import { useState, useSyncExternalStore } from "react";
import { SESSION_MODE_METADATA } from "@/lib/session/demoSession";
import {
  BREAK_ACTIVITIES,
  DEFAULT_BREAK_PREFERENCES,
  focusSimulation,
  type BreakActivityId,
  type BreakPreferences,
  type ReminderFrequency,
} from "@/lib/simulation/focusSimulation";
import { SESSION_MODES, type SessionMode } from "@/types/api";
import { SettingsShell } from "./SettingsShell";

type GeneralPreferencesState = {
  defaultMode: SessionMode;
  targetBlockMinutes: number;
  alertSensitivity: "conservative" | "balanced" | "proactive";
  autoPrepareWebRtc: boolean;
  showFocusAlerts: boolean;
  quietInMeetings: boolean;
};

const DEFAULT_GENERAL_PREFERENCES: GeneralPreferencesState = {
  defaultMode: "DEEP_WORK",
  targetBlockMinutes: 50,
  alertSensitivity: "balanced",
  autoPrepareWebRtc: true,
  showFocusAlerts: true,
  quietInMeetings: true,
};

type ToggleRowProps = {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
};

function ToggleRow({
  id,
  label,
  description,
  checked,
  disabled = false,
  onChange,
}: ToggleRowProps) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border border-white/[0.07] bg-background/70 px-4 py-3.5">
      <div>
        <label htmlFor={id} className="text-sm font-medium text-white">
          {label}
        </label>
        <p className="mt-0.5 text-xs text-slate-400">{description}</p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition disabled:cursor-not-allowed disabled:opacity-45 ${
          checked
            ? "border-sky-400/50 bg-sky-500/30"
            : "border-white/[0.15] bg-white/[0.06]"
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full transition-transform ${
            checked
              ? "translate-x-5.5 bg-sky-300"
              : "translate-x-1 bg-slate-400"
          }`}
        />
      </button>
    </div>
  );
}

export function PreferencesSettingsView() {
  const simulation = useSyncExternalStore(
    focusSimulation.subscribe,
    focusSimulation.getSnapshot,
    focusSimulation.getServerSnapshot,
  );

  const [savedGeneral, setSavedGeneral] = useState<GeneralPreferencesState>(
    DEFAULT_GENERAL_PREFERENCES,
  );
  const [draftGeneral, setDraftGeneral] = useState<GeneralPreferencesState>(
    DEFAULT_GENERAL_PREFERENCES,
  );
  const [draftBreakPrefs, setDraftBreakPrefs] =
    useState<BreakPreferences | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const effectiveBreakPrefs = draftBreakPrefs ?? simulation.preferences;
  const enabledActivityCount = BREAK_ACTIVITIES.filter(
    (item) => effectiveBreakPrefs.enabledActivities[item.id],
  ).length;

  const isDirty =
    JSON.stringify(draftGeneral) !== JSON.stringify(savedGeneral) ||
    (draftBreakPrefs !== null &&
      JSON.stringify(draftBreakPrefs) !== JSON.stringify(simulation.preferences));

  function updateBreakDraft(
    updater: (current: BreakPreferences) => BreakPreferences,
  ): void {
    setNotice(null);
    setDraftBreakPrefs((prev) => updater(prev ?? simulation.preferences));
  }

  function handleToggleActivity(id: BreakActivityId, checked: boolean): void {
    updateBreakDraft((current) => ({
      ...current,
      enabledActivities: {
        ...current.enabledActivities,
        [id]: checked,
      },
    }));
  }

  function handleSave(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setSavedGeneral(draftGeneral);
    if (draftBreakPrefs !== null) {
      focusSimulation.updatePreferences(draftBreakPrefs);
      setDraftBreakPrefs(null);
    }
    setNotice(
      "Preferences saved locally in this browser and applied to the Demo Simulation. Backend persistence awaits GET/PUT /api/preferences.",
    );
  }

  function handleReset(): void {
    setDraftGeneral(DEFAULT_GENERAL_PREFERENCES);
    setDraftBreakPrefs(DEFAULT_BREAK_PREFERENCES);
    setNotice(null);
  }

  return (
    <SettingsShell
      title="Preferences"
      subtitle="Configure break activities, reminder frequency, default session modes, and alert behavior."
      endpointNote="GET /api/preferences, PUT /api/preferences (Step 6 stubs)"
    >
      <form className="space-y-6" onSubmit={handleSave}>
        <section className="fm-card p-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-white">
                Break Preferences
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Choose which break activities FocusMirror recommends during Demo
                Simulation sessions. Disabled activities are never suggested.
              </p>
            </div>
            <span className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-200">
              Active in Demo · {enabledActivityCount} / {BREAK_ACTIVITIES.length}{" "}
              enabled
            </span>
          </div>

          <div className="mt-4 space-y-3">
            <ToggleRow
              id="pref-break-reminders"
              label="Enable break reminders"
              description="Show periodic break recommendations during active monitoring sessions."
              checked={effectiveBreakPrefs.breakRemindersEnabled}
              onChange={(checked) =>
                updateBreakDraft((current) => ({
                  ...current,
                  breakRemindersEnabled: checked,
                }))
              }
            />

            <div className="rounded-xl border border-white/[0.07] bg-background/70 px-4 py-3.5">
              <label
                htmlFor="pref-reminder-frequency"
                className="block text-sm font-medium text-white"
              >
                Preferred reminder frequency
              </label>
              <p className="mt-0.5 text-xs text-slate-400">
                Adjusts how often simulated sustained-decline break alerts
                appear.
              </p>
              <select
                id="pref-reminder-frequency"
                disabled={!effectiveBreakPrefs.breakRemindersEnabled}
                value={effectiveBreakPrefs.reminderFrequency}
                onChange={(event) =>
                  updateBreakDraft((current) => ({
                    ...current,
                    reminderFrequency: event.target.value as ReminderFrequency,
                  }))
                }
                className="mt-2.5 w-full max-w-xs rounded-xl border border-white/[0.1] bg-surface px-3.5 py-2 text-sm text-white outline-none transition focus:border-sky-400/70 focus:ring-2 focus:ring-sky-400/20 disabled:opacity-45"
              >
                <option value="frequent">Frequent (~4 minutes)</option>
                <option value="normal">Standard (~5 minutes)</option>
                <option value="relaxed">Relaxed (~6 minutes)</option>
              </select>
            </div>

            <div className="pt-1">
              <p className="mb-2.5 text-xs font-semibold uppercase tracking-[0.12em] text-slate-400">
                Enabled Break Activities
              </p>
              <div className="space-y-2.5">
                {BREAK_ACTIVITIES.map((activity) => (
                  <ToggleRow
                    key={activity.id}
                    id={`pref-activity-${activity.id}`}
                    label={`${activity.name} · ${activity.durationLabel}`}
                    description={activity.description}
                    checked={effectiveBreakPrefs.enabledActivities[activity.id]}
                    disabled={!effectiveBreakPrefs.breakRemindersEnabled}
                    onChange={(checked) =>
                      handleToggleActivity(activity.id, checked)
                    }
                  />
                ))}
              </div>
            </div>

            {effectiveBreakPrefs.breakRemindersEnabled &&
            enabledActivityCount === 0 ? (
              <p
                role="status"
                className="rounded-xl border border-amber-400/25 bg-amber-400/10 px-3.5 py-2.5 text-xs text-amber-200"
              >
                All break activities are currently disabled. Enable at least one
                activity to receive break recommendations.
              </p>
            ) : null}
          </div>
        </section>

        <section className="fm-card p-6">
          <h2 className="text-base font-semibold text-white">
            Session Preferences
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Default parameters applied when starting a new focus session.
          </p>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="pref-default-mode"
                className="block text-sm font-medium text-slate-200"
              >
                Default session mode
              </label>
              <select
                id="pref-default-mode"
                value={draftGeneral.defaultMode}
                onChange={(event) => {
                  setNotice(null);
                  setDraftGeneral((prev) => ({
                    ...prev,
                    defaultMode: event.target.value as SessionMode,
                  }));
                }}
                className="w-full rounded-xl border border-white/[0.1] bg-background px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-sky-400/70 focus:ring-2 focus:ring-sky-400/20"
              >
                {SESSION_MODES.map((m) => (
                  <option key={m} value={m}>
                    {SESSION_MODE_METADATA[m].label} ({m})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="pref-block-minutes"
                className="block text-sm font-medium text-slate-200"
              >
                Target focus block duration
              </label>
              <select
                id="pref-block-minutes"
                value={draftGeneral.targetBlockMinutes}
                onChange={(event) => {
                  setNotice(null);
                  setDraftGeneral((prev) => ({
                    ...prev,
                    targetBlockMinutes: Number(event.target.value),
                  }));
                }}
                className="w-full rounded-xl border border-white/[0.1] bg-background px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-sky-400/70 focus:ring-2 focus:ring-sky-400/20"
              >
                <option value={25}>25 minutes</option>
                <option value={45}>45 minutes</option>
                <option value={50}>50 minutes</option>
                <option value={90}>90 minutes</option>
              </select>
            </div>
          </div>
        </section>

        <section className="fm-card p-6">
          <h2 className="text-base font-semibold text-white">
            Monitoring &amp; Notifications
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Local monitoring behavior and alert display options.
          </p>

          <div className="mt-4 space-y-3">
            <ToggleRow
              id="pref-webrtc-prep"
              label="Prepare local WebRTC tracks when camera starts"
              description="Attaches local MediaStream tracks to RTCPeerConnection for upcoming DL/CV signaling."
              checked={draftGeneral.autoPrepareWebRtc}
              onChange={(checked) => {
                setNotice(null);
                setDraftGeneral((prev) => ({
                  ...prev,
                  autoPrepareWebRtc: checked,
                }));
              }}
            />

            <ToggleRow
              id="pref-focus-alerts"
              label="Show Focus Alert banners"
              description="Display threshold alerts in the Command Center when attention drops or fatigue rises."
              checked={draftGeneral.showFocusAlerts}
              onChange={(checked) => {
                setNotice(null);
                setDraftGeneral((prev) => ({
                  ...prev,
                  showFocusAlerts: checked,
                }));
              }}
            />

            <ToggleRow
              id="pref-quiet-meetings"
              label="Quiet prompts during Meeting mode"
              description="Suppress non-critical break nudges while a Meeting session is active."
              checked={draftGeneral.quietInMeetings}
              onChange={(checked) => {
                setNotice(null);
                setDraftGeneral((prev) => ({
                  ...prev,
                  quietInMeetings: checked,
                }));
              }}
            />
          </div>
        </section>

        {notice ? (
          <p
            role="status"
            className="rounded-xl border border-emerald-400/25 bg-emerald-400/10 px-4 py-3 text-xs text-emerald-200"
          >
            {notice}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={handleReset}
            className="rounded-xl border border-white/[0.12] bg-white/[0.04] px-4 py-2 text-sm font-medium text-slate-200 transition hover:bg-white/[0.08]"
          >
            Reset defaults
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
    </SettingsShell>
  );
}
