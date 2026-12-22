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


async def _sign_in(client, email, password, portal):
    return await client.post(
        "/api/auth/login", json={"email": email, "password": password, "portal": portal}
    )


async def test_one_staff_email_opens_both_sides(anon_client):
    demo = ("authority@salvus.demo", "Salvus@Authority2026")
    staff = await _sign_in(anon_client, *demo, "AUTHORITY")
    citizen = await _sign_in(anon_client, *demo, "CITIZEN")
    assert staff.json()["user"]["role"] == "AUTHORITY"
    assert citizen.json()["user"]["role"] == "CITIZEN"

    # The citizen session has no staff rights, and changing the password does not add them
    token = citizen.json()["access_token"]
    assert (await anon_client.get("/api/users", headers=auth(token))).status_code == 403
    changed = await anon_client.post(
        "/api/auth/change-password",
        json={"current_password": demo[1], "new_password": "another good one 7"},
        headers=auth(token),
    )
    assert changed.json()["user"]["role"] == "CITIZEN"
    token = changed.json()["access_token"]
    assert (await anon_client.get("/api/users", headers=auth(token))).status_code == 403


async def test_a_citizen_is_told_that_the_coordinator_side_is_closed(anon_client):
    await _register(anon_client)
    account = (NEW_CITIZEN["email"], NEW_CITIZEN["password"])
    refused = await _sign_in(anon_client, *account, "AUTHORITY")
    assert refused.status_code == 403
    assert refused.json()["error"]["code"] == "NOT_A_COORDINATOR"
    assert "access_token" not in refused.text
    wrong_password = await _sign_in(anon_client, account[0], "nope", "AUTHORITY")
    assert wrong_password.status_code == 401
    assert (await _sign_in(anon_client, *account, "CITIZEN")).status_code == 200


async def test_a_citizen_account_can_become_staff(anon_client):
    old = (await _register(anon_client)).json()
    staff = {**NEW_CITIZEN, "password": "given by the chief", "role": "AUTHORITY"}
    admin = await _admin(anon_client)
    created = await anon_client.post("/api/users", json=staff, headers=admin)
    assert created.status_code == 201
    assert created.json()["data"]["id"] == old["user"]["id"]

    # Whoever knew the old password gets nothing
    old_session = await anon_client.get("/api/auth/me", headers=auth(old["access_token"]))
    assert old_session.status_code == 401
    assert (await _login(anon_client)).status_code == 401
    login = await _login(anon_client, password="given by the chief")
    assert login.json()["user"]["role"] == "AUTHORITY"
    # A staff account is never replaced this way
    again = await anon_client.post("/api/users", json=staff, headers=admin)
    assert again.status_code == 409


async def test_first_admin_is_created_beside_the_demo_one(test_db, anon_client, monkeypatch):
    from app.services.user_service import bootstrap_admin

    await _register(anon_client)
    monkeypatch.setenv("BOOTSTRAP_ADMIN_EMAIL", NEW_CITIZEN["email"])
    monkeypatch.setenv("BOOTSTRAP_ADMIN_PASSWORD", "first admin password")
    assert await bootstrap_admin(test_db) is True
    assert await bootstrap_admin(test_db) is False
    res = await _login(anon_client, password="first admin password")
    assert res.json()["user"]["role"] == "AUTHORITY"
