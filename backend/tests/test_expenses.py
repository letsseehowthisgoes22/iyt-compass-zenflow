"""Integration tests for the expenses API endpoints.

Tests verify:
- Creating an expense (admin and assigned agent only)
- Listing expenses for a trip (all assigned roles)
- Updating an expense (admin and creator only)
- Deleting an expense (admin and creator only)
- Expense summary by category
- Access control enforcement (403 for unauthorized roles)
- 404 for missing resources
- 400 for invalid input (bad category)
"""
import pytest
from decimal import Decimal
from tests.conftest import get_auth_token, auth_header, get_test_db_connection, db_available

pytestmark = pytest.mark.skipif(not db_available, reason="PostgreSQL test DB not available")


# ──────────────────────────────────────────────
# Helper to clean expenses between tests
# ──────────────────────────────────────────────

def _clear_expenses(trip_id: int):
    conn = get_test_db_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM expenses WHERE trip_id = %s", (trip_id,))
    conn.commit()
    cursor.close()
    conn.close()


def _create_expense(client_instance, trip_id: int, token: str, **overrides) -> dict:
    """Helper: create an expense and return the response JSON."""
    payload = {
        "vendor": "Shell Gas Station",
        "amount": "45.50",
        "date": "2025-11-10",
        "category": "fuel",
    }
    payload.update(overrides)
    resp = client_instance.post(
        f"/api/trips/{trip_id}/expenses",
        json=payload,
        headers=auth_header(token),
    )
    return resp


# ──────────────────────────────────────────────
# POST /api/trips/{trip_id}/expenses
# ──────────────────────────────────────────────

