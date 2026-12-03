# FocusMirror_DL — Team Documentation & Handoff

This document summarizes everything implemented, trained, integrated, and verified in the **FocusMirror_DL** (Deep Learning & Computer Vision) module so backend, frontend, and ML teammates know exactly what is built, how it works, and how to integrate with it.

---

## 1. Executive Summary

The **FocusMirror_DL** prototype is complete end-to-end. It processes live webcam frames, video files, or images locally, extracts facial geometry and affective cues, and streams validated JSON predictions (`attention`, `fatigue`, `distraction`, `cognitiveLoad`, `confidence`) to the backend every **5 seconds** over a **10-second** sliding window.

* **Privacy by design:** Raw camera frames **never** leave the DL module and are not stored in memory beyond the current frame; only numeric feature vectors and contract-validated JSON scores are kept/sent.
* **`fatigue` prediction:** Powered by a custom multi-head PyTorch MLP (`FocusMLP`, [models/focus_mlp.pt](models/focus_mlp.pt)) trained on **17,789 samples** from **NTHU-DDD** with strict subject-wise splits.
* **`attention`, `distraction`, and `cognitiveLoad` predictions:** Powered by two integrated HuggingFace pretrained DAiSEE models ([src/pretrained.py](src/pretrained.py)) running on MediaPipe-cropped face regions.
* **Backend/Frontend integration ready:** Includes a strict schema validator ([src/contract.py](src/contract.py)), simulated session generator ([src/mock.py](src/mock.py)), and resilient HTTP POST streaming client ([src/client.py](src/client.py)).

---

## 2. End-to-End Pipeline Architecture

```text
Webcam / Video / Image
        │
        ▼  (sampled @ 10 fps, max side 640 px)
MediaPipe FaceLandmarker  [src/landmarks.py]
  • 478 landmarks (face mesh + iris centers)
        │
        ├──────────────────────────────────────────────┐
        ▼                                              ▼
Per-Frame Geometry  [src/features.py]         MediaPipe Face Crop (25% margin)
  • 7 signals: EAR, MAR, yaw, pitch,            [src/pretrained.py] (throttled @ 2 Hz)
    roll, gaze_x, gaze_y                        • Terorra/wakee-reloaded (ONNX, EfficientNet-B4)
        │                                       • sujalsuyash/student-engagement-models (EfficientNet-B0)
        ▼                                              │
Rolling 10s Buffer  [src/predict.py]                   │
  • Single-frame or 27-d window vector                 │
  • StandardScaler [models/scaler.joblib]              │
  • FocusMLP + MC-Dropout (20 passes)                  │
    ──► fatigue + uncertainty + valid_face_ratio       │
        │                                              │
        └──────────────────────┬───────────────────────┘
                               ▼
                DLPrediction JSON  [src/contract.py]
                  • Clamped [0, 1], ISO 8601 UTC timestamp
                  • Skips tick if face visible < 60% of window
                               │
                               ▼
                HTTP POST Client  [src/client.py]
                  • Retries with exponential backoff
                  • Sends JSON only to backend API
```

---

## 3. Backend Integration Contract (`src/contract.py`)

Every prediction emitted by `mock.py`, `predict.py`, and `client.py` is validated against the `DLPrediction` schema before leaving the module:

```json
{
  "sessionId": "S456",
  "timestamp": "2026-12-03T16:12:43Z",
  "attention": 0.6196,
  "fatigue": 0.3194,
  "distraction": 0.2928,
  "cognitiveLoad": 0.2718,
  "confidence": 0.3001
}
```

| Field | Type / Range | Description |
| :--- | :--- | :--- |
| `sessionId` | non-empty `str` | Active study/focus session ID |
| `timestamp` | ISO 8601 UTC `str` | Generation timestamp (e.g. `2026-12-03T16:12:43Z`) |
| `attention` | `float` in `[0.0, 1.0]` | Engagement / on-task focus score |
| `fatigue` | `float` in `[0.0, 1.0]` | Drowsiness / fatigue score |
| `distraction` | `float` in `[0.0, 1.0]` | Disengagement / off-task / boredom score |
| `cognitiveLoad` | `float` in `[0.0, 1.0]` | Mental strain / confusion / frustration score |
| `confidence` | `float` in `[0.0, 1.0]` | Quality score from `valid_face_ratio`, MC-dropout uncertainty, and window fill |

