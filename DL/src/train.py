"""Training loop: masked multi-head loss, class weighting, early stopping.

Each row only teaches the heads it has labels for (mask from dataset.py).
NTHU rows carry fatigue labels only, so only the fatigue head learns from them.

Loss
    BCEWithLogits per element x mask, averaged per head, then averaged over the
    heads that have labels. Binary heads get pos_weight = n_neg / n_pos
    (clipped) so an imbalanced dataset does not collapse to "always alert".

Early stopping
    On the mean validation loss over labelled heads. The best weights are kept
    and saved. If there is no val split, it falls back to train loss (warned).

Outputs (in models/)
    focus_mlp.pt         weights + arch + feature/target names + metrics
    scaler.joblib        feature scaler fitted on train only
    train_history.json   per-epoch losses
The checkpoint's "extra" records trained_heads, so predict.py never presents an
untrained head as a real estimate.
"""
from __future__ import annotations

import argparse
import copy
import json
import random
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
from sklearn.metrics import roc_auc_score

from . import config as C
from .dataset import build_loaders, head_summary, load_features, save_scaler, select
from .labels import TARGETS
from .model import FocusMLP, count_params, save_checkpoint


def set_seed(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    torch.cuda.manual_seed_all(seed)


# ---------------------------------------------------------------------------
# Loss helpers
# ---------------------------------------------------------------------------
def is_binary(v: np.ndarray) -> bool:
    return v.size > 0 and bool(np.all((v == 0) | (v == 1)))


def compute_pos_weight(T_train: np.ndarray) -> torch.Tensor:
    """Per-head n_neg / n_pos for binary heads, 1.0 otherwise (clipped to 0.1..10)."""
    w = np.ones(len(TARGETS), dtype=np.float32)
    for j in range(len(TARGETS)):
        v = T_train[:, j]
        v = v[~np.isnan(v)]
        if is_binary(v) and 0 < v.sum() < len(v):
            w[j] = np.clip((len(v) - v.sum()) / v.sum(), 0.1, 10.0)
    return torch.from_numpy(w)


def masked_loss(logits, t, m, bce) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
    """Returns (scalar loss, per-head loss SUM, per-head label COUNT)."""
    per_elem = bce(logits, t) * m                     # (B, 4)
    sums, counts = per_elem.sum(0), m.sum(0)
    has = counts > 0
    if not has.any():
        return logits.sum() * 0.0, sums.detach(), counts.detach()
    loss = (sums[has] / counts[has]).mean()
    return loss, sums.detach(), counts.detach()


# ---------------------------------------------------------------------------
# One pass over a loader
# ---------------------------------------------------------------------------
def run_epoch(model, loader, bce, device, optimizer=None, keep_outputs=False):
    train = optimizer is not None
    model.train(train)
    sums = torch.zeros(len(TARGETS))
    counts = torch.zeros(len(TARGETS))
    outs: list[tuple] = []

    with torch.set_grad_enabled(train):
        for x, t, m in loader:
            if train and x.size(0) < 2:               # BatchNorm needs >= 2 rows
                continue
            x, t, m = x.to(device), t.to(device), m.to(device)
            logits = model(x)
            loss, s, c = masked_loss(logits, t, m, bce)
            if train:
                optimizer.zero_grad(set_to_none=True)
                loss.backward()
                nn.utils.clip_grad_norm_(model.parameters(), 5.0)
                optimizer.step()
            sums += s.cpu()
            counts += c.cpu()
            if keep_outputs:
                outs.append((torch.sigmoid(logits).cpu(), t.cpu(), m.cpu()))

    per_head = (sums / counts.clamp(min=1)).numpy()
    has = (counts > 0).numpy()
    mean = float(per_head[has].mean()) if has.any() else float("nan")
    return mean, per_head, has, outs


def head_metrics(outs) -> dict[str, dict]:
    """Accuracy / AUC for binary heads, MAE for continuous ones."""
    if not outs:
        return {}
    s = torch.cat([o[0] for o in outs]).numpy()
    t = torch.cat([o[1] for o in outs]).numpy()
    m = torch.cat([o[2] for o in outs]).numpy().astype(bool)
    res: dict[str, dict] = {}
    for j, name in enumerate(TARGETS):
        if not m[:, j].any():
            continue
        y, p = t[m[:, j], j], s[m[:, j], j]
        r: dict = {"n": int(len(y))}
        if is_binary(y):
            r["accuracy"] = float(((p >= 0.5) == (y == 1)).mean())
            r["positive_rate"] = float(y.mean())
            if 0 < y.sum() < len(y):
                r["auc"] = float(roc_auc_score(y, p))
        else:
            r["mae"] = float(np.abs(p - y).mean())
        res[name] = r
    return res


# ---------------------------------------------------------------------------
# Training
# ---------------------------------------------------------------------------
def train(
    files: list[Path],
    epochs: int | None = None,
    lr: float | None = None,
    batch_size: int | None = None,
    out_path: Path | None = None,
) -> Path:
    cfg = C.CFG["model"]
    epochs = epochs or cfg["epochs"]
    lr = lr or cfg["lr"]
    set_seed(cfg["seed"])
    device = "cuda" if torch.cuda.is_available() else "cpu"

    data = load_features(files)
    print(f"Loaded {len(data['X'])} rows from {[f.name for f in files]}\n")
    head_summary(data)

    loaders, scaler = build_loaders(data, batch_size=batch_size)
    train_loader, val_loader, test_loader = loaders["train"], loaders["val"], loaders["test"]

    T_train = select(data, "train")["T"]
    trained_heads = [h for j, h in enumerate(TARGETS) if not np.isnan(T_train[:, j]).all()]
    pos_weight = compute_pos_weight(T_train)
    print(f"\nTrained heads: {trained_heads}")
    print(f"pos_weight   : {dict(zip(TARGETS, [round(float(w), 2) for w in pos_weight]))}")

    model = FocusMLP().to(device)
    print(f"Model params : {count_params(model):,} | device: {device}")
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=cfg["weight_decay"])
    sched = torch.optim.lr_scheduler.ReduceLROnPlateau(opt, factor=0.5, patience=3)
    bce_train = nn.BCEWithLogitsLoss(reduction="none", pos_weight=pos_weight.to(device))
    bce_eval = nn.BCEWithLogitsLoss(reduction="none")      # unweighted, comparable across runs

    monitor = val_loader if val_loader is not None else train_loader
    if val_loader is None:
        print("[!] No val split: early stopping will watch TRAIN loss (it cannot detect overfitting).")

    best_loss, best_state, best_epoch, bad = float("inf"), None, 0, 0
    history = []
    t0 = time.time()

    for ep in range(1, epochs + 1):
        tr_loss, _, _, _ = run_epoch(model, train_loader, bce_train, device, optimizer=opt)
        va_loss, va_heads, has, _ = run_epoch(model, monitor, bce_eval, device)
        sched.step(va_loss)
        history.append(dict(epoch=ep, train_loss=tr_loss, val_loss=va_loss,
                            lr=opt.param_groups[0]["lr"]))

        improved = va_loss < best_loss - 1e-4
        if improved:
            best_loss, best_epoch, bad = va_loss, ep, 0
            best_state = copy.deepcopy(model.state_dict())
        else:
            bad += 1
        print(f"epoch {ep:3d}/{epochs} | train {tr_loss:.4f} | val {va_loss:.4f}"
              f"{'  *' if improved else ''} | lr {opt.param_groups[0]['lr']:.1e}")
        if bad >= cfg["patience"]:
            print(f"Early stop: no improvement for {cfg['patience']} epochs.")
            break

    model.load_state_dict(best_state)
    print(f"\nBest epoch {best_epoch} (val loss {best_loss:.4f}) | {time.time() - t0:.0f}s")

    metrics = {}
    for name, loader in (("train", train_loader), ("val", val_loader), ("test", test_loader)):
        if loader is None:
            continue
        _, _, _, outs = run_epoch(model, loader, bce_eval, device, keep_outputs=True)
        metrics[name] = head_metrics(outs)
        for head, r in metrics[name].items():
            print(f"  {name:5s} {head:13s} " + "  ".join(f"{k}={v:.3f}" if isinstance(v, float)
                                                          else f"{k}={v}" for k, v in r.items()))

    model.cpu()
    ckpt = save_checkpoint(model, out_path, extra=dict(
        trained_heads=trained_heads, best_epoch=best_epoch, best_val_loss=best_loss,
        metrics=metrics, pos_weight=[float(w) for w in pos_weight],
        monitored_split="val" if val_loader is not None else "train",
        source_files=[f.name for f in files]))
    save_scaler(scaler, ckpt.parent / "scaler.joblib")
    (ckpt.parent / "train_history.json").write_text(json.dumps(history, indent=2))
    print(f"\nSaved model : {ckpt}\nSaved scaler: {ckpt.parent / 'scaler.joblib'}")
    return ckpt


# ---------------------------------------------------------------------------
# CLI
#   python -m src.train --tag test200 --epochs 5      (smoke test)
#   python -m src.train --tag full
#   python -m src.train --files a.npz b.npz           (NTHU + DAiSEE later)
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Train the FocusMirror baseline MLP")
    ap.add_argument("--tag", default="full", help="nthu_features_<tag>.npz in features/")
    ap.add_argument("--files", nargs="+", help="explicit npz files (overrides --tag)")
    ap.add_argument("--epochs", type=int)
    ap.add_argument("--lr", type=float)
    ap.add_argument("--batch_size", type=int)
    ap.add_argument("--out", help="checkpoint path (default: models/focus_mlp.pt)")
    args = ap.parse_args()

    files = ([Path(f) for f in args.files] if args.files
             else [C.features_dir() / f"nthu_features_{args.tag}.npz"])
    train(files, args.epochs, args.lr, args.batch_size, Path(args.out) if args.out else None)