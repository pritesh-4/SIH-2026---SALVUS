"""Dispatch rules: an incident, its assignment and its unit always move together."""

from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, patch

import pytest

from app.db import get_database, transaction
from app.db.migrations import _repair_missions
from app.realtime.socket_manager import sio
from app.services import mission_service
from app.services.ai.service import ai_service
from app.services.assignment_service import get_assignments_for_incident
from app.services.async_triage_task import run_async_ai_triage
from app.services.incident_service import get_incident_by_id
from app.services.mission_service import DispatchError
from app.services.responder_service import get_responder_by_id

INCIDENT = "inc-1910"  # seeded as VERIFIED
UNIT, OTHER_UNIT = "resp-101", "resp-102"


async def state(db, incident_id=INCIDENT, unit_id=UNIT):
    incident = await get_incident_by_id(db, incident_id)
    unit = await get_responder_by_id(db, unit_id)
    assignments = await get_assignments_for_incident(db, incident_id)
    return incident.status, unit.status, unit.assigned_incident_id, [a.status for a in assignments]


async def dispatch_and_advance(db, *statuses):
    mission = await mission_service.dispatch(db, INCIDENT, UNIT, actor="Desk")
    for status in statuses:
        mission = await mission_service.advance(db, mission.assignment.id, status, actor="Desk")
    return mission


async def test_a_full_mission_moves_all_three_records(test_db):
    mission = await dispatch_and_advance(test_db)
    assert await state(test_db) == ("ASSIGNED", "ASSIGNED", INCIDENT, ["ASSIGNED"])
    for status in ("EN_ROUTE", "NEARBY", "ON_SCENE"):
        await mission_service.advance(test_db, mission.assignment.id, status, actor="Desk")
        assert await state(test_db) == (status, status, INCIDENT, [status])
    await mission_service.advance(test_db, mission.assignment.id, "COMPLETED", actor="Desk")
    assert await state(test_db) == ("RESOLVED", "AVAILABLE", None, ["COMPLETED"])


@pytest.mark.parametrize("incident_id", ["inc-2048", "inc-1982"])
async def test_unverified_incidents_cannot_be_dispatched(test_db, incident_id):
    with pytest.raises(DispatchError) as err:
        await mission_service.dispatch(test_db, incident_id, UNIT, actor="Desk")
    assert err.value.code == "INCIDENT_NOT_VERIFIED"
    assert (await get_responder_by_id(test_db, UNIT)).status == "AVAILABLE"


async def test_dispatching_the_same_unit_twice_changes_nothing(test_db):
    first = await dispatch_and_advance(test_db)
    again = await mission_service.dispatch(test_db, INCIDENT, UNIT, actor="Desk")
    assert again.assignment.id == first.assignment.id
    assert not again.changed


async def test_releasing_a_unit_before_arrival_reopens_the_incident(test_db):
    await dispatch_and_advance(test_db, "EN_ROUTE")
    await mission_service.set_unit_status(test_db, UNIT, "AVAILABLE", actor="Desk")
    assert await state(test_db) == ("VERIFIED", "AVAILABLE", None, ["CANCELLED"])


async def test_unit_finishing_on_scene_resolves_the_incident(test_db):
    await dispatch_and_advance(test_db, "EN_ROUTE", "ON_SCENE")
    await mission_service.set_unit_status(test_db, UNIT, "AVAILABLE", actor="Desk")
    assert await state(test_db) == ("RESOLVED", "AVAILABLE", None, ["COMPLETED"])


@pytest.mark.parametrize("steps", [(), ("EN_ROUTE",), ("EN_ROUTE", "ON_SCENE")])
async def test_cancelling_an_incident_frees_its_unit(test_db, steps):
    await dispatch_and_advance(test_db, *steps)
    await mission_service.set_incident_status(test_db, INCIDENT, "CANCELLED", actor="Desk")
    assert await state(test_db) == ("CANCELLED", "AVAILABLE", None, ["CANCELLED"])


async def test_incident_status_cannot_claim_a_unit_that_was_never_sent(test_db):
    with pytest.raises(DispatchError) as err:
        await mission_service.set_incident_status(test_db, INCIDENT, "ASSIGNED", actor="Desk")
    assert err.value.code == "NO_ACTIVE_ASSIGNMENT"


async def test_moving_the_incident_moves_the_unit(test_db):
    await dispatch_and_advance(test_db)
    await mission_service.set_incident_status(test_db, INCIDENT, "EN_ROUTE", actor="Desk")
    assert await state(test_db) == ("EN_ROUTE", "EN_ROUTE", INCIDENT, ["EN_ROUTE"])


async def test_unit_losing_contact_keeps_its_mission(test_db):
    await dispatch_and_advance(test_db, "EN_ROUTE")
    await mission_service.set_unit_status(test_db, UNIT, "OFFLINE", actor="Desk")
    assert await state(test_db) == ("EN_ROUTE", "OFFLINE", INCIDENT, ["EN_ROUTE"])
    await mission_service.set_unit_status(test_db, UNIT, "AVAILABLE", actor="Desk")
    assert await state(test_db) == ("EN_ROUTE", "EN_ROUTE", INCIDENT, ["EN_ROUTE"])


