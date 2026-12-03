"""Feature engineering: per-frame signals -> per-window feature vector.

Pipeline:
    FaceResult (landmarks.py)
        -> frame_features()     : 7 numbers per frame (EAR, MAR, head pose, gaze)
        -> window_features()    : 27 numbers per window (blink rate, PERCLOS, ...)
        -> sliding_windows()    : many windows from one video

Invalid frames (no face) are stored as NaN rows and handled by the window stats.
FEATURE_NAMES defines the column order used everywhere (training and inference).
"""
from __future__ import annotations

import math

import cv2
import numpy as np

from .config import CFG
from .landmarks import (
    FaceResult,
    RIGHT_EYE, LEFT_EYE,
    MOUTH_VERTICAL, MOUTH_HORIZONTAL,
    HEAD_POSE_IDX,
    RIGHT_IRIS_CENTER, LEFT_IRIS_CENTER,
    RIGHT_EYE_CORNERS, LEFT_EYE_CORNERS,
)

# ---------------------------------------------------------------------------
# Thresholds (from config.yaml, plus a few fixed constants)
# ---------------------------------------------------------------------------
_F = CFG["features"]
_V = CFG["video"]

EAR_BLINK_THR = _F["ear_blink_threshold"]
EAR_MIN_FRAMES = _F["ear_blink_min_frames"]
PERCLOS_THR = _F["perclos_ear_threshold"]
MAR_YAWN_THR = _F["mar_yawn_threshold"]

LONG_CLOSURE_S = 0.5        # eyes closed >= 0.5 s counts as a long closure, not a blink
YAWN_MIN_S = 1.0            # mouth wide open >= 1 s counts as a yawn
GAZE_OFF_CENTER = 0.10      # |iris offset| above this = looking sideways

# Upper/lower eyelid midpoints, used for vertical gaze
_RIGHT_LID = (159, 145)
_LEFT_LID = (386, 374)

# ---------------------------------------------------------------------------
# Column definitions
# ---------------------------------------------------------------------------
FRAME_COLS = ("ear", "mar", "yaw", "pitch", "roll", "gaze_x", "gaze_y")

FEATURE_NAMES = [
    # eyes
    "ear_mean", "ear_std", "ear_min", "perclos",
    "blink_rate", "blink_dur_mean", "long_closure_count",
    # mouth
    "mar_mean", "mar_max", "mouth_open_ratio", "yawn_count",
    # head pose
    "yaw_mean", "yaw_std", "yaw_abs_mean",
    "pitch_mean", "pitch_std", "pitch_range",
    "roll_mean", "roll_std", "head_motion",
    # gaze
    "gaze_x_mean", "gaze_x_std", "gaze_y_mean", "gaze_y_std",
    "gaze_off_center_ratio", "gaze_motion",
    # quality
    "valid_face_ratio",
]
N_FEATURES = len(FEATURE_NAMES)

# ---------------------------------------------------------------------------
# Per-frame geometry
# ---------------------------------------------------------------------------
def _dist(a: np.ndarray, b: np.ndarray) -> float:
    return float(np.linalg.norm(a - b))


def eye_aspect_ratio(face: FaceResult, idx: list[int]) -> float:
    """EAR = (|p2-p6| + |p3-p5|) / (2 |p1-p4|). Low value = closed eye."""
    p = face.xy(idx)
    horiz = _dist(p[0], p[3])
    if horiz < 1e-6:
        return float("nan")
    return (_dist(p[1], p[5]) + _dist(p[2], p[4])) / (2.0 * horiz)


def mouth_aspect_ratio(face: FaceResult) -> float:
    """MAR = mean vertical opening / mouth width. High value = mouth open (yawn)."""
    pts = face.points[:, :2]
    horiz = _dist(pts[MOUTH_HORIZONTAL[0]], pts[MOUTH_HORIZONTAL[1]])
    if horiz < 1e-6:
        return float("nan")
    vert = np.mean([_dist(pts[a], pts[b]) for a, b in MOUTH_VERTICAL])
    return float(vert / horiz)


