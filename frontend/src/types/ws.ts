/**
 * WebSocket protocol types for the FocusMirror session socket.
 *
 * SOURCE OF TRUTH: Confirmed Backend Schema Reference + docs/Build_Log.md.
 *
 * Endpoint:  ws://<host>/ws/session/{sessionId}?token=<jwt>
 * Auth:      JWT passed as `token` query parameter.
 * Flow:      validate token → verify session ACTIVE & owned by user →
 *            register → server sends CONNECTED → message loop.
 */

import type {
  InterventionResponseValue,
  InterventionType,
  LiveSessionState,
  UnitScore,
} from "./api";

/** WebSocket path template. Base URL comes from NEXT_PUBLIC_WS_BASE_URL. */
export type SessionSocketPath = `/ws/session/${string}`;

/* -------------------------------------------------------------------------- */
/* WebSocket Close Codes                                                      */
/* -------------------------------------------------------------------------- */

/** Documented backend WebSocket close codes. */
export const WS_CLOSE_CODES = {
  /** Invalid or missing JWT. */
  INVALID_OR_MISSING_JWT: 4001,
  /** Session not found, not active, or wrong user. */
  SESSION_UNAVAILABLE_OR_FORBIDDEN: 4003,
} as const;

export type WsCloseCode = (typeof WS_CLOSE_CODES)[keyof typeof WS_CLOSE_CODES];

/* -------------------------------------------------------------------------- */
/* Backend → Frontend                                                         */
/* -------------------------------------------------------------------------- */

export interface ConnectedMessage {
  type: "CONNECTED";
  sessionId: string;
  message: string;
}

/** Full payload of `STATE_UPDATE` WebSocket messages (`LiveSessionState`). */
export type StateUpdatePayload = LiveSessionState;

export interface StateUpdateMessage {
  type: "STATE_UPDATE";
  payload: StateUpdatePayload;
}

/** Intervention recommendation (`duration` is measured in minutes). */
export interface InterventionRecommendation {
  type: InterventionType;
  /** Duration in minutes. */
  duration: number;
  reason: string;
}

export interface InterventionMessage {
  type: "INTERVENTION";
  /** UUID string. */
  interventionId: string;
  recommendation: InterventionRecommendation;
}

export type FocusAlertType =
  | "SUSTAINED_DROP"
  | "HIGH_FATIGUE"
  | "RECOVERY_DETECTED";

export type FocusAlertSeverity = "LOW" | "MEDIUM" | "HIGH";

export interface FocusAlertPayload {
  attention: UnitScore;
  duration: number;
  fatigue: UnitScore;
  trend: string;
}

export interface FocusAlertMessage {
  type: "FOCUS_ALERT";
  alertType: FocusAlertType;
  severity: FocusAlertSeverity;
  payload: FocusAlertPayload;
}

export interface AgentMessage {
  type: "AGENT_MESSAGE";
  content: string;
}

export interface SessionEndSummary {
  sessionId: string;
  durationSeconds: number;
  averageAttention: UnitScore;
  averageFatigue: UnitScore;
  averageDistraction: UnitScore;
  averageCognitiveLoad: UnitScore;
  totalInterventions: number;
  acceptedInterventions: number;
}

export interface SessionEndMessage {
  type: "SESSION_END";
  summary: SessionEndSummary;
}

/** Server reply to PING. */
export interface PongMessage {
  type: "PONG";
}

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
/* Frontend → Backend                                                         */
/* -------------------------------------------------------------------------- */

export interface InterventionResponseMessage {
  type: "INTERVENTION_RESPONSE";
  payload: {
    interventionId: string;
    response: InterventionResponseValue;
  };
}

/** Keepalive message. */
export interface PingMessage {
  type: "PING";
}

export type ClientMessage = InterventionResponseMessage | PingMessage;

export type ClientMessageType = ClientMessage["type"];
