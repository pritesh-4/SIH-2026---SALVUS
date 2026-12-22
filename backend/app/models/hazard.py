"""Hazard alerts, their sources and area safety."""

from __future__ import annotations

from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field

from app.models.shelter import RecommendedShelterResponse


class HazardSeverity(StrEnum):
    CRITICAL = "CRITICAL"
    WARNING = "WARNING"
    WATCH = "WATCH"
    ADVISORY = "ADVISORY"
    INFO = "INFO"


class HazardType(StrEnum):
    FLOOD = "FLOOD"
    EARTHQUAKE = "EARTHQUAKE"
    WEATHER = "WEATHER"
    CYCLONE = "CYCLONE"
    FIRE = "FIRE"
    INFRASTRUCTURE = "INFRASTRUCTURE"
    OTHER = "OTHER"


class AreaSafetyLevel(StrEnum):
    SAFE = "SAFE"
    WATCH = "WATCH"
    WARNING = "WARNING"
    CRITICAL = "CRITICAL"
    NO_DATA = "NO_DATA"
    LOCATION_REQUIRED = "LOCATION_REQUIRED"


class AlertProvenance(StrEnum):
    """Verifiable data provenance classification for disaster alerts."""

    LIVE = "LIVE"
    CACHED = "CACHED"
    FALLBACK = "FALLBACK"
    SIMULATED = "SIMULATED"


class GeographicForm(StrEnum):
    """Geographic form classification of a hazard alert (Phase 2C)."""

    POINT = "POINT"
    CIRCLE = "CIRCLE"
    POLYGON = "POLYGON"
    DISTRICT = "DISTRICT"
    UNKNOWN = "UNKNOWN"


class RelevanceLevel(StrEnum):
    """Geographic and life-safety relevance tier for a citizen location (Phase 2C)."""

    IMMEDIATE = "IMMEDIATE"
    LOCAL = "LOCAL"
    REGIONAL = "REGIONAL"
    UNKNOWN = "UNKNOWN"
    IRRELEVANT = "IRRELEVANT"

    # Backward compatibility aliases for legacy test suites
    CRITICAL = "IMMEDIATE"
    HIGH = "LOCAL"
    MODERATE = "REGIONAL"
    LOW = "REGIONAL"


class SignalType(StrEnum):
    """Normalized granular disaster intelligence signal categories."""

    NORMAL_WEATHER = "NORMAL_WEATHER"
    WEATHER_ADVISORY = "WEATHER_ADVISORY"
    THUNDERSTORM = "THUNDERSTORM"
    HEAVY_RAIN = "HEAVY_RAIN"
    EXTREME_WIND = "EXTREME_WIND"
    EXTREME_HEAT = "EXTREME_HEAT"
    EXTREME_COLD = "EXTREME_COLD"
    FLOOD = "FLOOD"
    CYCLONE = "CYCLONE"
    LIGHTNING = "LIGHTNING"
    EARTHQUAKE = "EARTHQUAKE"
    OTHER_OFFICIAL_WARNING = "OTHER_OFFICIAL_WARNING"


class DataQualityState(StrEnum):
    """Overall multi-source feed quality state."""

    LIVE = "LIVE"
    PARTIAL = "PARTIAL"
    STALE = "STALE"
    UNAVAILABLE = "UNAVAILABLE"


class SourceAuthorityTier(StrEnum):
    """Hierarchical source authority weighting for multi-source consensus."""

    OFFICIAL_GOVERNMENT = "OFFICIAL_GOVERNMENT"
    STATE_DISASTER_AUTHORITY = "STATE_DISASTER_AUTHORITY"
    GLOBAL_NETWORK = "GLOBAL_NETWORK"
    FORECAST_MODEL = "FORECAST_MODEL"
    SALVUS_DERIVED = "SALVUS_DERIVED"


class AlertStatus(StrEnum):
    """Lifecycle status of a disaster alert."""

    ACTIVE = "ACTIVE"
    UPCOMING = "UPCOMING"
    EXPIRED = "EXPIRED"
    CANCELLED = "CANCELLED"
    UNKNOWN = "UNKNOWN"


