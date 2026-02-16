"""Socket.io WebSocket server for real-time location broadcasting and chat.

Provides:
- Trip room subscriptions (subscribe_trip / unsubscribe_trip)
- Real-time chat (send_message, typing indicators, read receipts)
- Location broadcasting (called from REST endpoints)
- Trip status broadcasting (called from REST endpoints)
- Push notifications for offline users (new messages, trip status changes)

All events require JWT authentication on connect.
"""
import asyncio
import socketio
from app.auth import verify_token
from app import database
from app.push import notify_new_message, notify_trip_status_changed
from fastapi import HTTPException

sio = socketio.AsyncServer(
    async_mode="asgi",
    cors_allowed_origins="*",
    logger=False,
    engineio_logger=False,
)

# Map sid -> user dict (id, email, role, first_name, last_name)
_authenticated_users: dict[str, dict] = {}


def _get_user_from_sid(sid: str) -> dict | None:
    return _authenticated_users.get(sid)


def _check_trip_access_sync(trip: dict, user: dict) -> bool:
    """Return True if the user has access to the trip."""
    if user["role"] == "admin":
        return True
    user_id = user["id"]
    return (
        trip.get("assigned_agent_id") == user_id
        or trip.get("assigned_parent_id") == user_id
        or trip.get("assigned_clinician_id") == user_id
    )


def _get_trip_sync(trip_id: int) -> dict | None:
    """Fetch a trip by ID. Returns None if not found."""
    conn = database.get_db_connection()
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT * FROM trips WHERE id = %s", (trip_id,))
        return cursor.fetchone()
    finally:
        cursor.close()
        conn.close()


# ──────────────────────────────────────────────
# Connection lifecycle
# ──────────────────────────────────────────────

@sio.event
async def connect(sid, environ, auth):
    """Authenticate on connect using JWT from auth dict or query string."""
    token = None

    # Auth payload from Socket.io client: { token: "..." }
    if isinstance(auth, dict):
        token = auth.get("token")

    # Fallback: query string ?token=...
    if not token:
        query_string = environ.get("QUERY_STRING", "")
        for part in query_string.split("&"):
            if part.startswith("token="):
                token = part[6:]
                break

    if not token:
        raise socketio.exceptions.ConnectionRefusedError("Authentication required")

    try:
        payload = verify_token(token)
    except HTTPException:
        raise socketio.exceptions.ConnectionRefusedError("Invalid token")

    user_id = payload.get("user_id")
    if user_id is None:
        raise socketio.exceptions.ConnectionRefusedError("Invalid token payload")

    conn = database.get_db_connection()
    cursor = conn.cursor()
    try:
        cursor.execute(
            "SELECT id, email, role, first_name, last_name FROM users WHERE id = %s",
            (user_id,),
        )
        user = cursor.fetchone()
    finally:
        cursor.close()
        conn.close()

    if not user:
        raise socketio.exceptions.ConnectionRefusedError("User not found")

    _authenticated_users[sid] = dict(user)


@sio.event
async def disconnect(sid):
    """Clean up authenticated session on disconnect."""
    _authenticated_users.pop(sid, None)


# ──────────────────────────────────────────────
# Trip room subscription
# ──────────────────────────────────────────────

@sio.event
async def subscribe_trip(sid, data):
    """Join a trip room. Data: { trip_id: int }"""
    user = _get_user_from_sid(sid)
    if not user:
        return {"error": "Not authenticated"}

    trip_id = data.get("trip_id") if isinstance(data, dict) else None
    if not trip_id:
        return {"error": "trip_id required"}

    trip = _get_trip_sync(trip_id)
    if not trip:
        return {"error": "Trip not found"}

    if not _check_trip_access_sync(trip, user):
        return {"error": "Access denied"}

    room = f"trip_{trip_id}"
    sio.enter_room(sid, room)
    return {"status": "subscribed", "trip_id": trip_id}


@sio.event
async def unsubscribe_trip(sid, data):
    """Leave a trip room. Data: { trip_id: int }"""
    trip_id = data.get("trip_id") if isinstance(data, dict) else None
    if not trip_id:
        return {"error": "trip_id required"}

    room = f"trip_{trip_id}"
    sio.leave_room(sid, room)
    return {"status": "unsubscribed", "trip_id": trip_id}


# ──────────────────────────────────────────────
# Chat messages
# ──────────────────────────────────────────────

@sio.event
async def send_message(sid, data):
    """Send a chat message. Data: { trip_id: int, message_text: str }

    Saves to DB and broadcasts ``new_message`` to the trip room.
    """
    user = _get_user_from_sid(sid)
    if not user:
        return {"error": "Not authenticated"}

    trip_id = data.get("trip_id") if isinstance(data, dict) else None
    message_text = data.get("message_text", "").strip() if isinstance(data, dict) else ""

    if not trip_id or not message_text:
        return {"error": "trip_id and message_text required"}

    if len(message_text) > 5000:
        return {"error": "Message text cannot exceed 5000 characters"}

    trip = _get_trip_sync(trip_id)
    if not trip:
        return {"error": "Trip not found"}

    if not _check_trip_access_sync(trip, user):
        return {"error": "Access denied"}

    user_id = user["id"]
    conn = database.get_db_connection()
    cursor = conn.cursor()
    try:
        cursor.execute(
            """
            INSERT INTO messages (trip_id, sender_id, message_text)
            VALUES (%s, %s, %s)
            RETURNING *
            """,
            (trip_id, user_id, message_text),
        )
        new_msg = cursor.fetchone()
        conn.commit()

        cursor.execute(
            """
            SELECT m.*, u.first_name || ' ' || u.last_name as sender_name
            FROM messages m
            LEFT JOIN users u ON m.sender_id = u.id
            WHERE m.id = %s
            """,
            (new_msg["id"],),
        )
        msg_with_sender = cursor.fetchone()
    finally:
        cursor.close()
        conn.close()

    message_payload = {
        "id": msg_with_sender["id"],
        "trip_id": msg_with_sender["trip_id"],
        "sender_id": msg_with_sender["sender_id"],
        "message_text": msg_with_sender["message_text"],
        "sent_at": msg_with_sender["sent_at"].isoformat(),
        "read_by_recipient": msg_with_sender["read_by_recipient"],
        "sender_name": msg_with_sender["sender_name"],
    }

    room = f"trip_{trip_id}"
    await sio.emit("new_message", message_payload, room=room)

    # Send push notification to offline participants
    sender_name = f"{user.get('first_name', '')} {user.get('last_name', '')}".strip() or "Unknown"
    asyncio.ensure_future(
        notify_new_message(trip_id, user_id, sender_name, message_text)
    )

    return message_payload


