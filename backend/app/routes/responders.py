"""Responder fleet REST API routes with cryptographic RBAC and telemetry authorization.

Endpoints:
    GET    /api/responders                     — List all active responders
    POST   /api/responders                     — Add a unit to the fleet (Authority)
    GET    /api/responders/candidates/{inc_id} — Ranked candidates with routes (Authority)
    GET    /api/responders/{id}                — Get single responder by ID
    PATCH  /api/responders/{id}                — Correct a unit's details (Authority)
    PATCH  /api/responders/{id}/status         — Report unit status (RBAC)
    POST   /api/responders/{id}/assign         — Atomically assign responder (Authority)
    POST   /api/responders/{id}/lifecycle      — Advance responder journey (RBAC)
    POST   /api/responders/{id}/location       — Update GPS telemetry (Responder/Authority)
"""

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Query

from app.auth.access import require_unit_access
from app.auth.dependencies import (
    get_current_user,
    require_authority,
    require_responder,
)
from app.auth.jwt_handler import AuthenticatedUser
from app.db import get_database
from app.errors import api_error, responder_not_found
from app.models import (
    CandidateEvaluationRequest,
    CandidateFilterRequest,
    CandidateGenerationResponse,
    ResponderAssignmentRequest,
    ResponderCandidateListResponse,
    ResponderCreate,
    ResponderLifecycleAdvanceRequest,
    ResponderListResponse,
    ResponderLocationUpdate,
    ResponderReassignRequest,
    ResponderSingleResponse,
    ResponderStatusUpdate,
    ResponderUpdate,
)
from app.realtime.socket_manager import (
    emit_responder_location_updated,
    emit_responder_status_changed,
)
from app.services import (
    candidate_generation,
    incident_service,
    mission_service,
    responder_service,
)
from app.services.allocation_engine import rank_and_explain_candidates
from app.utils.geospatial import haversine_distance_km

router = APIRouter(prefix="/api/responders", tags=["responders"])


@router.get("", response_model=ResponderListResponse)
async def get_responders(user: AuthenticatedUser = Depends(require_responder)):
    """List response units: the whole fleet for authorities, their own unit for responders."""
    db = await get_database()
    responders = await responder_service.get_all_responders(db)
    if not user.is_authority:
        responders = [r for r in responders if r.id == user.scoped_responder_id]
    return ResponderListResponse(data=responders, count=len(responders))


def _name_taken() -> Exception:
    return api_error(409, "UNIT_NAME_TAKEN", "Another unit already has this name.")


@router.post("", status_code=201, response_model=ResponderSingleResponse)
async def create_responder(
    payload: ResponderCreate, user: AuthenticatedUser = Depends(require_authority)
):
    """Add a rescue unit to the fleet. Its login is created through /api/users."""
    db = await get_database()
    try:
        unit = await responder_service.create_responder(db, payload)
    except responder_service.UnitNameTakenError as e:
        raise _name_taken() from e
    await emit_responder_status_changed(unit)
    return ResponderSingleResponse(data=unit)


@router.get("/candidate-pool/{incident_id}", response_model=CandidateGenerationResponse)
async def get_candidate_pool(
    incident_id: str,
    required_capability: str | None = Query(
        None, description="Optional required capability override"
    ),
    user: AuthenticatedUser = Depends(require_authority),
):
    """Retrieve filtered candidate pool for an incident (Authority only)."""
    db = await get_database()
    result = await candidate_generation.get_candidate_pool_for_incident(
        db, incident_id, required_capability=required_capability
    )
    if not result:
        raise api_error(404, "INCIDENT_NOT_FOUND", f"No incident found with ID '{incident_id}'.")
    return CandidateGenerationResponse(data=result)


@router.post("/candidate-pool/evaluate", response_model=CandidateGenerationResponse)
async def evaluate_candidate_pool(
    payload: CandidateFilterRequest,
    user: AuthenticatedUser = Depends(require_authority),
):
    """Evaluate candidate eligibility for an incident payload without database coupling."""
    result = candidate_generation.generate_candidate_pool(
        incident=payload.incident,
        responders=payload.responders,
        required_capability=payload.required_capability,
    )
    return CandidateGenerationResponse(data=result)


