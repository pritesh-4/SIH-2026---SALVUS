"""Responder fleet domain service.

Manages active rescue units, availability states, real-time GPS coordinates,
explainable candidate allocation, and synchronized lifecycle assignments.
"""

from __future__ import annotations

import json
import logging
import uuid
from datetime import UTC, datetime

import aiosqlite

from app.models import (
    CandidateResponderResponse,
    IncidentResponse,
    ResponderResponse,
)
from app.services.allocation_engine import rank_and_explain_candidates
from app.services.incident_service import get_incident_by_id
from app.services.routing_service import get_route, haversine_distance_km
from app.services.state_machine import validate_responder_transition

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


async def update_responder_status(
    db: aiosqlite.Connection,
    responder_id: str,
    status: str | None = None,
    assigned_incident_id: str | None = None,
) -> ResponderResponse | None:
    """Update responder operational status or incident assignment."""
    cursor = await db.execute("SELECT * FROM responders WHERE id = ?", (responder_id,))
    row = await cursor.fetchone()
    if not row:
        return None

    now = datetime.now(UTC).isoformat()
    new_status = status or row["status"]
    new_incident_id = (
        assigned_incident_id if assigned_incident_id is not None else row["assigned_incident_id"]
    )

    await db.execute(
        """
        UPDATE responders
        SET status = ?, assigned_incident_id = ?, updated_at = ?
        WHERE id = ?
        """,
        (new_status, new_incident_id, now, responder_id),
    )
    await db.commit()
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

    # Intelligent proximity policy check:
    # High-frequency GPS updates do NOT trigger notification spam.
    # ONLY when an EN_ROUTE/ASSIGNED unit enters the nearby zone (<500m) for an active incident,
    # emit the RESPONDER_NEARBY notification ONCE (dedup_key guarantees at-most-once).
    assigned_inc_id = row["assigned_incident_id"]
    responder_status = row["status"]

    if assigned_inc_id and responder_status in ("EN_ROUTE", "ASSIGNED"):
        try:
            from app.auth.jwt_handler import UserRole
            from app.models.notification import NotificationPriority, NotificationType
            from app.services import notification_service
            from app.services.incident_service import get_incident_by_id
            from app.services.routing_service import haversine_distance_km

            incident = await get_incident_by_id(db, assigned_inc_id)
            if incident and incident.reporter_id and incident.status in ("EN_ROUTE", "ASSIGNED"):
                dist_km = haversine_distance_km(
                    latitude, longitude, incident.latitude, incident.longitude
                )
                if dist_km <= 0.5:  # 500 meter proximity threshold
                    await notification_service.create_notification(
                        db=db,
                        recipient_id=incident.reporter_id,
                        recipient_role=UserRole.CITIZEN,
                        type=NotificationType.RESPONDER_NEARBY,
                        priority=NotificationPriority.URGENT,
                        title="Rescue Team Nearby",
                        message=(
                            f"Rescue unit {row['unit_name']} is approaching your "
                            "immediate vicinity (<500m). Signal with flashlight or sound."
                        ),
                        incident_id=incident.id,
                        dedup_key=f"incident:{incident.id}:state:NEARBY",
                        metadata={
                            "ticket_id": incident.ticket_id,
                            "unit_name": row["unit_name"],
                            "status": "NEARBY",
                            "distance_km": round(dist_km, 3),
                        },
                    )
        except Exception:
            pass

    return await get_responder_by_id(db, responder_id)


