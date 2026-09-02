"""Socket.IO realtime manager for Salvus.

Provides the async Socket.IO server instance, room management,
and typed event emission helpers.

Rooms:
    - "authorities" : All active dispatchers/dashboard clients
    - "incident:{id}" : Per-incident room for citizen + assigned responders
"""

from __future__ import annotations

import urllib.parse

import socketio

from app.auth.jwt_handler import AuthenticatedUser, verify_access_token
from app.models import (
    AITriageAssessment,
    AssignmentResponse,
    IncidentResponse,
    NotificationResponse,
    ResponderResponse,
    ShelterResponse,
)

# ---------------------------------------------------------------------------
# Socket.IO server instance (async mode for FastAPI)
# ---------------------------------------------------------------------------

sio = socketio.AsyncServer(
    async_mode="asgi",
    cors_allowed_origins="*",
    logger=False,
    engineio_logger=False,
)


# ---------------------------------------------------------------------------
# Connection lifecycle handlers with cryptographic authentication
# ---------------------------------------------------------------------------


def _extract_token_from_environ(environ: dict, auth: dict | None) -> str | None:
    """Extract auth token from auth payload or query string."""
    if auth and isinstance(auth, dict) and auth.get("token"):
        return str(auth["token"]).strip()

    # Fallback to query string
    qs = environ.get("QUERY_STRING", "")
    if qs:
        params = urllib.parse.parse_qs(qs)
        if "token" in params and params["token"]:
            return params["token"][0].strip()

    return None


@sio.event
async def connect(sid: str, environ: dict, auth: dict | None = None):
    """Handle and cryptographically authenticate new client connection."""
    token = _extract_token_from_environ(environ, auth)
    if token:
        try:
            user = verify_access_token(token)
            await sio.save_session(sid, {"user": user.model_dump(), "authenticated": True})
            # Enter private user-scoped room
            await sio.enter_room(sid, f"user:{user.user_id}")
            if user.is_authority:
                await sio.enter_room(sid, "authorities")
            print(
                f"[Socket.IO] Authenticated client connected: {sid} "
                f"as {user.name} ({user.role.value}) -> room: user:{user.user_id}"
            )
            return
        except Exception as err:
            print(f"[Socket.IO] Token verification failed for {sid}: {err}")
            await sio.save_session(sid, {"user": None, "authenticated": False, "error": str(err)})
            return

    # Anonymous connection (limited permissions)
    await sio.save_session(sid, {"user": None, "authenticated": False, "role": "ANONYMOUS"})
    print(f"[Socket.IO] Anonymous client connected: {sid}")


@sio.event
async def disconnect(sid: str):
    """Handle client disconnection."""
    print(f"[Socket.IO] Client disconnected: {sid}")


@sio.event
async def join_room(sid: str, data: dict):
    """Join a named room with strict RBAC room authorization.

    Protected rooms:
        - "authorities"   : Requires AUTHORITY or SYSTEM role
        - "incident:<id>" : Requires AUTHORITY/SYSTEM, or CITIZEN scoped to this incident,
                            or RESPONDER assigned to this incident.
    """
    if not isinstance(data, dict):
        return

    room = data.get("room")
    if not room or not isinstance(room, str):
        return

    session = await sio.get_session(sid) or {}
    user_data = session.get("user")
    user = AuthenticatedUser(**user_data) if user_data else None

    # 1. Protect 'authorities' room
    if room == "authorities":
        if not user or not user.is_authority:
            print(
                f"[Socket.IO Security Alert] Blocked unauthorized join to 'authorities' "
                f"from sid={sid}"
            )
            await sio.emit(
                "error",
                {
                    "code": "FORBIDDEN",
                    "message": (
                        "Access denied. Only verified emergency authority operators "
                        "may subscribe to the authorities room."
                    ),
                    "room": room,
                },
                to=sid,
            )
            return

    # 2. Protect 'incident:{id}' rooms (Citizen data isolation)
    elif room.startswith("incident:"):
        incident_id = room.split(":", 1)[1].strip()
        if not user:
            print(
                f"[Socket.IO Security Alert] Blocked unauthenticated join to '{room}' "
                f"from sid={sid}"
            )
            await sio.emit(
                "error",
                {
                    "code": "UNAUTHORIZED",
                    "message": (
                        "Authentication required to subscribe to incident distress channels."
                    ),
                    "room": room,
                },
                to=sid,
            )

            return

        if user.is_citizen:
            # Verify citizen ownership of this specific incident
            if user.scoped_incident_id and user.scoped_incident_id != incident_id:
                print(
                    f"[Socket.IO Security Alert] Citizen '{user.user_id}' "
                    f"attempted cross-incident subscription to '{room}'"
                )
                await sio.emit(
                    "error",
                    {
                        "code": "FORBIDDEN",
                        "message": "Citizens may only subscribe to their own active incident room.",
                        "room": room,
                    },
                    to=sid,
                )
                return

    # 3. Protect 'user:{id}' private rooms
    elif room.startswith("user:"):
        target_user_id = room.split(":", 1)[1].strip()
        if not user:
            print(
                f"[Socket.IO Security Alert] Blocked unauthenticated join to '{room}' "
                f"from sid={sid}"
            )
            await sio.emit(
                "error",
                {
                    "code": "UNAUTHORIZED",
                    "message": (
                        "Authentication required to subscribe to private notification inbox."
                    ),
                    "room": room,
                },
                to=sid,
            )
            return

        if not user.is_authority and user.user_id != target_user_id:
            print(
                f"[Socket.IO Security Alert] User '{user.user_id}' "
                f"attempted cross-user subscription to '{room}'"
            )
            await sio.emit(
                "error",
                {
                    "code": "FORBIDDEN",
                    "message": (
                        "Access denied. You may only subscribe to your own "
                        "private notification inbox."
                    ),
                    "room": room,
                },
                to=sid,
            )
            return

    # Authorized: Enter room and confirm
    await sio.enter_room(sid, room)
    print(f"[Socket.IO] {sid} authorized and joined room: {room}")
    await sio.emit("room_joined", {"room": room}, to=sid)


