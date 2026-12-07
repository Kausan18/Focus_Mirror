"""MediaPipe FaceLandmarker wrapper (Tasks API, for MediaPipe >= 0.10.30).

Turns one BGR frame into face landmarks (or None if no face is found).
Also holds the landmark index groups that features.py uses.

Landmarks are returned as pixel coordinates of the (possibly resized) frame,
so geometry like EAR is not distorted by the image aspect ratio.

The Tasks API needs a model file (face_landmarker.task, ~4 MB). It is
downloaded automatically on first use into models/ (Drive in Colab), or you can
point the env var FACE_LANDMARKER_MODEL at your own copy.
"""
from __future__ import annotations

import os
import urllib.request
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

try:
    import mediapipe as mp
    from mediapipe.tasks import python as mp_python
    from mediapipe.tasks.python import vision
except ImportError as e:  # pragma: no cover
    raise ImportError("mediapipe is not installed. Run: pip install mediapipe") from e

from . import config as C
from .config import CFG

MODEL_URL = ("https://storage.googleapis.com/mediapipe-models/face_landmarker/"
             "face_landmarker/float16/1/face_landmarker.task")

# ---------------------------------------------------------------------------
# Landmark index groups (468 face points + 10 iris points = 478)
# ---------------------------------------------------------------------------
# Eye points for EAR, ordered [p1 outer corner, p2, p3, p4 inner corner, p5, p6]
RIGHT_EYE = [33, 160, 158, 133, 153, 144]     # subject's right eye
LEFT_EYE = [362, 385, 387, 263, 373, 380]     # subject's left eye

# Mouth for MAR: three vertical pairs + horizontal corners
MOUTH_VERTICAL = [(81, 178), (13, 14), (311, 402)]
MOUTH_HORIZONTAL = (78, 308)

# Head pose (solvePnP) 2D points: nose tip, chin, eye outer corners, mouth corners
HEAD_POSE_IDX = [1, 152, 33, 263, 61, 291]

# Iris centres
RIGHT_IRIS_CENTER = 468
LEFT_IRIS_CENTER = 473

# Eye corners used to normalise iris position (gaze)
RIGHT_EYE_CORNERS = (33, 133)    # (outer, inner)
LEFT_EYE_CORNERS = (362, 263)    # (inner, outer)


@dataclass
class FaceResult:
    """Landmarks for one frame."""
    points: np.ndarray        # (478, 3) float32: x, y in pixels, z in pixel-like units
    width: int                # processed frame width
    height: int               # processed frame height

    def xy(self, idx: int | list[int]) -> np.ndarray:
        """2D pixel coordinates for one index or a list of indices."""
        return self.points[idx, :2]


def _resize_keep_aspect(frame: np.ndarray, max_side: int) -> np.ndarray:
    h, w = frame.shape[:2]
    scale = max_side / max(h, w)
    if scale >= 1.0:
        return frame
    return cv2.resize(frame, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)


def ensure_model(path: str | Path | None = None) -> Path:
    """Return the path of face_landmarker.task, downloading it once if missing."""
    path = Path(path or os.environ.get("FACE_LANDMARKER_MODEL")
                or C.models_dir() / "face_landmarker.task")
    if path.exists() and path.stat().st_size > 1_000_000:
        return path
    path.parent.mkdir(parents=True, exist_ok=True)
    print(f"Downloading FaceLandmarker model to {path} ...")
    tmp = path.with_suffix(".part")
    try:
        urllib.request.urlretrieve(MODEL_URL, tmp)
    except Exception as e:
        raise RuntimeError(
            f"Could not download the model from {MODEL_URL}\n"
            f"Download it manually and save it as {path} "
            f"(or set FACE_LANDMARKER_MODEL).") from e
    tmp.replace(path)
    return path


