"""Pretrained HuggingFace model adapters for FocusMirror.

Bridges the heads that NTHU-DDD does not label (`attention`, `distraction`,
`cognitiveLoad`) using two pretrained DAiSEE models:

1. Terorra/wakee-reloaded (`model.onnx`, EfficientNet-B4 via ONNXRuntime)
   Outputs 4 DAiSEE regression scores on a [0, 3] scale:
   [boredom, confusion, engagement, frustration].

2. sujalsuyash/student-engagement-models (`daisee_imagenet_final_model.pth`,
   timm EfficientNet-B0 + 4-layer MLP head via PyTorch)
   Outputs 4 class probabilities: [Confused, Disengaged, Engaged, Neutral].

Both models accept 224x224 RGB face crops. Only numeric scores leave this module;
raw images are never retained.
"""
from __future__ import annotations

import warnings
from pathlib import Path
from typing import TYPE_CHECKING, Any

import numpy as np
from PIL import Image

from . import config as C
from .contract import clamp01

if TYPE_CHECKING:
    from .landmarks import FaceResult

_IMAGENET_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)[:, None, None]
_IMAGENET_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)[:, None, None]

ENGAGEMENT_CLASSES = ("Confused", "Disengaged", "Engaged", "Neutral")
PRETRAINED_HEADS = ("attention", "distraction", "cognitiveLoad")


def _cfg() -> dict[str, Any]:
    return C.CFG.get("pretrained", {})


def _resolve_model_file(repo_id: str, filename: str, cache_dir: str | None = None) -> Path:
    """Return a local model path if cached in models/, otherwise download via HF Hub."""
    local_candidate = C.models_dir() / filename
    if local_candidate.exists() and local_candidate.stat().st_size > 0:
        return local_candidate

    from huggingface_hub import hf_hub_download

    kwargs: dict[str, Any] = {}
    if cache_dir:
        kwargs["cache_dir"] = cache_dir
    return Path(hf_hub_download(repo_id=repo_id, filename=filename, **kwargs))


def crop_face_rgb(
    frame_bgr: np.ndarray,
    face: "FaceResult | None" = None,
    margin: float = 0.25,
) -> Image.Image:
    """Convert BGR frame to an RGB PIL image, cropped around the face if available."""
    h, w = frame_bgr.shape[:2]
    rgb = frame_bgr[:, :, ::-1]

    if face is not None and face.points.size > 0 and face.width > 0 and face.height > 0:
        sx = w / float(face.width)
        sy = h / float(face.height)
        xs = face.points[:, 0] * sx
        ys = face.points[:, 1] * sy

        x0, x1 = float(xs.min()), float(xs.max())
        y0, y1 = float(ys.min()), float(ys.max())
        bw, bh = x1 - x0, y1 - y0
        side = max(bw, bh) * (1.0 + 2.0 * margin)
        cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)

        left = max(0, int(round(cx - side * 0.5)))
        top = max(0, int(round(cy - side * 0.5)))
        right = min(w, int(round(cx + side * 0.5)))
        bottom = min(h, int(round(cy + side * 0.5)))
        if right - left >= 16 and bottom - top >= 16:
            rgb = rgb[top:bottom, left:right]

    return Image.fromarray(np.ascontiguousarray(rgb, dtype=np.uint8))


def _to_chw_float01(img: Image.Image, size: int = 224) -> np.ndarray:
    resized = img.resize((size, size), Image.Resampling.BILINEAR)
    arr = np.asarray(resized, dtype=np.float32) / 255.0
    return np.transpose(arr, (2, 0, 1))


