"""Unit tests for push notification and flight tracking services.

Tests:
- Push notification token filtering (Expo tokens only)
- Push notification dispatch for messages and trip status
- Flight cache lookup and save
- Flight tracking auto-switch logic (GPS stale → flight → GPS resume)
- AviationStack API response parsing
"""

import pytest
from unittest.mock import patch, MagicMock, AsyncMock
from datetime import datetime, timedelta, timezone
import json


# ──────────────────────────────────────────────
# Push notification tests
# ──────────────────────────────────────────────

class TestPushNotifications:
    @pytest.mark.asyncio
    async def test_send_push_filters_non_expo_tokens(self):
        from app.push import send_push_notifications

        with patch("app.push.httpx.AsyncClient") as MockClient:
            mock_response = MagicMock()
            mock_response.status_code = 200
            mock_client = AsyncMock()
            mock_client.post = AsyncMock(return_value=mock_response)
            mock_client.__aenter__ = AsyncMock(return_value=mock_client)
            mock_client.__aexit__ = AsyncMock(return_value=None)
            MockClient.return_value = mock_client

            # Only Expo tokens should be sent
            tokens = [
                "ExponentPushToken[abc123]",
                "not-a-push-token",
                "ExpoPushToken[def456]",
                "fcm-token-xxx",
            ]
            await send_push_notifications(tokens, "Title", "Body")

            # Should have been called with only 2 Expo tokens
            mock_client.post.assert_called_once()
            call_json = mock_client.post.call_args[1]["json"]
            assert len(call_json) == 2
            assert call_json[0]["to"] == "ExponentPushToken[abc123]"
            assert call_json[1]["to"] == "ExpoPushToken[def456]"

    @pytest.mark.asyncio
    async def test_send_push_empty_tokens_skipped(self):
        from app.push import send_push_notifications

        with patch("app.push.httpx.AsyncClient") as MockClient:
            mock_client = AsyncMock()
            MockClient.return_value = mock_client

            await send_push_notifications([], "Title", "Body")
            mock_client.post.assert_not_called()

    @pytest.mark.asyncio
    async def test_send_push_no_expo_tokens_skipped(self):
        from app.push import send_push_notifications

        with patch("app.push.httpx.AsyncClient") as MockClient:
            mock_client = AsyncMock()
            MockClient.return_value = mock_client

            await send_push_notifications(["fcm-token", "apns-token"], "Title", "Body")
            # __aenter__ should not be called since we return early before creating client
            mock_client.__aenter__.assert_not_called()

    @pytest.mark.asyncio
    async def test_send_push_includes_data_payload(self):
        from app.push import send_push_notifications

        with patch("app.push.httpx.AsyncClient") as MockClient:
            mock_response = MagicMock()
            mock_response.status_code = 200
            mock_client = AsyncMock()
            mock_client.post = AsyncMock(return_value=mock_response)
            mock_client.__aenter__ = AsyncMock(return_value=mock_client)
            mock_client.__aexit__ = AsyncMock(return_value=None)
            MockClient.return_value = mock_client

            await send_push_notifications(
                ["ExponentPushToken[xxx]"],
                "Title",
                "Body",
                data={"type": "new_message", "trip_id": 1},
            )

            call_json = mock_client.post.call_args[1]["json"]
            assert call_json[0]["data"]["type"] == "new_message"
            assert call_json[0]["data"]["trip_id"] == 1

    @patch("app.database.get_db_connection")
    def test_get_push_tokens_excludes_sender(self, mock_get_conn):
        from app.push import _get_push_tokens_for_trip

        trip = {
            "assigned_agent_id": 2,
            "assigned_parent_id": 3,
            "assigned_clinician_id": 4,
        }
        admin_rows = [{"id": 1}]
        token_rows = [
            {"token": "ExponentPushToken[parent]", "user_id": 3},
            {"token": "ExponentPushToken[admin]", "user_id": 1},
        ]

        cursor = MagicMock()
        cursor.fetchone.return_value = trip
        cursor.fetchall.side_effect = [admin_rows, token_rows]
        conn = MagicMock()
        conn.cursor.return_value = cursor
        mock_get_conn.return_value = conn

        # Exclude sender_id=2 (agent)
        tokens = _get_push_tokens_for_trip(trip_id=1, exclude_user_id=2)
        assert len(tokens) == 2

    @pytest.mark.asyncio
    @patch("app.push.send_push_notifications", new_callable=AsyncMock)
    @patch("app.push._get_push_tokens_for_trip")
    async def test_notify_new_message(self, mock_get_tokens, mock_send):
        from app.push import notify_new_message

        mock_get_tokens.return_value = [
            {"token": "ExponentPushToken[parent]", "user_id": 3},
        ]

        await notify_new_message(
            trip_id=1, sender_id=2, sender_name="Transport Agent",
            message_text="We are 30 minutes away",
        )

        mock_send.assert_called_once()
        args = mock_send.call_args
        assert args[0][0] == ["ExponentPushToken[parent]"]
        assert "Transport Agent" in args[0][1]
        assert "30 minutes" in args[0][2]

    @pytest.mark.asyncio
    @patch("app.push.send_push_notifications", new_callable=AsyncMock)
    @patch("app.push._get_push_tokens_for_trip")
    async def test_notify_trip_status_changed(self, mock_get_tokens, mock_send):
        from app.push import notify_trip_status_changed

        mock_get_tokens.return_value = [
            {"token": "ExponentPushToken[admin]", "user_id": 1},
        ]

        await notify_trip_status_changed(
            trip_id=1, new_status="in_progress", client_name="John Doe",
        )

        mock_send.assert_called_once()
        args = mock_send.call_args
        assert "John Doe" in args[0][2]
        assert "started" in args[0][2]

    @pytest.mark.asyncio
    @patch("app.push.send_push_notifications", new_callable=AsyncMock)
    @patch("app.push._get_push_tokens_for_trip")
    async def test_notify_trip_completed(self, mock_get_tokens, mock_send):
        from app.push import notify_trip_status_changed

        mock_get_tokens.return_value = [
            {"token": "ExponentPushToken[parent]", "user_id": 3},
        ]

        await notify_trip_status_changed(
            trip_id=1, new_status="completed", client_name="Jane",
        )

        args = mock_send.call_args
        assert "complete" in args[0][2]


