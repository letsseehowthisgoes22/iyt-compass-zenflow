"""Tests for milestones, expenses, and parent forms API endpoints.

These tests verify:
- Milestone CRUD operations and auto-creation
- Milestone completion and trip status updates
- Expense tracking with category validation
- Expense summary calculations
- Parent form auto-creation and updates
- Access control enforcement across all features
- Pydantic model validation
"""

import pytest
from unittest.mock import patch, MagicMock, AsyncMock
from datetime import datetime, timedelta
from decimal import Decimal
import json

from tests.unit.conftest import *  # noqa: use unit conftest (no-op DB fixtures)
from app.auth import hash_password


# ──────────────────────────────────────────────
# Helpers
# ──────────────────────────────────────────────

# Pre-hashed passwords for mock users
_ADMIN_PW_HASH = hash_password("admin123")
_AGENT_PW_HASH = hash_password("agent123")
_PARENT_PW_HASH = hash_password("parent123")
_CLINICIAN_PW_HASH = hash_password("clinician123")

ADMIN_USER = {"id": 1, "email": "admin@iyt.com", "password": _ADMIN_PW_HASH, "role": "admin", "first_name": "Admin", "last_name": "User"}
AGENT_USER = {"id": 2, "email": "agent@iyt.com", "password": _AGENT_PW_HASH, "role": "agent", "first_name": "Transport", "last_name": "Agent"}
PARENT_USER = {"id": 3, "email": "parent@iyt.com", "password": _PARENT_PW_HASH, "role": "parent", "first_name": "Parent", "last_name": "User"}
CLINICIAN_USER = {"id": 4, "email": "clinician@iyt.com", "password": _CLINICIAN_PW_HASH, "role": "clinician", "first_name": "Dr", "last_name": "Smith"}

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
    "transport_mode": "ground",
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

SAMPLE_MILESTONE = {
    "id": 1,
    "trip_id": 1,
    "milestone_type": "team_en_route",
    "label": "Team En Route to Pickup",
    "description": "Transport team is on the way to pick up the client",
    "completed": False,
    "completed_at": None,
    "completed_by_id": None,
    "notification_sent": False,
    "email_sent": False,
    "sort_order": 0,
    "created_at": NOW,
}

SAMPLE_EXPENSE = {
    "id": 1,
    "trip_id": 1,
    "created_by_id": 2,
    "vendor": "Shell Gas",
    "amount": Decimal("45.50"),
    "date": "2025-11-10",
    "category": "fuel",
    "image_url": None,
    "latitude": None,
    "longitude": None,
    "location_name": None,
    "notes": None,
    "created_at": NOW,
    "updated_at": NOW,
}

