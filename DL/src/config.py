"""Config loader + Colab/local aware path helpers."""
from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import yaml

PROJECT_DIR = Path(__file__).resolve().parents[1]          # dl/
CONFIG_PATH = PROJECT_DIR / "configs" / "config.yaml"


def in_colab() -> bool:
    try:
        import google.colab  # noqa: F401
        return True
    except ImportError:
        return False


def load_config(path: str | Path = CONFIG_PATH) -> dict[str, Any]:
    with open(path, "r") as f:
        return yaml.safe_load(f)


CFG = load_config()


def root_dir() -> Path:
    """Project data root. Priority: env var > Colab Drive > local_root > dl/."""
    env = os.environ.get("FOCUSMIRROR_ROOT")
    if env:
        return Path(env)
    if in_colab():
        return Path(CFG["paths"]["colab_root"])
    local = CFG["paths"]["local_root"]
    return Path(local) if local else PROJECT_DIR


def _ensure(p: Path) -> Path:
    p.mkdir(parents=True, exist_ok=True)
    return p


def raw_dir() -> Path:
    return root_dir() / CFG["paths"]["raw_dir"]


def nthu_dir(use_local_copy: bool = False) -> Path:
    """NTHU-DDD location. If use_local_copy=True in Colab, read from fast local disk."""
    if use_local_copy and in_colab():
        return Path(CFG["paths"]["colab_local_data"]) / CFG["paths"]["nthu_name"]
    return raw_dir() / CFG["paths"]["nthu_name"]


def daisee_dir(use_local_copy: bool = False) -> Path:
    if use_local_copy and in_colab():
        return Path(CFG["paths"]["colab_local_data"]) / CFG["paths"]["daisee_name"]
    return raw_dir() / CFG["paths"]["daisee_name"]


def features_dir() -> Path:
    return _ensure(root_dir() / CFG["paths"]["features_dir"])


def models_dir() -> Path:
    return _ensure(root_dir() / CFG["paths"]["models_dir"])


def reports_dir() -> Path:
    return _ensure(root_dir() / CFG["paths"]["reports_dir"])


if __name__ == "__main__":
    print("Colab:", in_colab())
    print("Root :", root_dir())
    print("NTHU :", nthu_dir())