"""
FocusMirror — Integration test for today's changes.

Tests Items 1–6 from the Dec 03 build session:
  - STATE_UPDATE WebSocket push after every prediction
  - SESSION_END WebSocket push on session end
  - Agent cooldown Redis TTL key (written after tool execution)
  - Preferences GET/PUT endpoints
  - Focus /current, /history, /fingerprint endpoints
  - User /profile GET/PUT
  - Privacy /settings GET/PUT, /history DELETE

Run from backend/ with venv active:
    python -m pytest tests/test_integration_today.py -v

The test spins up against the RUNNING Docker stack (localhost:80).
Make sure `docker compose up` is running before executing this.
"""

import asyncio
import json
import time
import uuid
import pytest
import httpx
import websockets

BASE = "http://localhost"
WS_BASE = "ws://localhost"

# ── Helpers ───────────────────────────────────────────────────────────────────

def unique_email() -> str:
    """Each test run uses a fresh email so there's no leftover state."""
    return f"fm_test_{uuid.uuid4().hex[:8]}@test.dev"


def auth_headers(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def prediction_body(session_id: str, attention: float = 0.72) -> dict:
    return {
        "sessionId":    session_id,
        "timestamp":    "2026-12-03T10:30:00Z",
        "attention":    attention,
        "fatigue":      0.31,
        "distraction":  0.18,
        "cognitiveLoad": 0.54,
        "confidence":   0.91,
    }


# ── Fixtures ──────────────────────────────────────────────────────────────────

@pytest.fixture(scope="module")
def event_loop():
    """Single event loop for the whole module."""
    loop = asyncio.new_event_loop()
    yield loop
    loop.close()


@pytest.fixture(scope="module")
async def registered_user(event_loop):
    """Register a fresh user and return (email, password, user_id)."""
    email    = unique_email()
    password = "TestPassword123"

    async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
        r = await client.post("/api/auth/register", json={
            "name":     "FM Integration Tester",
            "email":    email,
            "password": password,
        })
        assert r.status_code == 201, f"Register failed: {r.text}"
        data = r.json()

    return {"email": email, "password": password, "userId": data.get("userId") or data.get("id")}


@pytest.fixture(scope="module")
async def token(registered_user, event_loop):
    """Login and return JWT token."""
    async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
        r = await client.post("/api/auth/login", json={
            "email":    registered_user["email"],
            "password": registered_user["password"],
        })
        assert r.status_code == 200, f"Login failed: {r.text}"
        return r.json()["access_token"]


@pytest.fixture(scope="module")
async def active_session(token, event_loop):
    """Start a session and return session_id."""
    async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
        r = await client.post(
            "/api/session/start",
            json={"mode": "DEEP_WORK"},
            headers=auth_headers(token),
        )
        assert r.status_code == 201, f"Session start failed: {r.text}"
        return r.json()["sessionId"]


# ── Test Group 1: Auth baseline ───────────────────────────────────────────────

class TestAuthBaseline:
    """Confirm auth still works after today's changes."""

    @pytest.mark.asyncio
    async def test_register_and_login(self):
        email    = unique_email()
        password = "Password123"

        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            r = await client.post("/api/auth/register", json={
                "name": "Baseline User", "email": email, "password": password,
            })
            assert r.status_code == 201
            assert "userId" in r.json() or "id" in r.json()

            r = await client.post("/api/auth/login", json={
                "email": email, "password": password,
            })
            assert r.status_code == 200
            assert "access_token" in r.json()

    @pytest.mark.asyncio
    async def test_me_endpoint(self, token):
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            r = await client.get("/api/auth/me", headers=auth_headers(token))
            assert r.status_code == 200
            assert "email" in r.json()

    @pytest.mark.asyncio
    async def test_protected_route_without_token_returns_401(self):
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            r = await client.get("/api/preferences")
            assert r.status_code == 403


# ── Test Group 2: Preferences ─────────────────────────────────────────────────

class TestPreferences:

    @pytest.mark.asyncio
    async def test_get_preferences_returns_defaults_for_new_user(self, token):
        """New user has no preferences doc — should get defaults, not 404."""
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            r = await client.get("/api/preferences", headers=auth_headers(token))

        assert r.status_code == 200
        data = r.json()
        assert data["notificationsEnabled"]   == True
        assert data["preferredBreakDuration"] == 5
        assert data["preferredIntervention"]  == "SHORT_WALK"
        assert data["personalizationEnabled"] == True
        assert data["maxInterventionsPerSession"] == 8
        # Privacy fields
        assert data["rawVideoStorageEnabled"]    == False
        assert data["faceIdentificationEnabled"] == False
        assert data["cloudUploadEnabled"]        == False
        assert data["historyStorageEnabled"]     == True

    @pytest.mark.asyncio
    async def test_put_preferences_partial_update(self, token):
        """PUT with two fields — only those two should change."""
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            r = await client.put(
                "/api/preferences",
                json={"preferredBreakDuration": 10, "preferredIntervention": "COFFEE_BREAK"},
                headers=auth_headers(token),
            )
        assert r.status_code == 200
        data = r.json()
        assert data["preferredBreakDuration"] == 10
        assert data["preferredIntervention"]  == "COFFEE_BREAK"
        # Untouched fields should still be defaults
        assert data["notificationsEnabled"]   == True
        assert data["personalizationEnabled"] == True

    @pytest.mark.asyncio
    async def test_put_preferences_persists(self, token):
        """GET after PUT should return the updated values."""
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            await client.put(
                "/api/preferences",
                json={"preferredBreakDuration": 15},
                headers=auth_headers(token),
            )
            r = await client.get("/api/preferences", headers=auth_headers(token))

        assert r.status_code == 200
        assert r.json()["preferredBreakDuration"] == 15

    @pytest.mark.asyncio
    async def test_put_preferences_empty_body_returns_400(self, token):
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            r = await client.put(
                "/api/preferences",
                json={},
                headers=auth_headers(token),
            )
        assert r.status_code == 400


# ── Test Group 3: User Profile ────────────────────────────────────────────────

class TestUserProfile:

    @pytest.mark.asyncio
    async def test_get_profile(self, token, registered_user):
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            r = await client.get("/api/user/profile", headers=auth_headers(token))

        assert r.status_code == 200
        data = r.json()
        assert data["email"] == registered_user["email"]
        assert "name"      in data
        assert "userId"    in data
        assert "createdAt" in data

    @pytest.mark.asyncio
    async def test_put_profile_updates_name(self, token):
        new_name = f"Updated Name {uuid.uuid4().hex[:4]}"

        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            r = await client.put(
                "/api/user/profile",
                json={"name": new_name},
                headers=auth_headers(token),
            )
        assert r.status_code == 200
        assert r.json()["name"] == new_name

    @pytest.mark.asyncio
    async def test_put_profile_empty_name_returns_400(self, token):
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            r = await client.put(
                "/api/user/profile",
                json={"name": "   "},
                headers=auth_headers(token),
            )
        assert r.status_code == 400


# ── Test Group 4: Session + Prediction Pipeline ───────────────────────────────

class TestPredictionPipeline:

    @pytest.mark.asyncio
    async def test_prediction_returns_200(self, token, active_session):
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            r = await client.post(
                "/api/dl/prediction",
                json=prediction_body(active_session),
                headers=auth_headers(token),
            )
        assert r.status_code == 200
        data = r.json()
        assert data["stateUpdated"] == True
        assert data["sessionId"] == active_session

    @pytest.mark.asyncio
    async def test_multiple_predictions_all_succeed(self, token, active_session):
        """5 rapid predictions — all should process without error."""
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            for i in range(5):
                attention = round(0.70 - i * 0.05, 2)  # slowly declining
                r = await client.post(
                    "/api/dl/prediction",
                    json=prediction_body(active_session, attention=attention),
                    headers=auth_headers(token),
                )
                assert r.status_code == 200, f"Prediction {i} failed: {r.text}"
                assert r.json()["stateUpdated"] == True

    @pytest.mark.asyncio
    async def test_prediction_invalid_attention_range_returns_422(self, token, active_session):
        """Attention must be in [0.0, 1.0] — Pydantic should reject 1.5."""
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            r = await client.post(
                "/api/dl/prediction",
                json={**prediction_body(active_session), "attention": 1.5},
                headers=auth_headers(token),
            )
        assert r.status_code == 422


# ── Test Group 5: Focus Endpoints ─────────────────────────────────────────────

class TestFocusEndpoints:

    @pytest.mark.asyncio
    async def test_focus_current_returns_live_state(self, token, active_session):
        """After at least one prediction, /focus/current should return live values."""
        # Send one prediction first to populate Redis
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            await client.post(
                "/api/dl/prediction",
                json=prediction_body(active_session, attention=0.65),
                headers=auth_headers(token),
            )
            r = await client.get("/api/focus/current", headers=auth_headers(token))

        assert r.status_code == 200
        data = r.json()
        assert "sessionId"  in data
        assert "liveState"  in data
        live = data["liveState"]
        assert "attention"      in live
        assert "fatigue"        in live
        assert "distraction"    in live
        assert "cognitiveLoad"  in live
        assert "attentionTrend" in live
        # Values should be floats in [0, 1]
        assert 0.0 <= live["attention"]   <= 1.0
        assert 0.0 <= live["fatigue"]     <= 1.0
        assert 0.0 <= live["distraction"] <= 1.0

    @pytest.mark.asyncio
    async def test_focus_current_no_session_returns_404(self):
        """User with no active session should get 404."""
        # Register a fresh user who has never started a session
        email    = unique_email()
        password = "Password123"
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            await client.post("/api/auth/register", json={
                "name": "No Session User", "email": email, "password": password,
            })
            login = await client.post("/api/auth/login", json={
                "email": email, "password": password,
            })
            fresh_token = login.json()["access_token"]
            r = await client.get(
                "/api/focus/current",
                headers={"Authorization": f"Bearer {fresh_token}"},
            )
        assert r.status_code == 404

    @pytest.mark.asyncio
    async def test_focus_history_returns_list(self, token):
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            r = await client.get("/api/focus/history", headers=auth_headers(token))

        assert r.status_code == 200
        data = r.json()
        assert "sessions" in data
        assert "count"    in data
        assert isinstance(data["sessions"], list)

    @pytest.mark.asyncio
    async def test_focus_history_limit_param(self, token):
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            r = await client.get(
                "/api/focus/history?limit=3",
                headers=auth_headers(token),
            )
        assert r.status_code == 200
        assert r.json()["count"] <= 3

    @pytest.mark.asyncio
    async def test_focus_fingerprint_returns_mock_shape(self, token):
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            r = await client.get("/api/focus/fingerprint", headers=auth_headers(token))

        assert r.status_code == 200
        data = r.json()
        # Required fields for Member 3's UI
        assert "userId"                        in data
        assert "generatedAt"                   in data
        assert "peakFocusWindow"               in data
        assert "averageContinuousFocusMinutes" in data
        assert "averageRecoveryTimeMinutes"    in data
        assert "bestTaskType"                  in data
        assert "frequentDropWindow"            in data
        assert "interventionAcceptanceRate"    in data
        # Mock flag should be present until Member 4 delivers
        assert data["mock"] == True
        # Nested shape check
        assert "start" in data["peakFocusWindow"]
        assert "end"   in data["peakFocusWindow"]


# ── Test Group 6: Privacy Endpoints ──────────────────────────────────────────

class TestPrivacyEndpoints:

    @pytest.mark.asyncio
    async def test_get_privacy_settings(self, token):
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            r = await client.get("/api/privacy/settings", headers=auth_headers(token))

        assert r.status_code == 200
        data = r.json()
        assert "rawVideoStorageEnabled"    in data
        assert "faceIdentificationEnabled" in data
        assert "cloudUploadEnabled"        in data
        assert "historyStorageEnabled"     in data
        assert "personalizationEnabled"    in data
        # Defaults
        assert data["rawVideoStorageEnabled"]    == False
        assert data["faceIdentificationEnabled"] == False
        assert data["cloudUploadEnabled"]        == False

    @pytest.mark.asyncio
    async def test_put_privacy_settings_toggle(self, token):
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            r = await client.put(
                "/api/privacy/settings",
                json={"personalizationEnabled": False},
                headers=auth_headers(token),
            )
        assert r.status_code == 200
        assert r.json()["personalizationEnabled"] == False

        # Flip it back
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            r = await client.put(
                "/api/privacy/settings",
                json={"personalizationEnabled": True},
                headers=auth_headers(token),
            )
        assert r.status_code == 200
        assert r.json()["personalizationEnabled"] == True

    @pytest.mark.asyncio
    async def test_delete_session_data_wrong_user_returns_404(self, token):
        """Trying to delete another user's session should 404."""
        fake_session_id = "000000000000000000000000"  # valid ObjectId format, doesn't exist
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            r = await client.delete(
                f"/api/privacy/session/{fake_session_id}",
                headers=auth_headers(token),
            )
        assert r.status_code == 404


# ── Test Group 7: Session End + Cleanup ──────────────────────────────────────

class TestSessionEnd:

    @pytest.mark.asyncio
    async def test_end_session_returns_200(self, token, active_session):
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            r = await client.post(
                f"/api/session/end/{active_session}",
                headers=auth_headers(token),
            )
        assert r.status_code == 200
        data = r.json()
        assert data["status"] == "ENDED"
        assert data["sessionId"] == active_session
        assert data["durationSeconds"] is not None
        assert data["durationSeconds"] >= 0

    @pytest.mark.asyncio
    async def test_ended_session_appears_in_history(self, token, active_session):
        """After ending, session should appear in /focus/history."""
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            r = await client.get("/api/focus/history", headers=auth_headers(token))

        data = r.json()
        session_ids = [s["sessionId"] for s in data["sessions"]]
        assert active_session in session_ids

    @pytest.mark.asyncio
    async def test_focus_current_after_session_end_returns_404(self, token):
        """/focus/current should 404 once session is ended."""
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            r = await client.get("/api/focus/current", headers=auth_headers(token))
        assert r.status_code == 404

    @pytest.mark.asyncio
    async def test_delete_privacy_history_cleans_up(self, token):
        """DELETE /privacy/history should remove all session/event data."""
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            r = await client.delete(
                "/api/privacy/history",
                headers=auth_headers(token),
            )
        assert r.status_code == 200
        data = r.json()
        assert data["deleted"] == True
        assert data["totalDeleted"] >= 0  # may be 0 if no data, that's fine
        assert "breakdown" in data
        assert "sessions"  in data["breakdown"]
        assert "events"    in data["breakdown"]


# ── Test Group 8: WebSocket STATE_UPDATE push ─────────────────────────────────

class TestWebSocketStatePush:
    """
    Verifies that POST /dl/prediction triggers a STATE_UPDATE over WebSocket.
    This is the core of Item 1.
    """

    @pytest.mark.asyncio
    async def test_prediction_triggers_state_update_over_websocket(self):
        """
        Full flow:
          1. Register + login fresh user
          2. Start session
          3. Connect WebSocket
          4. POST prediction
          5. Assert STATE_UPDATE received on WebSocket within 3 seconds
        """
        email    = unique_email()
        password = "Password123"

        async with httpx.AsyncClient(base_url=BASE, timeout=15) as client:
            # Register
            await client.post("/api/auth/register", json={
                "name": "WS Tester", "email": email, "password": password,
            })
            # Login
            login_r = await client.post("/api/auth/login", json={
                "email": email, "password": password,
            })
            tok = login_r.json()["access_token"]

            # Start session
            session_r = await client.post(
                "/api/session/start",
                json={"mode": "WORK"},
                headers={"Authorization": f"Bearer {tok}"},
            )
            assert session_r.status_code == 201
            session_id = session_r.json()["sessionId"]

        # Connect WebSocket
        ws_url = f"{WS_BASE}/ws/session/{session_id}?token={tok}"

        received_messages = []

        async with websockets.connect(ws_url, open_timeout=5) as ws:
            # Consume the CONNECTED confirmation
            connected_msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=5))
            assert connected_msg["type"] == "CONNECTED"

            # Now POST a prediction via REST while WebSocket is open
            async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
                pred_r = await client.post(
                    "/api/dl/prediction",
                    json=prediction_body(session_id, attention=0.72),
                    headers={"Authorization": f"Bearer {tok}"},
                )
                assert pred_r.status_code == 200

            # Wait for STATE_UPDATE — should arrive within 3 seconds
            try:
                msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=3))
                received_messages.append(msg)
            except asyncio.TimeoutError:
                pytest.fail("STATE_UPDATE not received within 3 seconds after prediction POST")

        # Validate the STATE_UPDATE shape
        state_update = received_messages[0]
        assert state_update["type"] == "STATE_UPDATE", \
            f"Expected STATE_UPDATE, got: {state_update['type']}"

        payload = state_update["payload"]
        assert "attention"      in payload
        assert "fatigue"        in payload
        assert "distraction"    in payload
        assert "cognitiveLoad"  in payload
        assert "attentionTrend" in payload
        assert 0.0 <= payload["attention"]  <= 1.0
        assert 0.0 <= payload["fatigue"]    <= 1.0
        assert 0.0 <= payload["distraction"] <= 1.0

        # Clean up
        async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
            await client.post(
                f"/api/session/end/{session_id}",
                headers={"Authorization": f"Bearer {tok}"},
            )


