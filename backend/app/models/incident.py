"""Incident reports with their events, photos and AI triage."""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel, Field, field_validator

from app.models.responder import ResponderCapability, ResponderResponse


class IncidentType(StrEnum):
    FLOOD = "flood"
    FIRE = "fire"
    MEDICAL = "medical"
    HAZARD = "hazard"
    POWER_LINE = "power_line"
    STRUCTURAL = "structural"
    OTHER = "other"


class IncidentSeverity(StrEnum):
    CRITICAL = "CRITICAL"
    HIGH = "HIGH"
    MEDIUM = "MEDIUM"
    LOW = "LOW"


class IncidentStatus(StrEnum):
    NEW = "NEW"
    TRIAGE_PENDING = "TRIAGE_PENDING"
    VERIFIED = "VERIFIED"
    ASSIGNED = "ASSIGNED"
    EN_ROUTE = "EN_ROUTE"
    NEARBY = "NEARBY"
    ON_SCENE = "ON_SCENE"
    RESOLVED = "RESOLVED"
    CANCELLED = "CANCELLED"


class AttachmentStatus(StrEnum):
    AVAILABLE = "AVAILABLE"
    PENDING = "PENDING"
    FAILED = "FAILED"
    DELETED = "DELETED"


class IncidentCreate(BaseModel):
    """Payload for creating a new incident."""

    type: IncidentType
    severity: IncidentSeverity = IncidentSeverity.MEDIUM
    description: str = Field(default="", max_length=2000)
    reporter_name: str = Field(default="Anonymous", max_length=200)
    reporter_phone: str | None = Field(default=None, max_length=20)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    affected_count: int = Field(default=1, ge=1, le=10000)
    is_sos: bool = False
    idempotency_key: str | None = Field(
        default=None,
        max_length=128,
        description="Client idempotency key for at-most-once submission",
    )
    image_data: str | None = Field(
        default=None, description="Optional base64 encoded scene imagery"
    )

    @field_validator("description")
    @classmethod
    def description_not_empty_for_non_sos(cls, v: str, info) -> str:
        return v.strip()


class IncidentStatusUpdate(BaseModel):
    """Payload for updating incident status."""

    status: IncidentStatus
    actor: str = Field(default="authority", max_length=200)


class IncidentEventResponse(BaseModel):
    """A single audit event in the incident timeline."""

    id: str
    incident_id: str
    event_type: str
    previous_status: str | None = None
    new_status: str | None = None
    actor: str
    metadata: str | None = None
    created_at: str


class AIState(StrEnum):
    """Lifecycle state of AI intelligence triage processing."""

    NOT_STARTED = "NOT_STARTED"
    PROCESSING = "PROCESSING"
    AVAILABLE = "AVAILABLE"
    FAILED = "FAILED"
    STALE = "STALE"


class AITriageAssessment(BaseModel):
    """Structured decision-support triage output produced by AI or fallback engine."""

    incident_type: IncidentType
    severity: IncidentSeverity
    severity_level: int = Field(
        ge=1, le=5, description="1=LOW, 2=MODERATE, 3=HIGH, 4=CRITICAL, 5=LIFE_THREATENING"
    )
    confidence: float = Field(ge=0.0, le=1.0, description="Confidence score between 0.0 and 1.0")
    hazard_type: str = Field(
        description="Domain-specific hazard label, e.g. Flash Flood & Surge Inundation"
    )
    affected_people: int = Field(default=1, ge=1)
    key_signals: list[str] = Field(
        default_factory=list, description="Concrete grounded signals extracted from report"
    )
    reported_conditions: list[str] = Field(
        default_factory=list,
        description="Factual citizen-reported conditions extracted from report",
    )
    recommended_capability: ResponderCapability = Field(
        description="Matched responder equipment requirement"
    )
    priority_reasoning: str = Field(
        description="Concise evidence-grounded justification for operational urgency"
    )
    uncertainty_flags: list[str] = Field(
        default_factory=list, description="Ambiguities or unverified conditions"
    )
    damage_type: str | None = Field(
        default=None, description="Visual damage classification, e.g. Structural Inundation"
    )
    hazard_detected: str | None = Field(
        default=None, description="Specific hazard detected in imagery"
    )
    water_depth_estimate: str | None = Field(
        default=None, description="Estimated visual water depth, e.g. 0.8m - 1.2m"
    )
    image_assessment_hint: str | None = Field(
        default=None, description="Tagged strictly with 'AI ESTIMATE — UNVERIFIED'"
    )
    provider: str = Field(
        default="gemini-2.0-flash", description="AI Provider or fallback identifier"
    )
    model: str = Field(default="gemini-2.0-flash", description="Underlying model name")
    source_label: str = Field(
        default="RULE-BASED TRIAGE",
        description="AI TRIAGE — PRIMARY | AI TRIAGE — FALLBACK | RULE-BASED TRIAGE",
    )
    evaluated_at: str
    ai_state: str = Field(default="AVAILABLE", description="AVAILABLE | FAILED | STALE")
    needs_review: bool = Field(
        default=False, description="True if confidence < 0.75 or critical flags present"
    )
    review_status: str = Field(
        default="PENDING", description="PENDING | VERIFIED | ADJUSTED | REJECTED"
    )


