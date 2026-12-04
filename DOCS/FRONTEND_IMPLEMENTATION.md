# FocusMirror — Frontend Implementation Documentation

> **Backend Contract Source of Truth:** [`docs/Build_Log.md`](./Build_Log.md)
> **Scope:** Technical reference describing the FocusMirror frontend in `frontend/` exactly as implemented in the current codebase. Implemented, partially implemented, mocked/demo, and pending features are explicitly separated throughout.

---

## 1. Project Overview and Frontend Technology Stack

FocusMirror is a web application for real-time attention monitoring, fatigue awareness, and cognitive-load management. The frontend lives in `frontend/` as a standalone Next.js App Router application designed to communicate with the backend through NGINX (`http://localhost/api/*` for REST, `ws://localhost/ws/*` for WebSockets per `Build_Log.md`) while keeping webcam capture strictly local to the browser.

### Technology Stack

| Layer | Package / Tool | Version (`package.json`) | Configuration Notes |
| --- | --- | --- | --- |
| Framework | `next` | `16.4.6` | App Router, Turbopack, `cacheComponents: true`, `partialPrefetching: true` (`next.config.ts`) |
| UI Library | `react`, `react-dom` | `19.3.0` | Server Components by default; interactive modules marked `"use client"` |
| Styling | `tailwindcss`, `@tailwindcss/turbopack` | `4.3.3` | Aurora-inspired dark SaaS theme tokens in `src/app/globals.css`; native system font stack (no external font requests) |
| Language | `typescript` | `^5` | `strict: true`, `noEmit: true`, `allowImportingTsExtensions: true`, path alias `@/*` → `./src/*` (`tsconfig.json`) |
| Linting | `eslint`, `eslint-config-next` | `^9` / `16.4.6` | Flat config (`eslint.config.mjs`) with `core-web-vitals` and `typescript` presets |
| Testing | Node.js built-in `node:test` | Node `v24.7.0` | Native TypeScript execution via `npm test` (`node --test src/__tests__/*.test.ts`); zero extra test dependencies |

---

## 2. Complete Frontend Folder and File Structure

