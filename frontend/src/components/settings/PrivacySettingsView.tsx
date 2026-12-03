"use client";

import { useState } from "react";
import { SettingsShell } from "./SettingsShell";

export function PrivacySettingsView() {
  const [storeSessionSummaries, setStoreSessionSummaries] = useState(true);
  const [shareAnonymousBenchmarks, setShareAnonymousBenchmarks] =
    useState(false);
  const [settingsSavedNotice, setSettingsSavedNotice] = useState<string | null>(
    null,
  );

  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteConfirmationText, setDeleteConfirmationText] = useState("");
  const [deleteNotice, setDeleteNotice] = useState<string | null>(null);

  function handleSavePrivacy(): void {
    setSettingsSavedNotice(
      "Privacy toggle selections updated in local frontend state only. Backend enforcement awaits GET/PUT /api/privacy/settings.",
    );
  }

  function handleConfirmHistoryDelete(): void {
    if (deleteConfirmationText.trim().toUpperCase() !== "DELETE") {
      return;
    }

    setConfirmingDelete(false);
    setDeleteConfirmationText("");
    setDeleteNotice(
      "Confirmation flow completed in frontend demo mode only. No backend records were deleted because DELETE /api/privacy/history is still a backend stub.",
    );
  }

  return (
    <SettingsShell
      title="Privacy & Data Controls"
      subtitle="Understand how camera capture and cognitive telemetry are handled, and manage local privacy preferences."
      endpointNote="GET /api/privacy/settings, PUT /api/privacy/settings, DELETE /api/privacy/history (Step 6 stubs)"
    >
      <section className="fm-card p-6">
        <h2 className="text-base font-semibold text-white">
          Camera Permission &amp; On-Device Boundary
        </h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-white/[0.07] bg-background/70 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-300">
              Webcam Frames Stay Local
            </p>
            <p className="mt-1.5 text-xs leading-5 text-slate-400">
              Camera capture runs in your browser via{" "}
              <code className="font-mono text-slate-300">getUserMedia</code>{" "}
              only when you explicitly click Start Camera. Per FocusMirror
              architecture rules, raw webcam frames are never sent to the
              FastAPI backend or AI agent.
            </p>
          </div>

          <div className="rounded-xl border border-white/[0.07] bg-background/70 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-sky-300">
              Structured Telemetry Only
            </p>
            <p className="mt-1.5 text-xs leading-5 text-slate-400">
              The backend processes structured numeric scores (attention,
              fatigue, distraction, cognitive load in{" "}
              <code className="font-mono text-slate-300">[0.0, 1.0]</code>) in
              Redis for live state and MongoDB for session summaries and
              intervention outcomes.
            </p>
          </div>
        </div>
      </section>

      <section className="fm-card p-6">
        <h2 className="text-base font-semibold text-white">
          Privacy Controls (Frontend Demo State)
        </h2>
        <p className="mt-0.5 text-xs text-slate-400">
          These toggles preview the upcoming privacy controls and are not yet
          enforced by the backend.
        </p>

        <div className="mt-4 space-y-3">
          <div className="flex items-start justify-between gap-4 rounded-xl border border-white/[0.07] bg-background/70 px-4 py-3.5">
            <div>
              <label
                htmlFor="privacy-summaries"
                className="text-sm font-medium text-white"
              >
                Retain ended session summaries
              </label>
              <p className="mt-0.5 text-xs text-slate-400">
                Allow historical averages and intervention counts to appear in
                Session History and Analytics once connected.
              </p>
            </div>
            <button
              id="privacy-summaries"
              type="button"
              role="switch"
              aria-checked={storeSessionSummaries}
              onClick={() => {
                setStoreSessionSummaries((value) => !value);
                setSettingsSavedNotice(null);
              }}
              className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition ${
                storeSessionSummaries
                  ? "border-sky-400/50 bg-sky-500/30"
                  : "border-white/[0.15] bg-white/[0.06]"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full transition-transform ${
                  storeSessionSummaries
                    ? "translate-x-5.5 bg-sky-300"
                    : "translate-x-1 bg-slate-400"
                }`}
              />
            </button>
          </div>

          <div className="flex items-start justify-between gap-4 rounded-xl border border-white/[0.07] bg-background/70 px-4 py-3.5">
            <div>
              <label
                htmlFor="privacy-benchmarks"
                className="text-sm font-medium text-white"
              >
                Include anonymized telemetry in model calibration
              </label>
              <p className="mt-0.5 text-xs text-slate-400">
                Opt-in preference preview for aggregated non-identifiable focus
                thresholds.
              </p>
            </div>
            <button
              id="privacy-benchmarks"
              type="button"
              role="switch"
              aria-checked={shareAnonymousBenchmarks}
              onClick={() => {
                setShareAnonymousBenchmarks((value) => !value);
                setSettingsSavedNotice(null);
              }}
              className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition ${
                shareAnonymousBenchmarks
                  ? "border-sky-400/50 bg-sky-500/30"
                  : "border-white/[0.15] bg-white/[0.06]"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full transition-transform ${
                  shareAnonymousBenchmarks
                    ? "translate-x-5.5 bg-sky-300"
                    : "translate-x-1 bg-slate-400"
                }`}
              />
            </button>
          </div>
        </div>

        {settingsSavedNotice ? (
          <p
            role="status"
            className="mt-4 rounded-xl border border-emerald-400/25 bg-emerald-400/10 px-3.5 py-2.5 text-xs text-emerald-200"
          >
            {settingsSavedNotice}
          </p>
        ) : null}

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={handleSavePrivacy}
            className="fm-btn-primary rounded-xl px-4 py-2 text-sm"
          >
            Save locally
          </button>
        </div>
      </section>

      <section className="fm-card border-rose-400/30 bg-rose-500/[0.03] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-white">
              Delete Session History
            </h2>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-400">
              UI confirmation flow prepared for{" "}
              <code className="font-mono text-slate-300">
                DELETE /api/privacy/history
              </code>
              . Because that endpoint is currently a backend stub, confirming
              here does not delete server data.
            </p>
          </div>

          {!confirmingDelete ? (
            <button
              type="button"
              onClick={() => {
                setConfirmingDelete(true);
                setDeleteNotice(null);
              }}
              className="rounded-xl border border-rose-400/35 bg-rose-400/10 px-4 py-2 text-xs font-semibold text-rose-200 transition hover:border-rose-400/55 hover:bg-rose-400/20"
            >
              Request History Deletion
            </button>
          ) : null}
        </div>

        {confirmingDelete ? (
          <div
            role="alertdialog"
            aria-label="Confirm session history deletion preview"
            className="mt-4 space-y-3 rounded-xl border border-rose-400/30 bg-rose-400/[0.07] p-4"
          >
            <p className="text-xs font-medium text-rose-100">
              Type <code className="font-mono font-semibold">DELETE</code> below
              to test the confirmation flow. No backend deletion will occur
              until <code className="font-mono">DELETE /api/privacy/history</code>{" "}
              is implemented.
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="text"
                value={deleteConfirmationText}
                onChange={(event) =>
                  setDeleteConfirmationText(event.target.value)
                }
                placeholder="Type DELETE to confirm"
                aria-label="Type DELETE to confirm"
                className="w-56 rounded-xl border border-rose-400/30 bg-background px-3 py-2 text-xs text-white outline-none focus:border-rose-400"
              />
              <button
                type="button"
                disabled={
                  deleteConfirmationText.trim().toUpperCase() !== "DELETE"
                }
                onClick={handleConfirmHistoryDelete}
                className="rounded-xl bg-rose-500 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-45"
              >
                Confirm Preview
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmingDelete(false);
                  setDeleteConfirmationText("");
                }}
                className="rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/[0.08]"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : null}

        {deleteNotice ? (
          <p
            role="status"
            className="mt-4 rounded-xl border border-amber-400/25 bg-amber-400/10 px-3.5 py-2.5 text-xs leading-5 text-amber-100"
          >
            {deleteNotice}
          </p>
        ) : null}
      </section>
    </SettingsShell>
  );
}
