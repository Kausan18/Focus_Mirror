from datetime import datetime, timezone
from bson import ObjectId

from database.mongodb import get_database
from database.redis import get_redis_client
from schemas.session import SessionMode, SessionStatus, LiveSessionState, SessionResponse
from websocket.connection_manager import connection_manager

import logging
logger = logging.getLogger(__name__)


# ── Redis key helper ──────────────────────────────────────────────────────────

def _redis_key(session_id: str) -> str:
    return f"session:{session_id}:state"


# ── Live state helpers (used by prediction_service and agent context) ─────────

async def _get_live_state(session_id: str) -> LiveSessionState | None:
    redis = await get_redis_client()
    raw = await redis.get(_redis_key(session_id))
    if raw is None:
        return None
    import json
    data = json.loads(raw)
    return LiveSessionState(**data)


async def _write_live_state(session_id: str, state: LiveSessionState):
    redis = await get_redis_client()
    import json
    await redis.setex(_redis_key(session_id), 7200, json.dumps(state.model_dump()))


async def update_live_state(session_id: str, updates: dict) -> LiveSessionState:
    """Read → merge partial updates → write back. Preserves unchanged fields."""
    current = await _get_live_state(session_id)
    if current is None:
        current = LiveSessionState()

    current_dict = current.model_dump()
    current_dict.update(updates)
    current_dict["lastUpdated"] = datetime.now(timezone.utc).isoformat()

    new_state = LiveSessionState(**current_dict)
    await _write_live_state(session_id, new_state)
    return new_state


# ── Session lifecycle ─────────────────────────────────────────────────────────

async def start_session(user_id: str, mode: SessionMode, task_type: str | None = None) -> SessionResponse:
    db = await get_database()

    # Reject if user already has an active session
    existing = await db["sessions"].find_one({"userId": ObjectId(user_id), "status": "ACTIVE"})
    if existing:
        raise ValueError("User already has an active session")

    now = datetime.now(timezone.utc)
    doc = {
        "userId":       ObjectId(user_id),
        "mode":         mode.value,
        "status":       "ACTIVE",
        "taskType":     task_type,
        "startTime":    now,
        "endTime":      None,
        "durationSeconds": None,
        "averageAttention":     None,
        "averageFatigue":       None,
        "averageDistraction":   None,
        "averageCognitiveLoad": None,
        "totalInterventions":   0,
        "acceptedInterventions": 0,
    }
    result = await db["sessions"].insert_one(doc)
    session_id = str(result.inserted_id)

    # Initialise Redis state to zeros
    initial = LiveSessionState()
    await _write_live_state(session_id, initial)

    logger.info(f"Session started: {session_id} user={user_id} mode={mode.value}")
    return SessionResponse(
        sessionId=session_id,
        userId=user_id,
        mode=mode,
        status=SessionStatus.ACTIVE,
        taskType=task_type,
        startTime=now,
        liveState=initial,
    )


async def end_session(user_id: str, session_id: str) -> SessionResponse:
    db = await get_database()

    # Fetch the session and verify ownership
    try:
        doc = await db["sessions"].find_one({"_id": ObjectId(session_id)})
    except Exception:
        doc = None

    if not doc:
        raise ValueError(f"Session {session_id} not found")
    if str(doc["userId"]) != user_id:
        raise PermissionError("Session belongs to a different user")
    if doc["status"] != "ACTIVE":
        raise ValueError("Session is not active")

    # Read final live state from Redis for the summary
    live = await _get_live_state(session_id)

    now = datetime.now(timezone.utc)
    started_at = doc["startTime"]
    if started_at.tzinfo is None:
        started_at = started_at.replace(tzinfo=timezone.utc)
    duration_seconds = int((now - started_at).total_seconds())

    # Build summary fields from live state (best available without full history scan)
    summary_update = {
        "status":    "ENDED",
        "endTime":   now,
        "durationSeconds": duration_seconds,
    }
    if live:
        summary_update.update({
            "averageAttention":     live.attention,
            "averageFatigue":       live.fatigue,
            "averageDistraction":   live.distraction,
            "averageCognitiveLoad": live.cognitiveLoad,
        })

    await db["sessions"].update_one(
        {"_id": ObjectId(session_id)},
        {"$set": summary_update}
    )

    # Delete Redis live state — session is over
    redis = await get_redis_client()
    await redis.delete(_redis_key(session_id))

    logger.info(f"Session ended: {session_id} duration={duration_seconds}s")

    # Build response object for the WebSocket push
    response = SessionResponse(
        sessionId=session_id,
        userId=user_id,
        mode=SessionMode(doc["mode"]),
        status=SessionStatus.ENDED,
        startTime=started_at,
        endTime=now,
        durationSeconds=duration_seconds,
        liveState=live,
    )

    # Push SESSION_END to any connected WebSocket client, then clean up the connection
    await connection_manager.send_to_session(session_id, {
        "type": "SESSION_END",
        "summary": {
            "sessionId":       session_id,
            "durationSeconds": duration_seconds,
            "averageAttention":     live.attention if live else None,
            "averageFatigue":       live.fatigue if live else None,
            "averageDistraction":   live.distraction if live else None,
            "averageCognitiveLoad": live.cognitiveLoad if live else None,
        }
    })
    connection_manager.disconnect(session_id)  # clean up registry — session is over

    return response