async def test_reassigning_from_an_offline_unit_leaves_it_offline(test_db):
    await dispatch_and_advance(test_db, "EN_ROUTE")
    await mission_service.set_unit_status(test_db, UNIT, "OFFLINE", actor="Desk")
    mission = await mission_service.reassign(test_db, INCIDENT, OTHER_UNIT, actor="Desk")
    assert mission.previous_responder.id == UNIT
    assert (await state(test_db))[:3] == ("ASSIGNED", "OFFLINE", None)
    assert (await get_responder_by_id(test_db, OTHER_UNIT)).assigned_incident_id == INCIDENT


async def test_busy_or_offline_units_cannot_be_sent(test_db):
    await dispatch_and_advance(test_db)
    await test_db.execute("UPDATE incidents SET status = 'VERIFIED' WHERE id = 'inc-2048'")
    await mission_service.set_unit_status(test_db, OTHER_UNIT, "OFFLINE", actor="Desk")
    for unit, code in ((UNIT, "RESPONDER_ALREADY_ASSIGNED"), (OTHER_UNIT, "RESPONDER_OFFLINE")):
        with pytest.raises(DispatchError) as err:
            await mission_service.dispatch(test_db, "inc-2048", unit, actor="Desk")
        assert err.value.code == code


async def test_unit_without_a_mission_cannot_report_mission_progress(test_db):
    with pytest.raises(DispatchError):
        await mission_service.set_unit_status(test_db, UNIT, "EN_ROUTE", actor="Desk")


async def test_the_citizen_hears_about_the_second_unit_too(test_db):
    await test_db.execute("UPDATE incidents SET reporter_id = 'cit-1' WHERE id = ?", (INCIDENT,))
    mission = await mission_service.dispatch(test_db, INCIDENT, UNIT, actor="Desk")
    await mission_service.announce(test_db, mission)
    for unit in (UNIT, OTHER_UNIT):
        if unit == OTHER_UNIT:
            mission = await mission_service.reassign(test_db, INCIDENT, unit, actor="Desk")
            await mission_service.announce(test_db, mission)
        mission = await mission_service.advance(
            test_db, mission.assignment.id, "EN_ROUTE", actor="Desk"
        )
        await mission_service.announce(test_db, mission)
    cursor = await test_db.execute(
        "SELECT type FROM notifications WHERE recipient_id = 'cit-1' ORDER BY created_at"
    )
    assert [row["type"] for row in await cursor.fetchall()] == [
        "RESPONDER_ASSIGNED",
        "RESPONDER_EN_ROUTE",
        "ASSIGNMENT_CHANGED",
        "RESPONDER_EN_ROUTE",
    ]


async def test_failed_transaction_leaves_nothing_behind(test_db):
    with pytest.raises(RuntimeError):
        async with transaction(test_db):
            await test_db.execute("UPDATE responders SET status = 'OFFLINE'")
            raise RuntimeError("power cut")
    assert (await get_responder_by_id(test_db, UNIT)).status == "AVAILABLE"


async def test_two_desks_cannot_send_two_units(client):
    results = await asyncio.gather(
        *[
            client.post(f"/api/responders/{unit}/assign", json={"incident_id": INCIDENT})
            for unit in (UNIT, OTHER_UNIT, "resp-103", "resp-104")
        ]
    )
    assert sorted(r.status_code for r in results) == [200, 409, 409, 409]


async def test_simultaneous_reports_are_all_saved(anon_client):
    async def report(n):
        return await anon_client.post(
            "/api/incidents",
            json={
                "type": "flood",
                "severity": "HIGH",
                "description": f"House {n} is flooded",
                "latitude": 22.5,
                "longitude": 88.3 + n / 1000,
                "is_sos": True,
            },
        )

    results = await asyncio.gather(*[report(n) for n in range(25)])
    assert {r.status_code for r in results} == {201}
    assert len({r.json()["data"]["ticket_id"] for r in results}) == 25


async def test_one_phone_retrying_at_once_creates_one_incident(anon_client):
    body = {
        "type": "flood",
        "severity": "HIGH",
        "description": "Retry storm",
        "latitude": 22.5,
        "longitude": 88.3,
        "is_sos": True,
    }
    results = await asyncio.gather(
        *[
            anon_client.post("/api/incidents", json=body, headers={"Idempotency-Key": "same-key"})
            for _ in range(8)
        ]
    )
    assert {r.status_code for r in results} == {201}
    assert len({r.json()["data"]["id"] for r in results}) == 1


