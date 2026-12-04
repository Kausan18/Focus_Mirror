# FocusMirror Frontend

Next.js (`16.4.6`) + React (`19.3.0`) + TypeScript + Tailwind CSS (`4.3.3`) web application for FocusMirror's real-time attention monitoring and cognitive-load management platform.

## Quick Start

```bash
cp .env.local.example .env.local
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Key Routes

- `/` — Product landing page
- `/dashboard` — Focus Session Command Center (defaults to public **Preview Mode** backed by the local `focusSimulation.ts` engine and persistent `cameraStore.ts`)
- `/dashboard?mode=live&sessionId=<id>` — Auth-guarded **Live Session** WebSocket mode (requires a locally stored JWT from `/login`)
- `/history`, `/analytics`, `/settings/profile`, `/settings/preferences`, `/settings/privacy` — Session history, focus analytics, and settings views (currently local/preview state pending backend endpoints)
- `/login`, `/register` — Account authentication forms wired to `POST /api/auth/login` and `POST /api/auth/register`

## Verification Commands

```bash
npm test           # Run 17 unit tests via node:test (requires Node 24+)
npm run lint       # Run ESLint
npx tsc --noEmit   # Run strict TypeScript check
npm run build      # Run Next.js Turbopack production build
```

## Documentation

- [`docs/FRONTEND_STATUS.md`](../docs/FRONTEND_STATUS.md) — Complete current frontend status, simulation & camera architecture, API/WebSocket matrix, and pending backend/WebRTC dependencies
- [`docs/FRONTEND_HANDOFF.md`](../docs/FRONTEND_HANDOFF.md) — Team handoff guide for backend (Member 1), DL/CV WebRTC (Member 2), and analytics (Member 4) integration
- [`docs/FRONTEND_IMPLEMENTATION.md`](../docs/FRONTEND_IMPLEMENTATION.md) — Technical file structure and contract reference
- [`docs/Build_Log.md`](../docs/Build_Log.md) — Authoritative backend REST and WebSocket contract reference

> **Note:** Preview Mode uses simulated client-side metrics (`src/lib/simulation/focusSimulation.ts`) and local camera preview (`src/lib/camera/cameraStore.ts`). Remote WebRTC signaling (SDP/ICE exchange), live AI cognitive inference, and end-to-end backend verification remain pending integration.
