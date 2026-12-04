# FocusMirror — Complete Frontend Implementation & Handover Status

> **Owner:** Member 3 (Frontend, WebRTC & User Experience)
> **Authoritative Backend Contract Reference:** [`docs/Build_Log.md`](./Build_Log.md)
> **Source of Truth for This Document:** The actual current `frontend/` source code (reflecting the Aurora dark UI transformation, persistent `cameraStore.ts`, clean `/dashboard` Preview Mode routing, and 3-minute snooze behaviour).

---

## 1. Project Overview

**FocusMirror** is a real-time attention monitoring and cognitive-load management web application. It tracks four core cognitive signals—**Attention**, **Fatigue**, **Distraction**, and **Cognitive Load**—during focus sessions, surfaces timely alerts when sustained attention declines, recommends personalized break activities, and records session history and analytics.

### Frontend & Member 3 Responsibilities

Member 3 owns the browser application inside `frontend/`:
- **User Interface & Experience:** All routes, layouts, responsive design, accessibility, charts, forms, and visual design system.
- **Client-Side State & Demo Simulation:** Local JWT session state, protected live routing, and the independent frontend mock monitoring simulation (`focusSimulation.ts`) used for demonstrations without requiring a live ML model or backend.
- **API & WebSocket Client Integration:** Calling backend REST endpoints and managing the authenticated session WebSocket lifecycle (`PING`, backoff reconnection, runtime frame validation, and `INTERVENTION_RESPONSE`).
- **Browser Camera & Local WebRTC Setup:** Local webcam capture via `getUserMedia` and local `RTCPeerConnection` track attachment, adhering strictly to the architectural rule that raw webcam frames are never sent to the FastAPI backend or AI agent.

### How the Frontend Fits Into the FocusMirror Architecture

- **NGINX Reverse Proxy (port 80 per `Build_Log.md`):** Routes `/api/*` (REST) and `/ws/*` (WebSocket) to FastAPI.
- **Backend / AI Agent (Member 1):** Provides REST authentication, session lifecycle persistence (MongoDB + Redis live state), and real-time WebSocket events (`STATE_UPDATE`, `FOCUS_ALERT`, `INTERVENTION`, `AGENT_MESSAGE`, `SESSION_END`).
- **DL / CV Inference Pipeline (Member 2):** Produces structured numeric predictions `[0.0, 1.0]` for the backend and defines the future WebRTC signaling/media contract for `CameraMonitor`.
- **Analytics (Member 4 / Backend):** Supplies historical session summaries and `/api/focus/*` endpoints once implemented.

---

## 2. Technology Stack

Verified directly from `frontend/package.json` and the local runtime:

| Layer | Package / Tool | Exact Version | Why It Is Used |
| --- | --- | --- | --- |
| Framework | `next` | `16.4.6` | App Router, Turbopack builds, hybrid static/dynamic routing (`cacheComponents: true`, `partialPrefetching: true` in `next.config.ts`). |
| UI Runtime | `react`, `react-dom` | `19.3.0` | Component UI with `useSyncExternalStore` for hydration-safe browser state (local JWT, camera capability, simulation store). |
| Language | `typescript` | `^5` | Strict static typing (`strict: true`, `noEmit: true`, `allowImportingTsExtensions: true`, `@/*` → `./src/*`). |
| Styling | `tailwindcss`, `@tailwindcss/turbopack` | `4.3.3` | Utility-first styling paired with Aurora-inspired dark CSS design tokens and translucent surface primitives in `src/app/globals.css`. |
| Linting | `eslint`, `eslint-config-next` | `^9` / `16.4.6` | Flat config (`eslint.config.mjs`) with Next.js `core-web-vitals` and `typescript` rules. |
| Automated Testing | Node.js built-in `node:test` | Node `v24.7.0` | Native TypeScript unit tests (`npm test`) with zero third-party test-runner dependencies. |
| Package Manager | `npm` | `11.5.1` | Manages `package-lock.json` and workspace scripts. |
| Type Definitions | `@types/node`, `@types/react`, `@types/react-dom` | `^20`, `^19`, `^19` | TypeScript ambient types (devDependencies). |

**Zero extra UI/charting/HTTP/WebSocket libraries are installed:**
- Charts are custom inline SVGs (`MetricTrendChart.tsx`) with gradients, reference lines, UTC time axes, and hover tooltips.
- Icons are lightweight inline SVGs.
- REST uses native `fetch`; WebSockets use native browser `WebSocket`; Camera/WebRTC use native `navigator.mediaDevices.getUserMedia` and `RTCPeerConnection`.

---

## 3. Frontend Folder Structure

```text
frontend/
├── .env.local.example                  # Committed template documenting all 8 NEXT_PUBLIC_* variables
├── eslint.config.mjs                   # ESLint 9 flat config
├── next.config.ts                      # Next.js 16 + Turbopack + Tailwind CSS loader config
├── package.json                        # Scripts: dev, build, start, lint, test
├── tsconfig.json                       # Strict TypeScript compiler config
└── src/
    ├── app/                            # Next.js App Router pages, root layout & global CSS
    │   ├── globals.css                 # Aurora dark palette, glassmorphic surfaces & metric tokens
    │   ├── layout.tsx                  # Root HTML shell + sticky AppHeader
    │   ├── page.tsx                    # Landing page (/)
    │   ├── login/page.tsx              # Sign-in route (/login?reason=&redirect=)
    │   ├── register/page.tsx           # Registration route (/register)
    │   ├── dashboard/page.tsx          # Command Center route (/dashboard?mode=&sessionId=)
    │   ├── history/page.tsx            # Session History route (/history)
    │   ├── analytics/page.tsx          # Focus Analytics route (/analytics)
    │   └── settings/
    │       ├── profile/page.tsx        # Profile settings (/settings/profile)
    │       ├── preferences/page.tsx    # Preferences & Break Preferences (/settings/preferences)
    │       └── privacy/page.tsx        # Privacy & Data Controls (/settings/privacy)
    ├── components/
    │   ├── layout/AppHeader.tsx        # Sticky global header, segmented nav, mobile menu & Sign out
    │   ├── auth/                       # AuthShell, AuthFields, LoginForm, RegisterForm
    │   ├── dashboard/                  # Command Center panels, KPI cards, SVG charts, CameraMonitor
    │   ├── history/HistoryView.tsx     # Searchable, filterable, paginated history table + details
    │   ├── analytics/AnalyticsView.tsx # Date-range KPIs, 4 trend charts & mode breakdown
    │   └── settings/                   # SettingsShell, Profile, Preferences & Privacy views
    ├── hooks/
    │   ├── useAuthState.ts             # Hydration-safe local JWT status & logout hook
    │   └── useDashboardRealtime.ts     # Live WebSocket reducer, mode resolver & intervention sender
    ├── lib/
    │   ├── auth/jwt.ts                 # JWT regex finder, local exp inspection & localStorage helpers
    │   ├── camera/cameraStore.ts       # Persistent MediaStream & local RTCPeerConnection singleton store
    │   ├── session/demoSession.ts      # SessionMode display metadata & pure session state reducer
    │   └── simulation/focusSimulation.ts # Dedicated frontend-only mock monitoring simulation engine
    ├── mocks/
    │   ├── index.ts                    # MOCKS_ENABLED flag and mock barrel exports
    │   ├── liveState.ts                # Static sample LiveSessionState snapshots
    │   ├── wsEvents.ts                 # Typed mock WebSocket server frames
    │   └── sessionHistory.ts           # 10 seeded realistic historical demo session records
    ├── services/
    │   ├── api/client.ts               # JSON fetch wrapper, ApiError & offline network handling
    │   ├── api/auth.ts                 # POST /api/auth/login & POST /api/auth/register
    │   └── ws/sessionSocketClient.ts   # WebSocket client (PING, exponential backoff, frame guards)
    ├── types/
    │   ├── api.ts                      # REST contracts & PendingContract<TName> markers
    │   └── ws.ts                       # WebSocket protocol types from Build_Log.md
    └── __tests__/
        ├── auth.test.ts                # JWT validation, local exp inspection & storage tests
        ├── websocket.test.ts           # WS URL, frame guards, backoff & intervention send tests
        ├── sessionAndDashboard.test.ts # Session state machine & dashboard selector tests
        └── simulation.test.ts          # 5-minute demo flow, break rotation, 3-minute snooze, recovery & history tests
```

