# FocusMirror — Frontend Handoff Guide

> **Audience:** Backend & AI Agent Engineer (Member 1), DL/CV Engineer (Member 2), Analytics Engineer (Member 4), and any developer continuing frontend integration.
> **Contract Reference:** [`docs/Build_Log.md`](./Build_Log.md)
> **Detailed Status & Technical References:** [`docs/FRONTEND_STATUS.md`](./FRONTEND_STATUS.md) · [`docs/FRONTEND_IMPLEMENTATION.md`](./FRONTEND_IMPLEMENTATION.md)

This document summarizes the current FocusMirror frontend (`frontend/`) so teammates can run it locally, understand every route and integration boundary, and connect live backend / WebRTC services without having to inspect the entire codebase first.

---

## 1. Project Overview

FocusMirror is a real-time attention monitoring and cognitive-load management web application. The frontend provides:
- Account registration, sign-in, local JWT management, and local sign-out.
- A **Focus Session Command Center** (`/dashboard`) defaulting to public offline **Preview Mode** (`/dashboard`, without `?mode=mock`) alongside an auth-guarded **Live Session** WebSocket mode (`/dashboard?mode=live&sessionId=<id>`).
- Interactive break interventions (`ACCEPTED` / `SNOOZED` / `DISMISSED`), `FOCUS_ALERT` notifications, a dedicated frontend preview simulation (`focusSimulation.ts`), and an on-device persistent camera preview (`cameraStore.ts`) with local `RTCPeerConnection` track preparation.
- Complete UI views for **Session History** (`/history`), **Focus Analytics** (`/analytics`), and **Settings** (`/settings/profile`, `/settings/preferences`, `/settings/privacy`), currently powered by clearly labelled local sample/demo state until their backend endpoints are ready.

### Technology Stack (`frontend/package.json`)

| Layer | Technology | Version |
| --- | --- | --- |
| Framework | Next.js (App Router, Turbopack) | `16.4.6` (`cacheComponents: true`, `partialPrefetching: true`) |
| UI Runtime | React / React DOM | `19.3.0` |
| Styling | Tailwind CSS (`@tailwindcss/turbopack`) | `4.3.3` (Aurora-inspired dark SaaS tokens in `src/app/globals.css`) |
| Language | TypeScript | `^5` (`strict: true`, `@/*` → `./src/*`) |
| Linting | ESLint + `eslint-config-next` | `^9` / `16.4.6` |
| Testing | Node.js built-in `node:test` | Node `v24.7.0` (`npm test` → `node --test src/__tests__/*.test.ts`) |

No third-party charting, state-management, HTTP, or WebSocket libraries are installed.

---

## 2. Architecture, Folder Structure, and Routes

### Folder Structure

```text
frontend/src/
├── app/                   # Next.js App Router pages and root layout
├── components/
│   ├── layout/            # AppHeader (sticky nav, mobile menu, local Sign out)
│   ├── auth/              # AuthShell, AuthFields, LoginForm, RegisterForm
│   ├── dashboard/         # Command Center panels, SVG charts, CameraMonitor, FocusAlertPanel
│   ├── history/           # HistoryView (search, filter, pagination, detail inspector)
│   ├── analytics/         # AnalyticsView (date range, KPIs, trend charts, mode breakdown)
│   └── settings/          # SettingsShell, Profile, Preferences, Privacy views
├── hooks/
│   ├── useAuthState.ts    # Hydration-safe local JWT status & logout (useSyncExternalStore)
│   └── useDashboardRealtime.ts # Reducer, mode resolution, mock replay & live WS hook
├── lib/
│   ├── auth/jwt.ts        # JWT extraction, local exp inspection, localStorage helpers
│   ├── camera/cameraStore.ts # Persistent MediaStream & local RTCPeerConnection singleton
│   ├── session/demoSession.ts # Pure demo session state machine & SessionMode metadata
│   └── simulation/focusSimulation.ts # Dedicated frontend-only Preview Mode simulation engine
├── mocks/                 # Local demo data (liveState.ts, wsEvents.ts, sessionHistory.ts)
├── services/
│   ├── api/client.ts      # JSON fetch wrapper, ApiError & offline network handling
│   ├── api/auth.ts        # POST /api/auth/login & POST /api/auth/register
│   └── ws/sessionSocketClient.ts # WebSocket client (PING, exponential backoff, guards)
├── types/
│   ├── api.ts             # Build_Log REST types & PendingContract<TName> markers
│   └── ws.ts              # Build_Log WebSocket protocol types
└── __tests__/             # Unit tests (auth, websocket, session & dashboard selectors)
```

