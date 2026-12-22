"""Lists, live events and hazard feeds keep working at size and when something else fails."""

from __future__ import annotations

from unittest.mock import AsyncMock, patch

import httpx

from app.adapters import IMDAdapter, USGSAdapter
from app.realtime.socket_manager import sio
from app.services import hazard_service, incident_service

REPORT = {"type": "flood", "description": "Water", "latitude": 22.5, "longitude": 88.3}


async def test_incident_list_can_be_paged_and_filtered(client):
    everything = (await client.get("/api/incidents")).json()
    ids = [i["id"] for i in everything["data"]]
    assert everything["count"] == everything["total"] == len(ids) > 2

    page = (await client.get("/api/incidents?limit=2&offset=1")).json()
    assert [i["id"] for i in page["data"]] == ids[1:3]
    assert (page["count"], page["total"]) == (2, len(ids))

    closed = {"RESOLVED", "CANCELLED"}
    active = (await client.get("/api/incidents?active=true")).json()
    done = (await client.get("/api/incidents?active=false")).json()
    assert all(i["status"] not in closed for i in active["data"])
    assert all(i["status"] in closed for i in done["data"])
    assert active["total"] + done["total"] == len(ids)
    assert (await client.get("/api/incidents?limit=0")).status_code == 422


async def test_list_shows_each_caller_only_their_incidents(
    anon_client, client, citizen_headers, responder_headers
):
    own = await anon_client.post("/api/incidents", json=REPORT, headers=citizen_headers)
    listed = (await anon_client.get("/api/incidents", headers=citizen_headers)).json()
    # inc-2048 is the incident that this citizen's token was issued for
    assert {i["id"] for i in listed["data"]} == {own.json()["data"]["id"], "inc-2048"}
    listed = (await anon_client.get("/api/incidents", headers=responder_headers)).json()
    assert listed["total"] == 0


async def test_list_cost_does_not_grow_with_the_number_of_incidents(test_db):
    statements = []
    await test_db.set_trace_callback(statements.append)
    incidents = await incident_service.get_all_incidents(test_db)
    await test_db.set_trace_callback(None)
    assert len(incidents) > 2
    assert len(statements) == 5
    one = await incident_service.get_incident_by_id(test_db, incidents[0].id)
    assert one == incidents[0]


async def test_failing_live_events_do_not_fail_the_request(client):
    with patch.object(sio, "emit", new_callable=AsyncMock, side_effect=RuntimeError("down")):
        created = await client.post("/api/incidents", json=REPORT)
        assert created.status_code == 201
        incident_id = created.json()["data"]["id"]
        verified = await client.post(f"/api/triage/verify/{incident_id}", json={})
        assert verified.status_code == 200


def _counting_transport(status: int, body: dict):
    calls = []

    def respond(request):
        calls.append(str(request.url))
        return httpx.Response(status, json=body)

    return httpx.MockTransport(respond), calls


async def test_a_feed_without_alerts_is_cached_too():
    transport, calls = _counting_transport(200, {"features": []})
    adapter = USGSAdapter()
    async with httpx.AsyncClient(transport=transport) as http:
        for _ in range(3):
            alerts, _ = await adapter.fetch_alerts(client=http)
            assert alerts == []
    assert len(calls) == 1


async def test_a_missing_feed_is_not_asked_twice():
    transport, calls = _counting_transport(404, {})
    adapter = IMDAdapter()
    async with httpx.AsyncClient(transport=transport) as http:
        await adapter.fetch_alerts(client=http)
    assert len(calls) == 1
    assert adapter.failed_recently()


async def test_broken_feeds_rest_and_are_not_listed_as_sources(client):
    hazard_service.clear_hazard_cache()
    transport, calls = _counting_transport(503, {})
    try:
        async with httpx.AsyncClient(transport=transport) as http:
            await hazard_service.get_active_hazards(client=http)
            first = len(calls)
            await hazard_service.get_active_hazards(client=http)
        assert first > 0
        assert not [url for url in calls[first:] if "open-meteo" not in url]
        summary = (await client.get("/api/hazards")).json()["source_summary"]
        assert "OSDMA" not in summary and "IMD" not in summary and "USGS" not in summary
    finally:
        hazard_service.clear_hazard_cache()