async def get_current_session(user_id: str) -> SessionResponse | None:
    db = await get_database()
    doc = await db["sessions"].find_one({"userId": ObjectId(user_id), "status": "ACTIVE"})
    if not doc:
        return None

    session_id = str(doc["_id"])
    live = await _get_live_state(session_id)

    started_at = doc["startTime"]
    if started_at.tzinfo is None:
        started_at = started_at.replace(tzinfo=timezone.utc)

    return SessionResponse(
        sessionId=session_id,
        userId=user_id,
        mode=SessionMode(doc["mode"]),
        status=SessionStatus.ACTIVE,
        taskType=doc.get("taskType"),
        startTime=started_at,
        liveState=live,
        totalInterventions=doc.get("totalInterventions", 0),
        acceptedInterventions=doc.get("acceptedInterventions", 0),
    )

async def get_session_by_id(user_id: str, session_id: str) -> SessionResponse | None:
    db = await get_database()
    try:
        doc = await db["sessions"].find_one({"_id": ObjectId(session_id)})
    except Exception:
        return None

    if not doc or str(doc["userId"]) != user_id:
        return None

    session_id_str = str(doc["_id"])
    live = await _get_live_state(session_id_str) if doc["status"] == "ACTIVE" else None

    started_at = doc["startTime"]
    if started_at.tzinfo is None:
        started_at = started_at.replace(tzinfo=timezone.utc)

    end_time = doc.get("endTime")
    if end_time and end_time.tzinfo is None:
        end_time = end_time.replace(tzinfo=timezone.utc)

    return SessionResponse(
        sessionId=session_id_str,
        userId=user_id,
        mode=SessionMode(doc["mode"]),
        status=SessionStatus(doc["status"]),
        taskType=doc.get("taskType"),
        startTime=started_at,
        endTime=end_time,
        durationSeconds=doc.get("durationSeconds"),
        liveState=live,
        totalInterventions=doc.get("totalInterventions", 0),
        acceptedInterventions=doc.get("acceptedInterventions", 0),
    )

async def get_session_history(user_id: str, limit: int = 20) -> list[SessionResponse]:
    db = await get_database()
    cursor = db["sessions"].find(
        {"userId": ObjectId(user_id)},
        sort=[("startTime", -1)],
        limit=limit
    )
    docs = await cursor.to_list(length=limit)

    results = []
    for doc in docs:
        started_at = doc["startTime"]
        if started_at.tzinfo is None:
            started_at = started_at.replace(tzinfo=timezone.utc)

        end_time = doc.get("endTime")
        if end_time and end_time.tzinfo is None:
            end_time = end_time.replace(tzinfo=timezone.utc)

        results.append(SessionResponse(
            sessionId=str(doc["_id"]),
            userId=user_id,
            mode=SessionMode(doc["mode"]),
            status=SessionStatus(doc["status"]),
            taskType=doc.get("taskType"),
            startTime=started_at,
            endTime=end_time,
            durationSeconds=doc.get("durationSeconds"),
            averageAttention=doc.get("averageAttention"),
            averageFatigue=doc.get("averageFatigue"),
            averageDistraction=doc.get("averageDistraction"),
            averageCognitiveLoad=doc.get("averageCognitiveLoad"),
            totalInterventions=doc.get("totalInterventions", 0),
            acceptedInterventions=doc.get("acceptedInterventions", 0),
        ))
    return results