---

## 4. Application Routes and Pages

| Route | Rendering | Purpose | Important Components | Implemented Functionality | Data Source | Remaining Limitations |
| --- | --- | --- | --- | --- | --- | --- |
| `/` | Static (`○`) | Product overview & entry point | `Home` (`app/page.tsx`) | Hero banner, 3-step workflow overview, 2×2 capability cards, CTAs to Preview (`/dashboard`), Live (`/dashboard?mode=live`), and Register | Static copy | None |
| `/login` | Dynamic (`ƒ`) | Account sign-in | `AuthShell`, `LoginForm`, `AuthFields` | Email/password validation, `POST /api/auth/login`, JWT extraction & storage, offline alert, redirect/reason notices | Live REST (`POST /api/auth/login`) | Not tested end-to-end against running backend; `UserLogin`/`TokenResponse` schemas pending |
| `/register` | Static (`○`) | Account registration | `AuthShell`, `RegisterForm`, `AuthFields` | Name/email/password/confirm validation, `POST /api/auth/register`, offline alert, link to `/login` | Live REST (`POST /api/auth/register`) | Not tested end-to-end against running backend; `UserCreate`/`UserResponse` schemas pending |
| `/dashboard` | Dynamic (`ƒ`) | Focus Session Command Center | `DashboardShell`, `DashboardSidebar`, `ConnectionStatusCard`, `SessionManagerCard`, `MetricCard`, `CameraMonitor`, `InterventionNotification`, `FocusAlertPanel`, `SessionOverview`, `MetricTrendChart`, `StreamEventFeed` | Default public **Preview Mode** (`/dashboard`, camera-triggered 5-min simulation) & local-JWT-protected Live WebSocket mode (`/dashboard?mode=live&sessionId=...`) | Preview: `focusSimulation.ts` + `localStorage`; Live: WebSocket | Live session REST start/end/current not wired; requires `?sessionId=` in URL for live mode |
| `/history` | Static (`○`) | Past session archive | `HistoryView` | Search, mode/status filters, pagination, Attention mini bars, detail inspector with accepted break activities | Local `focusSimulation.history` (completed demos + 10 baseline records) | Not connected to `GET /api/session/history` or `GET /api/session/{id}` |
| `/analytics` | Static (`○`) | Multi-session cognitive trends | `AnalyticsView`, `MetricTrendChart` | Date-range filter (`7d`, `14d`, `all`), 6 KPI cards, 4 chronological trend charts, per-mode performance breakdown | Local `focusSimulation.history` | Not connected to `/api/focus/*` or `GET /api/session/history` |
| `/settings/profile` | Static (`○`) | User profile editor | `SettingsShell`, `ProfileSettingsView` | Editable name/email/role/timezone with validation, Save/Cancel, local token status badge | Component React state only | Not connected to `GET /api/auth/me` or `GET/PUT /api/user/profile` (Step 6 stubs) |
| `/settings/preferences` | Static (`○`) | Break & session preferences | `SettingsShell`, `PreferencesSettingsView` | Break reminders toggle, frequency (`4m/5m/6m`), 5 break activity toggles (persisted locally & respected by simulation), general session toggles | Break Preferences: `localStorage`; General preferences: React state | Not connected to `GET/PUT /api/preferences` (Step 6 stubs) |
| `/settings/privacy` | Static (`○`) | Privacy info & data controls | `SettingsShell`, `PrivacySettingsView` | On-device camera/telemetry explanation, local privacy toggles, `"DELETE"` typed history-deletion confirmation preview | Component React state only | Not enforced by backend; `GET/PUT /api/privacy/settings` and `DELETE /api/privacy/history` are Step 6 stubs |

---

## 5. Authentication Implementation

