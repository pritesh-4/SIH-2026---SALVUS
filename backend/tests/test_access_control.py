"""Who may read, change or create what: anonymous callers, citizens, responders, authorities."""

from __future__ import annotations

import pytest

from app.auth.jwt_handler import UserRole, create_access_token

SOS = {
    "type": "flood",
    "severity": "HIGH",
    "description": "Water rising on the ground floor",
    "reporter_name": "Asha Verma",
    "reporter_phone": "+91 98300 00001",
    "latitude": 22.57,
    "longitude": 88.36,
    "is_sos": True,
}


def bearer(user_id: str, role: UserRole, **claims) -> dict:
    return {"Authorization": f"Bearer {create_access_token(user_id, role, **claims)}"}


async def _login(client, email, password):
    return await client.post("/api/auth/login", json={"email": email, "password": password})


# --- Token minting and demo accounts ---------------------------------------------------------


@pytest.mark.parametrize("path", ["/api/auth/token", "/api/auth/demo-token"])
async def test_nobody_can_mint_a_token(anon_client, path):
    res = await anon_client.post(path, json={"role": "SYSTEM"})
    assert res.status_code == 404


async def test_production_refuses_to_start_without_secret_key(monkeypatch):
    from app import config

    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.delenv("SECRET_KEY", raising=False)
    with pytest.raises(RuntimeError, match="SECRET_KEY"):
        config.validate_startup()
    monkeypatch.setenv("SECRET_KEY", "too-short")
    with pytest.raises(RuntimeError, match="SECRET_KEY"):
        config.validate_startup()


async def test_demo_accounts_are_disabled_outside_demo_mode(anon_client, test_db):
    from app.db.seed import disable_demo_accounts

    assert (await _login(anon_client, "authority@salvus.demo", "Salvus@Authority2026")).is_success
    await disable_demo_accounts(test_db)
    for email, password in (
        ("authority@salvus.demo", "Salvus@Authority2026"),
        ("citizen@salvus.demo", "Salvus@Citizen2026"),
    ):
        assert (await _login(anon_client, email, password)).status_code == 401


@pytest.mark.parametrize(
    "path",
    [
        "/api/incidents/dev/seed",
        "/api/incidents/dev/reset",
        "/api/simulation/reset-fleet",
        "/api/simulation/step",
    ],
)
async def test_demo_tools_do_not_exist_outside_demo_mode(client, monkeypatch, path):
    monkeypatch.setenv("DEMO_MODE", "false")
    res = await client.post(
        path, json={"responder_id": "resp-101", "latitude": 22.5, "longitude": 88.3}
    )
    assert res.status_code == 404
    incidents = (await client.get("/api/incidents")).json()["count"]
    assert incidents == 4


# --- Reads -----------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "path",
    [
        "/api/incidents",
        "/api/incidents/inc-2048",
        "/api/incidents/inc-2048/assignments",
        "/api/assignments",
        "/api/responders",
        "/api/responders/resp-101",
        "/api/hazards/clusters",
        "/api/situation/summary",
    ],
)
async def test_operational_data_requires_login(anon_client, path):
    assert (await anon_client.get(path)).status_code == 401


@pytest.mark.parametrize(
    "path",
    ["/api/assignments", "/api/responders", "/api/hazards/clusters", "/api/situation/summary"],
)
async def test_citizens_cannot_read_command_data(anon_client, path):
    res = await anon_client.get(path, headers=bearer("cit-a", UserRole.CITIZEN))
    assert res.status_code == 403


async def test_active_lookup_only_returns_own_incident(anon_client):
    created = (await anon_client.post("/api/incidents", json=SOS)).json()["data"]
    params = {"incident_id": created["id"]}

    stranger = bearer("cit-stranger", UserRole.CITIZEN)
    for headers in ({}, stranger):
        res = await anon_client.get("/api/incidents/active", params=params, headers=headers)
        assert res.status_code == 200
        assert res.json()["data"] is None

    own = {"Authorization": f"Bearer {created['access_token']}"}
    res = await anon_client.get("/api/incidents/active", params=params, headers=own)
    assert res.json()["data"]["id"] == created["id"]


