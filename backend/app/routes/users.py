"""User management routes."""

from fastapi import APIRouter, Depends, HTTPException, status
from typing import List
from app import database
from app.models import UserResponse
from app.dependencies import get_current_user

router = APIRouter(prefix="/api/users", tags=["users"])


@router.get("", response_model=List[UserResponse])
async def get_users(role: str = None, current_user: dict = Depends(get_current_user)):
    """Get all users, optionally filtered by role (admin only)"""
    if current_user["role"] != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only admins can view users"
        )

    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        if role:
            cursor.execute(
                "SELECT id, email, role, first_name, last_name FROM users WHERE role = %s ORDER BY first_name, last_name",
                (role,)
            )
        else:
            cursor.execute("SELECT id, email, role, first_name, last_name FROM users ORDER BY role, first_name, last_name")

        users = cursor.fetchall()
        return [UserResponse(**user) for user in users]
    finally:
        cursor.close()
        conn.close()
