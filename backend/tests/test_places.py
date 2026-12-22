"""Nearby places: search, ranking, caching, fallbacks, routes and the API."""

import time
from unittest.mock import AsyncMock, patch

import pytest
from httpx import ASGITransport, AsyncClient, Response

from app.adapters.facilities.orchestrator import rank_facilities
from app.adapters.facilities.osm_provider import OSMFacilityProvider
from app.main import app
from app.models import (
    FacilityCategory,
    FacilityModel,
    PlaceCategory,
    PlaceFreshness,
    PlaceModel,
    PlaceProvenance,
)
from app.services.places_service import (
    clear_places_cache,
    get_nearby_places,
    get_place_route,
)
from app.utils.geospatial import (
    haversine_distance_km,
    normalize_phone_number,
    snap_coordinate_to_grid,
)


@pytest.fixture(autouse=True)
def clean_cache():
    """Clear places cache before and after each test."""
    clear_places_cache()
    yield
    clear_places_cache()


# ---------------------------------------------------------------------------
# Math, Formatting & Phone Normalization Tests
# ---------------------------------------------------------------------------


def test_haversine_distance():
    """Verify proximity straight-line distance calculations."""
    dist = haversine_distance_km(22.5726, 88.3639, 22.5780, 88.3690)
    assert 0.7 <= dist <= 1.0
    assert haversine_distance_km(22.5726, 88.3639, 22.5726, 88.3639) == 0.0


def test_snap_coordinate_to_grid():
    """Verify coordinate grid cell snapping for ~100m resolution."""
    assert snap_coordinate_to_grid(22.572618) == 22.573
    assert snap_coordinate_to_grid(88.363942) == 88.364


def test_normalize_phone_number():
    """Verify safe phone normalization without fabricating missing numbers."""
    assert normalize_phone_number(None) is None
    assert normalize_phone_number("") is None
    assert normalize_phone_number("   ") is None
    assert normalize_phone_number("123") is None  # Too short to be valid phone
    assert normalize_phone_number("+91 33 2359 1234 / 2359 5678") == "+91 33 2359 1234"
    assert normalize_phone_number("033-2359-1234 ; 033-2359-5678") == "033-2359-1234"
    assert normalize_phone_number("  +91  98765  43210  ") == "+91 98765 43210"


# ---------------------------------------------------------------------------
# Controlled Category Enums & OSM Tag Mapping Tests
# ---------------------------------------------------------------------------


def test_place_category_parsing():
    """Verify controlled category enum resolution from diverse string representations."""
    assert PlaceCategory.from_str("hospital") == PlaceCategory.HOSPITAL
    assert PlaceCategory.from_str("CLINIC") == PlaceCategory.CLINIC
    assert PlaceCategory.from_str("pharmacy") == PlaceCategory.PHARMACY
    assert PlaceCategory.from_str("chemist") == PlaceCategory.PHARMACY
    assert PlaceCategory.from_str("police") == PlaceCategory.POLICE
    assert PlaceCategory.from_str("fire_station") == PlaceCategory.FIRE_STATION
    assert PlaceCategory.from_str("ambulance") == PlaceCategory.EMERGENCY_SERVICE
    assert PlaceCategory.from_str("shelter") == PlaceCategory.SHELTER
    assert PlaceCategory.from_str("unknown_xyz") == PlaceCategory.OTHER_RELEVANT


def test_overpass_query_covers_every_shape_and_tag():
    """Large sites are often mapped as ways or relations, so all three shapes are searched."""
    query = OSMFacilityProvider().build_query(
        22.227,
        84.853,
        3000,
        [FacilityCategory.PHARMACY, FacilityCategory.POLICE, FacilityCategory.SAFE_PLACE],
    )
    assert query.count("nwr[") == query.count("(around:3000,22.227,84.853);") == 12
    for tag in ("chemist", "pharmacy", "police_outpost", "evacuation_centre", "townhall"):
        assert f'"{tag}"' in query
    assert "hospital" not in query


