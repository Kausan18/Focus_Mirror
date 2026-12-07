"""Preprocessing: frame sampling + (optional) face cropping with OpenCV.

Two jobs:
  1. Sampling: read a video (or a folder of frames) at a fixed analysis rate
     (sample_fps from config.yaml, default 10) instead of the full 30 fps.
     This keeps feature extraction fast and makes training match inference.
  2. Face crop: Haar-cascade face crop, used for CNN experiments, visual
     checks, and optional caching. The MediaPipe baseline does NOT need it,
     because FaceMesh finds the face on the full frame by itself.

Every sampler yields (source_frame_index, time_seconds, frame_bgr).
The source index lets extract_features.py line frames up with per-frame
annotations (e.g. NTHU drowsy/alert labels).
"""
from __future__ import annotations

from pathlib import Path
from typing import Iterator

import cv2
import numpy as np

from .config import CFG

_V = CFG["video"]
_N = CFG["nthu"]

VIDEO_EXTS = tuple(e.lower() for e in _N["video_extensions"])
IMAGE_EXTS = tuple(e.lower() for e in _N["image_extensions"])


# ---------------------------------------------------------------------------
# File discovery
# ---------------------------------------------------------------------------
def find_videos(root: str | Path) -> list[Path]:
    """All video files under root, sorted."""
    root = Path(root)
    return sorted(p for p in root.rglob("*") if p.suffix.lower() in VIDEO_EXTS)


def find_image_folders(root: str | Path, min_images: int = 10) -> list[Path]:
    """Folders directly containing at least min_images image files."""
    root = Path(root)
    out = []
    for d in [root, *[p for p in root.rglob("*") if p.is_dir()]]:
        n = sum(1 for f in d.iterdir() if f.is_file() and f.suffix.lower() in IMAGE_EXTS)
        if n >= min_images:
            out.append(d)
    return sorted(out)


# ---------------------------------------------------------------------------
# Frame sampling
# ---------------------------------------------------------------------------
def resize_max_side(frame: np.ndarray, max_side: int | None = None) -> np.ndarray:
    """Shrink a frame so its longer side is max_side (never enlarges)."""
    max_side = max_side or _V["max_frame_side"]
    h, w = frame.shape[:2]
    scale = max_side / max(h, w)
    if scale >= 1.0:
        return frame
    return cv2.resize(frame, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)


class VideoSampler:
    """Read a video at ~sample_fps by skipping frames cheaply.

    Usage:
        with VideoSampler("clip.avi") as vs:
            print(vs.src_fps, vs.eff_fps)
            for src_idx, t, frame in vs.frames():
                ...

    eff_fps is the real rate of the sampled stream (src_fps / step). Pass THAT
    to sliding_windows(), not the nominal sample_fps, so window lengths are right.
    """

    def __init__(self, path: str | Path, sample_fps: float | None = None,
                 max_seconds: float | None = None):
        self.path = str(path)
        self.sample_fps = float(sample_fps or _V["sample_fps"])
        self.max_seconds = max_seconds

        self.cap = cv2.VideoCapture(self.path)
        if not self.cap.isOpened():
            raise IOError(f"Cannot open video: {self.path}")

        src = float(self.cap.get(cv2.CAP_PROP_FPS) or 0.0)
        if not np.isfinite(src) or src <= 1.0 or src > 240.0:
            src = 30.0   # container did not report a sane fps
        self.src_fps = src
        self.step = max(1, int(round(src / self.sample_fps)))
        self.eff_fps = src / self.step
        self.n_src_frames = int(self.cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)

    @property
    def duration_s(self) -> float:
        return self.n_src_frames / self.src_fps if self.n_src_frames else 0.0

    def frames(self) -> Iterator[tuple[int, float, np.ndarray]]:
        max_n = int(self.max_seconds * self.eff_fps) if self.max_seconds else None
        i = yielded = 0
        while True:
            if i % self.step == 0:
                ok, frame = self.cap.read()
            else:
                ok = self.cap.grab()      # skip decoding work for dropped frames
                frame = None
            if not ok:
                break
            if frame is not None:
                yield i, i / self.src_fps, frame
                yielded += 1
                if max_n is not None and yielded >= max_n:
                    break
            i += 1

    def close(self) -> None:
        if self.cap is not None:
            self.cap.release()
            self.cap = None

    def __enter__(self) -> "VideoSampler":
        return self

    def __exit__(self, *exc) -> None:
        self.close()


