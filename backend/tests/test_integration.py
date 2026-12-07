"""
tests/test_integration.py
--------------------------
End-to-end integration tests for the complete agent pipeline.

NOTE: Uses contextlib.ExitStack for multi-patch context managers —
required for Python 3.11 compatibility (the `with (*patches, ...):`
syntax only works in Python 3.12+).
"""

import json
import pytest
from contextlib import ExitStack
from unittest.mock import AsyncMock, MagicMock, patch
from datetime import datetime, timezone, timedelta
from bson import ObjectId


# ── Helpers ───────────────────────────────────────────────────────────────────

def _make_event_doc(
    event_type: str = "SUSTAINED_ATTENTION_DROP",
    session_id: str = "507f1f77bcf86cd799439011",
    user_id: str = "507f1f77bcf86cd799439012",
    extra_data: dict | None = None,
) -> dict:
    return {
        "_id": ObjectId(),
        "type": event_type,
        "sessionId": session_id,
        "userId": ObjectId(user_id),
        "timestamp": datetime.now(timezone.utc),
        "severity": "HIGH",
        "data": {"attention": 0.32, "duration": 180, "fatigue": 0.75, **(extra_data or {})},
        "agentProcessed": False,
    }


def _make_llm_response(tool_name: str, args: dict):
    response = MagicMock()
    response.tool_calls = [{"name": tool_name, "args": args}]
    return response


def _build_mock_db(
    session_doc: dict | None = None,
    preferences_doc: dict | None = None,
    recent_interventions: list | None = None,
    total_sessions: int = 3,
):
    mock_db = MagicMock()

    mock_db.sessions.find_one = AsyncMock(return_value=session_doc or {
        "_id": ObjectId("507f1f77bcf86cd799439011"),
        "startTime": datetime.now(timezone.utc) - timedelta(minutes=52),
        "mode": "DEEP_WORK",
        "taskType": "CODING",
        "totalInterventions": 0,
        "acceptedInterventions": 0,
        "status": "ACTIVE",
    })

    mock_db.preferences.find_one = AsyncMock(return_value=preferences_doc or {
        "notificationEnabled": True,
        "preferredIntervention": "SHORT_WALK",
        "preferredBreakDuration": 5,
        "personalizationEnabled": True,
    })

    interventions = recent_interventions or []

    async def _async_iter(items):
        for item in items:
            yield item

    mock_cursor = MagicMock()
    mock_cursor.__aiter__ = lambda self: _async_iter(interventions)
    mock_db.interventions.find = MagicMock(return_value=mock_cursor)
    mock_db.interventions.count_documents = AsyncMock(return_value=0)
    mock_db.sessions.count_documents = AsyncMock(return_value=total_sessions)
    mock_db.agent_logs.insert_one = AsyncMock(return_value=MagicMock(inserted_id=ObjectId()))
    mock_db.events.update_one = AsyncMock(return_value=MagicMock())

    return mock_db


def _build_mock_redis(live_state: dict | None = None):
    state = live_state or {
        "attention": 0.32,
        "fatigue": 0.75,
        "distraction": 0.60,
        "cognitiveLoad": 0.55,
        "attentionTrend": "DECLINING",
        "lowAttentionDuration": 180,
    }
    mock_redis = AsyncMock()
    mock_redis.get = AsyncMock(return_value=json.dumps(state))
    return mock_redis


def _enter_std_patches(stack: ExitStack, mock_db, mock_redis, mock_llm):
    """
    Enter the four standard patches into an ExitStack.
    Uses new=AsyncMock(return_value=X) so that awaiting the function
    returns X directly — no double-await wrapping.
    """
    stack.enter_context(patch("agent.context.get_database",    new=AsyncMock(return_value=mock_db)))
    stack.enter_context(patch("agent.context.get_redis_client", new=AsyncMock(return_value=mock_redis)))
    stack.enter_context(
        patch(
            "agent.tools.get_redis_client",
            new_callable=AsyncMock,
            return_value=AsyncMock(setex=AsyncMock()),
        )
    )
    stack.enter_context(patch("agent.graph.get_database",       new=AsyncMock(return_value=mock_db)))
    stack.enter_context(patch("agent.graph.get_llm",            return_value=mock_llm))


