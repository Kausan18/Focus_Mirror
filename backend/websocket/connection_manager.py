"""
WebSocket Connection Manager
─────────────────────────────
In-memory registry of active WebSocket connections, keyed by sessionId.

Mental model:
  session_id → WebSocket connection

The agent (Step 6) calls send_to_session() to push messages to a user.
The WebSocket endpoint calls connect() / disconnect() to maintain the registry.

Design decision: one connection per session.
If the same session opens a second WebSocket (page refresh), the old one
is closed and replaced.
"""

from fastapi import WebSocket


class ConnectionManager:

    def __init__(self):
        # sessionId → WebSocket
        self._connections: dict[str, WebSocket] = {}

    async def connect(self, session_id: str, websocket: WebSocket):
        """
        Accept a new WebSocket connection for this session.
        Closes any existing connection first (e.g. duplicate tab / page refresh).
        """
        await websocket.accept()

        existing = self._connections.get(session_id)
        if existing:
            try:
                await existing.close(code=1001, reason="Replaced by new connection")
            except Exception:
                pass  # already closed — fine

        self._connections[session_id] = websocket
        print(f"WebSocket connected   session={session_id} | active={len(self._connections)}")

    def disconnect(self, session_id: str):
        if session_id in self._connections:
            del self._connections[session_id]
            print(f"WebSocket disconnected session={session_id} | active={len(self._connections)}")

    def is_connected(self, session_id: str) -> bool:
        return session_id in self._connections

    async def send_to_session(self, session_id: str, message: dict) -> bool:
        """
        Send a JSON message to a specific session.
        Returns True if sent, False if the session is not connected.
        Called by the agent (Step 6) to deliver interventions.
        """
        websocket = self._connections.get(session_id)
        if not websocket:
            return False
        try:
            await websocket.send_json(message)
            return True
        except Exception as e:
            print(f"WebSocket send failed session={session_id}: {e}")
            self.disconnect(session_id)
            return False

    async def broadcast(self, message: dict):
        """Send to every connected session. Used for system-wide alerts."""
        dead = []
        for sid, ws in self._connections.items():
            try:
                await ws.send_json(message)
            except Exception:
                dead.append(sid)
        for sid in dead:
            self.disconnect(sid)

    @property
    def active_count(self) -> int:
        return len(self._connections)

    @property
    def active_sessions(self) -> list[str]:
        return list(self._connections.keys())


# Singleton — shared across all WebSocket endpoints and the agent
connection_manager = ConnectionManager()