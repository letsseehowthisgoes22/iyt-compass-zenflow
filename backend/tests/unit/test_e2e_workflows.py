"""End-to-end workflow tests for the IYT Compass backend.

These tests exercise full API workflows by using FastAPI's TestClient
with mocked database connections. They verify:
- Complete agent workflow: login → view trips → start transport → GPS → end transport
- Complete parent/clinician workflow: login → view trip → view location → messages
- Complete admin workflow: login → create trip → assign → manage → monitor
- Access control enforcement across roles
- Pydantic model validation
- Flight tracking auto-switch logic
- Push notification dispatch logic
- Offline batch location upload
"""

import pytest
from unittest.mock import patch, MagicMock, AsyncMock
from datetime import datetime, timedelta, timezone
from decimal import Decimal
import json

# Mock the database before importing app
from tests.unit.conftest import *  # noqa: use unit conftest (no-op DB fixtures)
from app.auth import hash_password


# ──────────────────────────────────────────────
# Helpers
# ──────────────────────────────────────────────

# Pre-hashed passwords for mock users (authenticate_user now fetches the hash from DB)
_ADMIN_PW_HASH = hash_password("admin123")
_AGENT_PW_HASH = hash_password("agent123")
_PARENT_PW_HASH = hash_password("parent123")
_CLINICIAN_PW_HASH = hash_password("clinician123")

ADMIN_USER = {"id": 1, "email": "admin@iyt.com", "password": _ADMIN_PW_HASH, "role": "admin", "first_name": "Admin", "last_name": "User"}
AGENT_USER = {"id": 2, "email": "agent@iyt.com", "password": _AGENT_PW_HASH, "role": "agent", "first_name": "Transport", "last_name": "Agent"}
PARENT_USER = {"id": 3, "email": "parent@iyt.com", "password": _PARENT_PW_HASH, "role": "parent", "first_name": "Parent", "last_name": "User"}
CLINICIAN_USER = {"id": 4, "email": "clinician@iyt.com", "password": _CLINICIAN_PW_HASH, "role": "clinician", "first_name": "Dr", "last_name": "Smith"}
UNASSIGNED_AGENT = {"id": 5, "email": "agent2@iyt.com", "password": _AGENT_PW_HASH, "role": "agent", "first_name": "Other", "last_name": "Agent"}

NOW = datetime(2025, 11, 10, 9, 0, 0)

SAMPLE_TRIP = {
    "id": 1,
    "client_name": "Test Client",
    "pickup_location": "123 Main St",
    "dropoff_location": "456 Oak Ave",
    "pickup_lat": Decimal("34.05220000"),
    "pickup_lng": Decimal("-118.24370000"),
    "dropoff_lat": Decimal("37.77490000"),
    "dropoff_lng": Decimal("-122.41940000"),
    "scheduled_start": NOW,
    "scheduled_end": NOW + timedelta(hours=8),
    "actual_start": None,
    "actual_end": None,
    "status": "scheduled",
    "flight_number": "AA100",
    "airline": "American Airlines",
    "assigned_agent_id": 2,
    "assigned_parent_id": 3,
    "assigned_clinician_id": 4,
    "clinician_name": "Dr Smith",
    "clinician_phone": "555-0100",
    "clinician_email": "smith@clinic.com",
    "additional_info": None,
    "created_by_id": 1,
    "created_at": NOW,
    "updated_at": NOW,
    "agent_name": "Transport Agent",
    "parent_name": "Parent User",
    "assigned_clinician_name": "Dr Smith",
}

SAMPLE_LOCATION = {
    "id": 1,
    "trip_id": 1,
    "agent_id": 2,
    "latitude": Decimal("34.05220000"),
    "longitude": Decimal("-118.24370000"),
    "accuracy": Decimal("10.00"),
    "timestamp": NOW,
    "source": "gps",
}

SAMPLE_MESSAGE = {
    "id": 1,
    "trip_id": 1,
    "sender_id": 2,
    "message_text": "ETA 30 minutes",
    "sent_at": NOW,
    "read_by_recipient": False,
    "sender_name": "Transport Agent",
}

SAMPLE_DOCUMENT = {
    "id": 1,
    "trip_id": 1,
    "uploaded_by_id": 1,
    "filename": "consent.pdf",
    "file_url": "/uploads/trip_1/abc123_consent.pdf",
    "file_type": "application/pdf",
    "file_size": 1024,
    "uploaded_at": NOW,
    "uploader_name": "Admin User",
}

