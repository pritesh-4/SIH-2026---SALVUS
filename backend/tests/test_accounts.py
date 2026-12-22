"""Registration, passwords, logout, account administration and login throttling."""

from __future__ import annotations

import pytest

NEW_CITIZEN = {
    "email": "Asha@Example.com",
    "password": "correct horse 42",
    "full_name": "Asha Verma",
}


def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


async def _register(client, **overrides):
    return await client.post("/api/auth/register", json={**NEW_CITIZEN, **overrides})


async def _login(client, email=NEW_CITIZEN["email"], password=NEW_CITIZEN["password"]):
    return await client.post("/api/auth/login", json={"email": email, "password": password})


async def _admin(client):
    res = await _login(client, "authority@salvus.demo", "Salvus@Authority2026")
    return auth(res.json()["access_token"])


async def test_register_creates_a_citizen_and_logs_in(anon_client):
    res = await _register(anon_client, role="AUTHORITY")
    assert res.status_code == 201
    body = res.json()
    assert body["user"]["role"] == "CITIZEN"
    assert body["user"]["email"] == "asha@example.com"
    me = await anon_client.get("/api/auth/me", headers=auth(body["access_token"]))
    assert me.json()["user"]["user_id"] == body["user"]["id"]
    assert (await _login(anon_client)).status_code == 200


@pytest.mark.parametrize(
    "bad", [{"email": "not-an-email"}, {"password": "short"}, {"full_name": "  "}]
)
async def test_register_rejects_bad_input(anon_client, bad):
    assert (await _register(anon_client, **bad)).status_code == 422


async def test_register_rejects_duplicate_email(anon_client):
    await _register(anon_client)
    res = await _register(anon_client, email="ASHA@example.com")
    assert res.status_code == 409


async def test_logout_ends_only_that_session(anon_client):
    phone = (await _register(anon_client)).json()["access_token"]
    laptop = (await _login(anon_client)).json()["access_token"]
    assert (await anon_client.post("/api/auth/logout", headers=auth(laptop))).status_code == 200
    assert (await anon_client.get("/api/auth/me", headers=auth(laptop))).status_code == 401
    assert (await anon_client.get("/api/auth/me", headers=auth(phone))).status_code == 200


async def test_logout_also_ends_the_incident_token_from_that_session(anon_client):
    login = (await _register(anon_client)).json()["access_token"]
    report = await anon_client.post(
        "/api/incidents",
        json={"type": "flood", "latitude": 22.5, "longitude": 88.3, "is_sos": True},
        headers=auth(login),
    )
    scoped = report.json()["data"]["access_token"]
    assert (await anon_client.get("/api/auth/me", headers=auth(scoped))).status_code == 200
    await anon_client.post("/api/auth/logout", headers=auth(scoped))
    for token in (login, scoped):
        assert (await anon_client.get("/api/auth/me", headers=auth(token))).status_code == 401


async def test_password_change_revokes_every_other_session(anon_client):
    old = (await _register(anon_client)).json()["access_token"]
    body = {"current_password": NEW_CITIZEN["password"], "new_password": "another good one 7"}
    wrong = await anon_client.post(
        "/api/auth/change-password",
        json={**body, "current_password": "nope"},
        headers=auth(old),
    )
    assert wrong.status_code == 400
    res = await anon_client.post("/api/auth/change-password", json=body, headers=auth(old))
    assert res.status_code == 200
    assert (await anon_client.get("/api/auth/me", headers=auth(old))).status_code == 401
    fresh = res.json()["access_token"]
    assert (await anon_client.get("/api/auth/me", headers=auth(fresh))).status_code == 200
    assert (await _login(anon_client)).status_code == 401


async def test_authority_manages_responder_accounts(anon_client):
    admin = await _admin(anon_client)
    account = {
        "email": "boat4@example.com",
        "password": "rescue boat four",
        "full_name": "Boat Four",
        "role": "RESPONDER",
        "responder_id": "resp-101",
    }
    created = await anon_client.post("/api/users", json=account, headers=admin)
    assert created.status_code == 201
    user_id = created.json()["data"]["id"]
    assert "password" not in created.text

    token = (await _login(anon_client, account["email"], account["password"])).json()[
        "access_token"
    ]
    body = {"latitude": 22.5, "longitude": 88.4}
    own = await anon_client.post(
        "/api/responders/resp-101/location", json=body, headers=auth(token)
    )
    other = await anon_client.post(
        "/api/responders/resp-102/location", json=body, headers=auth(token)
    )
    assert (own.status_code, other.status_code) == (200, 403)

    listed = await anon_client.get("/api/users", headers=admin)
    assert user_id in [u["id"] for u in listed.json()["data"]]

    off = await anon_client.patch(f"/api/users/{user_id}", json={"is_active": False}, headers=admin)
    assert off.status_code == 200
    assert (await anon_client.get("/api/auth/me", headers=auth(token))).status_code == 401


async def test_account_administration_rules(anon_client):
    admin = await _admin(anon_client)
    base = {"email": "u@example.com", "password": "long enough 1", "full_name": "U"}
    no_unit = await anon_client.post(
        "/api/users", json={**base, "role": "RESPONDER"}, headers=admin
    )
    ghost = await anon_client.post(
        "/api/users",
        json={**base, "role": "RESPONDER", "responder_id": "nope"},
        headers=admin,
    )
    system = await anon_client.post("/api/users", json={**base, "role": "SYSTEM"}, headers=admin)
    assert (no_unit.status_code, ghost.status_code, system.status_code) == (422, 404, 422)

    me = (await anon_client.get("/api/auth/me", headers=admin)).json()["user"]["user_id"]
    lockout = await anon_client.patch(f"/api/users/{me}", json={"is_active": False}, headers=admin)
    assert lockout.status_code == 400

    citizen = auth((await _register(anon_client)).json()["access_token"])
    assert (await anon_client.get("/api/users", headers=citizen)).status_code == 403


async def test_first_admin_is_created_from_environment_once(test_db, anon_client, monkeypatch):
    from app.services.user_service import bootstrap_admin

    await test_db.execute("DELETE FROM users")
    await test_db.commit()
    monkeypatch.setenv("BOOTSTRAP_ADMIN_EMAIL", "chief@example.com")
    monkeypatch.setenv("BOOTSTRAP_ADMIN_PASSWORD", "first admin password")
    assert await bootstrap_admin(test_db) is True
    assert await bootstrap_admin(test_db) is False
    res = await _login(anon_client, "chief@example.com", "first admin password")
    assert res.json()["user"]["role"] == "AUTHORITY"


async def test_repeated_bad_logins_are_throttled(anon_client):
    codes = [(await _login(anon_client, "x@example.com", "wrong")).status_code for _ in range(11)]
    assert codes[:10] == [401] * 10
    assert codes[10] == 429


async def test_deactivation_drops_live_connections(client, monkeypatch):
    dropped = []

    async def record(user_id):
        dropped.append(user_id)

    monkeypatch.setattr("app.routes.users.disconnect_user", record)
    account = (
        await client.post(
            "/api/users",
            json={
                "email": "second@example.com",
                "password": "a-long-password",
                "full_name": "Second Dispatcher",
                "role": "AUTHORITY",
            },
        )
    ).json()["data"]
    res = await client.patch(f"/api/users/{account['id']}", json={"is_active": False})
    assert res.status_code == 200
    assert dropped == [account["id"]]
