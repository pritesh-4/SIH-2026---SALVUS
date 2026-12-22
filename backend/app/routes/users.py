"""Account administration for authorities: responder and authority logins."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, model_validator

from app.auth.dependencies import require_authority
from app.auth.jwt_handler import AuthenticatedUser, UserRole
from app.db import get_database
from app.errors import api_error, responder_not_found
from app.realtime.socket_manager import disconnect_user
from app.routes.auth import Email, FullName, NewPassword
from app.services import responder_service, user_service

router = APIRouter(prefix="/api/users", tags=["users"])


class AccountResponse(BaseModel):
    id: str
    email: str
    full_name: str
    role: str
    is_active: bool
    responder_id: str | None
    created_at: str
    updated_at: str


class AccountSingleResponse(BaseModel):
    success: bool = True
    data: AccountResponse


class AccountListResponse(BaseModel):
    success: bool = True
    data: list[AccountResponse]
    count: int


class AccountCreate(BaseModel):
    email: Email
    password: NewPassword
    full_name: FullName
    role: Literal["RESPONDER", "AUTHORITY"]
    responder_id: str | None = None

    @model_validator(mode="after")
    def _unit_matches_role(self):
        if (self.role == "RESPONDER") != bool(self.responder_id):
            raise ValueError("responder_id is required for responders and only for responders.")
        return self


class AccountUpdate(BaseModel):
    full_name: FullName | None = None
    is_active: bool | None = None
    responder_id: str | None = None
    password: NewPassword | None = None


async def _require_unit(db, responder_id: str) -> None:
    if not await responder_service.get_responder_by_id(db, responder_id):
        raise responder_not_found(responder_id)


@router.get("", response_model=AccountListResponse)
async def list_accounts(
    role: UserRole | None = Query(None, description="Only accounts with this role"),
    user: AuthenticatedUser = Depends(require_authority),
):
    db = await get_database()
    accounts = await user_service.list_users(db, role.value if role else None)
    return AccountListResponse(data=accounts, count=len(accounts))


@router.post("", status_code=201, response_model=AccountSingleResponse)
async def create_account(
    payload: AccountCreate, user: AuthenticatedUser = Depends(require_authority)
):
    """Create a responder login linked to a unit, or another authority login.

    A citizen account with this address becomes the staff account, with the new password.
    """
    db = await get_database()
    if payload.responder_id:
        await _require_unit(db, payload.responder_id)
    was_citizen = await user_service.get_user_by_email(db, payload.email)
    try:
        account = await user_service.create_staff(
            db,
            email=payload.email,
            password=payload.password,
            full_name=payload.full_name,
            role=UserRole(payload.role),
            responder_id=payload.responder_id,
        )
    except user_service.EmailTakenError as e:
        raise api_error(
            409, "EMAIL_TAKEN", "An account with this email address already exists."
        ) from e
    if was_citizen:
        await disconnect_user(account["id"])
    return AccountSingleResponse(data=account)


@router.patch("/{user_id}", response_model=AccountSingleResponse)
async def update_account(
    user_id: str,
    payload: AccountUpdate,
    user: AuthenticatedUser = Depends(require_authority),
):
    """Rename, relink, deactivate or reset the password of an account."""
    db = await get_database()
    target = await user_service.get_user_by_id(db, user_id)
    if not target:
        raise api_error(404, "USER_NOT_FOUND", f"No account found with ID '{user_id}'.")
    if user_id == user.user_id and payload.is_active is False:
        raise api_error(400, "SELF_LOCKOUT", "You cannot deactivate your own account.")
    if payload.responder_id:
        if target["role"] != UserRole.RESPONDER:
            raise api_error(400, "NOT_A_RESPONDER", "Only responder accounts have a unit.")
        await _require_unit(db, payload.responder_id)

    account = await user_service.update_user(db, user_id, **payload.model_dump())
    if payload.is_active is False or payload.password or payload.responder_id:
        await disconnect_user(user_id)
    return AccountSingleResponse(data=account)