# ══════════════════════════════════════════════════════════════════════════
# SCENARIO A — Happy path
# ══════════════════════════════════════════════════════════════════════════

class TestScenarioA_HappyPath:

    @pytest.mark.asyncio
    async def test_full_pipeline_suggest_break(self):
        from agent.graph import run_agent

        mock_db = _build_mock_db()
        mock_redis = _build_mock_redis()
        mock_llm = MagicMock()
        mock_llm.bind_tools = MagicMock(return_value=mock_llm)
        mock_llm.ainvoke = AsyncMock(return_value=_make_llm_response(
            "suggest_break",
            {"break_type": "SHORT_WALK", "duration_minutes": 5, "reason": "Low attention"},
        ))

        mock_record = AsyncMock()
        mock_ws = AsyncMock(return_value=True)

        with ExitStack() as stack:
            _enter_std_patches(stack, mock_db, mock_redis, mock_llm)
            stack.enter_context(patch("agent.tools.record_intervention", mock_record))
            stack.enter_context(patch("agent.tools.connection_manager.send_to_session", mock_ws))
            final_state = await run_agent(_make_event_doc())

        assert final_state["tool_proposal"]["tool"] == "suggest_break"
        assert final_state["policy_decision"] == "ALLOW"
        assert final_state["tool_result"] == "SUCCESS"
        assert final_state["intervention_id"] is not None
        mock_llm.ainvoke.assert_called_once()
        mock_ws.assert_called_once()
        mock_db.agent_logs.insert_one.assert_called_once()
        mock_db.events.update_one.assert_called()

    @pytest.mark.asyncio
    async def test_intervention_id_is_uuid(self):
        import re
        from agent.graph import run_agent

        mock_db = _build_mock_db()
        mock_redis = _build_mock_redis()
        mock_llm = MagicMock()
        mock_llm.bind_tools = MagicMock(return_value=mock_llm)
        mock_llm.ainvoke = AsyncMock(return_value=_make_llm_response(
            "suggest_break",
            {"break_type": "BREATHING", "duration_minutes": 3, "reason": "High fatigue"},
        ))

        UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

        with ExitStack() as stack:
            _enter_std_patches(stack, mock_db, mock_redis, mock_llm)
            stack.enter_context(patch("agent.tools.record_intervention", new_callable=AsyncMock))
            stack.enter_context(patch("agent.tools.connection_manager.send_to_session",
                                      new_callable=AsyncMock, return_value=True))
            final_state = await run_agent(_make_event_doc())

        assert UUID.match(final_state["intervention_id"])


# ══════════════════════════════════════════════════════════════════════════
# SCENARIO B — Policy block
# ══════════════════════════════════════════════════════════════════════════

