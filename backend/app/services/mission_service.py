"""Dispatch: the only code that moves an incident, its assignment and its unit.

The three records always change together in one transaction. Each function returns the Mission as
it now stands; pass it to `announce` to tell the citizen and the live screens.
"""

from __future__ import annotations

import json
import logging
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime

import aiosqlite

from app.auth.jwt_handler import UserRole
from app.db import transaction
from app.models import (
    AssignmentResponse,
    AssignmentScoreBreakdown,
    IncidentResponse,
    ResponderResponse,
)
from app.models.notification import NotificationPriority, NotificationType
from app.realtime.socket_manager import (
    emit_assignment_created,
    emit_assignment_reassigned,
    emit_assignment_status_changed,
    emit_incident_status_changed,
    emit_responder_status_changed,
)
from app.services import notification_service
from app.services.assignment_service import (
    get_active_assignment_for_incident,
    get_active_assignment_for_responder,
    get_assignment_by_id,
)
from app.services.incident_service import get_incident_by_id
from app.services.responder_service import get_responder_by_id
from app.services.routing_service import haversine_distance_km
from app.services.state_machine import (
    is_terminal,
    validate_assignment_transition,
    validate_responder_transition,
    validate_transition,
)

logger = logging.getLogger("salvus.missions")

# Incident, assignment and unit share these while a unit is working on an incident
MISSION_STATUSES = ("ASSIGNED", "EN_ROUTE", "NEARBY", "ON_SCENE")
NEARBY_KM = 0.5

_MILESTONE_COLUMNS = {
    "ASSIGNED": "accepted_at",
    "EN_ROUTE": "started_at",
    "NEARBY": "nearby_at",
    "ON_SCENE": "arrived_at",
    "COMPLETED": "completed_at",
    "CANCELLED": "cancelled_at",
}


class DispatchError(ValueError):
    """A dispatch action that the rules do not allow, with the API error to report."""

    def __init__(self, code: str, message: str, status_code: int = 400):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


@dataclass
class Mission:
    """An incident, its assignment and its unit after an action."""

    incident: IncidentResponse | None
    assignment: AssignmentResponse | None = None
    responder: ResponderResponse | None = None
    previous_status: str | None = None
    previous_responder: ResponderResponse | None = None
    event: str | None = None  # created, moved, reassigned, unit or incident; None if unchanged

    @property
    def changed(self) -> bool:
        return self.event is not None


# ---------------------------------------------------------------------------
# Actions
# ---------------------------------------------------------------------------


async def dispatch(
    db: aiosqlite.Connection,
    incident_id: str,
    responder_id: str,
    actor: str,
    *,
    proposed: bool = False,
    score: float | None = None,
    score_breakdown: AssignmentScoreBreakdown | None = None,
    reason: str | None = None,
) -> Mission:
    """Send a unit to a verified incident, or with `proposed` only suggest it."""
    async with transaction(db):
        incident = await _incident(db, incident_id)
        unit = await _unit(db, responder_id)
        active = await get_active_assignment_for_incident(db, incident_id)
        if active and active.responder_id == responder_id:
            if active.status == "PROPOSED" and not proposed:
                return await advance(db, active.id, "ASSIGNED", actor)
            return Mission(incident, active, unit)
        _check_open(incident)
        if active:
            raise DispatchError(
                "INCIDENT_ALREADY_ASSIGNED",
                f"Incident #{incident.ticket_id} already has an active assignment.",
                409,
            )
        if incident.status != "VERIFIED":
            raise DispatchError(
                "INCIDENT_NOT_VERIFIED",
                f"Verify incident #{incident.ticket_id} before sending a unit.",
                409,
            )
        await _check_unit_free(db, unit)
        assignment_id = await _insert_assignment(
            db,
            incident_id,
            responder_id,
            "PROPOSED" if proposed else "ASSIGNED",
            actor,
            score=score,
            score_breakdown=score_breakdown,
            reason=reason,
        )
        if not proposed:
            await _set_unit(db, responder_id, "ASSIGNED", incident_id)
        await _set_incident(
            db,
            incident,
            incident.status if proposed else "ASSIGNED",
            "assignment.created",
            actor,
            {
                "assignment_id": assignment_id,
                "responder_id": unit.id,
                "unit_name": unit.unit_name,
                "team_lead": unit.team_lead,
                "capability": unit.capability,
                "vehicle_type": unit.vehicle_type,
                "radio_channel": unit.radio_channel,
                "distance_km": haversine_distance_km(
                    incident.latitude, incident.longitude, unit.latitude, unit.longitude
                ),
                "assignment_status": "PROPOSED" if proposed else "ASSIGNED",
                "score": score,
                "score_breakdown": score_breakdown.model_dump() if score_breakdown else None,
                "assignment_reason": reason,
            },
        )
        return await _load(db, assignment_id, event="created")