class ImageSequenceSampler:
    """Same interface as VideoSampler, for a folder of consecutive frame images.

    Some Kaggle mirrors ship NTHU-DDD as extracted frames. Frames are sorted by
    filename. src_fps is the assumed rate those frames were extracted at
    (30 for the original NTHU videos). If the folder was already subsampled,
    pass the real rate.
    """

    def __init__(self, folder: str | Path, src_fps: float = 30.0,
                 sample_fps: float | None = None, max_seconds: float | None = None):
        self.folder = Path(folder)
        self.files = sorted(p for p in self.folder.iterdir()
                            if p.is_file() and p.suffix.lower() in IMAGE_EXTS)
        if not self.files:
            raise IOError(f"No images in: {self.folder}")
        self.src_fps = float(src_fps)
        self.sample_fps = float(sample_fps or _V["sample_fps"])
        self.max_seconds = max_seconds
        self.step = max(1, int(round(self.src_fps / self.sample_fps)))
        self.eff_fps = self.src_fps / self.step
        self.n_src_frames = len(self.files)

    @property
    def duration_s(self) -> float:
        return self.n_src_frames / self.src_fps

    def frames(self) -> Iterator[tuple[int, float, np.ndarray]]:
        max_n = int(self.max_seconds * self.eff_fps) if self.max_seconds else None
        yielded = 0
        for i in range(0, len(self.files), self.step):
            frame = cv2.imread(str(self.files[i]))
            if frame is None:
                continue
            yield i, i / self.src_fps, frame
            yielded += 1
            if max_n is not None and yielded >= max_n:
                break

    def close(self) -> None:
        pass

    def __enter__(self) -> "ImageSequenceSampler":
        return self

    def __exit__(self, *exc) -> None:
        self.close()


# ---------------------------------------------------------------------------
# Face crop (optional)
# ---------------------------------------------------------------------------
class FaceCropper:
    """Haar-cascade face detector + square crop with margin.

    Fast and dependency-free, but less robust than MediaPipe for side views.
    Use it for CNN experiments and visual checks, not for the feature pipeline.
    """

    def __init__(self, scale_factor: float = 1.1, min_neighbors: int = 5,
                 min_size: int = 60):
        path = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
        self._det = cv2.CascadeClassifier(path)
        if self._det.empty():
            raise IOError(f"Could not load Haar cascade: {path}")
        self.scale_factor = scale_factor
        self.min_neighbors = min_neighbors
        self.min_size = min_size

    def detect(self, frame_bgr: np.ndarray) -> tuple[int, int, int, int] | None:
        """Largest face as (x, y, w, h), or None."""
        gray = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY)
        gray = cv2.equalizeHist(gray)
        faces = self._det.detectMultiScale(
            gray, scaleFactor=self.scale_factor, minNeighbors=self.min_neighbors,
            minSize=(self.min_size, self.min_size))
        if len(faces) == 0:
            return None
        x, y, w, h = max(faces, key=lambda f: f[2] * f[3])
        return int(x), int(y), int(w), int(h)

    def crop(self, frame_bgr: np.ndarray, margin: float = 0.25,
             size: int | None = 224) -> np.ndarray | None:
        """Square face crop (with margin), resized to size x size. None if no face."""
        box = self.detect(frame_bgr)
        if box is None:
            return None
        x, y, w, h = box
        cx, cy = x + w / 2.0, y + h / 2.0
        half = max(w, h) * (1.0 + margin) / 2.0
        H, W = frame_bgr.shape[:2]
        x0, x1 = int(max(0, cx - half)), int(min(W, cx + half))
        y0, y1 = int(max(0, cy - half)), int(min(H, cy + half))
        face = frame_bgr[y0:y1, x0:x1]
        if face.size == 0:
            return None
        return cv2.resize(face, (size, size), interpolation=cv2.INTER_AREA) if size else face


# ---------------------------------------------------------------------------
# Self-test
#   python -m src.preprocessing --video clip.mp4
#   python -m src.preprocessing --video clip.mp4 --save_crops out_crops --n 20
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    import argparse

    ap = argparse.ArgumentParser(description="Test frame sampling and face crop")
    ap.add_argument("--video", help="path to a video file")
    ap.add_argument("--folder", help="folder of consecutive frame images")
    ap.add_argument("--save_crops", help="folder to save face crops into")
    ap.add_argument("--n", type=int, default=50, help="max sampled frames to process")
    args = ap.parse_args()

    if not (args.video or args.folder):
        ap.error("give --video or --folder")

    sampler = VideoSampler(args.video) if args.video else ImageSequenceSampler(args.folder)
    cropper = FaceCropper() if args.save_crops else None
    if args.save_crops:
        Path(args.save_crops).mkdir(parents=True, exist_ok=True)

    with sampler as s:
        print(f"source fps: {s.src_fps:.1f} | step: {s.step} | "
              f"effective fps: {s.eff_fps:.2f} | duration: {s.duration_s:.1f}s")
        n = saved = 0
        for src_idx, t, frame in s.frames():
            n += 1
            if cropper is not None:
                face = cropper.crop(frame)
                if face is not None:
                    cv2.imwrite(str(Path(args.save_crops) / f"crop_{src_idx:06d}.jpg"), face)
                    saved += 1
            if n >= args.n:
                break
        print(f"sampled frames: {n}" + (f" | face crops saved: {saved}" if cropper else ""))