```text
frontend/
├── .env.local                         # Local env overrides (git-ignored)
├── .env.local.example                 # Committed template documenting all NEXT_PUBLIC_* vars
├── .gitignore                         # Ignores node_modules, .next, .env*, build outputs
├── AGENTS.md                          # Next.js 16 agent rules notice
├── README.md                          # FocusMirror frontend quick-start guide
├── eslint.config.mjs                  # ESLint 9 flat config
├── next-env.d.ts                      # Next.js generated TypeScript ambient declarations
├── next.config.ts                     # cacheComponents, partialPrefetching, Tailwind Turbopack loader
├── package.json                       # Scripts: dev, build, start, lint, test
├── package-lock.json                  # Locked npm dependency tree
├── tsconfig.json                      # Strict TypeScript compiler configuration
├── public/                            # Static boilerplate SVGs
└── src/
    ├── __tests__/
    │   ├── auth.test.ts               # JWT validation, local exp inspection & storage tests
    │   ├── websocket.test.ts          # WS URL encoding, frame guards, backoff & intervention send tests
    │   ├── sessionAndDashboard.test.ts# Demo session reducer & dashboard metric selector tests
    │   └── simulation.test.ts         # 5-min demo flow, break rotation, 3-min snooze & history tests
    ├── app/
    │   ├── favicon.ico                # App icon
    │   ├── globals.css                # Design tokens (:root, @theme inline) and base body styles
    │   ├── layout.tsx                 # Root HTML/body shell + sticky AppHeader
    │   ├── page.tsx                   # Landing page (/)
    │   ├── login/page.tsx             # Dynamic login route (/login?reason=&redirect=)
    │   ├── register/page.tsx          # Registration route (/register)
    │   ├── dashboard/page.tsx         # Dynamic dashboard route (/dashboard?mode=&sessionId=)
    │   ├── history/page.tsx           # Session History page (/history)
    │   ├── analytics/page.tsx         # Focus Analytics page (/analytics)
    │   └── settings/
    │       ├── profile/page.tsx       # Profile settings page (/settings/profile)
    │       ├── preferences/page.tsx   # Preferences settings page (/settings/preferences)
    │       └── privacy/page.tsx       # Privacy & data controls page (/settings/privacy)
    ├── components/
    │   ├── layout/
    │   │   └── AppHeader.tsx          # Sticky global header, mobile menu & local Sign out action
    │   ├── auth/
    │   │   ├── AuthShell.tsx          # Centered card container shared by /login and /register
    │   │   ├── AuthFields.tsx         # Accessible TextField and PasswordField inputs
    │   │   ├── LoginForm.tsx          # Login form, redirect/reason notices, JWT storage & error banners
    │   │   └── RegisterForm.tsx       # Registration form, client validation & error banners
    │   ├── dashboard/
    │   │   ├── DashboardShell.tsx     # Command center layout, protected live auth guard & state wiring
    │   │   ├── DashboardSidebar.tsx   # Responsive sidebar, mode switcher, page links & Sign out
    │   │   ├── ConnectionStatusCard.tsx # WS status, reconnect counter, keepalive info & manual retry
    │   │   ├── SessionManagerCard.tsx # Frontend demo session lifecycle UI (Build_Log modes + confirm end)
    │   │   ├── FocusAlertPanel.tsx    # FOCUS_ALERT display with severity badges, safe payload & dismiss
    │   │   ├── MetricCard.tsx         # Cognitive KPI card with progress bar, delta & threshold badges
    │   │   ├── MetricTrendChart.tsx   # Inline SVG area + polyline chart with empty state
    │   │   ├── SessionOverview.tsx    # Session status, span, low-attention window, samples & UTC time
    │   │   ├── InterventionNotification.tsx # Active intervention card + ACCEPTED/SNOOZED/DISMISSED actions
    │   │   ├── CameraMonitor.tsx      # Local camera preview + local RTCPeerConnection track setup
    │   │   ├── StreamEventFeed.tsx    # Reverse-chronological event feed (including FOCUS_ALERT)
    │   │   ├── dashboardData.ts       # Metric/history/summary selectors, UTC formatter & badge logic
    │   │   └── types.ts               # Dashboard view-model types
    │   ├── history/
    │   │   └── HistoryView.tsx        # Searchable, filterable, paginated demo session history & details
    │   ├── analytics/
    │   │   └── AnalyticsView.tsx      # Date-range demo analytics, trend charts & mode breakdown
    │   └── settings/
    │       ├── SettingsShell.tsx      # Shared settings layout & sub-navigation
    │       ├── ProfileSettingsView.tsx# Local-state profile editor with validation & save/cancel
    │       ├── PreferencesSettingsView.tsx # Local-state session, monitoring & notification preferences
    │       └── PrivacySettingsView.tsx# Camera/telemetry info, local privacy toggles & delete confirm preview
    ├── hooks/
    │   ├── useAuthState.ts            # Hydration-safe local JWT status & logout hook
    │   └── useDashboardRealtime.ts    # Reducer, mode resolution, mock replay & live WS hook
    ├── lib/
    │   ├── auth/
    │   │   └── jwt.ts                 # JWT helpers, local exp inspection & storage event dispatch
    │   ├── camera/
    │   │   └── cameraStore.ts         # Persistent MediaStream & local RTCPeerConnection singleton store
    │   ├── session/
    │   │   └── demoSession.ts         # Pure demo session state machine & Build_Log mode metadata
    │   └── simulation/
    │       └── focusSimulation.ts     # Dedicated frontend-only mock monitoring simulation engine
    ├── mocks/
    │   ├── index.ts                   # `MOCKS_ENABLED` flag and mock barrel exports
    │   ├── liveState.ts               # 4 hand-written LiveSessionState snapshots
    │   ├── wsEvents.ts                # Typed mock WebSocket server messages
    │   └── sessionHistory.ts          # 10 internally consistent demo session history records
    ├── services/
    │   ├── api/
    │   │   ├── client.ts              # `apiRequest()` fetch wrapper, `ApiError` & network failure handling
    │   │   └── auth.ts                # `login()` and `register()` calls with static env field mapping
    │   └── ws/
    │       └── sessionSocketClient.ts # WS client with PING keepalive, exponential backoff & FOCUS_ALERT guard
    └── types/
        ├── api.ts                     # REST contracts & `PendingContract<TName>` markers from Build_Log
        └── ws.ts                      # WebSocket protocol types from Build_Log
```

