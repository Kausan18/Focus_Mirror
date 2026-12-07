"""FocusPredictor: webcam frames in, contract JSON out.

    predictor = FocusPredictor(session_id="S456")
    predictor.push_frame(frame_bgr)        # call ~10x per second
    pred = predictor.predict()             # call every ~5 s -> dict or None

Only the returned dict leaves this module. Frames are never stored beyond the
rolling feature buffer (7 numbers per frame, plus optional 3 pretrained scores)
and are never sent anywhere.

Feature modes (must match how the model was trained):
    "frame"  : one feature vector per frame, scores averaged over the window.
               Matches models trained on image-only NTHU (your current model).
    "window" : one 27-d vector per window (blink rate, PERCLOS ...).
               Use this once you train on video windows.

Untrained heads:
    The checkpoint records which heads were trained (e.g. "fatigue"). Any
    missing heads ("attention", "distraction", "cognitiveLoad") are estimated
    by the HuggingFace pretrained models (src/pretrained.py) when enabled, or
    filled with neutral PLACEHOLDER (0.5) if disabled/unavailable.
    predict_with_info() tells you which source produced each head.

Confidence (heuristic, not a calibrated probability):
    valid_face_ratio x (1 - model uncertainty) x window_fill
    model uncertainty = MC-dropout spread of the trained heads.

Returns None (skip this tick, send nothing) when the face was visible in too few
frames or the buffer is not filled enough yet.
"""
from __future__ import annotations

import argparse
import json
import time
import warnings
from collections import deque
from pathlib import Path

import cv2
import numpy as np
import torch

from . import config as C
from .contract import assert_valid, build_prediction
from .dataset import apply_scaler, load_scaler
from .extract_features import single_frame_vector
from .features import frame_features, window_features
from .labels import TARGETS
from .landmarks import FaceLandmarker
from .model import default_checkpoint_path, load_checkpoint, mc_predict
from .pretrained import PRETRAINED_HEADS, PretrainedEstimator

PLACEHOLDER = 0.5
MIN_FILL = 0.5          # buffer must cover at least half a window