async def assign_responder_to_incident(
    db: aiosqlite.Connection,
    responder_id: str,
    incident_id: str,
    status: str = "ASSIGNED",
    actor: str = "authority",
) -> tuple[ResponderResponse, IncidentResponse] | None:
    """Authoritatively and atomically assign a responder unit to an active incident."""
    responder = await get_responder_by_id(db, responder_id)
    if not responder:
        return None

    incident = await get_incident_by_id(db, incident_id)
    if not incident:
        return None

    # Check terminal incident state guard
    if incident.status in ("RESOLVED", "CANCELLED"):
        raise ValueError(
            f"Cannot assign responder to incident #{incident.ticket_id} "
            f"with terminal status '{incident.status}'."
        )

    # Check responder availability guards
    if responder.status == "OFFLINE":
        raise ValueError(
            f"Responder unit '{responder.unit_name}' is currently OFFLINE and cannot be dispatched."
        )

    # Check existing active assignment constraint with idempotency support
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
    if active_assign:
        if active_assign["responder_id"] == responder_id:
            # Idempotent double dispatch to same responder
            return responder, incident
        raise ValueError(
            f"Incident #{incident.ticket_id} already has an active assignment to another unit."
        )

    if (
        responder.assigned_incident_id
        and responder.assigned_incident_id != incident_id
        and responder.status in ("ASSIGNED", "ON_SCENE", "EN_ROUTE", "NEARBY")
    ):
        raise ValueError(
            f"Responder unit '{responder.unit_name}' is already "
            "actively assigned to another mission."
        )

    if responder.assigned_incident_id == incident_id and responder.status in (
        "ASSIGNED",
        "EN_ROUTE",
        "NEARBY",
        "ON_SCENE",
    ):
        return responder, incident

    now = datetime.now(UTC).isoformat()
    assignment_id = str(uuid.uuid4())

    try:
        # 1. Insert/Sync assignment record in assignments table
        await db.execute(
            """
            INSERT INTO assignments (
                id, incident_id, responder_id, status, assigned_by,
                assigned_at, accepted_at, started_at, nearby_at,
                arrived_at, completed_at, cancelled_at,
                score, score_breakdown, assignment_reason, created_at, updated_at
            )
            VALUES (?, ?, ?, 'ASSIGNED', ?, ?, ?,
                    NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?)
            """,
            (assignment_id, incident_id, responder_id, actor, now, now, now, now),
        )

        # 2. Update responder record
        await db.execute(
            """
            UPDATE responders
            SET status = ?, assigned_incident_id = ?, updated_at = ?
            WHERE id = ?
            """,
            (status, incident_id, now, responder_id),
        )

        # 3. Update incident record lifecycle
        previous_inc_status = incident.status
        new_inc_status = "ASSIGNED"
        await db.execute(
            """
            UPDATE incidents
            SET status = 'ASSIGNED', updated_at = ?
            WHERE id = ?
            """,
            (now, incident_id),
        )

        # 4. Add audit event to incident timeline
        event_id = str(uuid.uuid4())
        event_metadata = json.dumps(
            {
                "assignment_id": assignment_id,
                "responder_id": responder.id,
                "unit_name": responder.unit_name,
                "team_lead": responder.team_lead,
                "capability": responder.capability,
                "vehicle_type": responder.vehicle_type,
                "radio_channel": responder.radio_channel,
                "distance_km": haversine_distance_km(
                    incident.latitude, incident.longitude, responder.latitude, responder.longitude
                ),
            }
        )
        await db.execute(
            """
            INSERT INTO incident_events (id, incident_id, event_type, previous_status,
                new_status, actor, metadata, created_at)
            VALUES (?, ?, 'assignment.created', ?, ?, ?, ?, ?)
            """,
            (
                event_id,
                incident_id,
                previous_inc_status,
                new_inc_status,
                actor,
                event_metadata,
                now,
            ),
        )

        await db.commit()
    except aiosqlite.IntegrityError:
        await db.rollback()
        # Handle concurrent collision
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
        if active_assign and active_assign["responder_id"] == responder_id:
            updated_responder = await get_responder_by_id(db, responder_id)
            updated_incident = await get_incident_by_id(db, incident_id)
            return updated_responder, updated_incident
        raise

    updated_responder = await get_responder_by_id(db, responder_id)
    updated_incident = await get_incident_by_id(db, incident_id)
    if not updated_responder or not updated_incident:
        return None

    return updated_responder, updated_incident


