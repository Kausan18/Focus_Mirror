"""Prediction contract: builds and validates the dict sent to the backend.

Matches the backend's DLPrediction schema exactly:
{
  "sessionId": str,
  "timestamp": ISO 8601 string,
  "attention": float in [0, 1],
  "fatigue": float in [0, 1],
  "distraction": float in [0, 1],
  "cognitiveLoad": float in [0, 1],
  "confidence": float in [0, 1]
}
Only this dict ever leaves the DL module. Never raw frames.
"""
from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any

SCORE_FIELDS = ("attention", "fatigue", "distraction", "cognitiveLoad", "confidence")
ALL_FIELDS = ("sessionId", "timestamp") + SCORE_FIELDS


def utc_timestamp() -> str:
    """Current UTC time as ISO 8601, e.g. 2026-09-18T10:30:00Z."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def clamp01(x: float) -> float:
    """Force a value into [0, 1]. NaN/inf become 0.0 so the backend never gets a 422."""
    try:
        x = float(x)
    except (TypeError, ValueError):
        return 0.0
    if math.isnan(x) or math.isinf(x):
        return 0.0
    return min(1.0, max(0.0, x))


def build_prediction(
    session_id: str,
    attention: float,
    fatigue: float,
    distraction: float,
    cognitive_load: float,
    confidence: float,
    timestamp: str | None = None,
) -> dict[str, Any]:
    """Build a contract-compliant prediction dict (scores clamped and rounded)."""
    return {
        "sessionId": str(session_id),
        "timestamp": timestamp or utc_timestamp(),
        "attention": round(clamp01(attention), 4),
        "fatigue": round(clamp01(fatigue), 4),
        "distraction": round(clamp01(distraction), 4),
        "cognitiveLoad": round(clamp01(cognitive_load), 4),
        "confidence": round(clamp01(confidence), 4),
    }


def validate_prediction(pred: dict[str, Any]) -> list[str]:
    """Return a list of problems. An empty list means the dict is valid."""
    errors: list[str] = []

    missing = [k for k in ALL_FIELDS if k not in pred]
    extra = [k for k in pred if k not in ALL_FIELDS]
    if missing:
        errors.append(f"missing fields: {missing}")
    if extra:
        errors.append(f"unexpected fields: {extra}")

    sid = pred.get("sessionId")
    if not isinstance(sid, str) or not sid:
        errors.append("sessionId must be a non-empty string")

    ts = pred.get("timestamp")
    if not isinstance(ts, str):
        errors.append("timestamp must be an ISO 8601 string")
    else:
        try:
            datetime.fromisoformat(ts.replace("Z", "+00:00"))
        except ValueError:
            errors.append(f"timestamp not ISO 8601: {ts!r}")

    for k in SCORE_FIELDS:
        v = pred.get(k)
        if isinstance(v, bool) or not isinstance(v, (int, float)):
            errors.append(f"{k} must be a number")
        elif math.isnan(v) or not (0.0 <= v <= 1.0):
            errors.append(f"{k}={v} outside [0.0, 1.0]")

    return errors


def assert_valid(pred: dict[str, Any]) -> dict[str, Any]:
    """Raise ValueError if invalid, otherwise return the dict unchanged."""
    errs = validate_prediction(pred)
    if errs:
        raise ValueError("Invalid prediction: " + "; ".join(errs))
    return pred


if __name__ == "__main__":
    import json

    p = build_prediction("S456", 0.72, 0.31, 0.18, 0.54, 0.91)
    print(json.dumps(p, indent=2))
    print("valid:", validate_prediction(p) == [])

    bad = dict(p, attention=1.5)
    print("bad errors:", validate_prediction(bad))