@router.get("/candidates/{incident_id}", response_model=ResponderCandidateListResponse)
async def get_candidate_responders(
    incident_id: str,
    include_routes: bool = Query(
        True, description="Enrich top candidate units with live OSRM / corridor route geometry"
    ),
    required_capability: str | None = Query(
        None, description="Optional required capability override for incident evaluation"
    ),
    user: AuthenticatedUser = Depends(require_authority),
):
    """Retrieve ranked candidate responders for an active incident (Authority only)."""
    db = await get_database()
    inc = await incident_service.get_incident_by_id(db, incident_id)
    if not inc:
        return ResponderCandidateListResponse(
            incident_id=incident_id,
            allocation_status="NO_AVAILABLE_RESPONDER",
            message=f"No incident found with ID '{incident_id}'.",
            data=[],
            count=0,
            calculation_id=str(uuid.uuid4()),
            calculated_at=datetime.now(UTC).isoformat(),
            is_recommendation_changed=False,
            change_reason=None,
            assigned_responder_id=None,
            current_assignment_eta_minutes=None,
        )

    # Discard recommendations for terminal incidents (Steps 24 & 25)
    if inc.status in ("RESOLVED", "CANCELLED"):
        return ResponderCandidateListResponse(
            incident_id=incident_id,
            allocation_status=f"INCIDENT_{inc.status}",
            message=f"Incident #{inc.ticket_id} is already {inc.status.lower()}.",
            data=[],
            count=0,
            calculation_id=str(uuid.uuid4()),
            calculated_at=datetime.now(UTC).isoformat(),
            is_recommendation_changed=False,
            change_reason=None,
            assigned_responder_id=None,
            current_assignment_eta_minutes=None,
        )

    candidates = await responder_service.get_candidate_responders_for_incident(
        db,
        incident_id,
        include_routes=include_routes,
        required_capability=required_capability,
    )

    allocation_status = "RECOMMENDED" if candidates else "NO_AVAILABLE_RESPONDER"
    message = "No suitable response unit is currently available." if not candidates else None

    # Dynamic shift detection
    now_iso = datetime.now(UTC).isoformat()
    calc_id = str(uuid.uuid4())

    cursor = await db.execute(
        """
        SELECT id, responder_id, status FROM assignments
        WHERE incident_id = ?
          AND status IN ('PROPOSED', 'ASSIGNED', 'EN_ROUTE', 'NEARBY', 'ON_SCENE')
        LIMIT 1
        """,
        (incident_id,),
    )
    active_assign = await cursor.fetchone()
    assigned_resp_id = active_assign["responder_id"] if active_assign else None

    is_recommendation_changed = False
    change_reason = None
    assigned_eta = None

    if assigned_resp_id:
        assigned_resp = await responder_service.get_responder_by_id(db, assigned_resp_id)
        if assigned_resp and candidates:
            top_cand = candidates[0]
            if top_cand.id != assigned_resp_id:
                dist_km = haversine_distance_km(
                    assigned_resp.latitude,
                    assigned_resp.longitude,
                    inc.latitude,
                    inc.longitude,
                )
                speed_kmh = 30.0 if assigned_resp.capability == "FLOOD_BOAT" else 40.0
                assigned_eta = round((dist_km / max(1.0, speed_kmh)) * 60.0, 1)

                if (assigned_eta - top_cand.eta_minutes) >= 2.0:
                    is_recommendation_changed = True
                    diff_min = max(1, round(assigned_eta - top_cand.eta_minutes))
                    change_reason = (
                        f"Recommendation updated: {top_cand.unit_name} is now {diff_min} min "
                        f"faster (~{top_cand.eta_formatted}) and qualified for this incident."
                    )
                elif assigned_resp.status == "OFFLINE":
                    is_recommendation_changed = True
                    change_reason = (
                        f"Assigned unit {assigned_resp.unit_name} went OFFLINE. "
                        f"{top_cand.unit_name} is now recommended."
                    )
                elif (
                    required_capability and assigned_resp.capability != required_capability.upper()
                ):
                    is_recommendation_changed = True
                    change_reason = (
                        f"Assigned unit {assigned_resp.unit_name} does not meet required "
                        f"capability '{required_capability.upper()}'. "
                        f"{top_cand.unit_name} is recommended."
                    )

    return ResponderCandidateListResponse(
        incident_id=incident_id,
        allocation_status=allocation_status,
        message=message,
        data=candidates,
        count=len(candidates),
        calculation_id=calc_id,
        calculated_at=now_iso,
        is_recommendation_changed=is_recommendation_changed,
        change_reason=change_reason,
        assigned_responder_id=assigned_resp_id,
        current_assignment_eta_minutes=assigned_eta,
    )


