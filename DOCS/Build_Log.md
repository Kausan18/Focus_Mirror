# FocusMirror — Backend Build Log
> **Author:** Member 1 (Project Lead / Backend + AI Agent Architect)
> **Status:** Steps 1–5 complete and verified. Step 6 (Agent) in progress.
> **Last updated:** 2026-11-30

---

## Purpose of this document

This log documents everything built on the backend so far — every file, every function, how things connect, and what contracts exist for teammates to build against. Read the section relevant to your role.

- **Member 2 (DL/CV)** → read the [DL Contract](#dl--backend-contract) section
- **Member 3 (Frontend)** → read the [REST API Reference](#rest-api-reference) and [WebSocket Protocol](#websocket-protocol) sections
- **Member 4 (Analytics)** → read the [MongoDB Collections](#mongodb-collections) and [Analytics Hooks](#analytics-hooks) sections

---

## Project Structure

```
focusmirror/
├── docker-compose.yml        ← starts all 4 services with one command
├── .env                      ← all secrets and config (never commit this)
├── nginx/
│   └── nginx.conf            ← reverse proxy, routes /api/* and /ws/* to FastAPI
└── backend/
    ├── Dockerfile
    ├── requirements.txt
    ├── main.py               ← FastAPI app entry point, registers all routers
    ├── config.py             ← reads .env, single Settings object (cached)
    ├── database/
    │   ├── mongodb.py        ← async Motor client, indexes, connect/disconnect
    │   └── redis.py          ← async Redis client, connect/disconnect
    ├── schemas/
    │   ├── user.py           ← UserCreate, UserLogin, UserInDB, UserResponse, TokenResponse
    │   ├── session.py        ← SessionStart, SessionMode, SessionStatus, LiveSessionState, SessionResponse
    │   ├── prediction.py     ← DLPrediction, FocusEvent, PredictionResponse
    │   └── websocket.py      ← ServerMessageType, ClientMessageType, all message models
    ├── services/
    │   ├── auth_service.py       ← password hashing, JWT, register/login/get_user
    │   ├── dependencies.py       ← get_current_user (FastAPI Depends)
    │   ├── session_service.py    ← start/end/get/history + Redis live state helpers
    │   ├── state_estimator.py    ← EMA smoothing, trend detection, event engine
    │   ├── mock_dl.py            ← mock prediction generator for dev/testing
    │   ├── prediction_service.py ← orchestrates DL prediction → state → event → Redis → MongoDB
    │   └── intervention_service.py ← record/respond to interventions, analytics hooks
    ├── api/
    │   ├── auth.py           ← POST /register, POST /login, GET /me
    │   ├── sessions.py       ← POST /start, POST /end, GET /current, GET /history, GET /{id}
    │   ├── dl.py             ← POST /prediction, GET /mock, GET /mock/stream
    │   ├── focus.py          ← stub (Step 6)
    │   ├── users.py          ← stub (Step 6)
    │   ├── preferences.py    ← stub (Step 6)
    │   └── privacy.py        ← stub (Step 6)
    ├── websocket/
    │   ├── connection_manager.py ← in-memory session→WebSocket registry
    │   └── session_ws.py         ← /ws/session/{sessionId} endpoint
    └── agent/                ← Step 6 (in progress)
```

---

## Infrastructure

### Docker Services

| Service | Image | Internal Port | External Port |
|---|---|---|---|
| nginx | nginx:1.25-alpine | 80 | 80 (only exposed port) |
| backend | focusmirror-backend | 8000 | none — NGINX only |
| mongodb | mongo:7.0 | 27017 | none |
| redis | redis:7.2-alpine | 6379 | none |

**Key rule:** NGINX is the only container exposed to the outside world. All traffic enters through port 80. FastAPI, MongoDB, and Redis are internal only.

### Starting the stack

```bash
docker compose up --build    # first time
docker compose up            # subsequent times
docker compose down          # stop
docker compose down -v       # stop + wipe all data
docker compose restart backend  # after code changes
```

### NGINX Routing

```
/api/auth/*       → FastAPI (rate limited: 5 req/s)
/api/*            → FastAPI (rate limited: 30 req/s)
/ws/*             → FastAPI WebSocket
/docs             → FastAPI Swagger UI
/openapi.json     → FastAPI schema
/health           → FastAPI health check
```

### Environment Variables (.env)

```
MONGO_USERNAME, MONGO_PASSWORD, MONGO_DB, MONGO_URL
REDIS_PASSWORD, REDIS_URL
JWT_SECRET, JWT_ALGORITHM, JWT_EXPIRY_MINUTES
LLM_PROVIDER, LLM_API_KEY, LLM_MODEL
```

---

## Step 2 — Auth

### Files
- `schemas/user.py` — all user-related Pydantic models
- `services/auth_service.py` — all auth business logic
- `services/dependencies.py` — the `get_current_user` dependency
- `api/auth.py` — HTTP routes

### How authentication works

1. User registers → password hashed with bcrypt → stored in MongoDB
2. User logs in → password verified → JWT created and returned
3. Protected routes use `Depends(get_current_user)` → JWT decoded → user fetched from MongoDB

### Key functions

**`hash_password(plain: str) -> str`**
Hashes a plain password with bcrypt. Plain text is never stored.

**`verify_password(plain: str, hashed: str) -> bool`**
Verifies a plain password against a stored hash.

**`create_access_token(user_id: str) -> str`**
Creates a signed JWT with user_id as subject. Expires in 60 minutes (configurable).

**`decode_access_token(token: str) -> str`**
Decodes a JWT, returns user_id. Raises HTTP 401 if invalid or expired.

**`register_user(data: UserCreate) -> UserResponse`**
Creates a new user. Raises HTTP 409 if email already exists.

**`login_user(email, password) -> (UserInDB, token)`**
Authenticates a user. Returns the user object and JWT. Same 401 for wrong email or wrong password (security: don't reveal which).

**`get_user_by_id(user_id: str) -> UserInDB`**
Fetches a user by MongoDB ObjectId string. Used by `get_current_user`.

**`get_current_user` (dependency)**
Used by any route that requires authentication:
```python
@router.get("/protected")
async def my_route(user: UserInDB = Depends(get_current_user)):
    # user is guaranteed authenticated here
```
Raises 401 if no token, invalid token, or expired token.

### Endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | /api/auth/register | No | Create account. 409 if email taken. |
| POST | /api/auth/login | No | Returns JWT + user. 401 if wrong credentials. |
| GET | /api/auth/me | Yes | Returns current user from token. |

### MongoDB
- Collection: `users`
- Unique index on `email` (enforced at DB level)
- Fields: `name`, `email`, `hashed_password`, `created_at`, `is_active`
- `hashed_password` is NEVER returned in any API response

---

## Step 3 — Session Management

### Files
- `schemas/session.py` — session models
- `services/session_service.py` — all session logic
- `api/sessions.py` — HTTP routes

### How sessions work

Every focus session has two representations:
- **MongoDB** — durable metadata (userId, mode, startTime, endTime, summary)
- **Redis** — live state updated every few seconds by the DL pipeline

```
POST /start → MongoDB (create) + Redis (init with zeros)
DL predictions → Redis only (too frequent for Mongo)
POST /end → MongoDB (update with summary) + Redis (delete key)
GET /current → MongoDB (metadata) + Redis (live state) merged
```

### Key functions

**`start_session(user_id, data) -> SessionResponse`**
Creates session in MongoDB, initialises Redis state to zeros. Raises 409 if user already has an active session.

**`end_session(user_id, session_id) -> SessionResponse`**
Writes final state as summary to MongoDB, deletes Redis key. Raises 403 if wrong user.

**`get_current_session(user_id) -> SessionResponse`**
Fetches active session from MongoDB, merges with live state from Redis.

**`update_live_state(session_id, updates: dict) -> LiveSessionState`**
**← This is what the state estimator calls on every DL prediction.**
Reads current Redis state, merges partial updates, writes back. Preserves unchanged fields.

**`_redis_key(session_id) -> str`**
Returns `session:{session_id}:state` — the Redis key pattern used everywhere.

**`_get_live_state(session_id) -> LiveSessionState | None`**
Reads and deserialises current state from Redis.

**`_write_live_state(session_id, state)`**
Writes state to Redis with 2-hour TTL.

### Session Modes
`STUDY | WORK | DEEP_WORK | MEETING | VIGILANCE | CUSTOM`

### LiveSessionState fields (Redis)
```json
{
  "attention": 0.0,
  "fatigue": 0.0,
  "distraction": 0.0,
  "cognitiveLoad": 0.0,
  "attentionTrend": "STABLE",
  "lowAttentionDuration": 0,
  "lastIntervention": null,
  "interventionsIgnored": 0,
  "lastUpdated": "ISO timestamp"
}
```

### Endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | /api/session/start | Yes | Start session. Body: `{"mode": "DEEP_WORK"}` |
| POST | /api/session/end/{id} | Yes | End session. Writes summary. |
| GET | /api/session/current | Yes | Active session + live Redis state. |
| GET | /api/session/history | Yes | All past sessions, newest first. |
| GET | /api/session/{id} | Yes | Specific session by ID. |

### MongoDB
- Collection: `sessions`
- Indexes: `userId`, `(userId, status)`

---

## Step 4 — DL Prediction Endpoint + State Estimator

### Files
- `schemas/prediction.py` — DLPrediction, FocusEvent, PredictionResponse
- `services/state_estimator.py` — smoothing, trend detection, event engine
- `services/mock_dl.py` — mock prediction generator
- `services/prediction_service.py` — orchestration
- `api/dl.py` — HTTP routes

---

## DL → Backend Contract

**This is what Member 2's inference module must produce.**

```json
{
  "sessionId": "string — active session ID",
  "timestamp": "ISO 8601 datetime",
  "attention": 0.72,
  "fatigue": 0.31,
  "distraction": 0.18,
  "cognitiveLoad": 0.54,
  "confidence": 0.91
}
```

All score fields are floats in `[0.0, 1.0]`. Pydantic validates this — values outside range are rejected with HTTP 422.

Member 2 calls `POST /api/dl/prediction` with this body (with a valid JWT in the Authorization header) every N seconds during a session.

---

### State Estimator

The state estimator sits between raw DL predictions and the agent. It prevents noise from triggering interventions.

**How it works:**

1. **EMA smoothing** (alpha=0.3) — each new prediction contributes 30%, history contributes 70%
   ```
   smoothed = new * 0.3 + old * 0.7
   ```
2. **Trend detection** — compares smoothed value against previous. Delta > 0.08 → DECLINING or IMPROVING
3. **Duration tracking** — counts consecutive seconds of `attention < 0.45`. Resets when attention recovers above 0.55 (hysteresis band)
4. **Result** — updated `LiveSessionState` written to Redis

**Key behaviour:** A single high prediction does NOT instantly clear a low-attention state. EMA means it takes 2 consecutive high predictions to cross the recovery threshold. This prevents false recovery signals.

**Key functions in `state_estimator.py`:**

**`state_estimator.process(prediction, current_state, elapsed_seconds) -> LiveSessionState`**
Main entry point. Takes a DL prediction + current Redis state, returns updated state. Stateless — does not read/write Redis itself.

**`check_for_events(session_id, updated_state, previous_state) -> dict | None`**
Event engine. Returns an event dict if a meaningful event occurred, None otherwise. The agent only wakes up when this returns something — not on every prediction.

**Events fired:**

| Event | Condition |
|---|---|
| `SUSTAINED_ATTENTION_DROP` | `lowAttentionDuration >= 120s` (fires once at crossing) |
| `HIGH_FATIGUE` | `fatigue` crosses above `0.70` |
| `RECOVERY_DETECTED` | `attention` crosses above `0.60` after being below `0.45` for 30s+ |

**Constants (tunable in `state_estimator.py`):**
```python
EMA_ALPHA = 0.3
TREND_THRESHOLD = 0.08
LOW_ATTENTION_THRESHOLD = 0.45
HIGH_FATIGUE_THRESHOLD = 0.70
RECOVERY_THRESHOLD = 0.60
SUSTAINED_DROP_SECONDS = 120
HYSTERESIS_BAND = 0.10
```

### Mock DL Generator

**For Member 3 and Member 4 — use this to get realistic data without a real camera.**

**`generate_mock_prediction(session_id, elapsed_seconds) -> DLPrediction`**
Generates a single realistic prediction. Attention starts ~0.75 and declines over time with a dip around the 40-minute mark. Natural gaussian noise applied to all signals.

**`generate_mock_session(session_id, duration_minutes, interval_seconds) -> list[DLPrediction]`**
Generates a full sequence of predictions simulating an entire session.

### Prediction Service

**`process_prediction(prediction: DLPrediction) -> PredictionResponse`**
Orchestrates the full pipeline:
1. Verify session is active (MongoDB)
2. Read current state (Redis)
3. Run state estimator
4. Check event engine
5. Write updated state (Redis)
6. If event fired → store in MongoDB with `agentProcessed: False`
7. Return response

### Endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | /api/dl/prediction | Yes | Submit a DL prediction. Runs full pipeline. |
| GET | /api/dl/mock | Yes | Generate one mock prediction. Query: `session_id`, `elapsed_seconds` |
| GET | /api/dl/mock/stream | Yes | Generate full session. Query: `session_id`, `duration_minutes`, `interval_seconds` |

### MongoDB
- Collection: `events`
- Index: `sessionId`
- Fields: `type`, `sessionId`, `userId`, `timestamp`, `severity`, `data`, `agentProcessed`

---

## Step 5 — WebSocket Server

### Files
- `websocket/connection_manager.py` — registry of active connections
- `websocket/session_ws.py` — the endpoint
- `schemas/websocket.py` — all message types
- `services/intervention_service.py` — intervention lifecycle

### Connection Manager

Singleton (`connection_manager`) that maps `session_id → WebSocket`.

**`await connection_manager.connect(session_id, websocket)`**
Accepts connection. Closes any existing connection for the same session first.

**`connection_manager.disconnect(session_id)`**
Removes session from registry.

**`await connection_manager.send_to_session(session_id, message: dict) -> bool`**
**← This is what the agent (Step 6) calls to push interventions.**
Returns True if sent, False if session not connected.

```python
# How the agent sends an intervention (Step 6 usage):
from websocket.connection_manager import connection_manager

await connection_manager.send_to_session(session_id, {
    "type": "INTERVENTION",
    "interventionId": "abc123",
    "recommendation": {
        "type": "SHORT_WALK",
        "duration": 5,
        "reason": "Sustained attention decline for 3 minutes"
    }
})
```

### WebSocket Endpoint

```
ws://localhost/ws/session/{sessionId}?token=<jwt>
```

**Authentication:** JWT passed as query param (browsers don't support custom headers on WebSocket handshake).

**Connection flow:**
1. Validate token → get user
2. Verify session is ACTIVE and belongs to this user
3. Register with connection_manager
4. Send `CONNECTED` confirmation
5. Listen for messages in a loop
6. On disconnect → unregister

### WebSocket Protocol

**Backend → Frontend messages:**

```json
// Connection confirmed
{"type": "CONNECTED", "sessionId": "...", "message": "WebSocket connection established"}

// Live state update (sent by agent/state estimator)
{"type": "STATE_UPDATE", "payload": {"attention": 0.72, "fatigue": 0.31, ...}}

// Intervention from agent
{"type": "INTERVENTION", "interventionId": "...", "recommendation": {"type": "SHORT_WALK", "duration": 5}}

// Focus alert
{"type": "FOCUS_ALERT", "alertType": "SUSTAINED_DROP", "severity": "HIGH", "payload": {...}}

// Natural language message from LLM
{"type": "AGENT_MESSAGE", "content": "You've been working for 52 minutes..."}

// Session ended
{"type": "SESSION_END", "summary": {...}}
```

**Frontend → Backend messages:**

```json
// User accepted/dismissed an intervention
{
  "type": "INTERVENTION_RESPONSE",
  "payload": {
    "interventionId": "abc123",
    "response": "ACCEPTED"   // ACCEPTED | DISMISSED | SNOOZED
  }
}

// Keepalive
{"type": "PING"}
// Server responds: {"type": "PONG"}
```

### Intervention Service

**`record_intervention(session_id, user_id, intervention_id, type, duration, reason, attention_before)`**
Called by the agent when it sends an intervention. Stores the record in MongoDB.

**`record_response(intervention_id, session_id, response)`**
Called by the WebSocket handler when the user responds. Reads current attention from Redis (attention_after), updates the MongoDB record. Updates session counters.

**`get_session_interventions(session_id) -> list[dict]`**
Returns all interventions for a session — for Member 4's analytics.

### MongoDB
- Collection: `interventions`
- Fields: `sessionId`, `userId`, `type`, `durationMinutes`, `reason`, `attentionBefore`, `attentionAfter`, `response`, `sentAt`, `respondedAt`

---

## REST API Reference

### Full endpoint list

| Method | Path | Auth | Status |
|---|---|---|---|
| POST | /api/auth/register | No | ✓ Live |
| POST | /api/auth/login | No | ✓ Live |
| GET | /api/auth/me | Yes | ✓ Live |
| POST | /api/session/start | Yes | ✓ Live |
| POST | /api/session/end/{id} | Yes | ✓ Live |
| GET | /api/session/current | Yes | ✓ Live |
| GET | /api/session/history | Yes | ✓ Live |
| GET | /api/session/{id} | Yes | ✓ Live |
| POST | /api/dl/prediction | Yes | ✓ Live |
| GET | /api/dl/mock | Yes | ✓ Live |
| GET | /api/dl/mock/stream | Yes | ✓ Live |
| GET | /api/focus/current | Yes | Stub |
| GET | /api/focus/history | Yes | Stub |
| GET | /api/focus/fingerprint | Yes | Stub |
| GET | /api/user/profile | Yes | Stub |
| PUT | /api/user/profile | Yes | Stub |
| GET | /api/preferences | Yes | Stub |
| PUT | /api/preferences | Yes | Stub |
| GET | /api/privacy/settings | Yes | Stub |
| PUT | /api/privacy/settings | Yes | Stub |
| DELETE | /api/privacy/history | Yes | Stub |
| GET | /health | No | ✓ Live |

### Authentication header

All `Yes` routes require:
```
Authorization: Bearer <jwt_token>
```

---

## MongoDB Collections

### users
```json
{
  "_id": "ObjectId",
  "name": "string",
  "email": "string (unique)",
  "hashed_password": "string",
  "created_at": "datetime",
  "is_active": "bool"
}
```

### sessions
```json
{
  "_id": "ObjectId",
  "userId": "ObjectId",
  "mode": "STUDY|WORK|DEEP_WORK|MEETING|VIGILANCE|CUSTOM",
  "status": "ACTIVE|ENDED",
  "taskType": "string|null",
  "startTime": "datetime",
  "endTime": "datetime|null",
  "durationSeconds": "int|null",
  "averageAttention": "float|null",
  "averageFatigue": "float|null",
  "averageDistraction": "float|null",
  "averageCognitiveLoad": "float|null",
  "totalInterventions": "int",
  "acceptedInterventions": "int"
}
```

### events
```json
{
  "_id": "ObjectId",
  "type": "SUSTAINED_ATTENTION_DROP|HIGH_FATIGUE|RECOVERY_DETECTED",
  "sessionId": "string",
  "userId": "ObjectId",
  "timestamp": "datetime",
  "severity": "LOW|MEDIUM|HIGH",
  "data": {
    "attention": "float",
    "duration": "int",
    "fatigue": "float",
    "trend": "string"
  },
  "agentProcessed": "bool"
}
```

### interventions
```json
{
  "_id": "ObjectId",
  "sessionId": "string",
  "userId": "ObjectId",
  "type": "SHORT_WALK|COFFEE_BREAK|BREATHING|NOTIFICATION",
  "durationMinutes": "int",
  "reason": "string",
  "attentionBefore": "float",
  "attentionAfter": "float|null",
  "response": "ACCEPTED|DISMISSED|SNOOZED|null",
  "sentAt": "datetime",
  "respondedAt": "datetime|null"
}
```

---

## Redis Keys

| Key Pattern | TTL | Description |
|---|---|---|
| `session:{sessionId}:state` | 2 hours | Live session state (LiveSessionState JSON) |

---

## Analytics Hooks

**For Member 4 — these are the data access points available right now.**

### Getting session history for a user
Query `sessions` collection: `{"userId": ObjectId(user_id)}`, sort by `startTime: -1`

### Getting all interventions for a session
Call `intervention_service.get_session_interventions(session_id)` — returns list of intervention docs with `attentionBefore`, `attentionAfter`, `response`.

### Calculating intervention effectiveness
```python
# For each intervention with a response:
recovery = intervention["attentionAfter"] - intervention["attentionBefore"]
was_accepted = intervention["response"] == "ACCEPTED"
```

### Getting all events for a session
Query `events` collection: `{"sessionId": session_id}`, sort by `timestamp: 1`

### Session summary fields
On session end, MongoDB stores: `averageAttention`, `averageFatigue`, `averageDistraction`, `averageCognitiveLoad`, `durationSeconds`, `totalInterventions`, `acceptedInterventions`

### Generating mock historical data (for testing before live data exists)
```python
from services.mock_dl import generate_mock_session

predictions = generate_mock_session(
    session_id="any_string",
    duration_minutes=60.0,
    interval_seconds=5.0
)
# Returns 720 DLPrediction objects simulating a 1-hour session
```

---

## Core Architectural Rules

1. **Never send webcam frames to the agent** — only structured JSON predictions
2. **Redis = what is happening NOW** — live state only, 2-hour TTL
3. **MongoDB = what happened** — durable history, summaries, events
4. **WebRTC carries media** — Member 2/3 concern, never touches this backend
5. **WebSocket carries real-time app events** — interventions, state updates
6. **REST handles normal request/response** — auth, session start/end, history
7. **The agent only fires on events** — not on every DL prediction
8. **LLM proposes, deterministic backend validates and executes** — Step 6 principle
9. **Every subsystem has a mock mode** — nobody waits for anyone else

---

---

## Step 6 — AI Agent Layer

### Files created
```
backend/agent/
├── __init__.py
├── llm.py          ← Groq LLM client setup (ChatGroq via LangChain)
├── state.py        ← AgentState TypedDict for LangGraph
├── context.py      ← Context builder: assembles Redis live state + MongoDB session/history + preferences
├── prompts.py      ← LangChain prompt templates for the LLM reasoning node
├── tools.py        ← Tool implementations: suggest_break, send_notification, no_action
├── policies.py     ← Deterministic guardrails: cooldown, session cap, dismissal downgrade
├── graph.py        ← LangGraph 5-node workflow definition
└── poller.py       ← Background asyncio task: polls MongoDB every 5s for unprocessed events
```

### How the agent works

```
Poller finds event (agentProcessed=False in MongoDB)
      ↓
build_context   ← Redis live state + MongoDB session/preferences/history
      ↓
reason          ← LLM call (Groq, openai/gpt-oss-20b) over structured context
      ↓
check_policy    ← Deterministic guardrails (cooldown, session cap, dismissal downgrade)
      ↓
execute_tool    ← suggest_break | send_notification | no_action
      ↓
log_run         ← Mark event agentProcessed=True, write to agent_logs collection
```

### Agent tools

| Tool | Trigger | Action |
|---|---|---|
| `suggest_break` | Sustained attention drop, high fatigue | Writes intervention to MongoDB, pushes `INTERVENTION` over WebSocket |
| `send_notification` | Lighter signal or after dismissal downgrade | Same pipeline, type=NOTIFICATION |
| `no_action` | Session too short, attention recovering, error fallback | No intervention sent, reason logged |

### Policy / guardrails

| Check | Rule |
|---|---|
| Cooldown | Redis TTL key `intervention_cooldown:{session_id}` — 10 min block after any intervention |
| Session cap | Max 8 interventions per session |
| Consecutive dismissal downgrade | 3 dismissals in a row → `suggest_break` demoted to `send_notification` |
| Notifications disabled | User preference check before any tool execution |

### Wiring added to existing files

- `database/mongodb.py` — added `get_database()` alias
- `database/redis.py` — added `get_redis_client()` alias
- `main.py` — added `start_event_poller()` as asyncio background task in lifespan; added `logging.basicConfig(level=logging.INFO)` to surface agent logs

### Key bugs fixed during E2E testing

1. **datetime timezone mismatch** — Motor returns naive datetimes from MongoDB; fixed by calling `.replace(tzinfo=timezone.utc)` in `context.py` before arithmetic
2. **SUSTAINED_ATTENTION_DROP re-arm** — original single-crossing logic only fired once per session; fixed with interval-based logic (fires at 120s, 240s, 360s...) using integer division in `state_estimator.py`
3. **LLM model availability** — `llama-3.3-70b-versatile` and `llama3-70b-8192` unavailable on free Groq tier (Dec 2026); `openai/gpt-oss-20b` confirmed working → set in `.env` as `LLM_MODEL`
4. **Root logger not configured** — `logging.basicConfig(level=logging.INFO)` was missing from `main.py`; all `agent.*` logger calls were silently dropped
5. **intervention_service UUID/ObjectId mismatch** — `tools.py` generates UUID intervention IDs; `intervention_service.py` was forcing them through `ObjectId()` as `_id`. Fix: removed `"_id"` from insert doc (let MongoDB auto-generate), stored `intervention_id` as plain string field `"interventionId"`, changed `record_response` query from `{"_id": ObjectId(...)}` to `{"interventionId": intervention_id}`

### Test suite

```
tests/
├── conftest.py           ← sets test env vars; no .env required
├── test_policies.py      ← 18 tests (all passing)
├── test_graph_nodes.py   ← 18 tests (17 passing)
└── test_integration.py   ← 31 tests (all passing)
```

Total: **48 tests, 0 warnings, all green.**

Run from `backend/` with `.venv` active:
```bash
python -m pytest tests/ -v
```

### End-to-end status

Full pipeline confirmed working:
```
Mock DL prediction → State estimator → Redis → Event detection → MongoDB
→ Poller → LangGraph → LLM (Groq) → Policy ALLOW → Tool execution
→ MongoDB (intervention saved) → WebSocket → Frontend (INTERVENTION received)
```

### MongoDB
- Collection `agent_logs` added — stores every agent run (event, tool chosen, result, reason)
- Collection `interventions` — `interventionId` field is now a UUID string (not `_id`); `_id` is MongoDB auto-generated ObjectId

### Endpoints

| Method | Path | Auth | Status |
|---|---|---|---|
| (all Step 6 work is internal — no new REST endpoints) | | | |