"""Routes and the simulated drive along them."""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel, Field

from app.models.responder import ResponderStatus


class RouteProfile(StrEnum):
    DRIVING = "driving"
    WALKING = "walking"
    BOAT = "boat"


class RouteStatus(StrEnum):
    OPTIMAL_OSRM = "OPTIMAL_OSRM"
    FALLBACK_CORRIDOR = "FALLBACK_CORRIDOR"
    ROUTE_UNAVAILABLE = "ROUTE_UNAVAILABLE"
    ERROR = "ERROR"


class RouteRequest(BaseModel):
    """Payload for requesting route between coordinates."""

    origin_latitude: float = Field(ge=-90, le=90)
    origin_longitude: float = Field(ge=-180, le=180)
    destination_latitude: float = Field(ge=-90, le=90)
    destination_longitude: float = Field(ge=-180, le=180)
    profile: RouteProfile = RouteProfile.DRIVING


class RouteResponse(BaseModel):
    """Standardized route calculation schema."""

    distance_km: float
    distance_meters: float
    duration_seconds: float
    duration_minutes: float
    eta_seconds: float | None = None
    eta_formatted: str
    coordinates: list[list[float]]  # Leaflet [lat, lon] pairs
    geometry: list[list[float]] | None = None  # GeoJSON / coordinate alias
    profile: str
    status: RouteStatus
    summary: str | None = None
    provider: str = "osrm"  # "osrm" or "salvus_fallback"
    calculated_at: str | None = None  # ISO timestamp
    is_fallback: bool = False
    is_safe_route: bool = True
    hazard_warning: str | None = None
    hazard_intersections: list[str] = Field(default_factory=list)
    safety_disclaimer: str = "Recommended route based on current available hazard data."


class RouteSingleResponse(BaseModel):
    """Response envelope for routing service."""

    success: bool = True
    data: RouteResponse


class SimulationStepRequest(BaseModel):
    """Telemetry payload for driving simulated movement along route."""

    responder_id: str
    incident_id: str
    step_index: int
    total_steps: int
    latitude: float
    longitude: float
    target_status: ResponderStatus | None = None
