"""
Intervention Service
─────────────────────
Handles the lifecycle of an intervention:
  - Storing the record when the agent fires one (Step 6)
  - Recording the user's response (ACCEPTED / DISMISSED / SNOOZED)
  - Capturing attention before/after for Member 4's effectiveness analytics
"""

from datetime import datetime, timezone
from bson import ObjectId

from database.mongodb import get_db
from services.session_service import _get_live_state


async def record_intervention(
    session_id: str,
    user_id: str,
    intervention_id: str,
    intervention_type: str,     # SHORT_WALK | COFFEE_BREAK | BREATHING | NOTIFICATION
    duration_minutes: int,
    reason: str,
    attention_before: float,
) -> dict:
    """
    Called by the agent (Step 6) the moment it sends an intervention.
    Stores the record — user response is filled in later via record_response().
    """
    db = get_db()
    doc = {
        "_id": ObjectId(intervention_id),
        "sessionId": session_id,
        "userId": ObjectId(user_id),
        "type": intervention_type,
        "durationMinutes": duration_minutes,
        "reason": reason,
        "attentionBefore": attention_before,
        "attentionAfter": None,       # filled when user responds
        "response": None,             # ACCEPTED | DISMISSED | SNOOZED
        "sentAt": datetime.now(timezone.utc),
        "respondedAt": None,
    }
    await db["interventions"].insert_one(doc)
    return doc


async def record_response(
    intervention_id: str,
    session_id: str,
    response: str,    # ACCEPTED | DISMISSED | SNOOZED
) -> dict | None:
    """
    Called by the WebSocket handler when the user responds to an intervention.
    Reads current attention from Redis to measure recovery effectiveness.
    Returns the updated intervention document.
    """
    db = get_db()

    # Snapshot attention right now — Member 4 uses before/after to measure recovery
    live_state = await _get_live_state(session_id)
    attention_after = live_state.attention if live_state else None

    try:
        oid = ObjectId(intervention_id)
    except Exception:
        return None

    result = await db["interventions"].find_one_and_update(
        {"_id": oid},
        {"$set": {
            "response": response,
            "respondedAt": datetime.now(timezone.utc),
            "attentionAfter": attention_after,
        }},
        return_document=True,
    )

    # Keep session-level counters in sync so the session summary is accurate
    if result:
        inc = {"totalInterventions": 1}
        if response == "ACCEPTED":
            inc["acceptedInterventions"] = 1
        await db["sessions"].update_one(
            {"_id": ObjectId(session_id)},
            {"$inc": inc},
        )

    return result


async def get_session_interventions(session_id: str) -> list[dict]:
    """Return all interventions for a session — consumed by Member 4's analytics."""
    db = get_db()
    cursor = db["interventions"].find(
        {"sessionId": session_id},
        sort=[("sentAt", 1)],
    )
    return [doc async for doc in cursor]