"""Notification REST API routes for Salvus inbox and badge synchronization.

Endpoints:
    GET    /api/notifications              — List notifications (Scoped by authenticated user)
    GET    /api/notifications/unread-count — Fast unread badge counter
    PATCH  /api/notifications/{id}/read    — Mark single notification as read
    POST   /api/notifications/mark-all-read — Mark all notifications as read
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.auth.dependencies import get_current_user
from app.auth.jwt_handler import AuthenticatedUser
from app.db import get_database
from app.models.notification import (
    NotificationListResponse,
    NotificationResponse,
    NotificationUnreadCountResponse,
)
from app.services import notification_service

router = APIRouter(prefix="/api/notifications", tags=["notifications"])


@router.get("", response_model=NotificationListResponse)
async def list_notifications(
    unread_only: bool = Query(False, description="Filter only unread notifications"),
    limit: int = Query(50, ge=1, le=100, description="Max notifications to return"),
    offset: int = Query(0, ge=0, description="Pagination offset"),
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Retrieve persisted notifications scoped to the authenticated user."""
    db = await get_database()
    items, count, unread_count = await notification_service.get_notifications_for_user(
        db,
        user_id=user.user_id,
        role=user.role,
        unread_only=unread_only,
        limit=limit,
        offset=offset,
    )
    return NotificationListResponse(
        data=items,
        count=count,
        unread_count=unread_count,
    )


@router.get("/unread-count", response_model=NotificationUnreadCountResponse)
async def get_unread_count(
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Fetch authoritative count of unread notifications for badge rendering."""
    db = await get_database()
    count = await notification_service.get_unread_count(
        db,
        user_id=user.user_id,
        role=user.role,
    )
    return NotificationUnreadCountResponse(unread_count=count)


@router.patch("/{notification_id}/read", response_model=NotificationResponse)
async def mark_notification_read(
    notification_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Mark a persistent notification as read with strict ownership validation."""
    db = await get_database()
    try:
        updated = await notification_service.mark_notification_as_read(
            db,
            notification_id=notification_id,
            user_id=user.user_id,
            role=user.role,
        )
    except PermissionError as err:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "success": False,
                "error": {
                    "code": "FORBIDDEN",
                    "message": str(err),
                },
            },
        ) from err

    if not updated:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "success": False,
                "error": {
                    "code": "NOTIFICATION_NOT_FOUND",
                    "message": f"No notification found with ID '{notification_id}'.",
                },
            },
        )

    return updated


@router.post("/mark-all-read")
async def mark_all_read(
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Mark all unread notifications for authenticated user as read."""
    db = await get_database()
    count = await notification_service.mark_all_notifications_as_read(
        db,
        user_id=user.user_id,
        role=user.role,
    )
    return {"success": True, "updated_count": count}


@router.get("/deliveries")
async def list_notification_deliveries(
    incident_id: str | None = Query(None, description="Optional incident ID filter"),
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Audit endpoint to inspect external communication delivery state.

    Truthfully distinguishes real carrier delivery from demo/simulated dispatch.
    Never exposes unmasked phone numbers or API secrets.
    """
    db = await get_database()

    if user.is_authority:
        if incident_id:
            cursor = await db.execute(
                "SELECT * FROM notification_deliveries "
                "WHERE incident_id = ? ORDER BY created_at DESC",
                (incident_id,),
            )
        else:
            cursor = await db.execute(
                "SELECT * FROM notification_deliveries ORDER BY created_at DESC LIMIT 100"
            )
    else:
        # Citizens may only view deliveries for their own incidents
        if incident_id:
            cursor_inc = await db.execute(
                "SELECT reporter_id FROM incidents WHERE id = ?",
                (incident_id,),
            )
            inc_row = await cursor_inc.fetchone()
            if not inc_row or inc_row["reporter_id"] != user.user_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail={"success": False, "error": "Access denied to incident deliveries."},
                )
            cursor = await db.execute(
                "SELECT * FROM notification_deliveries "
                "WHERE incident_id = ? ORDER BY created_at DESC",
                (incident_id,),
            )
        else:
            cursor = await db.execute(
                """
                SELECT d.* FROM notification_deliveries d
                JOIN incidents i ON d.incident_id = i.id
                WHERE i.reporter_id = ?
                ORDER BY d.created_at DESC LIMIT 50
                """,
                (user.user_id,),
            )

    rows = await cursor.fetchall()
    results = []
    for r in rows:
        phone = r["recipient_phone"] or ""
        masked_phone = f"{phone[:3]}***{phone[-4:]}" if len(phone) > 7 else "***"
        results.append(
            {
                "id": r["id"],
                "incident_id": r["incident_id"],
                "channel": r["channel"],
                "provider": r["provider"],
                "status": r["status"],
                "is_demo": bool(r["is_demo"]),
                "recipient_phone": masked_phone,
                "error_message": r["error_message"],
                "created_at": r["created_at"],
                "updated_at": r["updated_at"],
            }
        )

    return {"success": True, "data": results, "count": len(results)}
