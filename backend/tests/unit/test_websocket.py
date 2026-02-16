"""Tests for the Socket.io WebSocket server (backend/app/websocket.py).

These tests mock the database layer so they run without a live PostgreSQL
instance. They verify:
- Authentication on connect (JWT verification, user lookup)
- Trip room subscription with access control
- Chat message sending and broadcasting
- Typing indicators
- Read receipt broadcasting
- Broadcast helper functions
"""
import pytest
from unittest.mock import patch, MagicMock, AsyncMock
from datetime import datetime

from app.websocket import (
    sio,
    _authenticated_users,
    _check_trip_access_sync,
    _get_trip_sync,
    broadcast_location_update,
    broadcast_trip_status,
)


# ──────────────────────────────────────────────
# Helpers
# ──────────────────────────────────────────────

ADMIN_USER = {"id": 1, "email": "admin@iyt.com", "role": "admin", "first_name": "Admin", "last_name": "User"}
AGENT_USER = {"id": 2, "email": "agent@iyt.com", "role": "agent", "first_name": "Transport", "last_name": "Agent"}
PARENT_USER = {"id": 3, "email": "parent@iyt.com", "role": "parent", "first_name": "Parent", "last_name": "User"}
CLINICIAN_USER = {"id": 4, "email": "clinician@iyt.com", "role": "clinician", "first_name": "Dr", "last_name": "Smith"}
UNASSIGNED_AGENT = {"id": 5, "email": "agent2@iyt.com", "role": "agent", "first_name": "Other", "last_name": "Agent"}

SAMPLE_TRIP = {
    "id": 1,
    "client_name": "Test Client",
    "status": "scheduled",
    "assigned_agent_id": 2,
    "assigned_parent_id": 3,
    "assigned_clinician_id": 4,
    "flight_number": "AA100",
    "airline": "American Airlines",
}


def _mock_cursor_for_user(user_dict):
    """Return a mock cursor whose fetchone returns the given user dict."""
    cursor = MagicMock()
    cursor.fetchone.return_value = user_dict
    cursor.close = MagicMock()
    return cursor


def _mock_conn_for_user(user_dict):
    conn = MagicMock()
    conn.cursor.return_value = _mock_cursor_for_user(user_dict)
    conn.close = MagicMock()
    return conn


# ──────────────────────────────────────────────
# Unit tests for helper functions
# ──────────────────────────────────────────────

class TestCheckTripAccess:
    def test_admin_always_has_access(self):
        assert _check_trip_access_sync(SAMPLE_TRIP, ADMIN_USER) is True

    def test_assigned_agent_has_access(self):
        assert _check_trip_access_sync(SAMPLE_TRIP, AGENT_USER) is True

    def test_assigned_parent_has_access(self):
        assert _check_trip_access_sync(SAMPLE_TRIP, PARENT_USER) is True

    def test_assigned_clinician_has_access(self):
        assert _check_trip_access_sync(SAMPLE_TRIP, CLINICIAN_USER) is True

    def test_unassigned_user_denied(self):
        assert _check_trip_access_sync(SAMPLE_TRIP, UNASSIGNED_AGENT) is False


