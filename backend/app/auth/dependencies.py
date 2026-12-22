"""FastAPI authentication and RBAC authorization dependencies for Salvus."""

from __future__ import annotations

from collections.abc import Callable

import jwt
from fastapi import Depends, Security
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app import config
from app.auth.jwt_handler import AuthenticatedUser, UserRole, verify_access_token
from app.db import get_database
from app.errors import api_error

# auto_error=False so missing credentials produce the standard error envelope
bearer_scheme = HTTPBearer(auto_error=False)

_CHALLENGE = {"WWW-Authenticate": "Bearer"}


async def authenticate_token(token: str) -> AuthenticatedUser:
    """Verify a token's signature and, for login sessions, that the account still allows it.

    Role and responder unit come from the account row, so changing them takes effect at once.
    A session started as a citizen stays one, also when the account is a staff account.
    Raises jwt.PyJWTError when the token is not acceptable.
    """
    user = verify_access_token(token)
    if user.session_id is None:
        return user  # issued to an anonymous reporter: there is no account to check

    db = await get_database()
    cursor = await db.execute(
        """
        SELECT role, full_name, is_active, credential_version, responder_id,
               EXISTS (SELECT 1 FROM revoked_sessions WHERE session_id = ?) AS is_revoked
        FROM users WHERE id = ?
        """,
        (user.session_id, user.user_id),
    )
    row = await cursor.fetchone()
    if (
        not row
        or not row["is_active"]
        or row["is_revoked"]
        or row["credential_version"] != user.credential_version
    ):
        raise jwt.InvalidTokenError("This session has ended. Please log in again.")

    return user.model_copy(
        update={
            "role": user.role if user.is_citizen else UserRole.from_str(row["role"]),
            "name": row["full_name"],
            "scoped_responder_id": row["responder_id"],
        }
    )


async def get_optional_user(
    credentials: HTTPAuthorizationCredentials | None = Security(bearer_scheme),
) -> AuthenticatedUser | None:
    """Return the caller if a valid token is provided; otherwise None."""
    if not credentials or not credentials.credentials:
        return None
    try:
        return await authenticate_token(credentials.credentials)
    except jwt.PyJWTError:
        return None


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Security(bearer_scheme),
) -> AuthenticatedUser:
    """Return the caller, or raise 401 if the token is missing, expired, revoked or invalid."""
    if not credentials or not credentials.credentials:
        raise api_error(
            401,
            "UNAUTHORIZED",
            "Authentication required. Missing Bearer token in Authorization header.",
            _CHALLENGE,
        )
    try:
        return await authenticate_token(credentials.credentials)
    except jwt.ExpiredSignatureError as e:
        raise api_error(
            401,
            "TOKEN_EXPIRED",
            "Authentication token has expired. Please log in again.",
            _CHALLENGE,
        ) from e
    except jwt.PyJWTError as e:
        raise api_error(
            401, "INVALID_TOKEN", f"Invalid authentication token: {e}", _CHALLENGE
        ) from e


def require_roles(*allowed_roles: UserRole) -> Callable:
    """Create a FastAPI dependency that verifies the user possesses at least one allowed role."""

    async def role_checker(
        current_user: AuthenticatedUser = Depends(get_current_user),
    ) -> AuthenticatedUser:
        if current_user.role not in allowed_roles:
            role_names = ", ".join(r.value for r in allowed_roles)
            raise api_error(
                403,
                "FORBIDDEN",
                f"Access denied. Role '{current_user.role.value}' is not authorized. "
                f"Required role(s): {role_names}.",
            )
        return current_user

    return role_checker


require_authority = require_roles(UserRole.AUTHORITY, UserRole.SYSTEM)
require_responder = require_roles(UserRole.RESPONDER, UserRole.AUTHORITY, UserRole.SYSTEM)


async def require_demo_mode() -> None:
    """Hide demo-only tools completely unless this server runs in demo mode."""
    if not config.demo_mode():
        raise api_error(404, "NOT_FOUND", "Not found.")
