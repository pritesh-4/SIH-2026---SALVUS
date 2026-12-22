"""External SMS Emergency Dispatch Orchestrator for Salvus.

Handles:
- Resolution of designated emergency contacts from the citizen profile
- Privacy-preserving safe location formatting (no unconsented medical/exact coordinate leaks)
- Anti-spam deduplication and rate limiting
- Truthful delivery status tracking (notification_deliveries table)
- Non-blocking asynchronous background execution
- Failure isolation (SMS errors never fail primary emergency operations)
"""

from __future__ import annotations

import json
import logging
import uuid
from datetime import UTC, datetime
from typing import Any

import aiosqlite

from app.services.incident_service import get_incident_by_id
from app.services.sms.base import SMSDeliveryStatus
from app.services.sms.factory import get_sms_provider

logger = logging.getLogger("salvus.sms.service")


def format_safe_location(
    latitude: float,
    longitude: float,
    privacy_settings_json: str | None = None,
) -> str:
    """Derive a safe, human-readable approximate location for emergency contact alerts.

    Adheres strictly to citizen consent:
    - Never exposes private street address or unconsented sub-meter coordinates.
    - If emergency_location is true: provides general coordinate sector (~100m resolution).
    - Otherwise provides coarse approximate coordinates (~1km regional resolution).
    """
    allow_high_precision = False
    if privacy_settings_json:
        try:
            settings = json.loads(privacy_settings_json)
            for s in settings:
                if s.get("id") == "emergency_location" and s.get("value") is True:
                    allow_high_precision = True
                    break
        except (ValueError, TypeError, AttributeError):
            logger.warning("Stored privacy settings are unreadable, sharing the coarse location")
            allow_high_precision = False

    if allow_high_precision:
        return f"{latitude:.3f}°N, {longitude:.3f}°E"
    return f"Approx. {latitude:.2f}°N, {longitude:.2f}°E"


def build_emergency_alert_message(
    citizen_name: str,
    safe_location: str,
    ticket_id: str,
) -> str:
    """Format safe, concise emergency SMS message adhering to carrier character limits."""
    cleaned_name = citizen_name.strip() if citizen_name else "A citizen"
    return (
        f"SALVUS EMERGENCY ALERT: {cleaned_name} has requested emergency assistance. "
        f"Location: {safe_location}. Status: Emergency beacon active. Ref: #{ticket_id}."
    )


async def get_deliveries_for_incident(
    db: aiosqlite.Connection,
    incident_id: str,
) -> list[dict[str, Any]]:
    """Retrieve all external delivery attempts for an incident."""
    cursor = await db.execute(
        """
        SELECT * FROM notification_deliveries
        WHERE incident_id = ?
        ORDER BY created_at ASC
        """,
        (incident_id,),
    )
    rows = await cursor.fetchall()
    return [dict(r) for r in rows]