# Generic 3D face model (mm), in image-style axes: x right, y down, z away from camera.
# A frontal face then gives a rotation close to identity, so angles are near 0.
# Order matches HEAD_POSE_IDX = [nose tip, chin, right-eye outer, left-eye outer,
#                                right mouth corner, left mouth corner]
_MODEL_POINTS = np.array(
    [
        (0.0, 0.0, 0.0),          # nose tip
        (0.0, 63.6, 12.5),        # chin
        (-43.3, -32.7, 26.0),     # subject's right eye outer corner (image left)
        (43.3, -32.7, 26.0),      # subject's left eye outer corner (image right)
        (-28.9, 28.9, 24.1),      # subject's right mouth corner
        (28.9, 28.9, 24.1),       # subject's left mouth corner
    ],
    dtype=np.float64,
)


def head_pose(face: FaceResult) -> tuple[float, float, float]:
    """Return (yaw, pitch, roll) in degrees via solvePnP. NaNs if it fails."""
    nan3 = (float("nan"),) * 3
    img_pts = face.xy(HEAD_POSE_IDX).astype(np.float64)
    f = float(face.width)   # approximate focal length
    cam = np.array([[f, 0, face.width / 2.0],
                    [0, f, face.height / 2.0],
                    [0, 0, 1.0]], dtype=np.float64)
    ok, rvec, tvec = cv2.solvePnP(
        _MODEL_POINTS, img_pts, cam, np.zeros((4, 1)), flags=cv2.SOLVEPNP_ITERATIVE
    )
    if not ok or tvec[2, 0] <= 0:
        return nan3

    R, _ = cv2.Rodrigues(rvec)
    sy = math.hypot(R[0, 0], R[1, 0])
    pitch = math.degrees(math.atan2(R[2, 1], R[2, 2]))
    yaw = math.degrees(math.atan2(-R[2, 0], sy))
    roll = math.degrees(math.atan2(R[1, 0], R[0, 0]))
    return yaw, pitch, roll


def gaze_offset(face: FaceResult) -> tuple[float, float]:
    """Iris position relative to the eye. (0, 0) = looking straight ahead.

    gaze_x: iris offset along the eye axis, in eye-width units (+ = image right).
    gaze_y: iris offset from the eyelid midline, in eye-width units (+ = down).
    Both eye-corner tuples in landmarks.py run image-left -> image-right.
    """
    pts = face.points[:, :2]
    gx, gy = [], []
    eyes = (
        (RIGHT_IRIS_CENTER, RIGHT_EYE_CORNERS, _RIGHT_LID),
        (LEFT_IRIS_CENTER, LEFT_EYE_CORNERS, _LEFT_LID),
    )
    for iris_idx, (a_idx, b_idx), (up, low) in eyes:
        a, b, iris = pts[a_idx], pts[b_idx], pts[iris_idx]
        axis = b - a
        w2 = float(np.dot(axis, axis))
        if w2 < 1e-6:
            continue
        gx.append(float(np.dot(iris - a, axis) / w2) - 0.5)
        mid = (pts[up] + pts[low]) / 2.0
        gy.append(float((iris[1] - mid[1]) / math.sqrt(w2)))
    if not gx:
        return float("nan"), float("nan")
    return float(np.mean(gx)), float(np.mean(gy))


def frame_features(face: FaceResult | None) -> np.ndarray:
    """One frame -> row of FRAME_COLS. All NaN when no face / bad geometry."""
    row = np.full(len(FRAME_COLS), np.nan, dtype=np.float32)
    if face is None:
        return row

    ear = np.nanmean([eye_aspect_ratio(face, RIGHT_EYE), eye_aspect_ratio(face, LEFT_EYE)])
    if not np.isfinite(ear):
        return row   # an unusable eye region means the frame is invalid

    yaw, pitch, roll = head_pose(face)
    gx, gy = gaze_offset(face)
    row[:] = (ear, mouth_aspect_ratio(face), yaw, pitch, roll, gx, gy)
    return row


# ---------------------------------------------------------------------------
# Window statistics (NaN-safe helpers)
# ---------------------------------------------------------------------------
def _finite(x: np.ndarray) -> np.ndarray:
    return x[np.isfinite(x)]