class TestGetTripSync:
    @patch("app.database.get_db_connection")
    def test_returns_trip(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.return_value = SAMPLE_TRIP
        conn = MagicMock()
        conn.cursor.return_value = cursor
        mock_get_conn.return_value = conn

        result = _get_trip_sync(1)
        assert result == SAMPLE_TRIP
        cursor.execute.assert_called_once()
        cursor.close.assert_called_once()
        conn.close.assert_called_once()

    @patch("app.database.get_db_connection")
    def test_returns_none_when_not_found(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.return_value = None
        conn = MagicMock()
        conn.cursor.return_value = cursor
        mock_get_conn.return_value = conn

        result = _get_trip_sync(99999)
        assert result is None


# ──────────────────────────────────────────────
# Connection lifecycle
# ──────────────────────────────────────────────

class TestConnect:
    @pytest.mark.asyncio
    @patch("app.database.get_db_connection")
    @patch("app.websocket.verify_token")
    async def test_connect_with_auth_dict(self, mock_verify, mock_get_conn):
        mock_verify.return_value = {"user_id": 2}
        mock_get_conn.return_value = _mock_conn_for_user(AGENT_USER)

        sid = "test-sid-1"
        _authenticated_users.pop(sid, None)

        handler = sio.handlers["/"]["connect"]
        await handler(sid, {"QUERY_STRING": ""}, {"token": "valid-jwt"})

        assert sid in _authenticated_users
        assert _authenticated_users[sid]["id"] == 2
        # Cleanup
        _authenticated_users.pop(sid, None)

    @pytest.mark.asyncio
    @patch("app.database.get_db_connection")
    @patch("app.websocket.verify_token")
    async def test_connect_with_query_string(self, mock_verify, mock_get_conn):
        mock_verify.return_value = {"user_id": 1}
        mock_get_conn.return_value = _mock_conn_for_user(ADMIN_USER)

        sid = "test-sid-qs"
        _authenticated_users.pop(sid, None)

        handler = sio.handlers["/"]["connect"]
        await handler(sid, {"QUERY_STRING": "token=jwt-from-qs"}, None)

        assert sid in _authenticated_users
        assert _authenticated_users[sid]["id"] == 1
        _authenticated_users.pop(sid, None)

    @pytest.mark.asyncio
    async def test_connect_no_token_refused(self):
        import socketio as sio_mod

        sid = "test-sid-notoken"
        handler = sio.handlers["/"]["connect"]
        with pytest.raises(sio_mod.exceptions.ConnectionRefusedError, match="Authentication required"):
            await handler(sid, {"QUERY_STRING": ""}, None)

    @pytest.mark.asyncio
    @patch("app.websocket.verify_token")
    async def test_connect_invalid_token_refused(self, mock_verify):
        from fastapi import HTTPException
        import socketio as sio_mod

        mock_verify.side_effect = HTTPException(status_code=401, detail="Invalid")

        sid = "test-sid-bad"
        handler = sio.handlers["/"]["connect"]
        with pytest.raises(sio_mod.exceptions.ConnectionRefusedError, match="Invalid token"):
            await handler(sid, {"QUERY_STRING": ""}, {"token": "bad-jwt"})

    @pytest.mark.asyncio
    async def test_disconnect_cleans_up(self):
        sid = "test-sid-disconnect"
        _authenticated_users[sid] = AGENT_USER

        handler = sio.handlers["/"]["disconnect"]
        await handler(sid)

        assert sid not in _authenticated_users


# ──────────────────────────────────────────────
# subscribe_trip / unsubscribe_trip
# ──────────────────────────────────────────────

class TestSubscribeTrip:
    @pytest.mark.asyncio
    @patch("app.websocket._get_trip_sync")
    async def test_subscribe_success(self, mock_get_trip):
        mock_get_trip.return_value = SAMPLE_TRIP
        sid = "sub-sid-1"
        _authenticated_users[sid] = AGENT_USER

        with patch.object(sio, "enter_room") as mock_enter:
            handler = sio.handlers["/"]["subscribe_trip"]
            result = await handler(sid, {"trip_id": 1})

            assert result["status"] == "subscribed"
            assert result["trip_id"] == 1
            mock_enter.assert_called_once_with(sid, "trip_1")

        _authenticated_users.pop(sid, None)

    @pytest.mark.asyncio
    async def test_subscribe_unauthenticated(self):
        sid = "sub-sid-unauth"
        _authenticated_users.pop(sid, None)

        handler = sio.handlers["/"]["subscribe_trip"]
        result = await handler(sid, {"trip_id": 1})
        assert result["error"] == "Not authenticated"

    @pytest.mark.asyncio
    @patch("app.websocket._get_trip_sync")
    async def test_subscribe_access_denied(self, mock_get_trip):
        mock_get_trip.return_value = SAMPLE_TRIP
        sid = "sub-sid-denied"
        _authenticated_users[sid] = UNASSIGNED_AGENT

        with patch.object(sio, "enter_room"):
            handler = sio.handlers["/"]["subscribe_trip"]
            result = await handler(sid, {"trip_id": 1})
            assert result["error"] == "Access denied"

        _authenticated_users.pop(sid, None)

    @pytest.mark.asyncio
    @patch("app.websocket._get_trip_sync")
    async def test_subscribe_trip_not_found(self, mock_get_trip):
        mock_get_trip.return_value = None
        sid = "sub-sid-404"
        _authenticated_users[sid] = ADMIN_USER

        handler = sio.handlers["/"]["subscribe_trip"]
        result = await handler(sid, {"trip_id": 9999})
        assert result["error"] == "Trip not found"

        _authenticated_users.pop(sid, None)

    @pytest.mark.asyncio
    async def test_subscribe_missing_trip_id(self):
        sid = "sub-sid-noid"
        _authenticated_users[sid] = ADMIN_USER

        handler = sio.handlers["/"]["subscribe_trip"]
        result = await handler(sid, {})
        assert result["error"] == "trip_id required"

        _authenticated_users.pop(sid, None)


class TestUnsubscribeTrip:
    @pytest.mark.asyncio
    async def test_unsubscribe_success(self):
        sid = "unsub-sid-1"

        with patch.object(sio, "leave_room") as mock_leave:
            handler = sio.handlers["/"]["unsubscribe_trip"]
            result = await handler(sid, {"trip_id": 1})
            assert result["status"] == "unsubscribed"
            mock_leave.assert_called_once_with(sid, "trip_1")

    @pytest.mark.asyncio
    async def test_unsubscribe_missing_trip_id(self):
        sid = "unsub-sid-noid"
        handler = sio.handlers["/"]["unsubscribe_trip"]
        result = await handler(sid, {})
        assert result["error"] == "trip_id required"


# ──────────────────────────────────────────────
# send_message
# ──────────────────────────────────────────────

class TestSendMessage:
    @pytest.mark.asyncio
    @patch("app.database.get_db_connection")
    @patch("app.websocket._get_trip_sync")
    async def test_send_message_success(self, mock_get_trip, mock_get_conn):
        mock_get_trip.return_value = SAMPLE_TRIP
        now = datetime(2025, 1, 15, 12, 0, 0)

        new_msg = {"id": 10, "trip_id": 1, "sender_id": 2, "message_text": "Hello",
                    "sent_at": now, "read_by_recipient": False}
        msg_with_sender = {**new_msg, "sender_name": "Transport Agent"}

        cursor = MagicMock()
        cursor.fetchone.side_effect = [new_msg, msg_with_sender]
        conn = MagicMock()
        conn.cursor.return_value = cursor
        mock_get_conn.return_value = conn

        sid = "msg-sid-1"
        _authenticated_users[sid] = AGENT_USER

        with patch.object(sio, "emit", new_callable=AsyncMock) as mock_emit:
            handler = sio.handlers["/"]["send_message"]
            result = await handler(sid, {"trip_id": 1, "message_text": "Hello"})

            assert result["id"] == 10
            assert result["message_text"] == "Hello"
            assert result["sender_name"] == "Transport Agent"

            mock_emit.assert_called_once()
            call_args = mock_emit.call_args
            assert call_args[0][0] == "new_message"
            assert call_args[1]["room"] == "trip_1"

        _authenticated_users.pop(sid, None)

    @pytest.mark.asyncio
    async def test_send_message_unauthenticated(self):
        sid = "msg-sid-unauth"
        handler = sio.handlers["/"]["send_message"]
        result = await handler(sid, {"trip_id": 1, "message_text": "Hi"})
        assert result["error"] == "Not authenticated"

    @pytest.mark.asyncio
    @patch("app.websocket._get_trip_sync")
    async def test_send_message_access_denied(self, mock_get_trip):
        mock_get_trip.return_value = SAMPLE_TRIP
        sid = "msg-sid-denied"
        _authenticated_users[sid] = UNASSIGNED_AGENT

        handler = sio.handlers["/"]["send_message"]
        result = await handler(sid, {"trip_id": 1, "message_text": "Nope"})
        assert result["error"] == "Access denied"

        _authenticated_users.pop(sid, None)

    @pytest.mark.asyncio
    async def test_send_message_empty_text(self):
        sid = "msg-sid-empty"
        _authenticated_users[sid] = AGENT_USER

        handler = sio.handlers["/"]["send_message"]
        result = await handler(sid, {"trip_id": 1, "message_text": "   "})
        assert result["error"] == "trip_id and message_text required"

        _authenticated_users.pop(sid, None)

    @pytest.mark.asyncio
    async def test_send_message_too_long(self):
        sid = "msg-sid-long"
        _authenticated_users[sid] = AGENT_USER

        handler = sio.handlers["/"]["send_message"]
        result = await handler(sid, {"trip_id": 1, "message_text": "x" * 5001})
        assert result["error"] == "Message text cannot exceed 5000 characters"

        _authenticated_users.pop(sid, None)


# ──────────────────────────────────────────────
# Typing indicators
# ──────────────────────────────────────────────

class TestTypingIndicators:
    @pytest.mark.asyncio
    async def test_user_typing(self):
        sid = "typing-sid-1"
        _authenticated_users[sid] = AGENT_USER

        with patch.object(sio, "emit", new_callable=AsyncMock) as mock_emit:
            handler = sio.handlers["/"]["user_typing"]
            await handler(sid, {"trip_id": 1})

            mock_emit.assert_called_once()
            args, kwargs = mock_emit.call_args
            assert args[0] == "typing_status"
            assert args[1]["is_typing"] is True
            assert args[1]["user_id"] == 2
            assert kwargs["skip_sid"] == sid

        _authenticated_users.pop(sid, None)

    @pytest.mark.asyncio
    async def test_user_stopped_typing(self):
        sid = "typing-sid-2"
        _authenticated_users[sid] = PARENT_USER

        with patch.object(sio, "emit", new_callable=AsyncMock) as mock_emit:
            handler = sio.handlers["/"]["user_stopped_typing"]
            await handler(sid, {"trip_id": 1})

            mock_emit.assert_called_once()
            args, kwargs = mock_emit.call_args
            assert args[0] == "typing_status"
            assert args[1]["is_typing"] is False

        _authenticated_users.pop(sid, None)

    @pytest.mark.asyncio
    async def test_typing_unauthenticated_ignored(self):
        sid = "typing-sid-unauth"
        with patch.object(sio, "emit", new_callable=AsyncMock) as mock_emit:
            handler = sio.handlers["/"]["user_typing"]
            await handler(sid, {"trip_id": 1})
            mock_emit.assert_not_called()


# ──────────────────────────────────────────────
# mark_messages_read
# ──────────────────────────────────────────────

class TestMarkMessagesRead:
    @pytest.mark.asyncio
    @patch("app.database.get_db_connection")
    @patch("app.websocket._get_trip_sync")
    async def test_mark_read_success(self, mock_get_trip, mock_get_conn):
        mock_get_trip.return_value = SAMPLE_TRIP

        cursor = MagicMock()
        cursor.rowcount = 3
        conn = MagicMock()
        conn.cursor.return_value = cursor
        mock_get_conn.return_value = conn

        sid = "read-sid-1"
        _authenticated_users[sid] = PARENT_USER

        with patch.object(sio, "emit", new_callable=AsyncMock) as mock_emit:
            handler = sio.handlers["/"]["mark_messages_read"]
            result = await handler(sid, {"trip_id": 1, "message_ids": [1, 2, 3]})

            assert result["status"] == "ok"
            assert result["updated"] == 3

            mock_emit.assert_called_once()
            args, kwargs = mock_emit.call_args
            assert args[0] == "messages_read"
            assert args[1]["message_ids"] == [1, 2, 3]
            assert args[1]["read_by"] == 3

        _authenticated_users.pop(sid, None)

    @pytest.mark.asyncio
    async def test_mark_read_unauthenticated(self):
        sid = "read-sid-unauth"
        handler = sio.handlers["/"]["mark_messages_read"]
        result = await handler(sid, {"trip_id": 1, "message_ids": [1]})
        assert result["error"] == "Not authenticated"

    @pytest.mark.asyncio
    @patch("app.websocket._get_trip_sync")
    async def test_mark_read_access_denied(self, mock_get_trip):
        mock_get_trip.return_value = SAMPLE_TRIP
        sid = "read-sid-denied"
        _authenticated_users[sid] = UNASSIGNED_AGENT

        handler = sio.handlers["/"]["mark_messages_read"]
        result = await handler(sid, {"trip_id": 1, "message_ids": [1]})
        assert result["error"] == "Access denied"

        _authenticated_users.pop(sid, None)


# ──────────────────────────────────────────────
# Broadcast helpers
# ──────────────────────────────────────────────

class TestBroadcastHelpers:
    @pytest.mark.asyncio
    async def test_broadcast_location_update(self):
        with patch.object(sio, "emit", new_callable=AsyncMock) as mock_emit:
            await broadcast_location_update(1, {
                "latitude": 34.05,
                "longitude": -118.24,
                "accuracy": 10.0,
                "timestamp": "2025-01-15T12:00:00",
                "source": "gps",
            })

            mock_emit.assert_called_once()
            args, kwargs = mock_emit.call_args
            assert args[0] == "location_update"
            assert args[1]["trip_id"] == 1
            assert args[1]["latitude"] == 34.05
            assert kwargs["room"] == "trip_1"

    @pytest.mark.asyncio
    async def test_broadcast_trip_status(self):
        with patch.object(sio, "emit", new_callable=AsyncMock) as mock_emit:
            await broadcast_trip_status(1, "in_progress")

            mock_emit.assert_called_once()
            args, kwargs = mock_emit.call_args
            assert args[0] == "trip_status_changed"
            assert args[1]["trip_id"] == 1
            assert args[1]["status"] == "in_progress"
            assert kwargs["room"] == "trip_1"
