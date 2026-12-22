"""Incident clusters and the situation summary."""

from __future__ import annotations

from pydantic import BaseModel


class IncidentCluster(BaseModel):
    """Geographic cluster of nearby emergency incident reports."""

    cluster_id: str
    cluster_name: str
    centroid_lat: float
    centroid_lon: float
    incident_count: int
    critical_count: int
    verified_count: int
    radius_km: float
    incident_ids: list[str] = []
    primary_hazard_type: str


class IncidentClusterListResponse(BaseModel):
    """Response for spatial incident clusters."""

    success: bool = True
    data: list[IncidentCluster]
    count: int


class SituationStatistics(BaseModel):
    """Structured situational intelligence metrics computed strictly from ground truth data."""

    total_active_incidents: int
    critical_incidents_count: int
    pending_triage_count: int
    verified_incidents_count: int
    assigned_incidents_count: int
    resolved_incidents_count: int
    active_clusters_count: int
    total_responders: int
    available_responders: int
    deployed_responders: int
    total_shelters: int
    available_beds: int
    active_hazards_count: int
    timestamp: str


class SituationSummaryResponse(BaseModel):
    """Complete situation intelligence response with structured stats and grounded AI briefing."""

    success: bool = True
    statistics: SituationStatistics
    briefing: str
    key_priorities: list[str] = []
    provider: str
    generated_at: str