class WakeePredictor:
    """Wrapper for Terorra/wakee-reloaded ONNX model (boredom, confusion, engagement, frustration)."""

    name = "wakee-reloaded"

    def __init__(
        self,
        repo_id: str = "Terorra/wakee-reloaded",
        filename: str = "model.onnx",
        cache_dir: str | None = None,
    ):
        import onnxruntime as ort

        model_path = _resolve_model_file(repo_id, filename, cache_dir=cache_dir)
        self.session = ort.InferenceSession(str(model_path), providers=["CPUExecutionProvider"])
        self.input_name = self.session.get_inputs()[0].name
        self.output_name = self.session.get_outputs()[0].name

    def predict_pil(self, img: Image.Image) -> dict[str, float]:
        x = _to_chw_float01(img, 224)[None, ...]
        raw = self.session.run([self.output_name], {self.input_name: x})[0][0]
        boredom, confusion, engagement, frustration = (clamp01(float(v) / 3.0) for v in raw[:4])

        attention = clamp01(0.75 * engagement + 0.25 * (1.0 - boredom))
        distraction = clamp01(0.65 * boredom + 0.35 * (1.0 - engagement))
        cognitive_load = clamp01(0.60 * confusion + 0.40 * frustration)
        return {
            "attention": attention,
            "distraction": distraction,
            "cognitiveLoad": cognitive_load,
            "raw_boredom": boredom,
            "raw_confusion": confusion,
            "raw_engagement": engagement,
            "raw_frustration": frustration,
        }


class StudentEngagementPredictor:
    """Wrapper for sujalsuyash/student-engagement-models (daisee_imagenet_final_model.pth)."""

    name = "student-engagement-models"

    def __init__(
        self,
        repo_id: str = "sujalsuyash/student-engagement-models",
        filename: str = "daisee_imagenet_final_model.pth",
        cache_dir: str | None = None,
        device: str = "cpu",
    ):
        import timm
        import torch
        import torch.nn as nn

        class _EngagementNet(nn.Module):
            def __init__(self) -> None:
                super().__init__()
                self.backbone = timm.create_model("efficientnet_b0", pretrained=False, num_classes=0)
                self.classifier = nn.Sequential(
                    nn.Linear(1280, 512),
                    nn.BatchNorm1d(512),
                    nn.ReLU(),
                    nn.Dropout(0.3),
                    nn.Linear(512, 256),
                    nn.BatchNorm1d(256),
                    nn.ReLU(),
                    nn.Dropout(0.3),
                    nn.Linear(256, 128),
                    nn.BatchNorm1d(128),
                    nn.ReLU(),
                    nn.Dropout(0.3),
                    nn.Linear(128, len(ENGAGEMENT_CLASSES)),
                )

            def forward(self, x: torch.Tensor) -> torch.Tensor:
                return self.classifier(self.backbone(x))

        ckpt_path = _resolve_model_file(repo_id, filename, cache_dir=cache_dir)
        state = torch.load(ckpt_path, map_location=device, weights_only=False)
        if isinstance(state, dict) and "state_dict" in state:
            state = state["state_dict"]

        self.torch = torch
        self.device = device
        self.model = _EngagementNet()
        self.model.load_state_dict(state, strict=True)
        self.model.to(device).eval()

    def predict_pil(self, img: Image.Image) -> dict[str, float]:
        chw = (_to_chw_float01(img, 224) - _IMAGENET_MEAN) / _IMAGENET_STD
        xt = self.torch.from_numpy(chw[None, ...]).to(self.device)
        with self.torch.no_grad():
            probs = self.torch.softmax(self.model(xt), dim=-1)[0].cpu().numpy()

        p_conf, p_dis, p_eng, p_neu = (float(probs[i]) for i in range(4))
        attention = clamp01(p_eng + 0.50 * p_neu + 0.20 * p_conf)
        distraction = clamp01(p_dis + 0.25 * p_neu)
        cognitive_load = clamp01(p_conf + 0.30 * p_eng)
        return {
            "attention": attention,
            "distraction": distraction,
            "cognitiveLoad": cognitive_load,
            "prob_confused": p_conf,
            "prob_disengaged": p_dis,
            "prob_engaged": p_eng,
            "prob_neutral": p_neu,
        }