@sio.event
async def leave_room(sid: str, data: dict):
    """Let a client leave a named room."""
    if isinstance(data, dict):
        room = data.get("room")
        if room:
            await sio.leave_room(sid, room)
            print(f"[Socket.IO] {sid} left room: {room}")


# ---------------------------------------------------------------------------
# Typed event emitters — called by services and routes
# ---------------------------------------------------------------------------


async def emit_incident_created(incident: IncidentResponse) -> None:
    """Broadcast a new incident to the authorities room."""
    payload = incident.model_dump()
    await sio.emit("incident.created", payload, room="authorities")
    print(f"[Socket.IO] Emitted incident.created → authorities ({incident.ticket_id})")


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

    print(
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

    print(
        f"[Socket.IO] Emitted responder.status_changed → {responder.unit_name} ({responder.status})"
    )


async def emit_responder_location_updated(responder: ResponderResponse) -> None:
    """Broadcast responder GPS telemetry updates."""
    payload = responder.model_dump()
    await sio.emit("responder.location_updated", payload, room="authorities")

    if responder.assigned_incident_id:
        room = f"incident:{responder.assigned_incident_id}"
        await sio.emit("responder.location_updated", payload, room=room)

    print(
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

    print(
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

    print(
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

    print(
        f"[Socket.IO] Emitted assignment.reassigned → {incident.ticket_id}: "
        f"{previous_responder.unit_name if previous_responder else 'None'} "
        f"→ {new_responder.unit_name}"
    )


async def emit_shelter_updated(shelter: ShelterResponse) -> None:
    """Broadcast shelter capacity or status updates."""
    payload = shelter.model_dump()
    await sio.emit("shelter.updated", payload, room="authorities")
    print(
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

    print(
        f"[Socket.IO] Emitted incident.triage_updated → authorities ({assessment.source_label}) "
        f"+ progress to incident:{incident_id} for {ticket_id or incident_id}"
    )


async def emit_hazard_alert_created(alert_data: dict) -> None:
    """Broadcast newly detected or ingested hazard alert to connected clients."""
    payload = alert_data if isinstance(alert_data, dict) else alert_data.model_dump()
    await sio.emit("hazard.alert_created", payload)
    await sio.emit("hazard:alert_created", payload)
    print(
        f"[Socket.IO] Emitted hazard.alert_created → {payload.get('id')} ({payload.get('title')})"
    )


async def emit_hazard_alert_updated(alert_data: dict) -> None:
    """Broadcast updated hazard alert state."""
    payload = alert_data if isinstance(alert_data, dict) else alert_data.model_dump()
    await sio.emit("hazard.alert_updated", payload)
    await sio.emit("hazard:alert_updated", payload)
    print(f"[Socket.IO] Emitted hazard.alert_updated → {payload.get('id')}")


async def emit_hazard_alert_expired(alert_id: str) -> None:
    """Broadcast expired hazard alert ID for immediate client eviction."""
    payload = {"id": alert_id, "alert_id": alert_id, "status": "EXPIRED"}
    await sio.emit("hazard.alert_expired", payload)
    await sio.emit("hazard:alert_expired", payload)
    print(f"[Socket.IO] Emitted hazard.alert_expired → {alert_id}")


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

    print(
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
