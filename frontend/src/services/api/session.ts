import { ApiError, apiRequest } from "./client.ts";
import type { SessionMode } from "../../types/api.ts";

export type { SessionMode };

export interface SessionResponse {
  sessionId: string;
  userId: string;
  mode: string;
  status: "ACTIVE" | "ENDED";
  taskType: string | null;
  startTime: string;
  endTime: string | null;
  durationSeconds: number | null;
  averageAttention: number | null;
  averageFatigue: number | null;
  averageDistraction: number | null;
  averageCognitiveLoad: number | null;
  totalInterventions: number;
  acceptedInterventions: number;
  liveState: object | null;
}

export async function startSession(
  mode: SessionMode,
  jwt: string,
): Promise<SessionResponse> {
  return apiRequest<SessionResponse>("/api/session/start", {
    method: "POST",
    body: { mode },
    jwt,
  });
}

export async function endSession(
  sessionId: string,
  jwt: string,
): Promise<SessionResponse> {
  return apiRequest<SessionResponse>(
    `/api/session/end/${encodeURIComponent(sessionId)}`,
    {
      method: "POST",
      jwt,
    },
  );
}

export async function getCurrentSession(
  jwt: string,
): Promise<SessionResponse | null> {
  try {
    return await apiRequest<SessionResponse>("/api/session/current", { jwt });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null;
    }

    throw error;
  }
}

export async function getSessionHistory(
  jwt: string,
): Promise<SessionResponse[]> {
  return apiRequest<SessionResponse[]>("/api/session/history", {
    method: "GET",
    jwt,
  });
}