- **Registration (`RegisterForm.tsx` → `src/services/api/auth.ts`):** Validates non-empty name, email format, password length `>= 8`, and password confirmation match. Sends `POST /api/auth/register` using statically referenced `NEXT_PUBLIC_AUTH_REGISTER_*` field names (`name`, `email`, `password` in `.env.local.example`). Does not auto-login.
- **Login (`LoginForm.tsx` → `src/services/api/auth.ts`):** Validates email and password, sends `POST /api/auth/login` using static `NEXT_PUBLIC_AUTH_LOGIN_*` field names (`email`, `password`).
- **JWT Extraction & Storage (`src/lib/auth/jwt.ts`):** Because `Build_Log.md` names `TokenResponse` without documenting the exact token property key, `findJwtInUnknownPayload()` scans top-level string values for a 3-segment JWT (`/^[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+$/`), stores it in `window.localStorage` under `focusmirror.jwt`, and dispatches a `focusmirror:auth-change` event.
- **Hydration-Safe Auth State (`src/hooks/useAuthState.ts`):** Uses `useSyncExternalStore` subscribed to `storage` and `focusmirror:auth-change`. Evaluates local token presence, 3-segment format, and optional numeric `exp` claim (`"checking" | "authenticated" | "expired" | "unauthenticated"`). **Important:** This is strictly client-side inspection—it does **not** verify cryptographic signatures or authenticate with the backend (`GET /api/auth/me` is not yet integrated).
- **Logout:** **Sign out** in `AppHeader.tsx` calls `cameraStore.stopCamera()` and `auth.logout()` → `clearJwt()`, releasing any active local camera stream, removing `focusmirror.jwt` from `localStorage`, and routing to `/login?reason=signed_out`. No backend logout endpoint exists in `Build_Log.md`.
- **Protected Live Mode vs Public Preview Mode (`DashboardShell.tsx`, `resolveDashboardMode`):**
  - `/dashboard` (clean default URL without `?mode=mock`) opens public **Preview Mode** without requiring a JWT. Legacy `?mode=mock` URLs remain supported.
  - `/dashboard?mode=live` (and `/dashboard?mode=live&sessionId=...`) requires `auth.status === "authenticated"`. Unauthenticated or locally expired users are redirected to `/login?reason=auth_required|session_expired&redirect=...`. Refreshing the page preserves the selected mode via the URL.
- **Offline & HTTP Error Handling (`src/services/api/client.ts`):** Maps `401`, `403`, `409`, `422`, and `5xx` to user-readable `ApiError` messages. Catches `fetch()` network rejections (preserving `AbortError`) and throws `ApiError(0, ..., null, true)` so the auth forms show a clear amber "Backend unavailable" banner instead of raw `"Failed to fetch"`.
- **End-to-End Status:** Neither `POST /api/auth/register` nor `POST /api/auth/login` has been tested end-to-end against a running backend during frontend development.

---

## 6. Dashboard Implementation

All sections live under `frontend/src/components/dashboard/` and are composed by `DashboardShell.tsx`:

| Section | Component | What It Displays |
| --- | --- | --- |
| Command Banner & Monitoring Summary | `DashboardShell.tsx` | Subtle mode badge (`Preview Mode` vs `Live Session`), Cognitive State summary, Active Alerts count, and Next Step prompt. |
| Monitoring Controls Sidebar | `DashboardSidebar.tsx` | Preview (`/dashboard`) / Live (`/dashboard?mode=live`) mode switcher, on-page section anchors (`#overview`, `#session`, `#monitor`, `#trends`, `#events`), and current monitoring state summary. |
| Connection / Source Status | `ConnectionStatusCard.tsx` | Stream or simulation status pill, live **Retry connection** button, and collapsible `Technical details` (Session ID, transport keepalive/backoff, malformed frame count). |
| Session Management | `SessionManagerCard.tsx` | Focus Mode selector (all 6 `Build_Log.md` modes), `5-min demo` vs `Fast (1m)` cadence switcher (Preview Mode), elapsed duration, session ID, and saved-session notice. In Live mode, shows query `sessionId` and pending REST contract note. |
| Four Cognitive Metric Cards | `MetricCard.tsx` | Distinct Aurora-tinted surfaces: Attention (turquoise/teal), Fatigue (electric violet/lavender), Distraction (coral/rose), Cognitive Load (electric indigo/cyan): current percentage, plain-English description, status badge (`IMPROVING/DECLINING/STABLE` or `LOW/MODERATE/ELEVATED/HIGH`), trend delta, gradient progress bar, and UTC last-updated timestamp. |
| Camera Monitor | `CameraMonitor.tsx` | Local `<video>` preview backed by persistent `cameraStore.ts` (survives internal route navigation) with explicit states (`Camera inactive`, `Requesting permission`, `Camera active`, `Permission denied`, `Camera stopped`, `Camera unavailable`), Start/Stop controls, and Local WebRTC Prep status. |
| Break & Recovery Coach | `InterventionNotification.tsx` | Active break recommendation (activity name, duration, reason, friendly description) with **Take Break** (`ACCEPTED`), **Snooze** (`SNOOZED`), and **Dismiss** (`DISMISSED`); switches to **Break In Progress** card with **Resume Monitoring** in Preview Mode. |
| Focus Alerts | `FocusAlertPanel.tsx` | Severity-coded (`HIGH`, `MEDIUM`, `LOW`) alerts with readable explanation, safe key-value payload chips, UTC timestamp, and Dismiss button. |
| Session Overview | `SessionOverview.tsx` | Unified horizontal metrics strip showing Status (`Active`, `On Break`, `Ended`, `Inactive`), Session Duration, Low Attention Window, Samples Recorded, and Last Updated (UTC). |
| Cognitive Trend Charts | `MetricTrendChart.tsx` | Four inline SVG area+line charts (up to 24 samples) with `0%/50%/100%` scale, dashed reference lines, UTC start/end x-axis labels, and hover tooltips. |
| Activity & Event Timeline | `StreamEventFeed.tsx` | Reverse-chronological log (up to 12 events) with readable badges (`Break Suggestion`, `Focus Alert`, `Coach`, `Session Ended`, `Connected`, `Session`), plain descriptions, subtle technical tags, and UTC timestamps. |

---

## 7. Mock Simulation Implementation

Implemented entirely in a single self-contained file: **`frontend/src/lib/simulation/focusSimulation.ts`**.

> **Disclaimer:** All metrics, focus alerts, and break recommendations in Demo mode are **simulated mock data**. They are **not** AI/ML predictions and do **not** analyze or transmit camera frames.

- **Camera-Triggered Lifecycle:**
  - `CameraMonitor` invokes `focusSimulation.startMonitoring()` **only after** `cameraStore.startCamera()` (`navigator.mediaDevices.getUserMedia({ video: true, audio: false })`) succeeds. If permission is denied or device startup fails, the simulation does **not** start.
  - Internal route navigation (e.g., `/dashboard` → `/history` → `/analytics` → `/settings/*` → `/dashboard`) keeps both the camera stream (`cameraStore.ts`) and active monitoring session running seamlessly.
  - Explicitly stopping the camera (or signing out) invokes `focusSimulation.stopMonitoring()`, clearing all timers (`elapsedTimer`, `metricTimer`, `snoozeTimer`), finalizing the session averages, and saving the record to `localStorage` (`focusmirror.demo.sessionHistory.v1`, deduplicated by `sessionId`).
