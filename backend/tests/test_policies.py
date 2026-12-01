"""
tests/test_policies.py
----------------------
Unit tests for the policy / guardrail layer.

check_policy() is a pure Python function — no database, no network, no mocking needed.
These tests run instantly and cover every policy branch.

Run with:
  pytest tests/test_policies.py -v
"""

import pytest
from datetime import datetime, timezone, timedelta
from agent.policies import (
    check_policy,
    COOLDOWN_MINUTES,
    MAX_CONSECUTIVE_DISMISSALS,
    MAX_SESSION_INTERVENTIONS,
)


# ── Helpers ──────────────────────────────────────────────────────────────────

def _ts(minutes_ago: int) -> str:
    """Return an ISO timestamp N minutes in the past."""
    t = datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)
    return t.isoformat()


def _base_context(
    notification_enabled: bool = True,
    total_interventions: int = 0,
    recent_interventions: list | None = None,
) -> dict:
    return {
        "preferences": {
            "notificationEnabled": notification_enabled,
            "preferredIntervention": "SHORT_WALK",
            "preferredBreakDuration": 5,
        },
        "session": {
            "totalInterventions": total_interventions,
        },
        "recentInterventions": recent_interventions or [],
    }


# ═══════════════════════════════════════════════════════════════════════════
# TEST: no_action always passes
# ═══════════════════════════════════════════════════════════════════════════

class TestNoAction:
    def test_no_action_always_allow(self):
        """no_action must always pass — even if every other policy would block."""
        ctx = _base_context(
            notification_enabled=False,   # would block other tools
            total_interventions=999,      # would block other tools
        )
        decision, reason, args = check_policy("no_action", {"reason": "test"}, ctx)
        assert decision == "ALLOW"
        assert reason is None

    def test_no_action_during_cooldown(self):
        """no_action passes even when cooldown is active."""
        ctx = _base_context(
            recent_interventions=[{"sentAt": _ts(2), "response": "ACCEPTED"}]
        )
        decision, reason, args = check_policy("no_action", {"reason": "test"}, ctx)
        assert decision == "ALLOW"


# ═══════════════════════════════════════════════════════════════════════════
# TEST: notifications disabled
# ═══════════════════════════════════════════════════════════════════════════

class TestNotificationsDisabled:
    def test_suggest_break_blocked_when_notifications_off(self):
        ctx = _base_context(notification_enabled=False)
        decision, reason, args = check_policy("suggest_break", {"break_type": "SHORT_WALK"}, ctx)
        assert decision == "BLOCK"
        assert "disabled" in reason.lower()

    def test_send_notification_blocked_when_notifications_off(self):
        ctx = _base_context(notification_enabled=False)
        decision, reason, args = check_policy("send_notification", {"reason": "test"}, ctx)
        assert decision == "BLOCK"
        assert "disabled" in reason.lower()


# ═══════════════════════════════════════════════════════════════════════════
# TEST: session intervention cap
# ═══════════════════════════════════════════════════════════════════════════

class TestSessionCap:
    def test_blocked_at_cap(self):
        ctx = _base_context(total_interventions=MAX_SESSION_INTERVENTIONS)
        decision, reason, args = check_policy("suggest_break", {}, ctx)
        assert decision == "BLOCK"
        assert str(MAX_SESSION_INTERVENTIONS) in reason

    def test_allowed_just_below_cap(self):
        ctx = _base_context(total_interventions=MAX_SESSION_INTERVENTIONS - 1)
        decision, reason, args = check_policy("send_notification", {"reason": "test"}, ctx)
        assert decision == "ALLOW"

    def test_allowed_at_zero(self):
        ctx = _base_context(total_interventions=0)
        decision, reason, args = check_policy("send_notification", {"reason": "test"}, ctx)
        assert decision == "ALLOW"


# ═══════════════════════════════════════════════════════════════════════════
# TEST: cooldown
# ═══════════════════════════════════════════════════════════════════════════