# ──────────────────────────────────────────────
# Flight tracking tests
# ──────────────────────────────────────────────

class TestFlightCacheAndTracking:
    @patch("app.database.get_db_connection")
    def test_get_cached_flight_returns_data(self, mock_get_conn):
        from app.flight import _get_cached_flight

        cached_data = {
            "flight_number": "AA100",
            "status": "active",
            "latitude": 35.0,
            "longitude": -119.0,
        }
        row = {
            "cached_data": cached_data,
            "cached_at": datetime.now(timezone.utc),
            "expires_at": datetime.now(timezone.utc) + timedelta(minutes=5),
        }

        cursor = MagicMock()
        cursor.fetchone.return_value = row
        conn = MagicMock()
        conn.cursor.return_value = cursor
        mock_get_conn.return_value = conn

        result = _get_cached_flight("AA100")
        assert result["status"] == "active"
        assert result["latitude"] == 35.0

    @patch("app.database.get_db_connection")
    def test_get_cached_flight_returns_none_when_missing(self, mock_get_conn):
        from app.flight import _get_cached_flight

        cursor = MagicMock()
        cursor.fetchone.return_value = None
        conn = MagicMock()
        conn.cursor.return_value = cursor
        mock_get_conn.return_value = conn

        result = _get_cached_flight("XX999")
        assert result is None

    @patch("app.database.get_db_connection")
    def test_save_flight_cache(self, mock_get_conn):
        from app.flight import _save_flight_cache

        cursor = MagicMock()
        conn = MagicMock()
        conn.cursor.return_value = cursor
        mock_get_conn.return_value = conn

        _save_flight_cache("AA100", "American Airlines", {"status": "active"})
        cursor.execute.assert_called_once()
        conn.commit.assert_called_once()

    @pytest.mark.asyncio
    @patch("app.flight._get_cached_flight")
    async def test_fetch_flight_status_uses_cache(self, mock_cache):
        from app.flight import fetch_flight_status

        mock_cache.return_value = {
            "flight_number": "AA100",
            "status": "active",
            "_cached_at": datetime.now(timezone.utc),
        }

        result = await fetch_flight_status("AA100")
        assert result["status"] == "active"
        assert "_cached_at" not in result  # Should be stripped

    @pytest.mark.asyncio
    @patch("app.flight.AVIATIONSTACK_API_KEY", "")
    @patch("app.flight._get_cached_flight")
    async def test_fetch_flight_no_api_key_returns_none(self, mock_cache):
        from app.flight import fetch_flight_status

        mock_cache.return_value = None
        result = await fetch_flight_status("AA100")
        assert result is None

    @pytest.mark.asyncio
    @patch("app.flight._save_flight_cache")
    @patch("app.flight.AVIATIONSTACK_API_KEY", "test-key")
    @patch("app.flight._get_cached_flight")
    async def test_fetch_flight_parses_api_response(self, mock_cache, mock_save_cache):
        from app.flight import fetch_flight_status

        mock_cache.return_value = None  # No cache

        api_response = {
            "data": [{
                "flight_status": "active",
                "airline": {"name": "American Airlines"},
                "departure": {
                    "airport": "Los Angeles International",
                    "gate": "B22",
                    "estimated": "2025-11-10T09:00:00",
                    "scheduled": "2025-11-10T08:45:00",
                },
                "arrival": {
                    "airport": "San Francisco International",
                    "gate": "C15",
                    "estimated": "2025-11-10T10:30:00",
                    "scheduled": "2025-11-10T10:15:00",
                },
                "live": {
                    "latitude": 36.5,
                    "longitude": -120.5,
                    "altitude": 35000,
                    "speed_horizontal": 550,
                    "is_ground": False,
                },
            }],
        }

        with patch("app.flight.httpx.AsyncClient") as MockClient:
            mock_response = MagicMock()
            mock_response.status_code = 200
            mock_response.json.return_value = api_response
            mock_client = AsyncMock()
            mock_client.get = AsyncMock(return_value=mock_response)
            mock_client.__aenter__ = AsyncMock(return_value=mock_client)
            mock_client.__aexit__ = AsyncMock(return_value=None)
            MockClient.return_value = mock_client

            result = await fetch_flight_status("AA100")
            assert result["status"] == "active"
            assert result["departure_airport"] == "Los Angeles International"
            assert result["altitude"] == 35000
            assert result["latitude"] == 36.5
            mock_save_cache.assert_called_once()

    @patch("app.database.get_db_connection")
    def test_is_gps_stale_true_when_old(self, mock_get_conn):
        from app.flight import _is_gps_stale

        cursor = MagicMock()
        cursor.fetchone.return_value = {"seconds_ago": 600}  # 10 minutes
        conn = MagicMock()
        conn.cursor.return_value = cursor
        mock_get_conn.return_value = conn

        assert _is_gps_stale(1) is True

    @patch("app.database.get_db_connection")
    def test_is_gps_stale_false_when_recent(self, mock_get_conn):
        from app.flight import _is_gps_stale

        cursor = MagicMock()
        cursor.fetchone.return_value = {"seconds_ago": 30}  # 30 seconds
        conn = MagicMock()
        conn.cursor.return_value = cursor
        mock_get_conn.return_value = conn

        assert _is_gps_stale(1) is False

    @patch("app.database.get_db_connection")
    def test_is_gps_stale_true_when_no_data(self, mock_get_conn):
        from app.flight import _is_gps_stale

        cursor = MagicMock()
        cursor.fetchone.return_value = None
        conn = MagicMock()
        conn.cursor.return_value = cursor
        mock_get_conn.return_value = conn

        assert _is_gps_stale(1) is True

    @pytest.mark.asyncio
    @patch("app.flight.fetch_flight_status", new_callable=AsyncMock)
    @patch("app.flight._is_gps_stale")
    @patch("app.database.get_db_connection")
    async def test_update_flight_tracking_switches_to_flight(
        self, mock_get_conn, mock_stale, mock_fetch
    ):
        from app.flight import update_flight_tracking

        trip = {
            "id": 1,
            "flight_number": "AA100",
            "airline": "American Airlines",
            "status": "in_progress",
        }

        # First call: get trip
        cursor1 = MagicMock()
        cursor1.fetchone.side_effect = [trip, {"source": "gps"}]
        conn1 = MagicMock()
        conn1.cursor.return_value = cursor1

        # Second call: insert flight location
        cursor2 = MagicMock()
        conn2 = MagicMock()
        conn2.cursor.return_value = cursor2

        mock_get_conn.side_effect = [conn1, conn2]
        mock_stale.return_value = True
        mock_fetch.return_value = {
            "status": "active",
            "latitude": 36.5,
            "longitude": -120.5,
        }

        result = await update_flight_tracking(1)
        assert result == "flight"

    @pytest.mark.asyncio
    @patch("app.flight._is_gps_stale")
    @patch("app.database.get_db_connection")
    async def test_update_flight_tracking_switches_back_to_gps(
        self, mock_get_conn, mock_stale
    ):
        from app.flight import update_flight_tracking

        trip = {
            "id": 1,
            "flight_number": "AA100",
            "airline": "American Airlines",
            "status": "in_progress",
        }
        cursor = MagicMock()
        cursor.fetchone.side_effect = [trip, {"source": "flight"}]
        conn = MagicMock()
        conn.cursor.return_value = cursor
        mock_get_conn.return_value = conn

        mock_stale.return_value = False  # GPS has resumed

        result = await update_flight_tracking(1)
        assert result == "gps"

    @pytest.mark.asyncio
    @patch("app.database.get_db_connection")
    async def test_update_flight_tracking_no_flight_number(self, mock_get_conn):
        from app.flight import update_flight_tracking

        trip = {"id": 1, "flight_number": None, "airline": None, "status": "in_progress"}
        cursor = MagicMock()
        cursor.fetchone.return_value = trip
        conn = MagicMock()
        conn.cursor.return_value = cursor
        mock_get_conn.return_value = conn

        result = await update_flight_tracking(1)
        assert result is None

    @pytest.mark.asyncio
    @patch("app.flight.update_flight_tracking", new_callable=AsyncMock)
    @patch("app.database.get_db_connection")
    async def test_update_all_flights(self, mock_get_conn, mock_update):
        from app.flight import update_all_flights

        cursor = MagicMock()
        cursor.fetchall.return_value = [{"id": 1}, {"id": 2}]
        conn = MagicMock()
        conn.cursor.return_value = cursor
        mock_get_conn.return_value = conn

        mock_update.side_effect = ["flight", None]

        changes = await update_all_flights()
        assert len(changes) == 1
        assert changes[0] == {"trip_id": 1, "mode": "flight"}
