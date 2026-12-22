"""Assignment REST API routes with cryptographic authentication, RBAC, and ownership validation.

Endpoints:
    POST   /api/assignments                         — Create responder assignment (Authority)
    GET    /api/assignments                         — List all assignments with optional filters
    GET    /api/assignments/{id}                    — Get single assignment details
    PATCH  /api/assignments/{id}/status             — Transition status along lifecycle (RBAC)
    GET    /api/incidents/{incident_id}/assignments — Get all assignments for an incident
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from app.auth.access import require_incident_access, require_unit_access
from app.auth.dependencies import (
    get_current_user,
    require_authority,
    require_responder,
)
from app.auth.jwt_handler import AuthenticatedUser
from app.db import get_database
from app.errors import api_error, incident_not_found
from app.models import (
    AssignmentCreate,
    AssignmentListResponse,
    AssignmentSingleResponse,
    AssignmentStatus,
    AssignmentStatusUpdate,
)
from app.services import assignment_service, incident_service, mission_service

router = APIRouter(tags=["assignments"])


@router.post("/api/assignments", status_code=201, response_model=AssignmentSingleResponse)
async def create_assignment(
    payload: AssignmentCreate,
    user: AuthenticatedUser = Depends(require_authority),
):
    """Authoritatively dispatch and link a responder to an active incident (Authority only)."""
    if payload.status not in (AssignmentStatus.PROPOSED, AssignmentStatus.ASSIGNED):
        raise api_error(
            400, "INVALID_ASSIGNMENT", "A new assignment is either PROPOSED or ASSIGNED."
        )
    db = await get_database()
    mission = await mission_service.dispatch(
        db,
        payload.incident_id,
        payload.responder_id,
        actor=user.name,
        proposed=payload.status == AssignmentStatus.PROPOSED,
        score=payload.score,
        score_breakdown=payload.score_breakdown,
        reason=payload.assignment_reason,
    )
    await mission_service.announce(db, mission)
    return AssignmentSingleResponse(data=mission.assignment)


@router.get("/api/assignments", response_model=AssignmentListResponse)
async def list_assignments(
    incident_id: str | None = Query(None, description="Filter by incident ID"),
    responder_id: str | None = Query(None, description="Filter by responder ID"),
    status_filter: str | None = Query(
        None, alias="status", description="Filter by assignment status"
    ),
    user: AuthenticatedUser = Depends(require_responder),
):
    """List assignments with optional filtering. Responders only see those of their own unit."""
    if not user.is_authority:
        responder_id = user.scoped_responder_id or ""
    db = await get_database()
    assignments = await assignment_service.list_assignments(
        db, incident_id=incident_id, responder_id=responder_id, status=status_filter
    )
    return AssignmentListResponse(data=assignments, count=len(assignments))


@router.get("/api/assignments/{assignment_id}", response_model=AssignmentSingleResponse)
async def get_assignment(
    assignment_id: str,
    user: AuthenticatedUser = Depends(require_responder),
):
    """Get single assignment by its ID."""
    db = await get_database()
    assignment = await assignment_service.get_assignment_by_id(db, assignment_id)
    if not assignment:
        raise api_error(
            404, "ASSIGNMENT_NOT_FOUND", f"No assignment found with ID '{assignment_id}'."
        )
    require_unit_access(user, assignment.responder_id)
    return AssignmentSingleResponse(data=assignment)


@router.get(
    "/api/incidents/{incident_id}/assignments",
    response_model=AssignmentListResponse,
)
async def get_incident_assignments(
    incident_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Get all assignments associated with an incident."""
    db = await get_database()
    # Verify incident exists
    incident = await incident_service.get_incident_by_id(db, incident_id)
    if not incident:
        raise incident_not_found(incident_id)
    await require_incident_access(db, user, incident)

    assignments = await assignment_service.get_assignments_for_incident(db, incident_id)
    return AssignmentListResponse(data=assignments, count=len(assignments))


@router.patch("/api/assignments/{assignment_id}/status", response_model=AssignmentSingleResponse)
async def update_assignment_status(
    assignment_id: str,
    payload: AssignmentStatusUpdate,
    user: AuthenticatedUser = Depends(require_responder),
):
    """Advance an assignment through its controlled lifecycle with verified RBAC."""
    db = await get_database()

    current = await assignment_service.get_assignment_by_id(db, assignment_id)
    if not current:
        raise api_error(
            404, "ASSIGNMENT_NOT_FOUND", f"No assignment found with ID '{assignment_id}'."
        )
    require_unit_access(user, current.responder_id)

    mission = await mission_service.advance(
        db, assignment_id, payload.status.value, actor=user.name, notes=payload.notes
    )
    await mission_service.announce(db, mission)
    return AssignmentSingleResponse(data=mission.assignment)