### Routes

| Route | Rendering | Access | Purpose |
| --- | --- | --- | --- |
| `/` | Static | Public | Product landing page with CTAs to Preview Mode (`/dashboard`), Live Command Center (`/dashboard?mode=live`), and Registration. |
| `/login` | Dynamic | Public | Sign-in form; reads `?reason=` (`auth_required`, `session_expired`, `signed_out`) and `?redirect=`. |
| `/register` | Static | Public | Account creation form (`POST /api/auth/register`). |
| `/dashboard` | Dynamic | `/dashboard`: Public Preview Mode; `?mode=live`: local JWT required | Focus Session Command Center (telemetry, alerts, break coach, persistent camera, session controls, event stream). |
| `/history` | Static | Public (Demo data) | Searchable, filterable, paginated demo session history table and detail inspector. |
| `/analytics` | Static | Public (Demo data) | Date-range cognitive trend charts, summary KPIs, and per-mode performance breakdown. |
| `/settings/profile` | Static | Public (Local state) | Local-state profile editor (prepared for `/api/user/profile`). |
| `/settings/preferences` | Static | Public (Local state) | Local-state session, monitoring, and notification preferences (prepared for `/api/preferences`). |
| `/settings/privacy` | Static | Public (Local state) | Camera/telemetry explanation, local toggles, and delete-history confirmation preview (prepared for `/api/privacy/*`). |

### Key Shared Modules

- **`useAuthState()`** (`src/hooks/useAuthState.ts`): Uses `useSyncExternalStore` to inspect `localStorage["focusmirror.jwt"]` without SSR hydration mismatches. Checks format and optional numeric `exp` claim locally (`"checking" | "authenticated" | "expired" | "unauthenticated"`). Does **not** verify signatures or call `GET /api/auth/me`.
- **`useDashboardRealtime()`** (`src/hooks/useDashboardRealtime.ts`): Orchestrates either local mock replay or `SessionSocketClient`, manages rolling 24-sample telemetry `series`, latest 12 `events`, active `INTERVENTION`, up to 5 active `FOCUS_ALERT`s, and manual `reconnect()`.
- **`apiRequest()`** (`src/services/api/client.ts`): Prepends `NEXT_PUBLIC_API_BASE_URL`, attaches `Authorization: Bearer <jwt>` when provided, maps HTTP `401/403/409/422/5xx` to `ApiError`, and converts `fetch()` offline errors into `ApiError(0, ..., null, true)` so the UI shows a clear "Backend unavailable" banner instead of raw `Failed to fetch`.
- **`SessionSocketClient`** (`src/services/ws/sessionSocketClient.ts`): Connects to `{NEXT_PUBLIC_WS_BASE_URL}/ws/session/{sessionId}?token={jwt}`, validates all incoming frames at runtime, sends `{ "type": "PING" }` every 25s, reconnects with bounded exponential backoff (`1s → 2s → 4s → 8s → 16s`, max 5 attempts), and cleans up timers/listeners on disconnect.

---

## 3. Completed Frontend Functionality

- **Login & Registration:** Full client-side validation, static `NEXT_PUBLIC_AUTH_*` request-key mapping (`src/services/api/auth.ts`), JWT extraction (`findJwtInUnknownPayload`) and persistence (`saveJwt`), graceful offline backend alerts, and post-success navigation links. These are the only two REST endpoints currently called by the frontend, and neither has been tested end-to-end against a running backend yet.
- **Auth State, Logout & Protected Live Access:**
  - **Local-only JWT inspection:** `useAuthState()` checks local token presence, 3-segment JWT format, and optional numeric `exp` claim. It does **not** verify the JWT signature or authenticate the user with the backend; `GET /api/auth/me` remains pending integration.
  - **Sign out:** Button in `AppHeader` calls `cameraStore.stopCamera()` and `clearJwt()` (releasing any active camera stream and removing `focusmirror.jwt` from `localStorage`) and redirects to `/login?reason=signed_out`.
  - **Dashboard mode & access rules (`resolveDashboardMode`):** `/dashboard` (clean default URL without `?mode=mock`) opens public **Preview Mode** without requiring a JWT (legacy `?mode=mock` remains supported); `/dashboard?mode=live` requires a locally valid JWT and redirects unauthenticated/expired users to `/login?reason=auth_required` (or `session_expired`). Refreshing preserves the selected mode via the URL.
