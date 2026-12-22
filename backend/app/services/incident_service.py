"""Incident business-logic service.

All database operations and domain rules for incidents live here.
Controllers/routes call these functions — they never talk to the DB directly.
"""

from __future__ import annotations

import json
import logging
import uuid
from collections import defaultdict
from datetime import UTC, datetime, timedelta

import aiosqlite

from app.auth.access import can_view_incident
from app.auth.jwt_handler import AuthenticatedUser
from app.db import transaction
from app.models import (
    AITriageAssessment,
    IncidentAttachmentResponse,
    IncidentCreate,
    IncidentEventResponse,
    IncidentResponse,
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    ResponderCapability,
    ResponderResponse,
    TriageVerificationRequest,
)
from app.services.state_machine import is_terminal

logger = logging.getLogger("salvus.incidents")

# ---------------------------------------------------------------------------
# Ticket ID generation
# ---------------------------------------------------------------------------


async def _next_ticket_id(db: aiosqlite.Connection) -> str:
    """Next SV-XXXX number. Call inside a transaction, so no other report can take it first."""
    cursor = await db.execute(
        "SELECT MAX(CAST(SUBSTR(ticket_id, 4) AS INTEGER)) FROM incidents "
        "WHERE ticket_id LIKE 'SV-%'"
    )
    highest = (await cursor.fetchone())[0]
    return f"SV-{max(highest or 0, 1000) + 1}"


# ---------------------------------------------------------------------------
# Row → Pydantic converters & Triage Helpers
# ---------------------------------------------------------------------------


def _row_to_incident(
    row: aiosqlite.Row,
    events: list[dict] | None = None,
    ai_triage: AITriageAssessment | None = None,
    attachments: list[IncidentAttachmentResponse] | None = None,
) -> IncidentResponse:
    """Convert a database row to an IncidentResponse."""
    row_keys = row.keys() if hasattr(row, "keys") else []
    reporter_id = row["reporter_id"] if "reporter_id" in row_keys else None
    ai_state = row["ai_state"] if "ai_state" in row_keys else "NOT_STARTED"
    triage_hash = row["triage_hash"] if "triage_hash" in row_keys else None
    inc_id = row["id"]

    return IncidentResponse(
        id=inc_id,
        ticket_id=row["ticket_id"],
        type=row["type"],
        severity=row["severity"],
        description=row["description"],
        reporter_name=row["reporter_name"],
        reporter_phone=row["reporter_phone"],
        reporter_id=reporter_id,
        latitude=row["latitude"],
        longitude=row["longitude"],
        affected_count=row["affected_count"],
        is_sos=bool(row["is_sos"]),
        status=row["status"],
        ai_state=ai_state,
        triage_hash=triage_hash,
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        events=[IncidentEventResponse(**e) for e in (events or [])],
        attachments=attachments or [],
        ai_triage=ai_triage,
    )


async def _with_details(
    db: aiosqlite.Connection, rows: list[aiosqlite.Row]
) -> list[IncidentResponse]:
    """Add events, latest AI triage and photos, with one query each however long the list is."""
    ids = json.dumps([row["id"] for row in rows])
    in_list = "incident_id IN (SELECT value FROM json_each(?))"

    events: dict[str, list[dict]] = defaultdict(list)
    cursor = await db.execute(
        "SELECT id, incident_id, event_type, previous_status, new_status, actor, metadata, "
        f"created_at FROM incident_events WHERE {in_list} ORDER BY created_at",
        (ids,),
    )
    for event in await cursor.fetchall():
        events[event["incident_id"]].append(dict(event))

    cursor = await db.execute(
        f"SELECT incident_id, assessment FROM ai_triage_assessments WHERE {in_list} "
        "ORDER BY created_at",
        (ids,),
    )
    latest_triage = {r["incident_id"]: r["assessment"] for r in await cursor.fetchall()}

    photos: dict[str, list[IncidentAttachmentResponse]] = defaultdict(list)
    cursor = await db.execute(
        "SELECT id, incident_id, secure_url AS url, thumbnail_url, original_filename, mime_type, "
        "size_bytes, width, height, checksum, uploaded_at, uploaded_by, status "
        f"FROM incident_attachments WHERE {in_list} AND status = 'AVAILABLE' ORDER BY uploaded_at",
        (ids,),
    )
    for photo in await cursor.fetchall():
        photos[photo["incident_id"]].append(IncidentAttachmentResponse(**dict(photo)))

    return [
        _row_to_incident(
            row,
            events[row["id"]],
            _parse_triage(row["id"], latest_triage.get(row["id"])),
            photos[row["id"]],
        )
        for row in rows
    ]


