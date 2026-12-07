"""Labels: sample discovery, label assignment and subject-wise splits.

NTHU-DDD (fatigue head)
    discover_nthu_samples(root) -> DataFrame with columns
        path     : path relative to root
        kind     : "image" | "video"
        label    : 1 = drowsy, 0 = alert, -1 = unknown (excluded from training)
        subject  : subject/group id (used for splitting)
        split    : "train" | "val" | "test"

Labels come from folder/file names (drowsy / notdrowsy ...). If your copy has
per-frame annotation text files instead, extract_features.py will get a parser
once we see them.

Multi-head targets
    TARGETS lists the 4 model heads. A sample only has labels for the heads its
    dataset provides; the others are NaN and are ignored by the masked loss.
"""
from __future__ import annotations

import re
import zlib
from pathlib import Path

import numpy as np
import pandas as pd

from .config import CFG
from .inspect_datasets import label_hint

_N = CFG["nthu"]
VIDEO_EXTS = {e.lower() for e in _N["video_extensions"]}
IMAGE_EXTS = {e.lower() for e in _N["image_extensions"]}

# Model heads, in fixed order. Used by dataset.py, model.py, train.py, predict.py.
TARGETS = ("attention", "fatigue", "distraction", "cognitiveLoad")


def empty_targets() -> np.ndarray:
    """(4,) vector of NaN. Fill only the heads a dataset actually labels."""
    return np.full(len(TARGETS), np.nan, dtype=np.float32)


def make_targets(**values: float) -> np.ndarray:
    """make_targets(fatigue=1.0) -> [nan, 1.0, nan, nan]"""
    y = empty_targets()
    for name, v in values.items():
        y[TARGETS.index(name)] = float(v)
    return y


# ---------------------------------------------------------------------------
# NTHU: label + subject from path
# ---------------------------------------------------------------------------
def nthu_label(path: Path, root: Path) -> int:
    """1 drowsy, 0 alert, -1 unknown, guessed from folder/file names."""
    hint = label_hint(path, root)
    return {"drowsy": 1, "alert": 0}.get(hint, -1)


_DIR_SUBJECT = re.compile(r"^(?:subject|sub|s|id|person|driver)?[_\- ]?(\d{1,3})$", re.I)
_FILE_SUBJECT = re.compile(r"^(?:subject|sub|s|id)?[_\-]?(\d{2,3})[_\-]", re.I)
_TRAILING_NUM = re.compile(r"[_\-]?\d+$")


def nthu_subject(path: Path, root: Path) -> str:
    """Best-effort subject id from the path.

    1. a folder named like 001 / subject_12 / s3
    2. a filename starting like 012_glasses_... or subject5_...
    3. filename with trailing frame number stripped (frames from one clip share it)
    4. "unknown"
    """
    rel = path.relative_to(root)
    for part in rel.parts[:-1]:
        m = _DIR_SUBJECT.match(part)
        if m:
            return f"S{int(m.group(1)):03d}"
    stem = rel.stem
    m = _FILE_SUBJECT.match(stem)
    if m:
        return f"S{int(m.group(1)):03d}"
    stripped = _TRAILING_NUM.sub("", stem)
    if stripped and stripped != stem and len(stripped) >= 3:
        return f"G_{stripped}"
    return "unknown"


# ---------------------------------------------------------------------------
# Discovery
# ---------------------------------------------------------------------------
def discover_nthu_samples(root: str | Path) -> pd.DataFrame:
    """Scan root for videos and images and return one row per file."""
    root = Path(root)
    if not root.exists():
        raise FileNotFoundError(f"NTHU folder not found: {root}")

    rows = []
    for p in root.rglob("*"):
        if not p.is_file() or "__MACOSX" in p.parts or p.name.startswith("."):
            continue
        ext = p.suffix.lower()
        if ext in VIDEO_EXTS:
            kind = "video"
        elif ext in IMAGE_EXTS:
            kind = "image"
        else:
            continue
        rows.append({
            "path": str(p.relative_to(root)),
            "kind": kind,
            "label": nthu_label(p, root),
            "subject": nthu_subject(p, root),
        })

    df = pd.DataFrame(rows, columns=["path", "kind", "label", "subject"])
    if df.empty:
        return df.assign(split=pd.Series(dtype=str))
    df = df.sort_values("path").reset_index(drop=True)
    return assign_splits(df)


