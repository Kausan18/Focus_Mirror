"""
agent/policies.py
-----------------
Deterministic policy layer. Called AFTER the LLM proposes a tool and BEFORE
any tool executes. The LLM never bypasses this.

check_policy() returns ("ALLOW", None) or ("BLOCK", reason_string).

Checks (in order):
  1. no_action always passes — the LLM chose not to act, never block that.
  2. Notifications disabled — user turned them off in preferences.
  3. Cooldown — an intervention was sent too recently (default: 10 minutes).
  4. Dismissed cap — user dismissed the last 3 interventions in a row;
     downgrade suggest_break to send_notification automatically.
  5. Session intervention cap — 8 interventions per session is the absolute max.

Important: check_policy() is a pure function — it takes data, returns a verdict.
It does NOT write to Redis or MongoDB. Graph.py handles writes.

COOLDOWN_MINUTES is tunable. All constants are at the top of this file.
"""

import logging
from datetime import datetime, timezone, timedelta
from typing import Any

logger = logging.getLogger(__name__)

# ── Tunable constants ────────────────────────────────────────────────────────
COOLDOWN_MINUTES: int = 10          # minimum gap between any two interventions
MAX_CONSECUTIVE_DISMISSALS: int = 3 # consecutive dismissals before a downgrade
MAX_SESSION_INTERVENTIONS: int = 8  # hard cap per session


def check_policy(
    tool_name: str,
    tool_args: dict[str, Any],
    context_snapshot: dict[str, Any],
) -> tuple[str, str | None, dict[str, Any]]:
    """
    Validate a proposed tool call against deterministic policy.

    Args:
        tool_name:        "suggest_break" | "send_notification" | "no_action"
        tool_args:        args dict from the LLM tool call
        context_snapshot: the same dict passed to the LLM (from context.py)

    Returns:
        (decision, reason, possibly_modified_tool_args)
        decision: "ALLOW" | "BLOCK"
        reason:   None if ALLOW, human-readable string if BLOCK
        tool_args: may be modified (e.g. downgrade suggest_break → send_notification)

    Note: downgrade is returned as a modified tool_name via the third return value.
    To keep the signature clean, we signal a downgrade by returning ALLOW with
    a modified dict that includes "__downgraded_to__" key. graph.py checks for this.
    """

    # ── 1. no_action always passes ──────────────────────────────────────────
    if tool_name == "no_action":
        return "ALLOW", None, tool_args

    preferences = context_snapshot.get("preferences", {})
    session = context_snapshot.get("session", {})
    recent = context_snapshot.get("recentInterventions", [])

    # ── 2. Notifications disabled ───────────────────────────────────────────
    if not preferences.get("notificationEnabled", True):
        return "BLOCK", "User has disabled notifications in preferences.", tool_args

    # ── 3. Session intervention hard cap ───────────────────────────────────
    total_sent = session.get("totalInterventions", 0)
    if total_sent >= MAX_SESSION_INTERVENTIONS:
        return (
            "BLOCK",
            f"Session intervention cap reached ({MAX_SESSION_INTERVENTIONS}). "
            "No more interventions will be sent this session.",
            tool_args,
        )

    # ── 4. Cooldown check ───────────────────────────────────────────────────
    if recent:
        most_recent = recent[0]  # list is sorted newest-first from context.py
        sent_at_str = most_recent.get("sentAt", "")
        if sent_at_str:
            try:
                sent_at = datetime.fromisoformat(sent_at_str)
                if sent_at.tzinfo is None:
                    sent_at = sent_at.replace(tzinfo=timezone.utc)
                elapsed = datetime.now(timezone.utc) - sent_at
                if elapsed < timedelta(minutes=COOLDOWN_MINUTES):
                    remaining = COOLDOWN_MINUTES - int(elapsed.total_seconds() / 60)
                    return (
                        "BLOCK",
                        f"Cooldown active. Last intervention sent "
                        f"{int(elapsed.total_seconds() / 60)}m ago. "
                        f"Wait {remaining} more minute(s).",
                        tool_args,
                    )
            except (ValueError, TypeError) as e:
                logger.warning(f"[policy] Could not parse sentAt timestamp: {e}")

    # ── 5. Consecutive dismissal downgrade ──────────────────────────────────
    # Only applies when LLM proposes suggest_break
    if tool_name == "suggest_break" and len(recent) >= MAX_CONSECUTIVE_DISMISSALS:
        last_n = recent[:MAX_CONSECUTIVE_DISMISSALS]
        all_dismissed = all(
            r.get("response") in ("DISMISSED", "SNOOZED") for r in last_n
        )
        if all_dismissed:
            logger.info(
                f"[policy] {MAX_CONSECUTIVE_DISMISSALS} consecutive dismissals — "
                "downgrading suggest_break → send_notification"
            )
            downgraded_args = {
                "reason": tool_args.get("reason", ""),
                "__downgraded_to__": "send_notification",
            }
            return "ALLOW", None, downgraded_args

    return "ALLOW", None, tool_args