class TestScenarioB_PolicyBlock:

    @pytest.mark.asyncio
    async def test_cooldown_blocks_intervention(self):
        from agent.graph import run_agent

        recent = [{"sentAt": (datetime.now(timezone.utc) - timedelta(minutes=2)).isoformat(),
                   "response": "ACCEPTED"}]
        mock_db = _build_mock_db(recent_interventions=recent)
        mock_redis = _build_mock_redis()
        mock_redis.exists = AsyncMock(return_value=1)
        mock_llm = MagicMock()
        mock_llm.bind_tools = MagicMock(return_value=mock_llm)
        mock_llm.ainvoke = AsyncMock(return_value=_make_llm_response(
            "suggest_break",
            {"break_type": "SHORT_WALK", "duration_minutes": 5, "reason": "low attention"},
        ))
        mock_ws = AsyncMock(return_value=True)

        with ExitStack() as stack:
            _enter_std_patches(stack, mock_db, mock_redis, mock_llm)
            stack.enter_context(patch("agent.policies.get_redis_client",
                                      new=AsyncMock(return_value=mock_redis)))
            stack.enter_context(patch("agent.tools.record_intervention", new_callable=AsyncMock))
            stack.enter_context(patch("agent.tools.connection_manager.send_to_session", mock_ws))
            final_state = await run_agent(_make_event_doc())

        assert final_state["policy_decision"] == "BLOCK"
        assert "cooldown" in final_state["policy_reason"].lower()
        assert final_state["tool_result"] == ""
        mock_ws.assert_not_called()
        mock_db.agent_logs.insert_one.assert_called_once()

    @pytest.mark.asyncio
    async def test_notifications_disabled_blocks(self):
        from agent.graph import run_agent

        prefs = {"notificationsEnabled": False, "preferredIntervention": "SHORT_WALK",
                 "preferredBreakDuration": 5, "personalizationEnabled": True}
        mock_db = _build_mock_db(preferences_doc=prefs)
        mock_redis = _build_mock_redis()
        mock_llm = MagicMock()
        mock_llm.bind_tools = MagicMock(return_value=mock_llm)
        mock_llm.ainvoke = AsyncMock(return_value=_make_llm_response(
            "suggest_break",
            {"break_type": "SHORT_WALK", "duration_minutes": 5, "reason": "test"},
        ))

        with ExitStack() as stack:
            _enter_std_patches(stack, mock_db, mock_redis, mock_llm)
            stack.enter_context(patch("agent.tools.record_intervention", new_callable=AsyncMock))
            stack.enter_context(patch("agent.tools.connection_manager.send_to_session",
                                      new_callable=AsyncMock))
            final_state = await run_agent(_make_event_doc())

        assert final_state["policy_decision"] == "BLOCK"
        assert "disabled" in final_state["policy_reason"].lower()


# ══════════════════════════════════════════════════════════════════════════
# SCENARIO C — Downgrade
# ══════════════════════════════════════════════════════════════════════════

class TestScenarioC_Downgrade:

    @pytest.mark.asyncio
    async def test_suggest_break_downgraded_to_notification(self):
        from agent.graph import run_agent
        from agent.policies import COOLDOWN_SECONDS, DISMISSAL_DOWNGRADE_THRESHOLD

        dismissed = [
            {"sentAt": (datetime.now(timezone.utc) - timedelta(
                minutes=COOLDOWN_SECONDS + 1 + i * 15)).isoformat(),
             "response": "DISMISSED"}
            for i in range(DISMISSAL_DOWNGRADE_THRESHOLD)
        ]
        mock_db = _build_mock_db(recent_interventions=dismissed)
        mock_redis = _build_mock_redis()
        mock_llm = MagicMock()
        mock_llm.bind_tools = MagicMock(return_value=mock_llm)
        mock_llm.ainvoke = AsyncMock(return_value=_make_llm_response(
            "suggest_break",
            {"break_type": "SHORT_WALK", "duration_minutes": 5, "reason": "low attention"},
        ))

        ws_messages = []

        async def capture_ws(session_id, message):
            ws_messages.append(message)
            return True

        with ExitStack() as stack:
            _enter_std_patches(stack, mock_db, mock_redis, mock_llm)
            stack.enter_context(patch("agent.tools.record_intervention", new_callable=AsyncMock))
            stack.enter_context(patch("agent.tools.connection_manager.send_to_session",
                                      side_effect=capture_ws))
            final_state = await run_agent(_make_event_doc())

        assert final_state["policy_decision"] == "ALLOW"
        assert final_state["tool_proposal"]["tool"] == "send_notification"
        assert final_state["tool_result"] == "SUCCESS"
        assert len(ws_messages) == 1
        assert ws_messages[0]["type"] == "INTERVENTION"


# ══════════════════════════════════════════════════════════════════════════
# SCENARIO D — Recovery
# ══════════════════════════════════════════════════════════════════════════

