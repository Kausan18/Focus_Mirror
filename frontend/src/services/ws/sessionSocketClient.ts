import type {
  AgentMessage,
  ClientMessage,
  ConnectedMessage,
  FocusAlertMessage,
  InterventionMessage,
  InterventionResponseMessage,
  ServerMessage,
  SessionEndMessage,
  StateUpdateMessage,
} from "../../types/ws";

export type SocketConnectionStatus =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnected"
  | "error";

export type SessionSocketClientOptions = {
  sessionId: string;
  jwt: string;
  pingIntervalMs?: number;
  maxReconnectAttempts?: number;
  baseReconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
  onStatusChange?: (status: SocketConnectionStatus) => void;
  onReconnectAttempt?: (attempt: number, maxAttempts: number) => void;
  onMessage?: (message: ServerMessage) => void;
  onMalformedMessage?: (rawMessage: string) => void;
};

const DEFAULT_PING_INTERVAL_MS = 25_000;
const DEFAULT_MAX_RECONNECT_ATTEMPTS = 5;
const DEFAULT_BASE_RECONNECT_DELAY_MS = 1_000;
const DEFAULT_MAX_RECONNECT_DELAY_MS = 16_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isConnectedMessage(value: unknown): value is ConnectedMessage {
  return (
    isRecord(value) &&
    value.type === "CONNECTED" &&
    typeof value.sessionId === "string" &&
    typeof value.message === "string"
  );
}

function isStateUpdateMessage(value: unknown): value is StateUpdateMessage {
  return (
    isRecord(value) &&
    value.type === "STATE_UPDATE" &&
    isRecord(value.payload) &&
    typeof value.payload.attention === "number" &&
    Number.isFinite(value.payload.attention) &&
    typeof value.payload.fatigue === "number" &&
    Number.isFinite(value.payload.fatigue)
  );
}

function isInterventionMessage(value: unknown): value is InterventionMessage {
  return (
    isRecord(value) &&
    value.type === "INTERVENTION" &&
    typeof value.interventionId === "string" &&
    isRecord(value.recommendation) &&
    typeof value.recommendation.type === "string" &&
    typeof value.recommendation.duration === "number" &&
    Number.isFinite(value.recommendation.duration) &&
    (typeof value.recommendation.reason === "undefined" ||
      typeof value.recommendation.reason === "string")
  );
}

function isFocusAlertMessage(value: unknown): value is FocusAlertMessage {
  return (
    isRecord(value) &&
    value.type === "FOCUS_ALERT" &&
    typeof value.alertType === "string" &&
    typeof value.severity === "string" &&
    "payload" in value
  );
}

function isAgentMessage(value: unknown): value is AgentMessage {
  return (
    isRecord(value) &&
    value.type === "AGENT_MESSAGE" &&
    typeof value.content === "string"
  );
}

function isSessionEndMessage(value: unknown): value is SessionEndMessage {
  return (
    isRecord(value) &&
    value.type === "SESSION_END" &&
    "summary" in value
  );
}

function isPongMessage(value: unknown): boolean {
  return isRecord(value) && value.type === "PONG";
}

export function toServerMessage(value: unknown): ServerMessage | null {
  if (isConnectedMessage(value)) {
    return value;
  }

  if (isStateUpdateMessage(value)) {
    return value;
  }

  if (isInterventionMessage(value)) {
    return value;
  }

  if (isFocusAlertMessage(value)) {
    return value;
  }

  if (isAgentMessage(value)) {
    return value;
  }

  if (isSessionEndMessage(value)) {
    return value;
  }

  if (isPongMessage(value)) {
    return { type: "PONG" };
  }

  return null;
}

export function parseServerMessage(raw: string): ServerMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }

  return toServerMessage(parsed);
}

export function computeReconnectDelayMs(
  attempt: number,
  baseDelayMs: number = DEFAULT_BASE_RECONNECT_DELAY_MS,
  maxDelayMs: number = DEFAULT_MAX_RECONNECT_DELAY_MS,
): number {
  const safeAttempt = Math.max(1, attempt);
  const exponential = baseDelayMs * 2 ** (safeAttempt - 1);
  return Math.min(exponential, maxDelayMs);
}

function resolveSocketBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_WS_BASE_URL?.replace(/\/$/, "") ?? "ws://localhost"
  );
}

