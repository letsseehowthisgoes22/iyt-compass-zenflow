"""Test fixtures for backend API tests.

Uses a real PostgreSQL test database (iyt_transport_test) to validate
all queries against real SQL. Falls back to skipping if PostgreSQL
is not available.
"""
import os
import pytest
import psycopg
from psycopg.rows import dict_row
from unittest.mock import patch
from app.auth import hash_password

# Point at a dedicated test database so we never touch production data
TEST_DATABASE_URL = os.getenv(
    "TEST_DATABASE_URL",
    "postgresql://postgres:postgres@localhost:5432/iyt_transport_test",
)


def _db_available() -> bool:
    """Check whether the test database is reachable."""
    try:
        conn = psycopg.connect(TEST_DATABASE_URL, row_factory=dict_row)
        conn.close()
        return True
    except Exception:
        return False


# Skip the entire test suite if the DB is unreachable
db_available = _db_available()


def get_test_db_connection():
    """Return a connection to the test database."""
    return psycopg.connect(TEST_DATABASE_URL, row_factory=dict_row)


@pytest.fixture(scope="session", autouse=True)
def setup_test_database():
    """Create all tables once for the test session."""
    if not db_available:
        pytest.skip("PostgreSQL test database not available")

    # Patch get_db_connection before importing anything from app
    with patch("app.database.get_db_connection", get_test_db_connection), \
         patch("app.database.DATABASE_URL", TEST_DATABASE_URL):
        from app.database import init_db
        init_db()

    yield

    # Cleanup: drop test-specific data but leave tables for inspection
    if db_available:
        conn = get_test_db_connection()
        cursor = conn.cursor()
        for table in [
            "document_access_log", "device_tokens", "flight_cache",
            "messages", "documents", "location_updates", "client_notes",
            "expenses", "milestones", "parent_forms",
            "trips", "users",
        ]:
            cursor.execute(f"DELETE FROM {table}")
        conn.commit()
        cursor.close()
        conn.close()


@pytest.fixture(autouse=True)
def patch_db():
    """Redirect every DB call in the app to the test database."""
    if not db_available:
        pytest.skip("PostgreSQL test database not available")

    # Patch get_db_connection at the source - all modules now use database.get_db_connection()
    with patch("app.database.get_db_connection", get_test_db_connection):
        yield


@pytest.fixture()
def client():
    """FastAPI TestClient, already patched to use the test DB."""
    from fastapi.testclient import TestClient
    from app.main import app
    return TestClient(app)


@pytest.fixture()
def seed_users():
    """Insert the four default users and return their data."""
    conn = get_test_db_connection()
    cursor = conn.cursor()

    # Hash passwords with bcrypt for realistic test data
    seed_data = [
        ('admin@iyt.com', hash_password('admin123'), 'admin', 'Admin', 'User'),
        ('agent@iyt.com', hash_password('agent123'), 'agent', 'Transport', 'Agent'),
        ('parent@iyt.com', hash_password('parent123'), 'parent', 'Parent', 'User'),
        ('clinician@iyt.com', hash_password('clinician123'), 'clinician', 'Dr', 'Smith'),
    ]
    for email, pw_hash, role, first, last in seed_data:
        cursor.execute("""
            INSERT INTO users (email, password, role, first_name, last_name)
            VALUES (%s, %s, %s, %s, %s)
            ON CONFLICT (email) DO NOTHING
        """, (email, pw_hash, role, first, last))
    conn.commit()

    cursor.execute("SELECT id, email, role, first_name, last_name FROM users ORDER BY id")
    users = cursor.fetchall()
    cursor.close()
    conn.close()

    return {u["role"]: u for u in users}


@pytest.fixture()
def seed_trip(seed_users):
    """Insert a test trip assigned to the seeded users."""
    conn = get_test_db_connection()
    cursor = conn.cursor()

    admin = seed_users["admin"]
    agent = seed_users["agent"]
    parent = seed_users["parent"]
    clinician = seed_users["clinician"]

    cursor.execute("""
        INSERT INTO trips (
            client_name, pickup_location, dropoff_location,
            scheduled_start, assigned_agent_id, assigned_parent_id,
            assigned_clinician_id, created_by_id, status, flight_number, airline
        ) VALUES (
            'Test Client', '123 Main St', '456 Oak Ave',
            '2025-11-10 09:00:00', %s, %s, %s, %s, 'scheduled', 'AA100', 'American Airlines'
        ) RETURNING *
    """, (agent["id"], parent["id"], clinician["id"], admin["id"]))

    trip = cursor.fetchone()
    conn.commit()
    cursor.close()
    conn.close()

    return trip


def get_auth_token(client_instance, email: str, password: str) -> str:
    """Helper: log in and return the JWT token."""
    resp = client_instance.post("/api/auth/login", json={
        "email": email,
        "password": password,
    })
    assert resp.status_code == 200, f"Login failed for {email}: {resp.text}"
    return resp.json()["token"]


def auth_header(token: str) -> dict:
    """Helper: return Authorization header dict."""
    return {"Authorization": f"Bearer {token}"}