class TestScenarioD_Recovery:

    @pytest.mark.asyncio
    async def test_recovery_event_produces_no_action(self):
        from agent.graph import run_agent

        mock_db = _build_mock_db()
        mock_redis = _build_mock_redis(live_state={
            "attention": 0.72, "fatigue": 0.30, "distraction": 0.20,
            "attentionTrend": "IMPROVING", "lowAttentionDuration": 0,
        })
        mock_llm = MagicMock()
        mock_llm.bind_tools = MagicMock(return_value=mock_llm)
        mock_llm.ainvoke = AsyncMock(return_value=_make_llm_response(
            "no_action", {"reason": "User is recovering."}
        ))
        mock_ws = AsyncMock(return_value=True)

        with ExitStack() as stack:
            _enter_std_patches(stack, mock_db, mock_redis, mock_llm)
            stack.enter_context(patch("agent.tools.record_intervention", new_callable=AsyncMock))
            stack.enter_context(patch("agent.tools.connection_manager.send_to_session", mock_ws))
            final_state = await run_agent(_make_event_doc("RECOVERY_DETECTED"))

        assert final_state["tool_proposal"]["tool"] == "no_action"
        assert final_state["tool_result"] == "SKIPPED"
        assert final_state["intervention_id"] is None
        mock_ws.assert_not_called()


# ══════════════════════════════════════════════════════════════════════════
# SCENARIO E — LLM failure
# ══════════════════════════════════════════════════════════════════════════

class TestScenarioE_LLMFailure:

    @pytest.mark.asyncio
    async def test_llm_timeout_fallback_to_no_action(self):
        from agent.graph import run_agent

        mock_db = _build_mock_db()
        mock_redis = _build_mock_redis()
        mock_llm = MagicMock()
        mock_llm.bind_tools = MagicMock(return_value=mock_llm)
        mock_llm.ainvoke = AsyncMock(side_effect=Exception("API timeout after 30s"))

        with ExitStack() as stack:
            _enter_std_patches(stack, mock_db, mock_redis, mock_llm)
            stack.enter_context(patch("agent.tools.connection_manager.send_to_session",
                                      new_callable=AsyncMock))
            final_state = await run_agent(_make_event_doc())

        assert final_state["tool_proposal"]["tool"] == "no_action"
        assert final_state["tool_result"] == "SKIPPED"
        mock_db.events.update_one.assert_called()

    @pytest.mark.asyncio
    async def test_mongo_log_failure_does_not_crash(self):
        from agent.graph import run_agent

        mock_db = _build_mock_db()
        mock_db.agent_logs.insert_one = AsyncMock(side_effect=Exception("Mongo write failed"))
        mock_redis = _build_mock_redis()
        mock_llm = MagicMock()
        mock_llm.bind_tools = MagicMock(return_value=mock_llm)
        mock_llm.ainvoke = AsyncMock(return_value=_make_llm_response(
            "no_action", {"reason": "test"}
        ))

        with ExitStack() as stack:
            _enter_std_patches(stack, mock_db, mock_redis, mock_llm)
            final_state = await run_agent(_make_event_doc())

        assert final_state is not None


# ══════════════════════════════════════════════════════════════════════════
# SCENARIO F — Poller
# ══════════════════════════════════════════════════════════════════════════