- **Timing Profiles:**
  - **Default (`NORMAL_TIMING_CONFIG` — 5-minute demo):** Metrics update every **25 seconds** (`metricUpdateIntervalMs: 25_000`); first break target is **300 seconds (5 minutes)** of continuous monitoring (`breakTargetMonitoringSeconds: 300`, scaled by reminder frequency: `frequent: 240s`, `normal: 300s`, `relaxed: 360s`); snooze delay is **3 minutes (`180,000 ms`)**.
  - **Optional Fast Demo (`FAST_DEMO_TIMING_CONFIG`):** Metrics every **10 seconds**, break target **60 seconds**, snooze **25 seconds** (selectable in `SessionManagerCard`, with Normal as default).
- **Dynamic Correlated Metrics (`computeNextMetrics`):**
  - Starts at a focused mode-specific baseline (e.g., `DEEP_WORK`: Attention `82%`, Fatigue `22%`, Distraction `14%`, Cognitive Load `54%`, `Low Attention Window: 0s`).
  - Over ~12 ticks (5 minutes at 25s/tick), Attention declines gradually (`-3.6%` drift + subtle wave), Fatigue rises steadily (`+3.8%` + wave), Distraction rises inversely with periodic fluctuation, and Cognitive Load shifts with workload and fatigue—all bounded within `[0.0, 1.0]`.
  - When Attention drops below `56%`, `lowAttentionDuration` increments by the tick step (`25s`), producing a realistic Low Attention Window (`~2m`) before the 5-minute alert.
- **Metric-Driven Alerts & Break Recommendations (`shouldTriggerMetricBasedBreak`):**
  - Alerts never fire blindly on wall-clock time while attention is still high. A `SUSTAINED_DROP` alert + break recommendation triggers only when continuous monitoring time reaches the target (~5 min) **and** simulated Attention is `<= 54%` with `lowAttentionDuration >= 50s`.
  - The alert cites the exact current simulated Attention, Fatigue, and Low Attention Window values matching the metric cards.
  - `HIGH_FATIGUE` triggers when simulated Fatigue crosses `>= 65%`.
- **Five Rotating Break Activities (`BREAK_ACTIVITIES`):**
  1. **Short Walk** (`5 minutes`, `SHORT_WALK`)
  2. **Coffee Break** (`5–10 minutes`, `COFFEE_BREAK`)
  3. **Meditation** (`5 minutes`, `BREATHING`)
  4. **Read a Book** (`10 minutes`, `NOTIFICATION`)
  5. **Play a Musical Instrument** (`10 minutes`, `NOTIFICATION`)
  - Rotates across enabled activities from Break Preferences (`localStorage` key `focusmirror.demo.breakPreferences.v1`) without repeating consecutively when 2+ activities are enabled.
- **Break Responses & Recovery:**
  - **Take Break (`ACCEPTED`):** Pauses `elapsedSeconds` and `metricTimer`, enters `on_break` state while preserving the active `sessionId`, releases/turns off the camera via `cameraStore.stopCamera()`, records the accepted activity name, and displays **Resume Monitoring**.
  - **Resume Monitoring:** Restarts the camera via `cameraStore.startCamera()`, resets the break timer, sets `recoveryTicksRemaining = 4`, immediately applies one recovery tick (`Attention +8–9%`, `Fatigue -7.5%`, `Distraction -4.5%`, `IMPROVING`), and continues the exact same session.
  - **Snooze (`SNOOZED`):** Closes the current suggestion while keeping the camera, monitoring, and session active; clears any previously scheduled `snoozeTimer` (preventing duplicate timers) and re-triggers the exact same suggestion after **3 minutes (`180,000 ms`)** if monitoring continues.
  - **Dismiss (`DISMISSED`):** Closes the suggestion and resets the continuous break timer without stopping monitoring or the camera.

---

## 8. Camera and WebRTC Implementation

Implemented in `frontend/src/lib/camera/cameraStore.ts` and `frontend/src/components/dashboard/CameraMonitor.tsx`.

### Implemented
- **Persistent camera store (`cameraStore.ts`):** Singleton store subscribed via `useSyncExternalStore` that owns the active `MediaStream` and local `RTCPeerConnection` outside React component lifecycle, keeping the camera active across internal route navigation (`/dashboard` ↔ `/history` ↔ `/analytics` ↔ `/settings/*`) and reattaching the stream to `<video>` when returning to `/dashboard`.
- **Hydration-safe capability check:** `useSyncExternalStore` checks `navigator.mediaDevices?.getUserMedia` without SSR mismatch or `suppressHydrationWarning`.
- **Local camera preview:** Calls `navigator.mediaDevices.getUserMedia({ video: true, audio: false })` and binds the `MediaStream` to `<video ref={videoRef} autoPlay muted playsInline />`.
- **Permission & error handling:** Distinguishes `NotAllowedError` / `SecurityError` (`denied`), `NotFoundError`, `NotReadableError`, unsupported browser contexts, and generic errors.
- **Local `RTCPeerConnection` track prep:** When `RTCPeerConnection` is available, creates a local `RTCPeerConnection`, attaches all stream tracks via `connection.addTrack(track, stream)`, and reports `"Local tracks ready (no remote stream)"`.
- **Explicit cleanup:** Stops every `MediaStreamTrack`, clears the `<video>` `srcObject`, and closes the local `RTCPeerConnection` when the user clicks **Stop Camera**, clicks **Take Break** (restarted on **Resume Monitoring**), or signs out (`AppHeader.tsx`). Unmounting `CameraMonitor` during internal navigation only detaches the `<video>` element without stopping the camera.

### Not Yet Implemented (Pending Member 2 Coordination)
- **SDP Offer / Answer Exchange:** Not implemented (`createOffer`, `setLocalDescription`, `setRemoteDescription` absent).
- **ICE Candidate Exchange & STUN/TURN Config:** Not implemented.
- **Signaling Transport:** No signaling endpoint or protocol exists yet.
- **Remote Video / Data Transport:** No media leaves the browser; per `Build_Log.md`, raw frames never touch the FastAPI backend or AI agent.

---

## 9. API Integration Reference

All endpoints verified against `docs/Build_Log.md` and `grep` across `frontend/src/`.

### A. Integrated in Frontend Code (Not Yet Tested End-to-End Against Running Backend)

