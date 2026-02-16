"""Conftest for unit tests that don't require a PostgreSQL database.

Overrides the session-scoped setup_test_database and function-scoped
patch_db fixtures from the parent conftest so tests in this directory
are never skipped due to missing DB connectivity.
"""
import pytest


@pytest.fixture(scope="session", autouse=True)
def setup_test_database():
    """No-op — unit tests mock the DB layer."""
    yield


@pytest.fixture(autouse=True)
def patch_db():
    """No-op — unit tests mock the DB layer."""
    yield