---

## 3. Implemented Pages, Components, Hooks, and Services

### Pages (`src/app/`)

| Route | File | Rendering | Behavior |
| --- | --- | --- | --- |
| `/` | `src/app/page.tsx` | Static (`○`) | Product overview with entry CTAs to `/dashboard` (Preview Mode), `/dashboard?mode=live`, and `/register`. |
| `/login` | `src/app/login/page.tsx` | Dynamic (`ƒ`, `instant = false`) | Reads `reason` and `redirect` query params; renders `AuthShell` + `LoginForm`. |
| `/register` | `src/app/register/page.tsx` | Static (`○`) | Renders `AuthShell` + `RegisterForm`. |
| `/dashboard` | `src/app/dashboard/page.tsx` | Dynamic (`ƒ`, `instant = false`) | Reads `mode` and `sessionId` query params; renders `DashboardShell` (defaults to public Preview Mode at `/dashboard`; `?mode=live` guarded by local JWT check). |
| `/history` | `src/app/history/page.tsx` | Static (`○`) | Demo Session History table with search, mode/status filters, pagination, and detail inspector. |
| `/analytics` | `src/app/analytics/page.tsx` | Static (`○`) | Demo Focus Analytics with date-range selector, summary KPIs, 4 trend charts, and mode breakdown. |
| `/settings/profile` | `src/app/settings/profile/page.tsx` | Static (`○`) | Frontend-only Profile editor (`SettingsShell` + `ProfileSettingsView`). |
| `/settings/preferences` | `src/app/settings/preferences/page.tsx` | Static (`○`) | Frontend-only Session, Monitoring & Notification preferences. |
| `/settings/privacy` | `src/app/settings/privacy/page.tsx` | Static (`○`) | Camera/telemetry explanation, local privacy toggles, and delete-history confirmation preview. |

---

## 4. Authentication

- **Registration (`RegisterForm.tsx` → `POST /api/auth/register`):** Validates name, email, password (`>= 8` chars), and confirmation. Uses static `NEXT_PUBLIC_AUTH_REGISTER_*` env field mapping.
- **Login (`LoginForm.tsx` → `POST /api/auth/login`):** Validates email and password. Extracts a 3-segment JWT via `findJwtInUnknownPayload()`, stores it in `localStorage` under `focusmirror.jwt`, and displays a link to the safe `redirect` target (default `/dashboard`).
- **Hydration-safe Auth State (`src/hooks/useAuthState.ts`, `src/lib/auth/jwt.ts`):**
  - Uses `useSyncExternalStore` subscribed to `storage` and custom `focusmirror:auth-change` events so SSR and initial client hydration never mismatch.
  - Inspects local token format and optional numeric `exp` claim (`inspectJwtLocally()`, `evaluateLocalAuthStatus()`). Explicitly treats this as **local-only inspection**—never claims backend signature verification (`GET /api/auth/me` is pending confirmation).
