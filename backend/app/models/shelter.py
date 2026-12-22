"""Shelters and shelter recommendations."""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel, Field, model_validator

from app.models.place import PlaceProvenance
from app.models.responder import ShortText


class ShelterStatus(StrEnum):
    OPEN = "OPEN"
    NEAR_CAPACITY = "NEAR_CAPACITY"
    FULL = "FULL"
    CLOSED = "CLOSED"


class ShelterCreate(BaseModel):
    """Payload for registering a shelter. Every bed is free unless stated otherwise."""

    name: ShortText
    address: ShortText
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    total_beds: int = Field(ge=1, le=1_000_000)
    available_beds: int | None = Field(default=None, ge=0)
    supplies_status: ShortText = "ADEQUATE"
    amenities: list[ShortText] = Field(default_factory=list, max_length=50)

    @model_validator(mode="after")
    def _beds_add_up(self):
        if self.available_beds is not None and self.available_beds > self.total_beds:
            raise ValueError("available_beds cannot be more than total_beds.")
        return self


class ShelterUpdate(BaseModel):
    """Payload for updating a shelter's beds, status or details."""

    name: ShortText | None = None
    address: ShortText | None = None
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    total_beds: int | None = Field(default=None, ge=1, le=1_000_000)
    amenities: list[ShortText] | None = Field(default=None, max_length=50)
    available_beds: int | None = None
    status: ShelterStatus | None = None
    supplies_status: ShortText | None = None
    actor: str = Field(default="authority", max_length=200)


class ShelterResponse(BaseModel):
    """Safe evacuation shelter schema."""

    id: str
    name: str
    address: str
    latitude: float
    longitude: float
    total_beds: int
    available_beds: int
    occupancy_rate: str
    supplies_status: str
    status: str
    amenities: list[str] = []
    is_active: bool
    created_at: str
    updated_at: str


class RecommendedShelterResponse(BaseModel):
    """Candidate evacuation shelter ranked by capacity, proximity, and safety."""

    id: str
    name: str
    address: str | None = None
    latitude: float
    longitude: float
    total_beds: int | None = None
    available_beds: int | None = None
    occupancy_rate: str | None = None
    supplies_status: str | None = None
    status: str | None = None
    distance_km: float | None = None
    distance_meters: float | None = None
    distance_formatted: str | None = None
    estimated_walk_min: int | None = None
    suitability_score: int = 0
    recommendation_reason: str = ""
    amenities: list[str] = Field(default_factory=list)
    contact_phone: str | None = None
    provenance: PlaceProvenance = PlaceProvenance.SALVUS_VERIFIED
    source: str = "Salvus Civil Defense"
    source_id: str | None = None
    is_safe: bool = True
    safety_status: str = "SAFE"
    hazard_proximity_warning: str | None = None
    is_recommended: bool = True
    fetched_at: str | None = None


class ShelterListResponse(BaseModel):
    """Response for listing shelters."""

    success: bool = True
    data: list[ShelterResponse]
    count: int


class ShelterSingleResponse(BaseModel):
    """Response for a single shelter."""

    success: bool = True
    data: ShelterResponse


class ShelterRecommendationListResponse(BaseModel):
    """Response for candidate recommended shelters."""

    success: bool = True
    data: list[RecommendedShelterResponse]
    count: int
