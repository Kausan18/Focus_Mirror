"""HTTP client to stream contract-valid DLPrediction payloads to the backend.

Only JSON prediction dicts matching contract.py leave the DL module — never
raw webcam frames.

Usage:
    # Dry-run with mock stream (no backend server or camera needed)
    python -m src.client --mock --n 5 --dry-run

    # Stream mock predictions to a running backend
    python -m src.client --mock --url http://localhost:8000/api/predictions --session S456 --realtime

    # Stream live predictions from a video or webcam
    python -m src.client --video clip.mp4 --url http://localhost:8000/api/predictions --session S456
    python -m src.client --webcam --url http://localhost:8000/api/predictions --session S456
"""
from __future__ import annotations

import argparse
import json
import os
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterable

import requests

from . import config as C
from .contract import assert_valid

DEFAULT_URL = os.environ.get("FOCUSMIRROR_BACKEND_URL", "http://localhost:8000/api/predictions")


@dataclass
class SendStats:
    sent: int = 0
    failed: int = 0
    retries: int = 0
    last_status: int | None = None
    last_error: str | None = None
    history: list[dict[str, Any]] = field(default_factory=list)


class PredictionClient:
    """Resilient HTTP client for delivering DLPrediction JSON to the backend."""

    def __init__(
        self,
        url: str = DEFAULT_URL,
        timeout: float = 5.0,
        max_retries: int = 3,
        backoff_seconds: float = 0.5,
        api_key: str | None = None,
        dry_run: bool = False,
        keep_history: bool = False,
    ):
        self.url = url
        self.timeout = float(timeout)
        self.max_retries = max(1, int(max_retries))
        self.backoff_seconds = float(backoff_seconds)
        self.dry_run = dry_run
        self.keep_history = keep_history
        self.stats = SendStats()

        self.session = requests.Session()
        self.session.headers.update({"Content-Type": "application/json"})
        if api_key:
            self.session.headers.update({"Authorization": f"Bearer {api_key}"})

    def close(self) -> None:
        self.session.close()

    def __enter__(self) -> "PredictionClient":
        return self

    def __exit__(self, *exc) -> None:
        self.close()

    def send(self, pred: dict[str, Any]) -> bool:
        """Validate one prediction against contract.py and POST it to the backend."""
        payload = assert_valid(pred)
        if self.keep_history:
            self.stats.history.append(payload)

        if self.dry_run:
            self.stats.sent += 1
            self.stats.last_status = 200
            return True

        last_err: str | None = None
        for attempt in range(1, self.max_retries + 1):
            try:
                resp = self.session.post(self.url, json=payload, timeout=self.timeout)
                self.stats.last_status = resp.status_code
                if 200 <= resp.status_code < 300:
                    self.stats.sent += 1
                    self.stats.last_error = None
                    return True

                last_err = f"HTTP {resp.status_code}: {resp.text[:200]}"
                if 400 <= resp.status_code < 500 and resp.status_code != 429:
                    break   # client/schema errors will not succeed on retry
            except requests.RequestException as e:
                last_err = str(e)

            if attempt < self.max_retries:
                self.stats.retries += 1
                time.sleep(self.backoff_seconds * (2 ** (attempt - 1)))

        self.stats.failed += 1
        self.stats.last_error = last_err
        return False

    def stream(self, predictions: Iterable[dict[str, Any]], verbose: bool = True) -> SendStats:
        """Send an iterable of prediction dicts."""
        for pred in predictions:
            ok = self.send(pred)
            if verbose:
                status = "dry-run" if self.dry_run else ("ok" if ok else f"fail ({self.stats.last_error})")
                print(f"[{status}] {json.dumps(pred)}")
        return self.stats