async def reassign(
    db: aiosqlite.Connection,
    incident_id: str,
    responder_id: str,
    actor: str,
    reason: str | None = None,
) -> Mission:
    """Replace the unit on an incident. Without a current unit this is a normal dispatch."""
    async with transaction(db):
        incident = await _incident(db, incident_id)
        unit = await _unit(db, responder_id)
        active = await get_active_assignment_for_incident(db, incident_id)
        if not active:
            return await dispatch(db, incident_id, responder_id, actor, reason=reason)
        if active.responder_id == responder_id:
            return Mission(incident, active, unit)
        _check_open(incident)
        await _check_unit_free(db, unit)

        previous = await _unit(db, active.responder_id)
        await _set_assignment(db, active.id, "CANCELLED")
        await _free_unit(db, active)
        assignment_id = await _insert_assignment(
            db, incident_id, responder_id, "ASSIGNED", actor, reason=reason
        )
        await _set_unit(db, responder_id, "ASSIGNED", incident_id)
        await _set_incident(
            db,
            incident,
            "ASSIGNED",
            "assignment.reassigned",
            actor,
            {
                "assignment_id": assignment_id,
                "previous_responder_id": previous.id,
                "previous_unit_name": previous.unit_name,
                "new_responder_id": unit.id,
                "new_unit_name": unit.unit_name,
                "reassignment_reason": reason,
                "actor": actor,
            },
        )
        return await _load(db, assignment_id, event="reassigned", previous_responder_id=previous.id)


async def advance(
    db: aiosqlite.Connection,
    assignment_id: str,
    target: str,
    actor: str,
    notes: str | None = None,
) -> Mission:
    """Move an assignment to its next status and take the incident and unit with it."""
    async with transaction(db):
        assignment = await get_assignment_by_id(db, assignment_id)
        if not assignment:
            raise DispatchError(
                "ASSIGNMENT_NOT_FOUND", f"No assignment found with ID '{assignment_id}'.", 404
            )
        if assignment.status == target:
            return await _load(db, assignment_id)
        if not validate_assignment_transition(assignment.status, target):
            raise DispatchError(
                "INVALID_TRANSITION",
                f"Invalid assignment transition: '{assignment.status}' → '{target}' "
                "is not allowed.",
            )
        incident = await _incident(db, assignment.incident_id)
        accepting = assignment.status == "PROPOSED"
        if accepting and target == "ASSIGNED":
            _check_open(incident)
            await _check_unit_free(
                db, await _unit(db, assignment.responder_id), besides=assignment.id
            )

        await _set_assignment(db, assignment_id, target)
        incident_status = incident.status
        if target in MISSION_STATUSES:
            await _set_unit(db, assignment.responder_id, target, incident.id)
            incident_status = target
        elif not accepting:
            await _free_unit(db, assignment)
            incident_status = "RESOLVED" if target == "COMPLETED" else "VERIFIED"
        if is_terminal(incident.status):
            incident_status = incident.status

        await _set_incident(
            db,
            incident,
            incident_status,
            "assignment.status_changed",
            actor,
            {
                "assignment_id": assignment_id,
                "responder_id": assignment.responder_id,
                "previous_assignment_status": assignment.status,
                "new_assignment_status": target,
                "notes": notes,
            },
        )
        return await _load(db, assignment_id, event="moved", previous_status=assignment.status)


