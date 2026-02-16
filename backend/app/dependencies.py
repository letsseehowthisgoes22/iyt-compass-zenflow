"""Shared dependencies and helpers used across route modules."""

from typing import Optional
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from app import database
from app.auth import verify_token

security = HTTPBearer()


async def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)):
    """Verify JWT token and return current user"""
    token = credentials.credentials
    payload = verify_token(token)

    user_id = payload.get("user_id")
    if user_id is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials"
        )

    conn = database.get_db_connection()
    try:
        cursor = conn.cursor()
        cursor.execute(
            "SELECT id, email, role, first_name, last_name FROM users WHERE id = %s",
            (user_id,)
        )
        user = cursor.fetchone()
        cursor.close()
    finally:
        conn.close()

    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found"
        )

    return user


def check_trip_access(trip: dict, current_user: dict):
    """Check if the current user has access to the trip. Raises HTTPException if not."""
    user_id = current_user["id"]
    user_role = current_user["role"]
    if user_role != "admin":
        if (trip["assigned_agent_id"] != user_id and
            trip["assigned_parent_id"] != user_id and
            trip["assigned_clinician_id"] != user_id):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied"
            )


def get_trip_or_404(cursor, trip_id: int) -> dict:
    """Fetch a trip by ID or raise 404."""
    cursor.execute("SELECT * FROM trips WHERE id = %s", (trip_id,))
    trip = cursor.fetchone()
    if not trip:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Trip not found"
        )
    return trip


def log_document_access(document_id: Optional[int], user_id: int, action: str, ip_address: str, success: bool):
    """Log document access for audit trail"""
    try:
        conn = database.get_db_connection()
        try:
            cursor = conn.cursor()
            cursor.execute("""
                INSERT INTO document_access_log (document_id, user_id, action, ip_address, success)
                VALUES (%s, %s, %s, %s, %s)
            """, (document_id, user_id, action, ip_address, success))
            conn.commit()
            cursor.close()
        finally:
            conn.close()
    except Exception as e:
        print(f"Failed to log document access: {e}")
