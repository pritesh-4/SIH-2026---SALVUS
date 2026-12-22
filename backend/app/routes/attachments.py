"""Incident Evidence Photo Attachments REST API routes.

Provides multipart file upload, listing, retrieval, deletion, and local raw file serving.
"""

from __future__ import annotations

import os
from typing import Annotated

import aiosqlite
from fastapi import (
    APIRouter,
    Depends,
    File,
    Request,
    UploadFile,
    status,
)
from fastapi.responses import FileResponse

from app.auth.access import require_incident_access
from app.auth.dependencies import get_current_user
from app.auth.jwt_handler import AuthenticatedUser
from app.db import get_database
from app.errors import api_error, incident_not_found
from app.models import (
    AttachmentListResponse,
    AttachmentSingleResponse,
)
from app.security.rate_limiter import attachment_uploads, client_address, get_client_identifier
from app.services import attachment_service, incident_service
from app.storage import (
    LocalStorageProvider,
    get_storage_provider,
)

router = APIRouter(tags=["attachments"])


async def _open_incident(
    db: aiosqlite.Connection, incident_id: str, user: AuthenticatedUser, *, modify: bool = False
) -> None:
    """Raise unless the incident exists and the caller may see, or with `modify` change, it."""
    incident = await incident_service.get_incident_by_id(db, incident_id)
    if not incident:
        raise incident_not_found(incident_id)
    await require_incident_access(db, user, incident)
    if modify and user.is_responder:
        raise api_error(403, "FORBIDDEN", "Responders cannot change evidence photos.")


@router.post(
    "/api/incidents/{incident_id}/attachments",
    status_code=status.HTTP_201_CREATED,
    response_model=AttachmentSingleResponse,
)
async def upload_incident_attachment(
    incident_id: str,
    file: Annotated[UploadFile, File(description="Incident evidence photo file (JPEG, PNG, WebP)")],
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Upload a photographic evidence attachment to an active incident (multipart/form-data)."""
    attachment_uploads.check_rate_limit(get_client_identifier(request, user.user_id))

    db = await get_database()

    await _open_incident(db, incident_id, user, modify=True)

    # 5. Read uploaded binary payload
    try:
        file_bytes = await file.read()
    except Exception as e:
        raise api_error(
            400, "FILE_READ_ERROR", f"Failed to read uploaded file payload: {str(e)}"
        ) from e

    # 6. Delegate to attachment service
    uploader_name = user.name
    client_ip = client_address(request)
    try:
        attachment = await attachment_service.create_attachment(
            db=db,
            incident_id=incident_id,
            file_bytes=file_bytes,
            filename=file.filename or "attachment.jpg",
            content_type=file.content_type,
            uploaded_by=uploader_name,
            client_ip=client_ip,
        )
    except KeyError as e:
        raise api_error(404, "INCIDENT_NOT_FOUND", str(e)) from e
    except ValueError as e:
        msg = str(e)
        err_code = "INVALID_ATTACHMENT"
        status_code = status.HTTP_400_BAD_REQUEST

        if "exceeds maximum limit" in msg:
            err_code = "FILE_TOO_LARGE"
            status_code = getattr(status, "HTTP_413_CONTENT_TOO_LARGE", 413)
        elif "Unsupported file format" in msg:
            err_code = "UNSUPPORTED_MEDIA_TYPE"
            status_code = status.HTTP_415_UNSUPPORTED_MEDIA_TYPE
        elif "Maximum limit" in msg:
            err_code = "ATTACHMENT_LIMIT_EXCEEDED"
            status_code = status.HTTP_400_BAD_REQUEST
        elif "terminal state" in msg:
            err_code = "INVALID_INCIDENT_STATE"
            status_code = status.HTTP_400_BAD_REQUEST

        raise api_error(status_code, err_code, msg) from e
    except RuntimeError as e:
        raise api_error(502, "STORAGE_ERROR", str(e)) from e

    return AttachmentSingleResponse(data=attachment)


@router.get(
    "/api/incidents/{incident_id}/attachments",
    response_model=AttachmentListResponse,
)
async def list_incident_attachments(
    incident_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Retrieve all evidence photo attachments associated with an incident."""
    db = await get_database()

    await _open_incident(db, incident_id, user)

    attachments = await attachment_service.get_attachments_for_incident(db, incident_id)
    return AttachmentListResponse(data=attachments, count=len(attachments))


@router.get(
    "/api/incidents/{incident_id}/attachments/{attachment_id}",
    response_model=AttachmentSingleResponse,
)
async def get_incident_attachment(
    incident_id: str,
    attachment_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Retrieve single evidence attachment metadata by ID."""
    db = await get_database()

    await _open_incident(db, incident_id, user)

    attachment = await attachment_service.get_attachment_by_id(db, attachment_id)
    if not attachment or attachment.incident_id != incident_id:
        raise api_error(
            404, "ATTACHMENT_NOT_FOUND", f"Attachment '{attachment_id}' not found on incident."
        )

    return AttachmentSingleResponse(data=attachment)


@router.delete(
    "/api/incidents/{incident_id}/attachments/{attachment_id}",
    status_code=status.HTTP_200_OK,
)
async def delete_incident_attachment(
    incident_id: str,
    attachment_id: str,
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Delete an evidence attachment (authorized for incident owner or emergency authority)."""
    db = await get_database()

    await _open_incident(db, incident_id, user, modify=True)

    client_ip = client_address(request)
    success = await attachment_service.delete_attachment(
        db=db,
        incident_id=incident_id,
        attachment_id=attachment_id,
        actor=user.name,
        client_ip=client_ip,
    )
    if not success:
        raise api_error(
            404, "ATTACHMENT_NOT_FOUND", f"Attachment '{attachment_id}' not found on incident."
        )

    return {
        "success": True,
        "message": f"Attachment '{attachment_id}' removed from incident '{incident_id}'.",
    }


@router.get("/api/attachments/raw/{storage_key:path}")
async def serve_raw_local_attachment(storage_key: str):
    """Serve local raw image binaries with path traversal security protections."""
    provider = get_storage_provider()
    if not isinstance(provider, LocalStorageProvider):
        raise api_error(
            400, "NOT_LOCAL_STORAGE", "Raw binary endpoint only active with local storage."
        )

    try:
        file_path = provider._resolve_path(storage_key)
    except ValueError as e:
        raise api_error(400, "INVALID_PATH", str(e)) from e

    if not os.path.isfile(file_path):
        raise api_error(
            404, "FILE_NOT_FOUND", "The requested image object was not found on local disk."
        )

    ext = os.path.splitext(file_path)[1].lower()
    media_type = "image/jpeg"
    if ext == ".png":
        media_type = "image/png"
    elif ext == ".webp":
        media_type = "image/webp"

    return FileResponse(file_path, media_type=media_type)