class ThunderstormRisk(StrEnum):
    """Categorical thunderstorm risk classification based on meteorological indicators."""

    NONE = "NONE"
    POSSIBLE = "POSSIBLE"
    LIKELY = "LIKELY"
    ACTIVE = "ACTIVE"
    OBSERVED = "OBSERVED"


class SourceStatus(StrEnum):
    """Operational status of external disaster intelligence feeds."""

    AVAILABLE = "AVAILABLE"
    DEGRADED = "DEGRADED"
    STALE = "STALE"
    FAILED = "FAILED"
    DISABLED = "DISABLED"
    STANDBY = "STANDBY"
    UNAVAILABLE = "UNAVAILABLE"


class SourceType(StrEnum):
    """Classification of upstream alert feed source."""

    WEATHER_SERVICE = "WEATHER_SERVICE"
    SEISMIC_NETWORK = "SEISMIC_NETWORK"
    CIVIL_DEFENSE = "CIVIL_DEFENSE"
    MUNICIPAL_TELEMETRY = "MUNICIPAL_TELEMETRY"
    SIMULATION_ENGINE = "SIMULATION_ENGINE"
    FALLBACK_MODEL = "FALLBACK_MODEL"
    GEOSPATIAL_PROVIDER = "GEOSPATIAL_PROVIDER"
    HYDROLOGICAL_SERVICE = "HYDROLOGICAL_SERVICE"


class SourceHealthReport(BaseModel):
    """Health, latency, and freshness telemetry for an external or simulated alert source."""

    source_id: str
    source_name: str
    display_name: str | None = None
    source_type: SourceType
    status: SourceStatus
    status_label: str | None = None
    is_live: bool = False
    last_fetched_at: str | None = None
    last_successful_at: str | None = None
    last_error: str | None = None
    latency_ms: float | None = None
    active_alerts_count: int = 0
    endpoint_url: str | None = None
    limitations: str | None = None


