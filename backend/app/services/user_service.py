"""User accounts: lookup, credentials, sessions and administration."""

from __future__ import annotations

import asyncio
import logging
import uuid
from datetime import UTC, datetime, timedelta

import aiosqlite

from app import config
from app.auth.jwt_handler import (
    AuthenticatedUser,
    UserRole,
    create_access_token,
    token_minutes_for,
)
from app.auth.password import hash_password, verify_password

logger = logging.getLogger("salvus.users")

_PUBLIC_COLUMNS = "id, email, full_name, role, is_active, responder_id, created_at, updated_at"
# Compared against when the email is unknown, so both failures take equally long.
_DUMMY_HASH = "$2b$12$4bRTOC1CK5CKFiC0Guiiauu/mZ0PvuCUnhH2fuvdatLM/MAZ969Nm"


class EmailTakenError(Exception):
    """Another account already uses this email address."""


def _now() -> str:
    return datetime.now(UTC).isoformat()


def normalize_email(email: str) -> str:
    return email.strip().lower()


def _to_dict(row: aiosqlite.Row) -> dict:
    return {**dict(row), "is_active": bool(row["is_active"])}


async def get_user_by_email(db: aiosqlite.Connection, email: str) -> dict | None:
    """Look up an account, including its password hash, by email address."""
    cursor = await db.execute("SELECT * FROM users WHERE email = ?", (normalize_email(email),))
    row = await cursor.fetchone()
    return _to_dict(row) if row else None


async def get_user_by_id(db: aiosqlite.Connection, user_id: str) -> dict | None:
    cursor = await db.execute(f"SELECT {_PUBLIC_COLUMNS} FROM users WHERE id = ?", (user_id,))
    row = await cursor.fetchone()
    return _to_dict(row) if row else None


async def list_users(db: aiosqlite.Connection, role: str | None = None) -> list[dict]:
    where, params = ("WHERE role = ?", (role,)) if role else ("", ())
    cursor = await db.execute(
        f"SELECT {_PUBLIC_COLUMNS} FROM users {where} ORDER BY created_at DESC", params
    )
    return [_to_dict(r) for r in await cursor.fetchall()]


async def authenticate_user(db: aiosqlite.Connection, email: str, password: str) -> dict | None:
    """Return the account if the credentials are right and it is active; otherwise None.

    Deliberately does not say which check failed, so callers cannot discover who has an account.
    """
    user = await get_user_by_email(db, email)
    password_hash = user.pop("password_hash") if user else _DUMMY_HASH
    # bcrypt is slow on purpose; a thread keeps it from stalling every other request
    matches = await asyncio.to_thread(verify_password, password, password_hash)
    return user if user and matches and user["is_active"] else None


async def create_user(
    db: aiosqlite.Connection,
    *,
    email: str,
    password: str,
    full_name: str,
    role: UserRole = UserRole.CITIZEN,
    responder_id: str | None = None,
) -> dict:
    """Create an account. Raises EmailTakenError if the address is already registered."""
    user_id = f"usr-{uuid.uuid4().hex}"
    password_hash = await asyncio.to_thread(hash_password, password)
    now = _now()
    try:
        await db.execute(
            """
            INSERT INTO users (id, email, password_hash, full_name, role, is_active,
                responder_id, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)
            """,
            (
                user_id,
                normalize_email(email),
                password_hash,
                full_name,
                role.value,
                responder_id,
                now,
                now,
            ),
        )
        await db.commit()
    except aiosqlite.IntegrityError as err:
        await db.rollback()
        if "users.email" in str(err):
            raise EmailTakenError(email) from err
        raise
    return await get_user_by_id(db, user_id)


