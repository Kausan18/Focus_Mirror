"""Latency and throughput benchmark for the FocusMirror DL pipeline.

Measures wall-clock latency (mean, p50, p95, p99) and throughput (items/sec)
for each inference component:
  1. Feature aggregation (window_features on 100 frames + scaler)
  2. FocusMLP single-sample & MC-dropout inference
  3. HuggingFace PretrainedEstimator (wakee-reloaded ONNX + student-engagement)
  4. Full MediaPipe + FocusPredictor pipeline (when opencv & mediapipe are installed)

Saves results to reports/latency_report.json.

Usage:
    python -m src.latency
    python -m src.latency --iters 100 --no-pretrained
    python -m src.latency --video path/to/clip.mp4
"""
from __future__ import annotations

import argparse
import json
import time
from pathlib import Path
from typing import Any, Callable

import numpy as np
import torch

from . import config as C
from .dataset import apply_scaler, load_scaler
from .features import N_FEATURES, window_features
from .model import default_checkpoint_path, load_checkpoint, mc_predict


def _bench(fn: Callable[[], Any], iters: int, warmup: int) -> dict[str, float]:
    for _ in range(warmup):
        fn()

    times_ms: list[float] = []
    for _ in range(iters):
        t0 = time.perf_counter()
        fn()
        times_ms.append((time.perf_counter() - t0) * 1000.0)

    arr = np.asarray(times_ms, dtype=np.float64)
    mean_ms = float(arr.mean())
    return {
        "iters": int(iters),
        "mean_ms": round(mean_ms, 3),
        "p50_ms": round(float(np.percentile(arr, 50)), 3),
        "p95_ms": round(float(np.percentile(arr, 95)), 3),
        "p99_ms": round(float(np.percentile(arr, 99)), 3),
        "max_ms": round(float(arr.max()), 3),
        "throughput_hz": round(1000.0 / max(mean_ms, 1e-6), 2),
    }