class TriageVerificationRequest(BaseModel):
    """Operator verification or adjustment payload for human-in-the-loop triage approval."""

    actor: str = Field(default="authority", max_length=200)
    reviewer_notes: str | None = Field(default=None, max_length=1000)
    adjusted_severity: IncidentSeverity | None = None
    adjusted_type: IncidentType | None = None
    adjusted_capability: ResponderCapability | None = None


class AITriageSingleResponse(BaseModel):
    """Response wrapper for AI triage assessment."""

    success: bool = True
    data: AITriageAssessment


class IncidentAttachmentResponse(BaseModel):
    """Domain model representing an evidence photo attachment for an incident."""

    id: str
    incident_id: str
    url: str = Field(description="Secure accessible URL or provider reference")
    thumbnail_url: str | None = Field(
        default=None, description="Transformed thumbnail derivative URL for responsive display"
    )
    original_filename: str
    mime_type: str
    size_bytes: int
    width: int | None = None
    height: int | None = None
    checksum: str = Field(description="SHA-256 hex digest for integrity and deduplication")
    uploaded_at: str
    uploaded_by: str = "citizen"
    status: str = AttachmentStatus.AVAILABLE.value


class AttachmentSingleResponse(BaseModel):
    """Response envelope for a single incident attachment."""

    success: bool = True
    data: IncidentAttachmentResponse


class AttachmentListResponse(BaseModel):
    """Response envelope for listing incident attachments."""

    success: bool = True
    data: list[IncidentAttachmentResponse] = Field(default_factory=list)
    count: int = 0


class IncidentResponse(BaseModel):
    """Full incident response with event history, evidence, and optional AI triage."""

    id: str
    ticket_id: str
    type: str
    severity: str
    description: str
    reporter_name: str
    reporter_phone: str | None = None
    reporter_id: str | None = None
    latitude: float
    longitude: float
    affected_count: int
    is_sos: bool
    status: str
    ai_state: str = "NOT_STARTED"
    triage_hash: str | None = None
    created_at: str
    updated_at: str
    events: list[IncidentEventResponse] = []
    attachments: list[IncidentAttachmentResponse] = Field(default_factory=list)
    ai_triage: AITriageAssessment | None = None
    access_token: str | None = None


class IncidentListResponse(BaseModel):
    """Response for listing incidents. `total` counts every match, `count` this page."""

    success: bool = True
    data: list[IncidentResponse]
    count: int
    total: int | None = None


class IncidentSingleResponse(BaseModel):
    """Response for a single incident."""

    success: bool = True
    data: IncidentResponse


class IncidentActiveLookupResponse(BaseModel):
    """Authoritative response envelope for citizen active incident lookup."""

    success: bool = True
    data: IncidentResponse | None = None
    responder: ResponderResponse | None = None
    is_terminal: bool = False
