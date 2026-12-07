/**
 * REST API types for the FocusMirror backend.
 *
 * SOURCE OF TRUTH: Confirmed Backend Schema Reference + docs/Build_Log.md.
 */

/* -------------------------------------------------------------------------- */
/* Shared primitives                                                          */
/* -------------------------------------------------------------------------- */

/** ISO 8601 datetime string. */
export type ISODateTimeString = string;

/**
 * Score in the closed range [0.0, 1.0].
 * Not enforced at the type level; documented for readers.
 */
export type UnitScore = number;

/** Header value for authenticated routes: `Authorization: Bearer <jwt>`. */
export type AuthorizationHeaderValue = `Bearer ${string}`;

/* -------------------------------------------------------------------------- */
/* Endpoint paths                                                             */
/* -------------------------------------------------------------------------- */

export type ApiEndpoint =
  | "/api/auth/register" //   POST, no auth
  | "/api/auth/login" //      POST, no auth
  | "/api/auth/me" //         GET,  auth
  | "/api/session/start" //   POST, auth
  | `/api/session/end/${string}` // POST, auth
  | "/api/session/current" // GET,  auth
  | "/api/session/history" // GET,  auth
  | `/api/session/${string}`; // GET, auth

/* -------------------------------------------------------------------------- */
/* Auth                                                                       */
/* -------------------------------------------------------------------------- */

/** POST /api/auth/register request body (`UserCreate`). */
export interface UserCreate {
  name: string;
  email: string;
  password: string;
}

export type RegisterRequest = UserCreate;

/** User payload returned by POST /api/auth/register and GET /api/auth/me (`UserResponse`). */
export interface UserResponse {
  id: string;
  name: string;
  email: string;
  created_at: ISODateTimeString;
  is_active: boolean;
}

/** POST /api/auth/register response (`UserResponse`). Documented errors: 409 if email exists. */
export type RegisterResponse = UserResponse;

/** POST /api/auth/login request body (`UserLogin`). */
export interface UserLogin {
  email: string;
  password: string;
}

export type LoginRequest = UserLogin;

/**
 * POST /api/auth/login response (`TokenResponse`).
 * The JWT is returned in `access_token`.
 * Documented errors: 401 for wrong email or password.
 */
export interface TokenResponse {
  access_token: string;
  token_type: "bearer";
  user: UserResponse;
}

export type LoginResponse = TokenResponse;

/**
 * GET /api/auth/me response (`AuthMeResponse`).
 * Documented errors: 401 if no token, invalid token, or expired token.
 */
export type AuthMeResponse = UserResponse;

export type MeResponse = AuthMeResponse;

/** JWT lifetime per Build_Log: 60 minutes, configurable. No refresh endpoint is documented. */
export const DOCUMENTED_JWT_EXPIRY_MINUTES = 60;

/* -------------------------------------------------------------------------- */
/* Sessions                                                                   */
/* -------------------------------------------------------------------------- */

/** Session modes. */
export type SessionMode =
  | "STUDY"
  | "WORK"
  | "DEEP_WORK"
  | "MEETING"
  | "VIGILANCE"
  | "CUSTOM";

export const SESSION_MODES: readonly SessionMode[] = [
  "STUDY",
  "WORK",
  "DEEP_WORK",
  "MEETING",
  "VIGILANCE",
  "CUSTOM",
] as const;

/** Session status values. */
export type SessionStatus = "ACTIVE" | "ENDED";

/**
 * POST /api/session/start request body: `{"mode": "DEEP_WORK"}`.
 * Documented errors: 409 if the user already has an active session.
 */
export interface SessionStartRequest {
  mode: SessionMode;
}

/** Attention trend values. */
export type AttentionTrend = "DECLINING" | "IMPROVING" | "STABLE";

/**
 * Live session state returned as `SessionResponse.liveState` and as the full
 * payload of `STATE_UPDATE` WebSocket messages.
 */
export interface LiveSessionState {
  attention: UnitScore;
  fatigue: UnitScore;
  distraction: UnitScore;
  cognitiveLoad: UnitScore;
  attentionTrend: AttentionTrend;
  /** Consecutive seconds with low attention. */
  lowAttentionDuration: number;
  lastIntervention: string | null;
  interventionsIgnored: number;
  lastUpdated: ISODateTimeString;
}

/**
 * Returned by POST /api/session/start, POST /api/session/end/{id},
 * GET /api/session/current, GET /api/session/{id}, and as each item in
 * the GET /api/session/history array.
 */
export interface SessionResponse {
  sessionId: string;
  userId: string;
  mode: SessionMode;
  status: SessionStatus;
  taskType: string | null;
  startTime: ISODateTimeString;
  endTime: ISODateTimeString | null;
  durationSeconds: number | null;
  averageAttention: UnitScore | null;
  averageFatigue: UnitScore | null;
  averageDistraction: UnitScore | null;
  averageCognitiveLoad: UnitScore | null;
  totalInterventions: number;
  acceptedInterventions: number;
  liveState: LiveSessionState | null;
}

/* -------------------------------------------------------------------------- */
/* Interventions — shared with ./ws.ts                                        */
/* -------------------------------------------------------------------------- */

/** Intervention types. */
export type InterventionType =
  | "SHORT_WALK"
  | "COFFEE_BREAK"
  | "BREATHING"
  | "NOTIFICATION";

/** User response to an intervention. */
export type InterventionResponseValue = "ACCEPTED" | "DISMISSED" | "SNOOZED";

/* -------------------------------------------------------------------------- */
/* Errors                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Shape of error responses with HTTP status codes 401, 403, 404, 409, 422, and 500.
 */
export interface ApiErrorBody {
  detail: string;
}
