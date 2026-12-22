"""Authorities set up a real deployment: rescue units and shelters."""

import pytest

from app.realtime import socket_manager

UNIT = {
    "unit_name": "ODRAF Boat 7",
    "team_lead": "Insp. R. Sahu",
    "vehicle_type": "Inflatable boat",
    "capability": "FLOOD_BOAT",
    "latitude": 22.26,
    "longitude": 84.85,
    "radio_channel": "VHF 12",
    "max_capacity": 8,
}
SHELTER = {
    "name": "Sector 2 School",
    "address": "Sector 2, Rourkela",
    "latitude": 22.25,
    "longitude": 84.86,
    "total_beds": 100,
    "amenities": ["Medical post"],
}


@pytest.fixture
def events(monkeypatch):
    sent = []

    async def record(event, payload, room=None):
        sent.append((event, payload.get("id"), room))

    monkeypatch.setattr(socket_manager, "_send", record)
    return sent


async def test_new_unit_can_be_sent_on_a_mission(client, events):
    created = await client.post("/api/responders", json=UNIT)
    assert created.status_code == 201
    unit = created.json()["data"]
    assert unit["status"] == "AVAILABLE"
    assert {k: unit[k] for k in UNIT} == UNIT
    assert ("responder.status_changed", unit["id"], "authorities") in events

    incident = await client.post(
        "/api/incidents",
        json={
            "type": "flood",
            "severity": "HIGH",
            "description": "Water rising",
            "latitude": 22.26,
            "longitude": 84.86,
        },
    )
    incident_id = incident.json()["data"]["id"]
    await client.post(f"/api/triage/verify/{incident_id}", json={})
    sent = await client.post(
        f"/api/responders/{unit['id']}/assign", json={"incident_id": incident_id}
    )
    assert sent.json()["data"]["status"] == "ASSIGNED"

    # Editing the unit mid-mission leaves the mission alone
    edited = await client.patch(f"/api/responders/{unit['id']}", json={"team_lead": "SI P. Das"})
    data = edited.json()["data"]
    assert (data["team_lead"], data["status"]) == ("SI P. Das", "ASSIGNED")
    assert data["assigned_incident_id"] == incident_id


async def test_new_shelter_is_recommended_nearby(client, events):
    created = await client.post("/api/shelters", json=SHELTER)
    assert created.status_code == 201
    shelter = created.json()["data"]
    assert (shelter["available_beds"], shelter["occupancy_rate"]) == (100, "0%")
    assert (shelter["status"], shelter["amenities"]) == ("OPEN", ["Medical post"])
    assert ("shelter.updated", shelter["id"], "authorities") in events

    nearby = await client.get("/api/shelters/recommendations?lat=22.26&lon=84.85")
    assert shelter["id"] in [s["id"] for s in nearby.json()["data"]]


async def test_shelter_status_follows_its_beds(client):
    url = "/api/shelters/" + (await client.post("/api/shelters", json=SHELTER)).json()["data"]["id"]

    async def patch(**body):
        response = await client.patch(url, json=body)
        assert response.status_code == 200, response.text
        data = response.json()["data"]
        return data["status"], data["available_beds"], data["occupancy_rate"]

    assert await patch(available_beds=0) == ("FULL", 0, "100%")
    assert await patch(available_beds=60) == ("OPEN", 60, "40%")
    assert await patch(available_beds=10) == ("NEAR_CAPACITY", 10, "90%")
    # 90 people stay when beds are added
    assert await patch(total_beds=200) == ("OPEN", 110, "45%")
    # Someone on site knows better than the count: an unrelated edit must not reopen it
    assert await patch(status="FULL") == ("FULL", 110, "45%")
    assert await patch(supplies_status="LOW") == ("FULL", 110, "45%")
    # A closed shelter stays closed until someone opens it
    assert await patch(status="CLOSED") == ("CLOSED", 110, "45%")
    assert await patch(available_beds=0) == ("CLOSED", 0, "100%")
    assert await patch(status="OPEN", available_beds=200) == ("OPEN", 200, "0%")


async def test_shelter_details_can_be_corrected(client):
    changes = {"name": "Stadium Hub", "latitude": 22.5, "amenities": ["Water"]}
    data = (await client.patch("/api/shelters/shl-01", json=changes)).json()["data"]
    assert {k: data[k] for k in changes} == changes
    assert (data["total_beds"], data["available_beds"]) == (600, 420)


@pytest.mark.parametrize(
    ("path", "body", "name"),
    [("/api/responders", UNIT, "unit_name"), ("/api/shelters", SHELTER, "name")],
)
async def test_names_are_unique(client, path, body, name):
    first = (await client.post(path, json=body)).json()["data"]
    again = await client.post(path, json={**body, name: body[name].upper()})
    assert again.status_code == 409
    other = (await client.post(path, json={**body, name: "Other"})).json()["data"]
    assert (await client.patch(f"{path}/{other['id']}", json={name: body[name]})).status_code == 409
    # Keeping its own name is fine
    assert (await client.patch(f"{path}/{first['id']}", json={name: body[name]})).is_success


@pytest.mark.parametrize(
    ("path", "body"),
    [
        ("/api/responders", {**UNIT, "capability": "HELICOPTER"}),
        ("/api/responders", {**UNIT, "latitude": 91}),
        ("/api/responders", {**UNIT, "unit_name": "   "}),
        ("/api/responders", {**UNIT, "max_capacity": 0}),
        ("/api/shelters", {**SHELTER, "total_beds": 0}),
        ("/api/shelters", {**SHELTER, "available_beds": 101}),
        ("/api/shelters", {**SHELTER, "longitude": 181}),
    ],
)
async def test_bad_input_is_refused(client, path, body):
    assert (await client.post(path, json=body)).status_code == 422


async def test_unknown_unit_and_shelter(client):
    for path in ("/api/responders/nope", "/api/shelters/nope"):
        assert (await client.patch(path, json={"latitude": 22.0})).status_code == 404


async def test_only_authorities_may_set_up(client, anon_client, citizen_headers, responder_headers):
    calls = [
        ("POST", "/api/responders", UNIT),
        ("PATCH", "/api/responders/resp-101", {"team_lead": "X"}),
        ("POST", "/api/shelters", SHELTER),
        ("PATCH", "/api/shelters/shl-01", {"name": "X"}),
    ]
    for method, path, body in calls:
        assert (await anon_client.request(method, path, json=body)).status_code == 401
        for headers in (citizen_headers, responder_headers):
            response = await client.request(method, path, json=body, headers=headers)
            assert response.status_code == 403
