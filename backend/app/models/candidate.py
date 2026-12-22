"""Eligibility and scoring of units for an incident."""

from __future__ import annotations

from pydantic import BaseModel, Field

from app.models.incident import IncidentResponse
from app.models.responder import ResponderResponse


class ScoreBreakdown(BaseModel):
    """Auditable scoring factor breakdown with normalized components."""

    final_score: int
    capability_score: int
    distance_score: int
    eta_score: int
    workload_score: int
    availability_score: int
    severity_fit_score: int
    max_weights: dict[str, int] = Field(
        default_factory=lambda: {
            "capability": 30,
            "availability": 20,
            "distance": 15,
            "eta": 15,
            "workload": 10,
            "severity_fit": 10,
        }
    )
    severity_alignment: int | None = None
    proximity_score: int | None = None
    workload_penalty: int | None = None
    total_score: int | None = None


class CandidateExplanation(BaseModel):
    """Deterministic explanation for a responder recommendation."""

    headline: str
    positive_factors: list[str] = []
    negative_factors: list[str] = []
    breakdown: ScoreBreakdown


class CandidateResponderResponse(BaseModel):
    """Candidate responder ranked by capability, proximity, ETA, and workload."""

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
    distance_km: float
    eta_minutes: float = 0.0
    eta_formatted: str = "N/A"
    match_score: int
    match_reason: str
    is_recommended: bool
    rank: int = 1
    explanation: CandidateExplanation | None = None
    comparative_reason: str | None = None
    calculated_at: str | None = None
    route_geometry: list[list[float]] = []
    route_status: str = "ESTIMATED"


class ResponderCandidateListResponse(BaseModel):
    """Response for candidate responders matching an incident."""

    success: bool = True
    incident_id: str
    allocation_status: str = "RECOMMENDED"
    message: str | None = None
    data: list[CandidateResponderResponse]
    count: int
    calculation_id: str | None = None
    calculation_version: int = 1
    calculated_at: str | None = None
    is_recommendation_changed: bool = False
    change_reason: str | None = None
    assigned_responder_id: str | None = None
    current_assignment_eta_minutes: float | None = None


class CandidateEvaluationRequest(BaseModel):
    """Payload for evaluating candidates for an incident."""

    incident: IncidentResponse
    responders: list[ResponderResponse]
    currently_assigned_responder_id: str | None = None
    calculation_version: int = 1


class CandidateEvaluationResponse(BaseModel):
    """Response envelope for standalone candidate evaluation."""

    success: bool = True
    incident_id: str
    allocation_status: str = "RECOMMENDED"
    message: str | None = None
    data: list[CandidateResponderResponse]
    count: int
    calculation_id: str | None = None
    calculation_version: int = 1
    calculated_at: str | None = None
    is_recommendation_changed: bool = False
    change_reason: str | None = None
    assigned_responder_id: str | None = None
    current_assignment_eta_minutes: float | None = None


class CandidateFilterItem(BaseModel):
    """Individual evaluated responder item with eligibility classification."""

    responder_id: str
    unit_name: str
    capability: str
    status: str
    is_eligible: bool
    exclusion_reason: str | None = None
    match_reason: str | None = None
    responder: ResponderResponse | None = None


class CandidateGenerationResult(BaseModel):
    """Factual eligibility partition separating eligible from excluded responders."""

    incident_id: str
    incident_type: str
    required_capability: str | None = None
    eligible_responders: list[CandidateFilterItem]
    excluded_responders: list[CandidateFilterItem]
    total_evaluated: int
    total_eligible: int
    total_excluded: int


class CandidateGenerationResponse(BaseModel):
    """Response envelope for candidate generation / filtering API."""

    success: bool = True
    data: CandidateGenerationResult


class CandidateFilterRequest(BaseModel):
    """Payload for offline candidate eligibility evaluation."""

    incident: IncidentResponse
    responders: list[ResponderResponse]
    required_capability: str | None = None