SAMPLE_PARENT_FORM = {
    "id": 1,
    "trip_id": 1,
    "status": "pending",
    "legal_guardian_name": None,
    "youth_name": None,
    "youth_dob": None,
    "signed_date": None,
    "relationship_to_youth": None,
    "address": None,
    "phone_numbers": None,
    "medical_history": None,
    "insurance_provider": None,
    "policy_number": None,
    "insurance_phone": None,
    "additional_info": None,
    "personal_interests": None,
    "behavioral_history": None,
    "client_name": None,
    "facility_name": None,
    "facility_location": None,
    "contract_signed_date": None,
    "client_printed_name": None,
    "authorization_signature": None,
    "authorization_signed_at": None,
    "contract_signature": None,
    "contract_signed_at": None,
    "send_to_guardian": False,
    "guardian_email": None,
    "additional_emails": None,
    "emails_sent_at": None,
    "emails_sent_to": None,
    "completed_at": None,
    "created_at": NOW,
    "updated_at": NOW,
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

class TestMilestoneModels:
    def test_milestone_update_requires_completed_bool(self):
        """MilestoneUpdate requires a completed boolean field."""
        from app.models import MilestoneUpdate
        update = MilestoneUpdate(completed=True)
        assert update.completed is True

        update = MilestoneUpdate(completed=False)
        assert update.completed is False


class TestExpenseModels:
    def test_expense_create_invalid_category(self):
        """ExpenseCreate should reject invalid categories."""
        from app.models import ExpenseCreate
        with pytest.raises(Exception):
            ExpenseCreate(
                vendor="Test",
                amount=Decimal("10.00"),
                date="2025-11-10",
                category="invalid"
            )


# ──────────────────────────────────────────────
# Milestone tests
# ──────────────────────────────────────────────

class TestMilestones:
    @patch("app.database.get_db_connection")
    def test_get_milestones_creates_defaults(self, mock_get_conn):
        """Admin requests milestones for a trip with none; should auto-create 6 defaults."""
        cursor = MagicMock()
        # First fetchone: get_current_user
        # Second fetchone: get_trip_or_404
        # First fetchall: empty list (no milestones)
        # After inserts, second fetchall: return the 6 default milestones
        cursor.fetchone.side_effect = [ADMIN_USER, SAMPLE_TRIP]

        default_milestones = [
            {**SAMPLE_MILESTONE, "id": 1, "milestone_type": "team_en_route", "label": "Team En Route to Pickup", "sort_order": 0},
            {**SAMPLE_MILESTONE, "id": 2, "milestone_type": "arrived_at_pickup", "label": "Arrived at Pickup Location", "sort_order": 1},
            {**SAMPLE_MILESTONE, "id": 3, "milestone_type": "departing_with_client", "label": "Departing with Client", "sort_order": 2},
            {**SAMPLE_MILESTONE, "id": 4, "milestone_type": "within_50_miles", "label": "Within 50 Miles of Destination", "sort_order": 3},
            {**SAMPLE_MILESTONE, "id": 5, "milestone_type": "arrived_at_dropoff", "label": "Arrived at Dropoff", "sort_order": 4},
            {**SAMPLE_MILESTONE, "id": 6, "milestone_type": "dropoff_complete", "label": "Dropoff Complete", "sort_order": 5},
        ]

        cursor.fetchall.side_effect = [[], default_milestones]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(ADMIN_USER)
        resp = client.get("/api/trips/1/milestones", headers=_auth_header(token))
        assert resp.status_code == 200
        milestones = resp.json()
        assert len(milestones) == 6
        assert milestones[0]["milestone_type"] == "team_en_route"
        assert milestones[5]["milestone_type"] == "dropoff_complete"

    @patch("app.database.get_db_connection")
    def test_get_milestones_returns_existing(self, mock_get_conn):
        """When milestones exist, just return them."""
        cursor = MagicMock()
        cursor.fetchone.side_effect = [AGENT_USER, SAMPLE_TRIP]

        existing_milestones = [
            {**SAMPLE_MILESTONE, "id": 1, "milestone_type": "team_en_route"},
            {**SAMPLE_MILESTONE, "id": 2, "milestone_type": "arrived_at_pickup"},
        ]

        cursor.fetchall.return_value = existing_milestones
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(AGENT_USER)
        resp = client.get("/api/trips/1/milestones", headers=_auth_header(token))
        assert resp.status_code == 200
        milestones = resp.json()
        assert len(milestones) == 2

    @patch("app.routes.milestones.broadcast_milestone_updated", new_callable=AsyncMock)
    @patch("app.database.get_db_connection")
    def test_complete_milestone(self, mock_get_conn, mock_broadcast):
        """Agent completes a milestone; verify completed_at and completed_by_id are set."""
        cursor = MagicMock()
        # get_current_user, get milestone, get trip, get updated milestone
        completed_milestone = {
            **SAMPLE_MILESTONE,
            "completed": True,
            "completed_at": NOW,
            "completed_by_id": 2
        }
        cursor.fetchone.side_effect = [AGENT_USER, SAMPLE_MILESTONE, SAMPLE_TRIP, completed_milestone]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(AGENT_USER)
        resp = client.put(
            "/api/milestones/1",
            json={"completed": True},
            headers=_auth_header(token)
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["completed"] is True
        assert data["completed_by_id"] == 2
        assert mock_broadcast.called

    @patch("app.routes.milestones.broadcast_milestone_updated", new_callable=AsyncMock)
    @patch("app.database.get_db_connection")
    def test_uncomplete_milestone(self, mock_get_conn, mock_broadcast):
        """Admin uncompletes a milestone; verify completed_at/completed_by cleared."""
        cursor = MagicMock()
        completed_milestone = {
            **SAMPLE_MILESTONE,
            "completed": True,
            "completed_at": NOW,
            "completed_by_id": 2
        }
        uncompleted_milestone = {
            **SAMPLE_MILESTONE,
            "completed": False,
            "completed_at": None,
            "completed_by_id": None
        }
        cursor.fetchone.side_effect = [ADMIN_USER, completed_milestone, SAMPLE_TRIP, uncompleted_milestone]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(ADMIN_USER)
        resp = client.put(
            "/api/milestones/1",
            json={"completed": False},
            headers=_auth_header(token)
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["completed"] is False
        assert data["completed_at"] is None
        assert data["completed_by_id"] is None

    @patch("app.database.get_db_connection")
    def test_parent_cannot_update_milestone(self, mock_get_conn):
        """Parent tries to complete milestone; should get 403."""
        cursor = MagicMock()
        cursor.fetchone.side_effect = [PARENT_USER, SAMPLE_MILESTONE, SAMPLE_TRIP]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(PARENT_USER)
        resp = client.put(
            "/api/milestones/1",
            json={"completed": True},
            headers=_auth_header(token)
        )
        assert resp.status_code == 403

    @patch("app.routes.milestones.broadcast_milestone_updated", new_callable=AsyncMock)
    @patch("app.database.get_db_connection")
    def test_dropoff_complete_marks_trip_completed(self, mock_get_conn, mock_broadcast):
        """Completing the 'dropoff_complete' milestone should also update trip status to 'completed'."""
        cursor = MagicMock()
        dropoff_milestone = {
            **SAMPLE_MILESTONE,
            "milestone_type": "dropoff_complete",
            "label": "Dropoff Complete"
        }
        completed_milestone = {
            **dropoff_milestone,
            "completed": True,
            "completed_at": NOW,
            "completed_by_id": 2
        }
        cursor.fetchone.side_effect = [AGENT_USER, dropoff_milestone, SAMPLE_TRIP, completed_milestone]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(AGENT_USER)
        resp = client.put(
            "/api/milestones/1",
            json={"completed": True},
            headers=_auth_header(token)
        )
        assert resp.status_code == 200

        # Verify UPDATE trips query was called
        update_calls = [c for c in cursor.execute.call_args_list if "UPDATE trips" in str(c)]
        assert len(update_calls) >= 1

    @patch("app.database.get_db_connection")
    def test_reset_milestones_admin_only(self, mock_get_conn):
        """Admin can reset, parent gets 403."""
        # First test: admin can reset
        cursor = MagicMock()
        cursor.fetchone.side_effect = [ADMIN_USER, SAMPLE_TRIP]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(ADMIN_USER)
        resp = client.post("/api/trips/1/milestones/reset", headers=_auth_header(token))
        assert resp.status_code == 200
        assert resp.json()["message"] == "Milestones reset successfully"

        # Second test: parent gets 403
        cursor2 = MagicMock()
        cursor2.fetchone.return_value = PARENT_USER
        conn2 = _make_mock_conn(cursor2)
        mock_get_conn.return_value = conn2

        token = _make_token(PARENT_USER)
        resp = client.post("/api/trips/1/milestones/reset", headers=_auth_header(token))
        assert resp.status_code == 403


# ──────────────────────────────────────────────
# Expense tests
# ──────────────────────────────────────────────

class TestExpenses:
    @patch("app.database.get_db_connection")
    def test_create_expense(self, mock_get_conn):
        """Agent creates expense on assigned trip."""
        cursor = MagicMock()
        cursor.fetchone.side_effect = [AGENT_USER, SAMPLE_TRIP, SAMPLE_EXPENSE]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(AGENT_USER)
        resp = client.post(
            "/api/trips/1/expenses",
            json={
                "vendor": "Shell Gas",
                "amount": "45.50",
                "date": "2025-11-10",
                "category": "fuel",
            },
            headers=_auth_header(token)
        )
        assert resp.status_code == 201
        data = resp.json()
        assert data["vendor"] == "Shell Gas"
        assert data["category"] == "fuel"

    @patch("app.database.get_db_connection")
    def test_get_expenses(self, mock_get_conn):
        """Admin can list expenses for a trip."""
        cursor = MagicMock()
        cursor.fetchone.side_effect = [ADMIN_USER, SAMPLE_TRIP]
        cursor.fetchall.return_value = [SAMPLE_EXPENSE]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(ADMIN_USER)
        resp = client.get("/api/trips/1/expenses", headers=_auth_header(token))
        assert resp.status_code == 200
        expenses = resp.json()
        assert len(expenses) == 1
        assert expenses[0]["vendor"] == "Shell Gas"

    @patch("app.database.get_db_connection")
    def test_get_expense_summary(self, mock_get_conn):
        """Returns summary with correct totals."""
        cursor = MagicMock()
        cursor.fetchone.side_effect = [AGENT_USER, SAMPLE_TRIP]
        summary = {
            "total": Decimal("100.00"),
            "fuel": Decimal("45.50"),
            "food": Decimal("30.00"),
            "lodging": Decimal("24.50"),
            "supplies": Decimal("0.00"),
            "other": Decimal("0.00"),
            "count": 3
        }
        cursor.fetchall.return_value = []
        cursor.fetchone.side_effect = [AGENT_USER, SAMPLE_TRIP, summary]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(AGENT_USER)
        resp = client.get("/api/trips/1/expenses/summary", headers=_auth_header(token))
        assert resp.status_code == 200
        data = resp.json()
        assert data["total"] == "100.00"
        assert data["fuel"] == "45.50"
        assert data["count"] == 3

    @patch("app.database.get_db_connection")
    def test_delete_expense_by_creator(self, mock_get_conn):
        """Agent can delete own expense."""
        cursor = MagicMock()
        cursor.fetchone.side_effect = [AGENT_USER, SAMPLE_EXPENSE]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(AGENT_USER)
        resp = client.delete("/api/expenses/1", headers=_auth_header(token))
        assert resp.status_code == 200
        assert resp.json()["message"] == "Expense deleted successfully"

    @patch("app.database.get_db_connection")
    def test_parent_cannot_create_expense(self, mock_get_conn):
        """Parent gets 403."""
        cursor = MagicMock()
        cursor.fetchone.side_effect = [PARENT_USER, SAMPLE_TRIP]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(PARENT_USER)
        resp = client.post(
            "/api/trips/1/expenses",
            json={
                "vendor": "Test",
                "amount": "10.00",
                "date": "2025-11-10",
                "category": "fuel",
            },
            headers=_auth_header(token)
        )
        assert resp.status_code == 403

    @patch("app.database.get_db_connection")
    def test_admin_can_delete_any_expense(self, mock_get_conn):
        """Admin can delete any expense."""
        cursor = MagicMock()
        # Admin trying to delete agent's expense
        agent_expense = {**SAMPLE_EXPENSE, "created_by_id": 2}
        cursor.fetchone.side_effect = [ADMIN_USER, agent_expense]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(ADMIN_USER)
        resp = client.delete("/api/expenses/1", headers=_auth_header(token))
        assert resp.status_code == 200


# ──────────────────────────────────────────────
# Parent form tests
# ──────────────────────────────────────────────

class TestParentForms:
    @patch("app.database.get_db_connection")
    def test_get_parent_form_auto_creates(self, mock_get_conn):
        """First access auto-creates blank form with 'pending' status."""
        cursor = MagicMock()
        # get_current_user, get_trip, fetchone for form (None), then fetchone for newly created form
        cursor.fetchone.side_effect = [ADMIN_USER, SAMPLE_TRIP, None, SAMPLE_PARENT_FORM]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(ADMIN_USER)
        resp = client.get("/api/trips/1/parent-form", headers=_auth_header(token))
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "pending"
        assert data["trip_id"] == 1

    @patch("app.database.get_db_connection")
    def test_update_parent_form(self, mock_get_conn):
        """Parent can update form fields."""
        cursor = MagicMock()
        updated_form = {
            **SAMPLE_PARENT_FORM,
            "legal_guardian_name": "Jane Doe",
            "youth_name": "John Doe"
        }
        cursor.fetchone.side_effect = [PARENT_USER, SAMPLE_TRIP, SAMPLE_PARENT_FORM, updated_form]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(PARENT_USER)
        resp = client.put(
            "/api/trips/1/parent-form",
            json={
                "legal_guardian_name": "Jane Doe",
                "youth_name": "John Doe"
            },
            headers=_auth_header(token)
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["legal_guardian_name"] == "Jane Doe"
        assert data["youth_name"] == "John Doe"

    @patch("app.database.get_db_connection")
    def test_mark_parent_form_completed(self, mock_get_conn):
        """Setting status to 'completed' sets completed_at."""
        cursor = MagicMock()
        completed_form = {
            **SAMPLE_PARENT_FORM,
            "status": "completed",
            "completed_at": NOW
        }
        cursor.fetchone.side_effect = [ADMIN_USER, SAMPLE_TRIP, SAMPLE_PARENT_FORM, completed_form]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(ADMIN_USER)
        resp = client.put(
            "/api/trips/1/parent-form",
            json={"status": "completed"},
            headers=_auth_header(token)
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "completed"
        assert data["completed_at"] is not None

    @patch("app.database.get_db_connection")
    def test_clinician_cannot_edit(self, mock_get_conn):
        """Clinician can GET but not PUT (clinician should get 403 on PUT)."""
        # First: clinician can GET
        cursor = MagicMock()
        cursor.fetchone.side_effect = [CLINICIAN_USER, SAMPLE_TRIP, SAMPLE_PARENT_FORM]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(CLINICIAN_USER)
        resp = client.get("/api/trips/1/parent-form", headers=_auth_header(token))
        assert resp.status_code == 200

        # Second: clinician cannot PUT
        cursor2 = MagicMock()
        cursor2.fetchone.side_effect = [CLINICIAN_USER, SAMPLE_TRIP]
        conn2 = _make_mock_conn(cursor2)
        mock_get_conn.return_value = conn2

        resp = client.put(
            "/api/trips/1/parent-form",
            json={"legal_guardian_name": "Test"},
            headers=_auth_header(token)
        )
        assert resp.status_code == 403

    @patch("app.database.get_db_connection")
    def test_delete_parent_form_admin_only(self, mock_get_conn):
        """Admin can delete, parent gets 403."""
        # First: admin can delete
        cursor = MagicMock()
        cursor.fetchone.side_effect = [ADMIN_USER, SAMPLE_TRIP, SAMPLE_PARENT_FORM]
        conn = _make_mock_conn(cursor)
        mock_get_conn.return_value = conn

        from fastapi.testclient import TestClient
        from app.main import app
        client = TestClient(app)

        token = _make_token(ADMIN_USER)
        resp = client.delete("/api/trips/1/parent-form", headers=_auth_header(token))
        assert resp.status_code == 200
        assert resp.json()["message"] == "Parent form deleted successfully"

        # Second: parent gets 403
        cursor2 = MagicMock()
        cursor2.fetchone.return_value = PARENT_USER
        conn2 = _make_mock_conn(cursor2)
        mock_get_conn.return_value = conn2

        token = _make_token(PARENT_USER)
        resp = client.delete("/api/trips/1/parent-form", headers=_auth_header(token))
        assert resp.status_code == 403
