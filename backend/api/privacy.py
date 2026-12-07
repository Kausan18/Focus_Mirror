from fastapi import APIRouter, Depends
from bson import ObjectId

from schemas.user import UserInDB
from services.dependencies import get_current_user
from services.preference_service import get_preferences, update_preferences
from schemas.preference import PreferenceUpdate
from database.mongodb import get_database

import logging
logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/privacy", tags=["privacy"])


@router.get("/settings")
async def get_privacy_settings(current_user: UserInDB = Depends(get_current_user)):
    """Returns the privacy-relevant fields from the user's preferences."""
    prefs = await get_preferences(str(current_user.id))
    return {
        "userId":                   str(current_user.id),
        "rawVideoStorageEnabled":   prefs.rawVideoStorageEnabled,
        "faceIdentificationEnabled":prefs.faceIdentificationEnabled,
        "cloudUploadEnabled":       prefs.cloudUploadEnabled,
        "historyStorageEnabled":    prefs.historyStorageEnabled,
        "personalizationEnabled":   prefs.personalizationEnabled,
    }


@router.put("/settings")
async def update_privacy_settings(
    body: PreferenceUpdate,
    current_user: UserInDB = Depends(get_current_user),
):
    """Updates privacy-relevant preference fields. Same preferences collection."""
    updated = await update_preferences(str(current_user.id), body)
    return {
        "userId":                   str(current_user.id),
        "rawVideoStorageEnabled":   updated.rawVideoStorageEnabled,
        "faceIdentificationEnabled":updated.faceIdentificationEnabled,
        "cloudUploadEnabled":       updated.cloudUploadEnabled,
        "historyStorageEnabled":    updated.historyStorageEnabled,
        "personalizationEnabled":   updated.personalizationEnabled,
    }


@router.delete("/history")
async def delete_privacy_history(current_user: UserInDB = Depends(get_current_user)):
    """
    Deletes all events, interventions, and sessions for the user.
    Does NOT delete the user account or preferences.
    """
    db      = await get_database()
    user_oid = ObjectId(str(current_user.id))

    events_result        = await db["events"].delete_many({"userId": user_oid})
    interventions_result = await db["interventions"].delete_many({"userId": user_oid})
    sessions_result      = await db["sessions"].delete_many({"userId": user_oid})
    agent_logs_result    = await db["agent_logs"].delete_many({"userId": user_oid})

    deleted_counts = {
        "events":        events_result.deleted_count,
        "interventions": interventions_result.deleted_count,
        "sessions":      sessions_result.deleted_count,
        "agentLogs":     agent_logs_result.deleted_count,
    }
    total = sum(deleted_counts.values())

    logger.info(f"Privacy history delete for user {current_user.id}: {deleted_counts}")
    return {
        "deleted":      True,
        "totalDeleted": total,
        "breakdown":    deleted_counts,
    }


@router.delete("/session/{session_id}")
async def delete_session_data(
    session_id: str,
    current_user: UserInDB = Depends(get_current_user),
):
    """Deletes all data for a specific session. Verifies ownership first."""
    db      = await get_database()
    user_oid = ObjectId(str(current_user.id))

    # Ownership check
    session = await db["sessions"].find_one({"_id": ObjectId(session_id), "userId": user_oid})
    if not session:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail="Session not found or not yours")

    events_result        = await db["events"].delete_many({"sessionId": session_id})
    interventions_result = await db["interventions"].delete_many({"sessionId": session_id})
    agent_logs_result    = await db["agent_logs"].delete_many({"sessionId": session_id})
    await db["sessions"].delete_one({"_id": ObjectId(session_id)})

    return {
        "deleted":   True,
        "sessionId": session_id,
        "breakdown": {
            "events":        events_result.deleted_count,
            "interventions": interventions_result.deleted_count,
            "agentLogs":     agent_logs_result.deleted_count,
            "sessions":      1,
        }
    }