"""Evaluation and reporting for FocusMirror models.

Computes per-split and per-subject metrics, generates training/ROC/PR/confusion
plots into reports/, and writes reports/eval_report.json.

Works in two modes:
  1. Full dataset evaluation when .npz feature files are available:
         python -m src.evaluate --tag full
         python -m src.evaluate --files features/nthu_features_full.npz
  2. Checkpoint + history report when only models/ artifacts exist locally:
         python -m src.evaluate --history-only
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import torch
from sklearn.metrics import (
    accuracy_score,
    average_precision_score,
    confusion_matrix,
    f1_score,
    mean_absolute_error,
    mean_squared_error,
    precision_recall_curve,
    precision_score,
    r2_score,
    recall_score,
    roc_auc_score,
    roc_curve,
)

from . import config as C
from .dataset import SPLITS, apply_scaler, load_features, load_scaler, select
from .labels import TARGETS
from .model import default_checkpoint_path, load_checkpoint
from .train import is_binary


# ---------------------------------------------------------------------------
# Metric helpers
# ---------------------------------------------------------------------------
def _binary_metrics(y: np.ndarray, p: np.ndarray, threshold: float = 0.5) -> dict[str, Any]:
    pred = (p >= threshold).astype(int)
    y_int = y.astype(int)
    cm = confusion_matrix(y_int, pred, labels=[0, 1])

    out: dict[str, Any] = {
        "n": int(len(y_int)),
        "positive_rate": float(y_int.mean()),
        "threshold": float(threshold),
        "accuracy": float(accuracy_score(y_int, pred)),
        "precision": float(precision_score(y_int, pred, zero_division=0)),
        "recall": float(recall_score(y_int, pred, zero_division=0)),
        "f1": float(f1_score(y_int, pred, zero_division=0)),
        "confusion_matrix": cm.tolist(),
    }
    if 0 < y_int.sum() < len(y_int):
        out["roc_auc"] = float(roc_auc_score(y_int, p))
        out["pr_auc"] = float(average_precision_score(y_int, p))

        # Best F1 threshold search over candidate quantiles
        best_f1, best_thr = out["f1"], threshold
        for thr in np.linspace(0.1, 0.9, 81):
            f = f1_score(y_int, (p >= thr).astype(int), zero_division=0)
            if f > best_f1:
                best_f1, best_thr = float(f), float(thr)
        out["best_f1"] = best_f1
        out["best_f1_threshold"] = round(best_thr, 3)
    return out


def _regression_metrics(y: np.ndarray, p: np.ndarray) -> dict[str, Any]:
    out: dict[str, Any] = {
        "n": int(len(y)),
        "mae": float(mean_absolute_error(y, p)),
        "rmse": float(np.sqrt(mean_squared_error(y, p))),
    }
    if np.std(y) > 1e-8 and np.std(p) > 1e-8:
        out["pearson_r"] = float(np.corrcoef(y, p)[0, 1])
        out["r2"] = float(r2_score(y, p))
    return out


def _per_subject_metrics(
    subjects: np.ndarray, y: np.ndarray, p: np.ndarray, binary: bool
) -> dict[str, dict[str, Any]]:
    res: dict[str, dict[str, Any]] = {}
    for subj in sorted(set(subjects.tolist())):
        mask = subjects == subj
        ys, ps = y[mask], p[mask]
        if binary:
            entry: dict[str, Any] = {
                "n": int(len(ys)),
                "positive_rate": float(ys.mean()),
                "accuracy": float(accuracy_score(ys.astype(int), (ps >= 0.5).astype(int))),
                "f1": float(f1_score(ys.astype(int), (ps >= 0.5).astype(int), zero_division=0)),
            }
            if 0 < ys.sum() < len(ys):
                entry["roc_auc"] = float(roc_auc_score(ys.astype(int), ps))
        else:
            entry = _regression_metrics(ys, ps)
        res[str(subj)] = entry
    return res


# ---------------------------------------------------------------------------
# Plotting
# ---------------------------------------------------------------------------
def plot_training_history(history_path: Path, out_dir: Path, best_epoch: int | None = None) -> Path | None:
    if not history_path.exists():
        return None
    history = json.loads(history_path.read_text(encoding="utf-8"))
    if not history:
        return None

    epochs = [h["epoch"] for h in history]
    tr = [h["train_loss"] for h in history]
    va = [h["val_loss"] for h in history]
    lrs = [h["lr"] for h in history]

    fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(7.5, 6.0), sharex=True, gridspec_kw={"height_ratios": [3, 1]})
    ax1.plot(epochs, tr, marker="o", markersize=3, label="Train loss")
    ax1.plot(epochs, va, marker="o", markersize=3, label="Val loss")
    if best_epoch is not None and best_epoch in epochs:
        idx = epochs.index(best_epoch)
        ax1.axvline(best_epoch, color="green", linestyle="--", alpha=0.7, label=f"Best epoch ({best_epoch})")
        ax1.scatter([best_epoch], [va[idx]], color="green", zorder=5)
    ax1.set_ylabel("Masked BCE Loss")
    ax1.set_title("FocusMLP Training & Validation Loss")
    ax1.grid(alpha=0.3)
    ax1.legend()

    ax2.plot(epochs, lrs, color="tab:orange", marker="s", markersize=3)
    ax2.set_xlabel("Epoch")
    ax2.set_ylabel("LR")
    ax2.set_yscale("log")
    ax2.grid(alpha=0.3)

    fig.tight_layout()
    out = out_dir / "training_curves.png"
    fig.savefig(out, dpi=150)
    plt.close(fig)
    return out


def _plot_binary_diagnostics(
    y: np.ndarray, p: np.ndarray, split: str, head: str, out_dir: Path
) -> list[Path]:
    saved: list[Path] = []
    y_int = y.astype(int)

    # 1. Confusion matrix
    cm = confusion_matrix(y_int, (p >= 0.5).astype(int), labels=[0, 1])
    fig, ax = plt.subplots(figsize=(4.5, 4.0))
    im = ax.imshow(cm, cmap="Blues")
    fig.colorbar(im, ax=ax, fraction=0.046)
    ax.set_xticks([0, 1], ["Alert (0)", "Drowsy (1)"])
    ax.set_yticks([0, 1], ["Alert (0)", "Drowsy (1)"])
    ax.set_xlabel("Predicted")
    ax.set_ylabel("Actual")
    ax.set_title(f"{head} Confusion Matrix ({split})")
    for i in range(2):
        for j in range(2):
            color = "white" if cm[i, j] > cm.max() * 0.5 else "black"
            ax.text(j, i, f"{cm[i, j]}", ha="center", va="center", color=color, fontsize=12)
    fig.tight_layout()
    cm_path = out_dir / f"confusion_matrix_{split}_{head}.png"
    fig.savefig(cm_path, dpi=150)
    plt.close(fig)
    saved.append(cm_path)

    # 2. ROC & PR curves (requires both classes)
    if 0 < y_int.sum() < len(y_int):
        fpr, tpr, _ = roc_curve(y_int, p)
        prec, rec, _ = precision_recall_curve(y_int, p)
        roc_auc = roc_auc_score(y_int, p)
        pr_auc = average_precision_score(y_int, p)

        fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(9.5, 4.2))
        ax1.plot(fpr, tpr, label=f"AUC = {roc_auc:.3f}")
        ax1.plot([0, 1], [0, 1], "k--", alpha=0.5)
        ax1.set_xlabel("False Positive Rate")
        ax1.set_ylabel("True Positive Rate")
        ax1.set_title(f"ROC Curve ({split} / {head})")
        ax1.grid(alpha=0.3)
        ax1.legend()

        ax2.plot(rec, prec, color="tab:green", label=f"AP = {pr_auc:.3f}")
        ax2.axhline(y_int.mean(), color="k", linestyle="--", alpha=0.5, label="Baseline")
        ax2.set_xlabel("Recall")
        ax2.set_ylabel("Precision")
        ax2.set_title(f"Precision-Recall ({split} / {head})")
        ax2.grid(alpha=0.3)
        ax2.legend()

        fig.tight_layout()
        roc_path = out_dir / f"roc_pr_{split}_{head}.png"
        fig.savefig(roc_path, dpi=150)
        plt.close(fig)
        saved.append(roc_path)

    return saved


def _plot_subject_bars(
    per_subject: dict[str, dict[str, Any]], split: str, head: str, out_dir: Path
) -> Path | None:
    if len(per_subject) < 2:
        return None
    names = list(per_subject.keys())
    accs = [per_subject[s].get("accuracy", 0.0) for s in names]
    aucs = [per_subject[s].get("roc_auc", np.nan) for s in names]

    fig, ax = plt.subplots(figsize=(max(6.0, 0.7 * len(names)), 4.2))
    x = np.arange(len(names))
    w = 0.38
    ax.bar(x - w / 2, accs, width=w, label="Accuracy")
    if any(np.isfinite(aucs)):
        ax.bar(x + w / 2, [0.0 if np.isnan(a) else a for a in aucs], width=w, label="ROC-AUC")
    ax.set_ylim(0, 1.05)
    ax.set_xticks(x, names, rotation=35, ha="right")
    ax.set_ylabel("Score")
    ax.set_title(f"Per-Subject Performance ({split} / {head})")
    ax.grid(axis="y", alpha=0.3)
    ax.legend()
    fig.tight_layout()
    out = out_dir / f"subject_metrics_{split}_{head}.png"
    fig.savefig(out, dpi=150)
    plt.close(fig)
    return out


# ---------------------------------------------------------------------------
# Main evaluation flow
# ---------------------------------------------------------------------------
def evaluate(
    checkpoint: Path | None = None,
    files: list[Path] | None = None,
    splits: tuple[str, ...] = SPLITS,
    history_only: bool = False,
    out_dir: Path | None = None,
) -> dict[str, Any]:
    ckpt_path = checkpoint or default_checkpoint_path()
    model, extra = load_checkpoint(ckpt_path, device="cpu")
    out_dir = out_dir or C.reports_dir()
    out_dir.mkdir(parents=True, exist_ok=True)

    trained_heads: list[str] = list(extra.get("trained_heads", []))
    best_epoch = extra.get("best_epoch")

    report: dict[str, Any] = {
        "checkpoint": str(ckpt_path),
        "arch": model.arch,
        "trained_heads": trained_heads,
        "best_epoch": best_epoch,
        "best_val_loss": extra.get("best_val_loss"),
        "training_metrics": extra.get("metrics", {}),
        "source_files": extra.get("source_files", []),
        "plots": [],
    }

    hist_plot = plot_training_history(ckpt_path.parent / "train_history.json", out_dir, best_epoch=best_epoch)
    if hist_plot is not None:
        report["plots"].append(str(hist_plot))

    if history_only or not files:
        mode = "checkpoint_only"
    else:
        existing = [f for f in files if f.exists()]
        if not existing:
            print(f"[!] Feature file(s) not found: {[str(f) for f in files]}. Reporting checkpoint/history only.")
            mode = "checkpoint_only"
        else:
            mode = "full"
            scaler = load_scaler(ckpt_path.parent / "scaler.joblib")
            data = load_features(existing)
            split_results: dict[str, Any] = {}

            for sp in splits:
                part = select(data, sp)
                if len(part["X"]) == 0:
                    continue
                X_scaled = apply_scaler(scaler, part["X"])
                with torch.no_grad():
                    probs = model.predict_scores(torch.from_numpy(X_scaled)).numpy()

                sp_entry: dict[str, Any] = {"rows": int(len(X_scaled)), "heads": {}}
                for j, head in enumerate(TARGETS):
                    t = part["T"][:, j]
                    valid = ~np.isnan(t)
                    if not valid.any():
                        continue
                    y_true, y_pred = t[valid], probs[valid, j]
                    subjs = part["subject"][valid]
                    binary = is_binary(y_true)

                    m = _binary_metrics(y_true, y_pred) if binary else _regression_metrics(y_true, y_pred)
                    per_subj = _per_subject_metrics(subjs, y_true, y_pred, binary=binary)
                    m["per_subject"] = per_subj
                    sp_entry["heads"][head] = m

                    if binary:
                        for p_path in _plot_binary_diagnostics(y_true, y_pred, sp, head, out_dir):
                            report["plots"].append(str(p_path))
                    subj_plot = _plot_subject_bars(per_subj, sp, head, out_dir)
                    if subj_plot is not None:
                        report["plots"].append(str(subj_plot))

                split_results[sp] = sp_entry

            report["evaluated_splits"] = split_results

    report["mode"] = mode
    report_path = out_dir / "eval_report.json"
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")

    # Console summary
    print(f"Checkpoint     : {ckpt_path}")
    print(f"Trained heads  : {trained_heads}")
    print(f"Best epoch     : {best_epoch} | best_val_loss: {extra.get('best_val_loss')}")
    print(f"Eval mode      : {mode}")

    summary_source = report.get("evaluated_splits") or report.get("training_metrics", {})
    for sp, val in summary_source.items():
        heads = val.get("heads", val) if isinstance(val, dict) else {}
        for head, metrics in heads.items():
            if not isinstance(metrics, dict):
                continue
            parts = [f"{k}={v:.4f}" if isinstance(v, float) else f"{k}={v}"
                     for k, v in metrics.items()
                     if k not in ("confusion_matrix", "per_subject")]
            print(f"  {sp:5s} {head:13s} " + "  ".join(parts))

    print(f"\nSaved report : {report_path}")
    for p_path in report["plots"]:
        print(f"Saved plot   : {p_path}")
    return report


# ---------------------------------------------------------------------------
# CLI
#   python -m src.evaluate
#   python -m src.evaluate --tag full --split test
#   python -m src.evaluate --history-only
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Evaluate FocusMirror model and generate plots")
    ap.add_argument("--checkpoint", help="path to model checkpoint (default: models/focus_mlp.pt)")
    ap.add_argument("--tag", default="full", help="nthu_features_<tag>.npz in features/")
    ap.add_argument("--files", nargs="+", help="explicit .npz files (overrides --tag)")
    ap.add_argument("--split", nargs="+", choices=list(SPLITS), default=list(SPLITS))
    ap.add_argument("--history-only", action="store_true",
                    help="only inspect checkpoint and plot train_history.json")
    ap.add_argument("--out-dir", help="report output folder (default: reports/)")
    args = ap.parse_args()

    files = ([Path(f) for f in args.files] if args.files
             else [C.features_dir() / f"nthu_features_{args.tag}.npz"])
    evaluate(
        checkpoint=Path(args.checkpoint) if args.checkpoint else None,
        files=files,
        splits=tuple(args.split),
        history_only=args.history_only,
        out_dir=Path(args.out_dir) if args.out_dir else None,
    )