async def set_unit_status(
    db: aiosqlite.Connection,
    responder_id: str,
    target: str,
    actor: str,
    notes: str | None = None,
) -> Mission:
    """Apply a status reported by or for a unit.

    AVAILABLE ends its mission: resolved if it was on scene, otherwise handed back to dispatch.
    A unit that goes OFFLINE keeps its mission and picks it up again when it returns.
    """
    async with transaction(db):
        unit = await _unit(db, responder_id)
        assignment = await get_active_assignment_for_responder(db, responder_id)
        on_mission = assignment is not None and assignment.status != "PROPOSED"
        if unit.status == target:
            return Mission(
                await get_incident_by_id(db, assignment.incident_id) if on_mission else None,
                assignment if on_mission else None,
                unit,
            )

        if on_mission and target != "OFFLINE":
            if unit.status == "OFFLINE" and target in ("AVAILABLE", assignment.status):
                await _set_unit(db, responder_id, assignment.status, assignment.incident_id)
                return await _load(db, assignment.id, event="unit")
            if target == "AVAILABLE":
                target = "COMPLETED" if assignment.status == "ON_SCENE" else "CANCELLED"
            return await advance(db, assignment.id, target, actor, notes)

        if target in MISSION_STATUSES:
            raise DispatchError(
                "NO_ACTIVE_ASSIGNMENT",
                f"Unit '{unit.unit_name}' has no mission. Assign it to an incident first.",
            )
        if not validate_responder_transition(unit.status, target):
            raise DispatchError(
                "INVALID_TRANSITION",
                f"Invalid responder transition from '{unit.status}' to '{target}'.",
            )
        await _set_unit(db, responder_id, target, assignment.incident_id if on_mission else None)
        if on_mission:
            return await _load(db, assignment.id, event="unit")
        return Mission(None, None, await _unit(db, responder_id), event="unit")


async def set_incident_status(
    db: aiosqlite.Connection, incident_id: str, target: str, actor: str
) -> Mission:
    """Move an incident. Closing it also ends the mission of the unit that was sent."""
    async with transaction(db):
        incident = await _incident(db, incident_id)
        if incident.status == target:
            return Mission(incident)
        if not validate_transition(incident.status, target):
            if is_terminal(incident.status):
                message = (
                    f"Incident is in terminal state '{incident.status}' and cannot be transitioned."
                )
            else:
                message = f"Invalid transition: '{incident.status}' → '{target}' is not allowed."
            raise DispatchError("INVALID_TRANSITION", message)

        assignment = await get_active_assignment_for_incident(db, incident_id)
        if target in MISSION_STATUSES:
            if not assignment:
                raise DispatchError(
                    "NO_ACTIVE_ASSIGNMENT",
                    f"No unit has been sent to incident #{incident.ticket_id}.",
                )
            return await advance(db, assignment.id, target, actor)

        if assignment and is_terminal(target):
            finished = target == "RESOLVED" and assignment.status == "ON_SCENE"
            await _set_assignment(db, assignment.id, "COMPLETED" if finished else "CANCELLED")
            if assignment.status != "PROPOSED":
                await _free_unit(db, assignment)
        await _set_incident(db, incident, target, "STATUS_CHANGE", actor)
        if assignment and is_terminal(target):
            return await _load(
                db, assignment.id, event="incident", previous_status=assignment.status
            )
        return Mission(await _incident(db, incident_id), event="incident")


# ---------------------------------------------------------------------------
# Telling people
# ---------------------------------------------------------------------------

_CITIZEN_NEWS: dict[str, tuple[NotificationType, NotificationPriority, str, str]] = {
    "VERIFIED": (
        NotificationType.INCIDENT_VERIFIED,
        NotificationPriority.IMPORTANT,
        "Distress Verified by Command",
        "Emergency #{ticket} verified by emergency dispatch coordinators. "
        "Coordinating response unit.",
    ),
    "ASSIGNED": (
        NotificationType.RESPONDER_ASSIGNED,
        NotificationPriority.IMPORTANT,
        "Rescue Team Assigned",
        "Rescue unit {unit} ({capability}) has been assigned to your distress location.",
    ),
    "REASSIGNED": (
        NotificationType.ASSIGNMENT_CHANGED,
        NotificationPriority.IMPORTANT,
        "Rescue Team Updated",
        "Rescue assignment updated: unit {unit} is now assigned to your emergency.",
    ),
    "EN_ROUTE": (
        NotificationType.RESPONDER_EN_ROUTE,
        NotificationPriority.URGENT,
        "Rescue Team En Route",
        "{unit} is en route to your coordinates. Maintain position if safe.",
    ),
    "NEARBY": (
        NotificationType.RESPONDER_NEARBY,
        NotificationPriority.URGENT,
        "Rescue Team Nearby",
        "{unit} is approaching your immediate vicinity (<500m). "
        "Signal with flashlight or sound if possible.",
    ),
    "ON_SCENE": (
        NotificationType.RESPONDER_ON_SCENE,
        NotificationPriority.URGENT,
        "Rescue Team On Scene",
        "{unit} has arrived on scene at your location.",
    ),
    "RELEASED": (
        NotificationType.ASSIGNMENT_CHANGED,
        NotificationPriority.IMPORTANT,
        "Rescue Team Changing",
        "{unit} can no longer reach you. Dispatch is finding another team for #{ticket}.",
    ),
    "RESOLVED": (
        NotificationType.INCIDENT_RESOLVED,
        NotificationPriority.INFO,
        "Emergency Mission Resolved",
        "Emergency #{ticket} has been marked resolved. Location secured.",
    ),
    "CANCELLED": (
        NotificationType.INCIDENT_CANCELLED,
        NotificationPriority.INFO,
        "Emergency Report Closed",
        "Emergency #{ticket} has been cancelled. Report again if you still need help.",
    ),
}