def _mean(x: np.ndarray) -> float:
    x = _finite(x)
    return float(x.mean()) if x.size else 0.0


def _std(x: np.ndarray) -> float:
    x = _finite(x)
    return float(x.std()) if x.size > 1 else 0.0


def _range(x: np.ndarray) -> float:
    x = _finite(x)
    return float(x.max() - x.min()) if x.size else 0.0


def _motion(x: np.ndarray, fps: float) -> float:
    """Mean absolute change per second between consecutive valid frames."""
    d = _finite(np.diff(x))
    return float(np.abs(d).mean() * fps) if d.size else 0.0


def _run_lengths(mask: np.ndarray) -> list[int]:
    """Lengths of consecutive True runs."""
    if not mask.any():
        return []
    padded = np.concatenate(([0], mask.astype(np.int8), [0]))
    d = np.diff(padded)
    starts = np.where(d == 1)[0]
    ends = np.where(d == -1)[0]
    return (ends - starts).tolist()


def window_features(frames: np.ndarray, fps: float) -> np.ndarray | None:
    """Aggregate a (T, 7) block of frame rows into one (27,) feature vector.

    Returns None if the window has fewer than 2 valid frames.
    """
    T = len(frames)
    if T == 0:
        return None
    ear, mar, yaw, pitch, roll, gx, gy = (frames[:, i].astype(np.float64) for i in range(7))

    valid = np.isfinite(ear)
    n_valid = int(valid.sum())
    if n_valid < 2:
        return None

    # ---- eyes: blinks, long closures, PERCLOS ----
    closed = valid & (ear < EAR_BLINK_THR)
    runs = _run_lengths(closed)
    long_frames = max(EAR_MIN_FRAMES + 1, int(round(LONG_CLOSURE_S * fps)))
    blink_runs = [r for r in runs if EAR_MIN_FRAMES <= r < long_frames]
    long_runs = [r for r in runs if r >= long_frames]
    valid_minutes = n_valid / fps / 60.0

    ear_valid = ear[valid]
    perclos = float(np.mean(ear_valid < PERCLOS_THR))
    blink_rate = len(blink_runs) / valid_minutes
    blink_dur = (float(np.mean(blink_runs)) / fps) if blink_runs else 0.0

    # ---- mouth: yawns ----
    mouth_open = valid & (mar > MAR_YAWN_THR)
    yawn_min = max(2, int(round(YAWN_MIN_S * fps)))
    yawns = sum(1 for r in _run_lengths(mouth_open) if r >= yawn_min)

    # ---- gaze ----
    gx_f = _finite(gx)
    off_center = float(np.mean(np.abs(gx_f) > GAZE_OFF_CENTER)) if gx_f.size else 0.0

    feats = {
        "ear_mean": _mean(ear), "ear_std": _std(ear), "ear_min": float(ear_valid.min()),
        "perclos": perclos, "blink_rate": blink_rate, "blink_dur_mean": blink_dur,
        "long_closure_count": float(len(long_runs)),
        "mar_mean": _mean(mar), "mar_max": float(np.nanmax(mar)),
        "mouth_open_ratio": float(mouth_open.sum() / n_valid), "yawn_count": float(yawns),
        "yaw_mean": _mean(yaw), "yaw_std": _std(yaw), "yaw_abs_mean": _mean(np.abs(yaw)),
        "pitch_mean": _mean(pitch), "pitch_std": _std(pitch), "pitch_range": _range(pitch),
        "roll_mean": _mean(roll), "roll_std": _std(roll),
        "head_motion": float(np.mean([_motion(yaw, fps), _motion(pitch, fps), _motion(roll, fps)])),
        "gaze_x_mean": _mean(gx), "gaze_x_std": _std(gx),
        "gaze_y_mean": _mean(gy), "gaze_y_std": _std(gy),
        "gaze_off_center_ratio": off_center,
        "gaze_motion": float(np.mean([_motion(gx, fps), _motion(gy, fps)])),
        "valid_face_ratio": n_valid / T,
    }
    vec = np.array([feats[n] for n in FEATURE_NAMES], dtype=np.float32)
    return np.nan_to_num(vec, nan=0.0, posinf=0.0, neginf=0.0)