| Method | Endpoint | Purpose | Auth | Frontend Status | Frontend File | Pending Requirements / Gaps |
| --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/auth/register` | Create user account (`409` if email exists) | No | **Partially Implemented** (wired in code; not E2E tested) | `src/services/api/auth.ts`, `RegisterForm.tsx` | Confirm `UserCreate` & `UserResponse` JSON schemas (`PendingContract`); verify against live backend |
| `POST` | `/api/auth/login` | Authenticate user, return JWT + user (`401` invalid) | No | **Partially Implemented** (wired in code; not E2E tested) | `src/services/api/auth.ts`, `LoginForm.tsx` | Confirm `UserLogin` & `TokenResponse` JSON schemas (`PendingContract`); verify against live backend |

### B. Live on Backend (`Build_Log.md`) — Not Yet Integrated in Frontend

| Method | Endpoint | Purpose | Auth | Frontend Status | Relevant Frontend File / Target | Pending Requirements / Gaps |
| --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/auth/me` | Return current user from JWT (`401` invalid/expired) | Bearer JWT | **Not Integrated** (typed as `PendingContract<"AuthMeResponse">`) | `src/types/api.ts`, `useAuthState.ts`, `ProfileSettingsView.tsx` | Confirm response schema from Member 1 |
| `POST` | `/api/session/start` | Start focus session (`{ "mode": SessionMode }`, `409` if active) | Bearer JWT | **Not Integrated** (request body typed; `SessionResponse` pending) | `src/types/api.ts`, `SessionManagerCard.tsx` | Confirm `SessionResponse` (especially session ID key name) |
| `POST` | `/api/session/end/{id}` | End active session & write summary (`403` wrong user) | Bearer JWT | **Not Integrated** (path typed) | `src/types/api.ts`, `SessionManagerCard.tsx` | Confirm `SessionResponse` |
| `GET` | `/api/session/current` | Fetch active session merged with Redis live state | Bearer JWT | **Not Integrated** (path typed) | `src/types/api.ts`, `DashboardShell.tsx` | Confirm `SessionResponse` |
| `GET` | `/api/session/history` | List past sessions (newest first) | Bearer JWT | **Not Integrated** (demo UI uses `focusSimulation.history`) | `HistoryView.tsx`, `AnalyticsView.tsx` | Confirm HTTP response wrapper & field names |
| `GET` | `/api/session/{id}` | Fetch specific session by ID | Bearer JWT | **Not Integrated** (demo details panel in `HistoryView.tsx`) | `HistoryView.tsx` | Confirm response schema |
| `POST` | `/api/dl/prediction` | Submit DL inference prediction (`[0.0, 1.0]`) | Bearer JWT | **Not Integrated** (DL/CV backend endpoint, not a frontend call) | N/A | Owned by Member 2 → Member 1 |
| `GET` | `/api/dl/mock` | Generate one mock DL prediction | Bearer JWT | **Not Integrated** | N/A | Frontend uses local `focusSimulation.ts` |
| `GET` | `/api/dl/mock/stream` | Generate mock DL session stream | Bearer JWT | **Not Integrated** (not consumed anywhere in `frontend/src/`) | N/A | Optional dev utility |
| `GET` | `/health` | Backend health check | No | **Not Integrated** | N/A | Optional connectivity check |

### C. Backend Stubs in `Build_Log.md` (Step 6) — Not Yet Integrated

| Method | Endpoint | Purpose (`Build_Log.md`) | Auth | Frontend Status | Target Frontend UI | Pending Requirements |
| --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/focus/current` | Stub listed in `Build_Log.md` (undocumented) | Bearer JWT | **Not Integrated** | `DashboardShell.tsx` | Backend implementation & schema |
| `GET` | `/api/focus/history` | Stub listed in `Build_Log.md` (undocumented) | Bearer JWT | **Not Integrated** | `AnalyticsView.tsx` | Backend implementation & schema |
| `GET` | `/api/focus/fingerprint` | Stub listed in `Build_Log.md` (undocumented) | Bearer JWT | **Not Integrated** | `AnalyticsView.tsx` | Backend implementation & schema |
| `GET`, `PUT` | `/api/user/profile` | Stub listed in `Build_Log.md` (undocumented) | Bearer JWT | **Not Integrated** (local React state UI ready) | `ProfileSettingsView.tsx` | Backend implementation & schema |
| `GET`, `PUT` | `/api/preferences` | Stub listed in `Build_Log.md` (undocumented) | Bearer JWT | **Not Integrated** (local Break Preferences UI ready) | `PreferencesSettingsView.tsx` | Backend implementation & schema |
| `GET`, `PUT` | `/api/privacy/settings` | Stub listed in `Build_Log.md` (undocumented) | Bearer JWT | **Not Integrated** (local toggles UI ready) | `PrivacySettingsView.tsx` | Backend implementation & schema |
| `DELETE` | `/api/privacy/history` | Stub listed in `Build_Log.md` (undocumented) | Bearer JWT | **Not Integrated** (local `"DELETE"` preview ready) | `PrivacySettingsView.tsx` | Backend implementation & schema |

---

## 10. WebSocket Integration

Implemented in `frontend/src/services/ws/sessionSocketClient.ts`, typed in `src/types/ws.ts`, and consumed by `src/hooks/useDashboardRealtime.ts` (strictly for Live Session mode):

- **URL & Auth:** `{NEXT_PUBLIC_WS_BASE_URL}/ws/session/{encodeURIComponent(sessionId)}?token={encodeURIComponent(jwt)}` (defaults to `ws://localhost`).
- **Keepalive:** Sends `{ "type": "PING" }` every `25_000ms` while connected (`startPingTimer()`).
- **Reconnection:** Bounded exponential backoff (`1s → 2s → 4s → 8s → 16s`, max `5` attempts) with `"reconnecting"` status and `(attempt/maxAttempts)` counter, stopping cleanly with `"error"` status and manual **Retry connection** button.
- **Cleanup:** `disconnect()` sets `wasClosedByClient = true`, clears `pingTimer` and `reconnectTimer`, detaches all socket handlers, and closes the socket. Called automatically in `useDashboardRealtime`'s `useEffect` cleanup.
- **Malformed Frames:** Invalid JSON or unrecognized shapes increment `malformedMessageCount` without throwing.

### Server → Frontend Events