- **Protected Live Access (`DashboardShell.tsx`):** Opening `/dashboard` defaults cleanly to public **Preview Mode** (without `?mode=mock`). Attempting to open `/dashboard?mode=live` without a locally valid JWT redirects to `/login?reason=auth_required` (or `reason=session_expired`) with a fallback link to public Preview Mode (`/dashboard`).
- **Logout (`AppHeader.tsx`):** Wired **Sign out** calls `cameraStore.stopCamera()` and `auth.logout()` → `clearJwt()` (releasing any active camera stream, removing `focusmirror.jwt` from `localStorage`) and navigates to `/login?reason=signed_out`. No backend logout endpoint exists in `Build_Log.md`.

---

## 5. REST API Reference

All endpoints below come from `docs/Build_Log.md` (REST API Reference). Authenticated endpoints require `Authorization: Bearer <jwt_token>`.

> **Important:** Live backend endpoints have not been verified against a running backend during this frontend pass.

| Method | Endpoint | Purpose | Request Payload | Confirmed Response Structure (`Build_Log.md`) | Auth | Frontend Integration Status |
| --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/auth/register` | Create user account (`409` if email exists) | Env-mapped keys (`name`, `email`, `password`); `UserCreate` unconfirmed | `PendingContract<"UserResponse">` | No | **Partially integrated** (`RegisterForm` → `register()`) |
| `POST` | `/api/auth/login` | Authenticate user, return JWT + user (`401` invalid) | Env-mapped keys (`email`, `password`); `UserLogin` unconfirmed | `PendingContract<"TokenResponse">` | No | **Partially integrated** (`LoginForm` → `login()`) |
| `GET` | `/api/auth/me` | Return current user from JWT (`401` invalid/expired) | None | `PendingContract<"AuthMeResponse">` | Yes | **Not integrated** (typed in `src/types/api.ts`) |
| `POST` | `/api/session/start` | Start focus session (`409` if active exists) | Confirmed: `{ "mode": SessionMode }` | `PendingContract<"SessionResponse">` | Yes | **Not integrated** (frontend demo controller ready in `SessionManagerCard`) |
| `POST` | `/api/session/end/{id}` | End active session (`403` wrong user) | None documented | `PendingContract<"SessionResponse">` | Yes | **Not integrated** (frontend demo controller ready) |
| `GET` | `/api/session/current` | Fetch active session + Redis live state | None | `PendingContract<"SessionResponse">` | Yes | **Not integrated** |
| `GET` | `/api/session/history` | List past sessions (newest first) | None | Undocumented in `Build_Log.md` | Yes | **Not integrated** (demo UI at `/history`) |
| `GET` | `/api/session/{id}` | Fetch specific session by ID | None | Undocumented in `Build_Log.md` | Yes | **Not integrated** (demo details panel at `/history`) |
| `POST` | `/api/dl/prediction` | Submit DL prediction (`[0.0, 1.0]`, `422` invalid) | Confirmed (`DLPrediction`) | `PredictionResponse` (undocumented) | Yes | **Not integrated** (DL/CV pipeline endpoint) |
| `GET` | `/api/dl/mock` | Generate one mock DL prediction | Query: `session_id`, `elapsed_seconds` | `DLPrediction` | Yes | **Not integrated** |
| `GET` | `/api/dl/mock/stream` | Generate mock DL session sequence | Query: `session_id`, `duration_minutes`, `interval_seconds` | `list[DLPrediction]` | Yes | **Not integrated** |
| `GET` | `/api/focus/current` | Stub listed in `Build_Log.md` (no description documented) | Undocumented | Backend stub (Step 6) | Yes | **Not integrated** |
| `GET` | `/api/focus/history` | Stub listed in `Build_Log.md` (no description documented) | Undocumented | Backend stub (Step 6) | Yes | **Not integrated** (demo UI at `/analytics`) |
| `GET` | `/api/focus/fingerprint` | Stub listed in `Build_Log.md` (no description documented) | Undocumented | Backend stub (Step 6) | Yes | **Not integrated** |
| `GET` | `/api/user/profile` | Stub listed in `Build_Log.md` (no description documented) | Undocumented | Backend stub (Step 6) | Yes | **Not integrated** (local demo UI at `/settings/profile`) |
| `PUT` | `/api/user/profile` | Stub listed in `Build_Log.md` (no description documented) | Undocumented | Backend stub (Step 6) | Yes | **Not integrated** (local demo UI at `/settings/profile`) |
| `GET` | `/api/preferences` | Stub listed in `Build_Log.md` (no description documented) | Undocumented | Backend stub (Step 6) | Yes | **Not integrated** (local demo UI at `/settings/preferences`) |
| `PUT` | `/api/preferences` | Stub listed in `Build_Log.md` (no description documented) | Undocumented | Backend stub (Step 6) | Yes | **Not integrated** (local demo UI at `/settings/preferences`) |
| `GET` | `/api/privacy/settings` | Stub listed in `Build_Log.md` (no description documented) | Undocumented | Backend stub (Step 6) | Yes | **Not integrated** (local demo UI at `/settings/privacy`) |
| `PUT` | `/api/privacy/settings` | Stub listed in `Build_Log.md` (no description documented) | Undocumented | Backend stub (Step 6) | Yes | **Not integrated** (local demo UI at `/settings/privacy`) |
| `DELETE` | `/api/privacy/history` | Stub listed in `Build_Log.md` (no description documented) | Undocumented | Backend stub (Step 6) | Yes | **Not integrated** (local confirmation preview at `/settings/privacy`) |
| `GET` | `/health` | Backend health check | None | Undocumented | No | **Not integrated** |

---

## 6. WebSocket Implementation

Implemented in `src/services/ws/sessionSocketClient.ts`, typed in `src/types/ws.ts`, and orchestrated by `src/hooks/useDashboardRealtime.ts`:

- **URL & Auth:** `{NEXT_PUBLIC_WS_BASE_URL}/ws/session/{encodeURIComponent(sessionId)}?token={encodeURIComponent(jwt)}` (defaults to `ws://localhost`).
- **Received & Handled Events:**
  - `CONNECTED` → logged to `StreamEventFeed`.
  - `STATE_UPDATE` → validates numeric `attention` and `fatigue`, merges optional `LiveSessionState` fields safely, appends to rolling 24-sample `series`.
  - `FOCUS_ALERT` → validates `alertType: string`, `severity: string`, and presence of `payload: unknown`; pushes alert to `FocusAlertPanel` (up to 5 active, dismissible) and appends to `StreamEventFeed`.
  - `INTERVENTION` → updates `InterventionNotification` and appends to `StreamEventFeed`.
  - `AGENT_MESSAGE` → appends to `StreamEventFeed`.
  - `SESSION_END` → sets `sessionStatus` to `"ENDED"` and appends to `StreamEventFeed` (`summary` remains `unknown`).
  - `PONG` → accepted as keepalive acknowledgement.
