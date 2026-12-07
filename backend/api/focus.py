"""
Focus Router
────────────
GET /api/focus/current      — live focus state for the active session
GET /api/focus/history      — list of past sessions with summary stats
GET /api/focus/fingerprint  — mock focus fingerprint (real logic is Member 4)
"""

from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query
from schemas.user import UserInDB
from services.dependencies import get_current_user
from services.session_service import get_current_session, get_session_history
from schemas.session import SessionResponse, SessionStatus

router = APIRouter(prefix="/api/focus", tags=["Focus"])


@router.get("/current")
async def get_focus_current(current_user: UserInDB = Depends(get_current_user)):
    session = await get_current_session(str(current_user.id))
    if session is None:
        raise HTTPException(status_code=404, detail="No active session")

    live = session.liveState

    return {
        "sessionId":             session.sessionId,
        "userId":                session.userId,
        "mode":                  session.mode,
        "status":                session.status,
        "taskType":              session.taskType,
        "startTime":             session.startTime,
        "attention":             live.attention             if live else None,
        "fatigue":               live.fatigue               if live else None,
        "distraction":           live.distraction           if live else None,
        "cognitiveLoad":         live.cognitiveLoad         if live else None,
        "attentionTrend":        live.attentionTrend        if live else None,
        "lowAttentionDuration":  live.lowAttentionDuration  if live else None,
        "lastIntervention":      live.lastIntervention      if live else None,
        "lastUpdated":           live.lastUpdated           if live else None,
        "totalInterventions":    session.totalInterventions,
        "acceptedInterventions": session.acceptedInterventions,
    }


@router.get("/history")
async def get_focus_history(
    limit: int = Query(default=10, ge=1, le=100),
    current_user: UserInDB = Depends(get_current_user),
):
    """Return past sessions newest-first with clean summary shape."""
    sessions = await get_session_history(str(current_user.id), limit=limit)

    def _shape(s: SessionResponse) -> dict:
        base = {
            "sessionId":             s.sessionId,
            "mode":                  s.mode,
            "status":                s.status,
            "taskType":              s.taskType,
            "startTime":             s.startTime,
            "endTime":               s.endTime,
            "durationSeconds":       s.durationSeconds,
            "totalInterventions":    s.totalInterventions,
            "acceptedInterventions": s.acceptedInterventions,
        }
        if s.status == SessionStatus.ENDED:
            base.update({
                "averageAttention":     s.averageAttention,
                "averageFatigue":       s.averageFatigue,
                "averageDistraction":   s.averageDistraction,
                "averageCognitiveLoad": s.averageCognitiveLoad,
            })
        return base

    return {"sessions": [_shape(s) for s in sessions], "count": len(sessions)}

@router.get("/fingerprint")
async def get_focus_fingerprint(current_user: UserInDB = Depends(get_current_user)):
    """
    Mock focus fingerprint. Real calculation is Member 4's analytics module.
    Returns a stable mock shape so the frontend and tests have something to
    work against now.
    """
    return {
        "userId":                      str(current_user.id),
        "generatedAt":                 datetime.now(timezone.utc).isoformat(),
        "peakFocusWindow":             {"start": "10:00", "end": "12:00"},
        "averageContinuousFocusMinutes": 47,
        "averageRecoveryTimeMinutes":  8,
        "bestTaskType":                "CODING",
        "frequentDropWindow":          {"start": "14:30", "end": "16:00"},
        "interventionAcceptanceRate":  0.72,
        "dataPoints":                  0,
        "mock":                        True,
        "note": "Mock data — real fingerprint requires Member 4 analytics",
    }