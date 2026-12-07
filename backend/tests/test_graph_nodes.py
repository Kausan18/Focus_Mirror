"""
tests/test_graph_nodes.py
--------------------------
Unit tests for graph nodes using mocks.

We mock the database, Redis, LLM, and WebSocket so these tests run with
zero infrastructure. Each test validates one node's behaviour in isolation.

Run with:
  pytest tests/test_graph_nodes.py -v
"""

import json
import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from datetime import datetime, timezone


# ══════════════════════════════════════════════════════════════════════════
# TEST: build_context node
# ══════════════════════════════════════════════════════════════════════════

class TestBuildContextNode:

    @pytest.mark.asyncio
    async def test_redis_failure_returns_empty_current_state(self):
        """Redis down -> currentState is empty dict, rest proceeds."""
        from agent.context import build_context

        async def fake_get_redis():
            raise Exception("Redis down")

        with patch("agent.context.get_redis_client", new=fake_get_redis):
            context = await build_context(
                session_id="507f1f77bcf86cd799439011",
                user_id="507f1f77bcf86cd799439012",
                event_type="SUSTAINED_ATTENTION_DROP",
                event_data={"attention": 0.3, "duration": 180},
                severity="HIGH",
            )

        assert context["currentState"] == {}
        assert context["event"]["type"] == "SUSTAINED_ATTENTION_DROP"

    @pytest.mark.asyncio
    async def test_all_sources_fail_returns_valid_skeleton(self):
        """Full failure on all sources -> valid skeleton with safe defaults."""
        from agent.context import build_context

        async def fake_get_db():
            raise Exception("Mongo down")

        async def fake_get_redis():
            raise Exception("Redis down")

        with (
            patch("agent.context.get_database", new=fake_get_db),
            patch("agent.context.get_redis_client", new=fake_get_redis),
        ):
            context = await build_context(
                session_id="507f1f77bcf86cd799439011",
                user_id="507f1f77bcf86cd799439012",
                event_type="HIGH_FATIGUE",
                event_data={"fatigue": 0.75},
                severity="HIGH",
            )

        assert isinstance(context["currentState"], dict)
        assert context["currentState"] == {}
        assert isinstance(context["recentInterventions"], list)
        assert context["recentInterventions"] == []
        assert context["preferences"]["notificationsEnabled"] is True
        assert context["preferences"]["preferredIntervention"] == "SHORT_WALK"
        assert context["event"]["type"] == "HIGH_FATIGUE"

# ══════════════════════════════════════════════════════════════════════════
# TEST: reason node (LLM tool call parsing)
# ══════════════════════════════════════════════════════════════════════════

class TestReasonNode:
    """
    Tests for the reason node in graph.py (node_reason).
    We mock the LLM to return specific tool calls and verify the node
    correctly parses them into tool_proposal.
    """

    def _make_state(self, event_type="SUSTAINED_ATTENTION_DROP") -> dict:
        return {
            "event_id": "abc123",
            "event_type": event_type,
            "session_id": "sess001",
            "user_id": "user001",
            "event_data": {"attention": 0.35, "duration": 180, "severity": "HIGH"},
            "context_snapshot": {
                "currentState": {"attention": 0.35, "fatigue": 0.70},
                "session": {"durationMinutes": 52},
                "recentInterventions": [],
                "preferences": {"notificationEnabled": True},
                "history": {},
                "event": {"type": event_type, "severity": "HIGH", "data": {}},
            },
            "tool_proposal": {},
            "policy_decision": "",
            "policy_reason": None,
            "tool_result": "",
            "intervention_id": None,
            "error_detail": None,
        }

    def _make_llm_response(self, tool_name: str, args: dict):
        response = MagicMock()
        response.tool_calls = [{"name": tool_name, "args": args}]
        return response

    @pytest.mark.asyncio
    async def test_suggest_break_parsed_correctly(self):
        from agent.graph import node_reason

        fake_response = self._make_llm_response(
            "suggest_break",
            {"break_type": "SHORT_WALK", "duration_minutes": 5, "reason": "Low attention for 3 min"},
        )

        mock_llm = AsyncMock()
        mock_llm.bind_tools = MagicMock(return_value=mock_llm)
        mock_llm.ainvoke = AsyncMock(return_value=fake_response)

        with patch("agent.graph.get_llm", return_value=mock_llm):
            result = await node_reason(self._make_state())

        assert result["tool_proposal"]["tool"] == "suggest_break"
        assert result["tool_proposal"]["args"]["break_type"] == "SHORT_WALK"
        assert result["tool_proposal"]["args"]["duration_minutes"] == 5

    @pytest.mark.asyncio
    async def test_no_action_parsed_correctly(self):
        from agent.graph import node_reason

        fake_response = self._make_llm_response(
            "no_action",
            {"reason": "User is already recovering."},
        )

        mock_llm = AsyncMock()
        mock_llm.bind_tools = MagicMock(return_value=mock_llm)
        mock_llm.ainvoke = AsyncMock(return_value=fake_response)

        with patch("agent.graph.get_llm", return_value=mock_llm):
            result = await node_reason(self._make_state("RECOVERY_DETECTED"))

        assert result["tool_proposal"]["tool"] == "no_action"

    @pytest.mark.asyncio
    async def test_llm_error_falls_back_to_no_action(self):
        """If LLM throws, the node must return no_action — not propagate the exception."""
        from agent.graph import node_reason

        mock_llm = AsyncMock()
        mock_llm.bind_tools = MagicMock(return_value=mock_llm)
        mock_llm.ainvoke = AsyncMock(side_effect=Exception("API timeout"))

        with patch("agent.graph.get_llm", return_value=mock_llm):
            result = await node_reason(self._make_state())

        assert result["tool_proposal"]["tool"] == "no_action"
        assert "error" in result["tool_proposal"]["args"]["reason"].lower()

    @pytest.mark.asyncio
    async def test_empty_tool_calls_falls_back_to_no_action(self):
        """If LLM returns no tool calls (despite tool_choice=required), handle gracefully."""
        from agent.graph import node_reason

        fake_response = MagicMock()
        fake_response.tool_calls = []

        mock_llm = AsyncMock()
        mock_llm.bind_tools = MagicMock(return_value=mock_llm)
        mock_llm.ainvoke = AsyncMock(return_value=fake_response)

        with patch("agent.graph.get_llm", return_value=mock_llm):
            result = await node_reason(self._make_state())

        assert result["tool_proposal"]["tool"] == "no_action"