class FaceLandmarker:
    """Wrapper around MediaPipe FaceLandmarker for a single face.

    Usage:
        with FaceLandmarker() as lm:
            result = lm.process(frame_bgr)      # FaceResult or None

    static_image_mode=True  : every frame is independent (use for shuffled images)
    static_image_mode=False : frames are treated as a video stream (tracking)
    Call reset() between different videos so tracking state does not leak.
    """

    _FRAME_MS = 33   # synthetic timestamp step for video mode

    def __init__(
        self,
        max_side: int | None = None,
        min_detection_confidence: float = 0.5,
        min_tracking_confidence: float = 0.5,
        static_image_mode: bool = False,
        model_path: str | Path | None = None,
    ):
        self.max_side = max_side or CFG["video"]["max_frame_side"]
        self.static_image_mode = static_image_mode
        self._det_conf = min_detection_confidence
        self._track_conf = min_tracking_confidence
        self._model_path = ensure_model(model_path)
        self._lm = None
        self._ts = 0
        self._open()

    def _open(self) -> None:
        mode = (vision.RunningMode.IMAGE if self.static_image_mode
                else vision.RunningMode.VIDEO)
        options = vision.FaceLandmarkerOptions(
            base_options=mp_python.BaseOptions(model_asset_path=str(self._model_path)),
            running_mode=mode,
            num_faces=1,
            min_face_detection_confidence=self._det_conf,
            min_face_presence_confidence=self._det_conf,
            min_tracking_confidence=self._track_conf,
            output_face_blendshapes=False,
            output_facial_transformation_matrixes=False,
        )
        self._lm = vision.FaceLandmarker.create_from_options(options)
        self._ts = 0

    def reset(self) -> None:
        """Recreate the landmarker. Call this when starting a new video."""
        self.close()
        self._open()

    def close(self) -> None:
        if self._lm is not None:
            self._lm.close()
            self._lm = None

    def __enter__(self) -> "FaceLandmarker":
        return self

    def __exit__(self, *exc) -> None:
        self.close()

    def process(self, frame_bgr: np.ndarray) -> FaceResult | None:
        """Return landmarks for the first face, or None if no face is found."""
        if frame_bgr is None or frame_bgr.size == 0:
            return None
        if frame_bgr.ndim == 2:                       # grayscale / infrared image
            frame_bgr = cv2.cvtColor(frame_bgr, cv2.COLOR_GRAY2BGR)

        frame = _resize_keep_aspect(frame_bgr, self.max_side)
        h, w = frame.shape[:2]

        rgb = np.ascontiguousarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB), dtype=np.uint8)
        image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)

        if self.static_image_mode:
            out = self._lm.detect(image)
        else:
            self._ts += self._FRAME_MS
            out = self._lm.detect_for_video(image, self._ts)

        if not out.face_landmarks:
            return None

        lms = out.face_landmarks[0]
        if len(lms) < 478:                            # iris points missing: unusable
            return None
        pts = np.array([(p.x * w, p.y * h, p.z * w) for p in lms], dtype=np.float32)
        return FaceResult(points=pts, width=w, height=h)


# ---------------------------------------------------------------------------
# Self-test:  python -m src.landmarks --video path/to/clip.mp4
#             python -m src.landmarks --image path/to/face.jpg
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    import argparse

    ap = argparse.ArgumentParser(description="Test the FaceLandmarker wrapper")
    ap.add_argument("--video", help="path to a video file")
    ap.add_argument("--image", help="path to an image file")
    ap.add_argument("--max_frames", type=int, default=60)
    args = ap.parse_args()

    if not (args.video or args.image):
        ap.error("give --video or --image")

    with FaceLandmarker(static_image_mode=bool(args.image)) as lm:
        if args.image:
            img = cv2.imread(args.image)
            res = lm.process(img)
            print("face found:", res is not None)
            if res is not None:
                print("points shape:", res.points.shape, "| frame:", res.width, "x", res.height)
        else:
            cap = cv2.VideoCapture(args.video)
            total = found = 0
            while total < args.max_frames:
                ok, frame = cap.read()
                if not ok:
                    break
                total += 1
                found += lm.process(frame) is not None
            cap.release()
            print(f"frames read: {total} | face found in: {found} ({found / max(total, 1):.0%})")