class FocusPredictor:
    def __init__(
        self,
        checkpoint: str | Path | None = None,
        session_id: str = "S000",
        feature_mode: str = "frame",
        window_seconds: float | None = None,
        mc_samples: int = 20,
        device: str = "cpu",
        landmarker: FaceLandmarker | None = None,
        use_pretrained: bool | None = None,
    ):
        if feature_mode not in ("frame", "window"):
            raise ValueError("feature_mode must be 'frame' or 'window'")
        ckpt = Path(checkpoint) if checkpoint else default_checkpoint_path()
        self.model, extra = load_checkpoint(ckpt, device)
        self.trained_heads: list[str] = list(extra.get("trained_heads", []))
        self.scaler = load_scaler(ckpt.parent / "scaler.joblib")

        self.session_id = session_id
        self.feature_mode = feature_mode
        self.window_s = float(window_seconds or C.CFG["video"]["window_seconds"])
        self.min_valid = C.CFG["video"]["min_valid_face_ratio"]
        self.mc_samples = mc_samples
        self.device = device

        self._owns_lm = landmarker is None
        self.lm = landmarker or FaceLandmarker()
        self.rows: deque[np.ndarray] = deque()
        self.times: deque[float] = deque()
        self.aux_rows: deque[np.ndarray | None] = deque()
        self._last_aux_t: float | None = None

        pre_cfg = C.CFG.get("pretrained", {})
        if use_pretrained is None:
            use_pretrained = bool(pre_cfg.get("enabled", True))
        self._aux_interval = float(pre_cfg.get("sample_interval_seconds", 0.5))
        missing = [h for h in TARGETS if h not in self.trained_heads]
        self.pretrained: PretrainedEstimator | None = None
        if use_pretrained and missing:
            try:
                self.pretrained = PretrainedEstimator(device=device)
            except Exception as e:
                warnings.warn(f"Pretrained models disabled: {e}", RuntimeWarning)

    # ------------------------------------------------------------------
    def push_frame(self, frame_bgr: np.ndarray, t: float | None = None) -> bool:
        """Process one frame; keep only numeric feature vectors. Returns True if a face was found."""
        t = time.monotonic() if t is None else float(t)
        face = self.lm.process(frame_bgr)
        row = frame_features(face)

        aux: np.ndarray | None = None
        if (
            self.pretrained is not None
            and face is not None
            and np.isfinite(row[0])
            and (self._last_aux_t is None or t - self._last_aux_t >= self._aux_interval)
        ):
            aux = self.pretrained.predict_frame(frame_bgr, face=face)
            self._last_aux_t = t

        self.rows.append(row)
        self.times.append(t)
        self.aux_rows.append(aux)
        while self.times and t - self.times[0] > self.window_s:
            self.rows.popleft()
            self.times.popleft()
            self.aux_rows.popleft()
        return bool(np.isfinite(row[0]))

    def reset(self) -> None:
        """Clear the buffer (new session or camera restart)."""
        self.rows.clear()
        self.times.clear()
        self.aux_rows.clear()
        self._last_aux_t = None
        self.lm.reset()

    def close(self) -> None:
        if self._owns_lm:
            self.lm.close()

    def __enter__(self) -> "FocusPredictor":
        return self

    def __exit__(self, *exc) -> None:
        self.close()

    # ------------------------------------------------------------------
    def predict_with_info(self, session_id: str | None = None):
        """Returns (prediction dict or None, info dict)."""
        pretrained_scores: dict[str, float] = {}
        aux_valid = [a for a in self.aux_rows if a is not None]
        if aux_valid:
            aux_mean = np.mean(np.stack(aux_valid), axis=0)
            for idx_h, h in enumerate(PRETRAINED_HEADS):
                if h not in self.trained_heads:
                    pretrained_scores[h] = float(aux_mean[idx_h])

        pretrained_heads = [h for h in TARGETS if h in pretrained_scores]
        placeholder_heads = [
            h for h in TARGETS if h not in self.trained_heads and h not in pretrained_scores
        ]
        info: dict = {
            "trained_heads": self.trained_heads,
            "pretrained_heads": pretrained_heads,
            "placeholder_heads": placeholder_heads,
            "pretrained_models": self.pretrained.active_models if self.pretrained else [],
            "pretrained_samples": len(aux_valid),
        }
        if len(self.rows) < 2:
            return None, dict(info, reason="not enough frames yet")

        arr = np.stack(self.rows)
        valid = np.isfinite(arr[:, 0])
        ratio = float(valid.mean())
        span = self.times[-1] - self.times[0]
        info.update(valid_face_ratio=round(ratio, 3), n_frames=len(arr), span_s=round(span, 2))

        if span < MIN_FILL * self.window_s:
            return None, dict(info, reason="buffer not filled yet")
        if ratio < self.min_valid:
            return None, dict(info, reason="face visible in too few frames")

        if self.feature_mode == "frame":
            vecs = [single_frame_vector(r) for r in arr[valid]]
            vecs = [v for v in vecs if v is not None]
            if not vecs:
                return None, dict(info, reason="no usable frames")
            X = np.stack(vecs)
        else:
            fps = (len(arr) - 1) / max(span, 1e-6)
            v = window_features(arr, fps)
            if v is None:
                return None, dict(info, reason="window too short")
            X = v[None, :]

        xt = torch.from_numpy(apply_scaler(self.scaler, X)).to(self.device)
        mean, std = mc_predict(self.model, xt, n_samples=self.mc_samples)
        m = mean.mean(0).cpu().numpy()          # average over frames in the window
        s = std.mean(0).cpu().numpy()           # average MC spread

        scores = {}
        for j, h in enumerate(TARGETS):
            if h in self.trained_heads:
                scores[h] = float(m[j])
            elif h in pretrained_scores:
                scores[h] = pretrained_scores[h]
            else:
                scores[h] = PLACEHOLDER
        idx = [TARGETS.index(h) for h in self.trained_heads]
        uncertainty = float(s[idx].mean()) if idx else 0.0
        fill = min(1.0, span / self.window_s)
        confidence = ratio * (1.0 - min(1.0, 3.0 * uncertainty)) * fill
        info["uncertainty"] = round(uncertainty, 4)

        pred = build_prediction(
            session_id=session_id or self.session_id,
            attention=scores["attention"],
            fatigue=scores["fatigue"],
            distraction=scores["distraction"],
            cognitive_load=scores["cognitiveLoad"],
            confidence=confidence,
        )
        return assert_valid(pred), info

    def predict(self, session_id: str | None = None) -> dict | None:
        """The contract dict, or None if this tick should be skipped."""
        return self.predict_with_info(session_id)[0]