- **Command Center & Telemetry:** Live/replayed KPI cards (`MetricCard` with progress bars, deltas, `attentionTrend` on Attention, and `LOW/MODERATE/HIGH` badges on Fatigue/Distraction/Cognitive Load), 4 SVG area+line `MetricTrendChart`s, `SessionOverview` (deterministic UTC timestamps), `StreamEventFeed`, `ConnectionStatusCard` (with `Reconnecting (x/5)` and manual Retry), and `InterventionNotification`.
- **WebSocket Event Handling:** `SessionSocketClient` parses all 7 documented server event types (`CONNECTED`, `STATE_UPDATE`, `INTERVENTION`, `FOCUS_ALERT`, `AGENT_MESSAGE`, `SESSION_END`, `PONG`). `useDashboardRealtime` handles 6 in the UI (`CONNECTED`, `STATE_UPDATE`, `FOCUS_ALERT`, `INTERVENTION`, `AGENT_MESSAGE`, and `SESSION_END` status/event—`SESSION_END.summary` is `unknown` and not rendered); `PONG` is parsed-only as a keepalive acknowledgement with no UI handler.
- **Focus Alerts (`FocusAlertPanel`):** Renders documented `FOCUS_ALERT` fields (`alertType`, `severity`, unknown `payload` safely extracted) with severity styling and dismiss controls; also logged into `StreamEventFeed`.
- **Session Management (`SessionManagerCard`):** Strictly a frontend-only demo simulation supporting all 6 `Build_Log.md` `SessionMode` values (`STUDY`, `WORK`, `DEEP_WORK`, `MEETING`, `VIGILANCE`, `CUSTOM`), live elapsed timer, confirmation dialog before ending, and clear empty/loading/active/ended/error states. **No session REST endpoint is currently called.**
- **Camera Monitor (`CameraMonitor` + `cameraStore.ts`):** Hydration-safe `getUserMedia({ video: true, audio: false })` preview, `DOMException` error handling, local `RTCPeerConnection` track attachment (`addTrack`), persistence across internal route navigation via `cameraStore.ts`, and explicit cleanup on Stop Camera, Take Break (restarted on Resume Monitoring), or Sign out. No remote WebRTC signaling or media transport is implemented.
- **Preview Mode Break Behaviour (`focusSimulation.ts`):** **Take Break** pauses monitoring and releases the camera; **Resume Monitoring** restarts the camera and continues the same session; **Snooze** closes the suggestion, keeps camera and monitoring active, clears any prior timer, and re-triggers the same suggestion after **3 minutes (`180,000 ms`)**; **Dismiss** closes the suggestion without stopping monitoring.
- **History, Analytics & Settings:** Complete responsive UIs for `/history`, `/analytics`, `/settings/profile`, `/settings/preferences`, and `/settings/privacy`, each clearly labelled as demo/local-only state.

---

## 4. Mock / Demo vs Live Boundary

| Area | Current Behavior | Live Backend Connected? |
| --- | --- | --- |
| `/login`, `/register` | Calls `POST /api/auth/login` and `POST /api/auth/register` via `NEXT_PUBLIC_API_BASE_URL` | **Partially implemented / Not tested end-to-end** (requests wired; response schemas are `PendingContract`) |
| `/dashboard?mode=live&sessionId=...` | Opens real WebSocket to `/ws/session/{sessionId}?token={jwt}`, parses all 7 server events (6 handled in UI, `PONG` parsed-only), sends `PING` & `INTERVENTION_RESPONSE` | **Implemented & wired / Not tested end-to-end** (unverified against running backend) |
| `/dashboard` (Preview Mode) | Camera-triggered 5-min frontend simulation (`focusSimulation.ts`), 5 rotating break activities, Take Break/Resume/3-min Snooze/Dismiss, local `localStorage` history & Break Preferences | **No (intentionally offline Preview Mode)** |
| `SessionManagerCard` | Local frontend state machine (`src/lib/session/demoSession.ts`) | **No (awaiting `SessionResponse` schema)** |
| `/history`, `/analytics` | Uses 10 local sample sessions (`src/mocks/sessionHistory.ts`) | **No (awaiting `/api/session/history` & `/api/focus/*`)** |
| `/settings/*` | Local React state only; delete-history flow is a confirmation preview only | **No (backend Step 6 stubs)** |
| `CameraMonitor` WebRTC | Local `RTCPeerConnection` with attached tracks only | **No (awaiting Member 2 signaling)** |