class NormalizedAlert(BaseModel):
    """Canonical disaster intelligence alert normalized across genuine sources."""

    id: str = Field(description="Unique normalized alert ID")
    source: str = Field(description="Authentic source provider name")
    source_event_id: str = Field(
        default="generic-evt", description="Upstream raw source event or sensor ID"
    )
    source_type: SourceType = Field(default=SourceType.WEATHER_SERVICE)
    authority_tier: SourceAuthorityTier = Field(default=SourceAuthorityTier.FORECAST_MODEL)
    hazard_type: HazardType
    signal_type: SignalType | None = None
    type: str | None = None
    raw_type: str | None = None
    severity: HazardSeverity | None = None
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)
    title: str | None = None
    description: str | None = None
    why_it_matters: str | None = None
    recommended_action: str | None = None
    recommended_actions: list[str] = Field(default_factory=list)
    what_to_do: str | None = None
    what_to_avoid: str | None = None
    actionable: bool = True
    latitude: float | None = Field(default=None, ge=-90.0, le=90.0)
    longitude: float | None = Field(default=None, ge=-180.0, le=180.0)
    affected_area: str | None = None
    radius_km: float | None = Field(default=2.5, ge=0.0)
    observed_at: str | None = None
    issued_at: str | None = None
    updated_at: str | None = None
    starts_at: str | None = None
    expires_at: str | None = None
    fetched_at: str | None = None
    status: AlertStatus = AlertStatus.ACTIVE
    source_url: str | None = None
    provenance: AlertProvenance = AlertProvenance.LIVE
    is_active: bool = True
    is_derived: bool = False
    derived_classification: str | None = None

    # Spatial & Geo-Relevance enrichment fields (Phase 3)
    distance_km: float | None = None
    distance_formatted: str | None = None
    direction_label: str | None = None
    local_context: str | None = None
    is_within_affected_area: bool = False
    geometry: list[list[float]] | None = None
    is_inside_geometry: bool = False
    relevance_level: RelevanceLevel | None = None
    sources_matched: list[str] = Field(default_factory=list)
    evidence_sources: list[dict[str, Any]] = Field(default_factory=list)
    relative_time_label: str | None = None

    # Geographic form & Administrative boundary fields (Phase 2C)
    geographic_form: GeographicForm | None = None
    affected_districts: list[str] = Field(default_factory=list)
    state: str | None = None

    # Backward compatibility aliases for existing domain consumers
    hazard_id: str | None = None
    affected_radius_km: float | None = None
    source_timestamp: str | None = None
    data_provenance: str | None = None

    @classmethod
    def model_validate(cls, obj: Any, *args, **kwargs) -> NormalizedAlert:
        """Ensure backward compatibility fields and aliases are harmonized."""
        if isinstance(obj, dict):
            obj = dict(obj)
            if "hazard_id" in obj and "id" not in obj:
                obj["id"] = obj["hazard_id"]
            elif "id" in obj and "hazard_id" not in obj:
                obj["hazard_id"] = obj["id"]

            if "type" in obj and "hazard_type" not in obj:
                obj["hazard_type"] = obj["type"]
            elif "hazard_type" in obj and "type" not in obj:
                ht = obj["hazard_type"]
                obj["type"] = str(ht.value if hasattr(ht, "value") else ht)

            if "affected_radius_km" in obj and "radius_km" not in obj:
                obj["radius_km"] = obj["affected_radius_km"]
            elif "radius_km" in obj and "affected_radius_km" not in obj:
                obj["affected_radius_km"] = obj["radius_km"]

            if "data_provenance" in obj and "provenance" not in obj:
                obj["provenance"] = obj["data_provenance"]
            elif "provenance" in obj and "data_provenance" not in obj:
                prov_val = obj["provenance"]
                obj["data_provenance"] = str(
                    prov_val.value if hasattr(prov_val, "value") else prov_val
                )

            if "source_timestamp" in obj and "issued_at" not in obj:
                obj["issued_at"] = obj["source_timestamp"]
            elif "issued_at" in obj and "source_timestamp" not in obj:
                obj["source_timestamp"] = obj["issued_at"]

            if "observed_at" in obj and "fetched_at" not in obj:
                obj["fetched_at"] = obj["observed_at"]
            if "observed_at" in obj and "issued_at" not in obj:
                obj["issued_at"] = obj["observed_at"]

            if obj.get("recommended_action") and not obj.get("recommended_actions"):
                obj["recommended_actions"] = [obj["recommended_action"]]
            elif obj.get("recommended_actions") and not obj.get("recommended_action"):
                obj["recommended_action"] = obj["recommended_actions"][0]

            if "what_to_do" not in obj and "recommended_action" in obj:
                obj["what_to_do"] = obj["recommended_action"]
            elif "what_to_do" in obj and "recommended_action" not in obj:
                obj["recommended_action"] = obj["what_to_do"]

            if "starts_at" not in obj and "issued_at" in obj:
                obj["starts_at"] = obj["issued_at"]
            if "updated_at" not in obj and "fetched_at" in obj:
                obj["updated_at"] = obj["fetched_at"]

        res = super().model_validate(obj, *args, **kwargs)
        if not res.hazard_id:
            object.__setattr__(res, "hazard_id", res.id)
        if not res.type:
            ht = res.hazard_type
            object.__setattr__(res, "type", str(ht.value if hasattr(ht, "value") else ht))
        if not res.affected_radius_km:
            object.__setattr__(res, "affected_radius_km", res.radius_km)
        if not res.source_timestamp:
            object.__setattr__(res, "source_timestamp", res.issued_at)
        if not res.starts_at:
            object.__setattr__(res, "starts_at", res.issued_at)
        if not res.updated_at:
            object.__setattr__(res, "updated_at", res.fetched_at)
        if not res.recommended_actions and res.recommended_action:
            object.__setattr__(res, "recommended_actions", [res.recommended_action])
        if not res.what_to_do and res.recommended_action:
            object.__setattr__(res, "what_to_do", res.recommended_action)
        if not res.data_provenance:
            prov_str = str(
                res.provenance.value if hasattr(res.provenance, "value") else res.provenance
            )
            object.__setattr__(res, "data_provenance", prov_str)
        return res

    def __init__(self, **data: Any):
        if "hazard_id" in data and "id" not in data:
            data["id"] = data["hazard_id"]
        elif "id" in data and "hazard_id" not in data:
            data["hazard_id"] = data["id"]

        if "type" in data and "hazard_type" not in data:
            data["hazard_type"] = data["type"]
        elif "hazard_type" in data and "type" not in data:
            ht = data["hazard_type"]
            data["type"] = str(ht.value if hasattr(ht, "value") else ht)

        if "affected_radius_km" in data and "radius_km" not in data:
            data["radius_km"] = data["affected_radius_km"]
        elif "radius_km" in data and "affected_radius_km" not in data:
            data["affected_radius_km"] = data["radius_km"]

        if "data_provenance" in data and "provenance" not in data:
            data["provenance"] = data["data_provenance"]
        elif "provenance" in data and "data_provenance" not in data:
            prov_val = data["provenance"]
            data["data_provenance"] = str(
                prov_val.value if hasattr(prov_val, "value") else prov_val
            )

        if "source_timestamp" in data and "issued_at" not in data:
            data["issued_at"] = data["source_timestamp"]
        elif "issued_at" in data and "source_timestamp" not in data:
            data["source_timestamp"] = data["issued_at"]

        if "observed_at" in data and "fetched_at" not in data:
            data["fetched_at"] = data["observed_at"]
        if "observed_at" in data and "issued_at" not in data:
            data["issued_at"] = data["observed_at"]

        if data.get("recommended_action") and not data.get("recommended_actions"):
            data["recommended_actions"] = [data["recommended_action"]]
        elif data.get("recommended_actions") and not data.get("recommended_action"):
            data["recommended_action"] = data["recommended_actions"][0]

        if "what_to_do" not in data and "recommended_action" in data:
            data["what_to_do"] = data["recommended_action"]
        elif "what_to_do" in data and "recommended_action" not in data:
            data["recommended_action"] = data["what_to_do"]

        if "starts_at" not in data and "issued_at" in data:
            data["starts_at"] = data["issued_at"]
        if "updated_at" not in data and "fetched_at" in data:
            data["updated_at"] = data["fetched_at"]

        super().__init__(**data)
        if not self.hazard_id:
            object.__setattr__(self, "hazard_id", self.id)
        if not self.type:
            ht = self.hazard_type
            object.__setattr__(self, "type", str(ht.value if hasattr(ht, "value") else ht))
        if not self.affected_radius_km:
            object.__setattr__(self, "affected_radius_km", self.radius_km)
        if not self.source_timestamp:
            object.__setattr__(self, "source_timestamp", self.issued_at)
        if not self.starts_at:
            object.__setattr__(self, "starts_at", self.issued_at)
        if not self.updated_at:
            object.__setattr__(self, "updated_at", self.fetched_at)
        if not self.recommended_actions and self.recommended_action:
            object.__setattr__(self, "recommended_actions", [self.recommended_action])
        if not self.what_to_do and self.recommended_action:
            object.__setattr__(self, "what_to_do", self.recommended_action)
        if not self.data_provenance:
            prov_str = str(
                self.provenance.value if hasattr(self.provenance, "value") else self.provenance
            )
            object.__setattr__(self, "data_provenance", prov_str)