class PretrainedEstimator:
    """Combines available HuggingFace models to estimate attention, distraction, cognitiveLoad."""

    def __init__(self, device: str = "cpu", config: dict[str, Any] | None = None):
        cfg = dict(_cfg())
        if config:
            cfg.update(config)

        self.face_crop_margin = float(cfg.get("face_crop_margin", 0.25))
        cache_dir = cfg.get("cache_dir") or None

        self.wakee: WakeePredictor | None = None
        self.engagement: StudentEngagementPredictor | None = None
        self.weights: dict[str, float] = {}

        try:
            self.wakee = WakeePredictor(
                repo_id=cfg.get("wakee_repo", "Terorra/wakee-reloaded"),
                filename=cfg.get("wakee_filename", "model.onnx"),
                cache_dir=cache_dir,
            )
            self.weights["wakee"] = float(cfg.get("wakee_weight", 0.65))
        except Exception as e:
            warnings.warn(f"Could not load wakee-reloaded model: {e}", RuntimeWarning)

        try:
            self.engagement = StudentEngagementPredictor(
                repo_id=cfg.get("engagement_repo", "sujalsuyash/student-engagement-models"),
                filename=cfg.get("engagement_filename", "daisee_imagenet_final_model.pth"),
                cache_dir=cache_dir,
                device=device,
            )
            self.weights["engagement"] = float(cfg.get("engagement_weight", 0.35))
        except Exception as e:
            warnings.warn(f"Could not load student-engagement-models: {e}", RuntimeWarning)

        if not self.active_models:
            raise RuntimeError("No pretrained HuggingFace models could be initialized.")

    @property
    def active_models(self) -> list[str]:
        names: list[str] = []
        if self.wakee is not None:
            names.append(self.wakee.name)
        if self.engagement is not None:
            names.append(self.engagement.name)
        return names

    def predict_frame_dict(
        self,
        frame_bgr: np.ndarray,
        face: "FaceResult | None" = None,
    ) -> tuple[dict[str, float], dict[str, Any]]:
        """Run active pretrained models on one frame -> (head_scores, details)."""
        img = crop_face_rgb(frame_bgr, face=face, margin=self.face_crop_margin)
        outputs: list[tuple[float, dict[str, float]]] = []
        details: dict[str, Any] = {}

        if self.wakee is not None:
            w_out = self.wakee.predict_pil(img)
            outputs.append((self.weights["wakee"], w_out))
            details[self.wakee.name] = {k: round(v, 4) for k, v in w_out.items()}

        if self.engagement is not None:
            e_out = self.engagement.predict_pil(img)
            outputs.append((self.weights["engagement"], e_out))
            details[self.engagement.name] = {k: round(v, 4) for k, v in e_out.items()}

        total_w = sum(w for w, _ in outputs)
        scores = {
            h: clamp01(sum(w * out[h] for w, out in outputs) / total_w)
            for h in PRETRAINED_HEADS
        }
        return scores, details

    def predict_frame(
        self,
        frame_bgr: np.ndarray,
        face: "FaceResult | None" = None,
    ) -> np.ndarray:
        """Return (3,) float32 array [attention, distraction, cognitiveLoad]."""
        scores, _ = self.predict_frame_dict(frame_bgr, face=face)
        return np.array([scores[h] for h in PRETRAINED_HEADS], dtype=np.float32)


if __name__ == "__main__":
    import argparse
    import json

    ap = argparse.ArgumentParser(description="Test HuggingFace pretrained estimators")
    ap.add_argument("--image", help="optional path to a face image")
    args = ap.parse_args()

    est = PretrainedEstimator()
    print("Active models:", est.active_models)

    if args.image:
        img = Image.open(args.image).convert("RGB")
        bgr = np.asarray(img)[:, :, ::-1]
    else:
        bgr = np.full((240, 240, 3), 128, dtype=np.uint8)

    scores, details = est.predict_frame_dict(bgr)
    print("Combined scores:", json.dumps({k: round(v, 4) for k, v in scores.items()}, indent=2))
    print("Model details  :", json.dumps(details, indent=2))

