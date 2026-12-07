from datetime import datetime, timezone
from bson import ObjectId

from database.mongodb import get_database
from schemas.preference import PreferenceResponse, PreferenceUpdate

import logging
logger = logging.getLogger(__name__)

# Defaults applied when a user has no preferences document yet
_DEFAULTS = {
    "notificationsEnabled":      True,
    "personalizationEnabled":    True,
    "preferredBreakDuration":    5,
    "preferredIntervention":     "SHORT_WALK",
    "maxInterventionsPerSession": 8,
    "rawVideoStorageEnabled":    False,
    "faceIdentificationEnabled": False,
    "cloudUploadEnabled":        False,
    "historyStorageEnabled":     True,
}


async def get_preferences(user_id: str) -> PreferenceResponse:
    db = await get_database()
    doc = await db["preferences"].find_one({"userId": ObjectId(user_id)})

    if not doc:
        # Return defaults — do NOT 404, new users just haven't set preferences yet
        return PreferenceResponse(userId=user_id, **_DEFAULTS)

    return _doc_to_response(user_id, doc)


async def update_preferences(user_id: str, updates: PreferenceUpdate) -> PreferenceResponse:
    db = await get_database()

    update_fields = updates.model_dump(exclude_none=True)
    update_fields["updatedAt"] = datetime.now(timezone.utc)

    set_on_insert = {
        "userId": ObjectId(user_id),
        **{k: v for k, v in _DEFAULTS.items() if k not in update_fields},
    }
    update_doc = {"$set": update_fields}
    if set_on_insert:
        update_doc["$setOnInsert"] = set_on_insert

    collection = db["preferences"]
    await collection.update_one(
        {"userId": ObjectId(user_id)},
        update_doc,
        upsert=True,
    )
    doc = await collection.find_one({"userId": ObjectId(user_id)})

    logger.info(f"Preferences updated for user {user_id}: {list(update_fields.keys())}")
    return _doc_to_response(user_id, doc)


def _doc_to_response(user_id: str, doc: dict) -> PreferenceResponse:
    return PreferenceResponse(
        userId=user_id,
        notificationsEnabled=      doc.get("notificationsEnabled",      _DEFAULTS["notificationsEnabled"]),
        personalizationEnabled=    doc.get("personalizationEnabled",    _DEFAULTS["personalizationEnabled"]),
        preferredBreakDuration=    doc.get("preferredBreakDuration",    _DEFAULTS["preferredBreakDuration"]),
        preferredIntervention=     doc.get("preferredIntervention",     _DEFAULTS["preferredIntervention"]),
        maxInterventionsPerSession=doc.get("maxInterventionsPerSession",_DEFAULTS["maxInterventionsPerSession"]),
        rawVideoStorageEnabled=    doc.get("rawVideoStorageEnabled",    _DEFAULTS["rawVideoStorageEnabled"]),
        faceIdentificationEnabled= doc.get("faceIdentificationEnabled", _DEFAULTS["faceIdentificationEnabled"]),
        cloudUploadEnabled=        doc.get("cloudUploadEnabled",        _DEFAULTS["cloudUploadEnabled"]),
        historyStorageEnabled=     doc.get("historyStorageEnabled",     _DEFAULTS["historyStorageEnabled"]),
        updatedAt=                 doc.get("updatedAt"),
    )