**Quality Gating:**
* If fewer than `60%` (`min_valid_face_ratio: 0.6`) of buffered frames contain a valid face, or the buffer covers less than half of the 10s window, `FocusPredictor.predict()` returns `None` and **skips sending** rather than emitting bad scores.

---

## 4. Models Implemented & Verified Metrics

### A. Custom-Trained Model — `FocusMLP` (`fatigue` head)
* **Architecture (`src/model.py`):** `27 -> 128 -> 64 -> 4` MLP with `BatchNorm1d`, `ReLU`, `Dropout(0.3)`, and 20-pass MC-dropout for uncertainty estimation.
* **Features (`src/features.py`):** 27 features covering eye metrics (`ear_mean`, `ear_std`, `ear_min`, `perclos`, `blink_rate`, `blink_dur_mean`, `long_closure_count`), mouth metrics (`mar_mean`, `mar_max`, `mouth_open_ratio`, `yawn_count`), head pose (`yaw`/`pitch`/`roll` stats + `head_motion`), gaze (`gaze_x`/`gaze_y` stats, `gaze_off_center_ratio`, `gaze_motion`), and `valid_face_ratio`.
* **Training Setup (`src/train.py`):** Masked `BCEWithLogitsLoss`, train-only `StandardScaler`, `AdamW` (`lr=0.001`, `weight_decay=1e-4`), `ReduceLROnPlateau`, early stopping (`patience=10`), and subject-wise `train`/`val`/`test` splits (`src/labels.py`) to prevent frame leakage across splits.
* **Results on `nthu_features_full.npz` (17,789 samples, best epoch = 6, `best_val_loss = 0.6479`):**

| Split | Samples (`n`) | Positive Rate | Accuracy | ROC-AUC |
| :--- | ---: | ---: | ---: | ---: |
| **Train** | 10,025 | 0.500 | **82.6%** | **0.907** |
| **Validation** | 5,939 | 0.549 | **63.8%** | **0.725** |
| **Test (unseen subjects)** | 1,825 | 0.384 | **61.7%** | **0.648** |

### B. Integrated Pretrained Models (`src/pretrained.py`)
Because NTHU-DDD only labels `fatigue`, two pretrained DAiSEE models from HuggingFace are integrated for `attention`, `distraction`, and `cognitiveLoad` (blended `0.65 / 0.35`, throttled to `0.5s` intervals in live streams):

1. **`Terorra/wakee-reloaded`** (`model.onnx` via `onnxruntime`, EfficientNet-B4 fine-tuned on DAiSEE)
   * Outputs 4 continuous DAiSEE scores (`0..3`): `boredom`, `confusion`, `engagement`, `frustration`.
   * Normalized and mapped to `attention`, `distraction`, and `cognitiveLoad`.
2. **`sujalsuyash/student-engagement-models`** (`daisee_imagenet_final_model.pth` via `timm` + PyTorch, EfficientNet-B0 + 4-layer MLP)
   * Outputs 4-class probabilities: `Confused`, `Disengaged`, `Engaged`, `Neutral`.
   * Mapped and blended with `wakee-reloaded` to improve stability.

---

## 5. Measured Latency & Real-Time Performance

Measured locally on CPU (`reports/latency_report.json`, 10 fps target = **100.0 ms/frame budget**, 5 s prediction tick = **5000 ms budget**):

| Pipeline Stage | Mean Latency | p95 Latency | Throughput |
| :--- | ---: | ---: | ---: |
| `window_features_and_scaler` | 1.67 ms | 2.57 ms | 600.6 Hz |
| `focus_mlp_single` | 0.61 ms | 0.83 ms | 1633.2 Hz |
| `focus_mlp_mc20_single` (20 MC passes) | 9.63 ms | 12.50 ms | 103.9 Hz |
| `focus_mlp_mc20_window100` | 29.13 ms | 31.40 ms | 34.3 Hz |
| `pretrained_wakee_onnx` | 37.13 ms | 41.60 ms | 26.9 Hz |
| `pretrained_student_engagement` | 47.73 ms | 50.68 ms | 21.0 Hz |
| `pretrained_combined_frame` (throttled @ 2 Hz) | 84.20 ms | 86.38 ms | 11.9 Hz |
| `end_to_end_push_frame` | 5.78 ms | 6.14 ms | 173.2 Hz |
| `end_to_end_predict` | 0.10 ms | 0.11 ms | 10054.3 Hz |

