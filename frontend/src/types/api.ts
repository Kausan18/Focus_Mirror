/**
 * REST API types for the FocusMirror backend.
 *
 * SOURCE OF TRUTH: Build_Log.md (DOCS/Build_Log.md on origin/docker-setup).
 * Every type below cites the Build_Log line(s) it comes from.
 *
 * Rules:
 *  - Only fields explicitly documented in Build_Log are typed.
 *  - Request/response bodies whose fields are NOT documented are typed as
 *    `PendingContract<"Name">`. This is a deliberately unusable branded type:
 *    code cannot read or build fields on it, so nobody can accidentally
 *    integrate against a guessed shape. Replace each one once Member 1
 *    confirms the schema.
 */

/* -------------------------------------------------------------------------- */
/* Pending marker                                                             */
/* -------------------------------------------------------------------------- */

/** Marks a contract that exists in Build_Log by name only; fields unconfirmed. */
export type PendingContract<TName extends string> = {
  readonly __pendingContract: TName;
};

/* -------------------------------------------------------------------------- */
/* Shared primitives                                                          */
/* -------------------------------------------------------------------------- */

/** ISO 8601 datetime string (Build_Log L228, L266). */
export type ISODateTimeString = string;

/**
 * Score in the closed range [0.0, 1.0] (Build_Log L275).
 * Not enforced at the type level; documented for readers.
 */
export type UnitScore = number;

/** Header value for authenticated routes: `Authorization: Bearer <jwt>` (Build_Log L501-506). */
export type AuthorizationHeaderValue = `Bearer ${string}`;

/* -------------------------------------------------------------------------- */
/* Endpoint paths (Build_Log L476-499)                                        */
/* Only the endpoints approved for frontend use are listed.                   */
/* -------------------------------------------------------------------------- */

export type ApiEndpoint =
  | "/api/auth/register" //   POST, no auth   (L158, L478)
  | "/api/auth/login" //      POST, no auth   (L159, L479)
  | "/api/auth/me" //         GET,  auth      (L160, L480)
  | "/api/session/start" //   POST, auth      (L236, L481)
  | `/api/session/end/${string}` // POST, auth (L237, L482)
  | "/api/session/current"; //    GET,  auth  (L238, L483)

/* -------------------------------------------------------------------------- */
/* Auth — Build_Log Step 2 (L108-166)                                         */
/* -------------------------------------------------------------------------- */

/**
 * POST /api/auth/register request body (schema `UserCreate`, L35).
 * PENDING: field names/types not documented.
 */
export type RegisterRequest = PendingContract<"UserCreate">;

/**
 * POST /api/auth/register response (returns `UserResponse`, L136).
 * PENDING: `UserResponse` fields not documented.
 * Documented errors: 409 if email already exists (L137, L158).
 */
export type RegisterResponse = PendingContract<"UserResponse">;

/**
 * POST /api/auth/login request body (schema `UserLogin`, L35).
 * PENDING: field names not documented (L139 only shows `login_user(email, password)`
 * as an internal function signature, not the HTTP body).
 */
export type LoginRequest = PendingContract<"UserLogin">;

/**
 * POST /api/auth/login response — "Returns JWT + user" (L159), schema `TokenResponse` (L35).
 * PENDING: token field name, token type field, and nested user shape not documented.
 * Documented errors: 401 for wrong email or password (L140, L159).
 */
export type LoginResponse = PendingContract<"TokenResponse">;

/**
 * GET /api/auth/me response — "Returns current user from token" (L160).
 * PENDING: response schema name and fields not documented.
 * Documented errors: 401 if no token, invalid token or expired token (L152).
 */
export type MeResponse = PendingContract<"AuthMeResponse">;

/** JWT lifetime per Build_Log: 60 minutes, configurable (L131). No refresh endpoint is documented. */
export const DOCUMENTED_JWT_EXPIRY_MINUTES = 60;

/* -------------------------------------------------------------------------- */
/* Sessions — Build_Log Step 3 (L170-244)                                     */
/* -------------------------------------------------------------------------- */

/** Session modes (L215). */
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

/**
 * Session status values. Documented on the `sessions` MongoDB collection (L530)
 * and named as `SessionStatus` in schemas/session.py (L36).
 * NOTE: whether/how this appears in HTTP responses is PENDING (see SessionResponse).
 */
export type SessionStatus = "ACTIVE" | "ENDED";

/**
 * POST /api/session/start request body (L236): `{"mode": "DEEP_WORK"}`.
 * Only `mode` is documented for the request.
 * Documented errors: 409 if the user already has an active session (L193).
 */
export type SessionStartRequest = {
  mode: SessionMode;
};

/**
 * Response of POST /api/session/start, POST /api/session/end/{id} and
 * GET /api/session/current (schema `SessionResponse`, L36, L192-199).
 * PENDING: fields not documented — critically the session ID field name,
 * which is required to build the WebSocket URL.
 * Documented errors: end → 403 if wrong user (L196).
 */
export type SessionResponse = PendingContract<"SessionResponse">;

/** Attention trend values (L224 default "STABLE"; L291 "DECLINING or IMPROVING"). */
export type AttentionTrend = "STABLE" | "DECLINING" | "IMPROVING";

/**
 * Live session state stored in Redis — `LiveSessionState` (L217-230).
 * Declared as a type alias (not an interface) so it is assignable to
 * index-signature types such as `StateUpdatePayload` in ./ws.ts.
 */
export type LiveSessionState = {
  attention: UnitScore;
  fatigue: UnitScore;
  distraction: UnitScore;
  cognitiveLoad: UnitScore;
  attentionTrend: AttentionTrend;
  /** Consecutive seconds with attention < 0.45 (L225, L292). */
  lowAttentionDuration: number;
  /**
   * Documented only as `null` (L226).
   * PENDING: the non-null shape is not documented.
   */
  lastIntervention: PendingContract<"LiveSessionState.lastIntervention"> | null;
  interventionsIgnored: number;
  lastUpdated: ISODateTimeString;
};

/* -------------------------------------------------------------------------- */
/* Interventions — shared with ./ws.ts                                        */
/* -------------------------------------------------------------------------- */

/** Intervention types (interventions collection, L569; example "SHORT_WALK" at L391, L426). */
export type InterventionType =
  | "SHORT_WALK"
  | "COFFEE_BREAK"
  | "BREATHING"
  | "NOTIFICATION";

/** User response to an intervention (L446, L574). */
export type InterventionResponseValue = "ACCEPTED" | "DISMISSED" | "SNOOZED";

/* -------------------------------------------------------------------------- */
/* Errors                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Error response body.
 * PENDING: the error body format is not documented in Build_Log.
 * Only status codes are documented (401, 403, 409, 422 — L137, L140, L152, L193, L196, L275).
 */
export type ApiErrorBody = PendingContract<"ApiErrorBody">;