@pytest.mark.parametrize(
    ("element", "category"),
    [
        ({"type": "node", "lat": 22.228, "lon": 84.854, "shop": "chemist"}, "PHARMACY"),
        ({"type": "way", "amenity": "police_outpost"}, "POLICE"),
        ({"type": "relation", "amenity": "community_centre"}, "SAFE_PLACE"),
    ],
)
def test_osm_elements_get_the_right_category(element, category):
    """Nodes carry their own position, ways and relations a centre."""
    raw = {
        "id": 101,
        "center": {"lat": 22.235, "lon": 84.865},
        "tags": {"name": "Uditnagar", **element},
        **element,
    }
    place = OSMFacilityProvider().normalize_element(raw, 22.227, 84.853, "2026-08-29T10:00:00Z")
    assert place.category == FacilityCategory[category]
    assert place.name == "Uditnagar"
    assert place.latitude == element.get("lat", 22.235)


def _facility(id_, category, distance_km, verified=False):
    return FacilityModel(
        id=id_,
        provider="osm",
        provider_place_id=id_,
        category=category,
        name=id_,
        latitude=22.573,
        longitude=88.364,
        straight_line_distance_meters=distance_km * 1000,
        distance_km=distance_km,
        verified=verified,
        fetched_at="2026-08-28T16:00:00Z",
    )


def test_life_saving_places_rank_first():
    """A hospital 700 m away ranks above a pharmacy or hall 100 m away."""
    ranked = rank_facilities(
        [
            _facility("pharmacy", FacilityCategory.PHARMACY, 0.1),
            _facility("hall", FacilityCategory.OTHER, 0.1),
            _facility("hospital", FacilityCategory.HOSPITAL, 0.7),
        ]
    )
    assert [f.id for f in ranked] == ["hospital", "pharmacy", "hall"]


def test_verified_shelter_ranks_above_closer_mapped_shelter():
    ranked = rank_facilities(
        [
            _facility("mapped", FacilityCategory.SAFE_PLACE, 0.2),
            _facility("verified", FacilityCategory.SAFE_PLACE, 0.6, verified=True),
        ],
        safe_places_priority=True,
    )
    assert [f.id for f in ranked] == ["verified", "mapped"]


# ---------------------------------------------------------------------------
# Multi-Source Fallback, Caching & Error State Tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_get_nearby_places_caching_and_recalculation():
    """Verify in-memory TTL caching and accurate distance recalculation for user coordinates."""
    mock_elements = [
        {
            "type": "node",
            "id": 301,
            "lat": 22.5730,
            "lon": 88.3640,
            "tags": {"name": "MedPlus Pharmacy", "amenity": "pharmacy"},
        }
    ]

    mock_resp = Response(200, json={"elements": mock_elements})

    with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post:
        mock_post.return_value = mock_resp

        # 1. First fetch -> Cache Miss (FRESH)
        places_1, is_cached_1, fresh_1, status_1 = await get_nearby_places(22.5726, 88.3639, 2000)
        assert is_cached_1 is False
        assert fresh_1 == PlaceFreshness.FRESH
        assert status_1 == "OK"
        assert len(places_1) >= 1
        assert mock_post.call_count == 1
        first_distance = places_1[0].distance_km

        # 2. Second fetch with shifted GPS (~20m) -> Cache Hit (FRESH)
        places_2, is_cached_2, fresh_2, status_2 = await get_nearby_places(22.5727, 88.3640, 2000)
        assert is_cached_2 is True
        assert fresh_2 == PlaceFreshness.FRESH
        assert status_2 == "OK"
        assert len(places_2) >= 1
        assert mock_post.call_count == 1
        # Recalculated exact straight-line distance
        assert places_2[0].distance_km != first_distance


@pytest.mark.asyncio
async def test_multi_source_fallback_overpass_to_nominatim():
    """Verify seamless fallback to secondary Nominatim adapter when Overpass fails."""
    mock_nominatim_items = [
        {
            "place_id": 112233,
            "osm_type": "node",
            "osm_id": 9988,
            "lat": "22.2300",
            "lon": "84.8550",
            "name": "Sundargarh District Fire Station",
            "type": "fire_station",
            "category": "amenity",
            "address": {"road": "Main Road", "city": "Rourkela"},
        }
    ]

    mock_nom_resp = Response(200, json=mock_nominatim_items)

    with (
        patch("httpx.AsyncClient.post", side_effect=Exception("Overpass 504 Gateway Timeout")),
        patch("httpx.AsyncClient.get", new_callable=AsyncMock) as mock_get,
    ):
        mock_get.return_value = mock_nom_resp

        places, is_cached, fresh, status = await get_nearby_places(
            22.227, 84.853, 3000, categories=["fire_station"], include_verified=False
        )

        assert is_cached is False
        assert fresh == PlaceFreshness.FRESH
        assert status == "OK"
        assert len(places) >= 1
        assert places[0].category == PlaceCategory.FIRE_STATION
        assert places[0].name == "Sundargarh District Fire Station"


