"""In-memory rate limits for abuse-prone endpoints.

shortcut: counts live in this process only, move them to a shared store before running
more than one server instance.
"""

from __future__ import annotations

import os
import time

from fastapi import Request

from app import config
from app.errors import api_error


class RateLimiter:
    """Allow at most `max_requests` per caller within a sliding window of seconds."""

    def __init__(self, max_requests: int, window_seconds: int, action: str):
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self.action = action
        self._history: dict[str, list[float]] = {}
        self._last_cleanup = time.time()

    def _recent(self, identifier: str, now: float) -> list[float]:
        cutoff = now - self.window_seconds
        return [t for t in self._history.get(identifier, []) if t > cutoff]

    def _cleanup(self, now: float) -> None:
        if now - self._last_cleanup < 30.0:
            return
        self._history = {key: kept for key in self._history if (kept := self._recent(key, now))}
        self._last_cleanup = now

    def ensure_allowed(self, identifier: str) -> None:
        """Raise 429 if the caller has used up the limit, without counting this call."""
        now = time.time()
        recent = self._recent(identifier, now)
        if len(recent) >= self.max_requests:
            retry_after = int(self.window_seconds - (now - recent[0])) + 1
            raise api_error(
                429,
                "RATE_LIMIT_EXCEEDED",
                f"Too many {self.action}. Please try again in {retry_after} seconds.",
                {"Retry-After": str(retry_after)},
            )

    def record(self, identifier: str) -> None:
        now = time.time()
        self._cleanup(now)
        self._history[identifier] = [*self._recent(identifier, now), now]

    def check_rate_limit(self, identifier: str) -> None:
        """Count this call, raising 429 if it is over the limit."""
        self.ensure_allowed(identifier)
        self.record(identifier)

    def reset(self) -> None:
        self._history.clear()


attachment_uploads = RateLimiter(
    int(os.getenv("ATTACHMENT_RATE_LIMIT_MAX", "10")),
    int(os.getenv("ATTACHMENT_RATE_LIMIT_WINDOW_SECONDS", "60")),
    "photo uploads",
)
# Only failures count. The per-account limit is higher so that nobody can cheaply lock a
# dispatcher out of their own account from another address.
failed_logins_by_address = RateLimiter(10, 300, "failed login attempts")
failed_logins_by_account = RateLimiter(50, 300, "failed login attempts")
# Generous because many phones can share one mobile-network address.
registrations = RateLimiter(30, 3600, "new accounts")

ALL_LIMITERS = (
    attachment_uploads,
    failed_logins_by_address,
    failed_logins_by_account,
    registrations,
)


def client_address(request: Request) -> str:
    """The caller's network address.

    X-Forwarded-For is not read here because callers can write anything into it. Behind a proxy,
    set CLIENT_IP_HEADER to the header that the proxy itself overwrites.
    """
    header = config.client_ip_header()
    reported = request.headers.get(header, "").strip() if header else ""
    if reported:
        return reported
    return request.client.host if request.client else "unknown"


def get_client_identifier(request: Request, user_id: str | None = None) -> str:
    """Rate-limit key: the account if known, otherwise the network address."""
    return f"user:{user_id}" if user_id else f"ip:{client_address(request)}"
