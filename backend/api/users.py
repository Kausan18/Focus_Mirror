from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from datetime import datetime
from bson import ObjectId

from schemas.user import UserInDB
from services.dependencies import get_current_user
from database.mongodb import get_database

router = APIRouter(prefix="/api/user", tags=["user"])


class ProfileUpdate(BaseModel):
    name: str


@router.get("/profile")
async def get_user_profile(current_user: UserInDB = Depends(get_current_user)):
    return {
        "userId":    str(current_user.id),
        "name":      current_user.name,
        "email":     current_user.email,
        "createdAt": current_user.created_at,
        "isActive":  current_user.is_active,
    }


@router.put("/profile")
async def update_user_profile(
    body: ProfileUpdate,
    current_user: UserInDB = Depends(get_current_user),
):
    if not body.name.strip():
        raise HTTPException(status_code=400, detail="Name cannot be empty")

    db = await get_database()
    await db["users"].update_one(
        {"_id": ObjectId(str(current_user.id))},
        {"$set": {"name": body.name.strip(), "updatedAt": datetime.utcnow()}}
    )
    return {
        "userId": str(current_user.id),
        "name":   body.name.strip(),
        "email":  current_user.email,
    }