# ---------------------------------------------------------------------------
# CLI
#   python -m src.predict --image face.jpg
#   python -m src.predict --video clip.mp4 --session S456
#   python -m src.predict --webcam                      (local machine only)
# Add --info to also print which heads are real and the quality numbers.
# ---------------------------------------------------------------------------
def _emit(p: FocusPredictor, show_info: bool) -> bool:
    pred, info = p.predict_with_info()
    if pred is None:
        print(f"[skip] {info.get('reason')} {info}")
        return False
    print(json.dumps(pred))
    if show_info:
        print("  info:", json.dumps(info))
    return True


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Run the FocusMirror predictor")
    ap.add_argument("--image", help="one image (smoke test)")
    ap.add_argument("--video", help="video file")
    ap.add_argument("--webcam", action="store_true", help="live camera (local only)")
    ap.add_argument("--camera", type=int, default=0)
    ap.add_argument("--session", default="S456")
    ap.add_argument("--mode", choices=["frame", "window"], default="frame")
    ap.add_argument("--checkpoint")
    ap.add_argument("--no-pretrained", action="store_true",
                    help="disable HuggingFace pretrained models (use 0.5 for untrained heads)")
    ap.add_argument("--info", action="store_true")
    args = ap.parse_args()

    if not (args.image or args.video or args.webcam):
        ap.error("give --image, --video or --webcam")

    V = C.CFG["video"]
    stride = float(V["window_stride_seconds"])
    ckpt = Path(args.checkpoint) if args.checkpoint else None
    if not (ckpt or default_checkpoint_path()).exists():
        raise SystemExit("No trained model found. Train first, or use src/mock.py in the meantime.")

    with FocusPredictor(
        ckpt,
        session_id=args.session,
        feature_mode=args.mode,
        use_pretrained=not args.no_pretrained,
    ) as p:
        if args.image:
            img = cv2.imread(args.image)
            if img is None:
                raise SystemExit(f"Cannot read image: {args.image}")
            for i in range(20):                      # fill the buffer with the same frame
                p.push_frame(img, t=i * p.window_s / 19.0)
            _emit(p, args.info)

        elif args.video:
            from .preprocessing import VideoSampler
            next_emit, emitted = p.window_s, 0
            with VideoSampler(args.video) as vs:
                for _, t, frame in vs.frames():
                    p.push_frame(frame, t=t)
                    if t >= next_emit:
                        emitted += _emit(p, args.info)
                        next_emit += stride
            if emitted == 0:
                _emit(p, args.info)

        else:
            cap = cv2.VideoCapture(args.camera)
            if not cap.isOpened():
                raise SystemExit("Cannot open the camera (webcams do not work inside Colab).")
            gap, last, next_emit = 1.0 / V["sample_fps"], 0.0, time.monotonic() + p.window_s
            print("Running. Press Ctrl+C to stop.")
            try:
                while True:
                    ok, frame = cap.read()
                    if not ok:
                        break
                    now = time.monotonic()
                    if now - last >= gap:
                        p.push_frame(frame, t=now)
                        last = now
                    if now >= next_emit:
                        _emit(p, args.info)
                        next_emit += stride
            except KeyboardInterrupt:
                pass
            finally:
                cap.release()