async def reassign_responder_to_incident(
    db: aiosqlite.Connection,
    new_responder_id: str,
    incident_id: str,
    reason: str = "Operational reassignment due to updated transit and capability assessment",
    actor: str = "authority",
) -> tuple[ResponderResponse, IncidentResponse, ResponderResponse | None] | None:
    """Authoritatively and atomically reassign an incident to a new responder unit."""
    new_responder = await get_responder_by_id(db, new_responder_id)
    if not new_responder:
        return None

    incident = await get_incident_by_id(db, incident_id)
    if not incident:
        return None

    # Check terminal incident state guard
    if incident.status in ("RESOLVED", "CANCELLED"):
        raise ValueError(
            f"Cannot reassign incident #{incident.ticket_id} "
            f"with terminal status '{incident.status}'."
        )

    # Check new responder availability guards
    if new_responder.status == "OFFLINE":
        raise ValueError(
            f"Target responder '{new_responder.unit_name}' is OFFLINE and cannot be dispatched."
        )

    # If already assigned to another incident
    if (
        new_responder.assigned_incident_id
        and new_responder.assigned_incident_id != incident_id
        and new_responder.status in ("ASSIGNED", "ON_SCENE", "EN_ROUTE", "NEARBY")
    ):
        raise ValueError(
            f"Target responder '{new_responder.unit_name}' is already assigned "
            "to another active mission."
        )

    # Find existing active assignment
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
    previous_responder = None
    if active_assign:
        prev_resp_id = active_assign["responder_id"]
        if prev_resp_id == new_responder_id:
            # Reassigning to the same responder is an idempotent no-op
            return new_responder, incident, None
        previous_responder = await get_responder_by_id(db, prev_resp_id)

    now = datetime.now(UTC).isoformat()
    new_assignment_id = str(uuid.uuid4())

    try:
        # 1. Cancel previous assignment and release previous responder back to AVAILABLE
        if active_assign:
            await db.execute(
                """
                UPDATE assignments
                SET status = 'CANCELLED', cancelled_at = ?, updated_at = ?
                WHERE id = ?
                """,
                (now, now, active_assign["id"]),
            )
            await db.execute(
                """
                UPDATE responders
                SET status = 'AVAILABLE', assigned_incident_id = NULL, updated_at = ?
                WHERE id = ?
                """,
                (now, active_assign["responder_id"]),
            )

        # 2. Insert new assignment
        await db.execute(
            """
            INSERT INTO assignments (
                id, incident_id, responder_id, status, assigned_by,
                assigned_at, accepted_at, started_at, nearby_at,
                arrived_at, completed_at, cancelled_at,
                score, score_breakdown, assignment_reason, created_at, updated_at
            )
            VALUES (?, ?, ?, 'ASSIGNED', ?, ?, ?,
                    NULL, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?, ?)
            """,
            (
                new_assignment_id,
                incident_id,
                new_responder_id,
                actor,
                now,
                now,
                reason,
                now,
                now,
            ),
        )

        # 3. Update new responder
        await db.execute(
            """
            UPDATE responders
            SET status = 'ASSIGNED', assigned_incident_id = ?, updated_at = ?
            WHERE id = ?
            """,
            (incident_id, now, new_responder_id),
        )

        # 4. Update incident status
        await db.execute(
            """
            UPDATE incidents
            SET status = 'ASSIGNED', updated_at = ?
            WHERE id = ?
            """,
            (now, incident_id),
        )

        # 5. Add audit event to incident timeline
        event_id = str(uuid.uuid4())
        event_metadata = json.dumps(
            {
                "previous_responder_id": previous_responder.id if previous_responder else None,
                "previous_unit_name": (
                    previous_responder.unit_name if previous_responder else None
                ),
                "new_responder_id": new_responder.id,
                "new_unit_name": new_responder.unit_name,
                "reassignment_reason": reason,
                "actor": actor,
            }
        )
        await db.execute(
            """
            INSERT INTO incident_events (id, incident_id, event_type, previous_status,
                new_status, actor, metadata, created_at)
            VALUES (?, ?, 'assignment.reassigned', ?, 'ASSIGNED', ?, ?, ?)
            """,
            (
                event_id,
                incident_id,
                incident.status,
                actor,
                event_metadata,
                now,
            ),
        )

        await db.commit()

        # Dispatch citizen reassignment notification
        if incident and incident.reporter_id:
            try:
                from app.auth.jwt_handler import UserRole
                from app.models.notification import NotificationPriority, NotificationType
                from app.services import notification_service

                await notification_service.create_notification(
                    db=db,
                    recipient_id=incident.reporter_id,
                    recipient_role=UserRole.CITIZEN,
                    type=NotificationType.ASSIGNMENT_CHANGED,
                    priority=NotificationPriority.IMPORTANT,
                    title="Rescue Team Updated",
                    message=(
                        f"Rescue assignment updated: unit {new_responder.unit_name} "
                        f"is now assigned to your emergency."
                    ),
                    incident_id=incident.id,
                    assignment_id=new_assignment_id,
                    dedup_key=f"incident:{incident.id}:reassigned:{new_responder.id}",
                    metadata={
                        "ticket_id": incident.ticket_id,
                        "new_unit_name": new_responder.unit_name,
                        "previous_unit_name": (
                            previous_responder.unit_name if previous_responder else None
                        ),
                    },
                )
            except Exception:
                pass
    except Exception:
        await db.rollback()
        raise

    updated_new_responder = await get_responder_by_id(db, new_responder_id)
    updated_incident = await get_incident_by_id(db, incident_id)
    updated_prev_responder = (
        await get_responder_by_id(db, previous_responder.id) if previous_responder else None
    )

    return updated_new_responder, updated_incident, updated_prev_responder