SAMPLE_DEVICE_TOKEN = {
    "id": 1,
    "user_id": 2,
    "token": "ExponentPushToken[test123]",
    "device_type": "ios",
    "created_at": NOW,
}


def _make_mock_cursor(returns=None, fetchall_returns=None):
    """Create a mock cursor with configurable fetchone/fetchall returns."""
    cursor = MagicMock()
    if returns is not None:
        if isinstance(returns, list):
            cursor.fetchone.side_effect = returns
        else:
            cursor.fetchone.return_value = returns
    if fetchall_returns is not None:
        cursor.fetchall.return_value = fetchall_returns
    cursor.rowcount = 1
    return cursor


def _make_mock_conn(cursor):
    """Wrap a mock cursor in a mock connection."""
    conn = MagicMock()
    conn.cursor.return_value = cursor
    return conn


def _make_token(user_dict):
    """Create a real JWT token for testing."""
    from app.auth import create_access_token
    return create_access_token({
        "user_id": user_dict["id"],
        "email": user_dict["email"],
        "role": user_dict["role"],
    })


def _auth_header(token):
    return {"Authorization": f"Bearer {token}"}


# ──────────────────────────────────────────────
# Pydantic model validation tests
# ──────────────────────────────────────────────

class TestPydanticModels:
    def test_message_create_rejects_empty(self):
        from app.models import MessageCreate
        with pytest.raises(Exception):
            MessageCreate(message_text="   ")

    def test_message_create_rejects_too_long(self):
        from app.models import MessageCreate
        with pytest.raises(Exception):
            MessageCreate(message_text="x" * 5001)

    def test_message_create_strips_whitespace(self):
        from app.models import MessageCreate
        msg = MessageCreate(message_text="  hello  ")
        assert msg.message_text == "hello"

    def test_batch_location_rejects_empty(self):
        from app.models import BatchLocationUpdate
        with pytest.raises(Exception):
            BatchLocationUpdate(locations=[])

    def test_batch_location_rejects_too_many(self):
        from app.models import BatchLocationUpdate, LocationUpdate
        locs = [LocationUpdate(latitude=34.0, longitude=-118.0) for _ in range(1001)]
        with pytest.raises(Exception):
            BatchLocationUpdate(locations=locs)

    def test_device_token_rejects_empty(self):
        from app.models import DeviceTokenRegister
        with pytest.raises(Exception):
            DeviceTokenRegister(token="   ")

    def test_device_token_rejects_invalid_type(self):
        from app.models import DeviceTokenRegister
        with pytest.raises(Exception):
            DeviceTokenRegister(token="token123", device_type="windows")

    def test_device_token_accepts_valid(self):
        from app.models import DeviceTokenRegister
        dt = DeviceTokenRegister(token="ExponentPushToken[xxx]", device_type="ios")
        assert dt.device_type == "ios"

    def test_location_update_optional_fields(self):
        from app.models import LocationUpdate
        loc = LocationUpdate(latitude=34.05, longitude=-118.24)
        assert loc.accuracy is None
        assert loc.timestamp is None

    def test_trip_create_minimal(self):
        from app.models import TripCreate
        trip = TripCreate(
            client_name="Test",
            pickup_location="A",
            dropoff_location="B",
            scheduled_start=datetime.now()
        )
        assert trip.flight_number is None
        assert trip.assigned_agent_id is None

    def test_trip_update_all_optional(self):
        from app.models import TripUpdate
        update = TripUpdate()
        assert update.client_name is None
        assert update.status is None

    def test_flight_status_response_all_optional(self):
        from app.models import FlightStatusResponse
        resp = FlightStatusResponse()
        assert resp.flight_number is None
        assert resp.altitude is None


# ──────────────────────────────────────────────
# Auth flow tests
# ──────────────────────────────────────────────