async def create_staff(
    db: aiosqlite.Connection,
    *,
    email: str,
    password: str,
    full_name: str,
    role: UserRole,
    responder_id: str | None = None,
) -> dict:
    """Create a staff login. A citizen account with this address becomes the staff account.

    Its password is replaced and its sessions end: addresses are not verified at sign-up, so
    whoever registered this one must not get staff rights by knowing the old password.
    """
    details = {"password": password, "full_name": full_name, "responder_id": responder_id}
    existing = await get_user_by_email(db, email)
    if existing and existing["role"] == UserRole.CITIZEN:
        return await update_user(db, existing["id"], role=role, is_active=True, **details)
    return await create_user(db, email=email, role=role, **details)


async def update_user(
    db: aiosqlite.Connection,
    user_id: str,
    *,
    role: UserRole | None = None,
    full_name: str | None = None,
    is_active: bool | None = None,
    responder_id: str | None = None,
    password: str | None = None,
) -> dict | None:
    """Change an account. Deactivating it or setting a password ends all of its sessions."""
    changes: dict[str, object] = {}
    if role is not None:
        changes["role"] = role.value
    if full_name is not None:
        changes["full_name"] = full_name
    if is_active is not None:
        changes["is_active"] = int(is_active)
    if responder_id is not None:
        changes["responder_id"] = responder_id
    if password is not None:
        changes["password_hash"] = await asyncio.to_thread(hash_password, password)

    ends_sessions = is_active is False or password is not None
    assignments = [f"{column} = ?" for column in changes] + ["updated_at = ?"]
    if ends_sessions:
        assignments.append("credential_version = credential_version + 1")
    await db.execute(
        f"UPDATE users SET {', '.join(assignments)} WHERE id = ?",
        (*changes.values(), _now(), user_id),
    )
    await db.commit()
    return await get_user_by_id(db, user_id)


async def start_session(db: aiosqlite.Connection, user: dict, role: UserRole) -> tuple[str, int]:
    """Issue a login token for the account's own role, or for the citizen side of any account.

    Returns the token and its lifetime in seconds.
    """
    cursor = await db.execute("SELECT credential_version FROM users WHERE id = ?", (user["id"],))
    row = await cursor.fetchone()
    token = create_access_token(
        user_id=user["id"],
        role=role,
        name=user["full_name"],
        email=user["email"],
        scoped_responder_id=user["responder_id"],
        session_id=uuid.uuid4().hex,
        credential_version=row["credential_version"],
    )
    return token, token_minutes_for(role) * 60


async def end_session(db: aiosqlite.Connection, user: AuthenticatedUser) -> None:
    """Revoke the login session this token belongs to; other devices stay signed in."""
    if not user.session_id:
        return
    now = datetime.now(UTC)
    expires_at = (now + timedelta(minutes=token_minutes_for(user.role))).isoformat()
    # Expired tokens are rejected by their own date, so their entries are no longer needed.
    await db.execute("DELETE FROM revoked_sessions WHERE expires_at < ?", (now.isoformat(),))
    await db.execute(
        "INSERT OR IGNORE INTO revoked_sessions (session_id, expires_at) VALUES (?, ?)",
        (user.session_id, expires_at),
    )
    await db.commit()


async def bootstrap_admin(db: aiosqlite.Connection) -> bool:
    """Create the first authority account from the environment. Does nothing once one exists.

    The public demo account does not count: a demo server's owner needs a login of their own.
    """
    email, password = config.bootstrap_admin_credentials()
    cursor = await db.execute(
        "SELECT 1 FROM users WHERE role = 'AUTHORITY' AND is_active = 1 "
        "AND email NOT LIKE '%@salvus.demo'"
    )
    if await cursor.fetchone():
        return False
    if not email or not password:
        logger.warning(
            "There is no authority account except a demo one. "
            "Set BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD, then restart."
        )
        return False
    try:
        await create_staff(
            db,
            email=email,
            password=password,
            full_name="Command Administrator",
            role=UserRole.AUTHORITY,
        )
    except EmailTakenError:
        logger.error("BOOTSTRAP_ADMIN_EMAIL belongs to another staff account. Use another one.")
        return False
    logger.info("Created the first authority account from the environment.")
    return True
