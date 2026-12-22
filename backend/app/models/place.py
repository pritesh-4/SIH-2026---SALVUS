"""Nearby real-world places."""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel, Field

from app.models.facility import CategoryStatusReport, SafePlaceDetails


class PlaceProvenance(StrEnum):
    OSM_MAPPED = "OSM_MAPPED"
    SALVUS_VERIFIED = "SALVUS_VERIFIED"
    SEEDED_DEMO = "SEEDED_DEMO"


class PlaceFreshness(StrEnum):
    FRESH = "FRESH"
    STALE = "STALE"
    UNAVAILABLE = "UNAVAILABLE"


class PlaceCategory(StrEnum):
    HOSPITAL = "HOSPITAL"
    CLINIC = "CLINIC"
    PHARMACY = "PHARMACY"
    POLICE = "POLICE"
    FIRE_STATION = "FIRE_STATION"
    EMERGENCY_SERVICE = "EMERGENCY_SERVICE"
    SHELTER = "SHELTER"
    OTHER_RELEVANT = "OTHER_RELEVANT"

    @classmethod
    def from_str(cls, val: str) -> PlaceCategory:
        """Parse arbitrary input string into a controlled PlaceCategory enum."""
        clean = val.strip().upper().replace(" ", "_").replace("-", "_")
        if clean in ("HOSPITAL", "HOSPITALS"):
            return cls.HOSPITAL
        if clean in ("CLINIC", "CLINICS"):
            return cls.CLINIC
        if clean in ("PHARMACY", "PHARMACIES", "CHEMIST", "DRUGSTORE"):
            return cls.PHARMACY
        if clean in ("POLICE", "POLICE_STATION", "POLICE_STATIONS"):
            return cls.POLICE
        if clean in ("FIRE", "FIRE_STATION", "FIRE_STATIONS", "FIRE_DEPARTMENT"):
            return cls.FIRE_STATION
        if clean in (
            "EMERGENCY_SERVICE",
            "EMERGENCY_FACILITY",
            "EMERGENCY",
            "AMBULANCE",
            "DISASTER_RESPONSE",
        ):
            return cls.EMERGENCY_SERVICE
        if clean in ("SHELTER", "SHELTERS", "REFUGE", "EVACUATION_CENTER"):
            return cls.SHELTER
        return cls.OTHER_RELEVANT


class PlaceModel(BaseModel):
    """Normalized backend representation of a real-world geographic place."""

    id: str
    source: str = "OpenStreetMap"
    source_id: str | None = None
    provenance: PlaceProvenance = PlaceProvenance.OSM_MAPPED
    category: PlaceCategory
    name: str
    latitude: float = Field(ge=-90.0, le=90.0)
    longitude: float = Field(ge=-180.0, le=180.0)
    address: str | None = None
    city: str | None = None
    phone: str | None = None
    website: str | None = None
    opening_hours: str | None = None
    distance_km: float | None = None
    route_distance_m: float | None = None
    route_duration_s: float | None = None
    fetched_at: str

    # Human-friendly formatting & compatibility fields
    distance_meters: float | None = None
    distance_formatted: str | None = None
    amenities: list[str] = Field(default_factory=list)
    safe_place_details: SafePlaceDetails | None = None
    confidence: float = Field(default=0.85, ge=0.0, le=1.0)


class PlacesResponse(BaseModel):
    """Response schema for nearby real-world places."""

    success: bool = True
    status: str = "OK"
    freshness: PlaceFreshness = PlaceFreshness.FRESH
    data: list[PlaceModel] = Field(default_factory=list)
    count: int = 0
    searched_radius_km: float = 10.0
    radius_meters: int = 10000
    query_center: dict[str, float]
    cached: bool = False
    fetched_at: str | None = None
    category_statuses: dict[str, CategoryStatusReport] = Field(default_factory=dict)
    provider_summary: str = "Salvus Real-World Facilities Engine"


class PlaceRouteResponse(BaseModel):
    """On-demand turn-by-turn route calculation response for a single selected place."""

    success: bool = True
    place: PlaceModel
    origin: dict[str, float]
    destination: dict[str, float]
    route_distance_m: float
    route_duration_s: float
    eta_formatted: str
    coordinates: list[list[float]] = Field(default_factory=list)
    profile: str = "walking"
    is_fallback: bool = False
    is_safe_route: bool = True
    hazard_warning: str | None = None
    calculated_at: str
