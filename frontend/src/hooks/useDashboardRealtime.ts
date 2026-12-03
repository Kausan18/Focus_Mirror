"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { getJwt } from "@/lib/auth/jwt";
import {
  MOCK_AGENT_MESSAGE,
  MOCK_INTERVENTION,
  MOCK_LIVE_STATES,
  MOCK_STATE_UPDATES,
  MOCKS_ENABLED,
} from "@/mocks";
import {
  SessionSocketClient,
  type SocketConnectionStatus,
} from "@/services/ws/sessionSocketClient";
import type {
  AttentionTrend,
  InterventionResponseValue,
  LiveSessionState,
  SessionStatus,
} from "@/types/api";
import type {
  FocusAlertMessage,
  InterventionMessage,
  ServerMessage,
  StateUpdatePayload,
} from "@/types/ws";

export type DashboardMode = "mock" | "live";

export type MissingLiveRequirement = "jwt" | "sessionId" | null;

export type DashboardStreamEvent = {
  id: string;
  type:
    | "CONNECTED"
    | "INTERVENTION"
    | "FOCUS_ALERT"
    | "AGENT_MESSAGE"
    | "SESSION_END"
    | "SYSTEM";
  message: string;
  time: string;
};

type UseDashboardRealtimeOptions = {
  mode: DashboardMode;
  sessionId: string | null;
  enabled?: boolean;
};

export type InterventionResponseState = {
  status: "idle" | "sending" | "sent" | "error";
  lastResponse: InterventionResponseValue | null;
  errorMessage: string | null;
};

export type ActiveIntervention = {
  interventionId: string;
  recommendation: InterventionMessage["recommendation"];
  receivedAt: string;
};

export type ActiveFocusAlert = {
  id: string;
  alertType: string;
  severity: string;
  payload: unknown;
  receivedAt: string;
  isDemo?: boolean;
};

type DashboardRealtimeState = {
  mode: DashboardMode;
  connectionStatus: SocketConnectionStatus;
  reconnectInfo: { attempt: number; maxAttempts: number } | null;
  series: LiveSessionState[];
  events: DashboardStreamEvent[];
  sessionStatus: SessionStatus;
  errorMessage: string | null;
  missingRequirement: MissingLiveRequirement;
  malformedMessageCount: number;
  activeIntervention: ActiveIntervention | null;
  interventionResponseState: InterventionResponseState;
  focusAlerts: ActiveFocusAlert[];
};

type DashboardAction =
  | { type: "reset"; mode: DashboardMode }
  | { type: "setStatus"; status: SocketConnectionStatus }
  | {
      type: "setReconnectInfo";
      info: { attempt: number; maxAttempts: number } | null;
    }
  | {
      type: "setError";
      errorMessage: string | null;
      missingRequirement?: MissingLiveRequirement;
    }
  | { type: "incrementMalformed" }
  | { type: "setSeries"; series: LiveSessionState[] }
  | { type: "appendSeries"; payload: StateUpdatePayload }
  | {
      type: "appendEvent";
      event: Omit<DashboardStreamEvent, "id">;
    }
  | { type: "setSessionStatus"; status: SessionStatus }
  | { type: "setActiveIntervention"; intervention: ActiveIntervention | null }
  | {
      type: "setInterventionResponseState";
      interventionResponseState: InterventionResponseState;
    }
  | { type: "pushFocusAlert"; alert: ActiveFocusAlert }
  | { type: "dismissFocusAlert"; id: string };

const MAX_HISTORY_POINTS = 24;
const MAX_EVENTS = 12;
const MAX_ACTIVE_ALERTS = 5;

const DEFAULT_INTERVENTION_RESPONSE_STATE: InterventionResponseState = {
  status: "idle",
  lastResponse: null,
  errorMessage: null,
};

/**
 * Local demo alert using the single documented example shape from Build_Log L429
 * (`alertType: "SUSTAINED_DROP"`, `severity: "HIGH"`). Clearly flagged `isDemo: true`.
 */
const DEMO_FOCUS_ALERT: ActiveFocusAlert = {
  id: "demo-focus-alert-1",
  alertType: "SUSTAINED_DROP",
  severity: "HIGH",
  payload: {
    attention: MOCK_LIVE_STATES[2].attention,
    lowAttentionDuration: MOCK_LIVE_STATES[2].lowAttentionDuration,
  },
  receivedAt: MOCK_LIVE_STATES[2].lastUpdated,
  isDemo: true,
};

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isAttentionTrend(value: unknown): value is AttentionTrend {
  return value === "STABLE" || value === "DECLINING" || value === "IMPROVING";
}

