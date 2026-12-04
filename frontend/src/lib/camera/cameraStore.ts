/**
 * Module-scoped persistent camera controller.
 *
 * Keeps the active MediaStream and local RTCPeerConnection alive across
 * Next.js client-side navigation (Command Center <-> History <-> Analytics <-> Settings)
 * without re-requesting camera permissions or creating duplicate streams.
 *
 * Tracks are stopped and released only when:
 *   - the user explicitly clicks Stop Camera (`stopCamera`)
 *   - the user takes a break (`pauseForBreak`)
 *   - the user logs out (`stopCamera`)
 *   - the browser tab is unloaded (`pagehide`)
 */

export type PersistentCameraStatus =
  | "idle"
  | "requesting"
  | "streaming"
  | "paused_for_break"
  | "stopped"
  | "denied"
  | "unsupported"
  | "error";

export type PersistentWebRtcStatus =
  | "not-started"
  | "local-ready"
  | "not-supported";

export type CameraSnapshot = {
  status: PersistentCameraStatus;
  webrtcStatus: PersistentWebRtcStatus;
  errorMessage: string | null;
  hasActiveStream: boolean;
};

const SERVER_CAMERA_SNAPSHOT: CameraSnapshot = {
  status: "idle",
  webrtcStatus: "not-started",
  errorMessage: null,
  hasActiveStream: false,
};

function stopStreamTracks(stream: MediaStream | null): void {
  if (!stream) {
    return;
  }

  for (const track of stream.getTracks()) {
    track.stop();
  }
}

class PersistentCameraStore {
  private snapshot: CameraSnapshot = { ...SERVER_CAMERA_SNAPSHOT };

  private stream: MediaStream | null = null;

  private peerConnection: RTCPeerConnection | null = null;

  private listeners = new Set<() => void>();

  private pageUnloadBound = false;

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private update(patch: Partial<CameraSnapshot>): void {
    this.snapshot = {
      ...this.snapshot,
      ...patch,
    };
    this.emit();
  }

  private bindPageUnload(): void {
    if (this.pageUnloadBound || typeof window === "undefined") {
      return;
    }

    this.pageUnloadBound = true;
    window.addEventListener("pagehide", () => {
      this.releaseMediaResources();
    });
  }

  private releaseMediaResources(): void {
    stopStreamTracks(this.stream);
    this.stream = null;

    if (this.peerConnection) {
      this.peerConnection.close();
      this.peerConnection = null;
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.bindPageUnload();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): CameraSnapshot => {
    return this.snapshot;
  };

  getServerSnapshot = (): CameraSnapshot => {
    return SERVER_CAMERA_SNAPSHOT;
  };

  getActiveStream(): MediaStream | null {
    return this.stream;
  }

  async startCamera(): Promise<boolean> {
    this.bindPageUnload();

    // Prevent duplicate streams if already active or requesting.
    if (this.stream && this.snapshot.status === "streaming") {
      return true;
    }

    if (this.snapshot.status === "requesting") {
      return false;
    }

    const supportsMediaDevices =
      typeof navigator !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia);

    if (!supportsMediaDevices) {
      this.update({
        status: "unsupported",
        errorMessage:
          "Camera APIs are unavailable in this browser or execution context.",
        hasActiveStream: false,
      });
      return false;
    }

    this.update({
      status: "requesting",
      errorMessage: null,
    });

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      });

      this.releaseMediaResources();
      this.stream = stream;

      let webrtcStatus: PersistentWebRtcStatus = "not-supported";
      if (typeof RTCPeerConnection !== "undefined") {
        const connection = new RTCPeerConnection();
        for (const track of stream.getTracks()) {
          connection.addTrack(track, stream);
        }
        this.peerConnection = connection;
        webrtcStatus = "local-ready";
      }

      this.update({
        status: "streaming",
        webrtcStatus,
        errorMessage: null,
        hasActiveStream: true,
      });
      return true;
    } catch (error) {
      this.releaseMediaResources();

      if (error instanceof DOMException) {
        if (
          error.name === "NotAllowedError" ||
          error.name === "SecurityError"
        ) {
          this.update({
            status: "denied",
            webrtcStatus: "not-started",
            errorMessage:
              "Camera permission was denied. Allow camera access and retry. Monitoring was not started.",
            hasActiveStream: false,
          });
          return false;
        }

        if (error.name === "NotFoundError") {
          this.update({
            status: "error",
            webrtcStatus: "not-started",
            errorMessage:
              "No camera device is available. Connect a camera and retry.",
            hasActiveStream: false,
          });
          return false;
        }

        if (error.name === "NotReadableError") {
          this.update({
            status: "error",
            webrtcStatus: "not-started",
            errorMessage: "Camera is currently in use by another application.",
            hasActiveStream: false,
          });
          return false;
        }
      }

      this.update({
        status: "error",
        webrtcStatus: "not-started",
        errorMessage: "Unable to start camera preview due to a device error.",
        hasActiveStream: false,
      });
      return false;
    }
  }

  /**
   * Releases camera hardware during a break without ending the session.
   */
  pauseForBreak(): void {
    this.releaseMediaResources();
    this.update({
      status: "paused_for_break",
      webrtcStatus: "not-started",
      errorMessage: null,
      hasActiveStream: false,
    });
  }

  /**
   * Explicitly stops camera and releases all hardware resources.
   */
  stopCamera(): void {
    const hadResources =
      this.stream !== null ||
      this.peerConnection !== null ||
      this.snapshot.status === "streaming" ||
      this.snapshot.status === "paused_for_break";

    this.releaseMediaResources();
    if (!hadResources && this.snapshot.status === "idle") {
      return;
    }

    this.update({
      status: "stopped",
      webrtcStatus: "not-started",
      errorMessage: null,
      hasActiveStream: false,
    });
  }
}

export const cameraStore = new PersistentCameraStore();
