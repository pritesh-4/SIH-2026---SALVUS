"""Socket.IO realtime manager for Salvus.

Provides the async Socket.IO server instance, room management,
and typed event emission helpers.

Rooms:
    - "authorities" : All active dispatchers/dashboard clients
    - "incident:{id}" : Per-incident room for citizen + assigned responders
"""

from __future__ import annotations

import logging

import jwt
import socketio

from app import config
from app.auth.access import can_view_incident
from app.auth.dependencies import authenticate_token
from app.auth.jwt_handler import AuthenticatedUser
from app.db import get_database
from app.models import (
    AITriageAssessment,
    AssignmentResponse,
    IncidentResponse,
    NotificationResponse,
    ResponderResponse,
    ShelterResponse,
)

logger = logging.getLogger("salvus.realtime")

# ---------------------------------------------------------------------------
# Socket.IO server instance (async mode for FastAPI)
# ---------------------------------------------------------------------------

sio = socketio.AsyncServer(
    async_mode="asgi",
    cors_allowed_origins=lambda origin, environ: config.is_allowed_origin(origin),
    logger=False,
    engineio_logger=False,
)


# ---------------------------------------------------------------------------
# Connection lifecycle handlers with cryptographic authentication
# ---------------------------------------------------------------------------


@sio.event
async def connect(sid: str, environ: dict, auth: dict | None = None):
    """Authenticate a new connection. Without a valid token it may connect but join nothing."""
    token = auth.get("token") if isinstance(auth, dict) else None
    try:
        user = await authenticate_token(str(token)) if token else None
    except jwt.PyJWTError as err:
        logger.info("Live connection %s sent an invalid token: %s", sid, err)
        user = None

    await sio.save_session(sid, {"user": user.model_dump() if user else None})
    if user:
        await sio.enter_room(sid, f"user:{user.user_id}")
        if user.is_authority:
            await sio.enter_room(sid, "authorities")
    logger.debug("Client %s connected as %s", sid, user.role.value if user else "anonymous")


async def disconnect_user(user_id: str) -> None:
    """Drop an account's live connections, which would otherwise outlive its sessions."""
    for sid, _ in list(sio.manager.get_participants("/", f"user:{user_id}")):
        await sio.disconnect(sid)


@sio.event
async def disconnect(sid: str):
    """Handle client disconnection."""
    logger.debug(f"[Socket.IO] Client disconnected: {sid}")


async def may_join_room(user: AuthenticatedUser | None, room: str) -> bool:
    """Whether this caller may listen to a live channel. Unknown room names are refused."""
    if user is None:
        return False
    kind, _, target = room.partition(":")
    if room == "authorities":
        return user.is_authority
    if kind == "user":
        return user.is_authority or user.user_id == target
    if kind == "incident":
        from app.services.incident_service import get_incident_by_id

        db = await get_database()
        incident = await get_incident_by_id(db, target)
        return incident is not None and await can_view_incident(db, user, incident)
    return False


@sio.event
async def join_room(sid: str, data: dict):
    """Join a live channel after checking that the caller may see what it carries."""
    room = data.get("room") if isinstance(data, dict) else None
    if not room or not isinstance(room, str):
        return

    session = await sio.get_session(sid) or {}
    user = AuthenticatedUser(**session["user"]) if session.get("user") else None
    if not await may_join_room(user, room):
        logger.warning("Refused %s access to live channel %s", user and user.user_id, room)
        await sio.emit(
            "error",
            {
                "code": "FORBIDDEN" if user else "UNAUTHORIZED",
                "message": "You do not have access to this live channel.",
                "room": room,
            },
            to=sid,
        )
        return

    await sio.enter_room(sid, room)
    await sio.emit("room_joined", {"room": room}, to=sid)


@sio.event
async def leave_room(sid: str, data: dict):
    """Let a client leave a named room."""
    if isinstance(data, dict):
        room = data.get("room")
        if room:
            await sio.leave_room(sid, room)
            logger.debug(f"[Socket.IO] {sid} left room: {room}")


# ---------------------------------------------------------------------------
# Typed event emitters — called by services and routes
# ---------------------------------------------------------------------------


