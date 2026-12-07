"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  formatDuration,
  formatPercentage,
} from "@/components/dashboard/dashboardData";
import { getJwt } from "@/lib/auth/jwt";
import { SESSION_MODE_METADATA } from "@/lib/session/demoSession";
import { focusSimulation } from "@/lib/simulation/focusSimulation";
import {
  formatUtcDate,
  type DemoSessionRecord,
} from "@/mocks/sessionHistory";
import {
  getSessionHistory,
  type SessionResponse,
} from "@/services/api/session";
import { SESSION_MODES, type SessionMode, type SessionStatus } from "@/types/api";

const PAGE_SIZE = 5;

function isSessionMode(value: string): value is SessionMode {
  return SESSION_MODES.some((mode) => mode === value);
}

function mapHistorySession(session: SessionResponse): DemoSessionRecord {
  if (!isSessionMode(session.mode)) {
    throw new Error(`Unsupported session mode in history response: ${session.mode}`);
  }

  const startTimestamp = Date.parse(session.startTime);
  if (!Number.isFinite(startTimestamp)) {
    throw new Error("Session history contains an invalid start time.");
  }

  return {
    id: session.sessionId,
    mode: session.mode,
    status: session.status,
    taskType: session.taskType ?? "Unspecified task",
    startTime: session.startTime,
    endTime: session.endTime,
    durationSeconds: session.durationSeconds ?? 0,
    averageAttention: session.averageAttention ?? 0,
    averageFatigue: session.averageFatigue ?? 0,
    averageDistraction: session.averageDistraction ?? 0,
    averageCognitiveLoad: session.averageCognitiveLoad ?? 0,
    totalInterventions: session.totalInterventions,
    acceptedInterventions: session.acceptedInterventions,
    daysAgo: Math.max(
      0,
      Math.floor((Date.now() - startTimestamp) / 86_400_000),
    ),
  };
}