NormalizedHazard = NormalizedAlert


class HazardListResponse(BaseModel):
    """Response for listing active normalized hazards and alerts."""

    success: bool = True
    data: list[NormalizedAlert]
    count: int
    data_quality: DataQualityState = DataQualityState.LIVE
    current_conditions_summary: str | None = None
    active_local_warnings_count: int = 0
    upcoming_risks_count: int = 0
    last_updated: str | None = None
    source_summary: str = "Multi-Source Normalized Feed"
    sources: dict[str, SourceStatus] = Field(default_factory=dict)
    sources_health: list[SourceHealthReport] = Field(default_factory=list)


AlertListResponse = HazardListResponse


class AreaSafetyResponse(BaseModel):
    """Structured location-grounded citizen area safety assessment."""

    success: bool = True
    level: AreaSafetyLevel
    headline: str
    description: str
    recommended_action: str
    latitude: float | None = None
    longitude: float | None = None
    active_hazards_count: int = 0
    critical_hazards_count: int = 0
    warning_hazards_count: int = 0
    nearest_hazard_distance_km: float | None = None
    nearest_hazard_title: str | None = None
    nearest_shelter: RecommendedShelterResponse | None = None
    observed_at: str
    evaluated_at: str
    data_provenance: str = "LIVE"
    source_summary: str = "Normalized Multi-Source Emergency Feeds"
