/**
 * Mock data entry point.
 *
 * Everything exported from src/mocks is LOCAL SAMPLE DATA, never a backend
 * response. Real backend data must flow only through the API / WebSocket
 * clients (added in later stages). Code should check `MOCKS_ENABLED` and keep
 * mock and real paths visibly separate.
 */

/** Enabled only when NEXT_PUBLIC_USE_MOCKS is exactly "true". */
export const MOCKS_ENABLED = process.env.NEXT_PUBLIC_USE_MOCKS === "true";

export { MOCK_LIVE_STATES } from "./liveState";
export {
  MOCK_AGENT_MESSAGE,
  MOCK_CONNECTED,
  MOCK_INTERVENTION,
  MOCK_INTERVENTION_WITHOUT_REASON,
  MOCK_PONG,
  MOCK_SESSION_ID,
  MOCK_STATE_UPDATES,
} from "./wsEvents";
