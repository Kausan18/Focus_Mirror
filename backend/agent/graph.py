"""
agent/graph.py
--------------
LangGraph workflow definition. This is the entry point for every agent run.

Graph nodes (in execution order):
  build_context   → populates AgentState.context_snapshot
  reason          → LLM tool call → populates AgentState.tool_proposal
  check_policy    → deterministic guardrail → populates policy_decision
  execute_tool    → runs the allowed tool → populates tool_result
  log_run         → writes agent_logs entry to MongoDB (always runs)

Edges:
  build_context → reason → check_policy
  check_policy → execute_tool (if ALLOW) | log_run (if BLOCK)
  execute_tool → log_run
  log_run → END

The graph is compiled once at import time (compiled_graph).
run_agent() is the public function called by the event poller in main.py.
"""

import json
import logging
import uuid
from datetime import datetime, timezone
from typing import Any

from bson import ObjectId
from langgraph.graph import StateGraph, END

from agent.state import AgentState
from agent.context import build_context
from agent.prompts import build_prompt
from agent.tools import (
    ALL_TOOLS,
    execute_suggest_break,
    execute_send_notification,
    execute_no_action,
)
from agent.policies import check_policy
from agent.llm import get_llm
from database.mongodb import get_database

logger = logging.getLogger(__name__)

# ── Prompt template (built once) ────────────────────────────────────────────
_prompt = build_prompt()


# ════════════════════════════════════════════════════════════════════════════
# NODE DEFINITIONS
# Each node is an async function: (state: AgentState) -> dict
# It returns only the keys it modifies — LangGraph merges these into state.
# ════════════════════════════════════════════════════════════════════════════

async def node_build_context(state: AgentState) -> dict:
    """Assemble structured context from Redis + MongoDB."""
    logger.info(f"[graph] build_context — session {state['session_id']}")

    context = await build_context(
        session_id=state["session_id"],
        user_id=state["user_id"],
        event_type=state["event_type"],
        event_data=state["event_data"],
        severity=state["event_data"].get("severity", "MEDIUM"),
    )
    return {"context_snapshot": context}


async def node_reason(state: AgentState) -> dict:
    """
    Invoke the LLM with tool definitions.
    Parse the tool call response into tool_proposal.
    Fallback to no_action if parsing fails — we never want the graph to crash
    here because the LLM returned unexpected output.
    """
    logger.info(f"[graph] reason — event {state['event_type']}")

    llm = get_llm()
    llm_with_tools = llm.bind_tools(ALL_TOOLS, tool_choice="required")

    context_json = json.dumps(state["context_snapshot"], indent=2, default=str)
    messages = await _prompt.aformat_messages(
        event_type=state["event_type"],
        severity=state["event_data"].get("severity", "MEDIUM"),
        context_json=context_json,
    )

    try:
        response = await llm_with_tools.ainvoke(messages)
        tool_calls = response.tool_calls
        if not tool_calls:
            logger.warning("[graph] LLM returned no tool calls — defaulting to no_action")
            return {"tool_proposal": {"tool": "no_action", "args": {"reason": "LLM returned no tool call."}}}

        call = tool_calls[0]  # we always take the first; prompt says return exactly one
        return {
            "tool_proposal": {
                "tool": call["name"],
                "args": call["args"],
            }
        }
    except Exception as e:
        logger.error(f"[graph] LLM invocation failed: {e}")
        return {
            "tool_proposal": {
                "tool": "no_action",
                "args": {"reason": f"LLM error — no intervention sent. Error: {str(e)}"},
            }
        }


async def node_check_policy(state: AgentState) -> dict:
    """Run deterministic policy checks. May downgrade the tool proposal."""
    proposal = state["tool_proposal"]
    tool_name = proposal["tool"]
    tool_args = proposal["args"]

    decision, reason, possibly_modified_args = check_policy(
        tool_name=tool_name,
        tool_args=tool_args,
        context_snapshot=state["context_snapshot"],
    )

    # Handle downgrade: policy approved but switched tool
    final_proposal = proposal
    if decision == "ALLOW" and possibly_modified_args.get("__downgraded_to__"):
        new_tool = possibly_modified_args.pop("__downgraded_to__")
        logger.info(f"[graph] Policy downgraded {tool_name} → {new_tool}")
        final_proposal = {"tool": new_tool, "args": possibly_modified_args}

    logger.info(f"[graph] Policy: {decision} for tool '{final_proposal['tool']}'")
    return {
        "policy_decision": decision,
        "policy_reason": reason,
        "tool_proposal": final_proposal,
    }


def _policy_router(state: AgentState) -> str:
    """Conditional edge: route to execute_tool or log_run based on policy."""
    if state["policy_decision"] == "ALLOW":
        return "execute_tool"
    return "log_run"


