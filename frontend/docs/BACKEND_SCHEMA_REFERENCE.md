# Backend Schema Reference

This document is the source of truth for resolving `PendingContract<T>` types in `src/types/api.ts` and `src/types/ws.ts`.

## POST /api/auth/register

### Request body

```ts
{
  name: string;
  email: string;
  password: string;
}
```

### Response

```ts
{
  id: string;
  name: string;
  email: string;
  created_at: string; // ISO datetime
  is_active: boolean;
}
```

## POST /api/auth/login

### Request body

```ts
{
  email: string;
  password: string;
}
```

### Response

```ts
{
  access_token: string;
  token_type: "bearer";
  user: {
    id: string;
    name: string;
    email: string;
    created_at: string; // ISO datetime
    is_active: boolean;
  };
}
```

The JWT is returned in `access_token`.

## GET /api/auth/me

### Response

```ts
{
  id: string;
  name: string;
  email: string;
  created_at: string; // ISO datetime
  is_active: boolean;
}
```

## SessionResponse

Returned by `POST /api/session/start`, `POST /api/session/end/{id}`, `GET /api/session/current`, `GET /api/session/{id}`, and as each item in the `GET /api/session/history` array.

```ts
{
  sessionId: string;
  userId: string;
  mode: "STUDY" | "WORK" | "DEEP_WORK" | "MEETING" | "VIGILANCE" | "CUSTOM";
  status: "ACTIVE" | "ENDED";
  taskType: string | null;
  startTime: string; // ISO
  endTime: string | null; // ISO when non-null
  durationSeconds: number | null;
  averageAttention: number | null;
  averageFatigue: number | null;
  averageDistraction: number | null;
  averageCognitiveLoad: number | null;
  totalInterventions: number;
  acceptedInterventions: number;
  liveState: LiveSessionState | null;
}
```

## LiveSessionState

Returned as `SessionResponse.liveState` and as the full payload of `STATE_UPDATE` WebSocket messages.

```ts
{
  attention: number;
  fatigue: number;
  distraction: number;
  cognitiveLoad: number;
  attentionTrend: "DECLINING" | "IMPROVING" | "STABLE";
  lowAttentionDuration: number; // seconds
  lastIntervention: string | null;
  interventionsIgnored: number;
  lastUpdated: string; // ISO
}
```

## ApiErrorBody

Shape of error responses with HTTP status codes 401, 403, 404, 409, 422, and 500.

```ts
{
  detail: string;
}
```

## WebSocket STATE_UPDATE

```ts
{
  type: "STATE_UPDATE";
  payload: LiveSessionState;
}
```

## WebSocket INTERVENTION

```ts
{
  type: "INTERVENTION";
  interventionId: string; // UUID
  recommendation: {
    type: "SHORT_WALK" | "COFFEE_BREAK" | "BREATHING" | "NOTIFICATION";
    duration: number; // minutes
    reason: string;
  };
}
```

## WebSocket FOCUS_ALERT

```ts
{
  type: "FOCUS_ALERT";
  alertType: "SUSTAINED_DROP" | "HIGH_FATIGUE" | "RECOVERY_DETECTED";
  severity: "LOW" | "MEDIUM" | "HIGH";
  payload: {
    attention: number;
    duration: number;
    fatigue: number;
    trend: string;
  };
}
```

## WebSocket SESSION_END

```ts
{
  type: "SESSION_END";
  summary: {
    sessionId: string;
    durationSeconds: number;
    averageAttention: number;
    averageFatigue: number;
    averageDistraction: number;
    averageCognitiveLoad: number;
    totalInterventions: number;
    acceptedInterventions: number;
  };
}
```

## WebSocket close codes

- `4001`: invalid or missing JWT.
- `4003`: session not found, not active, or wrong user.
