"""Simulation REST API routes for Hackathon demo & real-time telemetry testing with RBAC.

Provides deterministic responder movement simulation that operates strictly through
the identical domain model, database mutations, and Socket.IO events as production GPS trackers.
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException

from app.auth.dependencies import require_authority, require_demo_mode
from app.auth.jwt_handler import AuthenticatedUser
from app.db import get_database
from app.errors import api_error
from app.models import (
    ResponderSingleResponse,
    SimulationStepRequest,
)
from app.realtime.socket_manager import (
    emit_responder_location_updated,
    emit_responder_status_changed,
)
from app.services import assignment_service, mission_service, responder_service
from app.services.mission_service import DispatchError

logger = logging.getLogger("salvus.simulation")

router = APIRouter(
    prefix="/api/simulation", tags=["simulation"], dependencies=[Depends(require_demo_mode)]
)


@router.post("/step", response_model=ResponderSingleResponse)
async def process_simulation_step(
    payload: SimulationStepRequest,
    user: AuthenticatedUser = Depends(require_authority),
):
    """Process a single real-time simulated telemetry step (Authority/System only)."""
    db = await get_database()

    responder = await responder_service.get_responder_by_id(db, payload.responder_id)
    if not responder:
        raise api_error(
            404, "RESPONDER_NOT_FOUND", f"No responder found with ID '{payload.responder_id}'."
        )

    # 1. Update location coordinates in DB
    updated_resp = await responder_service.update_responder_location(
        db, payload.responder_id, payload.latitude, payload.longitude
    )
    if not updated_resp:
        raise HTTPException(
            status_code=500,
            detail={"success": False, "error": {"message": "Location update failed"}},
        )

    await mission_service.announce_if_nearby(db, updated_resp)
    await emit_responder_location_updated(updated_resp)

    # 2. If a status progression is requested, advance the mission
    if payload.target_status and payload.target_status.value != updated_resp.status:
        try:
            mission = await mission_service.set_unit_status(
                db,
                payload.responder_id,
                payload.target_status.value,
                actor="simulation_engine",
                notes=f"Simulated telemetry checkpoint {payload.step_index}/{payload.total_steps}",
            )
            await mission_service.announce(db, mission)
            updated_resp = mission.responder
        except DispatchError as e:
            # The unit already reached a later state
            logger.warning("[Simulation] Lifecycle transition skipped: %s", e)

    return ResponderSingleResponse(data=updated_resp)


@router.post("/reset-fleet")
async def reset_simulation_fleet(
    user: AuthenticatedUser = Depends(require_authority),
):
    """Reset all responder positions and states to seed defaults (Authority/System only)."""
    db = await get_database()

    # Hand running missions back first, so no incident is left waiting for a unit that is gone
    for unit in await responder_service.get_all_responders(db):
        assignment = await assignment_service.get_active_assignment_for_responder(db, unit.id)
        if assignment:
            mission = await mission_service.advance(db, assignment.id, "CANCELLED", user.name)
            await mission_service.announce(db, mission)
    await db.execute("DELETE FROM responders")
    await db.commit()

    from app.db.seed import seed_database

    await seed_database(db)
    responders = await responder_service.get_all_responders(db)

    # Broadcast updated responder list
    for resp in responders:
        try:
            await emit_responder_status_changed(resp)
            await emit_responder_location_updated(resp)
        except Exception:
            pass

    return {"success": True, "message": "Fleet simulation reset complete", "count": len(responders)}