async def emit_incident_created(incident: IncidentResponse) -> None:
    """Broadcast a new incident to the authorities room."""
    payload = incident.model_dump()
    await sio.emit("incident.created", payload, room="authorities")
    logger.debug(f"[Socket.IO] Emitted incident.created → authorities ({incident.ticket_id})")


async def emit_incident_response_state_changed(
    incident: IncidentResponse,
    new_status: str,
    assignment: AssignmentResponse | None = None,
    responder: ResponderResponse | None = None,
) -> None:
    """Broadcast incident response state transition to authorities and incident room."""
    payload = {
        "id": incident.id,
        "incident_id": incident.id,
        "ticket_id": incident.ticket_id,
        "status": new_status,
        "updated_at": incident.updated_at,
        "incident": incident.model_dump(),
        "events": [e.model_dump() for e in incident.events],
    }
    if assignment:
        payload["assignment"] = assignment.model_dump()
    if responder:
        payload["responder"] = responder.model_dump()

    # Notify the authority dashboard
    await sio.emit("incident.response_state_changed", payload, room="authorities")

    # Notify subscribers of this specific incident (citizen app, responders)
    incident_room = f"incident:{incident.id}"
    await sio.emit("incident.response_state_changed", payload, room=incident_room)

    logger.debug(
        f"[Socket.IO] Emitted incident.response_state_changed → authorities + {incident_room} "
        f"({incident.ticket_id} → {new_status})"
    )


async def emit_incident_status_changed(
    incident: IncidentResponse,
    new_status: str,
    assignment: AssignmentResponse | None = None,
    responder: ResponderResponse | None = None,
) -> None:
    """Convenience alias for emit_incident_response_state_changed."""
    await emit_incident_response_state_changed(
        incident=incident,
        new_status=new_status,
        assignment=assignment,
        responder=responder,
    )


async def emit_responder_status_changed(responder: ResponderResponse) -> None:
    """Broadcast responder status changes."""
    payload = responder.model_dump()
    await sio.emit("responder.status_changed", payload, room="authorities")

    if responder.assigned_incident_id:
        room = f"incident:{responder.assigned_incident_id}"
        await sio.emit("responder.status_changed", payload, room=room)

    logger.debug(
        f"[Socket.IO] Emitted responder.status_changed → {responder.unit_name} ({responder.status})"
    )


async def emit_responder_location_updated(responder: ResponderResponse) -> None:
    """Broadcast responder GPS telemetry updates."""
    payload = responder.model_dump()
    await sio.emit("responder.location_updated", payload, room="authorities")

    if responder.assigned_incident_id:
        room = f"incident:{responder.assigned_incident_id}"
        await sio.emit("responder.location_updated", payload, room=room)

    logger.debug(
        f"[Socket.IO] Emitted responder.location_updated → {responder.unit_name} "
        f"({responder.latitude:.4f}, {responder.longitude:.4f})"
    )


async def emit_assignment_created(
    assignment_or_responder: AssignmentResponse | ResponderResponse,
    incident_or_none: IncidentResponse | None = None,
    responder: ResponderResponse | None = None,
    incident: IncidentResponse | None = None,
) -> None:
    """Broadcast newly created incident assignment."""
    if isinstance(assignment_or_responder, AssignmentResponse):
        assignment = assignment_or_responder
        incident_id = assignment.incident_id
        payload = {
            "id": assignment.id,
            "assignment_id": assignment.id,
            "incident_id": assignment.incident_id,
            "responder_id": assignment.responder_id,
            "status": assignment.status,
            "assignment": assignment.model_dump(),
        }
        if responder:
            payload["responder"] = responder.model_dump()
        if incident:
            payload["incident"] = incident.model_dump()
            payload["ticket_id"] = incident.ticket_id
    else:
        resp = assignment_or_responder
        inc = incident_or_none
        incident_id = inc.id if inc else resp.assigned_incident_id
        payload = {
            "responder_id": resp.id,
            "incident_id": incident_id,
            "ticket_id": inc.ticket_id if inc else None,
            "status": "ASSIGNED",
            "responder": resp.model_dump(),
            "incident": inc.model_dump() if inc else None,
        }

    await sio.emit("assignment.created", payload, room="authorities")

    if incident_id:
        incident_room = f"incident:{incident_id}"
        await sio.emit("assignment.created", payload, room=incident_room)

    logger.debug(
        f"[Socket.IO] Emitted assignment.created → "
        f"{payload.get('responder_id')} for incident {incident_id}"
    )