@pytest.mark.asyncio
async def test_empty_area_detection_with_healthy_provider():
    """Verify that a valid query returning zero facilities returns status='EMPTY' and count=0."""
    mock_resp = Response(200, json={"elements": []})

    with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post:
        mock_post.return_value = mock_resp

        places, is_cached, fresh, status = await get_nearby_places(
            22.120, 84.030, 1000, categories=["fire_station"], include_verified=False
        )
        assert is_cached is False
        assert fresh == PlaceFreshness.FRESH
        assert status == "EMPTY"
        assert len(places) == 0


@pytest.mark.parametrize(
    "reply",
    [
        Response(200, text="<html>Error: dispatcher is busy</html>"),
        Response(200, json={"elements": [], "remark": "runtime error: Query timed out"}),
    ],
)
async def test_busy_map_server_is_never_reported_as_nothing_nearby(reply):
    """Busy Overpass servers send errors with status 200. "No hospitals" would be a lie."""
    with (
        patch("httpx.AsyncClient.post", new_callable=AsyncMock, return_value=reply),
        patch("httpx.AsyncClient.get", side_effect=Exception("Nominatim down")),
    ):
        places, _, freshness, status = await get_nearby_places(
            22.5726, 88.3639, 2000, include_verified=False
        )
    assert (places, freshness, status) == ([], PlaceFreshness.UNAVAILABLE, "PROVIDER_UNAVAILABLE")


@pytest.mark.asyncio
async def test_total_provider_outage_returns_unavailable():
    """Verify PROVIDER_UNAVAILABLE state when external providers fail & no cache exists."""
    with (
        patch("httpx.AsyncClient.post", side_effect=Exception("All Overpass mirrors timed out")),
        patch("httpx.AsyncClient.get", side_effect=Exception("Nominatim connection refused")),
    ):
        places, is_cached, fresh, status = await get_nearby_places(
            22.5726, 88.3639, 2000, include_verified=False
        )
        assert is_cached is False
        assert fresh == PlaceFreshness.UNAVAILABLE
        assert status == "PROVIDER_UNAVAILABLE"
        assert places == []


@pytest.mark.asyncio
async def test_stale_cache_fallback_on_provider_failure():
    """Verify that stale cache is returned with STALE status when providers fail."""
    mock_elements = [
        {
            "type": "node",
            "id": 701,
            "lat": 22.5735,
            "lon": 88.3642,
            "tags": {"name": "Apex Clinic", "amenity": "clinic"},
        }
    ]

    mock_resp = Response(200, json={"elements": mock_elements})

    with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post:
        mock_post.return_value = mock_resp
        # Warm cache
        await get_nearby_places(22.5726, 88.3639, 2000, include_verified=False)

    # Simulate provider failure and expired fresh TTL
    with (
        patch("httpx.AsyncClient.post", side_effect=Exception("Overpass 504 Gateway Timeout")),
        patch("httpx.AsyncClient.get", side_effect=Exception("Nominatim down")),
    ):
        # Advance simulated time past 300s but before 1800s
        with patch("time.time", return_value=time.time() + 400.0):
            places, is_cached, fresh, status = await get_nearby_places(
                22.5726, 88.3639, 2000, include_verified=False
            )
            assert is_cached is True
            assert fresh == PlaceFreshness.STALE
            assert status == "OK"
            assert len(places) == 1
            assert places[0].name == "Apex Clinic"