class TestCooldown:
    def test_blocked_within_cooldown(self):
        """Intervention sent 2 minutes ago — still in cooldown."""
        ctx = _base_context(
            recent_interventions=[{"sentAt": _ts(2), "response": "ACCEPTED"}]
        )
        decision, reason, args = check_policy("suggest_break", {}, ctx)
        assert decision == "BLOCK"
        assert "cooldown" in reason.lower()

    def test_allowed_after_cooldown(self):
        """Intervention sent COOLDOWN_MINUTES + 1 minutes ago — cooldown cleared."""
        ctx = _base_context(
            recent_interventions=[{"sentAt": _ts(COOLDOWN_MINUTES + 1), "response": "ACCEPTED"}]
        )
        decision, reason, args = check_policy("suggest_break", {"break_type": "SHORT_WALK", "duration_minutes": 5, "reason": "test"}, ctx)
        assert decision == "ALLOW"

    def test_allowed_with_no_recent_interventions(self):
        ctx = _base_context(recent_interventions=[])
        decision, reason, args = check_policy("suggest_break", {"break_type": "SHORT_WALK", "duration_minutes": 5, "reason": "test"}, ctx)
        assert decision == "ALLOW"

    def test_malformed_sentAt_does_not_crash(self):
        """Bad timestamp must not crash the policy — just skip the cooldown check."""
        ctx = _base_context(
            recent_interventions=[{"sentAt": "not-a-date", "response": "ACCEPTED"}]
        )
        # Should not raise — decision may be ALLOW or BLOCK but must not throw
        decision, reason, args = check_policy("suggest_break", {"break_type": "SHORT_WALK", "duration_minutes": 5, "reason": "test"}, ctx)
        assert decision in ("ALLOW", "BLOCK")

    def test_missing_sentAt_does_not_crash(self):
        ctx = _base_context(
            recent_interventions=[{"response": "ACCEPTED"}]  # no sentAt key
        )
        decision, reason, args = check_policy("suggest_break", {"break_type": "SHORT_WALK", "duration_minutes": 5, "reason": "test"}, ctx)
        assert decision in ("ALLOW", "BLOCK")


# ═══════════════════════════════════════════════════════════════════════════
# TEST: consecutive dismissal downgrade
# ═══════════════════════════════════════════════════════════════════════════

class TestDismissalDowngrade:
    def _dismissed_interventions(self, n: int) -> list:
        """Generate N dismissed interventions outside cooldown."""
        return [
            {"sentAt": _ts(COOLDOWN_MINUTES + 1 + i * 15), "response": "DISMISSED"}
            for i in range(n)
        ]

    def test_downgrade_after_max_consecutive_dismissals(self):
        """After MAX_CONSECUTIVE_DISMISSALS dismissals, suggest_break → send_notification."""
        ctx = _base_context(
            recent_interventions=self._dismissed_interventions(MAX_CONSECUTIVE_DISMISSALS)
        )
        decision, reason, args = check_policy(
            "suggest_break",
            {"break_type": "SHORT_WALK", "duration_minutes": 5, "reason": "low attention"},
            ctx,
        )
        assert decision == "ALLOW"
        assert args.get("__downgraded_to__") == "send_notification"

    def test_no_downgrade_below_threshold(self):
        """Below the dismissal threshold — no downgrade."""
        ctx = _base_context(
            recent_interventions=self._dismissed_interventions(MAX_CONSECUTIVE_DISMISSALS - 1)
        )
        decision, reason, args = check_policy(
            "suggest_break",
            {"break_type": "SHORT_WALK", "duration_minutes": 5, "reason": "low attention"},
            ctx,
        )
        assert decision == "ALLOW"
        assert "__downgraded_to__" not in args

    def test_no_downgrade_if_last_was_accepted(self):
        """Even if previous ones were dismissed, an accepted one resets the streak."""
        interventions = self._dismissed_interventions(MAX_CONSECUTIVE_DISMISSALS - 1)
        # The most recent one was accepted
        interventions.insert(0, {"sentAt": _ts(COOLDOWN_MINUTES + 1), "response": "ACCEPTED"})
        ctx = _base_context(recent_interventions=interventions)
        decision, reason, args = check_policy(
            "suggest_break",
            {"break_type": "SHORT_WALK", "duration_minutes": 5, "reason": "low attention"},
            ctx,
        )
        assert "__downgraded_to__" not in args

    def test_send_notification_not_downgraded(self):
        """Downgrade logic only applies to suggest_break, not to send_notification."""
        ctx = _base_context(
            recent_interventions=self._dismissed_interventions(MAX_CONSECUTIVE_DISMISSALS)
        )
        decision, reason, args = check_policy(
            "send_notification",
            {"reason": "nudge"},
            ctx,
        )
        assert decision == "ALLOW"
        assert "__downgraded_to__" not in args


# ═══════════════════════════════════════════════════════════════════════════
# TEST: policy priority ordering
# ═══════════════════════════════════════════════════════════════════════════

class TestPolicyOrdering:
    def test_notification_disabled_takes_priority_over_cooldown(self):
        """
        If notifications are off AND cooldown is active, the block reason should
        mention 'disabled' (notifications check comes before cooldown in the code).
        """
        ctx = _base_context(
            notification_enabled=False,
            recent_interventions=[{"sentAt": _ts(1), "response": "ACCEPTED"}],
        )
        decision, reason, args = check_policy("suggest_break", {}, ctx)
        assert decision == "BLOCK"
        assert "disabled" in reason.lower()

    def test_cap_takes_priority_after_notification_check(self):
        """Session cap check comes after notification check."""
        ctx = _base_context(
            notification_enabled=True,
            total_interventions=MAX_SESSION_INTERVENTIONS,
        )
        decision, reason, args = check_policy("suggest_break", {}, ctx)
        assert decision == "BLOCK"
        assert str(MAX_SESSION_INTERVENTIONS) in reason