class TestAuthFlow:
    """Test the JWT authentication lifecycle."""

    def test_create_and_verify_token(self):
        from app.auth import create_access_token, verify_token
        token = create_access_token({"user_id": 1, "email": "admin@iyt.com", "role": "admin"})
        payload = verify_token(token)
        assert payload["user_id"] == 1
        assert payload["role"] == "admin"

    def test_expired_token_rejected(self):
        from app.auth import verify_token, JWT_SECRET, JWT_ALGORITHM
        from jose import jwt as jose_jwt
        from fastapi import HTTPException

        expired_payload = {
            "user_id": 1,
            "exp": datetime.utcnow() - timedelta(hours=1),
        }
        token = jose_jwt.encode(expired_payload, JWT_SECRET, algorithm=JWT_ALGORITHM)
        with pytest.raises(HTTPException) as exc_info:
            verify_token(token)
        assert exc_info.value.status_code == 401

    def test_invalid_token_rejected(self):
        from app.auth import verify_token
        from fastapi import HTTPException
        with pytest.raises(HTTPException):
            verify_token("not.a.valid.token")

    @patch("app.database.get_db_connection")
    def test_login_success(self, mock_get_conn):
        cursor = _make_mock_cursor(returns=ADMIN_USER)
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        resp = client.post("/api/auth/login", json={
            "email": "admin@iyt.com",
            "password": "admin123",
        })
        assert resp.status_code == 200
        data = resp.json()
        assert "token" in data
        assert data["user"]["email"] == "admin@iyt.com"
        assert data["user"]["role"] == "admin"

    def test_login_invalid_credentials(self):
        """authenticate_user returns None for bad credentials → 401."""
        from app.auth import authenticate_user
        conn = MagicMock()
        cursor = MagicMock()
        cursor.fetchone.return_value = None
        conn.cursor.return_value = cursor
        result = authenticate_user("admin@iyt.com", "wrongpassword", conn)
        assert result is None

    @patch("app.database.get_db_connection")
    def test_get_me_authenticated(self, mock_get_conn):
        cursor = _make_mock_cursor(returns=AGENT_USER)
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(AGENT_USER)
        resp = client.get("/api/auth/me", headers=_auth_header(token))
        assert resp.status_code == 200
        assert resp.json()["role"] == "agent"

    @patch("app.main.init_db")
    def test_get_me_unauthenticated(self, mock_init):
        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        resp = client.get("/api/auth/me")
        # HTTPBearer returns 403 when no credentials provided
        assert resp.status_code in (401, 403)


# ──────────────────────────────────────────────
# Agent workflow: view trips → start transport → GPS → end
# ──────────────────────────────────────────────