def _iter_predictor(args: argparse.Namespace):
    import cv2
    from .predict import FocusPredictor
    from .preprocessing import VideoSampler

    V = C.CFG["video"]
    stride = float(V["window_stride_seconds"])
    ckpt = Path(args.checkpoint) if args.checkpoint else None

    with FocusPredictor(
        ckpt,
        session_id=args.session,
        feature_mode=args.mode,
        use_pretrained=not args.no_pretrained,
    ) as predictor:
        if args.image:
            img = cv2.imread(args.image)
            if img is None:
                raise SystemExit(f"Cannot read image: {args.image}")
            for i in range(20):
                predictor.push_frame(img, t=i * predictor.window_s / 19.0)
            pred = predictor.predict()
            if pred is not None:
                yield pred

        elif args.video:
            next_emit, emitted = predictor.window_s, 0
            with VideoSampler(args.video) as vs:
                for _, t, frame in vs.frames():
                    predictor.push_frame(frame, t=t)
                    if t >= next_emit:
                        pred = predictor.predict()
                        if pred is not None:
                            emitted += 1
                            yield pred
                        next_emit += stride
            if emitted == 0:
                pred = predictor.predict()
                if pred is not None:
                    yield pred

        else:
            cap = cv2.VideoCapture(args.camera)
            if not cap.isOpened():
                raise SystemExit("Cannot open the camera (webcams do not work inside Colab).")
            gap = 1.0 / V["sample_fps"]
            last, next_emit = 0.0, time.monotonic() + predictor.window_s
            print("Streaming from webcam. Press Ctrl+C to stop.")
            try:
                while True:
                    ok, frame = cap.read()
                    if not ok:
                        break
                    now = time.monotonic()
                    if now - last >= gap:
                        predictor.push_frame(frame, t=now)
                        last = now
                    if now >= next_emit:
                        pred = predictor.predict()
                        if pred is not None:
                            yield pred
                        next_emit += stride
            except KeyboardInterrupt:
                pass
            finally:
                cap.release()


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Stream FocusMirror predictions to the backend API")
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--mock", action="store_true", help="use simulated predictions from src/mock.py")
    src.add_argument("--image", help="predict from a single image")
    src.add_argument("--video", help="stream predictions from a video file")
    src.add_argument("--webcam", action="store_true", help="stream predictions from a live webcam")

    ap.add_argument("--url", default=DEFAULT_URL, help="backend POST endpoint")
    ap.add_argument("--api-key", default=os.environ.get("FOCUSMIRROR_API_KEY"), help="optional Bearer token")
    ap.add_argument("--session", default="S456", help="sessionId sent in each payload")
    ap.add_argument("--dry-run", action="store_true", help="validate and print without sending HTTP POST")
    ap.add_argument("--timeout", type=float, default=5.0)
    ap.add_argument("--retries", type=int, default=3)

    # Mock options
    ap.add_argument("--scenario", default="realistic", choices=["realistic", "focused", "drowsy"])
    ap.add_argument("--n", type=int, default=5, help="number of mock items")
    ap.add_argument("--interval", type=float, default=5.0, help="seconds between mock items")
    ap.add_argument("--realtime", action="store_true", help="sleep between mock items")

    # Predictor options
    ap.add_argument("--camera", type=int, default=0)
    ap.add_argument("--mode", choices=["frame", "window"], default="frame")
    ap.add_argument("--checkpoint")
    ap.add_argument("--no-pretrained", action="store_true")
    args = ap.parse_args()

    if args.mock:
        from .mock import mock_stream

        preds = mock_stream(
            session_id=args.session,
            duration_minutes=args.n * args.interval / 60.0,
            interval_seconds=args.interval,
            scenario=args.scenario,
            realtime=args.realtime,
        )
    else:
        preds = _iter_predictor(args)

    with PredictionClient(
        url=args.url,
        timeout=args.timeout,
        max_retries=args.retries,
        api_key=args.api_key,
        dry_run=args.dry_run,
    ) as client:
        stats = client.stream(preds)
        print(f"\nSummary: sent={stats.sent} failed={stats.failed} retries={stats.retries}")

