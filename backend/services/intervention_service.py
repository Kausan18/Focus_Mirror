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

from database.mongodb import get_database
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
    Called by the agent the moment it sends an intervention.
    Stores the record and increments totalInterventions on the session.
    User response is filled in later via record_response().
    """
    db = await get_database()
    doc = {
        "interventionId": intervention_id,
        "sessionId": session_id,
        "userId": ObjectId(user_id),
        "type": intervention_type,
        "durationMinutes": duration_minutes,
        "reason": reason,
        "attentionBefore": attention_before,
        "attentionAfter": None,
        "response": None,
        "sentAt": datetime.now(timezone.utc),
        "respondedAt": None,
    }
    await db["interventions"].insert_one(doc)

    # Increment sent counter immediately — independent of whether user responds
    await db["sessions"].update_one(
        {"_id": ObjectId(session_id)},
        {"$inc": {"totalInterventions": 1}},
    )

    return doc


async def record_response(
    intervention_id: str,
    session_id: str,
    response: str,    # ACCEPTED | DISMISSED | SNOOZED
) -> dict | None:
    """
    Called by the WebSocket handler when the user responds.
    Reads current attention from Redis to measure recovery effectiveness.
    Returns the updated intervention document.
    """
    db = await get_database()

    live_state = await _get_live_state(session_id)
    attention_after = live_state.attention if live_state else None

    result = await db["interventions"].find_one_and_update(
        {"interventionId": intervention_id},
        {"$set": {
            "response": response,
            "respondedAt": datetime.now(timezone.utc),
            "attentionAfter": attention_after,
        }},
        return_document=True,
    )

    # Only acceptedInterventions increments here — totalInterventions was
    # already incremented in record_intervention when the intervention was sent
    if result and response == "ACCEPTED":
        await db["sessions"].update_one(
            {"_id": ObjectId(session_id)},
            {"$inc": {"acceptedInterventions": 1}},
        )

    return result


async def get_session_interventions(session_id: str) -> list[dict]:
    """Return all interventions for a session — consumed by Member 4's analytics."""
    db = await get_database()
    cursor = db["interventions"].find(
        {"sessionId": session_id},
        sort=[("sentAt", 1)],
    )
    return [doc async for doc in cursor]