async def emit_assignment_status_changed(
    assignment: AssignmentResponse,
    previous_status: str | None = None,
    responder: ResponderResponse | None = None,
    incident: IncidentResponse | None = None,
) -> None:
    """Broadcast assignment lifecycle transition."""
    payload = {
        "id": assignment.id,
        "assignment_id": assignment.id,
        "incident_id": assignment.incident_id,
        "responder_id": assignment.responder_id,
        "previous_status": previous_status,
        "status": assignment.status,
        "assignment": assignment.model_dump(),
    }
    if responder:
        payload["responder"] = responder.model_dump()
    if incident:
        payload["incident"] = incident.model_dump()
        payload["ticket_id"] = incident.ticket_id

    await sio.emit("assignment.status_changed", payload, room="authorities")

    if assignment.incident_id:
        incident_room = f"incident:{assignment.incident_id}"
        await sio.emit("assignment.status_changed", payload, room=incident_room)

    logger.debug(
        f"[Socket.IO] Emitted assignment.status_changed → {assignment.id} "
        f"({previous_status} → {assignment.status})"
    )


async def emit_assignment_updated(assignment: AssignmentResponse) -> None:
    """Broadcast assignment general updates."""
    payload = {
        "id": assignment.id,
        "assignment_id": assignment.id,
        "incident_id": assignment.incident_id,
        "responder_id": assignment.responder_id,
        "status": assignment.status,
        "assignment": assignment.model_dump(),
    }
    await sio.emit("assignment.updated", payload, room="authorities")

    if assignment.incident_id:
        incident_room = f"incident:{assignment.incident_id}"
        await sio.emit("assignment.updated", payload, room=incident_room)


async def emit_assignment_reassigned(
    new_responder: ResponderResponse,
    incident: IncidentResponse,
    previous_responder: ResponderResponse | None = None,
    reassignment_reason: str | None = None,
) -> None:
    """Broadcast dynamic responder reassignment to authority and citizen rooms."""
    payload = {
        "incident_id": incident.id,
        "id": incident.id,
        "ticket_id": incident.ticket_id,
        "status": "ASSIGNED",
        "new_responder": new_responder.model_dump(),
        "responder": new_responder.model_dump(),
        "previous_responder": previous_responder.model_dump() if previous_responder else None,
        "reassignment_reason": reassignment_reason,
        "message": f"Rescue team updated: {new_responder.unit_name} is now assigned.",
    }

    # Broadcast to Authority Command Center
    await sio.emit("assignment.reassigned", payload, room="authorities")
    await sio.emit("assignment.created", payload, room="authorities")

    # Broadcast to Citizen Emergency room
    if incident.id:
        incident_room = f"incident:{incident.id}"
        await sio.emit("assignment.reassigned", payload, room=incident_room)
        await sio.emit("assignment.created", payload, room=incident_room)
        await sio.emit(
            "incident.status_changed",
            {
                "incident": incident.model_dump(),
                "status": "ASSIGNED",
                "responder": new_responder.model_dump(),
                "notification": f"Your rescue team has been updated to {new_responder.unit_name}.",
            },
            room=incident_room,
        )

    logger.debug(
        f"[Socket.IO] Emitted assignment.reassigned → {incident.ticket_id}: "
        f"{previous_responder.unit_name if previous_responder else 'None'} "
        f"→ {new_responder.unit_name}"
    )


async def emit_shelter_updated(shelter: ShelterResponse) -> None:
    """Broadcast shelter capacity or status updates."""
    payload = shelter.model_dump()
    await sio.emit("shelter.updated", payload, room="authorities")
    logger.debug(
        f"[Socket.IO] Emitted shelter.updated → {shelter.name} ({shelter.available_beds} beds free)"
    )