# ---------------------------------------------------------------------------
# Subject-wise split (no subject appears in two splits)
# ---------------------------------------------------------------------------
def _hash_split(key: str, val_frac: float, test_frac: float) -> str:
    u = (zlib.crc32(key.encode()) % 10_000) / 10_000.0
    if u < test_frac:
        return "test"
    if u < test_frac + val_frac:
        return "val"
    return "train"


def assign_splits(df: pd.DataFrame, val_frac: float | None = None,
                  test_frac: float | None = None, seed: int | None = None) -> pd.DataFrame:
    """Add a 'split' column. Whole subjects go to one split, never part of one.

    With fewer than 3 distinct subjects (e.g. a mirror with no subject info),
    it falls back to a per-file hash split. That LEAKS neighbouring frames of
    the same person between splits, so test accuracy will be optimistic.
    """
    val_frac = _N["val_subject_fraction"] if val_frac is None else val_frac
    test_frac = _N["test_subject_fraction"] if test_frac is None else test_frac
    seed = CFG["model"]["seed"] if seed is None else seed

    df = df.copy()
    subjects = sorted(df["subject"].unique())
    real = [s for s in subjects if s != "unknown"]

    if len(real) >= 3 and "unknown" not in subjects:
        rng = np.random.default_rng(seed)
        order = list(rng.permutation(real))
        n = len(order)
        n_test = max(1, int(round(n * test_frac)))
        n_val = max(1, int(round(n * val_frac)))
        test_s = set(order[:n_test])
        val_s = set(order[n_test:n_test + n_val])
        df["split"] = df["subject"].map(
            lambda s: "test" if s in test_s else ("val" if s in val_s else "train"))
        df.attrs["split_mode"] = "subject"
    else:
        df["split"] = df["path"].map(lambda p: _hash_split(p, val_frac, test_frac))
        df.attrs["split_mode"] = "file_hash (LEAKY: no usable subject ids)"
    return df


def summarize(df: pd.DataFrame) -> None:
    """Print a short report. Read this before extracting features."""
    print(f"Samples: {len(df)} | split mode: {df.attrs.get('split_mode', '?')}")
    if df.empty:
        print("[!] No videos or images found.")
        return
    print("\nBy kind:", df["kind"].value_counts().to_dict())
    print("Labels (1=drowsy, 0=alert, -1=unknown):", df["label"].value_counts().to_dict())
    print(f"Subjects/groups: {df['subject'].nunique()}")
    print("\nSplit x label:")
    print(pd.crosstab(df["split"], df["label"]))
    if (df["label"] == -1).mean() > 0.2:
        print("\n[!] Over 20% of files have no label hint. Labels may live in annotation "
              "files. Run inspect_datasets and show me the annotation peek.")
    if "leaky" in df.attrs.get("split_mode", "").lower():
        print("\n[!] No subject ids found, so the split is per file. Treat test scores as "
              "optimistic.")


# ---------------------------------------------------------------------------
# CLI
#   python -m src.labels --root /content/data/NTHU_DDD --save
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    import argparse
    from . import config as C

    ap = argparse.ArgumentParser(description="Discover NTHU samples and labels")
    ap.add_argument("--root", help="NTHU folder (default: from config.yaml)")
    ap.add_argument("--local", action="store_true", help="use Colab local copy")
    ap.add_argument("--save", action="store_true", help="save nthu_samples.csv to features/")
    args = ap.parse_args()

    root = Path(args.root) if args.root else C.nthu_dir(use_local_copy=args.local)
    samples = discover_nthu_samples(root)
    summarize(samples)
    print("\nFirst rows:")
    print(samples.head(8).to_string())

    if args.save:
        out = C.features_dir() / "nthu_samples.csv"
        samples.to_csv(out, index=False)
        print(f"\nSaved: {out}")