All stages operate comfortably within the real-time **100 ms/frame** and **5,000 ms/tick** budgets on CPU.

---

## 6. Repository Inventory

### Configuration & Assets
* `configs/config.yaml` — Central configuration (Colab/local paths, video windowing, thresholds, model & pretrained settings)
* `requirements.txt` — Python dependencies (`torch`, `torchvision`, `timm`, `onnxruntime`, `huggingface-hub`, `mediapipe`, `opencv-python-headless`, `scikit-learn`, `matplotlib`, `requests`, etc.)
* `models/focus_mlp.pt`, `models/scaler.joblib`, `models/train_history.json`, `models/face_landmarker.task`
* `reports/eval_report.json`, `reports/training_curves.png`, `reports/latency_report.json`

### Source Modules (`src/`)
| File | Responsibility |
| :--- | :--- |
| `config.py` | Environment-aware root/data/model/report path loader (local, Colab, `FOCUSMIRROR_ROOT`) |
| `contract.py` | `DLPrediction` schema builder, clamping, and strict validator |
| `mock.py` | Contract-valid simulated streams (`realistic`, `focused`, `drowsy`) for backend/UI testing |
| `inspect_datasets.py` | Dataset tree, video/image/annotation scanner & DAiSEE label inspector |
| `preprocessing.py` | Fixed-FPS `VideoSampler`, `ImageSequenceSampler`, and resizing helpers |
| `labels.py` | Sample discovery, subject ID extraction, subject-wise splits, and multi-head targets |
| `landmarks.py` | MediaPipe Tasks API `FaceLandmarker` wrapper (478 landmarks, auto model download) |
| `features.py` | 7 per-frame signals + 27 sliding-window features |
| `extract_features.py` | Resumable, cached batch feature extraction to `.npz` |
| `dataset.py` | Masked multi-head PyTorch `FocusDataset` and train-only `StandardScaler` |
| `model.py` | `FocusMLP`, MC-dropout inference, and self-validating checkpoint save/load |
| `train.py` | Masked multi-head training loop with class-imbalance weighting and early stopping |
| `evaluate.py` | Split & per-subject metrics, ROC/PR/confusion/loss plots, `eval_report.json` |
| `pretrained.py` | HuggingFace adapters (`WakeePredictor` + `StudentEngagementPredictor`) |
| `predict.py` | `FocusPredictor` combining `FocusMLP` + pretrained models (`--image`, `--video`, `--webcam`) |
| `latency.py` | Stage-by-stage latency & throughput benchmark (`latency_report.json`) |
| `client.py` | Resilient HTTP POST client with retries and `--dry-run` (`FOCUSMIRROR_BACKEND_URL`) |

---

## 7. Quick Commands for Teammates

### Backend / Frontend Testing (No Camera Needed)
```bash
# Generate mock predictions (realistic / focused / drowsy)
python -m src.mock --scenario realistic --n 5

# Dry-run HTTP client against mock stream
python -m src.client --mock --n 5 --dry-run

# Stream mock predictions in real time to backend endpoint
python -m src.client --mock --url http://localhost:8000/api/predictions --session S456 --realtime
```

### Live DL Inference & Streaming
```bash
# Run local webcam inference with diagnostic info
python -m src.predict --webcam --info

# Stream live webcam predictions to backend
python -m src.client --webcam --url http://localhost:8000/api/predictions --session S456

# Regenerate evaluation & latency reports
python -m src.evaluate
python -m src.latency
```

---

## 8. Future Improvements (Post-Prototype)
1. **Unified Multi-Head Training on DAiSEE:** Extract DAiSEE features and retrain `FocusMLP` (or a temporal sequence model) with `python -m src.train --files nthu_features_full.npz daisee_features_full.npz` so all 4 heads come from a single lightweight model without needing auxiliary CNN/ONNX passes.
2. **Temporal Video Training for NTHU:** Switch from single-image frames (`frame` mode) to video windows (`window` mode) when full video clips are available so blink rate, PERCLOS, and head motion features contribute fully to `fatigue`.

