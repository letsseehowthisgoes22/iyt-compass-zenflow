"""Push notification service using the Expo Push API.

Sends push notifications to registered device tokens via
https://exp.host/--/api/v2/push/send

This module is called from websocket.py and main.py when events occur
that should trigger a push notification (new messages, trip status changes).
"""

import httpx
import logging
from typing import Optional
from app import database

logger = logging.getLogger(__name__)

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"


def _get_push_tokens_for_trip(trip_id: int, exclude_user_id: Optional[int] = None) -> list[dict]:
    """Get all push tokens for users assigned to a trip.

    Returns a list of dicts: [{ "token": "...", "user_id": int }, ...]
    """
    conn = database.get_db_connection()
    cursor = conn.cursor()
    try:
        # Get all user IDs assigned to this trip
        cursor.execute(
            """
            SELECT assigned_agent_id, assigned_parent_id, assigned_clinician_id
            FROM trips WHERE id = %s
            """,
            (trip_id,),
        )
        trip = cursor.fetchone()
        if not trip:
            return []

        user_ids = set()
        for field in ("assigned_agent_id", "assigned_parent_id", "assigned_clinician_id"):
            uid = trip.get(field)
            if uid is not None:
                user_ids.add(uid)

        # Also include all admins (they monitor everything)
        cursor.execute("SELECT id FROM users WHERE role = 'admin'")
        for row in cursor.fetchall():
            user_ids.add(row["id"])

        if exclude_user_id is not None:
            user_ids.discard(exclude_user_id)

        if not user_ids:
            return []

        # Fetch device tokens for these users
        cursor.execute(
            "SELECT token, user_id FROM device_tokens WHERE user_id = ANY(%s)",
            (list(user_ids),),
        )
        return [dict(row) for row in cursor.fetchall()]
    finally:
        cursor.close()
        conn.close()


async def send_push_notifications(
    tokens: list[str],
    title: str,
    body: str,
    data: Optional[dict] = None,
) -> None:
    """Send push notifications to a list of Expo push tokens.

    Uses the Expo Push API. Non-Expo tokens are silently skipped.
    """
    if not tokens:
        return

    # Filter to only Expo push tokens
    expo_tokens = [t for t in tokens if t.startswith("ExponentPushToken[") or t.startswith("ExpoPushToken[")]
    if not expo_tokens:
        return

    messages = [
        {
            "to": token,
            "title": title,
            "body": body,
            "sound": "default",
            "priority": "high",
            **({"data": data} if data else {}),
        }
        for token in expo_tokens
    ]

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.post(
                EXPO_PUSH_URL,
                json=messages,
                headers={
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                },
            )
            if response.status_code != 200:
                logger.error(
                    "Expo Push API returned %d: %s",
                    response.status_code,
                    response.text,
                )
    except Exception as e:
        logger.error("Failed to send push notifications: %s", e)


async def notify_new_message(
    trip_id: int,
    sender_id: int,
    sender_name: str,
    message_text: str,
) -> None:
    """Send push notification for a new chat message.

    Notifies all trip participants except the sender.
    """
    token_records = _get_push_tokens_for_trip(trip_id, exclude_user_id=sender_id)
    if not token_records:
        return

    tokens = [r["token"] for r in token_records]

    # Truncate message preview
    preview = message_text[:100] + ("..." if len(message_text) > 100 else "")
    title = sender_name or "New Message"
    body = preview

    data = {
        "type": "new_message",
        "trip_id": trip_id,
    }

    await send_push_notifications(tokens, title, body, data)


async def notify_trip_status_changed(
    trip_id: int,
    new_status: str,
    client_name: Optional[str] = None,
) -> None:
    """Send push notification when a trip status changes.

    Notifies all trip participants.
    """
    token_records = _get_push_tokens_for_trip(trip_id)
    if not token_records:
        return

    tokens = [r["token"] for r in token_records]

    status_messages = {
        "in_progress": f"Transport for {client_name or 'client'} has started",
        "completed": f"Transport for {client_name or 'client'} is complete",
        "cancelled": f"Transport for {client_name or 'client'} has been cancelled",
        "scheduled": f"Transport for {client_name or 'client'} has been scheduled",
    }

    title = "Trip Status Update"
    body = status_messages.get(new_status, f"Trip status changed to {new_status}")

    data = {
        "type": "trip_status",
        "trip_id": trip_id,
        "status": new_status,
    }

    await send_push_notifications(tokens, title, body, data)