def _parse_triage(incident_id: str, assessment: str | None) -> AITriageAssessment | None:
    if not assessment:
        return None
    try:
        return AITriageAssessment(**json.loads(assessment))
    except (ValueError, TypeError):
        logger.warning("Stored AI triage of incident %s is unreadable", incident_id)
        return None


# ---------------------------------------------------------------------------
# Public service functions
# ---------------------------------------------------------------------------


async def save_ai_triage_assessment(
    db: aiosqlite.Connection, incident_id: str, assessment: AITriageAssessment
) -> None:
    """Add an AI assessment to the audit table. The caller commits."""
    now = datetime.now(UTC).isoformat()
    triage_id = str(uuid.uuid4())

    await db.execute(
        """
        INSERT INTO ai_triage_assessments (
            id, incident_id, provider, model, assessment,
            confidence, review_status, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            triage_id,
            incident_id,
            assessment.provider,
            assessment.model,
            assessment.model_dump_json(),
            assessment.confidence,
            assessment.review_status,
            now,
        ),
    )


async def _find_active_sos(db: aiosqlite.Connection, reporter_id: str | None) -> str | None:
    """ID of this reporter's SOS that is still open, if any."""
    cursor = await db.execute(
        "SELECT id FROM incidents WHERE reporter_id = ? AND is_sos = 1 "
        "AND status NOT IN ('RESOLVED', 'CANCELLED') ORDER BY created_at DESC LIMIT 1",
        (reporter_id,),
    )
    row = await cursor.fetchone()
    return row["id"] if row else None


async def create_incident(
    db: aiosqlite.Connection,
    payload: IncidentCreate,
    reporter_id: str | None = None,
    idempotency_key: str | None = None,
) -> IncidentResponse:
    """Save a report. A retry, a double tap or a second SOS returns the existing incident."""
    key = idempotency_key or payload.idempotency_key
    async with transaction(db):
        incident_id = await _find_existing_report(db, payload, reporter_id, key)
        if incident_id is None:
            incident_id = await _insert_incident(db, payload, reporter_id)
        if key:
            await db.execute(
                "INSERT OR REPLACE INTO idempotency_keys "
                "(key, resource_type, resource_id, created_at) VALUES (?, 'incident', ?, ?)",
                (key, incident_id, datetime.now(UTC).isoformat()),
            )
    return await get_incident_by_id(db, incident_id)


async def _find_existing_report(
    db: aiosqlite.Connection, payload: IncidentCreate, reporter_id: str | None, key: str | None
) -> str | None:
    """ID of the incident that this report repeats, if any."""
    if key:
        cursor = await db.execute(
            "SELECT i.id FROM idempotency_keys k JOIN incidents i ON i.id = k.resource_id "
            "WHERE k.key = ? AND k.resource_type = 'incident'",
            (key,),
        )
        row = await cursor.fetchone()
        if row:
            return row["id"]

    # One active SOS per reporter: pressing the button again returns the same emergency.
    # Phone numbers are not used to match, because anyone can type someone else's.
    if payload.is_sos:
        active_sos_id = await _find_active_sos(db, reporter_id)
        if active_sos_id:
            return active_sos_id

    # The same person sending the same report twice within seconds is a double tap
    cursor = await db.execute(
        """
        SELECT id FROM incidents
        WHERE reporter_id = ? AND type = ? AND description = ?
          AND latitude = ? AND longitude = ? AND created_at >= ?
        LIMIT 1
        """,
        (
            reporter_id,
            payload.type.value,
            payload.description,
            payload.latitude,
            payload.longitude,
            (datetime.now(UTC) - timedelta(seconds=5)).isoformat(),
        ),
    )
    row = await cursor.fetchone()
    return row["id"] if row else None


async def _insert_incident(
    db: aiosqlite.Connection, payload: IncidentCreate, reporter_id: str | None
) -> str:
    incident_id = str(uuid.uuid4())
    now = datetime.now(UTC).isoformat()
    await db.execute(
        """
        INSERT INTO incidents (id, ticket_id, type, severity, description,
            reporter_name, reporter_phone, reporter_id, latitude, longitude,
            affected_count, is_sos, status, ai_state, triage_hash, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            incident_id,
            await _next_ticket_id(db),
            payload.type.value,
            payload.severity.value,
            payload.description,
            payload.reporter_name,
            payload.reporter_phone,
            reporter_id,
            payload.latitude,
            payload.longitude,
            payload.affected_count,
            int(payload.is_sos),
            IncidentStatus.NEW.value,
            "PROCESSING",
            None,
            now,
            now,
        ),
    )
    await db.execute(
        """
        INSERT INTO incident_events (id, incident_id, event_type,
            previous_status, new_status, actor, created_at)
        VALUES (?, ?, 'CREATED', NULL, ?, 'citizen', ?)
        """,
        (str(uuid.uuid4()), incident_id, IncidentStatus.NEW.value, now),
    )
    return incident_id


async def find_incidents(
    db: aiosqlite.Connection,
    where: str = "1",
    params: tuple = (),
    limit: int | None = None,
    offset: int = 0,
) -> tuple[list[IncidentResponse], int]:
    """One page of matching incidents, newest first, and how many match in all.

    `where` is SQL written in this code base; user input only ever goes into `params`.
    """
    cursor = await db.execute(f"SELECT COUNT(*) FROM incidents WHERE {where}", params)
    total = (await cursor.fetchone())[0]
    cursor = await db.execute(
        f"SELECT * FROM incidents WHERE {where} ORDER BY created_at DESC LIMIT ? OFFSET ?",
        (*params, -1 if limit is None else limit, offset),
    )
    return await _with_details(db, await cursor.fetchall()), total


async def get_all_incidents(db: aiosqlite.Connection) -> list[IncidentResponse]:
    """Every incident, newest first."""
    return (await find_incidents(db))[0]


async def get_active_incidents(db: aiosqlite.Connection) -> list[IncidentResponse]:
    return (await find_incidents(db, "status NOT IN ('RESOLVED', 'CANCELLED')"))[0]


async def get_incident_by_id(db: aiosqlite.Connection, incident_id: str) -> IncidentResponse | None:
    """One incident with its event timeline, latest AI triage and photos."""
    found, _ = await find_incidents(db, "id = ?", (incident_id,))
    return found[0] if found else None


async def verify_incident_triage(
    db: aiosqlite.Connection,
    incident_id: str,
    payload: TriageVerificationRequest,
) -> IncidentResponse | None:
    """Human-in-the-loop verification of AI Triage assessment.

    Atomically updates review status, applies operator overrides, updates incident severity/type,
    transitions status to VERIFIED, and logs an auditable TRIAGE_VERIFIED event.
    """
    async with transaction(db):
        return await _apply_verification(db, incident_id, payload)


async def _apply_verification(
    db: aiosqlite.Connection, incident_id: str, payload: TriageVerificationRequest
) -> IncidentResponse | None:
    incident = await get_incident_by_id(db, incident_id)
    if not incident:
        return None

    if incident.status in ("RESOLVED", "CANCELLED"):
        raise ValueError(
            f"Cannot verify triage for terminal incident #{incident.ticket_id} ({incident.status})"
        )

    now = datetime.now(UTC).isoformat()
    is_adjusted = bool(
        payload.adjusted_severity or payload.adjusted_type or payload.adjusted_capability
    )
    review_status = "ADJUSTED" if is_adjusted else "VERIFIED"

    # 1. Update incident severity/type if adjusted by operator
    new_severity = (
        payload.adjusted_severity.value if payload.adjusted_severity else incident.severity
    )
    new_type = payload.adjusted_type.value if payload.adjusted_type else incident.type

    # Transition state to VERIFIED (if not already verified or beyond)
    target_status = incident.status
    if incident.status in (IncidentStatus.NEW.value, IncidentStatus.TRIAGE_PENDING.value):
        target_status = IncidentStatus.VERIFIED.value

    adjustments_dict = {
        "adjusted_severity": payload.adjusted_severity.value if payload.adjusted_severity else None,
        "adjusted_type": payload.adjusted_type.value if payload.adjusted_type else None,
        "adjusted_capability": (
            payload.adjusted_capability.value if payload.adjusted_capability else None
        ),
        "notes": payload.reviewer_notes,
    }

    # Fetch latest triage assessment for idempotency check & update
    cursor = await db.execute(
        """
        SELECT id, assessment, review_status, operator_adjustments FROM ai_triage_assessments
        WHERE incident_id = ?
        ORDER BY created_at DESC
        LIMIT 1
        """,
        (incident_id,),
    )
    existing_triage = await cursor.fetchone()

    # Idempotent no-op: operator clicking VERIFY multiple times with identical parameters
    if existing_triage:
        try:
            curr_adj = json.loads(existing_triage["operator_adjustments"] or "{}")
            if (
                existing_triage["review_status"] == review_status
                and curr_adj == adjustments_dict
                and incident.severity == new_severity
                and incident.type == new_type
                and incident.status == target_status
            ):
                return incident
        except ValueError:
            logger.warning("Stored adjustments of incident %s are unreadable", incident_id)

    await db.execute(
        """
        UPDATE incidents
        SET severity = ?, type = ?, status = ?, updated_at = ?
        WHERE id = ?
        """,
        (new_severity, new_type, target_status, now, incident_id),
    )

    if existing_triage:
        triage_id = existing_triage["id"]
        try:
            triage_data = json.loads(existing_triage["assessment"])
            triage_data["review_status"] = review_status
            if payload.adjusted_severity:
                triage_data["severity"] = payload.adjusted_severity.value
            if payload.adjusted_type:
                triage_data["incident_type"] = payload.adjusted_type.value
            if payload.adjusted_capability:
                triage_data["recommended_capability"] = payload.adjusted_capability.value

            updated_assessment_json = json.dumps(triage_data)
        except (ValueError, TypeError):
            logger.warning("Stored AI triage of incident %s is unreadable", incident_id)
            updated_assessment_json = existing_triage["assessment"]

        await db.execute(
            """
            UPDATE ai_triage_assessments
            SET review_status = ?, operator_adjustments = ?, operator_id = ?,
                reviewed_at = ?, assessment = ?
            WHERE id = ?
            """,
            (
                review_status,
                json.dumps(adjustments_dict),
                payload.actor,
                now,
                updated_assessment_json,
                triage_id,
            ),
        )
    else:
        # If no prior triage assessment existed, create one
        triage_id = str(uuid.uuid4())
        notes_txt = payload.reviewer_notes or "Standard operational verification"
        sev_lvl = 4 if new_severity == "CRITICAL" else 3 if new_severity == "HIGH" else 2
        default_assessment = AITriageAssessment(
            incident_type=IncidentType(new_type),
            severity=IncidentSeverity(new_severity),
            severity_level=sev_lvl,
            confidence=1.0,
            hazard_type=f"Verified {new_type.title()} Incident",
            affected_people=incident.affected_count,
            key_signals=["Verified by human operator"],
            recommended_capability=(
                payload.adjusted_capability or ResponderCapability.FLOOD_BOAT
                if new_type == "flood"
                else ResponderCapability.AMBULANCE
            ),
            priority_reasoning=f"Operator verified emergency status: {notes_txt}",
            uncertainty_flags=[],
            provider="human-operator",
            model="human-in-the-loop",
            evaluated_at=now,
            needs_review=False,
            review_status=review_status,
        )
        await db.execute(
            """
            INSERT INTO ai_triage_assessments (
                id, incident_id, provider, model, assessment,
                confidence, review_status, operator_adjustments, operator_id,
                created_at, reviewed_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                triage_id,
                incident_id,
                "human-operator",
                "human-in-the-loop",
                default_assessment.model_dump_json(),
                1.0,
                review_status,
                json.dumps(adjustments_dict),
                payload.actor,
                now,
                now,
            ),
        )

    # 3. Log an auditable TRIAGE_VERIFIED event
    event_id = str(uuid.uuid4())
    await db.execute(
        """
        INSERT INTO incident_events (id, incident_id, event_type,
            previous_status, new_status, actor, metadata, created_at)
        VALUES (?, ?, 'TRIAGE_VERIFIED', ?, ?, ?, ?, ?)
        """,
        (
            event_id,
            incident_id,
            incident.status,
            target_status,
            payload.actor,
            json.dumps(
                {
                    "review_status": review_status,
                    "notes": payload.reviewer_notes,
                    "adjustments": adjustments_dict,
                }
            ),
            now,
        ),
    )

    return await get_incident_by_id(db, incident_id)


async def reset_demo_database(db: aiosqlite.Connection) -> None:
    """Clear all incidents, events, triage assessments and re-seed default demo scenarios."""
    async with transaction(db):
        for table in (
            "assignments",
            "incident_events",
            "ai_triage_assessments",
            "idempotency_keys",
            "incidents",
        ):
            await db.execute(f"DELETE FROM {table}")
        # Their missions are gone, so units go back to standby
        await db.execute(
            "UPDATE responders SET assigned_incident_id = NULL, "
            "status = CASE status WHEN 'OFFLINE' THEN 'OFFLINE' ELSE 'AVAILABLE' END"
        )

    from app.db.seed import seed_database

    await seed_database(db)


async def get_active_incident_for_user(
    db: aiosqlite.Connection,
    user: AuthenticatedUser | None = None,
    incident_id: str | None = None,
) -> tuple[IncidentResponse | None, ResponderResponse | None, bool]:
    """Find the caller's open SOS as (incident, responder, is_terminal).

    An ordinary report is not an emergency: it must never take the place of an SOS.

    `incident_id` is only a hint: it is ignored unless the caller may see that incident.
    """
    from app.services.assignment_service import get_active_assignment_for_incident
    from app.services.responder_service import get_responder_by_id

    if user is None:
        return (None, None, False)

    hinted = await get_incident_by_id(db, incident_id) if incident_id else None
    if hinted and not await can_view_incident(db, user, hinted):
        hinted = None

    incident = hinted
    if incident is None:
        cursor = await db.execute(
            """
            SELECT id FROM incidents
            WHERE is_sos = 1
                AND ((reporter_id = ? AND status NOT IN ('RESOLVED', 'CANCELLED')) OR id = ?)
            ORDER BY status IN ('RESOLVED', 'CANCELLED'), created_at DESC LIMIT 1
            """,
            (user.user_id, user.scoped_incident_id),
        )
        row = await cursor.fetchone()
        incident = await get_incident_by_id(db, row["id"]) if row else None

    if incident is None:
        return (None, None, False)
    if is_terminal(incident.status):
        return (incident, None, True)

    assignment = await get_active_assignment_for_incident(db, incident.id)
    responder = await get_responder_by_id(db, assignment.responder_id) if assignment else None
    return (incident, responder, False)
