"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  cameraStore,
  type PersistentCameraStatus,
} from "@/lib/camera/cameraStore";

type CameraMonitorProps = {
  isPreviewMode?: boolean;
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

function getCameraStatusDisplay(status: PersistentCameraStatus): {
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
        pillClass: "border-teal-400/30 bg-teal-400/12 text-teal-200",
        dotClass: "bg-teal-400 animate-pulse",
        overlayTitle: "Camera active",
        overlayDetail: "Local preview running",
      };
    case "paused_for_break":
      return {
        label: "Paused for break",
        pillClass: "border-violet-400/30 bg-violet-400/12 text-violet-200",
        dotClass: "bg-violet-400",
        overlayTitle: "Camera paused for break",
        overlayDetail:
          "Camera is turned off while you rest. Resume monitoring to restart.",
      };
    case "requesting":
      return {
        label: "Requesting permission",
        pillClass: "border-amber-400/30 bg-amber-400/12 text-amber-200",
        dotClass: "bg-amber-400 animate-pulse",
        overlayTitle: "Requesting camera permission...",
        overlayDetail: "Allow browser camera access to start local preview",
      };
    case "denied":
      return {
        label: "Permission denied",
        pillClass: "border-rose-400/30 bg-rose-400/12 text-rose-200",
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
        pillClass: "border-amber-400/30 bg-amber-400/12 text-amber-200",
        dotClass: "bg-amber-400",
        overlayTitle: "Camera API unavailable",
        overlayDetail: "getUserMedia is not supported in this browser context",
      };
    case "error":
      return {
        label: "Camera error",
        pillClass: "border-rose-400/30 bg-rose-400/12 text-rose-200",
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
  isPreviewMode = false,
  onCameraStarted,
  onCameraStopped,
  onCameraError,
}: CameraMonitorProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const camera = useSyncExternalStore(
    cameraStore.subscribe,
    cameraStore.getSnapshot,
    cameraStore.getServerSnapshot,
  );

  const supportsMediaDevices = useSyncExternalStore(
    subscribeNoop,
    getMediaDevicesSupport,
    getServerMediaDevicesSupport,
  );

  // Re-attach existing persistent MediaStream whenever CameraMonitor mounts
  // (e.g. returning from History, Analytics, or Settings) without stopping tracks on unmount.
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) {
      return;
    }

    const activeStream = cameraStore.getActiveStream();
    if (camera.status === "streaming" && activeStream) {
      if (videoEl.srcObject !== activeStream) {
        videoEl.srcObject = activeStream;
      }
    } else if (videoEl.srcObject !== null) {
      videoEl.srcObject = null;
    }

    return () => {
      if (videoEl) {
        videoEl.srcObject = null;
      }
    };
  }, [camera.status, camera.hasActiveStream]);

  async function handleStartCamera(): Promise<void> {
    const started = await cameraStore.startCamera();
    if (started) {
      onCameraStarted?.();
    } else {
      const latestError = cameraStore.getSnapshot().errorMessage;
      if (latestError) {
        onCameraError?.(latestError);
      }
    }
  }

  function handleStopCamera(): void {
    cameraStore.stopCamera();
    onCameraStopped?.();
  }

  const isStreaming = camera.status === "streaming";
  const isPausedForBreak = camera.status === "paused_for_break";
  const statusDisplay = getCameraStatusDisplay(camera.status);

  return (
    <section className="fm-panel-camera flex h-full flex-col justify-between p-5">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">
              Camera Monitor
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {isPreviewMode
                ? "Switch camera on to begin monitoring · Frames stay local on your device"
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

        <div className="relative mt-4 overflow-hidden rounded-xl border border-indigo-300/15 bg-[#0a1226]">
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className="aspect-video w-full object-cover"
          />

          {!isStreaming ? (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-[#0a1226]/92 px-4 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-300/15 bg-indigo-500/10 text-slate-300">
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
              <p className="mt-1 max-w-xs text-[11px] leading-4 text-slate-400">
                {statusDisplay.overlayDetail}
              </p>
            </div>
          ) : null}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void handleStartCamera();
            }}
            disabled={
              camera.status === "requesting" || isStreaming || isPausedForBreak
            }
            className="fm-btn-primary rounded-xl px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50"
          >
            {camera.status === "requesting"
              ? "Requesting permission..."
              : isPausedForBreak
                ? "Paused for Break"
                : "Start Camera"}
          </button>

          <button
            type="button"
            onClick={handleStopCamera}
            disabled={!isStreaming && !isPausedForBreak}
            className="rounded-xl border border-indigo-300/20 bg-indigo-500/10 px-4 py-2 text-sm font-medium text-slate-200 transition hover:bg-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isPreviewMode ? "Stop & Save Session" : "Stop Camera"}
          </button>
        </div>
      </div>

      <div className="mt-4 space-y-3">
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div className="fm-inset px-3.5 py-2.5">
            <dt className="text-xs text-slate-400">Preview State</dt>
            <dd className="mt-0.5 text-xs font-semibold text-slate-100">
              {statusDisplay.label}
            </dd>
          </div>

          <div
            className="fm-inset px-3.5 py-2.5"
            title="Local RTCPeerConnection track preparation only. Remote WebRTC media streaming is pending Member 2 signaling."
          >
            <dt className="text-xs text-slate-400">Local WebRTC Prep</dt>
            <dd className="mt-0.5 text-xs font-semibold text-slate-100">
              {camera.webrtcStatus === "local-ready"
                ? "Local tracks ready"
                : camera.webrtcStatus === "not-supported"
                  ? "Not supported"
                  : "Not started"}
            </dd>
          </div>
        </dl>

        {camera.errorMessage ? (
          <p
            role="alert"
            className="rounded-xl border border-rose-400/25 bg-rose-400/10 px-3.5 py-2.5 text-xs leading-5 text-rose-200"
          >
            {camera.errorMessage}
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