function asLiveState(
  payload: StateUpdatePayload,
  previous: LiveSessionState | null,
): LiveSessionState {
  return {
    attention: payload.attention,
    fatigue: payload.fatigue,
    distraction: isNumber(payload.distraction)
      ? payload.distraction
      : previous?.distraction ?? 0,
    cognitiveLoad: isNumber(payload.cognitiveLoad)
      ? payload.cognitiveLoad
      : previous?.cognitiveLoad ?? 0,
    attentionTrend: isAttentionTrend(payload.attentionTrend)
      ? payload.attentionTrend
      : previous?.attentionTrend ?? "STABLE",
    lowAttentionDuration: isNumber(payload.lowAttentionDuration)
      ? payload.lowAttentionDuration
      : previous?.lowAttentionDuration ?? 0,
    // Build_Log documents null as the known value; keep null until backend confirms shape.
    lastIntervention: null,
    interventionsIgnored: isNumber(payload.interventionsIgnored)
      ? payload.interventionsIgnored
      : previous?.interventionsIgnored ?? 0,
    lastUpdated:
      typeof payload.lastUpdated === "string"
        ? payload.lastUpdated
        : previous?.lastUpdated ?? new Date().toISOString(),
  };
}

function createInitialState(mode: DashboardMode): DashboardRealtimeState {
  return {
    mode,
    connectionStatus: mode === "mock" ? "connected" : "disconnected",
    reconnectInfo: null,
    series: mode === "mock" ? [MOCK_LIVE_STATES[0]] : [],
    events: [],
    sessionStatus: "ACTIVE",
    errorMessage: null,
    missingRequirement: null,
    malformedMessageCount: 0,
    activeIntervention: null,
    interventionResponseState: DEFAULT_INTERVENTION_RESPONSE_STATE,
    focusAlerts: [],
  };
}

function reduceState(
  state: DashboardRealtimeState,
  action: DashboardAction,
): DashboardRealtimeState {
  if (action.type === "reset") {
    return createInitialState(action.mode);
  }

  if (action.type === "setStatus") {
    return {
      ...state,
      connectionStatus: action.status,
    };
  }

  if (action.type === "setReconnectInfo") {
    return {
      ...state,
      reconnectInfo: action.info,
    };
  }

  if (action.type === "setError") {
    return {
      ...state,
      errorMessage: action.errorMessage,
      missingRequirement:
        action.missingRequirement !== undefined
          ? action.missingRequirement
          : state.missingRequirement,
    };
  }

  if (action.type === "incrementMalformed") {
    return {
      ...state,
      malformedMessageCount: state.malformedMessageCount + 1,
    };
  }

  if (action.type === "setSeries") {
    return {
      ...state,
      series: action.series.slice(-MAX_HISTORY_POINTS),
    };
  }

  if (action.type === "appendSeries") {
    const previous = state.series[state.series.length - 1] ?? null;
    const next = asLiveState(action.payload, previous);
    return {
      ...state,
      series: [...state.series, next].slice(-MAX_HISTORY_POINTS),
    };
  }

  if (action.type === "appendEvent") {
    return {
      ...state,
      events: [
        {
          ...action.event,
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        },
        ...state.events,
      ].slice(0, MAX_EVENTS),
    };
  }

  if (action.type === "setActiveIntervention") {
    return {
      ...state,
      activeIntervention: action.intervention,
      interventionResponseState: DEFAULT_INTERVENTION_RESPONSE_STATE,
    };
  }

  if (action.type === "setInterventionResponseState") {
    return {
      ...state,
      interventionResponseState: action.interventionResponseState,
    };
  }

  if (action.type === "pushFocusAlert") {
    return {
      ...state,
      focusAlerts: [action.alert, ...state.focusAlerts].slice(
        0,
        MAX_ACTIVE_ALERTS,
      ),
    };
  }

  if (action.type === "dismissFocusAlert") {
    return {
      ...state,
      focusAlerts: state.focusAlerts.filter((alert) => alert.id !== action.id),
    };
  }

  return {
    ...state,
    sessionStatus: action.status,
  };
}