class TestScenarioF_Poller:

    def _make_poller_db(self, events: list):
        mock_db = MagicMock()
        mock_cursor = MagicMock()
        mock_cursor.to_list = AsyncMock(return_value=events)
        mock_db.events.find = MagicMock(return_value=mock_cursor)
        mock_db.events.update_one = AsyncMock()
        return mock_db

    @pytest.mark.asyncio
    async def test_processes_all_unprocessed_events(self):
        from agent.poller import _poll_once

        events = [_make_event_doc() for _ in range(3)]
        mock_db = self._make_poller_db(events)
        calls = []

        async def fake_run_agent(event_doc):
            calls.append(event_doc["_id"])
            return {}

        with ExitStack() as stack:
            stack.enter_context(patch("agent.poller.get_database",
                                      new=AsyncMock(return_value=mock_db)))
            stack.enter_context(patch("agent.poller.run_agent", side_effect=fake_run_agent))
            await _poll_once()

        assert len(calls) == 3

    @pytest.mark.asyncio
    async def test_continues_after_one_event_fails(self):
        from agent.poller import _poll_once

        events = [_make_event_doc() for _ in range(3)]
        mock_db = self._make_poller_db(events)
        count = 0

        async def fake_run_agent(event_doc):
            nonlocal count
            count += 1
            if count == 1:
                raise Exception("Simulated failure")
            return {}

        with ExitStack() as stack:
            stack.enter_context(patch("agent.poller.get_database",
                                      new=AsyncMock(return_value=mock_db)))
            stack.enter_context(patch("agent.poller.run_agent", side_effect=fake_run_agent))
            await _poll_once()

        assert count == 3

    @pytest.mark.asyncio
    async def test_does_nothing_when_no_events(self):
        from agent.poller import _poll_once

        mock_db = self._make_poller_db([])
        run_agent_mock = AsyncMock()

        with ExitStack() as stack:
            stack.enter_context(patch("agent.poller.get_database",
                                      new=AsyncMock(return_value=mock_db)))
            stack.enter_context(patch("agent.poller.run_agent", run_agent_mock))
            await _poll_once()

        run_agent_mock.assert_not_called()


# ══════════════════════════════════════════════════════════════════════════
# SCENARIO G — WS offline
# ══════════════════════════════════════════════════════════════════════════

class TestScenarioG_WSOffline:

    @pytest.mark.asyncio
    async def test_intervention_recorded_even_when_ws_offline(self):
        from agent.graph import run_agent

        mock_db = _build_mock_db()
        mock_redis = _build_mock_redis()
        mock_llm = MagicMock()
        mock_llm.bind_tools = MagicMock(return_value=mock_llm)
        mock_llm.ainvoke = AsyncMock(return_value=_make_llm_response(
            "suggest_break",
            {"break_type": "COFFEE_BREAK", "duration_minutes": 10, "reason": "High fatigue"},
        ))
        mock_record = AsyncMock()

        with ExitStack() as stack:
            _enter_std_patches(stack, mock_db, mock_redis, mock_llm)
            stack.enter_context(patch("agent.tools.record_intervention", mock_record))
            stack.enter_context(patch("agent.tools.connection_manager.send_to_session",
                                      new_callable=AsyncMock, return_value=False))
            final_state = await run_agent(_make_event_doc())

        assert final_state["tool_result"] == "WS_OFFLINE"
        assert final_state["intervention_id"] is not None
        mock_record.assert_called_once()


# ══════════════════════════════════════════════════════════════════════════
# SCENARIO H — State flow completeness
# ══════════════════════════════════════════════════════════════════════════

class TestScenarioH_StateFlow:

    @pytest.mark.asyncio
    async def test_all_state_fields_populated(self):
        from agent.graph import run_agent

        mock_db = _build_mock_db()
        mock_redis = _build_mock_redis()
        mock_llm = MagicMock()
        mock_llm.bind_tools = MagicMock(return_value=mock_llm)
        mock_llm.ainvoke = AsyncMock(return_value=_make_llm_response(
            "suggest_break",
            {"break_type": "SHORT_WALK", "duration_minutes": 5, "reason": "test"},
        ))

        with ExitStack() as stack:
            _enter_std_patches(stack, mock_db, mock_redis, mock_llm)
            stack.enter_context(patch("agent.tools.record_intervention", new_callable=AsyncMock))
            stack.enter_context(patch("agent.tools.connection_manager.send_to_session",
                                      new_callable=AsyncMock, return_value=True))
            s = await run_agent(_make_event_doc())

        assert s["event_id"] != ""
        assert s["event_type"] == "SUSTAINED_ATTENTION_DROP"
        assert s["session_id"] != ""
        assert s["user_id"] != ""
        assert isinstance(s["context_snapshot"], dict)
        assert isinstance(s["tool_proposal"], dict)
        assert s["policy_decision"] in ("ALLOW", "BLOCK")
        assert s["tool_result"] in ("SUCCESS", "SKIPPED", "ERROR", "WS_OFFLINE", "")