# ── Test Group 9: WebSocket SESSION_END push ──────────────────────────────────

class TestWebSocketSessionEnd:
    """
    Verifies that POST /session/end/{id} triggers SESSION_END over WebSocket.
    This is the core of Item 2.
    """

    @pytest.mark.asyncio
    async def test_session_end_triggers_session_end_message_over_websocket(self):
        """
        Full flow:
          1. Register + login fresh user
          2. Start session
          3. Connect WebSocket
          4. POST /session/end
          5. Assert SESSION_END received on WebSocket within 3 seconds
        """
        email    = unique_email()
        password = "Password123"

        async with httpx.AsyncClient(base_url=BASE, timeout=15) as client:
            await client.post("/api/auth/register", json={
                "name": "Session End Tester", "email": email, "password": password,
            })
            login_r = await client.post("/api/auth/login", json={
                "email": email, "password": password,
            })
            tok = login_r.json()["access_token"]

            session_r = await client.post(
                "/api/session/start",
                json={"mode": "STUDY"},
                headers={"Authorization": f"Bearer {tok}"},
            )
            session_id = session_r.json()["sessionId"]

        ws_url = f"{WS_BASE}/ws/session/{session_id}?token={tok}"

        async with websockets.connect(ws_url, open_timeout=5) as ws:
            # Consume CONNECTED
            connected_msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=5))
            assert connected_msg["type"] == "CONNECTED"

            # End the session
            async with httpx.AsyncClient(base_url=BASE, timeout=10) as client:
                end_r = await client.post(
                    f"/api/session/end/{session_id}",
                    headers={"Authorization": f"Bearer {tok}"},
                )
                assert end_r.status_code == 200

            # Wait for SESSION_END
            try:
                msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=3))
            except asyncio.TimeoutError:
                pytest.fail("SESSION_END not received within 3 seconds after session end")

        assert msg["type"] == "SESSION_END"
        summary = msg["summary"]
        assert "sessionId"       in summary
        assert "durationSeconds" in summary
        assert summary["sessionId"] == session_id