class TestAgentWorkflow:
    """Test the full transport agent workflow."""

    @patch("app.database.get_db_connection")
    def test_agent_can_list_assigned_trips(self, mock_get_conn):
        trip_with_agent = {**SAMPLE_TRIP}
        cursor = _make_mock_cursor(fetchall_returns=[trip_with_agent])
        # First call for user lookup, then for query
        cursor.fetchone.return_value = AGENT_USER
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(AGENT_USER)
        resp = client.get("/api/trips", headers=_auth_header(token))
        assert resp.status_code == 200
        trips = resp.json()
        assert isinstance(trips, list)

    @patch("app.routes.location.broadcast_location_update", new_callable=AsyncMock)
    @patch("app.routes.location.broadcast_trip_status", new_callable=AsyncMock)
    @patch("app.database.get_db_connection")
    def test_agent_posts_location_starts_trip(self, mock_get_conn, mock_broadcast_status, mock_broadcast_loc):
        """Posting first location to a scheduled trip should transition to in_progress."""
        trip_scheduled = {**SAMPLE_TRIP, "status": "scheduled"}
        cursor = MagicMock()
        # get_current_user fetchone → agent user
        # get trip fetchone → scheduled trip
        # insert location fetchone → location
        cursor.fetchone.side_effect = [AGENT_USER, trip_scheduled, SAMPLE_LOCATION]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(AGENT_USER)
        resp = client.post(
            "/api/trips/1/location",
            json={"latitude": 34.052, "longitude": -118.244, "accuracy": 10.0},
            headers=_auth_header(token),
        )
        assert resp.status_code == 201
        # Verify UPDATE query was called (status change)
        update_calls = [c for c in cursor.execute.call_args_list if "UPDATE trips" in str(c)]
        assert len(update_calls) >= 1

    @patch("app.database.get_db_connection")
    def test_agent_invalid_coordinates_rejected(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.side_effect = [AGENT_USER, {**SAMPLE_TRIP}]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(AGENT_USER)
        resp = client.post(
            "/api/trips/1/location",
            json={"latitude": 999.0, "longitude": -118.244},
            headers=_auth_header(token),
        )
        assert resp.status_code == 400

    @patch("app.routes.location.broadcast_location_update", new_callable=AsyncMock)
    @patch("app.database.get_db_connection")
    def test_batch_location_upload(self, mock_get_conn, mock_broadcast):
        """Simulate offline buffer flush with batch upload."""
        trip_in_progress = {**SAMPLE_TRIP, "status": "in_progress"}
        cursor = MagicMock()
        cursor.fetchone.side_effect = [AGENT_USER, trip_in_progress,
                                        SAMPLE_LOCATION, SAMPLE_LOCATION, SAMPLE_LOCATION]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(AGENT_USER)
        resp = client.post(
            "/api/trips/1/location/batch",
            json={"locations": [
                {"latitude": 34.052, "longitude": -118.244, "accuracy": 10.0},
                {"latitude": 34.053, "longitude": -118.245, "accuracy": 8.0},
                {"latitude": 34.054, "longitude": -118.246, "accuracy": 12.0},
            ]},
            headers=_auth_header(token),
        )
        assert resp.status_code == 200
        assert resp.json()["count"] == 3

    @patch("app.routes.location.broadcast_location_update", new_callable=AsyncMock)
    @patch("app.database.get_db_connection")
    def test_batch_skips_invalid_coords(self, mock_get_conn, mock_broadcast):
        trip = {**SAMPLE_TRIP, "status": "in_progress"}
        cursor = MagicMock()
        cursor.fetchone.side_effect = [AGENT_USER, trip, SAMPLE_LOCATION]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(AGENT_USER)
        resp = client.post(
            "/api/trips/1/location/batch",
            json={"locations": [
                {"latitude": 34.052, "longitude": -118.244},  # valid
                {"latitude": 999.0, "longitude": -118.244},   # invalid lat
            ]},
            headers=_auth_header(token),
        )
        assert resp.status_code == 200
        assert resp.json()["count"] == 1


# ──────────────────────────────────────────────
# Parent/Clinician workflow: view trip → location → messages
# ──────────────────────────────────────────────

class TestViewerWorkflow:
    """Test the parent/clinician viewer workflow."""

    @patch("app.database.get_db_connection")
    def test_parent_can_view_assigned_trip(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.side_effect = [PARENT_USER, SAMPLE_TRIP]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(PARENT_USER)
        resp = client.get("/api/trips/1", headers=_auth_header(token))
        assert resp.status_code == 200
        assert resp.json()["client_name"] == "Test Client"

    @patch("app.database.get_db_connection")
    def test_clinician_can_view_assigned_trip(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.side_effect = [CLINICIAN_USER, SAMPLE_TRIP]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(CLINICIAN_USER)
        resp = client.get("/api/trips/1", headers=_auth_header(token))
        assert resp.status_code == 200

    @patch("app.database.get_db_connection")
    def test_unassigned_user_denied_trip(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.side_effect = [UNASSIGNED_AGENT, SAMPLE_TRIP]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(UNASSIGNED_AGENT)
        resp = client.get("/api/trips/1", headers=_auth_header(token))
        assert resp.status_code == 403

    @patch("app.database.get_db_connection")
    def test_parent_can_view_latest_location(self, mock_get_conn):
        location_with_age = {**SAMPLE_LOCATION, "seconds_ago": 15.0}
        cursor = MagicMock()
        cursor.fetchone.side_effect = [PARENT_USER, SAMPLE_TRIP, location_with_age]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(PARENT_USER)
        resp = client.get("/api/trips/1/location/latest", headers=_auth_header(token))
        assert resp.status_code == 200
        assert "latitude" in resp.json()

    @patch("app.database.get_db_connection")
    def test_parent_can_view_location_history(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.side_effect = [PARENT_USER, SAMPLE_TRIP]
        cursor.fetchall.return_value = [
            {"latitude": Decimal("34.052"), "longitude": Decimal("-118.244"), "accuracy": Decimal("10"), "timestamp": NOW},
            {"latitude": Decimal("34.053"), "longitude": Decimal("-118.245"), "accuracy": Decimal("8"), "timestamp": NOW},
        ]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(PARENT_USER)
        resp = client.get("/api/trips/1/location/history", headers=_auth_header(token))
        assert resp.status_code == 200
        assert len(resp.json()["locations"]) == 2

    @patch("app.database.get_db_connection")
    def test_parent_can_view_messages(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.side_effect = [PARENT_USER, SAMPLE_TRIP]
        cursor.fetchall.return_value = [SAMPLE_MESSAGE]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(PARENT_USER)
        resp = client.get("/api/trips/1/messages", headers=_auth_header(token))
        assert resp.status_code == 200
        msgs = resp.json()
        assert len(msgs) == 1
        assert msgs[0]["message_text"] == "ETA 30 minutes"

    @patch("app.routes.messages.notify_new_message", new_callable=AsyncMock)
    @patch("app.database.get_db_connection")
    def test_parent_can_send_message(self, mock_get_conn, mock_notify):
        cursor = MagicMock()
        cursor.fetchone.side_effect = [PARENT_USER, SAMPLE_TRIP, SAMPLE_MESSAGE,
                                        {**SAMPLE_MESSAGE, "sender_id": 3, "sender_name": "Parent User"}]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(PARENT_USER)
        resp = client.post(
            "/api/trips/1/messages",
            json={"message_text": "How is my child?"},
            headers=_auth_header(token),
        )
        assert resp.status_code == 201

    @patch("app.database.get_db_connection")
    def test_parent_can_view_documents(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.side_effect = [PARENT_USER, SAMPLE_TRIP]
        cursor.fetchall.return_value = [SAMPLE_DOCUMENT]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(PARENT_USER)
        resp = client.get("/api/trips/1/documents", headers=_auth_header(token))
        assert resp.status_code == 200
        docs = resp.json()
        assert len(docs) == 1
        assert docs[0]["filename"] == "consent.pdf"


# ──────────────────────────────────────────────
# Admin workflow: create trip → manage → monitor
# ──────────────────────────────────────────────

class TestAdminWorkflow:
    """Test the admin management workflow."""

    @patch("app.database.get_db_connection")
    def test_admin_can_create_trip(self, mock_get_conn):
        new_trip = {**SAMPLE_TRIP, "id": 2}
        cursor = MagicMock()
        cursor.fetchone.side_effect = [ADMIN_USER, new_trip, new_trip]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(ADMIN_USER)
        resp = client.post("/api/trips", json={
            "client_name": "Test Client 2",
            "pickup_location": "A",
            "dropoff_location": "B",
            "scheduled_start": NOW.isoformat(),
        }, headers=_auth_header(token))
        assert resp.status_code == 201

    @patch("app.database.get_db_connection")
    def test_non_admin_cannot_create_trip(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.return_value = AGENT_USER
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(AGENT_USER)
        resp = client.post("/api/trips", json={
            "client_name": "Test",
            "pickup_location": "A",
            "dropoff_location": "B",
            "scheduled_start": NOW.isoformat(),
        }, headers=_auth_header(token))
        assert resp.status_code == 403

    @patch("app.routes.trips.broadcast_trip_status", new_callable=AsyncMock)
    @patch("app.database.get_db_connection")
    def test_admin_can_update_trip_status(self, mock_get_conn, mock_broadcast):
        existing = {**SAMPLE_TRIP, "status": "scheduled"}
        updated = {**SAMPLE_TRIP, "status": "in_progress"}
        cursor = MagicMock()
        cursor.fetchone.side_effect = [ADMIN_USER, existing, updated]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(ADMIN_USER)
        resp = client.put("/api/trips/1", json={"status": "in_progress"}, headers=_auth_header(token))
        assert resp.status_code == 200

    @patch("app.database.get_db_connection")
    def test_admin_can_delete_trip(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.side_effect = [ADMIN_USER, SAMPLE_TRIP]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(ADMIN_USER)
        resp = client.delete("/api/trips/1", headers=_auth_header(token))
        assert resp.status_code == 200

    @patch("app.database.get_db_connection")
    def test_non_admin_cannot_delete_trip(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.return_value = AGENT_USER
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(AGENT_USER)
        resp = client.delete("/api/trips/1", headers=_auth_header(token))
        assert resp.status_code == 403

    @patch("app.database.get_db_connection")
    def test_admin_can_list_all_trips(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.return_value = ADMIN_USER
        cursor.fetchall.return_value = [SAMPLE_TRIP]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(ADMIN_USER)
        resp = client.get("/api/trips", headers=_auth_header(token))
        assert resp.status_code == 200

    @patch("app.database.get_db_connection")
    def test_admin_can_list_users(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.return_value = ADMIN_USER
        cursor.fetchall.return_value = [ADMIN_USER, AGENT_USER, PARENT_USER, CLINICIAN_USER]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(ADMIN_USER)
        resp = client.get("/api/users", headers=_auth_header(token))
        assert resp.status_code == 200
        assert len(resp.json()) == 4

    @patch("app.database.get_db_connection")
    def test_admin_can_filter_users_by_role(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.return_value = ADMIN_USER
        cursor.fetchall.return_value = [AGENT_USER]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(ADMIN_USER)
        resp = client.get("/api/users?role=agent", headers=_auth_header(token))
        assert resp.status_code == 200

    @patch("app.database.get_db_connection")
    def test_non_admin_cannot_list_users(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.return_value = PARENT_USER
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(PARENT_USER)
        resp = client.get("/api/users", headers=_auth_header(token))
        assert resp.status_code == 403


# ──────────────────────────────────────────────
# Message read receipts and unread counts
# ──────────────────────────────────────────────

class TestMessageReadReceipts:
    @patch("app.database.get_db_connection")
    def test_mark_message_read(self, mock_get_conn):
        msg = {**SAMPLE_MESSAGE, "trip_id": 1}
        cursor = MagicMock()
        cursor.fetchone.side_effect = [PARENT_USER, msg, SAMPLE_TRIP]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(PARENT_USER)
        resp = client.put("/api/messages/1/read", headers=_auth_header(token))
        assert resp.status_code == 200

    @patch("app.database.get_db_connection")
    def test_mark_nonexistent_message(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.side_effect = [ADMIN_USER, None]  # user, then message not found
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(ADMIN_USER)
        resp = client.put("/api/messages/99999/read", headers=_auth_header(token))
        assert resp.status_code == 404

    @patch("app.database.get_db_connection")
    def test_unread_count(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.side_effect = [PARENT_USER, SAMPLE_TRIP, {"count": 3}]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(PARENT_USER)
        resp = client.get("/api/trips/1/messages/unread", headers=_auth_header(token))
        assert resp.status_code == 200
        assert resp.json()["count"] == 3


# ──────────────────────────────────────────────
# Device token (push notification) registration
# ──────────────────────────────────────────────

class TestDeviceTokenRegistration:
    @patch("app.database.get_db_connection")
    def test_register_device_token(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.side_effect = [AGENT_USER, SAMPLE_DEVICE_TOKEN]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(AGENT_USER)
        resp = client.post("/api/devices/register", json={
            "token": "ExponentPushToken[test123]",
            "device_type": "ios",
        }, headers=_auth_header(token))
        assert resp.status_code == 201
        assert resp.json()["token"] == "ExponentPushToken[test123]"

    @patch("app.database.get_db_connection")
    def test_unregister_device_token(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.return_value = AGENT_USER
        cursor.rowcount = 1
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(AGENT_USER)
        resp = client.delete(
            "/api/devices/ExponentPushToken[test123]",
            headers=_auth_header(token),
        )
        assert resp.status_code == 200

    @patch("app.database.get_db_connection")
    def test_unregister_nonexistent_token(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.return_value = AGENT_USER
        cursor.rowcount = 0
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(AGENT_USER)
        resp = client.delete(
            "/api/devices/nonexistent",
            headers=_auth_header(token),
        )
        assert resp.status_code == 404

    def test_empty_token_rejected(self):
        """DeviceTokenRegister Pydantic model rejects empty tokens."""
        from app.models import DeviceTokenRegister
        with pytest.raises(Exception):
            DeviceTokenRegister(token="   ", device_type="ios")

    def test_invalid_device_type_rejected(self):
        """DeviceTokenRegister Pydantic model rejects invalid device types."""
        from app.models import DeviceTokenRegister
        with pytest.raises(Exception):
            DeviceTokenRegister(token="ExponentPushToken[x]", device_type="windows")


# ──────────────────────────────────────────────
# Flight tracking
# ──────────────────────────────────────────────

class TestFlightTracking:
    @patch("app.routes.flight.fetch_flight_from_api", new_callable=AsyncMock)
    @patch("app.database.get_db_connection")
    def test_get_flight_status_with_cached_data(self, mock_get_conn, mock_fetch):
        mock_fetch.return_value = {
            "flight_number": "AA100",
            "airline": "American Airlines",
            "status": "active",
            "departure_airport": "LAX",
            "arrival_airport": "SFO",
        }

        cursor = MagicMock()
        cursor.fetchone.side_effect = [ADMIN_USER, {**SAMPLE_TRIP}]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(ADMIN_USER)
        resp = client.get("/api/trips/1/flight", headers=_auth_header(token))
        assert resp.status_code == 200
        data = resp.json()
        assert data["flight_number"] == "AA100"
        assert data["status"] == "active"

    @patch("app.routes.flight.fetch_flight_from_api", new_callable=AsyncMock)
    @patch("app.database.get_db_connection")
    def test_get_flight_status_unknown_when_no_data(self, mock_get_conn, mock_fetch):
        mock_fetch.return_value = None

        cursor = MagicMock()
        cursor.fetchone.side_effect = [ADMIN_USER, {**SAMPLE_TRIP}]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(ADMIN_USER)
        resp = client.get("/api/trips/1/flight", headers=_auth_header(token))
        assert resp.status_code == 200
        assert resp.json()["status"] == "unknown"

    @patch("app.database.get_db_connection")
    def test_no_flight_number_returns_404(self, mock_get_conn):
        trip_no_flight = {**SAMPLE_TRIP, "flight_number": None}
        cursor = MagicMock()
        cursor.fetchone.side_effect = [ADMIN_USER, trip_no_flight]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(ADMIN_USER)
        resp = client.get("/api/trips/1/flight", headers=_auth_header(token))
        assert resp.status_code == 404


# ──────────────────────────────────────────────
# Health check
# ──────────────────────────────────────────────

class TestHealthCheck:
    def test_healthz(self):
        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        resp = client.get("/healthz")
        assert resp.status_code == 200
        assert resp.json() == {"status": "ok"}


# ──────────────────────────────────────────────
# Trip not found scenarios
# ──────────────────────────────────────────────

class TestTripNotFound:
    @patch("app.database.get_db_connection")
    def test_get_nonexistent_trip(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.side_effect = [ADMIN_USER, None]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(ADMIN_USER)
        resp = client.get("/api/trips/99999", headers=_auth_header(token))
        assert resp.status_code == 404

    @patch("app.database.get_db_connection")
    def test_post_location_nonexistent_trip(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.side_effect = [AGENT_USER, None]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(AGENT_USER)
        resp = client.post(
            "/api/trips/99999/location",
            json={"latitude": 34.0, "longitude": -118.0},
            headers=_auth_header(token),
        )
        assert resp.status_code == 404

    @patch("app.database.get_db_connection")
    def test_get_messages_nonexistent_trip(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.side_effect = [ADMIN_USER, None]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(ADMIN_USER)
        resp = client.get("/api/trips/99999/messages", headers=_auth_header(token))
        assert resp.status_code == 404


# ──────────────────────────────────────────────
# Access control edge cases
# ──────────────────────────────────────────────

class TestAccessControl:
    @patch("app.database.get_db_connection")
    def test_parent_cannot_post_location(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.side_effect = [PARENT_USER, SAMPLE_TRIP]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(PARENT_USER)
        resp = client.post(
            "/api/trips/1/location",
            json={"latitude": 34.0, "longitude": -118.0},
            headers=_auth_header(token),
        )
        assert resp.status_code == 403

    @patch("app.database.get_db_connection")
    def test_unassigned_agent_cannot_send_message(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.side_effect = [UNASSIGNED_AGENT, SAMPLE_TRIP]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(UNASSIGNED_AGENT)
        resp = client.post(
            "/api/trips/1/messages",
            json={"message_text": "Hello"},
            headers=_auth_header(token),
        )
        assert resp.status_code == 403

    @patch("app.database.get_db_connection")
    def test_parent_cannot_batch_upload_location(self, mock_get_conn):
        cursor = MagicMock()
        cursor.fetchone.side_effect = [PARENT_USER, SAMPLE_TRIP]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(PARENT_USER)
        resp = client.post(
            "/api/trips/1/location/batch",
            json={"locations": [{"latitude": 34.0, "longitude": -118.0}]},
            headers=_auth_header(token),
        )
        assert resp.status_code == 403

    @patch("app.routes.flight.fetch_flight_from_api", new_callable=AsyncMock)
    @patch("app.database.get_db_connection")
    def test_unassigned_user_cannot_view_flight(self, mock_get_conn, mock_fetch):
        cursor = MagicMock()
        cursor.fetchone.side_effect = [UNASSIGNED_AGENT, SAMPLE_TRIP]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(UNASSIGNED_AGENT)
        resp = client.get("/api/trips/1/flight", headers=_auth_header(token))
        assert resp.status_code == 403