| Event `type` | Parsed by Runtime Guard? | Handled in UI? | Details & Contract Gaps |
| --- | --- | --- | --- |
| `CONNECTED` | Yes | Yes | Appended to `StreamEventFeed`. |
| `STATE_UPDATE` | Yes (`attention`, `fatigue` required finite numbers) | Yes | Merges optional `LiveSessionState` fields safely into rolling 24-point `series`. Full field list elided as `...` in `Build_Log.md`. |
| `FOCUS_ALERT` | Yes (`alertType`, `severity`, `payload` present) | Yes | Pushed to `FocusAlertPanel` (up to 5 active, dismissible) and logged to `StreamEventFeed`. `payload` stays `unknown` (schema unconfirmed). |
| `INTERVENTION` | Yes (`interventionId`, `recommendation.type/duration/reason?`) | Yes | Updates `InterventionNotification` and logs to `StreamEventFeed`. Duration unit not explicitly stated in WS section of `Build_Log.md`. |
| `AGENT_MESSAGE` | Yes (`content: string`) | Yes | Appended to `StreamEventFeed`. |
| `SESSION_END` | Yes (`"summary" in value`) | Partial | Sets `sessionStatus` to `"ENDED"` and logs event; `summary` is `unknown` and not rendered yet. |
| `PONG` | Yes | Parsed only | Accepted as keepalive acknowledgement; no UI state change. |

### Frontend → Backend Events

- `INTERVENTION_RESPONSE`: `{ "type": "INTERVENTION_RESPONSE", "payload": { "interventionId": "...", "response": "ACCEPTED" | "DISMISSED" | "SNOOZED" } }` — sent via `sendInterventionResponse()`.
- `PING`: `{ "type": "PING" }` — sent automatically every 25s while open.

---

## 11. History and Analytics

- **Data Flow:** Both `HistoryView.tsx` (`/history`) and `AnalyticsView.tsx` (`/analytics`) subscribe to `focusSimulation.history` via `useSyncExternalStore`.
- **Merging & Deduplication:** `mergeDemoSessionHistory()` prepends locally completed Demo Simulation sessions (`localStorage` key `focusmirror.demo.sessionHistory.v1`, including accepted `breakActivities`) onto the 10 seeded realistic baseline sessions (`src/mocks/sessionHistory.ts`), deduplicating by `id` so page reloads never create duplicate rows.
- **Analytics Computation:** Dynamically computes Average Attention, Average Fatigue, Average Distraction, Average Cognitive Load, Total Monitoring Duration, Session Count, Break Acceptance Rate, 4 chronological trend charts (with UTC timestamps and hover tooltips), and per-`SessionMode` performance bars across selectable windows (`Last 7 days`, `Last 14 days`, `All demo sessions`).
- **Clear Labeling:** Both pages display **Historical Demo Data** badges and explicitly note that data is local until `GET /api/session/history`, `GET /api/session/{id}`, and `/api/focus/*` are connected.

---

## 12. Preferences, Profile, and Privacy

| Page | Controls Available | Current Persistence | Pending Backend APIs | Limitations |
| --- | --- | --- | --- | --- |
| **Profile** (`/settings/profile`) | Full name, email, work focus/role, display timezone, Save/Cancel, local JWT status badge | Local React state only (resets on reload) | `GET /api/auth/me`, `GET/PUT /api/user/profile` | Displays sample placeholder identity (`Alex Morgan (Sample User)`) |
| **Preferences** (`/settings/preferences`) | **Break Preferences:** enable/disable reminders, frequency (`4m/5m/6m`), 5 activity toggles. **Session & Monitoring:** default mode, target block duration, WebRTC prep, focus alerts, quiet in meetings. | Break Preferences persisted to `localStorage` (`focusmirror.demo.breakPreferences.v1`) & immediately respected by `focusSimulation`; general toggles in React state only | `GET/PUT /api/preferences` | Not persisted to backend |
| **Privacy** (`/settings/privacy`) | On-device camera/telemetry explanation, 2 privacy preview toggles, `"DELETE"` typed history-deletion confirmation dialog | Local React state only | `GET/PUT /api/privacy/settings`, `DELETE /api/privacy/history` | Preview only; confirming `"DELETE"` does not delete backend data |

---

## 13. UI/UX and Design Implementation

Reflects the latest completed **Aurora-inspired dark theme** transformation in `frontend/src/app/globals.css` and all page/component views:
- **Color Palette & Depth:** Deep midnight-charcoal and plum foundation (`#090714` → `#120b26`) layered with multi-point Aurora radial glows (electric violet, emerald/turquoise teal, royal indigo, fuchsia, and subtle rose); translucent glassmorphic elevation primitives (`.fm-hero-panel`, `.fm-card`, `.fm-card-soft`, `.fm-inset`) with `backdrop-filter: blur` and lavender-tinted borders so ambient light breathes behind cards.
- **Coordinated Semantic Accents:** Distinct per-metric tinted surfaces (`.fm-metric-attention` turquoise/teal, `.fm-metric-fatigue` electric violet/lavender, `.fm-metric-distraction` coral/rose, `.fm-metric-load` electric indigo/cyan), dedicated feature panel gradients (`.fm-panel-camera` emerald-teal, `.fm-panel-coach` violet-plum), turquoise-cyan-lavender `.fm-btn-primary` CTAs, and clean **Preview Mode** labels replacing repetitive mock wording.
- **Page-Level Polish:**
  - **Landing (`/`):** `.fm-hero-panel` with gradient headline highlight, 3-step workflow strip, and 2×2 capability cards.
  - **Auth (`/login`, `/register`):** `.fm-hero-panel` card, hover/focus input states, `.fm-btn-primary` submit buttons.
  - **Dashboard (`/dashboard`):** Unified Command Banner + Monitoring Summary Strip, four distinctly tinted Aurora metric cards (in both active and inactive states) with gradient progress bars, lavender-gridlined SVG trend charts with hover tooltips, balanced equal-height Camera Monitor & Break Coach grid, left-accented Focus Alerts, and divided horizontal Session Overview strip.
  - **History, Analytics & Settings:** Matching `.fm-hero-panel` headers, translucent `.fm-card` panels, semantic Analytics KPI cards, inline teal Attention progress bars + sticky details panel in History, violet-to-teal active navigation highlights, and rose-tinted destructive deletion panel in Privacy.
- **Responsive & Accessibility:** `overflow-x: clip`, mobile navigation drawer (`AppHeader`), responsive horizontal table scroll (`overflow-x-auto`), sticky desktop rails (`lg:sticky lg:top-20`), global `:focus-visible` outlines, `role="alert"` / `role="status"` / `role="switch"` / `role="radiogroup"` / `aria-current` attributes, and deterministic UTC timestamps preventing SSR hydration mismatches.

---

## 14. Environment Configuration and Setup

### Prerequisites
- **Node.js:** `v24.7.0` verified (Node 22+ recommended; Node 24 required for native TypeScript execution in `npm test`)
- **npm:** `11.5.1` verified