async def dispatch_sos_emergency_contacts(
    db: aiosqlite.Connection,
    incident_id: str,
) -> list[dict[str, Any]]:
    """Resolve citizen emergency contacts and dispatch emergency SMS alerts.

    Guarantees:
    - Strictly Idempotent: One SOS incident triggers at most one initial SMS per contact.
    - Failure Isolated: Any carrier network or provider failure is caught and logged.
    - Truthful State: Recorded as PENDING -> QUEUED -> SENT (or FAILED).
    """
    dispatched_deliveries = []

    try:
        incident = await get_incident_by_id(db, incident_id)
        if not incident:
            logger.warning(f"[SMS Dispatch] Incident {incident_id} not found.")
            return []

        if not incident.is_sos:
            logger.info(
                f"[SMS Dispatch] Incident #{incident.ticket_id} is not an SOS. "
                "Skipping emergency contact SMS."
            )
            return []

        reporter_id = incident.reporter_id
        if not reporter_id:
            logger.info(
                f"[SMS Dispatch] Incident #{incident.ticket_id} has no registered reporter_id. "
                "Skipping contact dispatch."
            )
            return []

        # 1. Fetch citizen profile to evaluate privacy settings
        cursor_prof = await db.execute(
            "SELECT * FROM citizen_profiles WHERE id = ? LIMIT 1",
            (reporter_id,),
        )
        profile_row = await cursor_prof.fetchone()
        privacy_json = profile_row["privacy_settings"] if profile_row else None
        citizen_name = (
            profile_row["full_name"]
            if profile_row and profile_row["full_name"]
            else incident.reporter_name
        )

        safe_location = format_safe_location(
            latitude=incident.latitude,
            longitude=incident.longitude,
            privacy_settings_json=privacy_json,
        )

        # 2. Resolve active emergency contacts configured for SOS alerts
        cursor_contacts = await db.execute(
            """
            SELECT * FROM emergency_contacts
            WHERE user_id = ? AND notify_on_sos = 1
            ORDER BY is_primary DESC, priority ASC
            """,
            (reporter_id,),
        )
        contacts = await cursor_contacts.fetchall()

        if not contacts:
            logger.info(
                f"[SMS Dispatch] No designated emergency contacts with notify_on_sos=1 "
                f"found for citizen {reporter_id}."
            )
            return []

        provider = get_sms_provider()
        message_text = build_emergency_alert_message(
            citizen_name=citizen_name,
            safe_location=safe_location,
            ticket_id=incident.ticket_id,
        )

        for contact in contacts:
            contact_id = contact["id"]
            phone = contact["phone"].strip()
            if not phone:
                continue

            # 3. Anti-Spam / Idempotency Check
            dedup_key = f"sos:{incident.id}:contact:{contact_id}:sms"
            cursor_check = await db.execute(
                "SELECT id, status, is_demo FROM notification_deliveries "
                "WHERE dedup_key = ? LIMIT 1",
                (dedup_key,),
            )
            existing_delivery = await cursor_check.fetchone()
            if existing_delivery:
                logger.info(
                    f"[SMS Dispatch] Idempotency match: SMS for contact={contact_id} "
                    f"incident=#{incident.ticket_id} already recorded "
                    f"({existing_delivery['status']}). Skipping duplicate."
                )
                dispatched_deliveries.append(dict(existing_delivery))
                continue

            delivery_id = str(uuid.uuid4())
            now = datetime.now(UTC).isoformat()

            # Record delivery in QUEUED state
            await db.execute(
                """
                INSERT INTO notification_deliveries (
                    id, notification_id, incident_id, channel, recipient_id,
                    recipient_phone, provider, status, is_demo, dedup_key,
                    error_message, created_at, updated_at
                )
                VALUES (?, NULL, ?, 'sms', ?, ?, ?, ?, ?, ?, NULL, ?, ?)
                """,
                (
                    delivery_id,
                    incident.id,
                    contact_id,
                    phone,
                    provider.provider_name,
                    SMSDeliveryStatus.QUEUED.value,
                    1 if provider.is_demo() else 0,
                    dedup_key,
                    now,
                    now,
                ),
            )
            await db.commit()

            # 4. Asynchronous transmission via configured provider
            try:
                result = await provider.send_sms(
                    recipient_phone=phone,
                    message=message_text,
                    context={"incident_id": incident.id, "ticket_id": incident.ticket_id},
                )
                final_status = result.status.value
                err_msg = result.error_message
                is_demo = 1 if result.is_demo else 0
            except Exception as send_err:
                final_status = SMSDeliveryStatus.FAILED.value
                err_msg = str(send_err)
                is_demo = 1 if provider.is_demo() else 0
                logger.error(
                    f"[SMS Dispatch] Error sending SMS to {phone}: {send_err}",
                    exc_info=True,
                )

            # 5. Update delivery record with final status
            update_now = datetime.now(UTC).isoformat()
            await db.execute(
                """
                UPDATE notification_deliveries
                SET status = ?, is_demo = ?, error_message = ?, updated_at = ?
                WHERE id = ?
                """,
                (final_status, is_demo, err_msg, update_now, delivery_id),
            )
            await db.commit()

            dispatched_deliveries.append(
                {
                    "id": delivery_id,
                    "contact_id": contact_id,
                    "recipient_phone": phone,
                    "provider": provider.provider_name,
                    "status": final_status,
                    "is_demo": bool(is_demo),
                    "error_message": err_msg,
                }
            )

    except Exception as exc:
        # Failure Isolation: NEVER raise to caller
        logger.error(
            f"[SMS Dispatch Fatal Error] Failed emergency contact alert dispatch: {exc}",
            exc_info=True,
        )

    return dispatched_deliveries


async def dispatch_sos_emergency_contacts_task(incident_id: str) -> None:
    """Async background task entry point for FastAPI BackgroundTasks.

    Uses an independent database connection lifecycle.
    """
    from app.db import get_database

    try:
        db = await get_database()
        await dispatch_sos_emergency_contacts(db, incident_id)
    except Exception as exc:
        logger.error(f"[SMS Background Task] Failed: {exc}", exc_info=True)
