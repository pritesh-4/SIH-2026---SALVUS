"""Who may see and act on which record. Every route and live channel asks these questions here."""

from __future__ import annotations

import aiosqlite

from app.auth.jwt_handler import AuthenticatedUser
from app.errors import api_error


def owns_incident(user: AuthenticatedUser, incident) -> bool:
    """Whether a citizen reported this incident."""
    return user.is_citizen and (
        incident.id == user.scoped_incident_id
        or (incident.reporter_id is not None and incident.reporter_id == user.user_id)
    )


async def is_on_mission(
    db: aiosqlite.Connection, user: AuthenticatedUser, incident_id: str
) -> bool:
    """Whether a responder's unit is, or was, assigned to this incident."""
    if not user.is_responder or not user.scoped_responder_id:
        return False
    cursor = await db.execute(
        "SELECT 1 FROM assignments "
        "WHERE incident_id = ? AND responder_id = ? AND status != 'CANCELLED' LIMIT 1",
        (incident_id, user.scoped_responder_id),
    )
    return await cursor.fetchone() is not None


async def can_view_incident(
    db: aiosqlite.Connection, user: AuthenticatedUser | None, incident
) -> bool:
    if user is None:
        return False
    return (
        user.is_authority
        or owns_incident(user, incident)
        or await is_on_mission(db, user, incident.id)
    )


def visible_incidents(user: AuthenticatedUser) -> tuple[str, tuple]:
    """The rule of can_view_incident as an SQL condition, for lists."""
    if user.is_authority:
        return "1", ()
    if user.is_citizen:
        return "(id = ? OR reporter_id = ?)", (user.scoped_incident_id, user.user_id)
    return (
        "(id IN (SELECT incident_id FROM assignments "
        "WHERE responder_id = ? AND status != 'CANCELLED'))",
        (user.scoped_responder_id if user.is_responder else None,),
    )


async def require_incident_access(
    db: aiosqlite.Connection, user: AuthenticatedUser, incident
) -> None:
    if not await can_view_incident(db, user, incident):
        raise api_error(403, "FORBIDDEN", "Access denied. This incident is not yours to view.")


def require_unit_access(user: AuthenticatedUser, responder_id: str) -> None:
    """Authorities may act for any unit; responders only for the unit linked to their account."""
    if user.is_authority:
        return
    if user.is_responder and user.scoped_responder_id == responder_id:
        return
    raise api_error(403, "FORBIDDEN", "Access denied. You can only act for your own unit.")