def sliding_windows(
    frames: np.ndarray,
    fps: float | None = None,
    window_s: float | None = None,
    stride_s: float | None = None,
    min_valid_ratio: float | None = None,
) -> tuple[np.ndarray, np.ndarray]:
    """Slide a window over a (T, 7) frame array.

    Returns:
        feats  : (N, 27) float32
        starts : (N,) window start times in seconds
    Windows with too few valid-face frames are dropped.
    A clip slightly shorter than one window (>= 80%) yields one window,
    which matters for DAiSEE clips that can lose a frame or two.
    """
    fps = fps or _V["sample_fps"]
    window_s = window_s or _V["window_seconds"]
    stride_s = stride_s or _V["window_stride_seconds"]
    min_valid_ratio = _V["min_valid_face_ratio"] if min_valid_ratio is None else min_valid_ratio

    T = len(frames)
    win = int(round(window_s * fps))
    stride = max(1, int(round(stride_s * fps)))

    if T < win:
        spans = [(0, T)] if T >= int(0.8 * win) else []
    else:
        spans = [(s, s + win) for s in range(0, T - win + 1, stride)]

    feats, starts = [], []
    for s, e in spans:
        block = frames[s:e]
        if np.isfinite(block[:, 0]).mean() < min_valid_ratio:
            continue
        f = window_features(block, fps)
        if f is not None:
            feats.append(f)
            starts.append(s / fps)

    if not feats:
        return np.zeros((0, N_FEATURES), np.float32), np.zeros((0,), np.float32)
    return np.stack(feats), np.asarray(starts, dtype=np.float32)


# ---------------------------------------------------------------------------
# Self-test
#   python -m src.features                      (synthetic data, no camera needed)
#   python -m src.features --video clip.mp4     (real video through MediaPipe)
# ---------------------------------------------------------------------------
def _demo_synthetic() -> None:
    rng = np.random.default_rng(0)
    fps, T = 10, 100
    frames = np.zeros((T, 7), np.float32)
    frames[:, 0] = 0.30 + rng.normal(0, 0.01, T)   # ear
    frames[:, 1] = 0.20 + rng.normal(0, 0.01, T)   # mar
    frames[:, 2:5] = rng.normal(0, 2.0, (T, 3))    # yaw/pitch/roll
    frames[:, 5:7] = rng.normal(0, 0.02, (T, 2))   # gaze
    frames[20:24, 0] = 0.10                        # blink 1 (4 frames)
    frames[60:63, 0] = 0.10                        # blink 2 (3 frames)

    vec = window_features(frames, fps)
    print(f"{N_FEATURES} features")
    for name, val in zip(FEATURE_NAMES, vec):
        print(f"  {name:24s} {val: .4f}")
    print("\nExpected: blink_rate ~ 12/min, perclos ~ 0.07, valid_face_ratio = 1.0")


def _demo_video(path: str, max_seconds: int = 30) -> None:
    from .landmarks import FaceLandmarker

    cap = cv2.VideoCapture(path)
    src_fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    step = max(1, int(round(src_fps / _V["sample_fps"])))
    eff_fps = src_fps / step
    rows, i = [], 0
    with FaceLandmarker() as lm:
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            if i % step == 0:
                rows.append(frame_features(lm.process(frame)))
                if len(rows) >= max_seconds * eff_fps:
                    break
            i += 1
    cap.release()

    frames = np.stack(rows)
    feats, starts = sliding_windows(frames, fps=eff_fps)
    print(f"frames sampled: {len(frames)} @ {eff_fps:.1f} fps | windows: {len(feats)}")
    if len(feats):
        for name, val in zip(FEATURE_NAMES, feats[0]):
            print(f"  {name:24s} {val: .4f}")


if __name__ == "__main__":
    import argparse

    ap = argparse.ArgumentParser(description="Test feature extraction")
    ap.add_argument("--video", help="optional video file to test on")
    args = ap.parse_args()
    _demo_video(args.video) if args.video else _demo_synthetic()