async def announce(db: aiosqlite.Connection, mission: Mission) -> None:
    """Notify the citizen and update live screens. Never fails the action it reports."""
    if not mission.changed:
        return
    try:
        await _notify_citizen(db, _news_for(mission), mission)

        incident, assignment, unit = mission.incident, mission.assignment, mission.responder
        if mission.event == "created":
            await emit_assignment_created(assignment, unit, incident)
        elif mission.event == "reassigned":
            await emit_assignment_reassigned(assignment, unit, incident, mission.previous_responder)
        elif mission.previous_status:
            await emit_assignment_status_changed(
                assignment, mission.previous_status, unit, incident
            )
        for changed_unit in (mission.previous_responder, unit):
            if changed_unit:
                await emit_responder_status_changed(changed_unit)
        if incident:
            released = incident.status == "VERIFIED"
            await emit_incident_status_changed(
                incident,
                incident.status,
                None if released else assignment,
                None if released else unit,
            )
    except Exception:
        logger.exception("Could not announce a mission change")


async def announce_if_nearby(db: aiosqlite.Connection, unit: ResponderResponse) -> None:
    """Tell the citizen once when the unit's position shows that it is almost there."""
    if unit.status not in ("ASSIGNED", "EN_ROUTE") or not unit.assigned_incident_id:
        return
    incident = await get_incident_by_id(db, unit.assigned_incident_id)
    assignment = await get_active_assignment_for_responder(db, unit.id)
    if not incident or not assignment:
        return
    distance = haversine_distance_km(
        unit.latitude, unit.longitude, incident.latitude, incident.longitude
    )
    if distance <= NEARBY_KM:
        await _notify_citizen(db, "NEARBY", Mission(incident, assignment, unit))


def _news_for(mission: Mission) -> str | None:
    if mission.event == "reassigned":
        return "REASSIGNED"
    if not mission.incident or mission.event == "unit":
        return None
    status = mission.incident.status
    if mission.assignment and status == "VERIFIED":
        # A proposal is internal until it is accepted, so the citizen never heard of that unit
        was_sent = mission.previous_status not in (None, "PROPOSED")
        return "RELEASED" if was_sent else None
    return status


async def _notify_citizen(db: aiosqlite.Connection, news: str | None, mission: Mission) -> None:
    incident, assignment, unit = mission.incident, mission.assignment, mission.responder
    if news not in _CITIZEN_NEWS or not incident or not incident.reporter_id:
        return
    kind, priority, title, text = _CITIZEN_NEWS[news]
    # Keyed by assignment, so a second unit's progress is news again
    subject = f"assignment:{assignment.id}" if assignment else f"incident:{incident.id}"
    await notification_service.create_notification(
        db=db,
        recipient_id=incident.reporter_id,
        recipient_role=UserRole.CITIZEN,
        type=kind,
        priority=priority,
        title=title,
        message=text.format(
            unit=unit.unit_name if unit else "",
            capability=unit.capability if unit else "",
            ticket=incident.ticket_id,
        ),
        incident_id=incident.id,
        assignment_id=assignment.id if assignment else None,
        dedup_key=f"{subject}:{news}",
        metadata={
            "ticket_id": incident.ticket_id,
            "status": incident.status,
            "unit_name": unit.unit_name if unit else None,
        },
    )


# ---------------------------------------------------------------------------
# Shared steps
# ---------------------------------------------------------------------------


def _now() -> str:
    return datetime.now(UTC).isoformat()


async def _incident(db: aiosqlite.Connection, incident_id: str) -> IncidentResponse:
    incident = await get_incident_by_id(db, incident_id)
    if not incident:
        raise DispatchError(
            "INCIDENT_NOT_FOUND", f"Incident with ID '{incident_id}' does not exist.", 404
        )
    return incident


