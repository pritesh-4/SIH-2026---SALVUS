"""Incident REST API routes with cryptographic authentication, RBAC, and data isolation.

Endpoints:
    POST   /api/incidents              — Create a new incident (Citizen / Public)
    GET    /api/incidents              — List incidents (Scoped by role)
    GET    /api/incidents/{id}         — Get single incident (Citizen isolation enforced)
    PATCH  /api/incidents/{id}/status  — Transition incident status (RBAC protected)
    POST   /api/incidents/dev/seed     — Seed demo incidents (Authority / Dev tool)
    POST   /api/incidents/dev/reset    — Reset demo database (Authority / Dev tool)
    GET    /api/incidents/{id}/candidate-pool — Get filtered candidate pool (Authority)
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request

from app.auth.access import can_view_incident, require_incident_access
from app.auth.dependencies import (
    get_current_user,
    get_optional_user,
    require_authority,
    require_demo_mode,
)
from app.auth.jwt_handler import (
    AuthenticatedUser,
    UserRole,
    create_access_token,
)
from app.db import get_database
from app.errors import api_error, incident_not_found
from app.models import (
    CandidateGenerationResponse,
    IncidentActiveLookupResponse,
    IncidentCreate,
    IncidentListResponse,
    IncidentSingleResponse,
    IncidentStatus,
    IncidentStatusUpdate,
    NotificationPriority,
    NotificationType,
)
from app.services import candidate_generation, incident_service, notification_service
from app.services.async_triage_task import run_async_ai_triage
from app.services.sms_service import dispatch_sos_emergency_contacts_task

router = APIRouter(prefix="/api/incidents", tags=["incidents"])


@router.post("", status_code=201, response_model=IncidentSingleResponse)
async def create_incident(
    payload: IncidentCreate,
    request: Request,
    background_tasks: BackgroundTasks,
    user: AuthenticatedUser | None = Depends(get_optional_user),
):
    """Create a new incident report or SOS beacon and issue scoped citizen access token."""
    db = await get_database()
    request_id = getattr(request.state, "request_id", "req-transient")
    idempotency_key = (
        request.headers.get("Idempotency-Key")
        or request.headers.get("X-Idempotency-Key")
        or payload.idempotency_key
    )

    # Keys are private to the account that sent them. For an anonymous caller the key itself is
    # the proof that a retry comes from the same phone.
    if idempotency_key:
        idempotency_key = f"{user.user_id if user else 'anonymous'}:{idempotency_key}"

    reporter_id = user.user_id if user else f"cit-{uuid.uuid4().hex}"
    incident = await incident_service.create_incident(
        db, payload, reporter_id=reporter_id, idempotency_key=idempotency_key
    )

    # Issue scoped citizen token for this incident if caller is not already authority/system
    if not user or user.is_citizen:
        incident.access_token = create_access_token(
            user_id=incident.reporter_id,
            role=UserRole.CITIZEN,
            name=user.name if user else incident.reporter_name,
            email=user.email if user else None,
            scoped_incident_id=incident.id,
            session_id=user.session_id if user else None,
            credential_version=user.credential_version if user else 0,
        )

    # Emit immediate realtime incident.created event (critical-path non-blocking)
    try:
        from app.realtime.socket_manager import emit_incident_created

        await emit_incident_created(incident)
    except Exception:
        pass  # Socket emission is best-effort

    # Dispatch persistent notifications (Citizen confirmation + Authority critical dispatch)
    try:
        # 1. Citizen notification
        if incident.reporter_id:
            if incident.is_sos:
                await notification_service.create_notification(
                    db=db,
                    recipient_id=incident.reporter_id,
                    recipient_role=UserRole.CITIZEN,
                    type=NotificationType.SOS_RECEIVED,
                    priority=NotificationPriority.CRITICAL,
                    title="Distress Beacon Active",
                    message=(
                        f"SOS distress beacon #{incident.ticket_id} received. "
                        f"Live rescue tracking and dispatch telemetry active."
                    ),
                    incident_id=incident.id,
                    dedup_key=f"incident:{incident.id}:sos_received",
                    metadata={"ticket_id": incident.ticket_id, "is_sos": True},
                )
            else:
                await notification_service.create_notification(
                    db=db,
                    recipient_id=incident.reporter_id,
                    recipient_role=UserRole.CITIZEN,
                    type=NotificationType.INCIDENT_CREATED,
                    priority=NotificationPriority.IMPORTANT,
                    title="Emergency Incident Logged",
                    message=(
                        f"Incident #{incident.ticket_id} ({incident.type.upper()}) "
                        f"registered with emergency operations."
                    ),
                    incident_id=incident.id,
                    dedup_key=f"incident:{incident.id}:created",
                    metadata={"ticket_id": incident.ticket_id, "is_sos": False},
                )

        # 2. Authority operational alert (for critical incidents or SOS distress)
        if incident.is_sos or incident.severity in ("CRITICAL", "HIGH"):
            await notification_service.create_notification(
                db=db,
                recipient_id="authorities",
                recipient_role=UserRole.AUTHORITY,
                type=NotificationType.AUTHORITY_NEW_CRITICAL_INCIDENT,
                priority=NotificationPriority.CRITICAL,
                title=f"CRITICAL DISPATCH: #{incident.ticket_id}",
                message=(
                    f"New {incident.type.upper()} distress beacon reported at "
                    f"{incident.latitude:.4f}, {incident.longitude:.4f} "
                    f"({incident.affected_count} affected). Immediate allocation required."
                ),
                incident_id=incident.id,
                dedup_key=f"authority:incident:{incident.id}:critical_new",
                metadata={
                    "ticket_id": incident.ticket_id,
                    "severity": incident.severity,
                    "is_sos": incident.is_sos,
                },
            )
    except Exception:
        pass  # Notification failure is isolated from primary emergency response

    # Dispatch asynchronous background AI decision-support triage
    background_tasks.add_task(
        run_async_ai_triage,
        incident_id=incident.id,
        request_id=request_id,
    )

    # Dispatch asynchronous external SMS alerts to emergency contacts for genuine SOS
    if incident.is_sos:
        background_tasks.add_task(
            dispatch_sos_emergency_contacts_task,
            incident_id=incident.id,
        )

    return IncidentSingleResponse(data=incident)


@router.get("", response_model=IncidentListResponse)
async def list_incidents(user: AuthenticatedUser = Depends(get_current_user)):
    """List incidents: all for authorities, own reports for citizens, own missions for units."""
    db = await get_database()
    incidents = await incident_service.get_all_incidents(db)
    if not user.is_authority:
        incidents = [i for i in incidents if await can_view_incident(db, user, i)]
    return IncidentListResponse(data=incidents, count=len(incidents))


@router.get("/active", response_model=IncidentActiveLookupResponse)
async def get_active_incident(
    incident_id: str | None = Query(
        None, description="Optional specific incident ID hint to check"
    ),
    user: AuthenticatedUser | None = Depends(get_optional_user),
):
    """Retrieve the authoritative current active emergency incident for an authenticated citizen.

    If an active incident is found, returns the incident and assigned responder (if any).
    If the incident is terminal (RESOLVED/CANCELLED), returns is_terminal=True.
    If no active emergency exists, returns data=None.
    """
    db = await get_database()
    incident, responder, is_terminal = await incident_service.get_active_incident_for_user(
        db, user=user, incident_id=incident_id
    )
    return IncidentActiveLookupResponse(
        success=True,
        data=incident,
        responder=responder,
        is_terminal=is_terminal,
    )


@router.get("/{incident_id}/candidate-pool", response_model=CandidateGenerationResponse)
async def get_incident_candidate_pool(
    incident_id: str,
    required_capability: str | None = Query(
        None, description="Optional required capability override"
    ),
    user: AuthenticatedUser = Depends(require_authority),
):
    """Retrieve filtered candidate pool (eligible vs excluded) for an incident (Authority only)."""
    db = await get_database()
    result = await candidate_generation.get_candidate_pool_for_incident(
        db, incident_id, required_capability=required_capability
    )
    if not result:
        raise incident_not_found(incident_id)
    return CandidateGenerationResponse(data=result)


@router.get("/{incident_id}", response_model=IncidentSingleResponse)
async def get_incident(incident_id: str, user: AuthenticatedUser = Depends(get_current_user)):
    """Get a single incident with full audit events, verifying ownership and access bounds."""
    db = await get_database()
    incident = await incident_service.get_incident_by_id(db, incident_id)
    if not incident:
        raise incident_not_found(incident_id)
    await require_incident_access(db, user, incident)
    return IncidentSingleResponse(data=incident)


@router.patch("/{incident_id}/status", response_model=IncidentSingleResponse)
async def update_incident_status(
    incident_id: str,
    payload: IncidentStatusUpdate,
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Transition an incident to a new lifecycle status with verified cryptographic RBAC."""
    target_status = payload.status.value

    db = await get_database()
    existing = await incident_service.get_incident_by_id(db, incident_id)
    if not existing:
        raise incident_not_found(incident_id)
    await require_incident_access(db, user, existing)

    if user.is_citizen and payload.status != IncidentStatus.CANCELLED:
        raise api_error(403, "FORBIDDEN", "Citizens can only cancel their own emergency reports.")
    if user.is_responder and payload.status in (
        IncidentStatus.TRIAGE_PENDING,
        IncidentStatus.VERIFIED,
        IncidentStatus.CANCELLED,
    ):
        raise api_error(
            403, "FORBIDDEN", "Only emergency authorities may triage, verify or cancel incidents."
        )

    try:
        incident = await incident_service.update_incident_status(
            db, incident_id, target_status, actor=user.name
        )
    except ValueError as e:
        raise api_error(400, "INVALID_TRANSITION", str(e)) from e

    if not incident:
        raise incident_not_found(incident_id)

    # Emit realtime event (best-effort)
    try:
        from app.realtime.socket_manager import emit_incident_status_changed

        await emit_incident_status_changed(incident, target_status)
    except Exception:
        pass

    return IncidentSingleResponse(data=incident)


@router.post(
    "/dev/seed", response_model=IncidentListResponse, dependencies=[Depends(require_demo_mode)]
)
async def seed_dev_incidents(
    user: AuthenticatedUser = Depends(require_authority),
):
    """Developer helper: Seed standard demo incidents and broadcast (Authority only)."""
    db = await get_database()
    from app.db.seed import seed_database

    await seed_database(db)
    incidents = await incident_service.get_all_incidents(db)

    # Broadcast to authority clients
    try:
        from app.realtime.socket_manager import emit_incident_created

        for inc in incidents[:2]:
            await emit_incident_created(inc)
    except Exception:
        pass

    return IncidentListResponse(data=incidents, count=len(incidents))


@router.post(
    "/dev/reset", response_model=IncidentListResponse, dependencies=[Depends(require_demo_mode)]
)
async def reset_dev_database(
    user: AuthenticatedUser = Depends(require_authority),
):
    """Developer helper: Reset database incidents to initial demo state (Authority only)."""
    db = await get_database()
    await incident_service.reset_demo_database(db)
    incidents = await incident_service.get_all_incidents(db)
    return IncidentListResponse(data=incidents, count=len(incidents))