- **Sent Events:**
  - `INTERVENTION_RESPONSE` (`ACCEPTED | DISMISSED | SNOOZED`) via `sendInterventionResponse()`.
  - `PING` (`{ "type": "PING" }`) automatically every `25_000ms` while connected.
- **Reconnection & Cleanup:**
  - Exponential backoff (`1s → 2s → 4s → 8s → 16s`, max `5` attempts) with `reconnecting` status and attempt counter (`Reconnecting (x/5)`), stopping cleanly at max attempts with `"error"` status and manual **Retry connection** button.
  - Prevents duplicate sockets and clears both `pingTimer` and `reconnectTimer` on `disconnect()` and component unmount.

---

## 7. Camera and WebRTC Implementation

Implemented in `src/lib/camera/cameraStore.ts` and `src/components/dashboard/CameraMonitor.tsx`:

- **Persistent local preview & track prep:** `cameraStore.ts` holds the active `MediaStream` and local `RTCPeerConnection` outside React component lifecycle so the camera stays active across internal route navigation (`/dashboard` ↔ `/history` ↔ `/analytics` ↔ `/settings/*`). `CameraMonitor` uses hydration-safe `getUserMedia` detection (`useSyncExternalStore`), video-only capture (`{ video: true, audio: false }`), `DOMException` error handling, local `RTCPeerConnection` track attachment (`addTrack()`), and explicit track/connection cleanup on Stop Camera, Take Break (restarted on Resume Monitoring), or Sign out.
- **Break suggestion & simulation lifecycle (`src/lib/simulation/focusSimulation.ts`):** In Preview Mode, starting the camera starts the 5-minute simulated monitoring flow; **Take Break** pauses monitoring and releases the camera, **Resume Monitoring** restarts the camera and continues the same session, **Snooze** closes the suggestion and re-triggers it after exactly **3 minutes (`180,000 ms`)** while keeping camera and monitoring active, and **Dismiss** closes the suggestion without stopping monitoring.
- **Pending Member 2 dependency:** No remote WebRTC signaling, SDP offer/answer exchange, ICE candidate transport, or backend media streaming is implemented. Per `Build_Log.md`, webcam frames never go to the FastAPI backend or AI agent.

