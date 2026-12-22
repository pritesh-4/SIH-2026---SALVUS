"""The one way routes report a failure to the client."""

from __future__ import annotations

from fastapi import HTTPException


def api_error(
    status_code: int, code: str, message: str, headers: dict[str, str] | None = None
) -> HTTPException:
    """Build an HTTPException carrying the standard Salvus error envelope."""
    return HTTPException(
        status_code=status_code,
        detail={"success": False, "error": {"code": code, "message": message}},
        headers=headers,
    )


def incident_not_found(incident_id: str) -> HTTPException:
    return api_error(404, "INCIDENT_NOT_FOUND", f"No incident found with ID '{incident_id}'.")


def responder_not_found(responder_id: str) -> HTTPException:
    return api_error(404, "RESPONDER_NOT_FOUND", f"No responder found with ID '{responder_id}'.")