async def test_accepting_a_proposal_sends_the_unit(test_db):
    await mission_service.dispatch(test_db, INCIDENT, UNIT, actor="Desk", proposed=True)
    assert await state(test_db) == ("VERIFIED", "AVAILABLE", None, ["PROPOSED"])
    await mission_service.dispatch(test_db, INCIDENT, UNIT, actor="Desk")
    assert await state(test_db) == ("ASSIGNED", "ASSIGNED", INCIDENT, ["ASSIGNED"])


async def test_live_event_for_a_released_unit_does_not_name_it(test_db):
    mission = await dispatch_and_advance(test_db, "EN_ROUTE")
    mission = await mission_service.advance(
        test_db, mission.assignment.id, "CANCELLED", actor="Desk"
    )
    with patch.object(sio, "emit", new_callable=AsyncMock) as emit:
        await mission_service.announce(test_db, mission)
    sent = {call.args[0]: call.args[1] for call in emit.call_args_list}
    assert sent["incident.response_state_changed"]["status"] == "VERIFIED"
    assert "responder" not in sent["incident.response_state_changed"]
    assert sent["assignment.status_changed"]["incident"]["status"] == "VERIFIED"


async def test_late_ai_result_does_not_replace_the_operators_decision(client):
    report = {
        "type": "flood",
        "severity": "LOW",
        "description": "Water in the street",
        "latitude": 22.5,
        "longitude": 88.3,
    }
    incident_id = (await client.post("/api/incidents", json=report)).json()["data"]["id"]
    real_triage = ai_service.triage

    async def slow_triage(**kwargs):
        verified = await client.post(
            f"/api/triage/verify/{incident_id}", json={"adjusted_capability": "STRETCHER_TEAM"}
        )
        assert verified.status_code == 200
        return await real_triage(**kwargs)

    # A changed report is assessed again, and the operator decides while that is running
    db = await get_database()
    await db.execute("UPDATE incidents SET description = 'Now chest high'")
    await db.commit()
    with patch.object(ai_service, "triage", side_effect=slow_triage):
        await run_async_ai_triage(incident_id)
    triage = (await client.get(f"/api/incidents/{incident_id}")).json()["data"]["ai_triage"]
    assert triage["recommended_capability"] == "STRETCHER_TEAM"
    assert triage["review_status"] == "ADJUSTED"


async def test_report_photo_is_not_stored_with_the_retry_key(anon_client, test_db):
    body = {
        "type": "flood",
        "description": "Photo attached",
        "latitude": 22.5,
        "longitude": 88.3,
        "image_data": "data:image/png;base64,PRIVATE",
    }
    created = await anon_client.post(
        "/api/incidents", json=body, headers={"Idempotency-Key": "photo"}
    )
    assert created.status_code == 201
    assert "PRIVATE" not in created.text
    cursor = await test_db.execute("SELECT request_payload FROM idempotency_keys")
    assert [row[0] for row in await cursor.fetchall()] == [None]


async def test_upgrade_repairs_half_moved_missions(test_db):
    """Older versions could move an incident without its unit, or the other way round."""
    await dispatch_and_advance(test_db, "EN_ROUTE")
    for sql in (
        "UPDATE incidents SET status = 'ON_SCENE' WHERE id = 'inc-2048'",  # no unit was sent
        "UPDATE incidents SET status = 'ASSIGNED' WHERE id = 'inc-1910'",  # unit is further
        "UPDATE responders SET status = 'ASSIGNED' WHERE id = 'resp-103'",  # has no mission
        "UPDATE responders SET status = 'OFFLINE' WHERE id = 'resp-104'",
        "INSERT INTO assignments (id, incident_id, responder_id, status, assigned_at, created_at, "
        "updated_at) VALUES ('old', 'inc-1844', 'resp-102', 'ON_SCENE', '', '', '')",
    ):
        await test_db.execute(sql)
    await _repair_missions(test_db)
    await test_db.commit()

    assert await state(test_db) == ("EN_ROUTE", "EN_ROUTE", INCIDENT, ["EN_ROUTE"])
    assert (await get_incident_by_id(test_db, "inc-2048")).status == "VERIFIED"
    assert await state(test_db, "inc-1844", "resp-102") == (
        "RESOLVED",
        "AVAILABLE",
        None,
        ["COMPLETED"],
    )
    assert (await get_responder_by_id(test_db, "resp-103")).status == "AVAILABLE"
    assert (await get_responder_by_id(test_db, "resp-104")).status == "OFFLINE"


async def test_demo_reset_returns_every_unit_to_standby(client, test_db):
    await dispatch_and_advance(test_db, "EN_ROUTE")
    assert (await client.post("/api/simulation/reset-fleet")).status_code == 200
    assert (await get_incident_by_id(test_db, INCIDENT)).status == "VERIFIED"

    await dispatch_and_advance(test_db, "EN_ROUTE")
    assert (await client.post("/api/incidents/dev/reset")).status_code == 200
    unit = await get_responder_by_id(test_db, UNIT)
    assert (unit.status, unit.assigned_incident_id) == ("AVAILABLE", None)