async def emit_incident_triage_updated(
    incident_id: str,
    assessment: AITriageAssessment,
    ai_state: str = "AVAILABLE",
    ticket_id: str | None = None,
) -> None:
    """Broadcast completed AI triage assessment to authorities and citizen progress."""
    # 1. Full unredacted decision support payload for Authority Command Center
    authority_payload = {
        "incident_id": incident_id,
        "id": incident_id,
        "ticket_id": ticket_id,
        "ai_state": ai_state,
        "assessment": assessment.model_dump(),
        "ai_triage": assessment.model_dump(),
    }
    await sio.emit("incident.triage_updated", authority_payload, room="authorities")

    # 2. Operational progress notification for citizen room (ZERO AI reasoning leakage)
    if incident_id:
        incident_room = f"incident:{incident_id}"
        citizen_payload = {
            "incident_id": incident_id,
            "id": incident_id,
            "ticket_id": ticket_id,
            "ai_state": ai_state,
            "status_message": (
                "Your emergency distress details are actively being reviewed by response dispatch."
            ),
        }
        await sio.emit("incident.triage_updated", citizen_payload, room=incident_room)

    logger.debug(
        f"[Socket.IO] Emitted incident.triage_updated → authorities ({assessment.source_label}) "
        f"+ progress to incident:{incident_id} for {ticket_id or incident_id}"
    )


async def emit_hazard_alert_created(alert_data: dict) -> None:
    """Broadcast newly detected or ingested hazard alert to connected clients."""
    payload = alert_data if isinstance(alert_data, dict) else alert_data.model_dump()
    await sio.emit("hazard.alert_created", payload)
    await sio.emit("hazard:alert_created", payload)
    logger.debug(
        f"[Socket.IO] Emitted hazard.alert_created → {payload.get('id')} ({payload.get('title')})"
    )


async def emit_hazard_alert_updated(alert_data: dict) -> None:
    """Broadcast updated hazard alert state."""
    payload = alert_data if isinstance(alert_data, dict) else alert_data.model_dump()
    await sio.emit("hazard.alert_updated", payload)
    await sio.emit("hazard:alert_updated", payload)
    logger.debug(f"[Socket.IO] Emitted hazard.alert_updated → {payload.get('id')}")


async def emit_hazard_alert_expired(alert_id: str) -> None:
    """Broadcast expired hazard alert ID for immediate client eviction."""
    payload = {"id": alert_id, "alert_id": alert_id, "status": "EXPIRED"}
    await sio.emit("hazard.alert_expired", payload)
    await sio.emit("hazard:alert_expired", payload)
    logger.debug(f"[Socket.IO] Emitted hazard.alert_expired → {alert_id}")


# ---------------------------------------------------------------------------
# Authoritative Notification Realtime Delivery
# ---------------------------------------------------------------------------


async def emit_notification_created(notification: NotificationResponse) -> None:
    """Deliver a newly persisted notification to its authorized recipient room."""
    payload = notification.model_dump()

    if (
        notification.recipient_role in ("AUTHORITY", "SYSTEM")
        or notification.recipient_id == "authorities"
    ):
        await sio.emit("notification:new", payload, room="authorities")
        if notification.recipient_id and notification.recipient_id != "authorities":
            await sio.emit("notification:new", payload, room=f"user:{notification.recipient_id}")
    else:
        # User-scoped private delivery
        await sio.emit("notification:new", payload, room=f"user:{notification.recipient_id}")

    logger.debug(
        f"[Socket.IO] Emitted notification:new → {notification.recipient_id} "
        f"[{notification.type.value}] ({notification.priority.value})"
    )


async def emit_notification_read(notification_id: str, user_id: str) -> None:
    """Broadcast read status update to sync user's active client tabs."""
    payload = {"id": notification_id, "notification_id": notification_id, "user_id": user_id}
    await sio.emit("notification:read", payload, room=f"user:{user_id}")


async def emit_notifications_all_read(user_id: str) -> None:
    """Broadcast all-read status update to sync user's active client tabs."""
    payload = {"user_id": user_id}
    await sio.emit("notification:all_read", payload, room=f"user:{user_id}")
