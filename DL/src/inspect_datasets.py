"""Dataset inspection: find out what a downloaded dataset actually looks like.

Run it on the real download BEFORE writing extraction code. It reports:
  - folder tree (shallow), file-type counts, total size
  - videos (count, fps, resolution, duration of a few samples)
  - image folders (count, images per folder)
  - annotation files (.txt/.csv/.json/.xml) with a peek at their contents
  - label hints from folder/file names (drowsy / alert / yawning ...)
  - DAiSEE: AllLabels.csv distributions + clips per split

It never modifies data. The report can be saved as JSON.
"""
from __future__ import annotations

import json
import os
from collections import Counter
from pathlib import Path

import cv2

from . import config as C

VIDEO_EXTS = {".avi", ".mp4", ".mov", ".mkv", ".wmv"}
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".bmp"}
ANNOT_EXTS = {".txt", ".csv", ".json", ".xml", ".xlsx"}

# Order matters: "not drowsy" patterns must be checked before "drowsy".
ALERT_HINTS = ("notdrowsy", "not_drowsy", "not-drowsy", "nondrowsy", "non_drowsy",
               "non-drowsy", "alert", "awake", "normal", "nonsleepy", "notsleepy")
DROWSY_HINTS = ("drowsy", "drowsiness", "sleepy", "sleep", "fatigue", "yawn",
                "nodding", "slowblink", "slow_blink")


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _human(n: float) -> str:
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if n < 1024:
            return f"{n:.1f} {unit}"
        n /= 1024
    return f"{n:.1f} PB"


def label_hint(path: Path, root: Path) -> str:
    """Guess 'alert' / 'drowsy' / 'unknown' from path names below root."""
    try:
        rel = path.relative_to(root)
    except ValueError:
        rel = path
    text = "/".join(rel.parts).lower().replace(" ", "")
    if any(h in text for h in ALERT_HINTS):
        return "alert"
    if any(h in text for h in DROWSY_HINTS):
        return "drowsy"
    return "unknown"


def scan(root: Path) -> dict:
    """Walk the tree once and collect everything we need."""
    ext_count: Counter = Counter()
    total_bytes = 0
    videos: list[Path] = []
    annots: list[Path] = []
    img_per_dir: Counter = Counter()
    dirs: list[Path] = []

    for dirpath, dirnames, filenames in os.walk(root):
        d = Path(dirpath)
        dirs.append(d)
        for fn in filenames:
            p = d / fn
            ext = p.suffix.lower() or "(none)"
            ext_count[ext] += 1
            try:
                total_bytes += p.stat().st_size
            except OSError:
                pass
            if ext in VIDEO_EXTS:
                videos.append(p)
            elif ext in IMAGE_EXTS:
                img_per_dir[d] += 1
            elif ext in ANNOT_EXTS:
                annots.append(p)

    return dict(ext_count=ext_count, total_bytes=total_bytes, videos=sorted(videos),
                annots=sorted(annots), img_per_dir=img_per_dir, dirs=dirs)


def print_tree(root: Path, max_depth: int = 3, max_entries: int = 12) -> None:
    """Shallow folder tree. Long folders are truncated."""
    def walk(d: Path, depth: int, prefix: str) -> None:
        try:
            entries = sorted(d.iterdir(), key=lambda p: (p.is_file(), p.name.lower()))
        except OSError:
            return
        shown = entries[:max_entries]
        for i, p in enumerate(shown):
            last = (i == len(shown) - 1) and len(entries) <= max_entries
            print(f"{prefix}{'└── ' if last else '├── '}{p.name}{'/' if p.is_dir() else ''}")
            if p.is_dir() and depth < max_depth:
                walk(p, depth + 1, prefix + ("    " if last else "│   "))
        if len(entries) > max_entries:
            print(f"{prefix}└── ... (+{len(entries) - max_entries} more)")

    print(f"{root}/")
    walk(root, 1, "")


def probe_video(path: Path) -> dict:
    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        return {"path": str(path), "ok": False}
    fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
    h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
    cap.release()
    return {"path": str(path), "ok": True, "fps": round(fps, 2), "frames": n,
            "size": f"{w}x{h}", "duration_s": round(n / fps, 1) if fps > 1 else None}


def peek_text(path: Path, n_lines: int = 3, max_chars: int = 160) -> list[str]:
    try:
        with open(path, "r", errors="replace") as f:
            return [f.readline().rstrip("\n")[:max_chars] for _ in range(n_lines)]
    except OSError:
        return ["<unreadable>"]