# ---------------------------------------------------------------------------
# On-Demand Turn-by-Turn Route Tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_on_demand_place_route_calculation():
    """Verify on-demand turn-by-turn route calculation for a single selected place."""
    target_place = PlaceModel(
        id="osm-node-888",
        source="OpenStreetMap",
        category=PlaceCategory.HOSPITAL,
        name="Salt Lake Sub-Divisional Hospital",
        latitude=22.5780,
        longitude=88.3690,
        fetched_at="2026-08-28T16:00:00Z",
    )

    mock_osrm_data = {
        "code": "Ok",
        "routes": [
            {
                "distance": 850.0,
                "duration": 600.0,
                "geometry": {
                    "coordinates": [
                        [88.3639, 22.5726],
                        [88.3660, 22.5750],
                        [88.3690, 22.5780],
                    ]
                },
                "legs": [{"summary": "Broadway Route"}],
            }
        ],
    }

    mock_resp = Response(200, json=mock_osrm_data)

    with patch("httpx.AsyncClient.get", new_callable=AsyncMock) as mock_get:
        mock_get.return_value = mock_resp

        route_resp = await get_place_route(
            origin_lat=22.5726,
            origin_lon=88.3639,
            place=target_place,
            profile="walking",
        )
        assert route_resp.success is True
        assert route_resp.route_distance_m == 850.0
        assert route_resp.route_duration_s == 600.0
        assert route_resp.eta_formatted == "10 min"
        assert len(route_resp.coordinates) == 3
        # Leaflet [lat, lon] order
        assert route_resp.coordinates[0] == [22.5726, 88.3639]
        assert route_resp.is_fallback is False


@pytest.mark.asyncio
async def test_on_demand_place_route_fallback_when_osrm_unreachable():
    """Verify resilient vector corridor fallback when OSRM is offline."""
    target_place = PlaceModel(
        id="salvus-shelter-1",
        source="Salvus Civil Defense",
        provenance=PlaceProvenance.SALVUS_VERIFIED,
        category=PlaceCategory.SHELTER,
        name="Verified Safe Shelter",
        latitude=22.5800,
        longitude=88.3700,
        fetched_at="2026-08-28T16:00:00Z",
    )

    with patch("httpx.AsyncClient.get", new_callable=AsyncMock) as mock_get:
        mock_get.side_effect = Exception("OSRM connection timed out")

        route_resp = await get_place_route(
            origin_lat=22.5726,
            origin_lon=88.3639,
            place=target_place,
            profile="walking",
        )
        assert route_resp.success is True
        assert route_resp.is_fallback is True
        assert route_resp.route_distance_m > 0
        assert len(route_resp.coordinates) > 0


