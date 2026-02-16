"""Tests for the new endpoints added in this step:
- POST /api/trips/{trip_id}/messages
- PUT /api/messages/{message_id}/read
- GET /api/trips/{trip_id}/messages/unread
- POST /api/trips/{trip_id}/location/batch
- POST /api/devices/register
- DELETE /api/devices/{token}
- GET /api/trips/{trip_id}/flight
"""
import json
import pytest
from tests.conftest import get_auth_token, auth_header, get_test_db_connection, db_available

pytestmark = pytest.mark.skipif(not db_available, reason="PostgreSQL test DB not available")


# ──────────────────────────────────────────────
# Messages: POST, read, unread
# ──────────────────────────────────────────────

class TestCreateMessage:
    def test_agent_can_send_message(self, client, seed_trip):
        token = get_auth_token(client, "agent@iyt.com", "agent123")
        trip_id = seed_trip["id"]

        resp = client.post(
            f"/api/trips/{trip_id}/messages",
            json={"message_text": "Hello from the road"},
            headers=auth_header(token),
        )
        assert resp.status_code == 201
        data = resp.json()
        assert data["message_text"] == "Hello from the road"
        assert data["trip_id"] == trip_id
        assert data["sender_name"] is not None
        assert data["read_by_recipient"] is False

    def test_parent_can_send_message(self, client, seed_trip):
        token = get_auth_token(client, "parent@iyt.com", "parent123")
        trip_id = seed_trip["id"]

        resp = client.post(
            f"/api/trips/{trip_id}/messages",
            json={"message_text": "How is my child?"},
            headers=auth_header(token),
        )
        assert resp.status_code == 201

    def test_admin_can_send_message(self, client, seed_trip):
        token = get_auth_token(client, "admin@iyt.com", "admin123")
        trip_id = seed_trip["id"]

        resp = client.post(
            f"/api/trips/{trip_id}/messages",
            json={"message_text": "Admin checking in"},
            headers=auth_header(token),
        )
        assert resp.status_code == 201

    def test_unassigned_user_cannot_send_message(self, client, seed_trip, seed_users):
        """Create a second agent who is NOT assigned to the trip."""
        conn = get_test_db_connection()
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO users (email, password, role, first_name, last_name)
            VALUES ('agent2@iyt.com', 'agent2123', 'agent', 'Other', 'Agent')
            ON CONFLICT (email) DO NOTHING
        """)
        conn.commit()
        cursor.close()
        conn.close()

        token = get_auth_token(client, "agent2@iyt.com", "agent2123")
        trip_id = seed_trip["id"]

        resp = client.post(
            f"/api/trips/{trip_id}/messages",
            json={"message_text": "I shouldn't be able to do this"},
            headers=auth_header(token),
        )
        assert resp.status_code == 403

    def test_empty_message_rejected(self, client, seed_trip):
        token = get_auth_token(client, "agent@iyt.com", "agent123")
        trip_id = seed_trip["id"]

        resp = client.post(
            f"/api/trips/{trip_id}/messages",
            json={"message_text": "   "},
            headers=auth_header(token),
        )
        assert resp.status_code == 422

    def test_nonexistent_trip(self, client, seed_users):
        token = get_auth_token(client, "admin@iyt.com", "admin123")

        resp = client.post(
            "/api/trips/99999/messages",
            json={"message_text": "Hello"},
            headers=auth_header(token),
        )
        assert resp.status_code == 404

    def test_unauthenticated(self, client, seed_trip):
        resp = client.post(
            f"/api/trips/{seed_trip['id']}/messages",
            json={"message_text": "No auth"},
        )
        assert resp.status_code == 403


class TestMarkMessageRead:
    def test_mark_as_read(self, client, seed_trip):
        agent_token = get_auth_token(client, "agent@iyt.com", "agent123")
        parent_token = get_auth_token(client, "parent@iyt.com", "parent123")
        trip_id = seed_trip["id"]

        # Agent sends a message
        create_resp = client.post(
            f"/api/trips/{trip_id}/messages",
            json={"message_text": "Update: ETA 30 min"},
            headers=auth_header(agent_token),
        )
        msg_id = create_resp.json()["id"]

        # Parent marks it as read
        resp = client.put(
            f"/api/messages/{msg_id}/read",
            headers=auth_header(parent_token),
        )
        assert resp.status_code == 200

        # Verify it's read by fetching messages
        msgs_resp = client.get(
            f"/api/trips/{trip_id}/messages",
            headers=auth_header(parent_token),
        )
        for m in msgs_resp.json():
            if m["id"] == msg_id:
                assert m["read_by_recipient"] is True

    def test_mark_nonexistent_message(self, client, seed_users):
        token = get_auth_token(client, "admin@iyt.com", "admin123")
        resp = client.put(
            "/api/messages/99999/read",
            headers=auth_header(token),
        )
        assert resp.status_code == 404


class TestUnreadCount:
    def test_unread_count(self, client, seed_trip):
        agent_token = get_auth_token(client, "agent@iyt.com", "agent123")
        parent_token = get_auth_token(client, "parent@iyt.com", "parent123")
        trip_id = seed_trip["id"]

        # Agent sends 3 messages
        for i in range(3):
            client.post(
                f"/api/trips/{trip_id}/messages",
                json={"message_text": f"Message {i}"},
                headers=auth_header(agent_token),
            )

        # Parent checks unread — should be 3
        resp = client.get(
            f"/api/trips/{trip_id}/messages/unread",
            headers=auth_header(parent_token),
        )
        assert resp.status_code == 200
        assert resp.json()["count"] == 3

        # Agent checks own unread — should be 0 (agent sent them)
        resp2 = client.get(
            f"/api/trips/{trip_id}/messages/unread",
            headers=auth_header(agent_token),
        )
        assert resp2.status_code == 200
        assert resp2.json()["count"] == 0


# ──────────────────────────────────────────────
# Batch location upload
# ──────────────────────────────────────────────

class TestBatchLocation:
    def test_batch_upload(self, client, seed_trip):
        token = get_auth_token(client, "agent@iyt.com", "agent123")
        trip_id = seed_trip["id"]

        locations = [
            {"latitude": 34.0522, "longitude": -118.2437, "accuracy": 10.0},
            {"latitude": 34.0530, "longitude": -118.2440, "accuracy": 8.0},
            {"latitude": 34.0540, "longitude": -118.2450, "accuracy": 12.0},
        ]

        resp = client.post(
            f"/api/trips/{trip_id}/location/batch",
            json={"locations": locations},
            headers=auth_header(token),
        )
        assert resp.status_code == 200
        assert resp.json()["count"] == 3

    def test_batch_skips_invalid_coords(self, client, seed_trip):
        token = get_auth_token(client, "agent@iyt.com", "agent123")
        trip_id = seed_trip["id"]

        locations = [
            {"latitude": 34.0522, "longitude": -118.2437},
            {"latitude": 999.0, "longitude": -118.2440},  # invalid lat
        ]

        resp = client.post(
            f"/api/trips/{trip_id}/location/batch",
            json={"locations": locations},
            headers=auth_header(token),
        )
        assert resp.status_code == 200
        assert resp.json()["count"] == 1  # only 1 valid

    def test_batch_empty_list_rejected(self, client, seed_trip):
        token = get_auth_token(client, "agent@iyt.com", "agent123")
        trip_id = seed_trip["id"]

        resp = client.post(
            f"/api/trips/{trip_id}/location/batch",
            json={"locations": []},
            headers=auth_header(token),
        )
        assert resp.status_code == 422

    def test_parent_cannot_post_batch_location(self, client, seed_trip):
        token = get_auth_token(client, "parent@iyt.com", "parent123")
        trip_id = seed_trip["id"]

        resp = client.post(
            f"/api/trips/{trip_id}/location/batch",
            json={"locations": [{"latitude": 34.0, "longitude": -118.0}]},
            headers=auth_header(token),
        )
        assert resp.status_code == 403

    def test_batch_updates_trip_status(self, client, seed_trip):
        """Posting batch locations to a 'scheduled' trip should set it to 'in_progress'."""
        token = get_auth_token(client, "agent@iyt.com", "agent123")
        trip_id = seed_trip["id"]

        # Ensure trip is scheduled
        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        client.put(
            f"/api/trips/{trip_id}",
            json={"status": "scheduled"},
            headers=auth_header(admin_token),
        )

        client.post(
            f"/api/trips/{trip_id}/location/batch",
            json={"locations": [{"latitude": 34.0, "longitude": -118.0}]},
            headers=auth_header(token),
        )

        trip_resp = client.get(
            f"/api/trips/{trip_id}",
            headers=auth_header(admin_token),
        )
        assert trip_resp.json()["status"] == "in_progress"


# ──────────────────────────────────────────────
# Device tokens
# ──────────────────────────────────────────────

class TestDeviceTokens:
    def test_register_device_token(self, client, seed_users):
        token = get_auth_token(client, "agent@iyt.com", "agent123")

        resp = client.post(
            "/api/devices/register",
            json={"token": "ExponentPushToken[abc123]", "device_type": "ios"},
            headers=auth_header(token),
        )
        assert resp.status_code == 201
        data = resp.json()
        assert data["token"] == "ExponentPushToken[abc123]"
        assert data["device_type"] == "ios"
        assert data["user_id"] is not None

    def test_register_duplicate_token_upserts(self, client, seed_users):
        token = get_auth_token(client, "agent@iyt.com", "agent123")

        # First registration
        client.post(
            "/api/devices/register",
            json={"token": "ExponentPushToken[dup]", "device_type": "ios"},
            headers=auth_header(token),
        )

        # Second registration with same token — should upsert
        resp = client.post(
            "/api/devices/register",
            json={"token": "ExponentPushToken[dup]", "device_type": "android"},
            headers=auth_header(token),
        )
        assert resp.status_code == 201
        assert resp.json()["device_type"] == "android"

    def test_unregister_device_token(self, client, seed_users):
        token = get_auth_token(client, "agent@iyt.com", "agent123")

        # Register first
        client.post(
            "/api/devices/register",
            json={"token": "ExponentPushToken[toremove]", "device_type": "ios"},
            headers=auth_header(token),
        )

        # Unregister
        resp = client.delete(
            "/api/devices/ExponentPushToken[toremove]",
            headers=auth_header(token),
        )
        assert resp.status_code == 200

    def test_unregister_nonexistent_token(self, client, seed_users):
        token = get_auth_token(client, "agent@iyt.com", "agent123")

        resp = client.delete(
            "/api/devices/nonexistent_token_xxx",
            headers=auth_header(token),
        )
        assert resp.status_code == 404

    def test_empty_token_rejected(self, client, seed_users):
        token = get_auth_token(client, "agent@iyt.com", "agent123")

        resp = client.post(
            "/api/devices/register",
            json={"token": "  ", "device_type": "ios"},
            headers=auth_header(token),
        )
        assert resp.status_code == 422

    def test_invalid_device_type_rejected(self, client, seed_users):
        token = get_auth_token(client, "agent@iyt.com", "agent123")

        resp = client.post(
            "/api/devices/register",
            json={"token": "ExponentPushToken[x]", "device_type": "windows"},
            headers=auth_header(token),
        )
        assert resp.status_code == 422

    def test_unauthenticated(self, client):
        resp = client.post(
            "/api/devices/register",
            json={"token": "ExponentPushToken[x]", "device_type": "ios"},
        )
        assert resp.status_code == 403


# ──────────────────────────────────────────────
# Flight tracking
# ──────────────────────────────────────────────

class TestFlightStatus:
    def test_get_flight_stub_when_no_cache(self, client, seed_trip):
        """When no cache exists, should return stub with flight_number from trip."""
        token = get_auth_token(client, "admin@iyt.com", "admin123")
        trip_id = seed_trip["id"]

        resp = client.get(
            f"/api/trips/{trip_id}/flight",
            headers=auth_header(token),
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["flight_number"] == "AA100"
        assert data["airline"] == "American Airlines"
        assert data["status"] == "unknown"

    def test_get_flight_with_cache(self, client, seed_trip):
        """When cache exists, should return cached data."""
        token = get_auth_token(client, "admin@iyt.com", "admin123")
        trip_id = seed_trip["id"]

        # Insert cache entry
        conn = get_test_db_connection()
        cursor = conn.cursor()
        cached_data = json.dumps({
            "flight_number": "AA100",
            "airline": "American Airlines",
            "status": "in_air",
            "departure_airport": "LAX",
            "arrival_airport": "SFO",
            "altitude": 35000.0,
            "speed": 550.0,
        })
        cursor.execute("""
            INSERT INTO flight_cache (flight_number, airline, cached_data, expires_at)
            VALUES ('AA100', 'American Airlines', %s::jsonb, CURRENT_TIMESTAMP + INTERVAL '1 hour')
        """, (cached_data,))
        conn.commit()
        cursor.close()
        conn.close()

        resp = client.get(
            f"/api/trips/{trip_id}/flight",
            headers=auth_header(token),
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "in_air"
        assert data["departure_airport"] == "LAX"
        assert data["arrival_airport"] == "SFO"
        assert data["altitude"] == 35000.0

    def test_no_flight_number_returns_404(self, client, seed_users):
        """Trip without a flight number should return 404."""
        token = get_auth_token(client, "admin@iyt.com", "admin123")

        # Create a trip without flight_number
        conn = get_test_db_connection()
        cursor = conn.cursor()
        admin = seed_users["admin"]
        agent = seed_users["agent"]
        cursor.execute("""
            INSERT INTO trips (
                client_name, pickup_location, dropoff_location,
                scheduled_start, assigned_agent_id, created_by_id, status
            ) VALUES (
                'No Flight Client', 'A', 'B',
                '2025-12-01 10:00:00', %s, %s, 'scheduled'
            ) RETURNING id
        """, (agent["id"], admin["id"]))
        trip = cursor.fetchone()
        conn.commit()
        cursor.close()
        conn.close()

        resp = client.get(
            f"/api/trips/{trip['id']}/flight",
            headers=auth_header(token),
        )
        assert resp.status_code == 404

    def test_parent_can_view_flight(self, client, seed_trip):
        token = get_auth_token(client, "parent@iyt.com", "parent123")
        trip_id = seed_trip["id"]

        resp = client.get(
            f"/api/trips/{trip_id}/flight",
            headers=auth_header(token),
        )
        assert resp.status_code == 200

    def test_unassigned_user_cannot_view_flight(self, client, seed_trip, seed_users):
        """An unrelated agent should not see flight data."""
        conn = get_test_db_connection()
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO users (email, password, role, first_name, last_name)
            VALUES ('agent3@iyt.com', 'agent3123', 'agent', 'Random', 'Agent')
            ON CONFLICT (email) DO NOTHING
        """)
        conn.commit()
        cursor.close()
        conn.close()

        token = get_auth_token(client, "agent3@iyt.com", "agent3123")
        trip_id = seed_trip["id"]

        resp = client.get(
            f"/api/trips/{trip_id}/flight",
            headers=auth_header(token),
        )
        assert resp.status_code == 403
