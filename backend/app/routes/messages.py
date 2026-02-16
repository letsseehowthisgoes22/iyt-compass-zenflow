"""Message routes."""

from fastapi import APIRouter, Depends, HTTPException, status
from typing import List
import asyncio
from app import database
from app.models import MessageResponse, MessageCreate
from app.dependencies import get_current_user, check_trip_access, get_trip_or_404
from app.push import notify_new_message

router = APIRouter(tags=["messages"])


@router.get("/api/trips/{trip_id}/messages", response_model=List[MessageResponse])
async def get_trip_messages(trip_id: int, current_user: dict = Depends(get_current_user)):
    """Get all messages for a trip"""
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        cursor.execute("SELECT * FROM trips WHERE id = %s", (trip_id,))
        trip = cursor.fetchone()

        if not trip:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Trip not found"
            )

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

        query = """
            SELECT m.*, u.first_name || ' ' || u.last_name as sender_name
            FROM messages m
            LEFT JOIN users u ON m.sender_id = u.id
            WHERE m.trip_id = %s
            ORDER BY m.sent_at ASC
        """
        cursor.execute(query, (trip_id,))
        messages = cursor.fetchall()

        return [MessageResponse(**msg) for msg in messages]
    finally:
        cursor.close()
        conn.close()


@router.post("/api/trips/{trip_id}/messages", response_model=MessageResponse, status_code=status.HTTP_201_CREATED)
async def create_message(trip_id: int, message_data: MessageCreate, current_user: dict = Depends(get_current_user)):
    """Create a chat message in a trip thread"""
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        trip = get_trip_or_404(cursor, trip_id)
        check_trip_access(trip, current_user)

        user_id = current_user["id"]

        cursor.execute("""
            INSERT INTO messages (trip_id, sender_id, message_text)
            VALUES (%s, %s, %s)
            RETURNING *
        """, (trip_id, user_id, message_data.message_text))

        new_message = cursor.fetchone()
        conn.commit()

        cursor.execute("""
            SELECT m.*, u.first_name || ' ' || u.last_name as sender_name
            FROM messages m
            LEFT JOIN users u ON m.sender_id = u.id
            WHERE m.id = %s
        """, (new_message["id"],))
        message_with_sender = cursor.fetchone()

        # Send push notification to offline trip participants
        sender_name = message_with_sender.get("sender_name") or "Unknown"
        asyncio.ensure_future(
            notify_new_message(trip_id, user_id, sender_name, message_data.message_text)
        )

        return MessageResponse(**message_with_sender)
    finally:
        cursor.close()
        conn.close()


@router.put("/api/messages/{message_id}/read")
async def mark_message_read(message_id: int, current_user: dict = Depends(get_current_user)):
    """Mark a message as read"""
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        cursor.execute("SELECT * FROM messages WHERE id = %s", (message_id,))
        message = cursor.fetchone()

        if not message:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Message not found"
            )

        # Verify user has access to the trip this message belongs to
        trip = get_trip_or_404(cursor, message["trip_id"])
        check_trip_access(trip, current_user)

        cursor.execute("""
            UPDATE messages SET read_by_recipient = TRUE WHERE id = %s
        """, (message_id,))
        conn.commit()

        return {"message": "Message marked as read"}
    finally:
        cursor.close()
        conn.close()


@router.get("/api/trips/{trip_id}/messages/unread")
async def get_unread_count(trip_id: int, current_user: dict = Depends(get_current_user)):
    """Get unread message count for a trip"""
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        trip = get_trip_or_404(cursor, trip_id)
        check_trip_access(trip, current_user)

        user_id = current_user["id"]

        # Count messages NOT sent by this user that are unread
        cursor.execute("""
            SELECT COUNT(*) as count
            FROM messages
            WHERE trip_id = %s AND sender_id != %s AND read_by_recipient = FALSE
        """, (trip_id, user_id))

        result = cursor.fetchone()
        return {"count": result["count"]}
    finally:
        cursor.close()
        conn.close()
