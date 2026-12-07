"""
WebSocket Endpoint: /ws/session/{sessionId}
────────────────────────────────────────────
One persistent connection per active session.

Responsibilities:
  1. Authenticate via token query param
  2. Verify the session is ACTIVE and belongs to this user
  3. Register with ConnectionManager
  4. Listen for incoming messages (intervention responses, pings)
  5. Clean up on disconnect
"""

import json
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from bson import ObjectId

from database.mongodb import get_db
from schemas.session import SessionStatus
from schemas.websocket import ClientMessageType, ConnectedMessage
from services.auth_service import decode_access_token, get_user_by_id
from services.intervention_service import record_response
from websocket.connection_manager import connection_manager

router = APIRouter()


@router.websocket("/session/{session_id}")
async def websocket_session(websocket: WebSocket, session_id: str):
    """
    WebSocket endpoint for a focus session.

    Authentication: JWT passed as a query param (not a header — WebSocket
    browsers don't support custom headers on the initial handshake).

    Connect:
        ws://localhost/ws/session/{sessionId}?token=<jwt>

    Member 3 connects here on session start and stays connected until
    the session ends or the tab is closed.
    """

    # ── 1. Authenticate ───────────────────────────────────────────────────
    token = websocket.query_params.get("token")
    if not token:
        await websocket.close(code=4001, reason="Missing token")
        return

    try:
        user_id = decode_access_token(token)
        user = await get_user_by_id(user_id)
    except Exception:
        await websocket.close(code=4001, reason="Invalid token")
        return

    # ── 2. Verify session ─────────────────────────────────────────────────
    db = get_db()
    try:
        session_doc = await db["sessions"].find_one({"_id": ObjectId(session_id)})
    except Exception:
        await websocket.close(code=4002, reason="Invalid session ID")
        return

    if not session_doc:
        await websocket.close(code=4004, reason="Session not found")
        return

    if str(session_doc["userId"]) != user_id:
        await websocket.close(code=4003, reason="Session does not belong to this user")
        return

    if session_doc["status"] != SessionStatus.ACTIVE:
        await websocket.close(code=4005, reason="Session is not active")
        return

    # ── 3. Register connection ────────────────────────────────────────────
    await connection_manager.connect(session_id, websocket)

    # Confirm to the frontend that the connection is live
    await websocket.send_json(
        ConnectedMessage(sessionId=session_id).model_dump()
    )

    # ── 4. Message loop ───────────────────────────────────────────────────
    try:
        while True:
            raw = await websocket.receive_text()
            await _handle_message(raw, session_id, user_id, websocket)

    except WebSocketDisconnect:
        pass   # clean disconnect — expected
    except Exception as e:
        print(f"WebSocket error session={session_id}: {e}")
    finally:
        # ── 5. Clean up ───────────────────────────────────────────────────
        connection_manager.disconnect(session_id)


async def _handle_message(raw: str, session_id: str, user_id: str, websocket: WebSocket):
    """
    Route an incoming client message to the right handler.
    Unknown or malformed messages get an error response — connection stays open.
    """
    try:
        data = json.loads(raw)
        message_type = data.get("type")
    except json.JSONDecodeError:
        await websocket.send_json({"type": "ERROR", "detail": "Invalid JSON"})
        return

    # ── PING ──────────────────────────────────────────────────────────────
    if message_type == ClientMessageType.PING:
        await websocket.send_json({"type": "PONG"})
        return

    # ── INTERVENTION_RESPONSE ─────────────────────────────────────────────
    # User accepted or dismissed a break recommendation from the agent.
    if message_type == ClientMessageType.INTERVENTION_RESPONSE:
        payload = data.get("payload", {})
        intervention_id = payload.get("interventionId")
        response = payload.get("response")   # ACCEPTED | DISMISSED | SNOOZED

        if not intervention_id or not response:
            await websocket.send_json({
                "type": "ERROR",
                "detail": "interventionId and response are required"
            })
            return

        await record_response(
            intervention_id=intervention_id,
            session_id=session_id,
            response=response,
        )

        # Acknowledge so the frontend knows it was received
        await websocket.send_json({
            "type": "ACKNOWLEDGEMENT",
            "interventionId": intervention_id,
            "response": response,
        })
        return

    # ── ACKNOWLEDGEMENT ───────────────────────────────────────────────────
    if message_type == ClientMessageType.ACKNOWLEDGEMENT:
        return   # client confirming receipt of a server message — nothing to do

    # ── Unknown ───────────────────────────────────────────────────────────
    await websocket.send_json({
        "type": "ERROR",
        "detail": f"Unknown message type: {message_type}"
    })