"""Assignment lookups. Changes go through mission_service."""

from __future__ import annotations

import json
import logging

import aiosqlite

from app.models import AssignmentResponse, AssignmentScoreBreakdown
from app.services.state_machine import ACTIVE_ASSIGNMENT_STATUSES

logger = logging.getLogger("salvus.assignments")


def _row_to_assignment(row: aiosqlite.Row) -> AssignmentResponse:
    """Convert an aiosqlite Row to AssignmentResponse model."""
    breakdown = None
    if row["score_breakdown"]:
        try:
            breakdown_data = json.loads(row["score_breakdown"])
            breakdown = AssignmentScoreBreakdown(**breakdown_data)
        except (ValueError, TypeError, AttributeError):
            logger.warning("Stored score of assignment %s is unreadable", row["id"])
            breakdown = None

    row_keys = row.keys() if hasattr(row, "keys") else []
    nearby_at = row["nearby_at"] if "nearby_at" in row_keys else None
    accepted_at = row["accepted_at"] if "accepted_at" in row_keys else None

    return AssignmentResponse(
        id=row["id"],
        incident_id=row["incident_id"],
        responder_id=row["responder_id"],
        status=row["status"],
        assigned_by=row["assigned_by"],
        assigned_at=row["assigned_at"],
        accepted_at=accepted_at,
        started_at=row["started_at"],
        nearby_at=nearby_at,
        arrived_at=row["arrived_at"],
        completed_at=row["completed_at"],
        cancelled_at=row["cancelled_at"],
        score=row["score"],
        score_breakdown=breakdown,
        assignment_reason=row["assignment_reason"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


async def get_assignment_by_id(
    db: aiosqlite.Connection, assignment_id: str
) -> AssignmentResponse | None:
    """Fetch single assignment by ID."""
    cursor = await db.execute("SELECT * FROM assignments WHERE id = ?", (assignment_id,))
    row = await cursor.fetchone()
    if not row:
        return None
    return _row_to_assignment(row)


async def get_assignments_for_incident(
    db: aiosqlite.Connection, incident_id: str
) -> list[AssignmentResponse]:
    """Fetch all assignments associated with an incident, newest first."""
    cursor = await db.execute(
        "SELECT * FROM assignments WHERE incident_id = ? ORDER BY created_at DESC",
        (incident_id,),
    )
    rows = await cursor.fetchall()
    return [_row_to_assignment(r) for r in rows]


async def get_assignments_for_responder(
    db: aiosqlite.Connection, responder_id: str
) -> list[AssignmentResponse]:
    """Fetch all assignments associated with a responder, newest first."""
    cursor = await db.execute(
        "SELECT * FROM assignments WHERE responder_id = ? ORDER BY created_at DESC",
        (responder_id,),
    )
    rows = await cursor.fetchall()
    return [_row_to_assignment(r) for r in rows]


async def get_active_assignment_for_responder(
    db: aiosqlite.Connection, responder_id: str
) -> AssignmentResponse | None:
    """Fetch active assignment for a responder if one exists."""
    active_statuses = tuple(s.value for s in ACTIVE_ASSIGNMENT_STATUSES)
    placeholders = ",".join("?" for _ in active_statuses)
    query = f"""
        SELECT * FROM assignments
        WHERE responder_id = ? AND status IN ({placeholders})
        LIMIT 1
    """
    cursor = await db.execute(query, (responder_id, *active_statuses))
    row = await cursor.fetchone()
    if not row:
        return None
    return _row_to_assignment(row)


async def get_active_assignment_for_incident(
    db: aiosqlite.Connection, incident_id: str
) -> AssignmentResponse | None:
    """Fetch active assignment for an incident if one exists."""
    active_statuses = tuple(s.value for s in ACTIVE_ASSIGNMENT_STATUSES)
    placeholders = ",".join("?" for _ in active_statuses)
    query = f"""
        SELECT * FROM assignments
        WHERE incident_id = ? AND status IN ({placeholders})
        LIMIT 1
    """
    cursor = await db.execute(query, (incident_id, *active_statuses))
    row = await cursor.fetchone()
    if not row:
        return None
    return _row_to_assignment(row)


async def list_assignments(
    db: aiosqlite.Connection,
    incident_id: str | None = None,
    responder_id: str | None = None,
    status: str | None = None,
) -> list[AssignmentResponse]:
    """List assignments with optional filtering by incident, responder, or status."""
    conditions: list[str] = []
    params: list[str] = []

    if incident_id:
        conditions.append("incident_id = ?")
        params.append(incident_id)
    if responder_id:
        conditions.append("responder_id = ?")
        params.append(responder_id)
    if status:
        conditions.append("status = ?")
        params.append(status)

    where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    query = f"SELECT * FROM assignments {where_clause} ORDER BY created_at DESC"

    cursor = await db.execute(query, tuple(params))
    rows = await cursor.fetchall()
    return [_row_to_assignment(r) for r in rows]
