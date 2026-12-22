"""Response units: fleet setup, lookups, GPS position and ranked candidates.

Mission changes go through mission_service.
"""

from __future__ import annotations

import logging
import uuid
from datetime import UTC, datetime

import aiosqlite

from app.db import transaction
from app.models import (
    CandidateResponderResponse,
    ResponderCreate,
    ResponderResponse,
    ResponderUpdate,
)
from app.services.allocation_engine import rank_and_explain_candidates
from app.services.incident_service import get_incident_by_id
from app.services.routing_service import get_route

logger = logging.getLogger("salvus.responders")


def _row_to_responder(row: aiosqlite.Row) -> ResponderResponse:
    """Convert an aiosqlite Row to ResponderResponse model."""
    return ResponderResponse(
        id=row["id"],
        unit_name=row["unit_name"],
        team_lead=row["team_lead"],
        vehicle_type=row["vehicle_type"],
        capability=row["capability"],
        status=row["status"],
        latitude=row["latitude"],
        longitude=row["longitude"],
        radio_channel=row["radio_channel"],
        max_capacity=row["max_capacity"],
        current_load=row["current_load"],
        assigned_incident_id=row["assigned_incident_id"],
        last_seen=row["last_seen"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


async def get_all_responders(db: aiosqlite.Connection) -> list[ResponderResponse]:
    """Fetch all active responders from database."""
    cursor = await db.execute("SELECT * FROM responders ORDER BY unit_name ASC")
    rows = await cursor.fetchall()
    return [_row_to_responder(r) for r in rows]


async def get_responder_by_id(
    db: aiosqlite.Connection, responder_id: str
) -> ResponderResponse | None:
    """Fetch single responder unit by ID."""
    cursor = await db.execute("SELECT * FROM responders WHERE id = ?", (responder_id,))
    row = await cursor.fetchone()
    if not row:
        return None
    return _row_to_responder(row)


class UnitNameTakenError(Exception):
    """Another unit already has this name."""


async def _require_free_name(db: aiosqlite.Connection, name: str, own_id: str) -> None:
    cursor = await db.execute(
        "SELECT 1 FROM responders WHERE unit_name = ? COLLATE NOCASE AND id != ?", (name, own_id)
    )
    if await cursor.fetchone():
        raise UnitNameTakenError(name)


async def create_responder(db: aiosqlite.Connection, unit: ResponderCreate) -> ResponderResponse:
    """Add a unit to the fleet, ready to be sent."""
    now = datetime.now(UTC).isoformat()
    unit_id = str(uuid.uuid4())
    values = {
        "id": unit_id,
        **unit.model_dump(mode="json"),
        "last_seen": now,
        "created_at": now,
        "updated_at": now,
    }
    async with transaction(db):
        await _require_free_name(db, unit.unit_name, unit_id)
        await db.execute(
            f"INSERT INTO responders ({', '.join(values)}) VALUES (:{', :'.join(values)})", values
        )
    return await get_responder_by_id(db, unit_id)


async def update_responder(
    db: aiosqlite.Connection, responder_id: str, changes: ResponderUpdate
) -> ResponderResponse | None:
    """Correct a unit's details. Fields left out stay as they are."""
    values = changes.model_dump(mode="json", exclude_none=True)
    values["updated_at"] = datetime.now(UTC).isoformat()
    async with transaction(db):
        if changes.unit_name:
            await _require_free_name(db, changes.unit_name, responder_id)
        await db.execute(
            f"UPDATE responders SET {', '.join(f'{c} = :{c}' for c in values)} WHERE id = :id",
            {**values, "id": responder_id},
        )
    return await get_responder_by_id(db, responder_id)


async def update_responder_location(
    db: aiosqlite.Connection,
    responder_id: str,
    latitude: float,
    longitude: float,
) -> ResponderResponse | None:
    """Update real-time GPS telemetry of a response unit."""
    cursor = await db.execute("SELECT * FROM responders WHERE id = ?", (responder_id,))
    row = await cursor.fetchone()
    if not row:
        return None

    now = datetime.now(UTC).isoformat()
    await db.execute(
        """
        UPDATE responders
        SET latitude = ?, longitude = ?, last_seen = ?, updated_at = ?
        WHERE id = ?
        """,
        (latitude, longitude, now, now, responder_id),
    )
    await db.commit()

    return await get_responder_by_id(db, responder_id)


async def get_candidate_responders_for_incident(
    db: aiosqlite.Connection,
    incident_id: str,
    include_routes: bool = True,
    required_capability: str | None = None,
) -> list[CandidateResponderResponse]:
    """Retrieve ranked candidate responders for an active emergency incident with

    deterministic scoring, explanations, and OSRM/fallback routing vectors.
    """
    incident = await get_incident_by_id(db, incident_id)
    if not incident:
        return []

    responders = await get_all_responders(db)
    if not responders:
        return []

    candidates = rank_and_explain_candidates(
        incident, responders, required_capability=required_capability
    )

    # If requested, enrich top candidates (up to top 4) with real OSRM route geometry
    if include_routes and candidates:
        for cand in candidates[:4]:
            try:
                profile = "boat" if cand.capability == "FLOOD_BOAT" else "driving"
                route_res = await get_route(
                    origin_lat=cand.latitude,
                    origin_lon=cand.longitude,
                    dest_lat=incident.latitude,
                    dest_lon=incident.longitude,
                    profile=profile,
                )
                cand.distance_km = route_res.distance_km
                cand.eta_minutes = route_res.duration_minutes
                cand.eta_formatted = route_res.eta_formatted
                cand.route_geometry = route_res.coordinates
                cand.route_status = route_res.status.value
            except Exception as e:
                logger.warning(
                    f"[ResponderService] Route enrichment skipped for {cand.unit_name}: {e}"
                )

    return candidates
