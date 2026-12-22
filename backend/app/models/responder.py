"""Rescue units."""

from __future__ import annotations

from enum import StrEnum
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


class ResponderStatus(StrEnum):
    AVAILABLE = "AVAILABLE"
    ASSIGNED = "ASSIGNED"
    EN_ROUTE = "EN_ROUTE"
    NEARBY = "NEARBY"
    ON_SCENE = "ON_SCENE"
    OFFLINE = "OFFLINE"


class ResponderCapability(StrEnum):
    FLOOD_BOAT = "FLOOD_BOAT"
    AMBULANCE = "AMBULANCE"
    STRETCHER_TEAM = "STRETCHER_TEAM"
    DEBRIS_CLEAR = "DEBRIS_CLEAR"
    HAZMAT = "HAZMAT"


class ResponderCreate(BaseModel):
    """Payload for adding a unit to the fleet. The position is its base until GPS reports."""

    unit_name: ShortText
    team_lead: ShortText
    vehicle_type: ShortText
    capability: ResponderCapability
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    radio_channel: ShortText
    max_capacity: int = Field(default=6, ge=1, le=1000)


class ResponderUpdate(BaseModel):
    """Corrections to a unit's details. Its status and missions have their own routes."""

    unit_name: ShortText | None = None
    team_lead: ShortText | None = None
    vehicle_type: ShortText | None = None
    capability: ResponderCapability | None = None
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    radio_channel: ShortText | None = None
    max_capacity: int | None = Field(default=None, ge=1, le=1000)


class ResponderStatusUpdate(BaseModel):
    """Payload for reporting a unit's status. Units get missions through /assign."""

    status: ResponderStatus


class ResponderAssignmentRequest(BaseModel):
    """Payload for assigning a responder unit to an incident."""

    incident_id: str


class ResponderReassignRequest(BaseModel):
    """Payload for dynamically reassigning an active incident to a new responder unit."""

    incident_id: str
    reason: str | None = "Operational reassignment due to updated transit and capability assessment"
    actor: str = Field(default="authority", max_length=200)


class ResponderLocationUpdate(BaseModel):
    """Payload for updating real-time coordinates of a response unit."""

    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    actor: str = Field(default="responder", max_length=200)


class ResponderResponse(BaseModel):
    """Responder fleet unit schema."""

    id: str
    unit_name: str
    team_lead: str
    vehicle_type: str
    capability: str
    status: str
    latitude: float
    longitude: float
    radio_channel: str
    max_capacity: int
    current_load: int
    assigned_incident_id: str | None = None
    last_seen: str
    created_at: str
    updated_at: str


class ResponderListResponse(BaseModel):
    """Response for listing responders."""

    success: bool = True
    data: list[ResponderResponse]
    count: int


class ResponderSingleResponse(BaseModel):
    """Response for a single responder."""

    success: bool = True
    data: ResponderResponse


class ResponderLifecycleAdvanceRequest(BaseModel):
    """Payload for advancing responder along operational journey."""

    target_status: ResponderStatus
    actor: str = Field(default="authority", max_length=200)
    notes: str | None = None