### Local Setup Commands
```bash
cd frontend
cp .env.local.example .env.local
npm install
npm run dev        # http://localhost:3000
```

### Environment Variables (`frontend/.env.local.example`)

All 8 variables are `NEXT_PUBLIC_*` (inlined into client bundles at build time—never place secrets here):

| Variable | Example Value | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_API_BASE_URL` | `http://localhost` | Base URL prepended to REST paths (`/api/auth/login`, `/api/auth/register`). NGINX exposes port 80 per `Build_Log.md`. |
| `NEXT_PUBLIC_WS_BASE_URL` | `ws://localhost` | Base URL prepended to `/ws/session/{sessionId}?token={jwt}`. |
| `NEXT_PUBLIC_AUTH_LOGIN_EMAIL_FIELD` | `email` | JSON key name for email on `POST /api/auth/login` (confirm with Member 1). |
| `NEXT_PUBLIC_AUTH_LOGIN_PASSWORD_FIELD` | `password` | JSON key name for password on `POST /api/auth/login` (confirm with Member 1). |
| `NEXT_PUBLIC_AUTH_REGISTER_NAME_FIELD` | `name` | JSON key name for name on `POST /api/auth/register` (confirm with Member 1). |
| `NEXT_PUBLIC_AUTH_REGISTER_EMAIL_FIELD` | `email` | JSON key name for email on `POST /api/auth/register` (confirm with Member 1). |
| `NEXT_PUBLIC_AUTH_REGISTER_PASSWORD_FIELD` | `password` | JSON key name for password on `POST /api/auth/register` (confirm with Member 1). |
| `NEXT_PUBLIC_USE_MOCKS` | `false` | Exported as `MOCKS_ENABLED` in `src/mocks/index.ts`. `/dashboard` now defaults cleanly to public Preview Mode without `?mode=mock`; Live Session mode is selected explicitly via `/dashboard?mode=live`. |

---

## 15. Testing and Verification

Executed personally in `frontend/` during this documentation pass (`Node v24.7.0`, `Next.js 16.4.6`):

| Check | Command | Latest Verified Result |
| --- | --- | --- |
| Automated Unit Tests | `npm test` (`node --test src/__tests__/*.test.ts`) | **Passed** — `17/17` tests across `6` suites (`174.6ms`) |
| ESLint | `npm run lint` | **Passed** — exit code `0`, `0` warnings/errors |
| TypeScript | `npx tsc --noEmit` | **Passed** — exit code `0`, `0` errors |
| Production Build | `npm run build` (Turbopack) | **Passed** — exit code `0` (`1760ms` compile, `1756ms` TypeScript, all 10 routes built) |

**Automated Test Coverage (`src/__tests__/`):**
- `auth.test.ts` (4 tests): JWT format validation, payload extraction, local `exp` expiry checks, `localStorage` save/read/clear.
- `websocket.test.ts` (5 tests): URL encoding, parsing all 7 server message types, malformed frame rejection, exponential backoff cap, `INTERVENTION_RESPONSE` sending & disconnect cleanup.
- `sessionAndDashboard.test.ts` (2 tests): Demo session reducer transitions & dashboard metric/summary selectors.
- `simulation.test.ts` (6 tests): 25s / 5-minute default cadence, 3-minute (`180,000 ms`) snooze default & fast-demo config, 5-activity rotation & disabled-preference enforcement, high-attention alert suppression, full 5-minute decline → consistent alert/break → accept/pause → resume recovery → deduplicated history save, and timer-mocked 3-minute snooze re-triggering & duplicate-timer prevention.

**Automated vs Manual Testing:** All results above are automated CLI checks. Interactive browser rendering, physical webcam permission prompts, and live backend/WebSocket E2E flows were **not** executed in a headed browser during this CLI verification pass.

---

## 16. Completed Work vs Pending Work

| Feature | Current Status | What Is Implemented | What Is Still Pending | Dependency |
| --- | --- | --- | --- | --- |
| Landing Page (`/`) | **Completed** | Hero banner, 3-step workflow, 2×2 capability cards, CTAs | None | Member 3 |
| Login & Registration (`/login`, `/register`) | **Partially Completed** | Forms, validation, static env mapping, offline error handling, JWT storage | Schema confirmation & live E2E test | Member 1 |
| Authentication Integration | **Partially Completed** | Local JWT inspection (`useAuthState`), protected live redirect, local Sign out (`clearJwt`) | `GET /api/auth/me` server validation & token expiry refresh/flow | Member 1 |
| Dashboard (`/dashboard`) | **Completed** | Full Command Center layout, responsive sidebar, all monitoring panels | Wiring live session start/end & real backend telemetry | Member 1, Member 3 |
| Mock Simulation (`focusSimulation.ts`) | **Completed (Demo/Mock Only)** | Camera-triggered 5-min demo, 25s metric updates, correlated decline/recovery, local persistence | Intentionally demo-only (separate from live mode) | Member 3 |
| Cognitive Metrics | **Demo/Mock Only** (Live WS ready) | 4 semantic KPI cards & 4 SVG trend charts wired to simulation (Demo) and `STATE_UPDATE` (Live) | Live backend `STATE_UPDATE` full payload confirmation & E2E test | Member 1, Member 2 |
| Break Recommendations | **Demo/Mock Only** (Live WS ready) | 5 rotating break activities, Take Break (pauses & releases camera), Resume (same session), 3-min Snooze (`180,000 ms`), Dismiss, WS `INTERVENTION_RESPONSE` (Live) | Live agent `INTERVENTION` E2E verification | Member 1 |
| Camera Preview | **Completed** | Hydration-safe `getUserMedia`, persistent `cameraStore.ts` across internal routes, all 6 status states, `DOMException` handling, explicit cleanup | Interactive physical hardware QA | Member 3 |
| WebRTC (Local Prep) | **Partially Completed** | Local `RTCPeerConnection` creation & `addTrack()` | Remote peer connection lifecycle | Member 2, Member 3 |
| SDP Exchange | **Not Implemented** | None | `createOffer`/answer & description exchange | Member 2 |
| ICE Exchange | **Not Implemented** | None | Trickle/gathered ICE candidates & STUN/TURN config | Member 2 |
| Signaling | **Not Implemented** | None | Signaling endpoint, protocol & auth contract | Member 2 |
| WebSocket | **Partially Completed** | `SessionSocketClient` with `PING` (25s), backoff (5x), cleanup, 7 parsed events, 6 UI-handled | Live E2E test; confirm `STATE_UPDATE`, `FOCUS_ALERT`, `SESSION_END.summary`, close codes | Member 1 |
| Session Management | **Demo/Mock Only** | Mode selector (`Build_Log` modes), camera-linked demo lifecycle, duration & save | Wire `POST /api/session/start`, `GET /api/session/current`, `POST /api/session/end/{id}` | Member 1 |
| History (`/history`) | **Demo/Mock Only** | Search, filters, pagination, Attention bars, detail inspector, local saved sessions | Connect `GET /api/session/history` & `GET /api/session/{id}` | Member 1, Member 4 |
| Analytics (`/analytics`) | **Demo/Mock Only** | Date-range filter, 6 KPIs, 4 trend charts, mode breakdown | Connect `/api/focus/*` & `GET /api/session/history` | Member 1, Member 4 |
| Preferences (`/settings/preferences`) | **Demo/Mock Only** | Break Preferences persisted to `localStorage` & applied to simulation; general toggles in state | Connect `GET/PUT /api/preferences` (Step 6 stubs) | Member 1 |
| Profile (`/settings/profile`) | **Demo/Mock Only** | Local-state profile editor with validation & Save/Cancel | Connect `GET /api/auth/me` & `GET/PUT /api/user/profile` (Step 6 stubs) | Member 1 |
| Privacy (`/settings/privacy`) | **Demo/Mock Only** | Camera/telemetry docs, local toggles, `"DELETE"` confirmation preview | Connect `GET/PUT /api/privacy/settings` & `DELETE /api/privacy/history` (Step 6 stubs) | Member 1 |
| Backend Integration | **Pending Backend Integration** | `apiRequest()` client + auth calls + WS client ready | Live stack testing & `PendingContract` schema confirmation | Member 1 |
| UI/UX | **Completed** | Aurora-inspired dark SaaS design system across all 9 routes, Preview Mode labels, responsive & accessible | Optional visual QA tweaks after live data lands | Member 3 |
| Testing | **Partially Completed** | 17 passing unit tests (`node:test`), ESLint, strict TS, Turbopack build | Browser/DOM E2E tests (e.g., Playwright) once backend is live | Member 3 |