async def node_execute_tool(state: AgentState) -> dict:
    """Execute the approved tool. Write to MongoDB and push over WebSocket."""
    proposal = state["tool_proposal"]
    tool_name = proposal["tool"]
    tool_args = proposal["args"]
    session_id = state["session_id"]
    user_id = state["user_id"]

    # Attention at the moment of intervention (for before/after tracking)
    current_state = state["context_snapshot"].get("currentState", {})
    attention_before = current_state.get("attention", 0.0)

    logger.info(f"[graph] execute_tool: {tool_name} — session {session_id}")

    if tool_name == "suggest_break":
        result, intervention_id = await execute_suggest_break(
            args=tool_args,
            session_id=session_id,
            user_id=user_id,
            attention_before=attention_before,
        )
    elif tool_name == "send_notification":
        result, intervention_id = await execute_send_notification(
            args=tool_args,
            session_id=session_id,
            user_id=user_id,
            attention_before=attention_before,
        )
    elif tool_name == "no_action":
        result, intervention_id = await execute_no_action(
            args=tool_args,
            session_id=session_id,
        )
    else:
        logger.error(f"[graph] Unknown tool name from LLM: {tool_name}")
        result = "ERROR"
        intervention_id = None

    return {
        "tool_result": result,
        "intervention_id": intervention_id,
        "error_detail": None if result != "ERROR" else f"Unknown tool: {tool_name}",
    }


async def node_log_run(state: AgentState) -> dict:
    """
    Always runs — whether ALLOW or BLOCK, SUCCESS or ERROR.
    Writes an agent_logs entry to MongoDB (audit trail).
    Also marks the source event as agentProcessed=True.
    """
    db = await get_database()

    log_entry = {
        "sessionId": state["session_id"],
        "userId": ObjectId(state["user_id"]),
        "eventId": state["event_id"],
        "eventType": state["event_type"],
        "contextSnapshot": state.get("context_snapshot", {}),
        "toolProposal": state.get("tool_proposal", {}),
        "policyDecision": state.get("policy_decision", "UNKNOWN"),
        "policyReason": state.get("policy_reason"),
        "toolResult": state.get("tool_result", "NOT_RUN"),
        "interventionId": state.get("intervention_id"),
        "errorDetail": state.get("error_detail"),
        "timestamp": datetime.now(timezone.utc),
    }

    try:
        await db.agent_logs.insert_one(log_entry)
    except Exception as e:
        logger.error(f"[graph] Failed to write agent_logs: {e}")

    # Mark the source event processed regardless of outcome
    try:
        await db.events.update_one(
            {"_id": ObjectId(state["event_id"])},
            {"$set": {"agentProcessed": True, "processedAt": datetime.now(timezone.utc)}},
        )
    except Exception as e:
        logger.error(f"[graph] Failed to mark event processed: {e}")

    return {}


# ════════════════════════════════════════════════════════════════════════════
# GRAPH ASSEMBLY
# ════════════════════════════════════════════════════════════════════════════

def _build_graph() -> Any:
    g = StateGraph(AgentState)

    g.add_node("build_context", node_build_context)
    g.add_node("reason", node_reason)
    g.add_node("check_policy", node_check_policy)
    g.add_node("execute_tool", node_execute_tool)
    g.add_node("log_run", node_log_run)

    g.set_entry_point("build_context")
    g.add_edge("build_context", "reason")
    g.add_edge("reason", "check_policy")
    g.add_conditional_edges(
        "check_policy",
        _policy_router,
        {"execute_tool": "execute_tool", "log_run": "log_run"},
    )
    g.add_edge("execute_tool", "log_run")
    g.add_edge("log_run", END)

    return g.compile()


# Compiled once at module import — reused for every agent run
compiled_graph = _build_graph()


# ════════════════════════════════════════════════════════════════════════════
# PUBLIC API
# ════════════════════════════════════════════════════════════════════════════

async def run_agent(event_doc: dict) -> dict:
    """
    Public entry point called by the event poller in main.py.

    Args:
        event_doc: a MongoDB events document with agentProcessed=False

    Returns:
        final AgentState dict after the graph completes
    """
    # Defensively mark as processed immediately (optimistic lock).
    # This prevents double-processing if the poller fires again during a slow LLM call.
    db = await get_database()
    event_id = str(event_doc["_id"])
    try:
        await db.events.update_one(
            {"_id": event_doc["_id"]},
            {"$set": {"agentProcessed": True}},
        )
    except Exception as e:
        logger.error(f"[graph] Optimistic lock write failed for event {event_id}: {e}")
        # Don't abort — still try to process, node_log_run will re-mark it

    initial_state: AgentState = {
        "event_id": event_id,
        "event_type": event_doc.get("type", "UNKNOWN"),
        "session_id": event_doc.get("sessionId", ""),
        "user_id": str(event_doc.get("userId", "")),
        "event_data": event_doc.get("data", {}),
        # Fields populated by nodes — initialised to safe defaults
        "context_snapshot": {},
        "tool_proposal": {},
        "policy_decision": "",
        "policy_reason": None,
        "tool_result": "",
        "intervention_id": None,
        "error_detail": None,
    }

    logger.info(
        f"[graph] run_agent start — event={initial_state['event_type']} "
        f"session={initial_state['session_id']}"
    )

    final_state = await compiled_graph.ainvoke(initial_state)

    logger.info(
        f"[graph] run_agent complete — tool={final_state.get('tool_proposal', {}).get('tool')} "
        f"result={final_state.get('tool_result')}"
    )

    return final_state