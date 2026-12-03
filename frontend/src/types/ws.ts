/**
 * WebSocket protocol types for the FocusMirror session socket.
 *
 * SOURCE OF TRUTH: Build_Log.md, "Step 5 — WebSocket Server" (L361-468).
 *
 * Endpoint (L401):   ws://<host>/ws/session/{sessionId}?token=<jwt>
 * Auth (L404):       JWT passed as `token` query parameter.
 * Flow (L406-412):   validate token → verify session ACTIVE & owned by user →
 *                    register → server sends CONNECTED → message loop.
 *
 * Rules:
 *  - Only documented fields are typed.
 *  - Fields that the server sends but whose contents are undocumented are
 *    typed `unknown`, forcing callers to narrow before use.
 *
 * PENDING (not documented): close codes / reasons for invalid token,
 * inactive session or wrong owner; server behaviour on malformed messages.
 */

import type {
  InterventionResponseValue,
  InterventionType,
  UnitScore,
} from "./api";

/** WebSocket path template (L401). Base URL comes from NEXT_PUBLIC_WS_BASE_URL. */
export type SessionSocketPath = `/ws/session/${string}`;

/* -------------------------------------------------------------------------- */
/* Backend → Frontend (L416-436, L452)                                        */
/* -------------------------------------------------------------------------- */

/** L420 */
export type ConnectedMessage = {
  type: "CONNECTED";
  sessionId: string;
  message: string;
};

/**
 * STATE_UPDATE payload (L423): `{"attention": 0.72, "fatigue": 0.31, ...}`.
 * Only `attention` and `fatigue` are explicitly shown.
 * PENDING: the remaining fields are elided ("...") in Build_Log. They are
 * expected — but NOT confirmed — to match `LiveSessionState` (L217-230).
 * Extra fields are allowed as `unknown` until confirmed.
 */
export type StateUpdatePayload = {
  attention: UnitScore;
  fatigue: UnitScore;
  readonly [unconfirmedField: string]: unknown;
};

/** L423 */
export type StateUpdateMessage = {
  type: "STATE_UPDATE";
  payload: StateUpdatePayload;
};

/**
 * Intervention recommendation.
 * `type` + `duration` shown at L426; `reason` shown in the agent example at L390-394.
 * `reason` is optional because the protocol example at L426 omits it.
 * PENDING: unit of `duration` is not stated for the WebSocket message
 * (the interventions collection stores `durationMinutes`, L468/L570).
 */
export type InterventionRecommendation = {
  type: InterventionType;
  duration: number;
  reason?: string;
};

/** L426, L387-395 */
export type InterventionMessage = {
  type: "INTERVENTION";
  interventionId: string;
  recommendation: InterventionRecommendation;
};

/**
 * L429: `{"type":"FOCUS_ALERT","alertType":"SUSTAINED_DROP","severity":"HIGH","payload":{...}}`
 * PENDING: full set of `alertType` and `severity` values, and `payload` contents.
 * Typed as `string` / `unknown` because only single example values are documented.
 */
export type FocusAlertMessage = {
  type: "FOCUS_ALERT";
  alertType: string;
  severity: string;
  payload: unknown;
};

/** L432 */
export type AgentMessage = {
  type: "AGENT_MESSAGE";
  content: string;
};

/**
 * L435: `{"type":"SESSION_END","summary":{...}}`
 * PENDING: `summary` contents not documented.
 */
export type SessionEndMessage = {
  type: "SESSION_END";
  summary: unknown;
};

/** L452: server reply to PING. */
export type PongMessage = {
  type: "PONG";
};

export type ServerMessage =
  | ConnectedMessage
  | StateUpdateMessage
  | InterventionMessage
  | FocusAlertMessage
  | AgentMessage
  | SessionEndMessage
  | PongMessage;

export type ServerMessageType = ServerMessage["type"];

export const SERVER_MESSAGE_TYPES: readonly ServerMessageType[] = [
  "CONNECTED",
  "STATE_UPDATE",
  "INTERVENTION",
  "FOCUS_ALERT",
  "AGENT_MESSAGE",
  "SESSION_END",
  "PONG",
] as const;

/* -------------------------------------------------------------------------- */
/* Frontend → Backend (L438-453)                                              */
/* -------------------------------------------------------------------------- */

/** L441-448 — note the nested `payload` object (Build_Log shape, not the system-design shape). */
export type InterventionResponseMessage = {
  type: "INTERVENTION_RESPONSE";
  payload: {
    interventionId: string;
    response: InterventionResponseValue;
  };
};

/** L451: keepalive. */
export type PingMessage = {
  type: "PING";
};

export type ClientMessage = InterventionResponseMessage | PingMessage;

export type ClientMessageType = ClientMessage["type"];