---

## 8. Environment Variables

Defined in `frontend/.env.local.example` and configured locally in `frontend/.env.local`:
- `NEXT_PUBLIC_API_BASE_URL` (`http://localhost`)
- `NEXT_PUBLIC_WS_BASE_URL` (`ws://localhost`)
- `NEXT_PUBLIC_AUTH_LOGIN_EMAIL_FIELD`, `NEXT_PUBLIC_AUTH_LOGIN_PASSWORD_FIELD`
- `NEXT_PUBLIC_AUTH_REGISTER_NAME_FIELD`, `NEXT_PUBLIC_AUTH_REGISTER_EMAIL_FIELD`, `NEXT_PUBLIC_AUTH_REGISTER_PASSWORD_FIELD`
- `NEXT_PUBLIC_USE_MOCKS` (`false`)

---

## 9. Verification Results

Executed from `frontend/` (`Node v24.7.0`, `Next.js 16.4.6`):

| Check | Command | Result |
| --- | --- | --- |
| Automated Tests | `npm test` (`node --test src/__tests__/*.test.ts`) | **Passed** (`17/17` tests across `6` suites in `174.6ms`) |
| ESLint | `npm run lint` | **Passed** (exit code `0`, no warnings or errors) |
| TypeScript | `npx tsc --noEmit` | **Passed** (exit code `0`, no type errors) |
| Production Build (Turbopack) | `npm run build` | **Passed** (exit code `0`; compiled in `1760ms`, TypeScript in `1756ms`, built all 10 routes: `/`, `/_not-found`, `/analytics`, `/dashboard`, `/history`, `/login`, `/register`, `/settings/preferences`, `/settings/privacy`, `/settings/profile`) |

---

## 10. Pending Backend Dependencies and Unverified Items

- **Unconfirmed REST schemas (`PendingContract<...>`):** `UserCreate`, `UserLogin`, `UserResponse`, `TokenResponse`, `AuthMeResponse`, `SessionResponse`, `ApiErrorBody`, non-null `LiveSessionState.lastIntervention`.
- **Unconfirmed WebSocket details:** Full `STATE_UPDATE` fields, `INTERVENTION.recommendation.duration` unit, `FOCUS_ALERT` payload schema, `SESSION_END.summary`, and WebSocket close codes.
- **Backend Step 6 stubs:** `/api/focus/*`, `/api/user/profile`, `/api/preferences`, `/api/privacy/*`.
- **Member 2 WebRTC signaling:** SDP/ICE transport to the DL/CV inference pipeline.
- **Not verified end-to-end:** Live REST auth, live WebSocket streaming, and physical browser webcam permissions require a running backend stack and interactive browser session.
