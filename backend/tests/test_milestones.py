"""Integration tests for the milestones API endpoints.

Tests verify:
- Auto-creation of 6 default milestones on first GET
- Returning existing milestones without re-creating
- Completing a milestone by ID (PUT /api/milestones/{id})
- Completing a milestone by type (PUT /api/trips/{trip_id}/milestones/{type})
- Uncompleting a milestone clears completed_at/completed_by_id
- Dropoff-complete milestone marks trip as 'completed'
- Access control: only admin and assigned agent can toggle
- Reset milestones (admin only)
- Invalid milestone type rejected
- Nonexistent trip/milestone returns 404
"""
import pytest
from tests.conftest import get_auth_token, auth_header, get_test_db_connection, db_available

pytestmark = pytest.mark.skipif(not db_available, reason="PostgreSQL test DB not available")


# ──────────────────────────────────────────────
# Helper to clean milestones between tests
# ──────────────────────────────────────────────

def _clear_milestones(trip_id: int):
    conn = get_test_db_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM milestones WHERE trip_id = %s", (trip_id,))
    conn.commit()
    cursor.close()
    conn.close()


# ──────────────────────────────────────────────
# GET /api/trips/{trip_id}/milestones
# ──────────────────────────────────────────────

class TestGetMilestones:
    def test_auto_creates_defaults(self, client, seed_trip):
        """First request auto-creates 6 default milestones."""
        trip_id = seed_trip["id"]
        _clear_milestones(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")
        resp = client.get(
            f"/api/trips/{trip_id}/milestones",
            headers=auth_header(token),
        )
        assert resp.status_code == 200
        milestones = resp.json()
        assert len(milestones) == 6

        types = [m["milestone_type"] for m in milestones]
        assert types == [
            "team_en_route",
            "arrived_at_pickup",
            "departing_with_client",
            "within_50_miles",
            "arrived_at_dropoff",
            "dropoff_complete",
        ]

        # All should start uncompleted
        for m in milestones:
            assert m["completed"] is False
            assert m["completed_at"] is None
            assert m["completed_by_id"] is None

    def test_returns_existing_milestones(self, client, seed_trip):
        """Second request returns same milestones without duplicating."""
        trip_id = seed_trip["id"]
        _clear_milestones(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")

        # First request creates
        resp1 = client.get(
            f"/api/trips/{trip_id}/milestones",
            headers=auth_header(token),
        )
        ids_1 = [m["id"] for m in resp1.json()]

        # Second request returns same
        resp2 = client.get(
            f"/api/trips/{trip_id}/milestones",
            headers=auth_header(token),
        )
        ids_2 = [m["id"] for m in resp2.json()]

        assert ids_1 == ids_2

    def test_agent_can_view(self, client, seed_trip):
        """Assigned agent can view milestones."""
        trip_id = seed_trip["id"]
        token = get_auth_token(client, "agent@iyt.com", "agent123")

        resp = client.get(
            f"/api/trips/{trip_id}/milestones",
            headers=auth_header(token),
        )
        assert resp.status_code == 200

    def test_parent_can_view(self, client, seed_trip):
        """Assigned parent can view milestones."""
        trip_id = seed_trip["id"]
        token = get_auth_token(client, "parent@iyt.com", "parent123")

        resp = client.get(
            f"/api/trips/{trip_id}/milestones",
            headers=auth_header(token),
        )
        assert resp.status_code == 200

    def test_nonexistent_trip_returns_404(self, client, seed_users):
        token = get_auth_token(client, "admin@iyt.com", "admin123")
        resp = client.get(
            "/api/trips/99999/milestones",
            headers=auth_header(token),
        )
        assert resp.status_code == 404

    def test_unauthenticated_returns_403(self, client, seed_trip):
        resp = client.get(f"/api/trips/{seed_trip['id']}/milestones")
        assert resp.status_code == 403


# ──────────────────────────────────────────────
# PUT /api/milestones/{milestone_id}
# ──────────────────────────────────────────────

class TestUpdateMilestoneById:
    def test_agent_completes_milestone(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_milestones(trip_id)

        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        agent_token = get_auth_token(client, "agent@iyt.com", "agent123")

        # Create milestones
        resp = client.get(
            f"/api/trips/{trip_id}/milestones",
            headers=auth_header(admin_token),
        )
        milestone_id = resp.json()[0]["id"]

        # Agent completes it
        resp = client.put(
            f"/api/milestones/{milestone_id}",
            json={"completed": True},
            headers=auth_header(agent_token),
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["completed"] is True
        assert data["completed_at"] is not None
        assert data["completed_by_id"] is not None

    def test_admin_uncompletes_milestone(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_milestones(trip_id)

        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        agent_token = get_auth_token(client, "agent@iyt.com", "agent123")

        # Create and complete
        resp = client.get(
            f"/api/trips/{trip_id}/milestones",
            headers=auth_header(admin_token),
        )
        milestone_id = resp.json()[0]["id"]

        client.put(
            f"/api/milestones/{milestone_id}",
            json={"completed": True},
            headers=auth_header(agent_token),
        )

        # Admin uncompletes
        resp = client.put(
            f"/api/milestones/{milestone_id}",
            json={"completed": False},
            headers=auth_header(admin_token),
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["completed"] is False
        assert data["completed_at"] is None
        assert data["completed_by_id"] is None

    def test_parent_cannot_update(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_milestones(trip_id)

        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        parent_token = get_auth_token(client, "parent@iyt.com", "parent123")

        resp = client.get(
            f"/api/trips/{trip_id}/milestones",
            headers=auth_header(admin_token),
        )
        milestone_id = resp.json()[0]["id"]

        resp = client.put(
            f"/api/milestones/{milestone_id}",
            json={"completed": True},
            headers=auth_header(parent_token),
        )
        assert resp.status_code == 403

    def test_nonexistent_milestone_returns_404(self, client, seed_users):
        token = get_auth_token(client, "admin@iyt.com", "admin123")
        resp = client.put(
            "/api/milestones/99999",
            json={"completed": True},
            headers=auth_header(token),
        )
        assert resp.status_code == 404

    def test_dropoff_complete_marks_trip_completed(self, client, seed_trip):
        """Completing the dropoff_complete milestone should set trip status to 'completed'."""
        trip_id = seed_trip["id"]
        _clear_milestones(trip_id)

        # Reset trip status to in_progress
        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        client.put(
            f"/api/trips/{trip_id}",
            json={"status": "in_progress"},
            headers=auth_header(admin_token),
        )

        agent_token = get_auth_token(client, "agent@iyt.com", "agent123")

        # Create milestones
        resp = client.get(
            f"/api/trips/{trip_id}/milestones",
            headers=auth_header(admin_token),
        )
        milestones = resp.json()
        dropoff_milestone = next(m for m in milestones if m["milestone_type"] == "dropoff_complete")

        # Complete the dropoff milestone
        resp = client.put(
            f"/api/milestones/{dropoff_milestone['id']}",
            json={"completed": True},
            headers=auth_header(agent_token),
        )
        assert resp.status_code == 200

        # Verify trip is now completed
        trip_resp = client.get(
            f"/api/trips/{trip_id}",
            headers=auth_header(admin_token),
        )
        assert trip_resp.json()["status"] == "completed"


# ──────────────────────────────────────────────
# PUT /api/trips/{trip_id}/milestones/{milestone_type}
# ──────────────────────────────────────────────

class TestUpdateMilestoneByType:
    def test_complete_by_type(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_milestones(trip_id)

        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        agent_token = get_auth_token(client, "agent@iyt.com", "agent123")

        # Create milestones first
        client.get(
            f"/api/trips/{trip_id}/milestones",
            headers=auth_header(admin_token),
        )

        # Complete by type
        resp = client.put(
            f"/api/trips/{trip_id}/milestones/team_en_route",
            json={"completed": True},
            headers=auth_header(agent_token),
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["completed"] is True
        assert data["milestone_type"] == "team_en_route"

    def test_uncomplete_by_type(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_milestones(trip_id)

        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        agent_token = get_auth_token(client, "agent@iyt.com", "agent123")

        # Create milestones
        client.get(
            f"/api/trips/{trip_id}/milestones",
            headers=auth_header(admin_token),
        )

        # Complete then uncomplete
        client.put(
            f"/api/trips/{trip_id}/milestones/arrived_at_pickup",
            json={"completed": True},
            headers=auth_header(agent_token),
        )

        resp = client.put(
            f"/api/trips/{trip_id}/milestones/arrived_at_pickup",
            json={"completed": False},
            headers=auth_header(admin_token),
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["completed"] is False
        assert data["completed_at"] is None

    def test_invalid_type_returns_400(self, client, seed_trip):
        trip_id = seed_trip["id"]
        token = get_auth_token(client, "admin@iyt.com", "admin123")

        resp = client.put(
            f"/api/trips/{trip_id}/milestones/invalid_type",
            json={"completed": True},
            headers=auth_header(token),
        )
        assert resp.status_code == 400

    def test_milestones_not_created_yet_returns_404(self, client, seed_trip):
        """If milestones haven't been auto-created yet, by-type returns 404."""
        trip_id = seed_trip["id"]
        _clear_milestones(trip_id)

        token = get_auth_token(client, "agent@iyt.com", "agent123")
        resp = client.put(
            f"/api/trips/{trip_id}/milestones/team_en_route",
            json={"completed": True},
            headers=auth_header(token),
        )
        assert resp.status_code == 404

    def test_dropoff_complete_by_type_marks_trip_completed(self, client, seed_trip):
        """Completing dropoff_complete via by-type endpoint should set trip status to 'completed'."""
        trip_id = seed_trip["id"]
        _clear_milestones(trip_id)

        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        agent_token = get_auth_token(client, "agent@iyt.com", "agent123")

        # Reset trip status
        client.put(
            f"/api/trips/{trip_id}",
            json={"status": "in_progress"},
            headers=auth_header(admin_token),
        )

        # Create milestones
        client.get(
            f"/api/trips/{trip_id}/milestones",
            headers=auth_header(admin_token),
        )

        # Complete dropoff via by-type endpoint
        resp = client.put(
            f"/api/trips/{trip_id}/milestones/dropoff_complete",
            json={"completed": True},
            headers=auth_header(agent_token),
        )
        assert resp.status_code == 200
        assert resp.json()["completed"] is True

        # Verify trip status changed
        trip_resp = client.get(
            f"/api/trips/{trip_id}",
            headers=auth_header(admin_token),
        )
        assert trip_resp.json()["status"] == "completed"

    def test_parent_cannot_update_by_type(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_milestones(trip_id)

        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        parent_token = get_auth_token(client, "parent@iyt.com", "parent123")

        client.get(
            f"/api/trips/{trip_id}/milestones",
            headers=auth_header(admin_token),
        )

        resp = client.put(
            f"/api/trips/{trip_id}/milestones/team_en_route",
            json={"completed": True},
            headers=auth_header(parent_token),
        )
        assert resp.status_code == 403


# ──────────────────────────────────────────────
# POST /api/trips/{trip_id}/milestones/reset
# ──────────────────────────────────────────────

class TestResetMilestones:
    def test_admin_can_reset(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_milestones(trip_id)

        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        agent_token = get_auth_token(client, "agent@iyt.com", "agent123")

        # Create milestones and complete one
        resp = client.get(
            f"/api/trips/{trip_id}/milestones",
            headers=auth_header(admin_token),
        )
        milestone_id = resp.json()[0]["id"]

        client.put(
            f"/api/milestones/{milestone_id}",
            json={"completed": True},
            headers=auth_header(agent_token),
        )

        # Reset
        resp = client.post(
            f"/api/trips/{trip_id}/milestones/reset",
            headers=auth_header(admin_token),
        )
        assert resp.status_code == 200
        assert resp.json()["message"] == "Milestones reset successfully"

        # Verify all are uncompleted
        resp = client.get(
            f"/api/trips/{trip_id}/milestones",
            headers=auth_header(admin_token),
        )
        for m in resp.json():
            assert m["completed"] is False

    def test_agent_cannot_reset(self, client, seed_trip):
        trip_id = seed_trip["id"]
        token = get_auth_token(client, "agent@iyt.com", "agent123")

        resp = client.post(
            f"/api/trips/{trip_id}/milestones/reset",
            headers=auth_header(token),
        )
        assert resp.status_code == 403

    def test_parent_cannot_reset(self, client, seed_trip):
        trip_id = seed_trip["id"]
        token = get_auth_token(client, "parent@iyt.com", "parent123")

        resp = client.post(
            f"/api/trips/{trip_id}/milestones/reset",
            headers=auth_header(token),
        )
        assert resp.status_code == 403
