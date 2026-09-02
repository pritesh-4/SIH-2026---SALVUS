"""Demo SMS Provider for Salvus.

Simulates external SMS dispatch for development, testing, and offline hackathon demos.
Truthfully reports `is_demo=True` and `SENT` status without falsely claiming actual
cellular carrier delivery.
"""

from __future__ import annotations

import logging
import uuid
from datetime import UTC, datetime
from typing import Any

from app.services.sms.base import SMSDeliveryStatus, SMSProvider, SMSResult

logger = logging.getLogger("salvus.sms.demo")


class DemoSMSProvider(SMSProvider):
    """Simulates realistic SMS delivery lifecycles without incurring carrier costs."""

    @property
    def provider_name(self) -> str:
        return "demo"

    def is_demo(self) -> bool:
        return True

    async def send_sms(
        self,
        recipient_phone: str,
        message: str,
        context: dict[str, Any] | None = None,
    ) -> SMSResult:
        """Simulate SMS transmission: QUEUED -> SENDING -> SENT."""
        simulated_id = f"demo-sms-{uuid.uuid4().hex[:10]}"
        now = datetime.now(UTC).isoformat()

        logger.info(
            f"[DEMO SMS] [SIMULATED DELIVERY] Destination: {recipient_phone} | "
            f"ID: {simulated_id} | Content: {message}"
        )

        # State transition simulated: Queued -> Sending -> Sent
        # Note: Status is SENT (simulated carrier transit), NOT DELIVERED,
        # because delivery confirmation requires an actual cellular network receipt.
        return SMSResult(
            success=True,
            provider="demo",
            status=SMSDeliveryStatus.SENT,
            recipient_phone=recipient_phone,
            message_id=simulated_id,
            error_message=None,
            is_demo=True,
            delivered_at=now,
        )