async def advance_responder_lifecycle(
    db: aiosqlite.Connection,
    responder_id: str,
    target_status: str,
    actor: str = "authority",
    notes: str | None = None,
) -> tuple[ResponderResponse, IncidentResponse | None] | None:
    """Advance responder through unified operational journey and synchronize incident lifecycle."""
    responder = await get_responder_by_id(db, responder_id)
    if not responder:
        return None

    if responder.status == target_status:
        updated_inc = (
            await get_incident_by_id(db, responder.assigned_incident_id)
            if responder.assigned_incident_id
            else None
        )
        return responder, updated_inc

    if not validate_responder_transition(responder.status, target_status):
        raise ValueError(
            f"Invalid responder transition from '{responder.status}' to '{target_status}'."
        )

    now = datetime.now(UTC).isoformat()
    incident_id = responder.assigned_incident_id
    updated_incident = None

    # Handle resolution or status change
    new_assigned_id = incident_id
    if target_status == "AVAILABLE":
        new_assigned_id = None

    # 1. Update responder record
    await db.execute(
        """
        UPDATE responders
        SET status = ?, assigned_incident_id = ?, updated_at = ?
        WHERE id = ?
        """,
        (target_status, new_assigned_id, now, responder_id),
    )

    # 2. Update active assignment record if one exists
    if incident_id:
        target_assignment_status = "COMPLETED" if target_status == "AVAILABLE" else target_status
        # Set milestone timestamps
        if target_assignment_status == "EN_ROUTE":
            await db.execute(
                """
                UPDATE assignments
                SET status = 'EN_ROUTE', started_at = COALESCE(started_at, ?), updated_at = ?
                WHERE responder_id = ? AND incident_id = ?
                  AND status IN ('PROPOSED', 'ASSIGNED')
                """,
                (now, now, responder_id, incident_id),
            )
        elif target_assignment_status == "NEARBY":
            await db.execute(
                """
                UPDATE assignments
                SET status = 'NEARBY', nearby_at = COALESCE(nearby_at, ?), updated_at = ?
                WHERE responder_id = ? AND incident_id = ?
                  AND status IN ('PROPOSED', 'ASSIGNED', 'EN_ROUTE')
                """,
                (now, now, responder_id, incident_id),
            )
        elif target_assignment_status == "ON_SCENE":
            await db.execute(
                """
                UPDATE assignments
                SET status = 'ON_SCENE', arrived_at = COALESCE(arrived_at, ?), updated_at = ?
                WHERE responder_id = ? AND incident_id = ?
                  AND status IN ('PROPOSED', 'ASSIGNED', 'EN_ROUTE', 'NEARBY')
                """,
                (now, now, responder_id, incident_id),
            )
        elif target_assignment_status == "COMPLETED":
            await db.execute(
                """
                UPDATE assignments
                SET status = 'COMPLETED', completed_at = COALESCE(completed_at, ?), updated_at = ?
                WHERE responder_id = ? AND incident_id = ?
                  AND status NOT IN ('COMPLETED', 'CANCELLED')
                """,
                (now, now, responder_id, incident_id),
            )

        incident = await get_incident_by_id(db, incident_id)
        if incident and incident.status not in ("RESOLVED", "CANCELLED"):
            previous_inc_status = incident.status
            new_inc_status = previous_inc_status

            if target_status in ("ASSIGNED", "EN_ROUTE", "NEARBY", "ON_SCENE"):
                new_inc_status = target_status
            elif target_status == "AVAILABLE":
                new_inc_status = "RESOLVED"

            await db.execute(
                """
                UPDATE incidents
                SET status = ?, updated_at = ?
                WHERE id = ?
                """,
                (new_inc_status, now, incident_id),
            )

            # Record lifecycle audit event
            event_id = str(uuid.uuid4())
            event_metadata = json.dumps(
                {
                    "responder_id": responder.id,
                    "unit_name": responder.unit_name,
                    "responder_status": target_status,
                    "notes": notes,
                }
            )
            await db.execute(
                """
                INSERT INTO incident_events (id, incident_id, event_type, previous_status,
                    new_status, actor, metadata, created_at)
                VALUES (?, ?, 'assignment.status_changed', ?, ?, ?, ?, ?)
                """,
                (
                    event_id,
                    incident_id,
                    previous_inc_status,
                    new_inc_status,
                    actor,
                    event_metadata,
                    now,
                ),
            )

            await db.commit()
            updated_incident = await get_incident_by_id(db, incident_id)

            # Dispatch citizen lifecycle notifications
            if updated_incident and updated_incident.reporter_id:
                try:
                    from app.auth.jwt_handler import UserRole
                    from app.models.notification import NotificationPriority, NotificationType
                    from app.services import notification_service

                    unit_name = responder.unit_name

                    if target_status == "EN_ROUTE":
                        await notification_service.create_notification(
                            db=db,
                            recipient_id=updated_incident.reporter_id,
                            recipient_role=UserRole.CITIZEN,
                            type=NotificationType.RESPONDER_EN_ROUTE,
                            priority=NotificationPriority.URGENT,
                            title="Rescue Team En Route",
                            message=(
                                f"{unit_name} is en route to your coordinates. "
                                "Maintain position if safe."
                            ),
                            incident_id=updated_incident.id,
                            dedup_key=f"incident:{updated_incident.id}:state:EN_ROUTE",
                            metadata={
                                "ticket_id": updated_incident.ticket_id,
                                "status": "EN_ROUTE",
                            },
                        )
                    elif target_status == "NEARBY":
                        await notification_service.create_notification(
                            db=db,
                            recipient_id=updated_incident.reporter_id,
                            recipient_role=UserRole.CITIZEN,
                            type=NotificationType.RESPONDER_NEARBY,
                            priority=NotificationPriority.URGENT,
                            title="Rescue Team Nearby",
                            message=(
                                f"{unit_name} is approaching your immediate vicinity (<500m). "
                                f"Signal with flashlight or sound if possible."
                            ),
                            incident_id=updated_incident.id,
                            dedup_key=f"incident:{updated_incident.id}:state:NEARBY",
                            metadata={"ticket_id": updated_incident.ticket_id, "status": "NEARBY"},
                        )
                    elif target_status == "ON_SCENE":
                        await notification_service.create_notification(
                            db=db,
                            recipient_id=updated_incident.reporter_id,
                            recipient_role=UserRole.CITIZEN,
                            type=NotificationType.RESPONDER_ON_SCENE,
                            priority=NotificationPriority.URGENT,
                            title="Rescue Team On Scene",
                            message=f"{unit_name} has arrived on scene at your location.",
                            incident_id=updated_incident.id,
                            dedup_key=f"incident:{updated_incident.id}:state:ON_SCENE",
                            metadata={
                                "ticket_id": updated_incident.ticket_id,
                                "status": "ON_SCENE",
                            },
                        )
                    elif target_status == "AVAILABLE":  # marks incident as RESOLVED
                        await notification_service.create_notification(
                            db=db,
                            recipient_id=updated_incident.reporter_id,
                            recipient_role=UserRole.CITIZEN,
                            type=NotificationType.INCIDENT_RESOLVED,
                            priority=NotificationPriority.INFO,
                            title="Emergency Mission Resolved",
                            message=(
                                f"Emergency #{updated_incident.ticket_id} has been "
                                "marked resolved. Location secured."
                            ),
                            incident_id=updated_incident.id,
                            dedup_key=f"incident:{updated_incident.id}:state:RESOLVED",
                            metadata={
                                "ticket_id": updated_incident.ticket_id,
                                "status": "RESOLVED",
                            },
                        )
                except Exception:
                    pass

    await db.commit()
    updated_responder = await get_responder_by_id(db, responder_id)
    if not updated_responder:
        return None

    return updated_responder, updated_incident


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
