"""Abstract Base Class and domain models for Salvus SMS Delivery Providers.

Defines the contract for real cellular messaging networks (Twilio) and
simulated demonstration environments (DemoSMSProvider).
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from enum import StrEnum
from typing import Any


class SMSDeliveryStatus(StrEnum):
    """Authoritative delivery states for external communication channels."""

    PENDING = "PENDING"
    QUEUED = "QUEUED"
    SENDING = "SENDING"
    SENT = "SENT"
    DELIVERED = "DELIVERED"
    FAILED = "FAILED"


@dataclass
class SMSResult:
    """Standardized response result from an SMS provider transmission attempt."""

    success: bool
    provider: str
    status: SMSDeliveryStatus
    recipient_phone: str
    message_id: str | None = None
    error_message: str | None = None
    is_demo: bool = True
    delivered_at: str | None = None

    def to_dict(self) -> dict[str, Any]:
        """Convert to dictionary for persistence/JSON metadata."""
        return {
            "success": self.success,
            "provider": self.provider,
            "status": self.status.value,
            "recipient_phone": self.recipient_phone,
            "message_id": self.message_id,
            "error_message": self.error_message,
            "is_demo": self.is_demo,
            "delivered_at": self.delivered_at,
        }


class SMSProvider(ABC):
    """Abstract SMS Delivery Provider Interface."""

    @property
    @abstractmethod
    def provider_name(self) -> str:
        """Name of the provider adapter (e.g. 'demo', 'twilio')."""
        ...

    @abstractmethod
    def is_demo(self) -> bool:
        """Return True if this provider simulates delivery without external billing."""
        ...

    @abstractmethod
    async def send_sms(
        self,
        recipient_phone: str,
        message: str,
        context: dict[str, Any] | None = None,
    ) -> SMSResult:
        """Transmit or simulate an SMS message to the given destination phone number.

        Guarantees:
        - Never raises unhandled exceptions to callers.
        - Returns a fully structured SMSResult with truthful delivery status.
        """
        ...
