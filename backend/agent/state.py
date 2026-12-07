"""
agent/state.py
--------------
AgentState is LangGraph's working memory for a single agent run.

Every node in graph.py reads from and writes to this TypedDict.
Nothing is global; everything the graph needs across its nodes lives here.

Lifecycle of one agent run:
  1. Poller creates initial state from raw event dict
  2. build_context node populates context_snapshot
  3. reason node populates tool_proposal via LLM
  4. check_policy node populates policy_decision + policy_reason
  5. execute_tool node populates tool_result + intervention_id
  6. Graph ends; final state is logged to agent_logs collection
"""

from typing import TypedDict, Any


class AgentState(TypedDict):
    # ── raw event from MongoDB ──────────────────────────────────────────────
    event_id: str              # MongoDB _id of the events document
    event_type: str            # e.g. SUSTAINED_ATTENTION_DROP, HIGH_FATIGUE
    session_id: str
    user_id: str
    event_data: dict[str, Any] # the events.data sub-document

    # ── assembled context (populated by build_context node) ─────────────────
    context_snapshot: dict[str, Any]
    # shape:
    # {
    #   "currentState":   LiveSessionState dict from Redis
    #   "session":        {duration, mode, taskType, lastIntervention}
    #   "recentInterventions": [list of last N interventions]
    #   "preferences":    {notificationEnabled, preferredIntervention,
    #                      preferredBreakDuration, personalizationEnabled}
    #   "history":        {shortWalkAcceptanceRate, totalSessions,
    #                      averageRecoveryTime, preferredIntervention}
    #   "event":          {type, severity, data}
    # }

    # ── LLM output (populated by reason node) ───────────────────────────────
    tool_proposal: dict[str, Any]
    # shape: {"tool": "suggest_break", "args": {"type": "SHORT_WALK", "duration": 5, "reason": "..."}}
    # or:    {"tool": "send_notification", "args": {"reason": "..."}}
    # or:    {"tool": "no_action", "args": {"reason": "..."}}

    # ── policy result (populated by check_policy node) ──────────────────────
    policy_decision: str       # "ALLOW" | "BLOCK"
    policy_reason: str | None  # human-readable reason if BLOCK, else None

    # ── execution result (populated by execute_tool node) ───────────────────
    tool_result: str           # "SUCCESS" | "SKIPPED" | "ERROR" | "WS_OFFLINE"
    intervention_id: str | None  # set if an intervention was recorded in MongoDB
    error_detail: str | None     # set on ERROR