"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

type CameraStatus =
  | "idle"
  | "requesting"
  | "streaming"
  | "stopped"
  | "denied"
  | "unsupported"
  | "error";

type WebRtcStatus = "not-started" | "local-ready" | "not-supported";

type CameraMonitorProps = {
  isDemoMode?: boolean;
  onCameraStarted?: () => void;
  onCameraStopped?: () => void;
  onCameraError?: (message: string) => void;
};

function subscribeNoop(): () => void {
  return () => {};
}

function getMediaDevicesSupport(): boolean {
  return (
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

function getServerMediaDevicesSupport(): boolean {
  return true;
}

function stopStream(stream: MediaStream | null): void {
  if (!stream) {
    return;
  }

  for (const track of stream.getTracks()) {
    track.stop();
  }
}

function getCameraStatusDisplay(status: CameraStatus): {
  label: string;
  pillClass: string;
  dotClass: string;
  overlayTitle: string;
  overlayDetail: string;
} {
  switch (status) {
    case "streaming":
      return {
        label: "Camera active",
        pillClass: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
        dotClass: "bg-emerald-400 animate-pulse",
        overlayTitle: "Camera active",
        overlayDetail: "Local preview running",
      };
    case "requesting":
      return {
        label: "Requesting permission",
        pillClass: "border-amber-400/30 bg-amber-400/10 text-amber-200",
        dotClass: "bg-amber-400 animate-pulse",
        overlayTitle: "Requesting camera permission...",
        overlayDetail: "Allow browser camera access to start local preview",
      };
    case "denied":
      return {
        label: "Permission denied",
        pillClass: "border-rose-400/30 bg-rose-400/10 text-rose-200",
        dotClass: "bg-rose-400",
        overlayTitle: "Camera permission denied",
        overlayDetail: "Enable camera access in your browser settings and retry",
      };
    case "stopped":
      return {
        label: "Camera stopped",
        pillClass: "border-white/[0.12] bg-white/[0.05] text-slate-300",
        dotClass: "bg-slate-400",
        overlayTitle: "Camera stopped",
        overlayDetail: "Local preview ended and media tracks released",
      };
    case "unsupported":
      return {
        label: "Camera unavailable",
        pillClass: "border-amber-400/30 bg-amber-400/10 text-amber-200",
        dotClass: "bg-amber-400",
        overlayTitle: "Camera API unavailable",
        overlayDetail: "getUserMedia is not supported in this browser context",
      };
    case "error":
      return {
        label: "Camera error",
        pillClass: "border-rose-400/30 bg-rose-400/10 text-rose-200",
        dotClass: "bg-rose-400",
        overlayTitle: "Unable to access camera",
        overlayDetail: "Check that a camera is connected and not in use",
      };
    case "idle":
    default:
      return {
        label: "Camera inactive",
        pillClass: "border-white/[0.1] bg-background text-slate-300",
        dotClass: "bg-slate-500",
        overlayTitle: "Camera inactive",
        overlayDetail: "Switch on the camera to begin local preview",
      };
  }
}

export function CameraMonitor({
  isDemoMode = false,
  onCameraStarted,
  onCameraStopped,
  onCameraError,
}: CameraMonitorProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const onCameraStoppedRef = useRef(onCameraStopped);

  useEffect(() => {
    onCameraStoppedRef.current = onCameraStopped;
  }, [onCameraStopped]);

  const [cameraStatus, setCameraStatus] = useState<CameraStatus>("idle");
  const [webrtcStatus, setWebrtcStatus] = useState<WebRtcStatus>("not-started");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const supportsMediaDevices = useSyncExternalStore(
    subscribeNoop,
    getMediaDevicesSupport,
    getServerMediaDevicesSupport,
  );

  const supportsPeerConnection = typeof RTCPeerConnection !== "undefined";

  function cleanupMediaResources(): void {
    stopStream(streamRef.current);
    streamRef.current = null;

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    if (peerConnectionRef.current) {
      peerConnectionRef.current.close();
      peerConnectionRef.current = null;
    }
  }

  useEffect(() => {
    return () => {
      const wasStreaming = streamRef.current !== null;
      cleanupMediaResources();
      if (wasStreaming) {
        onCameraStoppedRef.current?.();
      }
    };
  }, []);

  async function startCamera(): Promise<void> {
    if (!supportsMediaDevices) {
      const msg =
        "Camera APIs are unavailable in this browser or execution context.";
      setCameraStatus("unsupported");
      setErrorMessage(msg);
      onCameraError?.(msg);
      return;
    }

    setCameraStatus("requesting");
    setErrorMessage(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      });

      cleanupMediaResources();

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }

      if (supportsPeerConnection) {
        const connection = new RTCPeerConnection();
        for (const track of stream.getTracks()) {
          connection.addTrack(track, stream);
        }
        peerConnectionRef.current = connection;
        setWebrtcStatus("local-ready");
      } else {
        setWebrtcStatus("not-supported");
      }

      setCameraStatus("streaming");
      onCameraStarted?.();
    } catch (error) {
      if (error instanceof DOMException) {
        if (
          error.name === "NotAllowedError" ||
          error.name === "SecurityError"
        ) {
          const msg =
            "Camera permission was denied. Allow camera access and retry. Monitoring was not started.";
          setCameraStatus("denied");
          setErrorMessage(msg);
          onCameraError?.(msg);
          return;
        }

        if (error.name === "NotFoundError") {
          const msg =
            "No camera device is available. Connect a camera and retry.";
          setCameraStatus("error");
          setErrorMessage(msg);
          onCameraError?.(msg);
          return;
        }

        if (error.name === "NotReadableError") {
          const msg = "Camera is currently in use by another application.";
          setCameraStatus("error");
          setErrorMessage(msg);
          onCameraError?.(msg);
          return;
        }
      }

      const fallbackMsg =
        "Unable to start camera preview due to a device error.";
      setCameraStatus("error");
      setErrorMessage(fallbackMsg);
      onCameraError?.(fallbackMsg);
    }
  }

  function stopCamera(): void {
    cleanupMediaResources();
    setWebrtcStatus("not-started");
    setCameraStatus("stopped");
    onCameraStopped?.();
  }

  const isStreaming = cameraStatus === "streaming";
  const statusDisplay = getCameraStatusDisplay(cameraStatus);

  return (
    <section className="fm-card flex h-full flex-col justify-between p-5">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">
              Camera Monitor
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {isDemoMode
                ? "Switch camera on to start the local demo simulation · Frames stay on your device"
                : "On-device camera preview · Frames never leave your browser"}
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${statusDisplay.pillClass}`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${statusDisplay.dotClass}`}
            />
            {statusDisplay.label}
          </span>
        </div>

        <div className="relative mt-4 overflow-hidden rounded-xl border border-white/[0.08] bg-[#070b13]">
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className="aspect-video w-full object-cover"
          />

          {!isStreaming ? (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-[#070b13]/92 px-4 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] text-slate-400">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden="true"
                  className="h-5 w-5"
                >
                  <rect
                    x="3"
                    y="6"
                    width="13"
                    height="12"
                    rx="2.5"
                    stroke="currentColor"
                    strokeWidth="1.6"
                  />
                  <path
                    d="M16 10l4.5-2.5v9L16 14"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <p className="mt-2.5 text-xs font-medium text-slate-200">
                {statusDisplay.overlayTitle}
              </p>
              <p className="mt-1 max-w-xs text-[11px] leading-4 text-slate-500">
                {statusDisplay.overlayDetail}
              </p>
            </div>
          ) : null}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void startCamera();
            }}
            disabled={cameraStatus === "requesting" || isStreaming}
            className="fm-btn-primary rounded-xl px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50"
          >
            {cameraStatus === "requesting"
              ? "Requesting permission..."
              : isDemoMode
                ? "Start Camera & Demo"
                : "Start Camera"}
          </button>

          <button
            type="button"
            onClick={stopCamera}
            disabled={!isStreaming}
            className="rounded-xl border border-white/[0.12] bg-white/[0.04] px-4 py-2 text-sm font-medium text-slate-200 transition hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isDemoMode ? "Stop Camera & Save Session" : "Stop Camera"}
          </button>
        </div>
      </div>

      <div className="mt-4 space-y-3">
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-xl border border-white/[0.07] bg-background/70 px-3.5 py-2.5">
            <dt className="text-xs text-slate-400">Preview State</dt>
            <dd className="mt-0.5 text-xs font-semibold text-slate-100">
              {statusDisplay.label}
            </dd>
          </div>

          <div
            className="rounded-xl border border-white/[0.07] bg-background/70 px-3.5 py-2.5"
            title="Local RTCPeerConnection track preparation only. Remote WebRTC media streaming is pending Member 2 signaling."
          >
            <dt className="text-xs text-slate-400">Local WebRTC Prep</dt>
            <dd className="mt-0.5 text-xs font-semibold text-slate-100">
              {webrtcStatus === "local-ready"
                ? "Local tracks ready (no remote stream)"
                : webrtcStatus === "not-supported"
                  ? "Not supported"
                  : "Not started"}
            </dd>
          </div>
        </dl>

        {errorMessage ? (
          <p
            role="alert"
            className="rounded-xl border border-rose-400/25 bg-rose-400/10 px-3.5 py-2.5 text-xs leading-5 text-rose-200"
          >
            {errorMessage}
          </p>
        ) : null}

        {!supportsMediaDevices ? (
          <p
            role="status"
            className="rounded-xl border border-amber-400/25 bg-amber-400/10 px-3.5 py-2.5 text-xs leading-5 text-amber-200"
          >
            getUserMedia is not supported in this browser context.
          </p>
        ) : null}
      </div>
    </section>
  );
}
