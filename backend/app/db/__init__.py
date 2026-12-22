"""SQLite connections: one per request, so requests never share a transaction."""

from __future__ import annotations

import logging
import os
from contextlib import asynccontextmanager
from contextvars import ContextVar

import aiosqlite

logger = logging.getLogger("salvus.db")

DEFAULT_DATABASE_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "data", "salvus.db"
)
# How long a write waits for another request's write to finish.
BUSY_TIMEOUT_SECONDS = 15


def resolve_database_path() -> str:
    """Resolve database filepath from environment variables or standard defaults."""
    env_path = os.getenv("DATABASE_PATH") or os.getenv("DATABASE_URL")
    if env_path:
        # Strip sqlite:/// or sqlite:// prefix if present
        if env_path.startswith("sqlite:///"):
            env_path = env_path.replace("sqlite:///", "", 1)
        elif env_path.startswith("sqlite://"):
            env_path = env_path.replace("sqlite://", "", 1)
        return env_path
    return DEFAULT_DATABASE_PATH


class _RequestScope:
    """Holds the connection of one request; opened on first use."""

    connection: aiosqlite.Connection | None = None


# Used outside requests: startup, live connections and tests
_db_connection: aiosqlite.Connection | None = None
_db_path = ""
_request_scope: ContextVar[_RequestScope | None] = ContextVar("salvus_db_scope", default=None)


async def _connect(path: str) -> aiosqlite.Connection:
    db = await aiosqlite.connect(path, timeout=BUSY_TIMEOUT_SECONDS)
    db.row_factory = aiosqlite.Row
    await db.execute("PRAGMA foreign_keys=ON")
    return db


async def get_database() -> aiosqlite.Connection:
    """Return this request's connection, or the shared one outside a request."""
    if _db_connection is None:
        raise RuntimeError("Database not initialized. Call init_database() first.")
    scope = _request_scope.get()
    if scope is None:
        return _db_connection
    if scope.connection is None:
        scope.connection = await _connect(_db_path)
    return scope.connection


class DatabaseMiddleware:
    """Give each HTTP request its own connection, closed after its background tasks finish."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        holder = _RequestScope()
        token = _request_scope.set(holder)
        try:
            await self.app(scope, receive, send)
        finally:
            _request_scope.reset(token)
            if holder.connection:
                await holder.connection.close()


@asynccontextmanager
async def transaction(db: aiosqlite.Connection):
    """Run a block of reads and writes all-or-nothing, one writer at a time.

    Inside another transaction it simply joins that one.
    """
    if db.in_transaction:
        yield
        return
    await db.execute("BEGIN IMMEDIATE")
    try:
        yield
        await db.commit()
    except BaseException:
        await db.rollback()
        raise


async def init_database(db_path: str | None = None) -> aiosqlite.Connection:
    """Open the database, creating or upgrading it as needed."""
    global _db_connection, _db_path

    _db_path = os.path.abspath(db_path or resolve_database_path())
    os.makedirs(os.path.dirname(_db_path), exist_ok=True)

    _db_connection = await _connect(_db_path)
    # Readers and the writer do not block each other. The setting is stored in the file.
    await _db_connection.execute("PRAGMA journal_mode=WAL")

    from app.db.migrations import run_migrations

    await run_migrations(_db_connection)

    logger.info("SQLite database ready at %s", _db_path)
    return _db_connection


async def close_database() -> None:
    """Close the shared connection."""
    global _db_connection
    if _db_connection:
        await _db_connection.close()
        _db_connection = None
