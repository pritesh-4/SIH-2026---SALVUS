"""Cryptographic JWT token generation, verification, and role models for Salvus."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from enum import StrEnum
from typing import Any

import jwt
from pydantic import BaseModel, Field

from app.config import secret_key

ALGORITHM = "HS256"
# Raising this number signs everyone out. Tokens from before v2 could be minted by anyone.
TOKEN_VERSION = 2
# Citizens keep access for a week so a long emergency never locks them out of their own report.
CITIZEN_TOKEN_MINUTES = 60 * 24 * 7
STAFF_TOKEN_MINUTES = 60 * 12


def token_minutes_for(role: UserRole) -> int:
    return CITIZEN_TOKEN_MINUTES if role == UserRole.CITIZEN else STAFF_TOKEN_MINUTES


# ---------------------------------------------------------------------------
# Domain Roles & Auth Models
# ---------------------------------------------------------------------------


class UserRole(StrEnum):
    """Normalized security roles for RBAC authorization."""

    CITIZEN = "CITIZEN"
    AUTHORITY = "AUTHORITY"
    RESPONDER = "RESPONDER"
    SYSTEM = "SYSTEM"

    @classmethod
    def from_str(cls, value: str) -> UserRole:
        """Parse role from string case-insensitively."""
        normalized = value.strip().upper()
        for role in cls:
            if role.value == normalized:
                return role
        raise ValueError(f"Unknown role '{value}'. Must be one of {[r.value for r in cls]}")


class AuthenticatedUser(BaseModel):
    """Verified identity extracted from cryptographic JWT claims."""

    user_id: str = Field(description="Unique identity subject ID")
    role: UserRole = Field(description="Role claim determining RBAC access")
    name: str = Field(default="Anonymous", description="Human-readable actor name")
    email: str | None = Field(default=None, description="Authenticated user email address")
    scoped_incident_id: str | None = Field(
        default=None, description="Optional incident UUID scope for citizen ownership"
    )
    scoped_responder_id: str | None = Field(
        default=None, description="Optional responder UUID scope for responder operations"
    )
    session_id: str | None = Field(
        default=None, description="Login session; None for tokens issued to anonymous reporters"
    )
    credential_version: int = Field(
        default=0, description="Account credential version this token was issued under"
    )

    @property
    def is_authority(self) -> bool:
        return self.role in (UserRole.AUTHORITY, UserRole.SYSTEM)

    @property
    def is_responder(self) -> bool:
        return self.role == UserRole.RESPONDER

    @property
    def is_citizen(self) -> bool:
        return self.role == UserRole.CITIZEN

    @property
    def is_system(self) -> bool:
        return self.role == UserRole.SYSTEM


# ---------------------------------------------------------------------------
# Token Operations
# ---------------------------------------------------------------------------


def create_access_token(
    user_id: str,
    role: UserRole | str,
    name: str | None = None,
    email: str | None = None,
    scoped_incident_id: str | None = None,
    scoped_responder_id: str | None = None,
    session_id: str | None = None,
    credential_version: int = 0,
    expires_delta: timedelta | None = None,
) -> str:
    """Issue a cryptographically signed HMAC-SHA256 JWT access token."""
    role_enum = role if isinstance(role, UserRole) else UserRole.from_str(role)
    display_name = name or f"{role_enum.value.capitalize()} User"

    now = datetime.now(UTC)
    expire = now + (expires_delta or timedelta(minutes=token_minutes_for(role_enum)))

    to_encode: dict[str, Any] = {
        "v": TOKEN_VERSION,
        "sub": user_id,
        "role": role_enum.value,
        "name": display_name,
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }

    if email:
        to_encode["email"] = email

    if scoped_incident_id:
        to_encode["incident_id"] = scoped_incident_id
    if scoped_responder_id:
        to_encode["responder_id"] = scoped_responder_id

    if session_id:
        to_encode["sid"] = session_id
        to_encode["cv"] = credential_version

    return jwt.encode(to_encode, secret_key(), algorithm=ALGORITHM)


def verify_access_token(token: str) -> AuthenticatedUser:
    """Decode and cryptographically verify a JWT access token.

    Raises jwt.PyJWTError (ExpiredSignatureError, InvalidTokenError, etc.) on failure.
    """
    payload = jwt.decode(token, secret_key(), algorithms=[ALGORITHM])
    if payload.get("v") != TOKEN_VERSION:
        raise jwt.InvalidTokenError("Token was issued by an older version.")

    user_id = payload.get("sub")
    if not user_id:
        raise jwt.InvalidTokenError("Missing 'sub' subject claim in token payload.")

    raw_role = payload.get("role", UserRole.CITIZEN.value)
    try:
        role_enum = UserRole.from_str(raw_role)
    except ValueError as err:
        raise jwt.InvalidTokenError(str(err)) from err

    return AuthenticatedUser(
        user_id=str(user_id),
        role=role_enum,
        name=str(payload.get("name", "User")),
        email=payload.get("email"),
        scoped_incident_id=payload.get("incident_id"),
        scoped_responder_id=payload.get("responder_id"),
        session_id=payload.get("sid"),
        credential_version=payload.get("cv", 0),
    )
