import uuid
import logging
from datetime import datetime, timezone

from database.mongodb import get_database
from database.redis import get_redis_client
from services.intervention_service import record_intervention
from websocket.connection_manager import connection_manager

from pydantic import BaseModel, Field
from langchain_core.tools import StructuredTool


class SuggestBreakInput(BaseModel):
    break_type: str = Field(description="Type of break: SHORT_WALK, COFFEE_BREAK, or BREATHING")
    duration_minutes: int = Field(description="Duration of the break in minutes")
    reason: str = Field(description="Plain-English reason shown to the user")


class SendNotificationInput(BaseModel):
    message: str = Field(description="Short focus nudge message shown to the user")
    reason: str = Field(description="Plain-English reason for the nudge")


class NoActionInput(BaseModel):
    reason: str = Field(description="Plain-English reason why no intervention is needed right now")


logger = logging.getLogger(__name__)

COOLDOWN_SECONDS = 600  # must match policies.py


async def suggest_break(state: dict) -> dict:
    session_id = state.get("sessionId")
    context    = state.get("context", {})
    current    = context.get("currentState", {})
    prefs      = context.get("preferences", {})

    intervention_id   = str(uuid.uuid4())
    duration_minutes  = state.get("llmDurationMinutes") or prefs.get("preferredBreakDuration", 5)
    intervention_type = state.get("llmBreakType") or prefs.get("preferredIntervention", "SHORT_WALK")
    reason            = state.get("llmReason", "Sustained attention decline detected")
    attention_before  = current.get("attention", 0.0)

    try:
        # Record in MongoDB
        await record_intervention(
            session_id=session_id,
            user_id=state.get("userId") or "000000000000000000000000",
            intervention_id=intervention_id,
            intervention_type=intervention_type,
            duration_minutes=duration_minutes,
            reason=reason,
            attention_before=attention_before,
        )

        # Push to WebSocket
        sent = await connection_manager.send_to_session(session_id, {
            "type":           "INTERVENTION",
            "interventionId": intervention_id,
            "recommendation": {
                "type":     intervention_type,
                "duration": duration_minutes,
                "reason":   reason,
            }
        })

        # Write cooldown key — blocks further interventions for 10 minutes
        redis = await get_redis_client()
        await redis.setex(f"intervention_cooldown:{session_id}", COOLDOWN_SECONDS, "1")
        if sent is False:
            return {**state, "toolResult": "WS_OFFLINE", "interventionId": intervention_id}
        logger.info(f"[tool] suggest_break sent for session {session_id}, cooldown set ({COOLDOWN_SECONDS}s)")

        return {**state, "toolResult": "SUCCESS", "interventionId": intervention_id}

    except Exception as e:
        logger.error(f"[tool] suggest_break failed for session {session_id}: {e}")
        return {**state, "toolResult": "ERROR", "errorDetail": str(e)}


async def send_notification(state: dict) -> dict:
    session_id = state.get("sessionId")
    context    = state.get("context", {})
    current    = context.get("currentState", {})

    intervention_id  = str(uuid.uuid4())
    duration_minutes = 0
    reason           = state.get("llmReason", "Attention signal detected")
    attention_before = current.get("attention", 0.0)

    try:
        await record_intervention(
            session_id=session_id,
            user_id=state.get("userId") or "000000000000000000000000",
            intervention_id=intervention_id,
            intervention_type="NOTIFICATION",
            duration_minutes=duration_minutes,
            reason=reason,
            attention_before=attention_before,
        )

        sent = await connection_manager.send_to_session(session_id, {
            "type":           "INTERVENTION",
            "interventionId": intervention_id,
            "recommendation": {
                "type":   "NOTIFICATION",
                "reason": reason,
            }
        })

        # Write cooldown key
        redis = await get_redis_client()
        await redis.setex(f"intervention_cooldown:{session_id}", COOLDOWN_SECONDS, "1")
        if sent is False:
            return {**state, "toolResult": "WS_OFFLINE", "interventionId": intervention_id}
        logger.info(f"[tool] send_notification sent for session {session_id}, cooldown set ({COOLDOWN_SECONDS}s)")

        return {**state, "toolResult": "SUCCESS", "interventionId": intervention_id}

    except Exception as e:
        logger.error(f"[tool] send_notification failed for session {session_id}: {e}")
        return {**state, "toolResult": "ERROR", "errorDetail": str(e)}


async def no_action(state: dict) -> dict:
    reason = state.get("llmReason") or state.get("policyReason", "No action required")
    logger.info(f"[tool] no_action for session {state.get('sessionId')}: {reason}")
    return {**state, "toolResult": "SKIPPED"}

execute_suggest_break     = suggest_break
execute_send_notification = send_notification
execute_no_action         = no_action

suggest_break_tool = StructuredTool.from_function(
    coroutine=suggest_break,
    name="suggest_break",
    description="Recommend a physical break to the user. Use when attention is low and fatigue is high.",
    args_schema=SuggestBreakInput,
)

send_notification_tool = StructuredTool.from_function(
    coroutine=send_notification,
    name="send_notification",
    description="Send a soft focus nudge without recommending a break. Use for lighter attention signals.",
    args_schema=SendNotificationInput,
)

no_action_tool = StructuredTool.from_function(
    coroutine=no_action,
    name="no_action",
    description="Take no action. Use when evidence is insufficient, user is recovering, or event is informational.",
    args_schema=NoActionInput,
)

ALL_TOOLS = [suggest_break_tool, send_notification_tool, no_action_tool]