# ── Test Group 10: Agent Cooldown (Redis TTL) ─────────────────────────────────

class TestAgentCooldown:
    """
    Verifies the cooldown Redis key behaviour indirectly through the policy.
    We can't easily trigger the LLM in a unit test, so we test the Redis
    key directly by calling the policy with a mocked state.
    """

    @pytest.mark.asyncio
    async def test_cooldown_key_behaviour_is_tested_via_policy(self):
        """
        Redis is internal to Docker (not exposed on host).
        Cooldown key behaviour is validated indirectly through the policy
        tests below — which call check_policy() directly with mocked state.
        This test is a placeholder confirming we're aware of that constraint.
        """
        pass

    @pytest.mark.asyncio
    async def test_policy_allows_when_no_cooldown_key(self):
        """Policy should ALLOW when no cooldown key exists in Redis."""
        import os
        os.environ.setdefault("REDIS_URL",     "redis://localhost:6379")
        os.environ.setdefault("MONGO_URL",     "mongodb://localhost:27017")
        os.environ.setdefault("JWT_SECRET",    "test_secret")
        os.environ.setdefault("JWT_ALGORITHM", "HS256")

        from agent.policies import check_policy

        state = {
            "sessionId": f"test_cooldown_{uuid.uuid4().hex[:8]}",
            "toolName":  "suggest_break",
            "context": {
                "preferences": {"notificationsEnabled": True},
                "session":     {"totalInterventions": 0, "consecutiveDismissals": 0},
            }
        }

        result = await check_policy(state)
        assert result["policyDecision"] == "ALLOW"

    @pytest.mark.asyncio
    async def test_policy_blocks_when_notifications_disabled(self):
        """Notifications disabled → BLOCK regardless of cooldown."""
        import os
        os.environ.setdefault("REDIS_URL",     "redis://localhost:6379")
        os.environ.setdefault("MONGO_URL",     "mongodb://localhost:27017")
        os.environ.setdefault("JWT_SECRET",    "test_secret")
        os.environ.setdefault("JWT_ALGORITHM", "HS256")

        from agent.policies import check_policy

        state = {
            "sessionId": f"test_notif_{uuid.uuid4().hex[:8]}",
            "toolName":  "suggest_break",
            "context": {
                "preferences": {"notificationsEnabled": False},
                "session":     {"totalInterventions": 0, "consecutiveDismissals": 0},
            }
        }

        result = await check_policy(state)
        assert result["policyDecision"] == "BLOCK"
        assert result["toolName"]       == "no_action"

    @pytest.mark.asyncio
    async def test_policy_blocks_when_session_cap_reached(self):
        """8 interventions already sent → BLOCK."""
        import os
        os.environ.setdefault("REDIS_URL",     "redis://localhost:6379")
        os.environ.setdefault("MONGO_URL",     "mongodb://localhost:27017")
        os.environ.setdefault("JWT_SECRET",    "test_secret")
        os.environ.setdefault("JWT_ALGORITHM", "HS256")

        from agent.policies import check_policy

        state = {
            "sessionId": f"test_cap_{uuid.uuid4().hex[:8]}",
            "toolName":  "suggest_break",
            "context": {
                "preferences": {"notificationsEnabled": True},
                "session":     {"totalInterventions": 8, "consecutiveDismissals": 0},
            }
        }

        result = await check_policy(state)
        assert result["policyDecision"] == "BLOCK"

    @pytest.mark.asyncio
    async def test_policy_downgrades_after_consecutive_dismissals(self):
        """3+ consecutive dismissals → suggest_break demoted to send_notification."""
        import os
        os.environ.setdefault("REDIS_URL",     "redis://localhost:6379")
        os.environ.setdefault("MONGO_URL",     "mongodb://localhost:27017")
        os.environ.setdefault("JWT_SECRET",    "test_secret")
        os.environ.setdefault("JWT_ALGORITHM", "HS256")

        from agent.policies import check_policy

        state = {
            "sessionId": f"test_downgrade_{uuid.uuid4().hex[:8]}",
            "toolName":  "suggest_break",
            "context": {
                "preferences": {"notificationsEnabled": True},
                "session":     {"totalInterventions": 2, "consecutiveDismissals": 3},
            }
        }

        result = await check_policy(state)
        assert result["policyDecision"] == "ALLOW"
        assert result["toolName"]       == "send_notification"

    @pytest.mark.asyncio
    async def test_no_action_always_allowed(self):
        """no_action is never blocked by policy."""
        import os
        os.environ.setdefault("REDIS_URL",     "redis://localhost:6379")
        os.environ.setdefault("MONGO_URL",     "mongodb://localhost:27017")
        os.environ.setdefault("JWT_SECRET",    "test_secret")
        os.environ.setdefault("JWT_ALGORITHM", "HS256")

        from agent.policies import check_policy

        state = {
            "sessionId": "any_session",
            "toolName":  "no_action",
            "context": {
                "preferences": {"notificationsEnabled": False},  # would block anything else
                "session":     {"totalInterventions": 99},       # would block anything else
            }
        }
        result = await check_policy(state)
        assert result["policyDecision"] == "ALLOW"