# ──────────────────────────────────────────────
# Typing indicators
# ──────────────────────────────────────────────

@sio.event
async def user_typing(sid, data):
    """Broadcast typing indicator. Data: { trip_id: int }"""
    user = _get_user_from_sid(sid)
    if not user:
        return

    trip_id = data.get("trip_id") if isinstance(data, dict) else None
    if not trip_id:
        return

    room = f"trip_{trip_id}"
    await sio.emit(
        "typing_status",
        {
            "trip_id": trip_id,
            "user_id": user["id"],
            "user_name": f"{user.get('first_name', '')} {user.get('last_name', '')}".strip(),
            "is_typing": True,
        },
        room=room,
        skip_sid=sid,
    )


@sio.event
async def user_stopped_typing(sid, data):
    """Broadcast typing stopped indicator. Data: { trip_id: int }"""
    user = _get_user_from_sid(sid)
    if not user:
        return

    trip_id = data.get("trip_id") if isinstance(data, dict) else None
    if not trip_id:
        return

    room = f"trip_{trip_id}"
    await sio.emit(
        "typing_status",
        {
            "trip_id": trip_id,
            "user_id": user["id"],
            "user_name": f"{user.get('first_name', '')} {user.get('last_name', '')}".strip(),
            "is_typing": False,
        },
        room=room,
        skip_sid=sid,
    )


# ──────────────────────────────────────────────
# Read receipts
# ──────────────────────────────────────────────

@sio.event
async def mark_messages_read(sid, data):
    """Mark messages as read and broadcast. Data: { trip_id: int, message_ids: [int] }"""
    user = _get_user_from_sid(sid)
    if not user:
        return {"error": "Not authenticated"}

    trip_id = data.get("trip_id") if isinstance(data, dict) else None
    message_ids = data.get("message_ids", []) if isinstance(data, dict) else []

    if not trip_id or not message_ids:
        return {"error": "trip_id and message_ids required"}

    trip = _get_trip_sync(trip_id)
    if not trip:
        return {"error": "Trip not found"}

    if not _check_trip_access_sync(trip, user):
        return {"error": "Access denied"}

    conn = database.get_db_connection()
    cursor = conn.cursor()
    try:
        # Only mark messages belonging to this trip
        cursor.execute(
            """
            UPDATE messages SET read_by_recipient = TRUE
            WHERE id = ANY(%s) AND trip_id = %s
            """,
            (message_ids, trip_id),
        )
        updated = cursor.rowcount
        conn.commit()
    finally:
        cursor.close()
        conn.close()

    room = f"trip_{trip_id}"
    await sio.emit(
        "messages_read",
        {
            "trip_id": trip_id,
            "message_ids": message_ids,
            "read_by": user["id"],
        },
        room=room,
    )
    return {"status": "ok", "updated": updated}


# ──────────────────────────────────────────────
# Broadcast helpers (called from REST endpoints)
# ──────────────────────────────────────────────

async def broadcast_location_update(trip_id: int, location_data: dict):
    """Broadcast a location update to all subscribers of a trip room.

    ``location_data`` should contain at least: latitude, longitude, accuracy, timestamp, source.
    """
    room = f"trip_{trip_id}"
    payload = {"trip_id": trip_id, **location_data}
    await sio.emit("location_update", payload, room=room)


async def broadcast_trip_status(trip_id: int, status: str):
    """Broadcast a trip status change to all subscribers of a trip room."""
    room = f"trip_{trip_id}"
    await sio.emit(
        "trip_status_changed",
        {"trip_id": trip_id, "status": status},
        room=room,
    )

    # Look up client name for a meaningful push notification
    client_name = None
    try:
        conn = database.get_db_connection()
        cursor = conn.cursor()
        cursor.execute("SELECT client_name FROM trips WHERE id = %s", (trip_id,))
        row = cursor.fetchone()
        if row:
            client_name = row["client_name"]
        cursor.close()
        conn.close()
    except Exception:
        pass

    asyncio.ensure_future(
        notify_trip_status_changed(trip_id, status, client_name)
    )


async def broadcast_milestone_updated(trip_id: int, milestone_data: dict):
    """Broadcast a milestone update to all subscribers of a trip room."""
    room = f"trip_{trip_id}"
    await sio.emit(
        "milestone_updated",
        {"trip_id": trip_id, **milestone_data},
        room=room,
    )


async def broadcast_tracking_mode_changed(trip_id: int, mode: str):
    """Broadcast a tracking mode change (gps/flight) to all subscribers of a trip room.

    ``mode`` should be one of: 'gps', 'flight', 'unknown'.
    """
    room = f"trip_{trip_id}"
    await sio.emit(
        "tracking_mode_changed",
        {"trip_id": trip_id, "mode": mode},
        room=room,
    )
