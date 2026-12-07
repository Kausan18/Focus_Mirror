"""
agent/context.py
----------------
Context builder: assembles structured context for the LLM from four sources:
  1. Redis      — live session state (attention, fatigue, trend, durations)
  2. MongoDB    — session metadata and duration
  3. MongoDB    — recent intervention history for this session
  4. MongoDB    — user preferences (notification settings, preferred break type)

The LLM receives context_snapshot — a clean, structured dict.
It never touches Redis or MongoDB directly.

This function is called by the build_context node in graph.py.
It is a pure async function: takes inputs, returns a dict. No side effects.
"""

import json
import logging
from datetime import datetime, timezone
from typing import Any

from bson import ObjectId
from database.mongodb import get_database
from database.redis import get_redis_client

logger = logging.getLogger(__name__)

# How many recent interventions to include in context.
# More context = better LLM decisions, but longer prompts.
# 5 is enough to show patterns without bloating the prompt.
_MAX_RECENT_INTERVENTIONS = 5


async def build_context(
    session_id: str,
    user_id: str,
    event_type: str,
    event_data: dict[str, Any],
    severity: str,
) -> dict[str, Any]:
    """
    Assemble the full context snapshot for the LLM.
    Returns a dict matching the context_snapshot shape defined in state.py.
    Returns a minimal fallback context if any source fails — the LLM can
    still make a reasonable decision with partial information.
    """
    # AFTER (fail-safe — treats client failure same as read failure)
    try:
        db = await get_database()
    except Exception:
        db = None

    try:
        redis = await get_redis_client()
    except Exception:
        redis = None

    context: dict[str, Any] = {
        "currentState": {},
        "session": {},
        "recentInterventions": [],
        "preferences": _default_preferences(),
        "history": _default_history(),
        "event": {
            "type": event_type,
            "severity": severity,
            "data": event_data,
        },
    }

    # ── 1. Live state from Redis ────────────────────────────────────────────
    try:
        redis_key = f"session:{session_id}:state"
        raw = await redis.get(redis_key)
        if raw:
            context["currentState"] = json.loads(raw)
    except Exception as e:
        logger.warning(f"[context] Redis read failed for {session_id}: {e}")

    # ── 2. Session metadata from MongoDB ───────────────────────────────────
    try:
        session_doc = await db.sessions.find_one({"_id": ObjectId(session_id)})
        if session_doc:
            started_at = session_doc.get("startTime", datetime.now(timezone.utc))
            if started_at.tzinfo is None:
                started_at = started_at.replace(tzinfo=timezone.utc)
            elapsed = (datetime.now(timezone.utc) - started_at).total_seconds()
            context["session"] = {
                "durationSeconds": int(elapsed),
                "durationMinutes": round(elapsed / 60, 1),
                "mode": session_doc.get("mode", "WORK"),
                "taskType": session_doc.get("taskType"),
                "totalInterventions": session_doc.get("totalInterventions", 0),
                "acceptedInterventions": session_doc.get("acceptedInterventions", 0),
            }
    except Exception as e:
        logger.warning(f"[context] Session MongoDB read failed for {session_id}: {e}")

    # ── 3. Recent interventions for this session ────────────────────────────
    try:
        cursor = db.interventions.find(
            {"sessionId": session_id},
            sort=[("sentAt", -1)],
            limit=_MAX_RECENT_INTERVENTIONS,
        )
        interventions = []
        async for doc in cursor:
            interventions.append({
                "type": doc.get("type"),
                "response": doc.get("response"),
                "attentionBefore": doc.get("attentionBefore"),
                "attentionAfter": doc.get("attentionAfter"),
                "sentAt": doc.get("sentAt", "").isoformat()
                if hasattr(doc.get("sentAt", ""), "isoformat") else str(doc.get("sentAt", "")),
            })
        context["recentInterventions"] = interventions
        consecutive_dismissals = 0
        for intervention in reversed(interventions):
            if intervention.get("response") != "DISMISSED":
                break
            consecutive_dismissals += 1
        context["session"]["consecutiveDismissals"] = consecutive_dismissals
    except Exception as e:
        logger.warning(f"[context] Interventions read failed for {session_id}: {e}")

    # ── 4. User preferences ─────────────────────────────────────────────────
    try:
        prefs_doc = await db.preferences.find_one({"userId": ObjectId(user_id)})
        if prefs_doc:
            context["preferences"] = {
                "notificationsEnabled": prefs_doc.get("notificationsEnabled", True),
                "preferredIntervention": prefs_doc.get("preferredIntervention", "SHORT_WALK"),
                "preferredBreakDuration": prefs_doc.get("preferredBreakDuration", 5),
                "personalizationEnabled": prefs_doc.get("personalizationEnabled", True),
            }
    except Exception as e:
        logger.warning(f"[context] Preferences read failed for user {user_id}: {e}")

    # ── 5. Cross-session history (best-effort personalization) ──────────────
    try:
        # Count total past sessions for this user
        total_sessions = await db.sessions.count_documents(
            {"userId": ObjectId(user_id), "status": "ENDED"}
        )

        # Compute SHORT_WALK acceptance rate across ALL interventions for this user
        all_walks = await db.interventions.count_documents(
            {"userId": ObjectId(user_id), "type": "SHORT_WALK"}
        )
        accepted_walks = await db.interventions.count_documents(
            {"userId": ObjectId(user_id), "type": "SHORT_WALK", "response": "ACCEPTED"}
        )
        walk_rate = round(accepted_walks / all_walks, 2) if all_walks > 0 else None

        # Average recovery: attention_after - attention_before for ACCEPTED interventions
        recovery_docs = await db.interventions.find(
            {
                "userId": ObjectId(user_id),
                "response": "ACCEPTED",
                "attentionAfter": {"$ne": None},
            },
            {"attentionBefore": 1, "attentionAfter": 1},
        ).to_list(length=50)

        avg_recovery = None
        if recovery_docs:
            deltas = [
                d["attentionAfter"] - d["attentionBefore"]
                for d in recovery_docs
                if d.get("attentionAfter") is not None
            ]
            avg_recovery = round(sum(deltas) / len(deltas), 3) if deltas else None

        context["history"] = {
            "totalSessions": total_sessions,
            "shortWalkAcceptanceRate": walk_rate,
            "averageAttentionRecovery": avg_recovery,
        }
    except Exception as e:
        logger.warning(f"[context] History aggregation failed for user {user_id}: {e}")

    return context


def _default_preferences() -> dict:
    """Safe defaults if the preferences collection has no doc for this user."""
    return {
        "notificationsEnabled": True,
        "preferredIntervention": "SHORT_WALK",
        "preferredBreakDuration": 5,
        "personalizationEnabled": True,
    }


def _default_history() -> dict:
    """Safe defaults for a brand-new user with no history."""
    return {
        "totalSessions": 0,
        "shortWalkAcceptanceRate": None,
        "averageAttentionRecovery": None,
    }