export function HistoryView() {
  const simulation = useSyncExternalStore(
    focusSimulation.subscribe,
    focusSimulation.getSnapshot,
    focusSimulation.getServerSnapshot,
  );

  const [apiSessions, setApiSessions] = useState<DemoSessionRecord[] | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const allSessions = apiSessions ?? simulation.history;

  const [searchQuery, setSearchQuery] = useState("");
  const [modeFilter, setModeFilter] = useState<SessionMode | "ALL">("ALL");
  const [statusFilter, setStatusFilter] = useState<SessionStatus | "ALL">(
    "ALL",
  );
  const [page, setPage] = useState(1);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    allSessions[0]?.id ?? null,
  );
  const [isRefreshing, setIsRefreshing] = useState(false);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (refreshTimerRef.current !== null) {
        clearTimeout(refreshTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let isActive = true;

    const loadHistory = async () => {
      try {
        const jwt = getJwt();
        if (!jwt) {
          return;
        }

        const sessions = await getSessionHistory(jwt);
        const mappedSessions = sessions.map(mapHistorySession);
        if (isActive) {
          setApiSessions(mappedSessions);
          setSelectedSessionId(mappedSessions[0]?.id ?? null);
        }
      } catch (error) {
        if (isActive) {
          setLoadError(
            error instanceof Error
              ? error.message
              : "Unable to load session history.",
          );
        }
      } finally {
        if (isActive) {
          setIsLoading(false);
        }
      }
    };

    void loadHistory();
    return () => {
      isActive = false;
    };
  }, []);

  const selectedSession: DemoSessionRecord | null = useMemo(() => {
    if (!selectedSessionId) {
      return null;
    }
    return allSessions.find((s) => s.id === selectedSessionId) ?? null;
  }, [allSessions, selectedSessionId]);

  const filteredSessions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return allSessions.filter((session) => {
      if (modeFilter !== "ALL" && session.mode !== modeFilter) {
        return false;
      }

      if (statusFilter !== "ALL" && session.status !== statusFilter) {
        return false;
      }

      if (query) {
        const matchesId = session.id.toLowerCase().includes(query);
        const matchesTask = session.taskType.toLowerCase().includes(query);
        const matchesMode = session.mode.toLowerCase().includes(query);
        return matchesId || matchesTask || matchesMode;
      }

      return true;
    });
  }, [allSessions, modeFilter, searchQuery, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredSessions.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageSessions = filteredSessions.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  function handleResetFilters(): void {
    setSearchQuery("");
    setModeFilter("ALL");
    setStatusFilter("ALL");
    setPage(1);
  }

  function handleSimulatedRefresh(): void {
    setIsRefreshing(true);
    if (refreshTimerRef.current !== null) {
      clearTimeout(refreshTimerRef.current);
    }
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null;
      setIsRefreshing(false);
    }, 280);
  }

  if (isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="mx-auto flex w-full max-w-7xl flex-1 items-center justify-center px-4 py-16 sm:px-6 lg:px-8"
      >
        <p className="text-sm text-slate-300">Loading session history…</p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="fm-hero-panel flex flex-wrap items-end justify-between gap-4 p-6">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-400">
              Session Archive
            </p>
            <span className="rounded-full border border-amber-400/25 bg-amber-400/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-200">
              {apiSessions === null ? "Preview Data" : "Live Backend Data"}
            </span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            Session History
          </h1>
          <p className="max-w-2xl text-sm text-slate-400">
            Review past focus blocks and locally completed Preview Mode
            sessions. Signed-in users see records from the backend.
          </p>
        </div>

        <button
          type="button"
          onClick={handleSimulatedRefresh}
          disabled={isRefreshing}
          className="rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/[0.08] disabled:opacity-50"
        >
          {isRefreshing ? "Refreshing..." : "Refresh view"}
        </button>
      </header>

      {loadError ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-400/25 bg-rose-400/10 px-4 py-3 text-sm text-rose-100"
        >
          Could not load backend session history: {loadError} Showing Preview
          Mode data instead.
        </div>
      ) : null}

      <section className="fm-card p-4 sm:p-5">
        <div className="grid gap-3 md:grid-cols-[1fr_200px_160px]">
          <div>
            <label
              htmlFor="history-search"
              className="block text-xs font-medium text-slate-400"
            >
              Search sessions
            </label>
            <input
              id="history-search"
              type="search"
              value={searchQuery}
              onChange={(event) => {
                setSearchQuery(event.target.value);
                setPage(1);
              }}
              placeholder="Filter by task, mode, or session ID..."
              className="mt-1.5 w-full rounded-xl border border-white/[0.1] bg-background px-3.5 py-2 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-sky-400/70 focus:ring-2 focus:ring-sky-400/20"
            />
          </div>

          <div>
            <label
              htmlFor="history-mode-filter"
              className="block text-xs font-medium text-slate-400"
            >
              Session mode
            </label>
            <select
              id="history-mode-filter"
              value={modeFilter}
              onChange={(event) => {
                setModeFilter(event.target.value as SessionMode | "ALL");
                setPage(1);
              }}
              className="mt-1.5 w-full rounded-xl border border-white/[0.1] bg-background px-3 py-2 text-sm text-white outline-none transition focus:border-sky-400/70 focus:ring-2 focus:ring-sky-400/20"
            >
              <option value="ALL">All modes</option>
              {SESSION_MODES.map((m) => (
                <option key={m} value={m}>
                  {SESSION_MODE_METADATA[m].label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="history-status-filter"
              className="block text-xs font-medium text-slate-400"
            >
              Status
            </label>
            <select
              id="history-status-filter"
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value as SessionStatus | "ALL");
                setPage(1);
              }}
              className="mt-1.5 w-full rounded-xl border border-white/[0.1] bg-background px-3 py-2 text-sm text-white outline-none transition focus:border-sky-400/70 focus:ring-2 focus:ring-sky-400/20"
            >
              <option value="ALL">All statuses</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="ENDED">ENDED</option>
            </select>
          </div>
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <section className="fm-card overflow-hidden">
          {isRefreshing ? (
            <div className="space-y-3 p-5" aria-busy="true">
              {[1, 2, 3, 4].map((row) => (
                <div
                  key={row}
                  className="h-12 animate-pulse rounded-xl bg-white/[0.04]"
                />
              ))}
            </div>
          ) : pageSessions.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-medium text-slate-200">
                No sessions match your filters
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Adjust your search query, mode, or status filter to inspect
                other historical records.
              </p>
              <button
                type="button"
                onClick={handleResetFilters}
                className="mt-4 rounded-xl border border-white/[0.12] bg-white/[0.05] px-4 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/[0.1]"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/[0.08] bg-background/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="px-4 py-3">Date &amp; Start (UTC)</th>
                      <th className="px-4 py-3">Mode &amp; Task</th>
                      <th className="px-4 py-3">Duration</th>
                      <th className="px-4 py-3">Avg Attention</th>
                      <th className="px-4 py-3">Avg Fatigue</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {pageSessions.map((session) => {
                      const isSelected = selectedSession?.id === session.id;
                      const isRecordedLiveDemo =
                        session.id.startsWith("demo-sim-");
                      return (
                        <tr
                          key={session.id}
                          className={`transition ${
                            isSelected
                              ? "bg-sky-400/[0.08]"
                              : "hover:bg-white/[0.03]"
                          }`}
                        >
                          <td className="whitespace-nowrap px-4 py-3.5 font-mono text-xs tabular-nums text-slate-300">
                            {formatUtcDate(session.startTime)}
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-2">
                              <p className="font-medium text-white">
                                {SESSION_MODE_METADATA[session.mode].label}
                              </p>
                              {isRecordedLiveDemo ? (
                                <span className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-medium text-emerald-200">
                                  New Demo
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-0.5 max-w-[230px] truncate text-xs text-slate-400">
                              {session.taskType}
                            </p>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 font-mono text-xs tabular-nums text-slate-200">
                            {formatDuration(session.durationSeconds)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-semibold tabular-nums text-teal-300">
                                {formatPercentage(session.averageAttention)}
                              </span>
                              <div className="hidden h-1.5 w-14 overflow-hidden rounded-full bg-white/[0.08] sm:block">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-teal-400 to-cyan-300"
                                  style={{
                                    width: `${Math.round(session.averageAttention * 100)}%`,
                                  }}
                                />
                              </div>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5">
                            <span className="font-mono text-xs font-semibold tabular-nums text-violet-300">
                              {formatPercentage(session.averageFatigue)}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5">
                            <span className="rounded-full border border-white/[0.1] bg-background px-2.5 py-0.5 font-mono text-[10px] font-semibold text-slate-300">
                              {session.status}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedSessionId(session.id)}
                              className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                                isSelected
                                  ? "border-sky-400/40 bg-sky-400/15 text-sky-200"
                                  : "border-white/[0.1] bg-white/[0.04] text-slate-200 hover:bg-white/[0.1]"
                              }`}
                            >
                              {isSelected ? "Viewing" : "View"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] px-4 py-3 text-xs text-slate-400">
                <p>
                  Showing{" "}
                  <span className="font-mono font-semibold text-slate-200">
                    {(safePage - 1) * PAGE_SIZE + 1}–
                    {Math.min(safePage * PAGE_SIZE, filteredSessions.length)}
                  </span>{" "}
                  of{" "}
                  <span className="font-mono font-semibold text-slate-200">
                    {filteredSessions.length}
                  </span>{" "}
                    sessions
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-white/[0.1] bg-background px-2.5 py-1 font-medium text-slate-200 transition hover:bg-white/[0.06] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <span className="font-mono tabular-nums text-slate-300">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="rounded-lg border border-white/[0.1] bg-background px-2.5 py-1 font-medium text-slate-200 transition hover:bg-white/[0.06] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </section>

        <aside className="fm-card p-5 lg:sticky lg:top-20 lg:self-start">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-white">
              Session Details
            </h2>
            {selectedSession ? (
              <button
                type="button"
                onClick={() => setSelectedSessionId(null)}
                className="text-xs font-medium text-slate-400 transition hover:text-slate-200"
              >
                Clear
              </button>
            ) : null}
          </div>

          {!selectedSession ? (
            <p className="mt-4 rounded-xl border border-dashed border-white/[0.1] bg-background/70 px-4 py-8 text-center text-xs text-slate-500">
              Select any session row to inspect its cognitive summary and
              intervention record.
            </p>
          ) : (
            <div className="mt-4 space-y-4">
              <div className="rounded-xl border border-white/[0.07] bg-background/80 p-3.5">
                <p className="font-mono text-[11px] text-slate-400">
                  {selectedSession.id}
                </p>
                <p className="mt-1 text-sm font-semibold text-white">
                  {selectedSession.taskType}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  {SESSION_MODE_METADATA[selectedSession.mode].label} ·{" "}
                  {formatDuration(selectedSession.durationSeconds)}
                </p>
              </div>

              <dl className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl border border-white/[0.07] bg-background/70 p-3">
                  <dt className="text-slate-400">Avg Attention</dt>
                  <dd className="mt-1 font-mono text-base font-semibold text-sky-300">
                    {formatPercentage(selectedSession.averageAttention)}
                  </dd>
                </div>
                <div className="rounded-xl border border-white/[0.07] bg-background/70 p-3">
                  <dt className="text-slate-400">Avg Fatigue</dt>
                  <dd className="mt-1 font-mono text-base font-semibold text-amber-300">
                    {formatPercentage(selectedSession.averageFatigue)}
                  </dd>
                </div>
                <div className="rounded-xl border border-white/[0.07] bg-background/70 p-3">
                  <dt className="text-slate-400">Avg Distraction</dt>
                  <dd className="mt-1 font-mono text-base font-semibold text-rose-300">
                    {formatPercentage(selectedSession.averageDistraction)}
                  </dd>
                </div>
                <div className="rounded-xl border border-white/[0.07] bg-background/70 p-3">
                  <dt className="text-slate-400">Avg Cognitive Load</dt>
                  <dd className="mt-1 font-mono text-base font-semibold text-emerald-300">
                    {formatPercentage(selectedSession.averageCognitiveLoad)}
                  </dd>
                </div>
              </dl>

              <dl className="space-y-2 rounded-xl border border-white/[0.07] bg-background/70 p-3.5 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-400">Started</dt>
                  <dd className="font-mono text-slate-200">
                    {formatUtcDate(selectedSession.startTime)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-400">Ended</dt>
                  <dd className="font-mono text-slate-200">
                    {selectedSession.endTime
                      ? formatUtcDate(selectedSession.endTime)
                      : "In progress"}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-400">Interventions Accepted</dt>
                  <dd className="font-mono font-semibold text-slate-100">
                    {selectedSession.acceptedInterventions} /{" "}
                    {selectedSession.totalInterventions}
                  </dd>
                </div>
                {selectedSession.breakActivities &&
                selectedSession.breakActivities.length > 0 ? (
                  <div className="flex justify-between gap-2 pt-1">
                    <dt className="text-slate-400">Break Activities</dt>
                    <dd className="text-right font-medium text-emerald-200">
                      {selectedSession.breakActivities.join(", ")}
                    </dd>
                  </div>
                ) : null}
              </dl>

              <p className="text-[11px] leading-5 text-slate-500">
                Historical demo record stored locally in this browser. Not
                loaded from the backend.
              </p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
