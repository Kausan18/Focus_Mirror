"""PyTorch dataset with masked multi-head targets.

Loads the .npz files written by extract_features.py (NTHU now, DAiSEE later)
and turns them into tensors:

    x     (27,)  standardised features
    t     (4,)   targets for [attention, fatigue, distraction, cognitiveLoad]
    mask  (4,)   1.0 where the target exists, 0.0 where it does not

NTHU only has fatigue labels, so its rows have mask = [0, 1, 0, 0].
train.py multiplies the loss by the mask, so each row only teaches the heads
its dataset can actually label.

Two npz layouts are understood:
    "y"        (N,)    binary NTHU labels -> written into the fatigue column
    "targets"  (N, 4)  full target matrix with NaN for missing heads (DAiSEE later)

The scaler (mean/std) is fitted on the TRAIN split only, so no information from
val/test leaks in. It is saved next to the model and reused at inference.
"""
from __future__ import annotations

from pathlib import Path

import joblib
import numpy as np
import torch
from sklearn.preprocessing import StandardScaler
from torch.utils.data import DataLoader, Dataset

from . import config as C
from .features import FEATURE_NAMES
from .labels import TARGETS

SPLITS = ("train", "val", "test")
FATIGUE_COL = TARGETS.index("fatigue")


# ---------------------------------------------------------------------------
# Loading
# ---------------------------------------------------------------------------
def load_features(paths: str | Path | list[str | Path]) -> dict[str, np.ndarray]:
    """Load one or more npz files and concatenate them.

    Returns a dict with X (N,27), T (N,4), subject, split, source, dataset.
    """
    if isinstance(paths, (str, Path)):
        paths = [paths]

    parts: list[dict] = []
    for p in paths:
        p = Path(p)
        if not p.exists():
            raise FileNotFoundError(f"Feature file not found: {p}")
        d = np.load(p, allow_pickle=False)

        names = [str(n) for n in d["feature_names"]]
        if names != list(FEATURE_NAMES):
            raise ValueError(
                f"{p.name}: feature columns differ from features.FEATURE_NAMES. "
                "Re-run extraction with the current code.")

        X = d["X"].astype(np.float32)
        if "targets" in d.files:
            T = d["targets"].astype(np.float32)
        else:
            T = np.full((len(X), len(TARGETS)), np.nan, dtype=np.float32)
            T[:, FATIGUE_COL] = d["y"].astype(np.float32)

        parts.append(dict(
            X=X, T=T,
            subject=d["subject"].astype(str),
            split=d["split"].astype(str),
            source=d["source"].astype(str),
            dataset=np.full(len(X), p.stem.split("_")[0], dtype=object),
        ))

    return {k: np.concatenate([q[k] for q in parts]) for k in parts[0]}


def select(data: dict[str, np.ndarray], split: str) -> dict[str, np.ndarray]:
    m = data["split"] == split
    return {k: v[m] for k, v in data.items()}


# ---------------------------------------------------------------------------
# Scaler
# ---------------------------------------------------------------------------
def fit_scaler(X_train: np.ndarray) -> StandardScaler:
    """Standardise features using TRAIN rows only."""
    sc = StandardScaler()
    sc.fit(X_train)
    sc.scale_[sc.scale_ < 1e-6] = 1.0      # constant column: avoid divide-by-zero
    return sc


def apply_scaler(sc: StandardScaler, X: np.ndarray) -> np.ndarray:
    return np.clip(sc.transform(X), -10.0, 10.0).astype(np.float32)


def save_scaler(sc: StandardScaler, path: str | Path | None = None) -> Path:
    path = Path(path) if path else C.models_dir() / "scaler.joblib"
    joblib.dump(sc, path)
    return path


def load_scaler(path: str | Path | None = None) -> StandardScaler:
    path = Path(path) if path else C.models_dir() / "scaler.joblib"
    return joblib.load(path)


# ---------------------------------------------------------------------------
# Dataset
# ---------------------------------------------------------------------------
class FocusDataset(Dataset):
    """Holds standardised features and masked multi-head targets in memory."""

    def __init__(self, X: np.ndarray, T: np.ndarray):
        mask = ~np.isnan(T)
        self.x = torch.from_numpy(np.ascontiguousarray(X, dtype=np.float32))
        self.t = torch.from_numpy(np.nan_to_num(T, nan=0.0).astype(np.float32))
        self.m = torch.from_numpy(mask.astype(np.float32))

    def __len__(self) -> int:
        return len(self.x)

    def __getitem__(self, i: int):
        return self.x[i], self.t[i], self.m[i]


# ---------------------------------------------------------------------------
# Loaders
# ---------------------------------------------------------------------------
def build_loaders(
    data: dict[str, np.ndarray],
    batch_size: int | None = None,
    scaler: StandardScaler | None = None,
) -> tuple[dict[str, DataLoader | None], StandardScaler]:
    """Make train/val/test loaders. Fits the scaler on train if none is given."""
    batch_size = batch_size or C.CFG["model"]["batch_size"]

    parts = {s: select(data, s) for s in SPLITS}
    if len(parts["train"]["X"]) == 0:
        raise ValueError("Train split is empty. Check labels.py output and the split mode.")

    if scaler is None:
        scaler = fit_scaler(parts["train"]["X"])

    loaders: dict[str, DataLoader | None] = {}
    for s in SPLITS:
        p = parts[s]
        if len(p["X"]) == 0:
            print(f"[!] split '{s}' is empty")
            loaders[s] = None
            continue
        ds = FocusDataset(apply_scaler(scaler, p["X"]), p["T"])
        loaders[s] = DataLoader(ds, batch_size=batch_size, shuffle=(s == "train"),
                                drop_last=False, num_workers=0)
    return loaders, scaler


def head_summary(data: dict[str, np.ndarray]) -> None:
    """Per split and head: how many labelled rows, and the mean target."""
    print(f"{'split':6s} {'rows':>7s}  " +
          "  ".join(f"{h[:10]:>12s}" for h in TARGETS))
    for s in SPLITS:
        p = select(data, s)
        n = len(p["X"])
        cells = []
        for j in range(len(TARGETS)):
            v = p["T"][:, j]
            v = v[~np.isnan(v)]
            cells.append(f"{len(v):>6d} ({v.mean():.2f})" if len(v) else f"{'-':>12s}")
        print(f"{s:6s} {n:>7d}  " + "  ".join(f"{c:>12s}" for c in cells))


# ---------------------------------------------------------------------------
# Self-test
#   python -m src.dataset                                  (nthu_features_full.npz)
#   python -m src.dataset --tag test200
#   python -m src.dataset --file /path/to/nthu_features_full.npz
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    import argparse

    ap = argparse.ArgumentParser(description="Check the feature file and loaders")
    ap.add_argument("--file", help="path to an npz file")
    ap.add_argument("--tag", default="full", help="nthu_features_<tag>.npz in features/")
    args = ap.parse_args()

    path = Path(args.file) if args.file else C.features_dir() / f"nthu_features_{args.tag}.npz"
    data = load_features(path)
    print(f"Loaded {len(data['X'])} rows from {path.name}\n")
    head_summary(data)

    loaders, sc = build_loaders(data, batch_size=64)
    x, t, m = next(iter(loaders["train"]))
    print(f"\nbatch x {tuple(x.shape)} | t {tuple(t.shape)} | mask {tuple(m.shape)}")
    print("mask columns used:", dict(zip(TARGETS, m.sum(0).int().tolist())))
    print(f"scaled x: mean {x.mean():.2f}, std {x.std():.2f} (roughly 0 and 1 is good)")