export function buildSocketUrl(
  sessionId: string,
  jwt: string,
  baseUrlOverride?: string,
): string {
  const baseUrl = (baseUrlOverride ?? resolveSocketBaseUrl()).replace(/\/$/, "");
  const encodedSessionId = encodeURIComponent(sessionId);
  const encodedJwt = encodeURIComponent(jwt);
  return `${baseUrl}/ws/session/${encodedSessionId}?token=${encodedJwt}`;
}

export class SessionSocketClient {
  private socket: WebSocket | null = null;

  private readonly options: SessionSocketClientOptions;

  private wasClosedByClient = false;

  private reconnectAttempt = 0;

  private pingTimer: ReturnType<typeof setInterval> | null = null;

  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: SessionSocketClientOptions) {
    this.options = options;
  }

  private clearPingTimer(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private startPingTimer(): void {
    this.clearPingTimer();
    const intervalMs = this.options.pingIntervalMs ?? DEFAULT_PING_INTERVAL_MS;
    if (intervalMs <= 0) {
      return;
    }

    this.pingTimer = setInterval(() => {
      this.sendMessage({ type: "PING" });
    }, intervalMs);
  }

  private scheduleReconnect(): void {
    const maxAttempts =
      this.options.maxReconnectAttempts ?? DEFAULT_MAX_RECONNECT_ATTEMPTS;

    if (this.wasClosedByClient || this.reconnectAttempt >= maxAttempts) {
      this.options.onStatusChange?.("error");
      return;
    }

    this.reconnectAttempt += 1;
    const delayMs = computeReconnectDelayMs(
      this.reconnectAttempt,
      this.options.baseReconnectDelayMs,
      this.options.maxReconnectDelayMs,
    );

    this.options.onStatusChange?.("reconnecting");
    this.options.onReconnectAttempt?.(this.reconnectAttempt, maxAttempts);

    this.clearReconnectTimer();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.wasClosedByClient) {
        this.openSocket(true);
      }
    }, delayMs);
  }

  private openSocket(isReconnect: boolean): void {
    if (
      this.socket &&
      (this.socket.readyState === WebSocket.OPEN ||
        this.socket.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    this.options.onStatusChange?.(isReconnect ? "reconnecting" : "connecting");

    const socketUrl = buildSocketUrl(this.options.sessionId, this.options.jwt);
    const socket = new WebSocket(socketUrl);
    this.socket = socket;

    socket.onopen = () => {
      if (this.socket !== socket) {
        return;
      }
      this.reconnectAttempt = 0;
      this.options.onStatusChange?.("connected");
      this.startPingTimer();
    };

    socket.onerror = () => {
      if (this.socket !== socket) {
        return;
      }
      // Browser fires `onclose` immediately after `onerror`; backoff runs there.
    };

    socket.onclose = () => {
      if (this.socket !== socket) {
        return;
      }
      this.clearPingTimer();
      this.socket = null;

      if (this.wasClosedByClient) {
        this.options.onStatusChange?.("disconnected");
        return;
      }

      this.scheduleReconnect();
    };

    socket.onmessage = (event) => {
      if (typeof event.data !== "string") {
        return;
      }

      const serverMessage = parseServerMessage(event.data);
      if (!serverMessage) {
        this.options.onMalformedMessage?.(event.data);
        return;
      }

      this.options.onMessage?.(serverMessage);
    };
  }

  connect(): void {
    this.wasClosedByClient = false;
    this.reconnectAttempt = 0;
    this.clearReconnectTimer();
    this.openSocket(false);
  }

  retry(): void {
    this.disconnect();
    this.connect();
  }

  disconnect(): void {
    this.wasClosedByClient = true;
    this.clearPingTimer();
    this.clearReconnectTimer();

    if (!this.socket) {
      return;
    }

    const activeSocket = this.socket;
    this.socket = null;
    activeSocket.onopen = null;
    activeSocket.onmessage = null;
    activeSocket.onerror = null;
    activeSocket.onclose = null;
    activeSocket.close();
  }

  sendMessage(message: ClientMessage): boolean {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return false;
    }

    this.socket.send(JSON.stringify(message));
    return true;
  }

  sendInterventionResponse(
    interventionId: string,
    response: InterventionResponseMessage["payload"]["response"],
  ): boolean {
    return this.sendMessage({
      type: "INTERVENTION_RESPONSE",
      payload: {
        interventionId,
        response,
      },
    });
  }
}
