"""Notification domain service and central orchestrator for Salvus.

Handles recipient resolution, policy validation, database persistence,
deduplication, failure isolation, and realtime event emissions.
External communication providers (SMS/Browser in Phase 2) attach here.
"""

from __future__ import annotations

import json
import logging
import uuid
from datetime import UTC, datetime
from typing import Any

import aiosqlite

from app.auth.jwt_handler import UserRole
from app.models.notification import (
    NotificationPriority,
    NotificationResponse,
    NotificationType,
)

logger = logging.getLogger("salvus.notifications")


def _row_to_notification(row: aiosqlite.Row) -> NotificationResponse:
    """Convert an aiosqlite Row into a NotificationResponse."""
    row_keys = row.keys() if hasattr(row, "keys") else []
    metadata_val = None
    if "metadata" in row_keys and row["metadata"]:
        try:
            metadata_val = json.loads(row["metadata"])
        except (ValueError, TypeError, AttributeError):
            logger.warning("Stored details of notification %s are unreadable", row["id"])
            metadata_val = None

    return NotificationResponse(
        id=row["id"],
        recipient_id=row["recipient_id"],
        recipient_role=row["recipient_role"],
        type=NotificationType(row["type"]),
        priority=NotificationPriority(row["priority"]),
        title=row["title"],
        message=row["message"],
        incident_id=row["incident_id"] if "incident_id" in row_keys else None,
        assignment_id=row["assignment_id"] if "assignment_id" in row_keys else None,
        metadata=metadata_val,
        read_at=row["read_at"] if "read_at" in row_keys else None,
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


async def get_notification_by_id(
    db: aiosqlite.Connection, notification_id: str
) -> NotificationResponse | None:
    """Retrieve single notification by UUID."""
    cursor = await db.execute("SELECT * FROM notifications WHERE id = ?", (notification_id,))
    row = await cursor.fetchone()
    if not row:
        return None
    return _row_to_notification(row)


async def create_notification(
    db: aiosqlite.Connection,
    recipient_id: str,
    recipient_role: str | UserRole,
    type: str | NotificationType,
    priority: str | NotificationPriority,
    title: str,
    message: str,
    incident_id: str | None = None,
    assignment_id: str | None = None,
    metadata: dict[str, Any] | None = None,
    dedup_key: str | None = None,
    emit_realtime: bool = True,
) -> NotificationResponse | None:
    """Orchestrate, persist, and emit a persistent notification with strict deduplication.

    Guarantees:
    - Failure Isolation: Never raises an exception that would break emergency operations.
    - Idempotency / Deduplication: If dedup_key matches an existing notification for this
      recipient, returns existing record without generating duplicates or re-notifying.
    - Realtime Synchronization: Securely emits to user-scoped room.
    """
    try:
        norm_role = (
            recipient_role.value if isinstance(recipient_role, UserRole) else str(recipient_role)
        )
        norm_type = type.value if isinstance(type, NotificationType) else str(type)
        norm_priority = (
            priority.value if isinstance(priority, NotificationPriority) else str(priority)
        )

        now = datetime.now(UTC).isoformat()

        # 1. Deduplication Check (Application Level)
        if dedup_key:
            cursor = await db.execute(
                "SELECT * FROM notifications WHERE recipient_id = ? AND dedup_key = ? LIMIT 1",
                (recipient_id, dedup_key),
            )
            existing_row = await cursor.fetchone()
            if existing_row:
                logger.info(
                    f"[NotificationEngine] Dedup hit for recipient={recipient_id} "
                    f"key={dedup_key}. Skipping duplicate notification."
                )
                return _row_to_notification(existing_row)

        notification_id = str(uuid.uuid4())
        meta_json = json.dumps(metadata) if metadata else None

        # 2. Database Persistence with Race-Condition Guard
        try:
            await db.execute(
                """
                INSERT INTO notifications (
                    id, recipient_id, recipient_role, type, priority, title, message,
                    incident_id, assignment_id, metadata, read_at, dedup_key,
                    created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
                """,
                (
                    notification_id,
                    recipient_id,
                    norm_role,
                    norm_type,
                    norm_priority,
                    title,
                    message,
                    incident_id,
                    assignment_id,
                    meta_json,
                    dedup_key,
                    now,
                    now,
                ),
            )
            await db.commit()
        except aiosqlite.IntegrityError:
            await db.rollback()
            # Concurrent race condition on unique index (recipient_id, dedup_key)
            if dedup_key:
                cursor = await db.execute(
                    "SELECT * FROM notifications WHERE recipient_id = ? AND dedup_key = ? LIMIT 1",
                    (recipient_id, dedup_key),
                )
                race_row = await cursor.fetchone()
                if race_row:
                    return _row_to_notification(race_row)
            raise

        notification = await get_notification_by_id(db, notification_id)
        if not notification:
            return None

        # 3. Realtime Socket Delivery (User-Scoped / Authority-Scoped)
        if emit_realtime:
            try:
                from app.realtime.socket_manager import emit_notification_created

                await emit_notification_created(notification)
            except Exception as emit_err:
                logger.warning(
                    f"[NotificationEngine] Best-effort socket emission failed: {emit_err}"
                )

        return notification

    except Exception as err:
        logger.error(
            f"[NotificationEngine] Error creating notification for recipient={recipient_id}: {err}",
            exc_info=True,
        )
        return None


async def get_notifications_for_user(
    db: aiosqlite.Connection,
    user_id: str,
    role: str | UserRole,
    unread_only: bool = False,
    limit: int = 50,
    offset: int = 0,
) -> tuple[list[NotificationResponse], int, int]:
    """Fetch paginated notifications and unread counters for the authenticated recipient."""
    role_str = role.value if isinstance(role, UserRole) else str(role)
    is_authority = role_str in ("AUTHORITY", "SYSTEM")

    # Construct recipient scope condition
    if is_authority:
        recipient_clause = (
            "(recipient_id = ? OR recipient_role = 'AUTHORITY' OR recipient_id = 'authorities')"
        )
        params_recipient = [user_id]
    else:
        recipient_clause = "recipient_id = ?"
        params_recipient = [user_id]

    filter_clause = f"{recipient_clause} AND read_at IS NULL" if unread_only else recipient_clause

    # 1. Page items query
    items_query = f"""
        SELECT * FROM notifications
        WHERE {filter_clause}
        ORDER BY created_at DESC
        LIMIT ? OFFSET ?
    """
    cursor = await db.execute(items_query, (*params_recipient, limit, offset))
    rows = await cursor.fetchall()
    notifications = [_row_to_notification(r) for r in rows]

    # 2. Total unread count
    unread_query = f"""
        SELECT COUNT(*) as count FROM notifications
        WHERE {recipient_clause} AND read_at IS NULL
    """
    cursor_unread = await db.execute(unread_query, tuple(params_recipient))
    unread_row = await cursor_unread.fetchone()
    unread_count = int(unread_row["count"]) if unread_row else 0

    return notifications, len(notifications), unread_count


async def get_unread_count(
    db: aiosqlite.Connection,
    user_id: str,
    role: str | UserRole,
) -> int:
    """Direct, authoritative unread badge counter."""
    role_str = role.value if isinstance(role, UserRole) else str(role)
    is_authority = role_str in ("AUTHORITY", "SYSTEM")

    if is_authority:
        query = """
            SELECT COUNT(*) as count FROM notifications
            WHERE (recipient_id = ? OR recipient_role = 'AUTHORITY' OR recipient_id = 'authorities')
              AND read_at IS NULL
        """
        params = (user_id,)
    else:
        query = (
            "SELECT COUNT(*) as count FROM notifications WHERE recipient_id = ? AND read_at IS NULL"
        )
        params = (user_id,)

    cursor = await db.execute(query, params)
    row = await cursor.fetchone()
    return int(row["count"]) if row else 0


async def mark_notification_as_read(
    db: aiosqlite.Connection,
    notification_id: str,
    user_id: str,
    role: str | UserRole,
) -> NotificationResponse | None:
    """Mark a single notification as read, enforcing ownership boundaries."""
    notification = await get_notification_by_id(db, notification_id)
    if not notification:
        return None

    role_str = role.value if isinstance(role, UserRole) else str(role)
    is_authority = role_str in ("AUTHORITY", "SYSTEM")

    # Ownership validation:
    # A citizen may only read their own notification.
    # An authority operator may acknowledge authority notifications or their own.
    has_access = (
        notification.recipient_id == user_id
        or (is_authority and notification.recipient_role in ("AUTHORITY", "SYSTEM"))
        or (is_authority and notification.recipient_id == "authorities")
    )
    if not has_access:
        raise PermissionError("Access denied: You do not own this notification.")

    now = datetime.now(UTC).isoformat()
    await db.execute(
        "UPDATE notifications SET read_at = COALESCE(read_at, ?), updated_at = ? WHERE id = ?",
        (now, now, notification_id),
    )
    await db.commit()

    updated = await get_notification_by_id(db, notification_id)

    # Sync other active client sessions/tabs for this user
    try:
        from app.realtime.socket_manager import emit_notification_read

        await emit_notification_read(notification_id, user_id)
    except Exception as e:
        logger.warning(f"[NotificationEngine] Failed to emit read sync: {e}")

    return updated


async def mark_all_notifications_as_read(
    db: aiosqlite.Connection,
    user_id: str,
    role: str | UserRole,
) -> int:
    """Mark all unread notifications for the user as read."""
    role_str = role.value if isinstance(role, UserRole) else str(role)
    is_authority = role_str in ("AUTHORITY", "SYSTEM")
    now = datetime.now(UTC).isoformat()

    if is_authority:
        cursor = await db.execute(
            """
            UPDATE notifications
            SET read_at = ?, updated_at = ?
            WHERE (recipient_id = ? OR recipient_role = 'AUTHORITY' OR recipient_id = 'authorities')
              AND read_at IS NULL
            """,
            (now, now, user_id),
        )
    else:
        cursor = await db.execute(
            """
            UPDATE notifications
            SET read_at = ?, updated_at = ?
            WHERE recipient_id = ? AND read_at IS NULL
            """,
            (now, now, user_id),
        )

    await db.commit()
    updated_count = cursor.rowcount

    try:
        from app.realtime.socket_manager import emit_notifications_all_read

        await emit_notifications_all_read(user_id)
    except Exception as e:
        logger.warning(f"[NotificationEngine] Failed to emit all-read sync: {e}")

    return updated_count
