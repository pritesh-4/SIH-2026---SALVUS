"""Runtime settings read from environment variables.

Values are read when asked for, not at import, so tests and deployments can change them freely.
"""

from __future__ import annotations

import logging
import os
import re
import secrets

from dotenv import load_dotenv

load_dotenv()

logger = logging.getLogger("salvus.config")

MIN_SECRET_KEY_LENGTH = 32

# Development only: a new key per process, so tokens never outlive the server that signed them.
_ephemeral_secret_key = secrets.token_hex(32)


def _flag(name: str) -> bool:
    return os.getenv(name, "").strip().lower() in ("true", "1", "yes")


def environment() -> str:
    return os.getenv("ENVIRONMENT", "development").strip().lower()


def is_production() -> bool:
    return environment() == "production"


def demo_mode() -> bool:
    """Whether demo accounts, demo data and the simulation tools are available."""
    if os.getenv("DEMO_MODE", "").strip():
        return _flag("DEMO_MODE")
    # AUTO_SEED is the older name; it never turns demo tools on in production.
    return _flag("AUTO_SEED") and not is_production()


def secret_key() -> str:
    return os.getenv("SECRET_KEY", "").strip() or _ephemeral_secret_key


def client_ip_header() -> str:
    """Header in which a trusted proxy reports the caller's address, e.g. CF-Connecting-IP."""
    return os.getenv("CLIENT_IP_HEADER", "").strip()


def bootstrap_admin_credentials() -> tuple[str, str]:
    return (
        os.getenv("BOOTSTRAP_ADMIN_EMAIL", "").strip(),
        os.getenv("BOOTSTRAP_ADMIN_PASSWORD", ""),
    )


def cors_settings() -> dict:
    """Which web origins may call the API, as arguments for CORSMiddleware."""
    raw = os.getenv("CORS_ORIGIN", "").strip()
    if not raw:
        # Safe default when unset: local dev origins + regex for Vercel and Render deployments
        origins = [
            "http://localhost:5173",
            "http://localhost:3000",
            "http://localhost:4173",
            "http://localhost:8000",
            "http://127.0.0.1:5173",
            "http://127.0.0.1:3000",
            "http://127.0.0.1:4173",
            "http://127.0.0.1:8000",
        ]
        return {
            "allow_origins": origins,
            "allow_origin_regex": r"https://.*(\.vercel\.app|\.onrender\.com)",
            "allow_credentials": True,
        }

    origins = [item.strip() for item in raw.split(",") if item.strip()]
    if "*" in origins or raw == "*":
        return {
            "allow_origins": ["*"],
            "allow_origin_regex": None,
            "allow_credentials": False,
        }
    return {
        "allow_origins": origins,
        "allow_origin_regex": None,
        "allow_credentials": True,
    }


def is_allowed_origin(origin: str | None) -> bool:
    """The same rule for live connections, which CORSMiddleware does not cover."""
    allowed = cors_settings()
    regex = allowed["allow_origin_regex"]
    return (
        "*" in allowed["allow_origins"]
        or origin in allowed["allow_origins"]
        or bool(regex and origin and re.fullmatch(regex, origin))
    )


def validate_startup() -> None:
    """Stop a production server that would start in an unsafe state."""
    if is_production() and len(os.getenv("SECRET_KEY", "").strip()) < MIN_SECRET_KEY_LENGTH:
        raise RuntimeError(
            f"SECRET_KEY must be set to at least {MIN_SECRET_KEY_LENGTH} random characters "
            "in production."
        )
    if not os.getenv("SECRET_KEY", "").strip():
        logger.warning("SECRET_KEY is not set: every restart will sign all users out.")