# ---------------------------------------------------------------------------
# NTHU-DDD
# ---------------------------------------------------------------------------
def inspect_nthu(root: Path, n_probe: int = 5, n_annot_peek: int = 5) -> dict:
    root = Path(root)
    if not root.exists():
        print(f"[!] Folder not found: {root}")
        return {"root": str(root), "exists": False}

    print("=" * 70)
    print(f"NTHU-DDD inspection: {root}")
    print("=" * 70)
    print_tree(root)

    s = scan(root)
    print(f"\nTotal size: {_human(s['total_bytes'])}")
    print("\nFile types:")
    for ext, c in s["ext_count"].most_common(12):
        print(f"  {ext:10s} {c}")

    report: dict = {"root": str(root), "exists": True,
                    "ext_count": dict(s["ext_count"]), "size_bytes": s["total_bytes"]}

    # ---- videos ----
    vids = s["videos"]
    report["n_videos"] = len(vids)
    if vids:
        print(f"\nVideos: {len(vids)}")
        step = max(1, len(vids) // n_probe)
        probes = [probe_video(v) for v in vids[::step][:n_probe]]
        for p in probes:
            name = Path(p["path"]).name
            if p["ok"]:
                print(f"  {name}: {p['size']} @ {p['fps']} fps, "
                      f"{p['frames']} frames, {p['duration_s']} s")
            else:
                print(f"  {name}: could not open")
        report["video_probes"] = probes
        hints = Counter(label_hint(v, root) for v in vids)
        print(f"  label hints from paths: {dict(hints)}")
        report["video_label_hints"] = dict(hints)

    # ---- image folders ----
    img_dirs = {d: c for d, c in s["img_per_dir"].items() if c >= 10}
    report["n_image_folders"] = len(img_dirs)
    if img_dirs:
        total_imgs = sum(img_dirs.values())
        print(f"\nImage folders (>=10 images): {len(img_dirs)} | total images: {total_imgs}")
        for d, c in sorted(img_dirs.items(), key=lambda kv: -kv[1])[:8]:
            print(f"  {d.relative_to(root)}: {c} images  [{label_hint(d, root)}]")
        hint_imgs: Counter = Counter()
        for d, c in img_dirs.items():
            hint_imgs[label_hint(d, root)] += c
        print(f"  images by label hint: {dict(hint_imgs)}")
        report["image_label_hints"] = dict(hint_imgs)

    # ---- annotation files ----
    annots = s["annots"]
    report["n_annotation_files"] = len(annots)
    if annots:
        print(f"\nAnnotation-like files: {len(annots)}")
        step = max(1, len(annots) // n_annot_peek)
        peeks = {}
        for p in annots[::step][:n_annot_peek]:
            lines = peek_text(p) if p.suffix.lower() in {".txt", ".csv", ".json", ".xml"} \
                else ["<binary/excel file>"]
            print(f"  {p.relative_to(root)}")
            for ln in lines:
                print(f"      {ln}")
            peeks[str(p.relative_to(root))] = lines
        report["annotation_peek"] = peeks

    # ---- verdict ----
    print("\n" + "-" * 70)
    if vids and annots:
        layout = "VIDEOS + ANNOTATION FILES (per-frame labels likely in the text files)"
    elif vids:
        layout = "VIDEOS ONLY (labels probably come from folder/file names)"
    elif img_dirs and annots:
        layout = "FRAME IMAGES + ANNOTATION FILES"
    elif img_dirs:
        layout = "FRAME IMAGES ONLY (labels probably come from folder names)"
    else:
        layout = "UNKNOWN: no videos or image folders found. Check the path / unzip step."
    print(f"Detected layout: {layout}")
    report["layout"] = layout
    return report


# ---------------------------------------------------------------------------
# DAiSEE
# ---------------------------------------------------------------------------
def inspect_daisee(root: Path) -> dict:
    import pandas as pd

    root = Path(root)
    if not root.exists():
        print(f"[!] Folder not found: {root}")
        return {"root": str(root), "exists": False}

    print("=" * 70)
    print(f"DAiSEE inspection: {root}")
    print("=" * 70)
    print_tree(root)

    s = scan(root)
    print(f"\nTotal size: {_human(s['total_bytes'])}")
    print(f"Videos: {len(s['videos'])}")

    split_counts: Counter = Counter()
    for v in s["videos"]:
        parts = {x.lower() for x in v.parts}
        for split in ("train", "validation", "test"):
            if split in parts:
                split_counts[split] += 1
    print(f"Videos per split: {dict(split_counts)}")

    report: dict = {"root": str(root), "exists": True, "n_videos": len(s["videos"]),
                    "splits": dict(split_counts)}

    csvs = [p for p in s["annots"] if p.suffix.lower() == ".csv"]
    all_labels = next((p for p in csvs if p.name.lower() == "alllabels.csv"), None)
    print(f"CSV files: {[p.name for p in csvs]}")
    if all_labels is not None:
        df = pd.read_csv(all_labels)
        df.columns = [c.strip() for c in df.columns]
        print(f"\nAllLabels.csv: {len(df)} rows, columns: {list(df.columns)}")
        report["alllabels_rows"] = len(df)
        for col in df.columns[1:]:
            vc = df[col].value_counts().sort_index().to_dict()
            print(f"  {col:12s} {vc}")
            report[f"dist_{col}"] = {str(k): int(v) for k, v in vc.items()}
    else:
        print("[!] AllLabels.csv not found. DAiSEE labels may be split across other CSVs.")
    return report


# ---------------------------------------------------------------------------
# CLI
#   python -m src.inspect_datasets nthu                       (path from config)
#   python -m src.inspect_datasets nthu --root /content/data/NTHU_DDD
#   python -m src.inspect_datasets daisee --root /path/to/DAiSEE --save
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    import argparse

    ap = argparse.ArgumentParser(description="Inspect a downloaded dataset")
    ap.add_argument("dataset", choices=["nthu", "daisee"])
    ap.add_argument("--root", help="dataset folder (default: from config.yaml)")
    ap.add_argument("--local", action="store_true",
                    help="use Colab's fast local copy (/content/data/...)")
    ap.add_argument("--save", action="store_true", help="save JSON report to reports/")
    args = ap.parse_args()

    if args.dataset == "nthu":
        root = Path(args.root) if args.root else C.nthu_dir(use_local_copy=args.local)
        rep = inspect_nthu(root)
    else:
        root = Path(args.root) if args.root else C.daisee_dir(use_local_copy=args.local)
        rep = inspect_daisee(root)

    if args.save:
        out = C.reports_dir() / f"inspect_{args.dataset}.json"
        out.write_text(json.dumps(rep, indent=2, default=str))
        print(f"\nReport saved: {out}")