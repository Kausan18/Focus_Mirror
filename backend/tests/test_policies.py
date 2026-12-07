import pytest, uuid
from agent.policies import (
    check_policy,
    COOLDOWN_SECONDS,
    SESSION_INTERVENTION_CAP,
    DISMISSAL_DOWNGRADE_THRESHOLD,
)


@pytest.mark.asyncio
async def test_no_action_always_allowed_even_when_other_checks_would_block():
    result = await check_policy({
        "sessionId": uuid.uuid4().hex,
        "toolName": "no_action",
        "context": {
            "preferences": {"notificationsEnabled": False},
            "session": {
                "totalInterventions": SESSION_INTERVENTION_CAP,
                "consecutiveDismissals": DISMISSAL_DOWNGRADE_THRESHOLD,
            },
        },
    })
    assert result["policyDecision"] == "ALLOW"


@pytest.mark.asyncio
async def test_notifications_disabled_blocks_tools():
    for tool_name in ("suggest_break", "send_notification"):
        result = await check_policy({
            "sessionId": uuid.uuid4().hex,
            "toolName": tool_name,
            "context": {
                "preferences": {"notificationsEnabled": False},
                "session": {"totalInterventions": 0, "consecutiveDismissals": 0},
            },
        })
        assert result["policyDecision"] == "BLOCK"
        assert "disabled" in result["policyReason"].lower()


@pytest.mark.asyncio
async def test_session_intervention_cap_blocks_at_or_above_cap():
    for total_interventions in (
        SESSION_INTERVENTION_CAP,
        SESSION_INTERVENTION_CAP + 1,
    ):
        result = await check_policy({
            "sessionId": uuid.uuid4().hex,
            "toolName": "suggest_break",
            "context": {
                "preferences": {"notificationsEnabled": True},
                "session": {
                    "totalInterventions": total_interventions,
                    "consecutiveDismissals": 0,
                },
            },
        })
        assert result["policyDecision"] == "BLOCK"
        assert str(SESSION_INTERVENTION_CAP) in result["policyReason"]


@pytest.mark.asyncio
async def test_below_session_intervention_cap_allows_tool():
    for total_interventions in (0, SESSION_INTERVENTION_CAP - 1):
        result = await check_policy({
            "sessionId": uuid.uuid4().hex,
            "toolName": "send_notification",
            "context": {
                "preferences": {"notificationsEnabled": True},
                "session": {
                    "totalInterventions": total_interventions,
                    "consecutiveDismissals": 0,
                },
            },
        })
        assert result["policyDecision"] == "ALLOW"


@pytest.mark.asyncio
async def test_notifications_disabled_blocks_before_session_cap():
    result = await check_policy({
        "sessionId": uuid.uuid4().hex,
        "toolName": "suggest_break",
        "context": {
            "preferences": {"notificationsEnabled": False},
            "session": {
                "totalInterventions": SESSION_INTERVENTION_CAP,
                "consecutiveDismissals": 0,
            },
        },
    })
    assert result["policyDecision"] == "BLOCK"
    assert "disabled" in result["policyReason"].lower()


@pytest.mark.asyncio
async def test_dismissal_threshold_downgrades_suggest_break():
    result = await check_policy({
        "sessionId": uuid.uuid4().hex,
        "toolName": "suggest_break",
        "context": {
            "preferences": {"notificationsEnabled": True},
            "session": {
                "totalInterventions": 0,
                "consecutiveDismissals": DISMISSAL_DOWNGRADE_THRESHOLD,
            },
        },
    })
    assert result["policyDecision"] == "ALLOW"
    assert result["toolName"] == "send_notification"


@pytest.mark.asyncio
async def test_below_dismissal_threshold_does_not_downgrade():
    result = await check_policy({
        "sessionId": uuid.uuid4().hex,
        "toolName": "suggest_break",
        "context": {
            "preferences": {"notificationsEnabled": True},
            "session": {
                "totalInterventions": 0,
                "consecutiveDismissals": DISMISSAL_DOWNGRADE_THRESHOLD - 1,
            },
        },
    })
    assert result["policyDecision"] == "ALLOW"
    assert result.get("toolName", "suggest_break") == "suggest_break"


@pytest.mark.asyncio
async def test_send_notification_is_not_downgraded_after_dismissals():
    result = await check_policy({
        "sessionId": uuid.uuid4().hex,
        "toolName": "send_notification",
        "context": {
            "preferences": {"notificationsEnabled": True},
            "session": {
                "totalInterventions": 0,
                "consecutiveDismissals": DISMISSAL_DOWNGRADE_THRESHOLD,
            },
        },
    })
    assert result["policyDecision"] == "ALLOW"
    assert result.get("toolName", "send_notification") == "send_notification"


@pytest.mark.asyncio
async def test_no_redis_cooldown_key_allows_tool():
    result = await check_policy({
        "sessionId": uuid.uuid4().hex,
        "toolName": "suggest_break",
        "context": {
            "preferences": {"notificationsEnabled": True},
            "session": {"totalInterventions": 0, "consecutiveDismissals": 0},
        },
    })
    assert COOLDOWN_SECONDS == 600
    assert result["policyDecision"] == "ALLOW"