export function useDashboardRealtime({
  mode,
  sessionId,
  enabled = true,
}: UseDashboardRealtimeOptions): DashboardRealtimeState & {
  respondToIntervention: (response: InterventionResponseValue) => Promise<void>;
  dismissFocusAlert: (id: string) => void;
  reconnect: () => void;
} {
  const [state, dispatch] = useReducer(reduceState, createInitialState(mode));
  const [reconnectNonce, setReconnectNonce] = useState(0);
  const socketClientRef = useRef<SessionSocketClient | null>(null);

  const reconnect = useCallback(() => {
    setReconnectNonce((count) => count + 1);
  }, []);

  const dismissFocusAlert = useCallback((id: string) => {
    dispatch({ type: "dismissFocusAlert", id });
  }, []);

  useEffect(() => {
    dispatch({ type: "reset", mode });
    socketClientRef.current = null;

    if (!enabled) {
      return;
    }

    if (mode === "mock") {
      const safeSeries = MOCK_STATE_UPDATES.reduce<LiveSessionState[]>(
        (accumulator, message) => {
          const previous = accumulator[accumulator.length - 1] ?? null;
          accumulator.push(asLiveState(message.payload, previous));
          return accumulator;
        },
        [],
      );

      dispatch({ type: "setSeries", series: safeSeries });
      dispatch({
        type: "appendEvent",
        event: {
          type: "SYSTEM",
          message:
            "Demo replay mode is active. Displaying local sample telemetry with no live backend connection.",
          time: MOCK_LIVE_STATES[0].lastUpdated,
        },
      });
      dispatch({
        type: "pushFocusAlert",
        alert: DEMO_FOCUS_ALERT,
      });
      dispatch({
        type: "appendEvent",
        event: {
          type: "FOCUS_ALERT",
          message: `Demo alert: ${DEMO_FOCUS_ALERT.alertType} (${DEMO_FOCUS_ALERT.severity})`,
          time: DEMO_FOCUS_ALERT.receivedAt,
        },
      });
      dispatch({
        type: "appendEvent",
        event: {
          type: "INTERVENTION",
          message: `Demo intervention: ${MOCK_INTERVENTION.recommendation.type}`,
          time: MOCK_LIVE_STATES[2].lastUpdated,
        },
      });
      dispatch({
        type: "setActiveIntervention",
        intervention: {
          interventionId: MOCK_INTERVENTION.interventionId,
          recommendation: {
            type: MOCK_INTERVENTION.recommendation.type,
            duration: MOCK_INTERVENTION.recommendation.duration,
            reason: MOCK_INTERVENTION.recommendation.reason,
          },
          receivedAt: MOCK_LIVE_STATES[2].lastUpdated,
        },
      });
      dispatch({
        type: "appendEvent",
        event: {
          type: "AGENT_MESSAGE",
          message: MOCK_AGENT_MESSAGE.content,
          time: MOCK_LIVE_STATES[3].lastUpdated,
        },
      });
      return;
    }

    const jwt = getJwt();
    if (!jwt) {
      dispatch({ type: "setStatus", status: "error" });
      dispatch({
        type: "setError",
        errorMessage:
          "No JWT found. Sign in first before starting a live session stream.",
        missingRequirement: "jwt",
      });
      return;
    }

    if (!sessionId) {
      dispatch({ type: "setStatus", status: "error" });
      dispatch({
        type: "setError",
        errorMessage:
          "Missing sessionId query parameter for live WebSocket mode.",
        missingRequirement: "sessionId",
      });
      return;
    }

    const client = new SessionSocketClient({
      sessionId,
      jwt,
      onStatusChange: (status) => {
        dispatch({ type: "setStatus", status });
        if (status === "connected") {
          dispatch({ type: "setReconnectInfo", info: null });
          dispatch({
            type: "setError",
            errorMessage: null,
            missingRequirement: null,
          });
        } else if (status === "error") {
          dispatch({ type: "setReconnectInfo", info: null });
          dispatch({
            type: "setError",
            errorMessage:
              "Unable to reach the live session WebSocket after automatic retries. Confirm the backend is running and the session is active, then retry.",
            missingRequirement: null,
          });
        }
      },
      onReconnectAttempt: (attempt, maxAttempts) => {
        dispatch({ type: "setReconnectInfo", info: { attempt, maxAttempts } });
      },
      onMalformedMessage: () => {
        dispatch({ type: "incrementMalformed" });
      },
      onMessage: (message: ServerMessage) => {
        if (message.type === "CONNECTED") {
          dispatch({
            type: "appendEvent",
            event: {
              type: "CONNECTED",
              message: message.message,
              time: new Date().toISOString(),
            },
          });
          return;
        }

        if (message.type === "STATE_UPDATE") {
          dispatch({ type: "appendSeries", payload: message.payload });
          return;
        }

        if (message.type === "FOCUS_ALERT") {
          const alertMessage: FocusAlertMessage = message;
          const nowIso = new Date().toISOString();
          dispatch({
            type: "pushFocusAlert",
            alert: {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              alertType: alertMessage.alertType,
              severity: alertMessage.severity,
              payload: alertMessage.payload,
              receivedAt: nowIso,
            },
          });
          dispatch({
            type: "appendEvent",
            event: {
              type: "FOCUS_ALERT",
              message: `${alertMessage.alertType} (${alertMessage.severity})`,
              time: nowIso,
            },
          });
          return;
        }

        if (message.type === "INTERVENTION") {
          dispatch({
            type: "setActiveIntervention",
            intervention: {
              interventionId: message.interventionId,
              recommendation: {
                type: message.recommendation.type,
                duration: message.recommendation.duration,
                reason: message.recommendation.reason,
              },
              receivedAt: new Date().toISOString(),
            },
          });
          dispatch({
            type: "appendEvent",
            event: {
              type: "INTERVENTION",
              message: `${message.recommendation.type} (${message.recommendation.duration}m)`,
              time: new Date().toISOString(),
            },
          });
          return;
        }

        if (message.type === "AGENT_MESSAGE") {
          dispatch({
            type: "appendEvent",
            event: {
              type: "AGENT_MESSAGE",
              message: message.content,
              time: new Date().toISOString(),
            },
          });
          return;
        }

        if (message.type === "SESSION_END") {
          dispatch({ type: "setSessionStatus", status: "ENDED" });
          dispatch({
            type: "appendEvent",
            event: {
              type: "SESSION_END",
              message: "Session ended by server event.",
              time: new Date().toISOString(),
            },
          });
        }
      },
    });

    socketClientRef.current = client;
    client.connect();

    return () => {
      socketClientRef.current = null;
      client.disconnect();
    };
  }, [mode, sessionId, enabled, reconnectNonce]);

  const respondToIntervention = useCallback(
    async (response: InterventionResponseValue): Promise<void> => {
      const activeIntervention = state.activeIntervention;
      if (!activeIntervention) {
        dispatch({
          type: "setInterventionResponseState",
          interventionResponseState: {
            status: "error",
            lastResponse: null,
            errorMessage: "No active intervention is available to respond to.",
          },
        });
        return;
      }

      dispatch({
        type: "setInterventionResponseState",
        interventionResponseState: {
          status: "sending",
          lastResponse: null,
          errorMessage: null,
        },
      });

      if (mode === "mock") {
        dispatch({
          type: "setInterventionResponseState",
          interventionResponseState: {
            status: "sent",
            lastResponse: response,
            errorMessage: null,
          },
        });
        dispatch({
          type: "appendEvent",
          event: {
            type: "SYSTEM",
            message: `Demo intervention response recorded locally: ${response}`,
            time: new Date().toISOString(),
          },
        });
        return;
      }

      const client = socketClientRef.current;
      const didSend = client?.sendInterventionResponse(
        activeIntervention.interventionId,
        response,
      );

      if (!didSend) {
        dispatch({
          type: "setInterventionResponseState",
          interventionResponseState: {
            status: "error",
            lastResponse: null,
            errorMessage:
              "Unable to send response. Ensure the live WebSocket is connected.",
          },
        });
        return;
      }

      dispatch({
        type: "setInterventionResponseState",
        interventionResponseState: {
          status: "sent",
          lastResponse: response,
          errorMessage: null,
        },
      });
      dispatch({
        type: "appendEvent",
        event: {
          type: "SYSTEM",
          message: `Intervention response sent: ${response}`,
          time: new Date().toISOString(),
        },
      });
    },
    [mode, state.activeIntervention],
  );

  return useMemo(
    () => ({
      ...state,
      mode,
      respondToIntervention,
      dismissFocusAlert,
      reconnect,
    }),
    [dismissFocusAlert, mode, reconnect, respondToIntervention, state],
  );
}

export function resolveDashboardMode(rawMode: string | null): DashboardMode {
  if (rawMode === "mock") {
    return "mock";
  }

  if (rawMode === "live") {
    return "live";
  }

  return MOCKS_ENABLED ? "mock" : "live";
}