def benchmark(
    checkpoint: Path | None = None,
    iters: int = 50,
    warmup: int = 5,
    mc_samples: int = 20,
    use_pretrained: bool = True,
    video_path: Path | None = None,
    out_path: Path | None = None,
) -> dict[str, Any]:
    ckpt_path = checkpoint or default_checkpoint_path()
    model, extra = load_checkpoint(ckpt_path, device="cpu")
    scaler = load_scaler(ckpt_path.parent / "scaler.joblib")

    sample_fps = float(C.CFG["video"]["sample_fps"])
    window_s = float(C.CFG["video"]["window_seconds"])
    stride_s = float(C.CFG["video"]["window_stride_seconds"])
    frame_budget_ms = 1000.0 / sample_fps
    tick_budget_ms = stride_s * 1000.0

    results: dict[str, Any] = {
        "checkpoint": str(ckpt_path),
        "trained_heads": extra.get("trained_heads", []),
        "budgets": {
            "sample_fps": sample_fps,
            "frame_budget_ms": round(frame_budget_ms, 2),
            "prediction_stride_s": stride_s,
            "tick_budget_ms": round(tick_budget_ms, 2),
        },
        "stages": {},
        "skipped": {},
    }

    # 1. Window feature aggregation + scaler
    win_len = max(10, int(round(window_s * sample_fps)))
    rng = np.random.default_rng(42)
    synth_frames = rng.normal(0.3, 0.05, size=(win_len, 7)).astype(np.float32)

    def _run_window_fe():
        vec = window_features(synth_frames, fps=sample_fps)
        return apply_scaler(scaler, vec[None, :])

    results["stages"]["window_features_and_scaler"] = _bench(_run_window_fe, iters=max(iters, 100), warmup=warmup)

    # 2. FocusMLP single-sample & MC-dropout
    x1 = torch.randn(1, N_FEATURES)
    x_win = torch.randn(win_len, N_FEATURES)

    results["stages"]["focus_mlp_single"] = _bench(lambda: model.predict_scores(x1), iters=max(iters, 100), warmup=warmup)
    results["stages"][f"focus_mlp_mc{mc_samples}_single"] = _bench(
        lambda: mc_predict(model, x1, n_samples=mc_samples), iters=iters, warmup=warmup
    )
    results["stages"][f"focus_mlp_mc{mc_samples}_window{win_len}"] = _bench(
        lambda: mc_predict(model, x_win, n_samples=mc_samples), iters=iters, warmup=warmup
    )

    # 3. Pretrained HuggingFace models (optional)
    if use_pretrained:
        try:
            from .pretrained import PretrainedEstimator, crop_face_rgb

            est = PretrainedEstimator(device="cpu")
            dummy_bgr = rng.integers(0, 255, size=(240, 240, 3), dtype=np.uint8)
            pil_img = crop_face_rgb(dummy_bgr)

            if est.wakee is not None:
                results["stages"]["pretrained_wakee_onnx"] = _bench(
                    lambda: est.wakee.predict_pil(pil_img), iters=min(iters, 30), warmup=min(warmup, 3)
                )
            if est.engagement is not None:
                results["stages"]["pretrained_student_engagement"] = _bench(
                    lambda: est.engagement.predict_pil(pil_img), iters=min(iters, 30), warmup=min(warmup, 3)
                )
            results["stages"]["pretrained_combined_frame"] = _bench(
                lambda: est.predict_frame(dummy_bgr), iters=min(iters, 30), warmup=min(warmup, 3)
            )
        except Exception as e:
            results["skipped"]["pretrained"] = str(e)

    # 4. MediaPipe + FocusPredictor end-to-end (if cv2 & mediapipe are installed)
    try:
        import cv2
        from .predict import FocusPredictor

        frames_list: list[np.ndarray] = []
        if video_path is not None and video_path.exists():
            cap = cv2.VideoCapture(str(video_path))
            while len(frames_list) < max(iters, 30):
                ok, frm = cap.read()
                if not ok:
                    break
                frames_list.append(frm)
            cap.release()
        if not frames_list:
            frames_list = [rng.integers(0, 255, size=(480, 640, 3), dtype=np.uint8)]

        with FocusPredictor(ckpt_path, mc_samples=mc_samples, use_pretrained=use_pretrained) as pred:
            idx = 0

            def _push():
                nonlocal idx
                f = frames_list[idx % len(frames_list)]
                idx += 1
                pred.push_frame(f, t=idx * (1.0 / sample_fps))

            results["stages"]["end_to_end_push_frame"] = _bench(_push, iters=min(iters, 30), warmup=min(warmup, 3))
            results["stages"]["end_to_end_predict"] = _bench(
                lambda: pred.predict(), iters=min(iters, 30), warmup=min(warmup, 3)
            )
    except Exception as e:
        results["skipped"]["mediapipe_end_to_end"] = str(e)

    # Print summary table
    print(f"FocusMirror Latency Benchmark (frame budget: {frame_budget_ms:.1f} ms @ {sample_fps:.0f} fps)")
    print("-" * 78)
    print(f"{'Stage':38s} {'mean':>8s} {'p50':>8s} {'p95':>8s} {'p99':>8s} {'Hz':>8s}")
    print("-" * 78)
    for name, s in results["stages"].items():
        print(f"{name:38s} {s['mean_ms']:7.2f}ms {s['p50_ms']:7.2f}ms {s['p95_ms']:7.2f}ms "
              f"{s['p99_ms']:7.2f}ms {s['throughput_hz']:7.1f}")
    if results["skipped"]:
        print("\nSkipped stages:")
        for k, reason in results["skipped"].items():
            print(f"  {k}: {reason}")

    out = out_path or (C.reports_dir() / "latency_report.json")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(results, indent=2), encoding="utf-8")
    print(f"\nSaved report: {out}")
    return results


# ---------------------------------------------------------------------------
# CLI
#   python -m src.latency
#   python -m src.latency --iters 50 --no-pretrained
#   python -m src.latency --video path/to/clip.mp4
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Benchmark FocusMirror inference latency")
    ap.add_argument("--checkpoint", help="model checkpoint (default: models/focus_mlp.pt)")
    ap.add_argument("--iters", type=int, default=50, help="benchmark iterations per stage")
    ap.add_argument("--warmup", type=int, default=5, help="warmup iterations")
    ap.add_argument("--mc-samples", type=int, default=20, help="MC-dropout passes")
    ap.add_argument("--no-pretrained", action="store_true", help="skip HuggingFace pretrained models")
    ap.add_argument("--video", help="optional video file for end-to-end benchmark")
    ap.add_argument("--out", help="JSON report output path (default: reports/latency_report.json)")
    args = ap.parse_args()

    benchmark(
        checkpoint=Path(args.checkpoint) if args.checkpoint else None,
        iters=args.iters,
        warmup=args.warmup,
        mc_samples=args.mc_samples,
        use_pretrained=not args.no_pretrained,
        video_path=Path(args.video) if args.video else None,
        out_path=Path(args.out) if args.out else None,
    )

