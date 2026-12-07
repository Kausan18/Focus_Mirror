from fastapi import APIRouter, Depends, HTTPException

from schemas.preference import PreferenceResponse, PreferenceUpdate
from schemas.user import UserInDB
from services.dependencies import get_current_user
from services.preference_service import get_preferences, update_preferences

router = APIRouter(prefix="/api/preferences", tags=["preferences"])


@router.get("", response_model=PreferenceResponse)
async def get_user_preferences(current_user: UserInDB = Depends(get_current_user)):
    return await get_preferences(str(current_user.id))


@router.put("", response_model=PreferenceResponse)
async def update_user_preferences(
    body: PreferenceUpdate,
    current_user: UserInDB = Depends(get_current_user),
):
    if not body.model_dump(exclude_none=True):
        raise HTTPException(status_code=400, detail="No fields provided to update")
    return await update_preferences(str(current_user.id), body)