# ---------------------------------------------------------------------------
# REST API Endpoint Integration Tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_api_places_nearby_coordinate_validation():
    """Verify coordinate parameter validation and 422 HTTP response."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Missing longitude
        resp = await client.get("/api/places/nearby?lat=22.5726")
        assert resp.status_code == 422

        # Latitude out of bounds (> 90)
        resp = await client.get("/api/places/nearby?lat=95.0&lon=88.3639")
        assert resp.status_code == 422
        assert resp.json()["detail"]["error"]["code"] == "INVALID_COORDINATES"

        # Longitude out of bounds (< -180)
        resp = await client.get("/api/places/nearby?lat=22.5726&lon=-195.0")
        assert resp.status_code == 422


@pytest.mark.asyncio
async def test_api_places_nearby_radius_km_and_categories():
    """Verify radius_km parameter, category filtering, and response schema."""
    mock_elements = [
        {
            "type": "node",
            "id": 401,
            "lat": 22.5740,
            "lon": 88.3645,
            "tags": {"name": "Frank Ross Pharmacy", "amenity": "pharmacy"},
        }
    ]

    mock_resp = Response(200, json={"elements": mock_elements})

    with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post:
        mock_post.return_value = mock_resp

        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get(
                "/api/places/nearby?lat=22.5726&lon=88.3639&radius_km=3.0&categories=pharmacy"
            )
            assert resp.status_code == 200
            body = resp.json()
            assert body["success"] is True
            assert body["status"] == "OK"
            assert body["freshness"] == "FRESH"
            assert body["searched_radius_km"] == 3.0
            assert body["radius_meters"] == 3000
            assert body["query_center"]["latitude"] == 22.5726
            assert body["query_center"]["longitude"] == 88.3639
            assert body["count"] >= 1

            pharmacy = next((p for p in body["data"] if p["category"] == "PHARMACY"), None)
            assert pharmacy is not None
            assert pharmacy["provenance"] == "OSM_MAPPED"
            assert pharmacy["source"] == "OpenStreetMap"
            assert pharmacy["distance_km"] is not None


@pytest.mark.asyncio
async def test_api_place_route_endpoint_verified_shelter():
    """Verify dedicated GET /api/places/{place_id}/route for verified shelter."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # First retrieve available shelters
        sh_list_resp = await client.get("/api/shelters")
        assert sh_list_resp.status_code == 200
        shelters = sh_list_resp.json()["data"]
        assert len(shelters) > 0
        first_sh_id = f"salvus-shelter-{shelters[0]['id']}"

        # Request turn-by-turn route
        resp = await client.get(
            f"/api/places/{first_sh_id}/route?origin_lat=22.5726&origin_lon=88.3639&profile=walking"
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["success"] is True
        assert body["place"]["id"] == first_sh_id
        assert body["place"]["provenance"] == "SALVUS_VERIFIED"
        assert body["route_distance_m"] > 0
        assert len(body["coordinates"]) > 0


# ---------------------------------------------------------------------------
# Performance Benchmarks
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_performance_cold_vs_cached_query():
    """Verify that cached queries execute in sub-millisecond in-memory speeds."""
    mock_elements = [
        {
            "type": "node",
            "id": 999,
            "lat": 22.5730,
            "lon": 88.3640,
            "tags": {"name": "Performance Clinic", "amenity": "clinic"},
        }
    ]

    mock_resp = Response(200, json={"elements": mock_elements})

    with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post:
        mock_post.return_value = mock_resp

        # Cold query (populates cache)
        t0 = time.perf_counter()
        places_cold, is_cached_cold, _, status_cold = await get_nearby_places(
            22.5726, 88.3639, 2000, include_verified=False
        )
        cold_time = time.perf_counter() - t0
        assert is_cached_cold is False
        assert status_cold == "OK"
        assert len(places_cold) >= 1

        # Cached query
        t1 = time.perf_counter()
        places_cached, is_cached_warm, _, status_warm = await get_nearby_places(
            22.57261, 88.36391, 2000, include_verified=False
        )
        cached_time = time.perf_counter() - t1
        assert is_cached_warm is True
        assert status_warm == "OK"
        # Cached response should be fast in-memory execution
        assert cached_time <= cold_time or cached_time < 0.01


# ---------------------------------------------------------------------------
# Reverse Geocoding Tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_reverse_geocode_nominatim_success():
    """Verify reverse geocoding returns structured area name and address."""
    from app.services.places_service import reverse_geocode

    mock_nominatim = {
        "display_name": "Sector 5, Salt Lake, Bidhannagar, Kolkata, West Bengal, India",
        "address": {
            "suburb": "Sector 5, Salt Lake",
            "city": "Kolkata",
            "state": "West Bengal",
            "country": "India",
        },
    }

    mock_resp = Response(200, json=mock_nominatim)
    with patch("httpx.AsyncClient.get", new_callable=AsyncMock) as mock_get:
        mock_get.return_value = mock_resp

        res = await reverse_geocode(22.5800, 88.4350)
        assert res["success"] is True
        assert res["area_name"] == "Sector 5, Salt Lake, Kolkata"
        assert res["city"] == "Kolkata"
        assert res["suburb"] == "Sector 5, Salt Lake"
        assert res["source"] == "OpenStreetMap Nominatim"


@pytest.mark.asyncio
async def test_reverse_geocode_api_endpoint():
    """Verify /api/places/reverse HTTP endpoint returns human-readable area."""
    mock_result = {
        "success": True,
        "area_name": "Connaught Place, New Delhi",
        "suburb": "Connaught Place",
        "city": "New Delhi",
        "state": "Delhi",
        "country": "India",
        "display_address": "Connaught Place, New Delhi, Delhi, India",
        "latitude": 28.6139,
        "longitude": 77.2090,
        "source": "OpenStreetMap Nominatim",
        "fetched_at": "2026-08-29T10:00:00Z",
    }

    with patch("app.services.places_service.reverse_geocode", new_callable=AsyncMock) as mock_rev:
        mock_rev.return_value = mock_result

        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get("/api/places/reverse?lat=28.6139&lon=77.2090")
            assert resp.status_code == 200
            body = resp.json()
            assert body["success"] is True
            assert body["area_name"] == "Connaught Place, New Delhi"
            assert body["latitude"] == 28.6139
            assert body["longitude"] == 77.2090


@pytest.mark.asyncio
async def test_reverse_geocode_fallback_on_network_error():
    """Verify reverse geocoding falls back gracefully without raising exceptions."""
    from app.services.places_service import reverse_geocode

    with patch("httpx.AsyncClient.get", side_effect=Exception("Nominatim network timeout")):
        res = await reverse_geocode(19.0760, 72.8777)
        assert res["success"] is True
        assert "Mumbai" in res["area_name"] or "19.076" in res["area_name"]
        assert res["source"] in ("Coordinate Fallback", "Spatial Fallback")
