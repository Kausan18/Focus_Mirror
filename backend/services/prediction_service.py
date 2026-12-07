from datetime import datetime, timezone

from database.mongodb import get_database
from schemas.prediction import DLPrediction, PredictionResponse
from services.session_service import update_live_state, _get_live_state, _redis_key
from services.state_estimator import state_estimator, check_for_events
from websocket.connection_manager import connection_manager

import logging
logger = logging.getLogger(__name__)


async def process_prediction(prediction: DLPrediction) -> PredictionResponse:
    db = await get_database()

    # 1. Verify session is active in MongoDB
    session_doc = await db["sessions"].find_one({
        "_id_str": prediction.sessionId,
        "status": "ACTIVE"
    })
    # Fall back to string-based lookup (sessionId stored as plain string)
    if not session_doc:
        session_doc = await db["sessions"].find_one({
            "sessionId": prediction.sessionId,
            "status": "ACTIVE"
        })
    if not session_doc:
        # Try by _id as string field (how sessions.py stores it)
        from bson import ObjectId
        try:
            session_doc = await db["sessions"].find_one({"_id": ObjectId(prediction.sessionId)})
        except Exception:
            pass

    if not session_doc:
        raise ValueError(f"No active session found for sessionId={prediction.sessionId}")

    # 2. Read current live state from Redis
    current_state = await _get_live_state(prediction.sessionId)

    # 3. Calculate elapsed seconds
    started_at = session_doc.get("startTime", datetime.now(timezone.utc))
    if started_at.tzinfo is None:
        started_at = started_at.replace(tzinfo=timezone.utc)
    elapsed_seconds = int((datetime.now(timezone.utc) - started_at).total_seconds())

    # 4. Run state estimator — produces updated LiveSessionState
    previous_state = current_state.model_copy() if current_state else None
    updated_state = state_estimator.process(prediction, current_state, elapsed_seconds)

    # 5. Write updated state back to Redis
    await update_live_state(prediction.sessionId, updated_state.model_dump())

    # 6. Push STATE_UPDATE to any connected WebSocket client
    #    send_to_session returns False silently if nobody is connected — no special handling needed
    await connection_manager.send_to_session(prediction.sessionId, {
        "type": "STATE_UPDATE",
        "payload": {
            "attention":      updated_state.attention,
            "fatigue":        updated_state.fatigue,
            "distraction":    updated_state.distraction,
            "cognitiveLoad":  updated_state.cognitiveLoad,
            "attentionTrend": updated_state.attentionTrend,
            "lowAttentionDuration": updated_state.lowAttentionDuration,
            "lastUpdated":    updated_state.lastUpdated,
        }
    })

    # 7. Check event engine — only fires on meaningful threshold crossings
    event = None
    if previous_state is not None:
        event = check_for_events(prediction.sessionId, updated_state, previous_state)

    # 8. If an event fired, store it in MongoDB with agentProcessed=False
    #    The poller will pick it up and wake the agent
    if event:
        user_id = session_doc.get("userId")
        await db["events"].insert_one({
            "type":           event["type"],
            "sessionId":      prediction.sessionId,
            "userId":         user_id,
            "timestamp":      datetime.now(timezone.utc),
            "severity":       event.get("severity", "MEDIUM"),
            "data":           event.get("data", {}),
            "agentProcessed": False,
        })
        logger.info(f"Event stored: {event['type']} for session {prediction.sessionId}")

    return PredictionResponse(
        sessionId=prediction.sessionId,
        stateUpdated=True,
        currentState=updated_state.model_dump(),
        eventFired=event,
    )