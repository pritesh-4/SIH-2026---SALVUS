"""The Geoapify and Google adapters, against canned replies."""

import json

import httpx
import pytest

from app.adapters.facilities.geoapify_provider import (
    CATEGORY_GEOAPIFY_MAPPING,
    GeoapifyFacilityProvider,
)
from app.adapters.facilities.google_places_provider import GooglePlacesFacilityProvider
from app.adapters.facilities.orchestrator import FacilityOrchestrator
from app.models import SourceStatus
from app.models.facility import FacilityCategory

LAT, LON = 22.2604, 84.8536
PLACE = {
    "id": "abc",
    "displayName": {"text": "City Hospital"},
    "location": {"latitude": LAT, "longitude": LON},
}


async def google(handler, category=FacilityCategory.HOSPITAL):
    provider = GooglePlacesFacilityProvider(api_key="test-key")
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        places, status = await provider.fetch_category(LAT, LON, 5000, category, client=client)
    return places, status, provider.get_health()


async def test_google_returns_places():
    places, status, health = await google(lambda r: httpx.Response(200, json={"places": [PLACE]}))
    assert ([p.name for p in places], status) == (["City Hospital"], "OK")
    assert health.status == SourceStatus.AVAILABLE


async def test_google_with_nothing_nearby():
    places, status, _ = await google(lambda r: httpx.Response(200, json={}))
    assert (places, status) == ([], "EMPTY")


@pytest.mark.parametrize("code", [400, 403, 429, 500])
async def test_google_refusal_is_unavailable_and_recorded(code):
    places, status, health = await google(lambda r: httpx.Response(code, json={}))
    assert (places, status) == ([], "UNAVAILABLE")
    assert (health.status, health.last_error) == (SourceStatus.FAILED, f"HTTP {code}")


async def test_google_timeout():
    def slow(request):
        raise httpx.ReadTimeout("slow", request=request)

    assert (await google(slow))[:2] == ([], "TIMEOUT")


async def test_google_is_not_asked_for_types_it_rejects():
    asked = set()

    def record(request):
        asked.update(json.loads(request.content)["includedPrimaryTypes"])
        return httpx.Response(200, json={})

    for category in FacilityCategory:
        await google(record, category)
    # One unknown type makes Google refuse the whole search
    assert not asked & {"emergency_room", "civic_centre", "establishment"}


async def test_geoapify_is_not_asked_for_hydrants_or_unknown_categories():
    asked = {c for group in CATEGORY_GEOAPIFY_MAPPING.values() for c in group.split(",")}
    assert not asked & {
        "healthcare.clinic",
        "building.community_centre",
        "amenity.public_facility",
        "emergency",  # everything from fire hydrants to defibrillators
    }
    assert set(CATEGORY_GEOAPIFY_MAPPING) == set(FacilityCategory)
    assert GeoapifyFacilityProvider(api_key="test-key").is_configured()


async def nearby(google_reply, geoapify_reply=None):
    """Nearby fire stations when Geoapify finds nothing (or fails) and Google replies this way."""
    orchestrator = FacilityOrchestrator(
        primary_provider=GeoapifyFacilityProvider(api_key="test-key")
    )
    orchestrator.google_provider = GooglePlacesFacilityProvider(api_key="test-key")
    geoapify_reply = geoapify_reply or httpx.Response(200, json={"features": []})
    asked = []

    def reply(request):
        asked.append(request.url.host)
        return google_reply if "google" in request.url.host else geoapify_reply

    async with httpx.AsyncClient(transport=httpx.MockTransport(reply)) as client:
        places, _, _, state, _ = await orchestrator.get_nearby_facilities(
            LAT, LON, categories=[FacilityCategory.FIRE_STATION], client=client
        )
    return [p.name for p in places], state.value, len(asked)


async def test_google_is_asked_when_geoapify_finds_nothing():
    found = httpx.Response(200, json={"places": [PLACE]})
    assert await nearby(found) == (["City Hospital"], "AVAILABLE", 2)


async def test_nothing_nearby_stays_nothing_nearby_when_google_fails():
    # Geoapify did answer, so this is not an outage
    assert await nearby(httpx.Response(403, json={})) == ([], "NO_RESULTS", 2)


async def test_both_failing_is_an_outage():
    down = httpx.Response(500, json={})
    assert await nearby(httpx.Response(403, json={}), down) == ([], "UNAVAILABLE", 2)


async def test_google_is_not_asked_when_geoapify_finds_places():
    feature = {
        "properties": {"name": "Panposh Fire Station", "place_id": "p1"},
        "geometry": {"type": "Point", "coordinates": [LON, LAT]},
    }
    found = httpx.Response(200, json={"features": [feature]})
    result = await nearby(httpx.Response(500, json={}), found)
    assert result == (["Panposh Fire Station"], "AVAILABLE", 1)