---

## 17. Team Dependencies and Ownership

Based on `docs/Build_Log.md` and `docs/FRONTEND_HANDOFF.md`:
- **Member 3 (Frontend, WebRTC & UX):** Owns `frontend/` UI, components, client-side state, demo simulation, frontend REST/WebSocket integration, camera preview, and frontend tests.
- **Member 1 (Project Lead / Backend + AI Agent):** Owns FastAPI REST services, MongoDB/Redis persistence, server-side JWT authentication, WebSocket server, and confirming exact Pydantic schemas for all `PendingContract<TName>` types and Step 6 stubs.
- **Member 2 (DL / CV):** Owns computer vision / deep learning inference (`POST /api/dl/prediction`) and defining the WebRTC signaling/SDP/ICE contract that connects to `CameraMonitor`.
- **Member 4 (Analytics — per `Build_Log.md`):** Owns analytics design consuming MongoDB collections/hooks; frontend `/history` and `/analytics` integration depends on the backend exposing confirmed REST endpoints for those analytics.

### Exact Interfaces Needed From Teammates
1. **From Member 1:** Confirmed JSON schemas for `UserCreate`, `UserLogin`, `UserResponse`, `TokenResponse`, `AuthMeResponse`, `SessionResponse` (critically the session ID key), `ApiErrorBody`, full `STATE_UPDATE.payload`, `FOCUS_ALERT.payload`, `SESSION_END.summary`, WebSocket close codes, and Step 6 stub implementations (`/api/focus/*`, `/api/user/profile`, `/api/preferences`, `/api/privacy/*`), plus confirmation of the NGINX base URL/port (`http://localhost` / `ws://localhost`).
2. **From Member 2:** Signaling endpoint URL/auth, SDP offer/answer format, ICE candidate exchange format, and STUN/TURN configuration.

---

## 18. Recommended Next Steps

1. **Required for Frontend/Backend Integration (Member 1 + Member 3):**
   - Confirm all `PendingContract<...>` schemas in `src/types/api.ts` and `src/types/ws.ts`.
   - Test `POST /api/auth/register`, `POST /api/auth/login`, and live WebSocket streaming against `docker compose up`.
   - Wire `GET /api/auth/me`, `POST /api/session/start`, `GET /api/session/current`, and `POST /api/session/end/{id}` into `SessionManagerCard` / `DashboardShell`.
   - Replace demo datasets in `HistoryView`, `AnalyticsView`, and `Settings/*` once their backend endpoints are live.
2. **Required for WebRTC Completion (Member 2 + Member 3):**
   - Define the signaling protocol and implement SDP offer/answer + ICE candidate exchange inside `CameraMonitor.tsx` (or a dedicated WebRTC signaling service).
   - Test remote media transport end-to-end with Member 2's inference pipeline.
3. **Required for Final Testing (Member 3):**
   - Perform headed-browser manual QA of camera permissions, 5-minute demo flow, Break Preferences persistence, and responsive layouts across mobile/tablet/desktop.
   - Run full E2E verification once the backend stack is live.
4. **Optional Future Improvements (Member 3 independently):**
   - Add browser E2E tests (e.g., Playwright) for auth redirects, demo flow, and settings.
   - Add `"type": "module"` or `.mts` test naming if desired to silence Node's harmless `MODULE_TYPELESS_PACKAGE_JSON` warning during `npm test`.

---

## 19. Current Limitations

- **No live backend E2E verification yet:** REST auth (`POST /api/auth/login`, `POST /api/auth/register`) and live WebSocket streaming have not been verified against a running backend stack.
- **Local-only auth check:** `useAuthState` inspects local JWT format and optional `exp` claim only; server-side verification awaits `GET /api/auth/me`.
- **Manual `sessionId` in Live mode:** Live WebSocket mode currently requires `?sessionId=<id>` in the URL until session lifecycle REST endpoints are connected.
- **Demo-only pages:** Session History, Analytics, Profile, Preferences, Privacy, and Demo Simulation operate on local browser state / `localStorage` only.
- **Local-only camera & WebRTC:** `CameraMonitor` performs local preview and local `RTCPeerConnection` track attachment only; remote signaling, SDP, and ICE are not implemented.
- **No headed-browser verification in CLI pass:** Automated checks cover unit tests (`17/17`), ESLint, TypeScript, and production build; physical webcam and live browser rendering require manual QA.
