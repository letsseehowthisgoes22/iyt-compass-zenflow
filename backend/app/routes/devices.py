"""Device token routes."""

from fastapi import APIRouter, Depends, HTTPException, status
from app import database
from app.models import DeviceTokenRegister, DeviceTokenResponse
from app.dependencies import get_current_user

router = APIRouter(prefix="/api/devices", tags=["devices"])


@router.post("/register", response_model=DeviceTokenResponse, status_code=status.HTTP_201_CREATED)
async def register_device_token(token_data: DeviceTokenRegister, current_user: dict = Depends(get_current_user)):
    """Register a push notification token for the current user"""
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        user_id = current_user["id"]

        # Upsert: if token already exists, update the user_id and device_type
        cursor.execute("""
            INSERT INTO device_tokens (user_id, token, device_type)
            VALUES (%s, %s, %s)
            ON CONFLICT (token) DO UPDATE SET user_id = %s, device_type = %s, created_at = CURRENT_TIMESTAMP
            RETURNING *
        """, (user_id, token_data.token, token_data.device_type, user_id, token_data.device_type))

        device_token = cursor.fetchone()
        conn.commit()

        return DeviceTokenResponse(**device_token)
    finally:
        cursor.close()
        conn.close()


@router.delete("/{token}")
async def unregister_device_token(token: str, current_user: dict = Depends(get_current_user)):
    """Unregister a push notification token"""
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        user_id = current_user["id"]

        cursor.execute(
            "DELETE FROM device_tokens WHERE token = %s AND user_id = %s",
            (token, user_id)
        )
        deleted = cursor.rowcount
        conn.commit()

        if deleted == 0:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Device token not found"
            )

        return {"message": "Device token removed"}
    finally:
        cursor.close()
        conn.close()
