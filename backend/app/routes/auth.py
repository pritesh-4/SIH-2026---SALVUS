"""Registration, login, logout and the caller's own account."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request
from pydantic import AfterValidator, BaseModel, Field, StringConstraints

from app.auth.dependencies import get_current_user
from app.auth.jwt_handler import AuthenticatedUser, UserRole
from app.db import get_database
from app.errors import api_error
from app.realtime.socket_manager import disconnect_user
from app.security.rate_limiter import (
    client_address,
    failed_logins_by_account,
    failed_logins_by_address,
    registrations,
)
from app.services import user_service

router = APIRouter(prefix="/api/auth", tags=["auth"])


# ---------------------------------------------------------------------------
# Request / Response Models
# ---------------------------------------------------------------------------


def _fits_bcrypt(password: str) -> str:
    if len(password.encode("utf-8")) > 72:
        raise ValueError("Password is too long (72 bytes at most).")
    return password


Email = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, to_lower=True, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
    ),
]
NewPassword = Annotated[str, Field(min_length=10), AfterValidator(_fits_bcrypt)]
FullName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class LoginRequest(BaseModel):
    """Credential-based login request."""

    email: str = Field(description="User email address")
    password: str = Field(description="User password")
    portal: Literal[UserRole.CITIZEN, UserRole.AUTHORITY] | None = Field(
        default=None,
        description="Side to open. Every account may open the citizen one. Default: its own role",
    )


class RegisterRequest(BaseModel):
    """Citizen sign-up. Other roles are created by an authority through /api/users."""

    email: Email
    password: NewPassword
    full_name: FullName


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: NewPassword


class LoginUserResponse(BaseModel):
    """Safe user profile returned after authentication."""

    id: str
    email: str
    full_name: str
    role: str


class LoginResponse(BaseModel):
    """Response payload for a new login session."""

    access_token: str
    token_type: str = "bearer"
    user: LoginUserResponse
    expires_in: int


class UserProfileResponse(BaseModel):
    """Current authenticated user profile and capability scopes."""

    success: bool = True
    user: AuthenticatedUser
    permissions: list[str]


def _get_permissions_for_role(role: UserRole) -> list[str]:
    """Derive list of granted system permissions for a role."""
    if role == UserRole.AUTHORITY:
        return [
            "incidents:read_all",
            "incidents:mutate_status",
            "triage:analyze",
            "triage:verify",
            "triage:adjust",
            "assignments:create",
            "assignments:mutate_status",
            "responders:assign",
            "responders:mutate_status",
            "responders:update_location",
            "shelters:mutate",
            "simulation:control",
            "socket:join_authorities",
        ]
    if role == UserRole.RESPONDER:
        return [
            "assignments:read_assigned",
            "assignments:mutate_status_own",
            "responders:update_location_own",
            "responders:advance_lifecycle_own",
            "socket:join_mission_scope",
        ]
    if role == UserRole.CITIZEN:
        return [
            "incidents:create",
            "incidents:read_own",
            "incidents:cancel_own",
            "hazards:read",
            "shelters:read",
            "routes:read",
            "socket:join_own_incident",
        ]
    if role == UserRole.SYSTEM:
        return ["*"]
    return []


async def _login_response(db, user: dict, role: UserRole | None = None) -> LoginResponse:
    role = role or UserRole.from_str(user["role"])
    token, expires_in = await user_service.start_session(db, user, role)
    return LoginResponse(
        access_token=token,
        user=LoginUserResponse(
            id=user["id"], email=user["email"], full_name=user["full_name"], role=role
        ),
        expires_in=expires_in,
    )


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@router.post("/register", status_code=201, response_model=LoginResponse)
async def register(payload: RegisterRequest, request: Request):
    """Create a citizen account and log it in."""
    registrations.check_rate_limit(client_address(request))
    db = await get_database()
    try:
        user = await user_service.create_user(
            db, email=payload.email, password=payload.password, full_name=payload.full_name
        )
    except user_service.EmailTakenError as e:
        raise api_error(
            409, "EMAIL_TAKEN", "An account with this email address already exists."
        ) from e
    return await _login_response(db, user)


@router.post("/login", response_model=LoginResponse)
async def login(payload: LoginRequest, request: Request):
    """Authenticate with email and password.

    Every failure returns the same 401, so it does not reveal which emails have accounts.
    """
    address = client_address(request)
    account = user_service.normalize_email(payload.email)
    failed_logins_by_address.ensure_allowed(address)
    failed_logins_by_account.ensure_allowed(account)

    db = await get_database()
    user = await user_service.authenticate_user(db, payload.email, payload.password)
    if not user:
        failed_logins_by_address.record(address)
        failed_logins_by_account.record(account)
        raise api_error(
            401,
            "AUTHENTICATION_FAILED",
            "Invalid email or password.",
            {"WWW-Authenticate": "Bearer"},
        )
    if payload.portal == UserRole.AUTHORITY and user["role"] != UserRole.AUTHORITY:
        raise api_error(
            403,
            "NOT_A_COORDINATOR",
            "This email is not a coordinator account. Sign in as a citizen, or ask a coordinator "
            "to add you on the Team page.",
        )
    return await _login_response(db, user, payload.portal)


@router.post("/logout")
async def logout(user: AuthenticatedUser = Depends(get_current_user)):
    """End this login session. Other devices stay signed in."""
    db = await get_database()
    await user_service.end_session(db, user)
    return {"success": True}


@router.post("/change-password", response_model=LoginResponse)
async def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Set a new password, sign out every session, and return a fresh token for this one."""
    address = client_address(request)
    failed_logins_by_address.ensure_allowed(address)
    db = await get_database()
    account = (
        await user_service.authenticate_user(db, user.email, payload.current_password)
        if user.email
        else None
    )
    if not account:
        failed_logins_by_address.record(address)
        raise api_error(400, "WRONG_PASSWORD", "The current password is not correct.")
    account = await user_service.update_user(db, account["id"], password=payload.new_password)
    await disconnect_user(account["id"])
    return await _login_response(db, account, user.role)


@router.get("/me", response_model=UserProfileResponse)
async def get_current_user_profile(user: AuthenticatedUser = Depends(get_current_user)):
    """Retrieve verified profile, role claims, and granted permissions of the caller."""
    return UserProfileResponse(user=user, permissions=_get_permissions_for_role(user.role))
