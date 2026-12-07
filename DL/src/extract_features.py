"""Batch feature extraction for NTHU-DDD (resumable, Colab friendly).

Reads the samples found by labels.py, runs MediaPipe, and saves one table:
    features/nthu_features_<tag>.npz
        X            (N, 27) float32   window/frame feature vectors (FEATURE_NAMES)
        y            (N,)    int8      1 = drowsy, 0 = alert
        subject      (N,)    str
        split        (N,)    str       train / val / test
        source       (N,)    str       file or folder the row came from
        start        (N,)    float32   window start second (0 for single images)
        feature_names, mode

Three input cases, picked automatically per file kind:
    videos            -> sliding windows (10 s, stride 5 s). Best case.
    images, "single"  -> one feature vector per image. Use when images have no
                         time order (shuffled frames). Temporal features
                         (blink rate, motion ...) are 0 for these rows.
    images, "sequence"-> consecutive images in a folder are treated as a video
                         (pass --assume_fps), then windowed like a video.

Resumable: finished videos / folders / shards are cached in
features/nthu_cache_<tag>/. If Colab disconnects, run the same command again.
"""
from __future__ import annotations

import argparse
import json
import zlib
from pathlib import Path

import numpy as np
import pandas as pd
from tqdm import tqdm

from . import config as C
from .features import (
    FEATURE_NAMES, N_FEATURES, frame_features, sliding_windows,
    PERCLOS_THR, MAR_YAWN_THR, GAZE_OFF_CENTER,
)
from .labels import discover_nthu_samples, summarize
from .landmarks import FaceLandmarker
from .preprocessing import VideoSampler, ImageSequenceSampler

import cv2


# ---------------------------------------------------------------------------
# Per-sample extractors
# ---------------------------------------------------------------------------
def single_frame_vector(row: np.ndarray) -> np.ndarray | None:
    """One frame row (7 values) -> 27-d vector. Temporal features stay 0."""
    ear = row[0]
    if not np.isfinite(ear):
        return None
    _, mar, yaw, pitch, roll, gx, gy = (float(v) for v in row)
    f = dict.fromkeys(FEATURE_NAMES, 0.0)
    f.update(
        ear_mean=float(ear), ear_min=float(ear), perclos=float(ear < PERCLOS_THR),
        mar_mean=mar, mar_max=mar, mouth_open_ratio=float(mar > MAR_YAWN_THR),
        yaw_mean=yaw, yaw_abs_mean=abs(yaw), pitch_mean=pitch, roll_mean=roll,
        gaze_x_mean=gx, gaze_y_mean=gy,
        gaze_off_center_ratio=float(abs(gx) > GAZE_OFF_CENTER),
        valid_face_ratio=1.0,
    )
    vec = np.array([f[n] for n in FEATURE_NAMES], dtype=np.float32)
    return np.nan_to_num(vec, nan=0.0, posinf=0.0, neginf=0.0)


def _frames_to_windows(sampler, lm: FaceLandmarker) -> tuple[np.ndarray, np.ndarray, int]:
    """Run any sampler (video or image sequence) -> (feats, starts, n_frames)."""
    lm.reset()
    rows = [frame_features(lm.process(frame)) for _, _, frame in sampler.frames()]
    if not rows:
        return np.zeros((0, N_FEATURES), np.float32), np.zeros((0,), np.float32), 0
    feats, starts = sliding_windows(np.stack(rows), fps=sampler.eff_fps)
    return feats, starts, len(rows)


def extract_video(path: Path, lm: FaceLandmarker):
    with VideoSampler(path) as vs:
        return _frames_to_windows(vs, lm)


def extract_image_folder(folder: Path, lm: FaceLandmarker, assume_fps: float):
    with ImageSequenceSampler(folder, src_fps=assume_fps) as s:
        return _frames_to_windows(s, lm)


# ---------------------------------------------------------------------------
# Cache helpers
# ---------------------------------------------------------------------------
def _key(text: str) -> str:
    return f"{zlib.crc32(text.encode()):08x}"


