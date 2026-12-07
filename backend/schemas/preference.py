from pydantic import BaseModel, Field
from datetime import datetime
from typing import Optional


class PreferenceUpdate(BaseModel):
    """Body for PUT /api/preferences — all fields optional (partial update)."""
    notificationsEnabled:      Optional[bool]  = None
    personalizationEnabled:    Optional[bool]  = None
    preferredBreakDuration:    Optional[int]   = Field(None, ge=1, le=60)
    preferredIntervention:     Optional[str]   = None   # SHORT_WALK | COFFEE_BREAK | BREATHING | NOTIFICATION
    maxInterventionsPerSession: Optional[int]  = Field(None, ge=1, le=20)
    # Privacy sub-fields (also editable here for convenience)
    rawVideoStorageEnabled:    Optional[bool]  = None
    faceIdentificationEnabled: Optional[bool]  = None
    cloudUploadEnabled:        Optional[bool]  = None
    historyStorageEnabled:     Optional[bool]  = None


class PreferenceResponse(BaseModel):
    """Full preferences document returned by GET and PUT."""
    userId:                    str
    notificationsEnabled:      bool  = True
    personalizationEnabled:    bool  = True
    preferredBreakDuration:    int   = 5
    preferredIntervention:     str   = "SHORT_WALK"
    maxInterventionsPerSession: int  = 8
    rawVideoStorageEnabled:    bool  = False
    faceIdentificationEnabled: bool  = False
    cloudUploadEnabled:        bool  = False
    historyStorageEnabled:     bool  = True
    updatedAt:                 Optional[datetime] = None