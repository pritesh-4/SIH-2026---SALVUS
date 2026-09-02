"""Persistent Notification Domain Models and Central Taxonomy for Salvus.

Defines normalized notification types, priority levels, and schema-validated
models for the persistent event-driven notification engine.
"""

from __future__ import annotations

from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field

# ---------------------------------------------------------------------------
# Central Notification Taxonomy
# ---------------------------------------------------------------------------


class NotificationType(StrEnum):
    """Centralized notification taxonomy across citizen and authority domains."""

    INCIDENT_CREATED = "INCIDENT_CREATED"
    SOS_RECEIVED = "SOS_RECEIVED"
    TRIAGE_COMPLETED = "TRIAGE_COMPLETED"
    INCIDENT_VERIFIED = "INCIDENT_VERIFIED"
    RESPONDER_ASSIGNED = "RESPONDER_ASSIGNED"
    RESPONDER_EN_ROUTE = "RESPONDER_EN_ROUTE"
    RESPONDER_NEARBY = "RESPONDER_NEARBY"
    RESPONDER_ON_SCENE = "RESPONDER_ON_SCENE"
    INCIDENT_RESOLVED = "INCIDENT_RESOLVED"
    INCIDENT_CANCELLED = "INCIDENT_CANCELLED"
    ASSIGNMENT_CHANGED = "ASSIGNMENT_CHANGED"
    CRITICAL_HAZARD_NEARBY = "CRITICAL_HAZARD_NEARBY"
    SYSTEM_CONNECTION_RESTORED = "SYSTEM_CONNECTION_RESTORED"
    AUTHORITY_NEW_CRITICAL_INCIDENT = "AUTHORITY_NEW_CRITICAL_INCIDENT"
    AUTHORITY_UNASSIGNED_CRITICAL_INCIDENT = "AUTHORITY_UNASSIGNED_CRITICAL_INCIDENT"
    AUTHORITY_ASSIGNMENT_FAILURE = "AUTHORITY_ASSIGNMENT_FAILURE"


class NotificationPriority(StrEnum):
    """Normalized priority tiers for emergency notification routing."""

    INFO = "INFO"
    IMPORTANT = "IMPORTANT"
    URGENT = "URGENT"
    CRITICAL = "CRITICAL"


# ---------------------------------------------------------------------------
# Response & Request Schemas
# ---------------------------------------------------------------------------


class NotificationResponse(BaseModel):
    """Authoritative persistent notification record."""

    id: str = Field(description="Unique notification identifier")
    recipient_id: str = Field(description="Recipient identity ID or channel")
    recipient_role: str = Field(description="Role classification (CITIZEN, AUTHORITY, RESPONDER)")
    type: NotificationType = Field(description="Taxonomy event category")
    priority: NotificationPriority = Field(description="Operational urgency level")
    title: str = Field(description="High-clarity concise notification title")
    message: str = Field(description="Actionable notification body")
    incident_id: str | None = Field(default=None, description="Optional linked incident UUID")
    assignment_id: str | None = Field(default=None, description="Optional linked assignment UUID")
    metadata: dict[str, Any] | None = Field(
        default=None, description="Safe minimal non-PII operational context"
    )
    read_at: str | None = Field(default=None, description="ISO timestamp when acknowledged or read")
    created_at: str = Field(description="ISO creation timestamp")
    updated_at: str = Field(description="ISO last update timestamp")


class NotificationListResponse(BaseModel):
    """Paginated list of persistent notifications with unread count."""

    data: list[NotificationResponse] = Field(default_factory=list)
    count: int = Field(description="Number of notifications returned in this page")
    unread_count: int = Field(description="Total unread notifications for this recipient")


class NotificationUnreadCountResponse(BaseModel):
    """Direct unread badge counter response."""

    unread_count: int = Field(description="Authoritative count of unread notifications")


class NotificationMarkReadRequest(BaseModel):
    """Optional payload for marking notification read."""

    read: bool = Field(default=True, description="Mark as read (true) or unread (false)")
