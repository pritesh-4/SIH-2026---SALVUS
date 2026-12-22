"""Pytest configuration and shared fixtures for Salvus backend tests."""

from __future__ import annotations

import os
import sys
import tempfile

import httpx
import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

# Ensure the backend root is on sys.path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

# Tests must never use the developer's real keys, database or upload folder. Set before `app`
# is imported, because importing it reads backend/.env.
for _key in (
    "GEMINI_API_KEY",
    "GROQ_API_KEY",
    "GEOAPIFY_API_KEY",
    "GOOGLE_PLACES_API_KEY",
    "GOOGLE_MAPS_API_KEY",
):
    os.environ[_key] = ""
os.environ.update(
    ENVIRONMENT="development",
    DEMO_MODE="true",
    SECRET_KEY="test-only-signing-key-0123456789abcdef",
    SMS_PROVIDER="demo",
    STORAGE_PROVIDER="local",
    STORAGE_LOCAL_DIR=tempfile.mkdtemp(prefix="salvus-test-uploads-"),
)

from app.auth.jwt_handler import UserRole, create_access_token
from app.db import close_database, init_database
from app.db.seed import seed_database
from app.main import app
from app.security.rate_limiter import ALL_LIMITERS


@pytest.fixture(autouse=True)
def block_network(request, monkeypatch):
    """Fail outgoing requests at once, so results never depend on outside services.

    Tests marked `live` may use the network. SALVUS_LIVE_TESTS=1 allows it for the whole suite.
    """
    if os.getenv("SALVUS_LIVE_TESTS") or request.node.get_closest_marker("live"):
        return

    async def refuse(self, request):
        raise httpx.ConnectError("Network access is blocked in tests", request=request)

    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", refuse)


@pytest_asyncio.fixture(scope="session")
async def test_db():
    """Open a temporary database file for the test session. Requests connect to it separately."""
    db = await init_database(os.path.join(tempfile.mkdtemp(prefix="salvus-test-db-"), "test.db"))
    yield db
    await close_database()


@pytest_asyncio.fixture(autouse=True)
async def reset_seed_tables(test_db):
    """Reset and seed tables before each test to guarantee repeatable test isolation."""
    from app.services.sms.factory import get_sms_provider

    get_sms_provider(force_refresh=True)
    for limiter in ALL_LIMITERS:
        limiter.reset()
    await test_db.execute("DELETE FROM revoked_sessions")
    await test_db.execute("DELETE FROM notification_deliveries")
    await test_db.execute("DELETE FROM notifications")
    await test_db.execute("DELETE FROM incident_events")
    await test_db.execute("DELETE FROM incident_attachments")
    await test_db.execute("DELETE FROM ai_triage_assessments")
    await test_db.execute("DELETE FROM assignments")
    await test_db.execute("DELETE FROM responders")
    await test_db.execute("DELETE FROM shelters")
    await test_db.execute("DELETE FROM emergency_contacts")
    await test_db.execute("DELETE FROM citizen_profiles")
    await test_db.execute("DELETE FROM idempotency_keys")
    await test_db.execute("DELETE FROM incidents")
    await test_db.execute("DELETE FROM users")
    await test_db.commit()
    await seed_database(test_db)
    yield


@pytest.fixture
def authority_token():
    """Generate signed JWT token with AUTHORITY role."""
    return create_access_token(
        user_id="test-authority-1",
        role=UserRole.AUTHORITY,
        name="Dispatcher Mukherjee",
    )


@pytest.fixture
def citizen_token():
    """Generate signed JWT token with CITIZEN role."""
    return create_access_token(
        user_id="test-citizen-1",
        role=UserRole.CITIZEN,
        name="Test Citizen User",
        scoped_incident_id="inc-2048",
    )


@pytest.fixture
def responder_token():
    """Generate signed JWT token with RESPONDER role."""
    return create_access_token(
        user_id="test-responder-1",
        role=UserRole.RESPONDER,
        name="NDRF Unit 4",
        scoped_responder_id="resp-101",
    )


@pytest.fixture
def authority_headers(authority_token):
    return {"Authorization": f"Bearer {authority_token}"}


@pytest.fixture
def citizen_headers(citizen_token):
    return {"Authorization": f"Bearer {citizen_token}"}


@pytest.fixture
def responder_headers(responder_token):
    return {"Authorization": f"Bearer {responder_token}"}


@pytest_asyncio.fixture
async def client(test_db, reset_seed_tables, authority_headers):
    """Provide an async HTTP test client against the FastAPI app with default authority auth."""
    transport = ASGITransport(app=app)
    async with AsyncClient(
        transport=transport, base_url="http://test", headers=authority_headers
    ) as ac:
        yield ac


@pytest_asyncio.fixture
async def anon_client(test_db, reset_seed_tables):
    """Provide an unauthenticated async HTTP test client."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac
