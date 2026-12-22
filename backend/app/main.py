"""Salvus API — FastAPI application entrypoint.

Run with:
    uvicorn app.main:combined_asgi_app --reload --host 0.0.0.0 --port 8000
"""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager

import socketio
from fastapi import FastAPI, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from starlette.exceptions import HTTPException as StarletteHTTPException

from app import config
from app.db import DatabaseMiddleware, close_database, init_database
from app.db.seed import cleanup_legacy_demo_records, disable_demo_accounts, seed_database
from app.middleware import (
    CorrelationIdMiddleware,
    PayloadLimitMiddleware,
    RequestLoggingMiddleware,
    SecurityHeadersMiddleware,
    dispatch_error_handler,
    generic_exception_handler,
    http_exception_handler,
    validation_exception_handler,
)
from app.realtime.socket_manager import sio
from app.routes.assignments import router as assignments_router
from app.routes.attachments import router as attachments_router
from app.routes.auth import router as auth_router
from app.routes.hazards import router as hazards_router
from app.routes.health import router as health_router
from app.routes.incidents import router as incidents_router
from app.routes.notifications import router as notifications_router
from app.routes.places import router as places_router
from app.routes.profile import router as profile_router
from app.routes.responders import router as responders_router
from app.routes.routing import router as routing_router
from app.routes.shelters import router as shelters_router
from app.routes.simulation import router as simulation_router
from app.routes.triage import router as triage_router
from app.routes.users import router as users_router
from app.services.mission_service import DispatchError
from app.services.user_service import bootstrap_admin

logger = logging.getLogger("salvus")


# ---------------------------------------------------------------------------
# Application lifecycle
# ---------------------------------------------------------------------------


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup / shutdown lifecycle manager."""
    config.validate_startup()
    db = await init_database()

    if config.demo_mode():
        logger.warning("DEMO_MODE is on: demo logins and simulation tools are available.")
        await seed_database(db)
    else:
        await disable_demo_accounts(db)
        await cleanup_legacy_demo_records(db)
    await bootstrap_admin(db)

    logger.info("Salvus backend is ready.")
    yield

    await close_database()


# ---------------------------------------------------------------------------
# FastAPI application
# ---------------------------------------------------------------------------

app = FastAPI(
    title="Salvus API",
    description="Salvus Disaster Intelligence & Rescue Coordination Platform Backend",
    version="0.1.0",
    lifespan=lifespan,
)

# --- Middleware (Executed in reverse order of addition) ---
app.add_middleware(DatabaseMiddleware)
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(PayloadLimitMiddleware)
app.add_middleware(RequestLoggingMiddleware)
app.add_middleware(CorrelationIdMiddleware)

# --- CORS ---
app.add_middleware(
    CORSMiddleware,
    **config.cors_settings(),
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Request-ID"],
)


# --- Error handlers ---
app.add_exception_handler(RequestValidationError, validation_exception_handler)
app.add_exception_handler(DispatchError, dispatch_error_handler)
app.add_exception_handler(HTTPException, http_exception_handler)
app.add_exception_handler(StarletteHTTPException, http_exception_handler)
app.add_exception_handler(Exception, generic_exception_handler)

# --- Routes ---
app.include_router(auth_router)
app.include_router(assignments_router)
app.include_router(attachments_router)
app.include_router(hazards_router)
app.include_router(health_router)
app.include_router(incidents_router)
app.include_router(notifications_router)
app.include_router(places_router)
app.include_router(profile_router)
app.include_router(responders_router)
app.include_router(routing_router)
app.include_router(shelters_router)

app.include_router(simulation_router)
app.include_router(triage_router)
app.include_router(users_router)


@app.get("/")
async def root():
    """Root endpoint — service identification."""
    return {
        "status": "online",
        "service": "Salvus API",
        "version": "0.1.0",
        "docs": "/docs",
        "health": "/health",
    }


# ---------------------------------------------------------------------------
# Combined ASGI app (FastAPI + Socket.IO on the same port)
# ---------------------------------------------------------------------------

combined_asgi_app = socketio.ASGIApp(sio, app)