# ══════════════════════════════════════════════════════════════════════════
# TEST: check_policy node (wraps policies.py inside the graph node)
# ══════════════════════════════════════════════════════════════════════════

class TestCheckPolicyNode:
    def _make_state(self, tool_name: str, tool_args: dict, ctx: dict) -> dict:
        return {
            "event_id": "abc",
            "event_type": "SUSTAINED_ATTENTION_DROP",
            "session_id": "sess001",
            "user_id": "user001",
            "event_data": {},
            "context_snapshot": ctx,
            "tool_proposal": {"tool": tool_name, "args": tool_args},
            "policy_decision": "",
            "policy_reason": None,
            "tool_result": "",
            "intervention_id": None,
            "error_detail": None,
        }

    @pytest.mark.asyncio
    async def test_allow_propagated_to_state(self):
        from agent.graph import node_check_policy
        ctx = {
            "preferences": {"notificationEnabled": True},
            "session": {"totalInterventions": 0},
            "recentInterventions": [],
        }
        state = self._make_state("no_action", {"reason": "testing"}, ctx)
        result = await node_check_policy(state)
        assert result["policy_decision"] == "ALLOW"
        assert result["policy_reason"] is None

    @pytest.mark.asyncio
    async def test_block_propagated_to_state(self):
        from agent.graph import node_check_policy
        ctx = {
            "preferences": {"notificationsEnabled": False},
            "session": {"totalInterventions": 0},
            "recentInterventions": [],
        }
        state = self._make_state(
            "suggest_break",
            {"break_type": "SHORT_WALK", "duration_minutes": 5, "reason": "test"},
            ctx,
        )
        result = await node_check_policy(state)
        assert result["policy_decision"] == "BLOCK"
        assert result["policy_reason"] is not None

    @pytest.mark.asyncio
    async def test_downgrade_modifies_tool_proposal(self):
        """If policy downgrades suggest_break, tool_proposal.tool must be send_notification."""
        from agent.graph import node_check_policy
        from agent.policies import COOLDOWN_SECONDS, DISMISSAL_DOWNGRADE_THRESHOLD
        from datetime import timedelta

        def _ts(minutes_ago):
            t = datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)
            return t.isoformat()

        dismissed = [
            {"sentAt": _ts(COOLDOWN_SECONDS + 1 + i * 15), "response": "DISMISSED"}
            for i in range(DISMISSAL_DOWNGRADE_THRESHOLD)
        ]
        ctx = {
            "preferences": {"notificationsEnabled": True},
            "session": {
                "totalInterventions": 2,
                "consecutiveDismissals": DISMISSAL_DOWNGRADE_THRESHOLD,
            },
            "recentInterventions": dismissed,
        }
        state = self._make_state(
            "suggest_break",
            {"break_type": "SHORT_WALK", "duration_minutes": 5, "reason": "test"},
            ctx,
        )
        result = await node_check_policy(state)
        assert result["policy_decision"] == "ALLOW"
        assert result["tool_proposal"]["tool"] == "send_notification"