@router.post("/candidates/evaluate", response_model=ResponderCandidateListResponse)
async def evaluate_candidates(
    payload: CandidateEvaluationRequest,
    user: AuthenticatedUser = Depends(require_authority),
):
    """Evaluate candidate responders from payload against an incident without database coupling."""
    candidates = rank_and_explain_candidates(payload.incident, payload.responders)
    allocation_status = "RECOMMENDED" if candidates else "NO_AVAILABLE_RESPONDER"
    message = "No suitable response unit is currently available." if not candidates else None
    return ResponderCandidateListResponse(
        incident_id=payload.incident.id,
        allocation_status=allocation_status,
        message=message,
        data=candidates,
        count=len(candidates),
    )


@router.get("/{responder_id}", response_model=ResponderSingleResponse)
async def get_responder(
    responder_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Get single responder details."""
    require_unit_access(user, responder_id)
    db = await get_database()
    resp = await responder_service.get_responder_by_id(db, responder_id)
    if not resp:
        raise responder_not_found(responder_id)
    return ResponderSingleResponse(data=resp)


@router.patch("/{responder_id}", response_model=ResponderSingleResponse)
async def update_responder(
    responder_id: str,
    payload: ResponderUpdate,
    user: AuthenticatedUser = Depends(require_authority),
):
    """Correct a unit's details. To take it out of service, set its status to OFFLINE."""
    db = await get_database()
    try:
        unit = await responder_service.update_responder(db, responder_id, payload)
    except responder_service.UnitNameTakenError as e:
        raise _name_taken() from e
    if not unit:
        raise responder_not_found(responder_id)
    await emit_responder_status_changed(unit)
    return ResponderSingleResponse(data=unit)


@router.patch("/{responder_id}/status", response_model=ResponderSingleResponse)
async def update_responder_status(
    responder_id: str,
    payload: ResponderStatusUpdate,
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Report a unit's status. Its mission and incident follow."""
    require_unit_access(user, responder_id)

    db = await get_database()
    mission = await mission_service.set_unit_status(
        db, responder_id, payload.status.value, actor=user.name
    )
    await mission_service.announce(db, mission)
    return ResponderSingleResponse(data=mission.responder)


@router.post("/{responder_id}/assign", response_model=ResponderSingleResponse)
async def assign_responder(
    responder_id: str,
    payload: ResponderAssignmentRequest,
    user: AuthenticatedUser = Depends(require_authority),
):
    """Authoritatively dispatch and link a response unit to an incident (Authority only)."""
    db = await get_database()

    mission = await mission_service.dispatch(db, payload.incident_id, responder_id, actor=user.name)
    await mission_service.announce(db, mission)
    return ResponderSingleResponse(data=mission.responder)


@router.post("/{responder_id}/reassign", response_model=ResponderSingleResponse)
async def reassign_responder(
    responder_id: str,
    payload: ResponderReassignRequest,
    user: AuthenticatedUser = Depends(require_authority),
):
    """Authoritatively and dynamically reassign an active incident to a new responder unit."""
    db = await get_database()

    mission = await mission_service.reassign(
        db, payload.incident_id, responder_id, actor=user.name, reason=payload.reason
    )
    await mission_service.announce(db, mission)
    return ResponderSingleResponse(data=mission.responder)


@router.post("/{responder_id}/lifecycle", response_model=ResponderSingleResponse)
async def advance_lifecycle(
    responder_id: str,
    payload: ResponderLifecycleAdvanceRequest,
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Advance responder through unified emergency journey (ASSIGNED -> EN_ROUTE -> RESOLVED)."""
    require_unit_access(user, responder_id)

    db = await get_database()
    mission = await mission_service.set_unit_status(
        db, responder_id, payload.target_status.value, actor=user.name, notes=payload.notes
    )
    await mission_service.announce(db, mission)
    return ResponderSingleResponse(data=mission.responder)


@router.post("/{responder_id}/location", response_model=ResponderSingleResponse)
async def update_responder_location(
    responder_id: str,
    payload: ResponderLocationUpdate,
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Update GPS coordinates for an active responder craft (Responder/Authority/System)."""
    require_unit_access(user, responder_id)

    db = await get_database()
    resp = await responder_service.update_responder_location(
        db, responder_id, payload.latitude, payload.longitude
    )
    if not resp:
        raise responder_not_found(responder_id)
    await mission_service.announce_if_nearby(db, resp)

    # Broadcast position update to map listeners
    await emit_responder_location_updated(resp)

    return ResponderSingleResponse(data=resp)