---

## 5. Backend Integration Handoff (for Member 1)

### Step A — Confirm Pending Schemas in `frontend/src/types/api.ts`

Replace each `PendingContract<TName>` marker once backend Pydantic response schemas are finalized:
1. `UserCreate` / `UserResponse` (`POST /api/auth/register`)
2. `UserLogin` / `TokenResponse` (`POST /api/auth/login` — exact token key name & user object shape)
3. `AuthMeResponse` (`GET /api/auth/me`)
4. `SessionResponse` (`POST /api/session/start`, `POST /api/session/end/{id}`, `GET /api/session/current` — **critically the session ID key name** needed for `/ws/session/{sessionId}`)
5. `ApiErrorBody` (standard error payload format)
6. Non-null `LiveSessionState.lastIntervention` shape

Also confirm in `frontend/src/types/ws.ts`:
- Complete `STATE_UPDATE.payload` field list (elided as `...` in `Build_Log.md`).
- Unit of `INTERVENTION.recommendation.duration` (currently rendered as minutes).
- Full `FOCUS_ALERT` `alertType` / `severity` / `payload` contract and `SESSION_END.summary` structure.
- WebSocket close codes for invalid JWT, inactive session, or wrong owner.

### Step B — Complete REST API Integration Status (`docs/Build_Log.md`)

Only `POST /api/auth/register` and `POST /api/auth/login` are currently called in `frontend/src/`. No session endpoint, DL endpoint (including `/api/dl/mock/stream`), or Step 6 stub is called anywhere in the frontend.

| Endpoint (`Build_Log.md`) | Auth | Status Classification | Frontend Integration Point |
| --- | --- | --- | --- |
| `POST /api/auth/register` | No | **Partially implemented · Awaiting backend contract clarification · Not tested end-to-end** | Called in `src/services/api/auth.ts`; `UserCreate`/`UserResponse` are `PendingContract` |
| `POST /api/auth/login` | No | **Partially implemented · Awaiting backend contract clarification · Not tested end-to-end** | Called in `src/services/api/auth.ts`; `UserLogin`/`TokenResponse` are `PendingContract` |
| `GET /api/auth/me` | Bearer JWT | **Not integrated · Awaiting backend contract clarification** | Typed only (`PendingContract<"AuthMeResponse">`); add `getCurrentUser()` in `src/services/api/auth.ts` |
| `POST /api/session/start` | Bearer JWT | **Not integrated · Awaiting backend contract clarification** | Request `{ mode }` typed; `SessionResponse` pending; replace demo start in `SessionManagerCard.tsx` |
| `GET /api/session/current` | Bearer JWT | **Not integrated · Awaiting backend contract clarification** | Path typed; `SessionResponse` pending; hydrate active session in `DashboardShell.tsx` |
| `POST /api/session/end/{id}` | Bearer JWT | **Not integrated · Awaiting backend contract clarification** | Path typed; `SessionResponse` pending; replace demo end in `SessionManagerCard.tsx` |
| `GET /api/session/history`, `GET /api/session/{id}` | Bearer JWT | **Not integrated · Awaiting backend contract clarification** | Replace `DEMO_SESSION_HISTORY` in `HistoryView.tsx` (and `AnalyticsView.tsx`) |
| `POST /api/dl/prediction` | Bearer JWT | **Not integrated** (DL/CV inference pipeline endpoint; not a frontend call) | N/A |
| `GET /api/dl/mock`, `GET /api/dl/mock/stream` | Bearer JWT | **Not integrated** (explicitly not consumed anywhere in `frontend/src/`; frontend uses `src/mocks/`) | Optional dev tool only |
| `GET /api/focus/current`, `/api/focus/history`, `/api/focus/fingerprint` | Bearer JWT | **Stub documented in Build_Log · Not integrated · Awaiting backend contract clarification** | Replace local sample aggregations in `AnalyticsView.tsx` |
| `GET/PUT /api/user/profile` | Bearer JWT | **Stub documented in Build_Log · Not integrated · Awaiting backend contract clarification** | Wire `ProfileSettingsView.tsx` |
| `GET/PUT /api/preferences` | Bearer JWT | **Stub documented in Build_Log · Not integrated · Awaiting backend contract clarification** | Wire `PreferencesSettingsView.tsx` |
| `GET/PUT /api/privacy/settings`, `DELETE /api/privacy/history` | Bearer JWT | **Stub documented in Build_Log · Not integrated · Awaiting backend contract clarification** | Wire `PrivacySettingsView.tsx` |
| `GET /health` | No | **Not integrated** | Optional connectivity check |

