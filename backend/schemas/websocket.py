from pydantic import BaseModel
from typing import Optional
from enum import Enum

class ServerMessageType(str, Enum):
    STATE_UPDATE = "STATE_UPDATE"; INTERVENTION = "INTERVENTION"
    FOCUS_ALERT = "FOCUS_ALERT"; AGENT_MESSAGE = "AGENT_MESSAGE"
    SESSION_END = "SESSION_END"; ERROR = "ERROR"; CONNECTED = "CONNECTED"

class ClientMessageType(str, Enum):
    INTERVENTION_RESPONSE = "INTERVENTION_RESPONSE"
    USER_ACTION = "USER_ACTION"; SESSION_CONTROL = "SESSION_CONTROL"
    ACKNOWLEDGEMENT = "ACKNOWLEDGEMENT"; PING = "PING"

class InterventionResponse(str, Enum):
    ACCEPTED = "ACCEPTED"; DISMISSED = "DISMISSED"; SNOOZED = "SNOOZED"

class StateUpdateMessage(BaseModel):
    type: str = ServerMessageType.STATE_UPDATE; payload: dict

class InterventionMessage(BaseModel):
    type: str = ServerMessageType.INTERVENTION
    interventionId: str; recommendation: dict

class FocusAlertMessage(BaseModel):
    type: str = ServerMessageType.FOCUS_ALERT
    alertType: str; severity: str; payload: dict

class AgentMessage(BaseModel):
    type: str = ServerMessageType.AGENT_MESSAGE; content: str

class SessionEndMessage(BaseModel):
    type: str = ServerMessageType.SESSION_END; summary: dict

class ConnectedMessage(BaseModel):
    type: str = ServerMessageType.CONNECTED
    sessionId: str; message: str = "WebSocket connection established"

class IncomingMessage(BaseModel):
    type: ClientMessageType; payload: Optional[dict] = None

class InterventionResponseMessage(BaseModel):
    interventionId: str; response: InterventionResponse