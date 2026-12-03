import type { SessionMode } from "../../types/api";

export type DemoSessionPhase =
  | "idle"
  | "starting"
  | "active"
  | "ending"
  | "ended"
  | "error";

export type DemoSessionState = {
  phase: DemoSessionPhase;
  selectedMode: SessionMode;
  activeSessionId: string | null;
  startedAtIso: string | null;
  endedAtIso: string | null;
  elapsedSeconds: number;
  confirmingEnd: boolean;
  errorMessage: string | null;
};

export type DemoSessionAction =
  | { type: "selectMode"; mode: SessionMode }
  | { type: "startRequested" }
  | { type: "startSucceeded"; sessionId: string; startedAtIso: string }
  | { type: "startFailed"; message: string }
  | { type: "tick" }
  | { type: "openEndConfirm" }
  | { type: "cancelEndConfirm" }
  | { type: "endRequested" }
  | { type: "endSucceeded"; endedAtIso: string }
  | { type: "endFailed"; message: string }
  | { type: "reset" };

export const SESSION_MODE_METADATA: Record<
  SessionMode,
  { label: string; description: string }
> = {
  DEEP_WORK: {
    label: "Deep Work",
    description: "Uninterrupted complex problem-solving",
  },
  STUDY: {
    label: "Study",
    description: "Reading, note-taking, and retention",
  },
  WORK: {
    label: "Work",
    description: "General knowledge work and execution",
  },
  MEETING: {
    label: "Meeting",
    description: "Active listening and collaboration",
  },
  VIGILANCE: {
    label: "Vigilance",
    description: "Sustained monitoring and high alertness",
  },
  CUSTOM: {
    label: "Custom",
    description: "Flexible user-defined focus block",
  },
};

export function createInitialDemoSessionState(
  initialMode: SessionMode = "DEEP_WORK",
): DemoSessionState {
  return {
    phase: "idle",
    selectedMode: initialMode,
    activeSessionId: null,
    startedAtIso: null,
    endedAtIso: null,
    elapsedSeconds: 0,
    confirmingEnd: false,
    errorMessage: null,
  };
}

export function reduceDemoSession(
  state: DemoSessionState,
  action: DemoSessionAction,
): DemoSessionState {
  if (action.type === "selectMode") {
    if (state.phase === "active" || state.phase === "starting" || state.phase === "ending") {
      return state;
    }

    return {
      ...state,
      selectedMode: action.mode,
      errorMessage: null,
    };
  }

  if (action.type === "startRequested") {
    if (state.phase === "active" || state.phase === "starting") {
      return {
        ...state,
        errorMessage: "A demo session is already active. End it before starting a new one.",
      };
    }

    return {
      ...state,
      phase: "starting",
      confirmingEnd: false,
      errorMessage: null,
    };
  }

  if (action.type === "startSucceeded") {
    return {
      ...state,
      phase: "active",
      activeSessionId: action.sessionId,
      startedAtIso: action.startedAtIso,
      endedAtIso: null,
      elapsedSeconds: 0,
      confirmingEnd: false,
      errorMessage: null,
    };
  }

  if (action.type === "startFailed") {
    return {
      ...state,
      phase: "error",
      confirmingEnd: false,
      errorMessage: action.message,
    };
  }

  if (action.type === "tick") {
    if (state.phase !== "active") {
      return state;
    }

    return {
      ...state,
      elapsedSeconds: state.elapsedSeconds + 1,
    };
  }

  if (action.type === "openEndConfirm") {
    if (state.phase !== "active") {
      return state;
    }

    return {
      ...state,
      confirmingEnd: true,
    };
  }

  if (action.type === "cancelEndConfirm") {
    return {
      ...state,
      confirmingEnd: false,
    };
  }

  if (action.type === "endRequested") {
    if (state.phase !== "active") {
      return state;
    }

    return {
      ...state,
      phase: "ending",
      confirmingEnd: false,
      errorMessage: null,
    };
  }

  if (action.type === "endSucceeded") {
    return {
      ...state,
      phase: "ended",
      endedAtIso: action.endedAtIso,
      confirmingEnd: false,
      errorMessage: null,
    };
  }

  if (action.type === "endFailed") {
    return {
      ...state,
      phase: "error",
      confirmingEnd: false,
      errorMessage: action.message,
    };
  }

  return createInitialDemoSessionState(state.selectedMode);
}
