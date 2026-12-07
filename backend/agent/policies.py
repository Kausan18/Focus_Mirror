import logging
from database.redis import get_redis_client

logger = logging.getLogger(__name__)

COOLDOWN_SECONDS = 600          # 10 minutes between interventions
SESSION_INTERVENTION_CAP = 8    # max interventions per session
DISMISSAL_DOWNGRADE_THRESHOLD = 3  # consecutive dismissals before downgrade


async def check_policy(state: dict) -> dict:
    """
    Deterministic guardrail layer — runs between LLM reasoning and tool execution.
    Returns the state dict with 'policyDecision' set to ALLOW or BLOCK,
    and optionally 'policyReason' and a modified 'toolName' (for downgrades).
    """
    session_id  = state.get("sessionId")
    tool_name   = state.get("toolName", "no_action")
    context     = state.get("context", {})
    preferences = context.get("preferences", {})
    session_ctx = context.get("session", {})

    # no_action is always allowed — nothing to guard
    if tool_name == "no_action":
        return {**state, "policyDecision": "ALLOW"}

    # ── Check 1: notifications disabled by user preference ────────────────────
    if not preferences.get("notificationsEnabled", True):
        logger.info(f"[policy] BLOCK — notifications disabled for session {session_id}")
        return {
            **state,
            "policyDecision": "BLOCK",
            "policyReason":   "Notifications disabled by user preference",
            "toolName":       "no_action",
        }

    # ── Check 2: Redis cooldown (10-minute block after any intervention) ───────
    try:
        redis = await get_redis_client()
        cooldown_key = f"intervention_cooldown:{session_id}"
        cooldown_active = await redis.exists(cooldown_key)
        if cooldown_active:
            ttl = await redis.ttl(cooldown_key)
            logger.info(f"[policy] BLOCK — cooldown active for session {session_id}, {ttl}s remaining")
            return {
                **state,
                "policyDecision": "BLOCK",
                "policyReason":   f"Intervention cooldown active ({ttl}s remaining)",
                "toolName":       "no_action",
            }
    except Exception as e:
        # Fail open — if Redis is unreachable, don't silently block all interventions
        logger.warning(f"[policy] Redis cooldown check failed ({e}), failing open")

    # ── Check 3: session intervention cap ────────────────────────────────────
    total_interventions = session_ctx.get("totalInterventions", 0)
    if total_interventions >= SESSION_INTERVENTION_CAP:
        logger.info(f"[policy] BLOCK — session cap reached ({total_interventions}) for {session_id}")
        return {
            **state,
            "policyDecision": "BLOCK",
            "policyReason":   f"Session intervention cap reached ({SESSION_INTERVENTION_CAP})",
            "toolName":       "no_action",
        }

    # ── Check 4: consecutive dismissal downgrade ──────────────────────────────
    # If the user has dismissed the last N interventions in a row,
    # downgrade suggest_break → send_notification (lighter touch)
    consecutive_dismissals = session_ctx.get("consecutiveDismissals", 0)
    if (tool_name == "suggest_break"
            and consecutive_dismissals >= DISMISSAL_DOWNGRADE_THRESHOLD):
        logger.info(
            f"[policy] DOWNGRADE suggest_break → send_notification "
            f"({consecutive_dismissals} consecutive dismissals) for {session_id}"
        )
        return {
            **state,
            "policyDecision": "ALLOW",
            "policyReason":   f"Downgraded after {consecutive_dismissals} consecutive dismissals",
            "toolName":       "send_notification",
        }

    # ── All checks passed ─────────────────────────────────────────────────────
    return {**state, "policyDecision": "ALLOW"}