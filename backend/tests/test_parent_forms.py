"""Integration tests for the parent forms API endpoints.

Tests verify:
- Auto-creating a parent form on GET (draft/pending)
- Retrieving a parent form for a trip
- Updating parent form fields (authorization, contract, signatures, email)
- Completing a parent form (status change)
- Emailing a parent form (POST /email)
- Deleting a parent form (admin only)
- Access control enforcement (403 for unauthorized roles)
- 404 for missing resources
"""
import pytest
from tests.conftest import get_auth_token, auth_header, get_test_db_connection, db_available

pytestmark = pytest.mark.skipif(not db_available, reason="PostgreSQL test DB not available")


# ──────────────────────────────────────────────
# Helper to clean parent_forms between tests
# ──────────────────────────────────────────────

def _clear_parent_forms(trip_id: int):
    conn = get_test_db_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM parent_forms WHERE trip_id = %s", (trip_id,))
    conn.commit()
    cursor.close()
    conn.close()


# ──────────────────────────────────────────────
# GET /api/trips/{trip_id}/parent-form
# ──────────────────────────────────────────────

class TestGetParentForm:
    def test_auto_creates_pending_form(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")
        resp = client.get(
            f"/api/trips/{trip_id}/parent-form",
            headers=auth_header(token),
        )

        assert resp.status_code == 200
        data = resp.json()
        assert data["trip_id"] == trip_id
        assert data["status"] == "pending"
        assert data["id"] is not None
        assert data["created_at"] is not None
        assert data["updated_at"] is not None

    def test_returns_existing_form(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")

        # First call auto-creates
        resp1 = client.get(
            f"/api/trips/{trip_id}/parent-form",
            headers=auth_header(token),
        )
        form_id = resp1.json()["id"]

        # Second call returns the same form
        resp2 = client.get(
            f"/api/trips/{trip_id}/parent-form",
            headers=auth_header(token),
        )
        assert resp2.status_code == 200
        assert resp2.json()["id"] == form_id

    def test_agent_can_access(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        token = get_auth_token(client, "agent@iyt.com", "agent123")
        resp = client.get(
            f"/api/trips/{trip_id}/parent-form",
            headers=auth_header(token),
        )
        assert resp.status_code == 200

    def test_parent_can_access(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        token = get_auth_token(client, "parent@iyt.com", "parent123")
        resp = client.get(
            f"/api/trips/{trip_id}/parent-form",
            headers=auth_header(token),
        )
        assert resp.status_code == 200

    def test_clinician_can_access(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        token = get_auth_token(client, "clinician@iyt.com", "clinician123")
        resp = client.get(
            f"/api/trips/{trip_id}/parent-form",
            headers=auth_header(token),
        )
        assert resp.status_code == 200

    def test_nonexistent_trip_returns_404(self, client, seed_users):
        token = get_auth_token(client, "admin@iyt.com", "admin123")
        resp = client.get(
            "/api/trips/99999/parent-form",
            headers=auth_header(token),
        )
        assert resp.status_code == 404

    def test_unauthenticated_returns_403(self, client, seed_trip):
        resp = client.get(f"/api/trips/{seed_trip['id']}/parent-form")
        assert resp.status_code == 403


# ──────────────────────────────────────────────
# PUT /api/trips/{trip_id}/parent-form
# ──────────────────────────────────────────────

class TestUpdateParentForm:
    def test_admin_updates_authorization_fields(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")

        # Auto-create the form first
        client.get(f"/api/trips/{trip_id}/parent-form", headers=auth_header(token))

        resp = client.put(
            f"/api/trips/{trip_id}/parent-form",
            json={
                "legal_guardian_name": "Jane Smith",
                "youth_name": "Tommy Smith",
                "youth_dob": "2010-05-15",
                "relationship_to_youth": "Mother",
                "address": "123 Main St, Anytown, USA",
                "phone_numbers": "555-1234, 555-5678",
                "medical_history": "No known allergies",
                "insurance_provider": "BlueCross",
                "policy_number": "BC12345",
                "insurance_phone": "800-555-0000",
            },
            headers=auth_header(token),
        )

        assert resp.status_code == 200
        data = resp.json()
        assert data["legal_guardian_name"] == "Jane Smith"
        assert data["youth_name"] == "Tommy Smith"
        assert data["youth_dob"] == "2010-05-15"
        assert data["relationship_to_youth"] == "Mother"
        assert data["address"] == "123 Main St, Anytown, USA"
        assert data["phone_numbers"] == "555-1234, 555-5678"
        assert data["medical_history"] == "No known allergies"
        assert data["insurance_provider"] == "BlueCross"
        assert data["policy_number"] == "BC12345"
        assert data["insurance_phone"] == "800-555-0000"

    def test_admin_updates_contract_fields(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")
        client.get(f"/api/trips/{trip_id}/parent-form", headers=auth_header(token))

        resp = client.put(
            f"/api/trips/{trip_id}/parent-form",
            json={
                "client_name": "Tommy Smith",
                "facility_name": "Sunrise Treatment Center",
                "facility_location": "Denver, CO",
                "contract_signed_date": "2025-11-01",
                "client_printed_name": "Jane Smith",
            },
            headers=auth_header(token),
        )

        assert resp.status_code == 200
        data = resp.json()
        assert data["client_name"] == "Tommy Smith"
        assert data["facility_name"] == "Sunrise Treatment Center"
        assert data["facility_location"] == "Denver, CO"
        assert data["contract_signed_date"] == "2025-11-01"
        assert data["client_printed_name"] == "Jane Smith"

    def test_updates_signatures_with_timestamps(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")
        client.get(f"/api/trips/{trip_id}/parent-form", headers=auth_header(token))

        resp = client.put(
            f"/api/trips/{trip_id}/parent-form",
            json={
                "authorization_signature": "M 10 10 L 100 100 L 200 50",
                "contract_signature": "M 20 20 L 150 80",
            },
            headers=auth_header(token),
        )

        assert resp.status_code == 200
        data = resp.json()
        assert data["authorization_signature"] == "M 10 10 L 100 100 L 200 50"
        assert data["authorization_signed_at"] is not None
        assert data["contract_signature"] == "M 20 20 L 150 80"
        assert data["contract_signed_at"] is not None

    def test_complete_status_sets_completed_at(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")
        client.get(f"/api/trips/{trip_id}/parent-form", headers=auth_header(token))

        resp = client.put(
            f"/api/trips/{trip_id}/parent-form",
            json={"status": "completed"},
            headers=auth_header(token),
        )

        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "completed"
        assert data["completed_at"] is not None

    def test_agent_can_update(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        token = get_auth_token(client, "agent@iyt.com", "agent123")
        client.get(f"/api/trips/{trip_id}/parent-form", headers=auth_header(token))

        resp = client.put(
            f"/api/trips/{trip_id}/parent-form",
            json={"legal_guardian_name": "Agent Updated"},
            headers=auth_header(token),
        )
        assert resp.status_code == 200
        assert resp.json()["legal_guardian_name"] == "Agent Updated"

    def test_parent_can_update(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        token = get_auth_token(client, "parent@iyt.com", "parent123")
        client.get(f"/api/trips/{trip_id}/parent-form", headers=auth_header(token))

        resp = client.put(
            f"/api/trips/{trip_id}/parent-form",
            json={"legal_guardian_name": "Parent Updated"},
            headers=auth_header(token),
        )
        assert resp.status_code == 200
        assert resp.json()["legal_guardian_name"] == "Parent Updated"

    def test_clinician_cannot_update(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        # Create the form first as admin
        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        client.get(f"/api/trips/{trip_id}/parent-form", headers=auth_header(admin_token))

        clinician_token = get_auth_token(client, "clinician@iyt.com", "clinician123")
        resp = client.put(
            f"/api/trips/{trip_id}/parent-form",
            json={"legal_guardian_name": "Clinician Updated"},
            headers=auth_header(clinician_token),
        )
        assert resp.status_code == 403

    def test_invalid_status_returns_422(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")
        client.get(f"/api/trips/{trip_id}/parent-form", headers=auth_header(token))

        resp = client.put(
            f"/api/trips/{trip_id}/parent-form",
            json={"status": "invalid_status"},
            headers=auth_header(token),
        )
        assert resp.status_code == 422

    def test_auto_creates_if_not_exists(self, client, seed_trip):
        """PUT auto-creates the form if it doesn't exist yet."""
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")
        resp = client.put(
            f"/api/trips/{trip_id}/parent-form",
            json={"legal_guardian_name": "Auto Created"},
            headers=auth_header(token),
        )
        assert resp.status_code == 200
        assert resp.json()["legal_guardian_name"] == "Auto Created"

    def test_email_fields(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")
        client.get(f"/api/trips/{trip_id}/parent-form", headers=auth_header(token))

        resp = client.put(
            f"/api/trips/{trip_id}/parent-form",
            json={
                "send_to_guardian": True,
                "guardian_email": "guardian@example.com",
                "additional_emails": ["extra1@example.com", "extra2@example.com"],
            },
            headers=auth_header(token),
        )

        assert resp.status_code == 200
        data = resp.json()
        assert data["send_to_guardian"] is True
        assert data["guardian_email"] == "guardian@example.com"
        assert data["additional_emails"] == ["extra1@example.com", "extra2@example.com"]

    def test_nonexistent_trip_returns_404(self, client, seed_users):
        token = get_auth_token(client, "admin@iyt.com", "admin123")
        resp = client.put(
            "/api/trips/99999/parent-form",
            json={"legal_guardian_name": "Test"},
            headers=auth_header(token),
        )
        assert resp.status_code == 404

    def test_unauthenticated_returns_403(self, client, seed_trip):
        resp = client.put(
            f"/api/trips/{seed_trip['id']}/parent-form",
            json={"legal_guardian_name": "Test"},
        )
        assert resp.status_code == 403


# ──────────────────────────────────────────────
# POST /api/trips/{trip_id}/parent-form/email
# ──────────────────────────────────────────────

class TestEmailParentForm:
    def test_email_with_explicit_recipients(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")
        # Create the form first
        client.get(f"/api/trips/{trip_id}/parent-form", headers=auth_header(token))

        resp = client.post(
            f"/api/trips/{trip_id}/parent-form/email",
            json={"recipients": ["test@example.com", "test2@example.com"]},
            headers=auth_header(token),
        )

        assert resp.status_code == 200
        data = resp.json()
        assert data["message"] == "Email request recorded successfully"
        assert data["recipients"] == ["test@example.com", "test2@example.com"]
        assert data["sent_at"] is not None

    def test_email_uses_form_guardian_email(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")
        # Create and set guardian email
        client.get(f"/api/trips/{trip_id}/parent-form", headers=auth_header(token))
        client.put(
            f"/api/trips/{trip_id}/parent-form",
            json={"guardian_email": "guardian@example.com"},
            headers=auth_header(token),
        )

        resp = client.post(
            f"/api/trips/{trip_id}/parent-form/email",
            json={},
            headers=auth_header(token),
        )

        assert resp.status_code == 200
        assert "guardian@example.com" in resp.json()["recipients"]

    def test_email_no_recipients_returns_400(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")
        # Create form with no email set
        client.get(f"/api/trips/{trip_id}/parent-form", headers=auth_header(token))

        resp = client.post(
            f"/api/trips/{trip_id}/parent-form/email",
            json={},
            headers=auth_header(token),
        )

        assert resp.status_code == 400

    def test_email_no_form_returns_404(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")
        # Don't create the form — go straight to email
        resp = client.post(
            f"/api/trips/{trip_id}/parent-form/email",
            json={"recipients": ["test@example.com"]},
            headers=auth_header(token),
        )

        assert resp.status_code == 404

    def test_agent_can_email(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        agent_token = get_auth_token(client, "agent@iyt.com", "agent123")
        client.get(f"/api/trips/{trip_id}/parent-form", headers=auth_header(agent_token))

        resp = client.post(
            f"/api/trips/{trip_id}/parent-form/email",
            json={"recipients": ["test@example.com"]},
            headers=auth_header(agent_token),
        )
        assert resp.status_code == 200

    def test_parent_can_email(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        # Create form as admin first
        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        client.get(f"/api/trips/{trip_id}/parent-form", headers=auth_header(admin_token))

        parent_token = get_auth_token(client, "parent@iyt.com", "parent123")
        resp = client.post(
            f"/api/trips/{trip_id}/parent-form/email",
            json={"recipients": ["test@example.com"]},
            headers=auth_header(parent_token),
        )
        assert resp.status_code == 200

    def test_clinician_cannot_email(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        client.get(f"/api/trips/{trip_id}/parent-form", headers=auth_header(admin_token))

        clinician_token = get_auth_token(client, "clinician@iyt.com", "clinician123")
        resp = client.post(
            f"/api/trips/{trip_id}/parent-form/email",
            json={"recipients": ["test@example.com"]},
            headers=auth_header(clinician_token),
        )
        assert resp.status_code == 403

    def test_email_records_sent_metadata(self, client, seed_trip):
        """Verify that emailing updates emails_sent_to and emails_sent_at on the form."""
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")
        client.get(f"/api/trips/{trip_id}/parent-form", headers=auth_header(token))

        client.post(
            f"/api/trips/{trip_id}/parent-form/email",
            json={"recipients": ["logged@example.com"]},
            headers=auth_header(token),
        )

        # Fetch the form and verify metadata was updated
        resp = client.get(
            f"/api/trips/{trip_id}/parent-form",
            headers=auth_header(token),
        )
        data = resp.json()
        assert data["emails_sent_at"] is not None
        assert "logged@example.com" in data["emails_sent_to"]

    def test_unauthenticated_returns_403(self, client, seed_trip):
        resp = client.post(
            f"/api/trips/{seed_trip['id']}/parent-form/email",
            json={"recipients": ["test@example.com"]},
        )
        assert resp.status_code == 403


# ──────────────────────────────────────────────
# DELETE /api/trips/{trip_id}/parent-form
# ──────────────────────────────────────────────

class TestDeleteParentForm:
    def test_admin_deletes_form(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")
        # Create the form
        client.get(f"/api/trips/{trip_id}/parent-form", headers=auth_header(token))

        resp = client.delete(
            f"/api/trips/{trip_id}/parent-form",
            headers=auth_header(token),
        )
        assert resp.status_code == 200
        assert resp.json()["message"] == "Parent form deleted successfully"

        # Verify it's gone (GET auto-creates a new one)
        resp2 = client.get(
            f"/api/trips/{trip_id}/parent-form",
            headers=auth_header(token),
        )
        assert resp2.status_code == 200
        # The new form should have no data
        assert resp2.json()["legal_guardian_name"] is None

    def test_agent_cannot_delete(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        client.get(f"/api/trips/{trip_id}/parent-form", headers=auth_header(admin_token))

        agent_token = get_auth_token(client, "agent@iyt.com", "agent123")
        resp = client.delete(
            f"/api/trips/{trip_id}/parent-form",
            headers=auth_header(agent_token),
        )
        assert resp.status_code == 403

    def test_parent_cannot_delete(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        client.get(f"/api/trips/{trip_id}/parent-form", headers=auth_header(admin_token))

        parent_token = get_auth_token(client, "parent@iyt.com", "parent123")
        resp = client.delete(
            f"/api/trips/{trip_id}/parent-form",
            headers=auth_header(parent_token),
        )
        assert resp.status_code == 403

    def test_nonexistent_form_returns_404(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_parent_forms(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")
        resp = client.delete(
            f"/api/trips/{trip_id}/parent-form",
            headers=auth_header(token),
        )
        assert resp.status_code == 404

    def test_unauthenticated_returns_403(self, client, seed_trip):
        resp = client.delete(f"/api/trips/{seed_trip['id']}/parent-form")
        assert resp.status_code == 403