def _save_part(path: Path, **arrs) -> None:
    tmp = path.with_suffix(".tmp.npz")
    np.savez_compressed(tmp, **arrs)
    tmp.replace(path)          # atomic: a half-written file never looks finished


class Collector:
    """Gathers rows from all parts into final arrays."""

    def __init__(self):
        self.X, self.y, self.subject, self.split, self.source, self.start = [], [], [], [], [], []

    def add(self, feats, starts, label, subject, split, source):
        n = len(feats)
        if n == 0:
            return
        self.X.append(feats.astype(np.float32))
        self.y += [int(label)] * n
        self.subject += [subject] * n
        self.split += [split] * n
        self.source += [source] * n
        self.start.append(np.asarray(starts, dtype=np.float32))

    def arrays(self):
        if not self.X:
            return None
        return dict(
            X=np.concatenate(self.X), y=np.asarray(self.y, dtype=np.int8),
            subject=np.asarray(self.subject), split=np.asarray(self.split),
            source=np.asarray(self.source), start=np.concatenate(self.start),
        )


# ---------------------------------------------------------------------------
# Main extraction
# ---------------------------------------------------------------------------
def extract_nthu(root: Path, image_mode: str, assume_fps: float, max_items: int | None,
                 shard_size: int) -> Path:
    samples = discover_nthu_samples(root)
    summarize(samples)
    known = samples[samples["label"] >= 0].reset_index(drop=True)
    skipped = len(samples) - len(known)
    if skipped:
        print(f"\n[!] Skipping {skipped} files with unknown label.")
    if known.empty:
        raise SystemExit("No labelled samples. Fix labels first (see labels.py output).")

    tag = "full"
    if max_items:
        known = known.sample(n=min(max_items, len(known)), random_state=0) \
                     .sort_values("path").reset_index(drop=True)
        tag = f"test{max_items}"

    out_dir = C.features_dir()
    cache = out_dir / f"nthu_cache_{tag}"
    cache.mkdir(parents=True, exist_ok=True)
    out_file = out_dir / f"nthu_features_{tag}.npz"

    videos = known[known["kind"] == "video"].reset_index(drop=True)
    images = known[known["kind"] == "image"].reset_index(drop=True)
    print(f"\nTo process: {len(videos)} videos, {len(images)} images "
          f"(image mode: {image_mode}) | cache: {cache}")

    col = Collector()
    stats = {"videos": len(videos), "images": len(images), "frames_seen": 0, "frames_valid": 0}

    # ---------------- videos ----------------
    if len(videos):
        lm = FaceLandmarker()
        try:
            for r in tqdm(videos.itertuples(), total=len(videos), desc="videos"):
                part = cache / f"v_{_key(r.path)}.npz"
                if part.exists():
                    d = np.load(part)
                    feats, starts = d["feats"], d["starts"]
                else:
                    try:
                        feats, starts, _ = extract_video(root / r.path, lm)
                    except IOError as e:
                        tqdm.write(f"  skip {r.path}: {e}")
                        continue
                    _save_part(part, feats=feats, starts=starts)
                col.add(feats, starts, r.label, r.subject, r.split, r.path)
        finally:
            lm.close()

    # ---------------- images ----------------
    if len(images) and image_mode == "sequence":
        images["folder"] = images["path"].map(lambda p: str(Path(p).parent))
        groups = list(images.groupby("folder"))
        lm = FaceLandmarker()
        try:
            for folder, g in tqdm(groups, desc="image folders"):
                part = cache / f"f_{_key(folder)}.npz"
                if part.exists():
                    d = np.load(part)
                    feats, starts = d["feats"], d["starts"]
                else:
                    try:
                        feats, starts, _ = extract_image_folder(root / folder, lm, assume_fps)
                    except IOError as e:
                        tqdm.write(f"  skip {folder}: {e}")
                        continue
                    _save_part(part, feats=feats, starts=starts)
                first = g.iloc[0]
                col.add(feats, starts, first.label, first.subject, first.split, folder)
        finally:
            lm.close()

    elif len(images):                      # single-image mode
        lm = FaceLandmarker(static_image_mode=True)
        n_shards = (len(images) + shard_size - 1) // shard_size
        try:
            for s in tqdm(range(n_shards), desc="image shards"):
                a, b = s * shard_size, min(len(images), (s + 1) * shard_size)
                part = cache / f"i_{shard_size}_{s:05d}.npz"
                if part.exists():
                    d = np.load(part)
                    X, idx, n_seen = d["X"], d["idx"], int(d["n_seen"])
                else:
                    vecs, idx = [], []
                    for i in range(a, b):
                        img = cv2.imread(str(root / images.at[i, "path"]))
                        v = single_frame_vector(frame_features(lm.process(img))) \
                            if img is not None else None
                        if v is not None:
                            vecs.append(v)
                            idx.append(i)
                    X = np.stack(vecs) if vecs else np.zeros((0, N_FEATURES), np.float32)
                    idx, n_seen = np.asarray(idx, dtype=np.int64), b - a
                    _save_part(part, X=X, idx=idx, n_seen=np.int64(n_seen))
                stats["frames_seen"] += n_seen
                stats["frames_valid"] += len(idx)
                if len(idx):
                    rows = images.iloc[idx]
                    col.X.append(X.astype(np.float32))
                    col.y += rows["label"].astype(int).tolist()
                    col.subject += rows["subject"].tolist()
                    col.split += rows["split"].tolist()
                    col.source += rows["path"].tolist()
                    col.start.append(np.zeros(len(idx), np.float32))
        finally:
            lm.close()

    data = col.arrays()
    if data is None:
        raise SystemExit("[!] No features extracted. MediaPipe found no usable faces.")

    mode = "mixed" if len(videos) and len(images) else ("video" if len(videos) else
           f"image-{image_mode}")
    np.savez_compressed(out_file, feature_names=np.asarray(FEATURE_NAMES), mode=mode, **data)
    meta = dict(stats, rows=int(len(data["y"])), mode=mode, tag=tag,
                label_counts={int(k): int(v) for k, v in
                              zip(*np.unique(data["y"], return_counts=True))})
    (out_dir / f"nthu_features_{tag}.json").write_text(json.dumps(meta, indent=2))

    print("\n" + "=" * 60)
    print(f"Saved: {out_file}")
    print(f"Rows: {len(data['y'])} | features: {data['X'].shape[1]} | mode: {mode}")
    print("Label counts (1=drowsy, 0=alert):", meta["label_counts"])
    print("Rows per split:", pd.Series(data["split"]).value_counts().to_dict())
    if stats["frames_seen"]:
        rate = stats["frames_valid"] / stats["frames_seen"]
        print(f"Face found in {rate:.0%} of images"
              + ("  [!] low: NTHU is infrared, so MediaPipe struggles" if rate < 0.7 else ""))
    return out_file


# ---------------------------------------------------------------------------
# CLI
#   quick test : python -m src.extract_features --root /content/data/NTHU_DDD --max_items 200
#   full run   : python -m src.extract_features --root /content/data/NTHU_DDD
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Extract NTHU-DDD features (resumable)")
    ap.add_argument("--root", help="NTHU folder (default: from config.yaml)")
    ap.add_argument("--local", action="store_true", help="use Colab local copy")
    ap.add_argument("--image_mode", choices=["single", "sequence"], default="single",
                    help="how to treat frame images (default: single)")
    ap.add_argument("--assume_fps", type=float, default=30.0,
                    help="frame rate of image folders in sequence mode")
    ap.add_argument("--max_items", type=int, default=None,
                    help="random subset for a quick test run")
    ap.add_argument("--shard_size", type=int, default=2000,
                    help="images per cache shard in single mode")
    args = ap.parse_args()

    root = Path(args.root) if args.root else C.nthu_dir(use_local_copy=args.local)
    extract_nthu(root, args.image_mode, args.assume_fps, args.max_items, args.shard_size)