# ══════════════════════════════════════════════════════════════════════════
# TEST: policy router (conditional edge)
# ══════════════════════════════════════════════════════════════════════════

class TestPolicyRouter:
    def _state(self, decision: str) -> dict:
        return {"policy_decision": decision}

    def test_allow_routes_to_execute_tool(self):
        from agent.graph import _policy_router
        assert _policy_router(self._state("ALLOW")) == "execute_tool"

    def test_block_routes_to_log_run(self):
        from agent.graph import _policy_router
        assert _policy_router(self._state("BLOCK")) == "log_run"

    def test_unknown_decision_routes_to_log_run(self):
        """Unknown decisions must route safely to log_run, not execute_tool."""
        from agent.graph import _policy_router
        assert _policy_router(self._state("UNKNOWN")) == "log_run"


# ══════════════════════════════════════════════════════════════════════════
# TEST: execute_tool node
# ══════════════════════════════════════════════════════════════════════════

class TestExecuteToolNode:
    def _make_state(self, tool_name: str, tool_args: dict) -> dict:
        return {
            "event_id": "abc",
            "event_type": "SUSTAINED_ATTENTION_DROP",
            "session_id": "sess001",
            "user_id": "user001",
            "event_data": {},
            "context_snapshot": {
                "currentState": {"attention": 0.35}
            },
            "tool_proposal": {"tool": tool_name, "args": tool_args},
            "policy_decision": "ALLOW",
            "policy_reason": None,
            "tool_result": "",
            "intervention_id": None,
            "error_detail": None,
        }

    @pytest.mark.asyncio
    async def test_suggest_break_success(self):
        from agent.graph import node_execute_tool

        with (
            patch("agent.tools.get_database", new_callable=AsyncMock),
            patch("agent.tools.get_redis_client", new_callable=AsyncMock, return_value=AsyncMock(setex=AsyncMock())),
            patch("agent.tools.record_intervention", new_callable=AsyncMock),
            patch(
                "agent.tools.connection_manager.send_to_session",
                new_callable=AsyncMock,
                return_value=True,
            ),
        ):
            result = await node_execute_tool(
                self._make_state(
                    "suggest_break",
                    {"break_type": "SHORT_WALK", "duration_minutes": 5, "reason": "low attention"},
                )
            )

        assert result["tool_result"] == "SUCCESS"
        assert result["intervention_id"] is not None

    @pytest.mark.asyncio
    async def test_suggest_break_ws_offline(self):
        """If WebSocket is not connected, result is WS_OFFLINE (not ERROR)."""
        from agent.graph import node_execute_tool

        with (
            patch("agent.tools.get_database", new_callable=AsyncMock),
            patch("agent.tools.get_redis_client", new_callable=AsyncMock, return_value=AsyncMock(setex=AsyncMock())),
            patch("agent.tools.record_intervention", new_callable=AsyncMock),
            patch(
                "agent.tools.connection_manager.send_to_session",
                new_callable=AsyncMock,
                return_value=False,
            ),
        ):
            result = await node_execute_tool(
                self._make_state(
                    "suggest_break",
                    {"break_type": "SHORT_WALK", "duration_minutes": 5, "reason": "test"},
                )
            )

        assert result["tool_result"] == "WS_OFFLINE"
        assert result["intervention_id"] is not None

    @pytest.mark.asyncio
    async def test_no_action_skipped(self):
        from agent.graph import node_execute_tool
        with patch("agent.tools.get_database", new_callable=AsyncMock):
            result = await node_execute_tool(
                self._make_state("no_action", {"reason": "user recovering"})
            )
        assert result["tool_result"] == "SKIPPED"
        assert result["intervention_id"] is None

    @pytest.mark.asyncio
    async def test_send_notification_success(self):
        from agent.graph import node_execute_tool

        with (
            patch("agent.tools.get_database", new_callable=AsyncMock),
            patch("agent.tools.get_redis_client", new_callable=AsyncMock, return_value=AsyncMock(setex=AsyncMock())),
            patch("agent.tools.record_intervention", new_callable=AsyncMock),
            patch(
                "agent.tools.connection_manager.send_to_session",
                new_callable=AsyncMock,
                return_value=True,
            ),
        ):
            result = await node_execute_tool(
                self._make_state("send_notification", {"reason": "nudge"})
            )

        assert result["tool_result"] == "SUCCESS"

    @pytest.mark.asyncio
    async def test_unknown_tool_returns_error(self):
        from agent.graph import node_execute_tool
        result = await node_execute_tool(
            self._make_state("hallucinated_tool", {})
        )
        assert result["tool_result"] == "ERROR"