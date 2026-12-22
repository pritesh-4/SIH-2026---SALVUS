"""The Geoapify and Google adapters, against canned replies."""

import json

import httpx
import pytest

from app.adapters.facilities.geoapify_provider import (
    CATEGORY_GEOAPIFY_MAPPING,
    GeoapifyFacilityProvider,
)
from app.adapters.facilities.google_places_provider import GooglePlacesFacilityProvider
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
        asked.update(json.loads(request.content)["includedTypes"])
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
