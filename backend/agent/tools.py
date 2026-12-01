"""
agent/tools.py
--------------
Agent tools: the concrete actions the LLM can propose.

Three tools:
  suggest_break     — recommends a break over WebSocket
  send_notification — sends a soft focus alert over WebSocket
  no_action         — explicitly does nothing (logged, not sent to frontend)

Two responsibilities per tool:
  1. Tool definition (Pydantic schema + LangChain @tool decorator)
     → used by llm.py to tell the LLM what tools exist and what args they take
  2. Execution function
     → called by graph.py AFTER policy clears the proposal
     → records to MongoDB then pushes over WebSocket

The LLM only sees the schemas. Execution is deterministic Python.
"""

import uuid
import logging
from typing import Literal
from pydantic import BaseModel, Field
from langchain_core.tools import tool

from services.intervention_service import record_intervention
from websocket.connection_manager import connection_manager

logger = logging.getLogger(__name__)


# ── Input schemas (what the LLM must provide in its tool call) ──────────────

class SuggestBreakArgs(BaseModel):
    break_type: Literal["SHORT_WALK", "COFFEE_BREAK", "BREATHING"] = Field(
        description="Type of break to recommend."
    )
    duration_minutes: int = Field(
        default=5,
        ge=1,
        le=30,
        description="Recommended break duration in minutes.",
    )
    reason: str = Field(
        description=(
            "Plain English reason shown to the user. "
            "Example: 'You've been working for 52 minutes and your attention has been declining.'"
        )
    )


class SendNotificationArgs(BaseModel):
    reason: str = Field(
        description="Plain English nudge message shown to the user."
    )


class NoActionArgs(BaseModel):
    reason: str = Field(
        description="Why no intervention is needed right now."
    )


# ── LangChain tool definitions (shown to the LLM) ───────────────────────────

@tool(args_schema=SuggestBreakArgs)
def suggest_break(break_type: str, duration_minutes: int, reason: str) -> str:
    """
    Recommend a break to the user. Use when attention is low, fatigue is high,
    or the user has been working for a long time without a break.
    """
    # This body is never called — LangChain uses it only for the docstring.
    # Actual execution happens in execute_suggest_break() below.
    return "suggest_break"


@tool(args_schema=SendNotificationArgs)
def send_notification(reason: str) -> str:
    """
    Send a soft focus nudge notification. Use as a lighter touch than a break
    when attention is declining but not critically low.
    """
    return "send_notification"


@tool(args_schema=NoActionArgs)
def no_action(reason: str) -> str:
    """
    Take no action. Use when the situation does not warrant an intervention,
    when the user is already recovering, or when it is too soon to intervene again.
    """
    return "no_action"


# ── All tools list — passed to llm.bind_tools() in graph.py ─────────────────
ALL_TOOLS = [suggest_break, send_notification, no_action]


# ── Execution functions — called by graph.py AFTER policy ALLOW ─────────────

async def execute_suggest_break(
    args: dict,
    session_id: str,
    user_id: str,
    attention_before: float,
) -> tuple[str, str | None]:
    """
    1. Generate a unique intervention ID.
    2. Record the intervention in MongoDB (intervention_service).
    3. Push over WebSocket via connection_manager.
    Returns (tool_result, intervention_id).
    """
    intervention_id = str(uuid.uuid4())
    break_type = args.get("break_type", "SHORT_WALK")
    duration = args.get("duration_minutes", 5)
    reason = args.get("reason", "")

    # Record in MongoDB first — so the record exists before the user can respond
    try:
        await record_intervention(
            session_id=session_id,
            user_id=user_id,
            intervention_id=intervention_id,
            intervention_type=break_type,
            duration_minutes=duration,
            reason=reason,
            attention_before=attention_before,
        )
    except Exception as e:
        logger.error(f"[tools] record_intervention failed: {e}")
        return "ERROR", None

    # Push to frontend
    ws_message = {
        "type": "INTERVENTION",
        "interventionId": intervention_id,
        "recommendation": {
            "type": break_type,
            "duration": duration,
            "reason": reason,
        },
    }
    sent = await connection_manager.send_to_session(session_id, ws_message)
    if not sent:
        logger.warning(f"[tools] WebSocket not connected for session {session_id}")
        return "WS_OFFLINE", intervention_id

    logger.info(f"[tools] suggest_break sent: {break_type} {duration}min → session {session_id}")
    return "SUCCESS", intervention_id


async def execute_send_notification(
    args: dict,
    session_id: str,
    user_id: str,
    attention_before: float,
) -> tuple[str, str | None]:
    """
    Send a NOTIFICATION-type intervention (lighter than a break).
    Same flow: record in MongoDB → push over WebSocket.
    """
    intervention_id = str(uuid.uuid4())
    reason = args.get("reason", "")

    try:
        await record_intervention(
            session_id=session_id,
            user_id=user_id,
            intervention_id=intervention_id,
            intervention_type="NOTIFICATION",
            duration_minutes=0,
            reason=reason,
            attention_before=attention_before,
        )
    except Exception as e:
        logger.error(f"[tools] record_intervention (notification) failed: {e}")
        return "ERROR", None

    ws_message = {
        "type": "FOCUS_ALERT",
        "interventionId": intervention_id,
        "alertType": "ATTENTION_NUDGE",
        "severity": "MEDIUM",
        "payload": {"reason": reason},
    }
    sent = await connection_manager.send_to_session(session_id, ws_message)
    if not sent:
        return "WS_OFFLINE", intervention_id

    logger.info(f"[tools] send_notification → session {session_id}")
    return "SUCCESS", intervention_id


async def execute_no_action(args: dict, session_id: str) -> tuple[str, None]:
    """Log the no-action decision. Nothing sent to the frontend."""
    reason = args.get("reason", "")
    logger.info(f"[tools] no_action for session {session_id}: {reason}")
    return "SKIPPED", None