import sys
import os
from pathlib import Path

# ── Load test environment variables FIRST ────────────────────────────────────
# Must happen before any backend module is imported, because database/mongodb.py
# calls get_settings() at module level. Without this, Settings() fails with
# "Field required" for mongo_url, redis_url, jwt_secret.
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("MONGO_DB", "focusmirror_test")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379")
os.environ.setdefault("JWT_SECRET", "test-secret-key-for-testing-only")
os.environ.setdefault("JWT_ALGORITHM", "HS256")
os.environ.setdefault("JWT_EXPIRY_MINUTES", "60")
os.environ.setdefault("LLM_PROVIDER", "anthropic")
os.environ.setdefault("LLM_API_KEY", "test-key")
os.environ.setdefault("LLM_MODEL", "claude-sonnet-4-6")

# ── Add backend/ to sys.path so imports resolve ───────────────────────────────
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


# ── Shared fixtures ───────────────────────────────────────────────────────────

import pytest
from datetime import datetime, timezone, timedelta


@pytest.fixture
def sample_context_snapshot():
    return {
        "currentState": {
            "attention": 0.32,
            "fatigue": 0.75,
            "distraction": 0.60,
            "cognitiveLoad": 0.55,
            "attentionTrend": "DECLINING",
            "lowAttentionDuration": 180,
            "lastIntervention": None,
            "interventionsIgnored": 0,
            "lastUpdated": datetime.now(timezone.utc).isoformat(),
        },
        "session": {
            "durationSeconds": 3120,
            "durationMinutes": 52.0,
            "mode": "DEEP_WORK",
            "taskType": "CODING",
            "totalInterventions": 0,
            "acceptedInterventions": 0,
        },
        "recentInterventions": [],
        "preferences": {
            "notificationEnabled": True,
            "preferredIntervention": "SHORT_WALK",
            "preferredBreakDuration": 5,
            "personalizationEnabled": True,
        },
        "history": {
            "totalSessions": 7,
            "shortWalkAcceptanceRate": 0.78,
            "averageAttentionRecovery": 0.34,
        },
        "event": {
            "type": "SUSTAINED_ATTENTION_DROP",
            "severity": "HIGH",
            "data": {"attention": 0.32, "duration": 180, "fatigue": 0.75},
        },
    }


@pytest.fixture
def sample_agent_state(sample_context_snapshot):
    return {
        "event_id": "507f1f77bcf86cd799439099",
        "event_type": "SUSTAINED_ATTENTION_DROP",
        "session_id": "507f1f77bcf86cd799439011",
        "user_id": "507f1f77bcf86cd799439012",
        "event_data": {"attention": 0.32, "duration": 180, "fatigue": 0.75},
        "context_snapshot": sample_context_snapshot,
        "tool_proposal": {
            "tool": "suggest_break",
            "args": {
                "break_type": "SHORT_WALK",
                "duration_minutes": 5,
                "reason": "Sustained attention decline for 3 minutes.",
            },
        },
        "policy_decision": "ALLOW",
        "policy_reason": None,
        "tool_result": "",
        "intervention_id": None,
        "error_detail": None,
    }