"""Mock predictions so the backend/frontend can develop without a camera or model.

Same output contract as the real predictor (built via contract.build_prediction).
Scenarios:
  realistic : starts focused, slowly tires, attention dips around minute 40
  focused   : stays high attention, low fatigue
  drowsy    : attention falls fast, fatigue climbs past 0.7 (triggers HIGH_FATIGUE)
"""
from __future__ import annotations

import argparse
import json
import math
import random
import time
from typing import Iterator

from .contract import build_prediction, assert_valid

_START = time.monotonic()
_DEFAULT_RNG = random.Random()


def _noise(rng: random.Random, sigma: float) -> float:
    return rng.gauss(0.0, sigma)


def _base_signals(scenario: str, t: float) -> tuple[float, float, float]:
    """Return noise-free (attention, fatigue, cognitive_load) at elapsed seconds t."""
    hours = t / 3600.0
    if scenario == "focused":
        attention = 0.85 - 0.03 * hours
        fatigue = 0.12 + 0.05 * hours
    elif scenario == "drowsy":
        attention = 0.75 - 0.45 * min(1.0, t / 900.0)   # falls over 15 min
        fatigue = 0.20 + 0.70 * min(1.0, t / 900.0)
    else:  # realistic
        dip = 0.25 * math.exp(-(((t - 2400.0) / 300.0) ** 2))  # dip near 40 min
        attention = 0.78 - 0.10 * hours - dip
        fatigue = 0.15 + 0.45 * hours
    cognitive_load = 0.50 + 0.10 * math.sin(t / 300.0)
    return attention, fatigue, cognitive_load


def mock_prediction(
    session_id: str = "S456",
    elapsed_seconds: float | None = None,
    scenario: str = "realistic",
    rng: random.Random | None = None,
    timestamp: str | None = None,
) -> dict:
    """Generate ONE contract-compliant prediction dict.

    elapsed_seconds: time since session start. If None, uses time since import.
    rng: pass random.Random(seed) for reproducible output.
    """
    rng = rng or _DEFAULT_RNG
    t = elapsed_seconds if elapsed_seconds is not None else time.monotonic() - _START

    attention, fatigue, cognitive_load = _base_signals(scenario, t)
    attention += _noise(rng, 0.05)
    fatigue += _noise(rng, 0.03)
    cognitive_load += _noise(rng, 0.05)
    distraction = 0.6 * (1.0 - attention) + _noise(rng, 0.04)

    # Occasionally simulate a poor face detection -> low confidence
    if rng.random() < 0.05:
        confidence = rng.uniform(0.35, 0.60)
    else:
        confidence = rng.uniform(0.82, 0.97)

    pred = build_prediction(
        session_id=session_id,
        attention=attention,
        fatigue=fatigue,
        distraction=distraction,
        cognitive_load=cognitive_load,
        confidence=confidence,
        timestamp=timestamp,
    )
    return assert_valid(pred)


def mock_stream(
    session_id: str = "S456",
    duration_minutes: float = 60.0,
    interval_seconds: float = 5.0,
    scenario: str = "realistic",
    realtime: bool = False,
    seed: int | None = None,
) -> Iterator[dict]:
    """Yield predictions for a whole simulated session.

    realtime=False : yields instantly (fast, for tests)
    realtime=True  : sleeps interval_seconds between items (acts like a live camera)
    """
    rng = random.Random(seed) if seed is not None else _DEFAULT_RNG
    steps = int(duration_minutes * 60 / interval_seconds)
    for i in range(steps):
        yield mock_prediction(
            session_id=session_id,
            elapsed_seconds=i * interval_seconds,
            scenario=scenario,
            rng=rng,
        )
        if realtime:
            time.sleep(interval_seconds)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Print mock predictions as JSON lines")
    ap.add_argument("--session", default="S456")
    ap.add_argument("--scenario", default="realistic",
                    choices=["realistic", "focused", "drowsy"])
    ap.add_argument("--n", type=int, default=5, help="number of predictions")
    ap.add_argument("--interval", type=float, default=5.0, help="seconds between items")
    ap.add_argument("--realtime", action="store_true")
    args = ap.parse_args()

    stream = mock_stream(
        session_id=args.session,
        duration_minutes=args.n * args.interval / 60.0,
        interval_seconds=args.interval,
        scenario=args.scenario,
        realtime=args.realtime,
    )
    for p in stream:
        print(json.dumps(p))