class TestCreateExpense:
    def test_admin_creates_expense(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_expenses(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")
        resp = _create_expense(client, trip_id, token)

        assert resp.status_code == 201
        data = resp.json()
        assert data["vendor"] == "Shell Gas Station"
        assert Decimal(data["amount"]) == Decimal("45.50")
        assert data["date"] == "2025-11-10"
        assert data["category"] == "fuel"
        assert data["trip_id"] == trip_id
        assert data["created_by_id"] is not None
        assert data["id"] is not None
        assert data["created_at"] is not None
        assert data["updated_at"] is not None

    def test_agent_creates_expense(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_expenses(trip_id)

        token = get_auth_token(client, "agent@iyt.com", "agent123")
        resp = _create_expense(client, trip_id, token, vendor="McDonalds", category="food", amount="12.99")

        assert resp.status_code == 201
        data = resp.json()
        assert data["vendor"] == "McDonalds"
        assert data["category"] == "food"

    def test_create_with_optional_fields(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_expenses(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")
        resp = _create_expense(
            client, trip_id, token,
            vendor="Holiday Inn",
            category="lodging",
            amount="129.00",
            image_url="https://example.com/receipt.jpg",
            latitude="34.0522",
            longitude="-118.2437",
            location_name="Los Angeles, CA",
            notes="One night stay",
        )

        assert resp.status_code == 201
        data = resp.json()
        assert data["image_url"] == "https://example.com/receipt.jpg"
        assert data["location_name"] == "Los Angeles, CA"
        assert data["notes"] == "One night stay"

    def test_parent_cannot_create(self, client, seed_trip):
        trip_id = seed_trip["id"]
        token = get_auth_token(client, "parent@iyt.com", "parent123")
        resp = _create_expense(client, trip_id, token)

        assert resp.status_code == 403

    def test_clinician_cannot_create(self, client, seed_trip):
        trip_id = seed_trip["id"]
        token = get_auth_token(client, "clinician@iyt.com", "clinician123")
        resp = _create_expense(client, trip_id, token)

        assert resp.status_code == 403

    def test_invalid_category_returns_422(self, client, seed_trip):
        trip_id = seed_trip["id"]
        token = get_auth_token(client, "admin@iyt.com", "admin123")
        resp = _create_expense(client, trip_id, token, category="invalid_category")

        assert resp.status_code == 422

    def test_nonexistent_trip_returns_404(self, client, seed_users):
        token = get_auth_token(client, "admin@iyt.com", "admin123")
        resp = _create_expense(client, 99999, token)

        assert resp.status_code == 404

    def test_unauthenticated_returns_403(self, client, seed_trip):
        resp = client.post(
            f"/api/trips/{seed_trip['id']}/expenses",
            json={"vendor": "Test", "amount": "10.00", "date": "2025-01-01", "category": "fuel"},
        )
        assert resp.status_code == 403


# ──────────────────────────────────────────────
# GET /api/trips/{trip_id}/expenses
# ──────────────────────────────────────────────

class TestGetExpenses:
    def test_admin_lists_expenses(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_expenses(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")

        # Create two expenses
        _create_expense(client, trip_id, token, vendor="Gas A", category="fuel", amount="30.00")
        _create_expense(client, trip_id, token, vendor="Gas B", category="fuel", amount="40.00")

        resp = client.get(
            f"/api/trips/{trip_id}/expenses",
            headers=auth_header(token),
        )
        assert resp.status_code == 200
        expenses = resp.json()
        assert len(expenses) == 2

    def test_agent_can_list(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_expenses(trip_id)

        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        _create_expense(client, trip_id, admin_token)

        agent_token = get_auth_token(client, "agent@iyt.com", "agent123")
        resp = client.get(
            f"/api/trips/{trip_id}/expenses",
            headers=auth_header(agent_token),
        )
        assert resp.status_code == 200
        assert len(resp.json()) == 1

    def test_parent_can_list(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_expenses(trip_id)

        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        _create_expense(client, trip_id, admin_token)

        parent_token = get_auth_token(client, "parent@iyt.com", "parent123")
        resp = client.get(
            f"/api/trips/{trip_id}/expenses",
            headers=auth_header(parent_token),
        )
        assert resp.status_code == 200

    def test_clinician_can_list(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_expenses(trip_id)

        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        _create_expense(client, trip_id, admin_token)

        clinician_token = get_auth_token(client, "clinician@iyt.com", "clinician123")
        resp = client.get(
            f"/api/trips/{trip_id}/expenses",
            headers=auth_header(clinician_token),
        )
        assert resp.status_code == 200

    def test_empty_list_returns_empty_array(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_expenses(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")
        resp = client.get(
            f"/api/trips/{trip_id}/expenses",
            headers=auth_header(token),
        )
        assert resp.status_code == 200
        assert resp.json() == []

    def test_nonexistent_trip_returns_404(self, client, seed_users):
        token = get_auth_token(client, "admin@iyt.com", "admin123")
        resp = client.get(
            "/api/trips/99999/expenses",
            headers=auth_header(token),
        )
        assert resp.status_code == 404

    def test_unauthenticated_returns_403(self, client, seed_trip):
        resp = client.get(f"/api/trips/{seed_trip['id']}/expenses")
        assert resp.status_code == 403


# ──────────────────────────────────────────────
# PUT /api/expenses/{expense_id}
# ──────────────────────────────────────────────

class TestUpdateExpense:
    def test_creator_updates_expense(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_expenses(trip_id)

        agent_token = get_auth_token(client, "agent@iyt.com", "agent123")
        create_resp = _create_expense(client, trip_id, agent_token)
        expense_id = create_resp.json()["id"]

        resp = client.put(
            f"/api/expenses/{expense_id}",
            json={"vendor": "Updated Vendor", "amount": "99.99"},
            headers=auth_header(agent_token),
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["vendor"] == "Updated Vendor"
        assert Decimal(data["amount"]) == Decimal("99.99")

    def test_admin_updates_any_expense(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_expenses(trip_id)

        # Agent creates
        agent_token = get_auth_token(client, "agent@iyt.com", "agent123")
        create_resp = _create_expense(client, trip_id, agent_token)
        expense_id = create_resp.json()["id"]

        # Admin updates
        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        resp = client.put(
            f"/api/expenses/{expense_id}",
            json={"category": "lodging"},
            headers=auth_header(admin_token),
        )
        assert resp.status_code == 200
        assert resp.json()["category"] == "lodging"

    def test_non_creator_non_admin_cannot_update(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_expenses(trip_id)

        # Admin creates
        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        create_resp = _create_expense(client, trip_id, admin_token)
        expense_id = create_resp.json()["id"]

        # Agent (not creator) tries to update
        agent_token = get_auth_token(client, "agent@iyt.com", "agent123")
        resp = client.put(
            f"/api/expenses/{expense_id}",
            json={"vendor": "Hacked"},
            headers=auth_header(agent_token),
        )
        assert resp.status_code == 403

    def test_invalid_category_returns_422(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_expenses(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")
        create_resp = _create_expense(client, trip_id, token)
        expense_id = create_resp.json()["id"]

        resp = client.put(
            f"/api/expenses/{expense_id}",
            json={"category": "invalid"},
            headers=auth_header(token),
        )
        assert resp.status_code == 422

    def test_nonexistent_expense_returns_404(self, client, seed_users):
        token = get_auth_token(client, "admin@iyt.com", "admin123")
        resp = client.put(
            "/api/expenses/99999",
            json={"vendor": "Test"},
            headers=auth_header(token),
        )
        assert resp.status_code == 404

    def test_no_fields_returns_unchanged(self, client, seed_trip):
        """PUT with empty update body returns the expense unchanged."""
        trip_id = seed_trip["id"]
        _clear_expenses(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")
        create_resp = _create_expense(client, trip_id, token)
        expense_id = create_resp.json()["id"]
        original_vendor = create_resp.json()["vendor"]

        resp = client.put(
            f"/api/expenses/{expense_id}",
            json={},
            headers=auth_header(token),
        )
        assert resp.status_code == 200
        assert resp.json()["vendor"] == original_vendor


# ──────────────────────────────────────────────
# DELETE /api/expenses/{expense_id}
# ──────────────────────────────────────────────

class TestDeleteExpense:
    def test_creator_deletes_expense(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_expenses(trip_id)

        agent_token = get_auth_token(client, "agent@iyt.com", "agent123")
        create_resp = _create_expense(client, trip_id, agent_token)
        expense_id = create_resp.json()["id"]

        resp = client.delete(
            f"/api/expenses/{expense_id}",
            headers=auth_header(agent_token),
        )
        assert resp.status_code == 200
        assert resp.json()["message"] == "Expense deleted successfully"

        # Verify it's gone
        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        list_resp = client.get(
            f"/api/trips/{trip_id}/expenses",
            headers=auth_header(admin_token),
        )
        assert len(list_resp.json()) == 0

    def test_admin_deletes_any_expense(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_expenses(trip_id)

        # Agent creates
        agent_token = get_auth_token(client, "agent@iyt.com", "agent123")
        create_resp = _create_expense(client, trip_id, agent_token)
        expense_id = create_resp.json()["id"]

        # Admin deletes
        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        resp = client.delete(
            f"/api/expenses/{expense_id}",
            headers=auth_header(admin_token),
        )
        assert resp.status_code == 200

    def test_non_creator_non_admin_cannot_delete(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_expenses(trip_id)

        # Admin creates
        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        create_resp = _create_expense(client, trip_id, admin_token)
        expense_id = create_resp.json()["id"]

        # Agent (not creator) tries to delete
        agent_token = get_auth_token(client, "agent@iyt.com", "agent123")
        resp = client.delete(
            f"/api/expenses/{expense_id}",
            headers=auth_header(agent_token),
        )
        assert resp.status_code == 403

    def test_parent_cannot_delete(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_expenses(trip_id)

        admin_token = get_auth_token(client, "admin@iyt.com", "admin123")
        create_resp = _create_expense(client, trip_id, admin_token)
        expense_id = create_resp.json()["id"]

        parent_token = get_auth_token(client, "parent@iyt.com", "parent123")
        resp = client.delete(
            f"/api/expenses/{expense_id}",
            headers=auth_header(parent_token),
        )
        assert resp.status_code == 403

    def test_nonexistent_expense_returns_404(self, client, seed_users):
        token = get_auth_token(client, "admin@iyt.com", "admin123")
        resp = client.delete(
            "/api/expenses/99999",
            headers=auth_header(token),
        )
        assert resp.status_code == 404


# ──────────────────────────────────────────────
# GET /api/trips/{trip_id}/expenses/summary
# ──────────────────────────────────────────────

class TestExpenseSummary:
    def test_summary_with_expenses(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_expenses(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")

        _create_expense(client, trip_id, token, vendor="Gas A", category="fuel", amount="30.00")
        _create_expense(client, trip_id, token, vendor="Gas B", category="fuel", amount="20.00")
        _create_expense(client, trip_id, token, vendor="Diner", category="food", amount="15.50")
        _create_expense(client, trip_id, token, vendor="Hotel", category="lodging", amount="120.00")
        _create_expense(client, trip_id, token, vendor="Tape", category="supplies", amount="8.25")
        _create_expense(client, trip_id, token, vendor="Toll", category="other", amount="5.00")

        resp = client.get(
            f"/api/trips/{trip_id}/expenses/summary",
            headers=auth_header(token),
        )
        assert resp.status_code == 200
        data = resp.json()

        assert Decimal(data["total"]) == Decimal("198.75")
        assert Decimal(data["fuel"]) == Decimal("50.00")
        assert Decimal(data["food"]) == Decimal("15.50")
        assert Decimal(data["lodging"]) == Decimal("120.00")
        assert Decimal(data["supplies"]) == Decimal("8.25")
        assert Decimal(data["other"]) == Decimal("5.00")
        assert data["count"] == 6

    def test_summary_empty_trip(self, client, seed_trip):
        trip_id = seed_trip["id"]
        _clear_expenses(trip_id)

        token = get_auth_token(client, "admin@iyt.com", "admin123")
        resp = client.get(
            f"/api/trips/{trip_id}/expenses/summary",
            headers=auth_header(token),
        )
        assert resp.status_code == 200
        data = resp.json()

        assert Decimal(data["total"]) == Decimal("0")
        assert data["count"] == 0

    def test_agent_can_view_summary(self, client, seed_trip):
        trip_id = seed_trip["id"]
        token = get_auth_token(client, "agent@iyt.com", "agent123")
        resp = client.get(
            f"/api/trips/{trip_id}/expenses/summary",
            headers=auth_header(token),
        )
        assert resp.status_code == 200

    def test_parent_can_view_summary(self, client, seed_trip):
        trip_id = seed_trip["id"]
        token = get_auth_token(client, "parent@iyt.com", "parent123")
        resp = client.get(
            f"/api/trips/{trip_id}/expenses/summary",
            headers=auth_header(token),
        )
        assert resp.status_code == 200

    def test_nonexistent_trip_returns_404(self, client, seed_users):
        token = get_auth_token(client, "admin@iyt.com", "admin123")
        resp = client.get(
            "/api/trips/99999/expenses/summary",
            headers=auth_header(token),
        )
        assert resp.status_code == 404

    def test_unauthenticated_returns_403(self, client, seed_trip):
        resp = client.get(f"/api/trips/{seed_trip['id']}/expenses/summary")
        assert resp.status_code == 403