---

## 6. Frontend Ownership and Responsibility Boundary

- **Member 3 (Frontend):** Owns frontend UI, React components, client-side state, frontend API/WebSocket request integration, and frontend tests. Member 3 is not responsible for implementing backend services, database schemas, or server-side authentication.
- **Member 1 (Backend & AI Agent):** Owns backend REST services, MongoDB/Redis operations, server-side JWT authentication, and confirming exact request/response schemas for all `PendingContract` types and Step 6 stubs.
- **Member 2 (DL / CV):** Owns DL/CV inference processing and defining the WebRTC signaling/media transport contract that connects to `CameraMonitor`'s local `RTCPeerConnection`.
- **Analytics Integration (Member 4 / Backend):** Connecting `/history` and `/analytics` to real data depends on live backend endpoints (`/api/session/history`, `/api/session/{id}`, `/api/focus/*`) and confirmed response schemas.
- **Collaborative Integration:** Any frontend bugs or schema mismatches surfaced once real backend or WebRTC services are connected should be debugged collaboratively across roles.

---

## 7. WebRTC Handoff (for Member 2 — DL / CV)

- Current implementation: `frontend/src/lib/camera/cameraStore.ts` and `frontend/src/components/dashboard/CameraMonitor.tsx` capture local video (`{ video: true, audio: false }`), attach tracks to a local `RTCPeerConnection`, persist the active stream across internal route transitions, and release all tracks/connections on Stop Camera, Take Break, or Sign out.
- Needed from Member 2 to complete streaming:
  1. Signaling transport (endpoint URL and auth mechanism).
  2. SDP offer/answer exchange format.
  3. ICE candidate message format and STUN/TURN server configuration (if required beyond localhost).
- Architectural rule (`Build_Log.md`): Raw webcam frames must never be sent to the FastAPI backend or AI agent.

---

## 8. Local Development, Environment, and Verification

### Environment Setup

`frontend/.env.local.example` exists in the repository and documents all 8 `NEXT_PUBLIC_*` variables referenced by `frontend/src/`. Copy it to `frontend/.env.local`:

```env
NEXT_PUBLIC_API_BASE_URL=http://localhost
NEXT_PUBLIC_WS_BASE_URL=ws://localhost
NEXT_PUBLIC_AUTH_LOGIN_EMAIL_FIELD=email
NEXT_PUBLIC_AUTH_LOGIN_PASSWORD_FIELD=password
NEXT_PUBLIC_AUTH_REGISTER_NAME_FIELD=name
NEXT_PUBLIC_AUTH_REGISTER_EMAIL_FIELD=email
NEXT_PUBLIC_AUTH_REGISTER_PASSWORD_FIELD=password
NEXT_PUBLIC_USE_MOCKS=false
```

### Commands (run inside `frontend/`)

```bash
npm run dev        # Start Next.js dev server (http://localhost:3000)
npm test           # Run 17 unit tests (node --test src/__tests__/*.test.ts)
npm run lint       # Run ESLint
npx tsc --noEmit   # Run strict TypeScript check
npm run build      # Run Next.js Turbopack production build
```

### Verified Baseline

| Check | Result |
| --- | --- |
| `npm test` | **Passed** (`17/17` tests across `6` suites in `src/__tests__/`) |
| `npm run lint` | **Passed** (`0` warnings/errors) |
| `npx tsc --noEmit` | **Passed** (`0` errors) |
| `npm run build` | **Passed** (all 10 App Router routes compiled cleanly) |

### Known Limitations & Unverified Items

- Live REST auth and live WebSocket streaming have not yet been tested end-to-end against a running backend stack (`docker compose up`).
- Physical webcam permission flows have not been interactively tested in a headed browser during CLI verification.
- `frontend/package.json` omits `"type": "module"`, so `node --test` prints a harmless `MODULE_TYPELESS_PACKAGE_JSON` warning before running tests.
- Automated tests currently cover pure logic (JWT utilities, WebSocket parsing/backoff/client, demo session reducer, dashboard selectors); full browser E2E tests are not yet configured.