async def test_citizen_list_contains_only_own_incidents(anon_client):
    created = (await anon_client.post("/api/incidents", json=SOS)).json()["data"]
    own = {"Authorization": f"Bearer {created['access_token']}"}
    data = (await anon_client.get("/api/incidents", headers=own)).json()["data"]
    assert [i["id"] for i in data] == [created["id"]]


# --- SOS takeover ----------------------------------------------------------------------------


async def test_sos_with_someone_elses_phone_gets_its_own_record(anon_client):
    victim = (await anon_client.post("/api/incidents", json=SOS)).json()["data"]
    attacker = (
        await anon_client.post(
            "/api/incidents",
            json={**SOS, "description": "x", "reporter_name": "Mallory", "latitude": 22.6},
        )
    ).json()["data"]
    assert attacker["id"] != victim["id"]
    assert attacker["reporter_name"] == "Mallory"


async def test_identical_reports_from_two_people_stay_separate(anon_client):
    first = (await anon_client.post("/api/incidents", json=SOS)).json()["data"]
    second = (await anon_client.post("/api/incidents", json=SOS)).json()["data"]
    assert first["id"] != second["id"]


async def test_idempotency_keys_are_private_to_each_account(anon_client):
    ids = []
    for who in ("cit-a", "cit-b"):
        res = await anon_client.post(
            "/api/incidents",
            json=SOS,
            headers={**bearer(who, UserRole.CITIZEN), "Idempotency-Key": "same-key"},
        )
        ids.append(res.json()["data"]["id"])
    assert ids[0] != ids[1]


# --- Responders ------------------------------------------------------------------------------


@pytest.mark.parametrize("claims", [{}, {"scoped_responder_id": "resp-102"}])
async def test_responder_can_only_touch_own_unit(anon_client, claims):
    headers = bearer("r1", UserRole.RESPONDER, **claims)
    calls = [
        ("PATCH", "/api/responders/resp-101/status", {"status": "OFFLINE"}),
        ("POST", "/api/responders/resp-101/lifecycle", {"target_status": "OFFLINE"}),
        ("POST", "/api/responders/resp-101/location", {"latitude": 1.0, "longitude": 1.0}),
    ]
    for method, path, body in calls:
        res = await anon_client.request(method, path, json=body, headers=headers)
        assert res.status_code == 403, path


async def test_responder_sees_only_own_unit_and_missions(anon_client):
    headers = bearer("r1", UserRole.RESPONDER, scoped_responder_id="resp-102")
    units = (await anon_client.get("/api/responders", headers=headers)).json()["data"]
    assert [u["id"] for u in units] == ["resp-102"]
    res = await anon_client.get("/api/incidents/inc-2048", headers=headers)
    assert res.status_code == 403


# --- Live channels ---------------------------------------------------------------------------


async def test_citizen_cannot_join_another_incident_channel(anon_client):
    from app.auth.jwt_handler import AuthenticatedUser
    from app.realtime.socket_manager import may_join_room

    created = (await anon_client.post("/api/incidents", json=SOS)).json()["data"]
    room = f"incident:{created['id']}"
    stranger = AuthenticatedUser(user_id="cit-stranger", role=UserRole.CITIZEN)
    owner = AuthenticatedUser(user_id=created["reporter_id"], role=UserRole.CITIZEN)
    unit = AuthenticatedUser(user_id="r1", role=UserRole.RESPONDER, scoped_responder_id="resp-101")
    authority = AuthenticatedUser(user_id="a1", role=UserRole.AUTHORITY)

    assert not await may_join_room(None, room)
    assert not await may_join_room(stranger, room)
    assert not await may_join_room(unit, room)
    assert await may_join_room(owner, room)
    assert await may_join_room(authority, room)
    assert not await may_join_room(stranger, "authorities")
    assert not await may_join_room(stranger, "user:someone-else")
    assert not await may_join_room(stranger, "made-up-room")