async def _unit(db: aiosqlite.Connection, responder_id: str) -> ResponderResponse:
    unit = await get_responder_by_id(db, responder_id)
    if not unit:
        raise DispatchError(
            "RESPONDER_NOT_FOUND", f"Responder with ID '{responder_id}' does not exist.", 404
        )
    return unit


def _check_open(incident: IncidentResponse) -> None:
    if is_terminal(incident.status):
        raise DispatchError(
            "TERMINAL_INCIDENT",
            f"Incident #{incident.ticket_id} has terminal status '{incident.status}'.",
        )


async def _check_unit_free(
    db: aiosqlite.Connection, unit: ResponderResponse, besides: str | None = None
) -> None:
    if unit.status == "OFFLINE":
        raise DispatchError(
            "RESPONDER_OFFLINE", f"Unit '{unit.unit_name}' is OFFLINE and cannot be sent."
        )
    active = await get_active_assignment_for_responder(db, unit.id)
    if unit.status != "AVAILABLE" or (active and active.id != besides):
        raise DispatchError(
            "RESPONDER_ALREADY_ASSIGNED",
            f"Unit '{unit.unit_name}' already has an active assignment.",
            409,
        )


async def _insert_assignment(
    db: aiosqlite.Connection,
    incident_id: str,
    responder_id: str,
    status: str,
    actor: str,
    *,
    score: float | None = None,
    score_breakdown: AssignmentScoreBreakdown | None = None,
    reason: str | None = None,
) -> str:
    assignment_id = str(uuid.uuid4())
    now = _now()
    await db.execute(
        """
        INSERT INTO assignments (id, incident_id, responder_id, status, assigned_by, assigned_at,
            accepted_at, score, score_breakdown, assignment_reason, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            assignment_id,
            incident_id,
            responder_id,
            status,
            actor,
            now,
            now if status == "ASSIGNED" else None,
            score,
            score_breakdown.model_dump_json() if score_breakdown else None,
            reason,
            now,
            now,
        ),
    )
    return assignment_id


async def _set_assignment(db: aiosqlite.Connection, assignment_id: str, status: str) -> None:
    milestone = _MILESTONE_COLUMNS[status]
    now = _now()
    await db.execute(
        f"UPDATE assignments SET status = ?, {milestone} = COALESCE({milestone}, ?), "
        "updated_at = ? WHERE id = ?",
        (status, now, now, assignment_id),
    )


async def _set_unit(
    db: aiosqlite.Connection, responder_id: str, status: str, incident_id: str | None
) -> None:
    await db.execute(
        "UPDATE responders SET status = ?, assigned_incident_id = ?, updated_at = ? WHERE id = ?",
        (status, incident_id, _now(), responder_id),
    )


async def _free_unit(db: aiosqlite.Connection, assignment: AssignmentResponse) -> None:
    unit = await _unit(db, assignment.responder_id)
    await _set_unit(db, unit.id, "OFFLINE" if unit.status == "OFFLINE" else "AVAILABLE", None)


async def _set_incident(
    db: aiosqlite.Connection,
    incident: IncidentResponse,
    status: str,
    event_type: str,
    actor: str,
    metadata: dict | None = None,
) -> None:
    now = _now()
    await db.execute(
        "UPDATE incidents SET status = ?, updated_at = ? WHERE id = ?", (status, now, incident.id)
    )
    await db.execute(
        """
        INSERT INTO incident_events (id, incident_id, event_type, previous_status, new_status,
            actor, metadata, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            str(uuid.uuid4()),
            incident.id,
            event_type,
            incident.status,
            status,
            actor,
            json.dumps(metadata) if metadata else None,
            now,
        ),
    )


async def _load(
    db: aiosqlite.Connection,
    assignment_id: str,
    event: str | None = None,
    previous_status: str | None = None,
    previous_responder_id: str | None = None,
) -> Mission:
    assignment = await get_assignment_by_id(db, assignment_id)
    return Mission(
        incident=await get_incident_by_id(db, assignment.incident_id),
        assignment=assignment,
        responder=await get_responder_by_id(db, assignment.responder_id),
        previous_status=previous_status,
        previous_responder=(
            await get_responder_by_id(db, previous_responder_id) if previous_responder_id else None
        ),
        event=event,
    )
