"""Multi-head MLP for the FocusMirror baseline.

Input : (B, 27) standardised window features (features.FEATURE_NAMES)
Output: (B, 4)  LOGITS for [attention, fatigue, distraction, cognitiveLoad]

forward() returns logits because training uses BCEWithLogitsLoss, which is more
numerically stable than sigmoid + BCE. Use predict_scores() to get the 0-1
scores the contract needs.

Confidence is NOT a model output. predict.py builds it from face-detection
quality (valid_face_ratio) plus the spread of MC-dropout predictions, which
mc_predict() provides here.

Checkpoints store the architecture, target order and feature names next to the
weights, so inference can rebuild the exact model and refuse a mismatched one.
"""
from __future__ import annotations

from pathlib import Path

import torch
import torch.nn as nn

from . import config as C
from .features import FEATURE_NAMES, N_FEATURES
from .labels import TARGETS


class FocusMLP(nn.Module):
    """Shared trunk (Linear -> BatchNorm -> ReLU -> Dropout) + one linear output per target."""

    def __init__(
        self,
        in_dim: int = N_FEATURES,
        hidden_dims: list[int] | tuple[int, ...] | None = None,
        dropout: float | None = None,
        n_out: int = len(TARGETS),
    ):
        super().__init__()
        cfg = C.CFG["model"]
        hidden_dims = list(hidden_dims if hidden_dims is not None else cfg["hidden_dims"])
        dropout = cfg["dropout"] if dropout is None else dropout

        layers: list[nn.Module] = []
        prev = in_dim
        for h in hidden_dims:
            layers += [nn.Linear(prev, h), nn.BatchNorm1d(h), nn.ReLU(), nn.Dropout(dropout)]
            prev = h
        self.trunk = nn.Sequential(*layers)
        self.head = nn.Linear(prev, n_out)

        # kept so a checkpoint can rebuild the same architecture
        self.arch = dict(in_dim=in_dim, hidden_dims=hidden_dims, dropout=dropout, n_out=n_out)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        """Logits, shape (B, n_out)."""
        return self.head(self.trunk(x))

    @torch.no_grad()
    def predict_scores(self, x: torch.Tensor) -> torch.Tensor:
        """Scores in [0, 1], shape (B, n_out). Puts the model in eval mode."""
        self.eval()
        return torch.sigmoid(self(x))


def count_params(model: nn.Module) -> int:
    return sum(p.numel() for p in model.parameters() if p.requires_grad)


# ---------------------------------------------------------------------------
# MC-dropout uncertainty
# ---------------------------------------------------------------------------
def _enable_dropout_only(model: nn.Module) -> None:
    """Eval mode overall (BatchNorm uses running stats), but Dropout stays random."""
    model.eval()
    for m in model.modules():
        if isinstance(m, nn.Dropout):
            m.train()


@torch.no_grad()
def mc_predict(model: FocusMLP, x: torch.Tensor, n_samples: int = 20
               ) -> tuple[torch.Tensor, torch.Tensor]:
    """Run n_samples stochastic passes.

    Returns (mean, std), both (B, n_out) in [0, 1] score space.
    A large std means the model is unsure about that input.
    """
    _enable_dropout_only(model)
    samples = torch.stack([torch.sigmoid(model(x)) for _ in range(n_samples)])
    model.eval()
    return samples.mean(0), samples.std(0)


# ---------------------------------------------------------------------------
# Checkpoints
# ---------------------------------------------------------------------------
def default_checkpoint_path() -> Path:
    return C.models_dir() / "focus_mlp.pt"


def save_checkpoint(model: FocusMLP, path: str | Path | None = None,
                    extra: dict | None = None) -> Path:
    """Save weights + architecture + target/feature names (+ optional metrics)."""
    path = Path(path) if path else default_checkpoint_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "state_dict": model.state_dict(),
        "arch": model.arch,
        "targets": list(TARGETS),
        "feature_names": list(FEATURE_NAMES),
        "extra": extra or {},
    }
    tmp = path.with_suffix(".tmp")
    torch.save(payload, tmp)
    tmp.replace(path)
    return path


def load_checkpoint(path: str | Path | None = None, device: str = "cpu"
                    ) -> tuple[FocusMLP, dict]:
    """Rebuild the model from a checkpoint. Returns (model in eval mode, extra dict).

    Raises ValueError if the checkpoint was trained with different features or
    targets than the current code.
    """
    path = Path(path) if path else default_checkpoint_path()
    if not path.exists():
        raise FileNotFoundError(f"Checkpoint not found: {path}")

    payload = torch.load(path, map_location=device, weights_only=True)

    if payload["feature_names"] != list(FEATURE_NAMES):
        raise ValueError("Checkpoint feature columns differ from features.FEATURE_NAMES. "
                         "Retrain, or use the code version that trained it.")
    if payload["targets"] != list(TARGETS):
        raise ValueError(f"Checkpoint targets {payload['targets']} != {list(TARGETS)}")

    model = FocusMLP(**payload["arch"])
    model.load_state_dict(payload["state_dict"])
    model.to(device).eval()
    return model, payload.get("extra", {})


# ---------------------------------------------------------------------------
# Self-test:  python -m src.model
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    import tempfile

    torch.manual_seed(0)
    model = FocusMLP()
    print(model)
    print(f"\nparameters: {count_params(model):,} | outputs: {TARGETS}")

    x = torch.randn(8, N_FEATURES)
    model.train()
    logits = model(x)
    print(f"logits {tuple(logits.shape)}")

    scores = model.predict_scores(x)
    print(f"scores in [0,1]: {bool(((scores >= 0) & (scores <= 1)).all())}")

    mean, std = mc_predict(model, x, n_samples=20)
    print(f"MC-dropout: mean {tuple(mean.shape)} | avg std {std.mean():.4f} (should be > 0)")

    # same input twice in eval mode must give identical output (BatchNorm/Dropout fixed)
    a, b = model.predict_scores(x), model.predict_scores(x)
    print("eval is deterministic:", bool(torch.allclose(a, b)))

    with tempfile.TemporaryDirectory() as d:
        p = save_checkpoint(model, Path(d) / "t.pt", extra={"note": "selftest"})
        m2, extra = load_checkpoint(p)
        same = torch.allclose(model.predict_scores(x), m2.predict_scores(x))
        print(f"checkpoint round-trip identical: {same} | extra: {extra}")