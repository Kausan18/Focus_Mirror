/**
 * MOCK DATA — NOT backend messages.
 *
 * Sample WebSocket server messages for UI development, typed against the
 * real protocol types in @/types/ws so they cannot drift from the contract.
 *
 * Included (structure fully documented in Build_Log):
 *   CONNECTED (L420), STATE_UPDATE (L423), INTERVENTION (L426, L387-395),
 *   AGENT_MESSAGE (L432), PONG (L452).
 *
 * Deliberately NOT included (contents undocumented — pending Member 1):
 *   SESSION_END (`summary` contents, L435)
 *   FOCUS_ALERT (`payload` contents and value sets, L429)
 *
 * IDs below are obviously fake placeholders, not real backend IDs.
 */

import type {
  AgentMessage,
  ConnectedMessage,
  InterventionMessage,
  PongMessage,
  StateUpdateMessage,
} from "@/types/ws";
import { MOCK_LIVE_STATES } from "./liveState";

export const MOCK_SESSION_ID = "mock-session-id";

/** Shape from Build_Log L420; message text copied verbatim. */
export const MOCK_CONNECTED: ConnectedMessage = {
  type: "CONNECTED",
  sessionId: MOCK_SESSION_ID,
  message: "WebSocket connection established",
};

/**
 * STATE_UPDATE mocks (L423).
 * ASSUMPTION (mock-only, pending confirmation): the payload carries the full
 * `LiveSessionState` field set. Build_Log elides the payload as "...".
 */
export const MOCK_STATE_UPDATES: readonly StateUpdateMessage[] =
  MOCK_LIVE_STATES.map((state) => ({
    type: "STATE_UPDATE",
    payload: state,
  }));

/** Shape and values from Build_Log L387-395 (type, duration, reason). */
export const MOCK_INTERVENTION: InterventionMessage = {
  type: "INTERVENTION",
  interventionId: "mock-intervention-1",
  recommendation: {
    type: "SHORT_WALK",
    duration: 5,
    reason: "Sustained attention decline for 3 minutes",
  },
};

/** Secondary intervention mock (`BREATHING` with confirmed required `reason`). */
export const MOCK_INTERVENTION_WITHOUT_REASON: InterventionMessage = {
  type: "INTERVENTION",
  interventionId: "mock-intervention-2",
  recommendation: {
    type: "BREATHING",
    duration: 5,
    reason: "Elevated fatigue detected during continuous focus block",
  },
};

/** Shape from Build_Log L432; content adapted from its example. */
export const MOCK_AGENT_MESSAGE: AgentMessage = {
  type: "AGENT_MESSAGE",
  content: "You've been working for 52 minutes. Consider a short break soon.",
};

/** Build_Log L452 */
export const MOCK_PONG: PongMessage = { type: "PONG" };
