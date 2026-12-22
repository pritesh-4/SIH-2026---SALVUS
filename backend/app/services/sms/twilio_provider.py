"""Twilio Production SMS Provider Adapter for Salvus.

Uses Twilio's async REST Messages API via httpx with HTTP Basic Authentication.
Configured via standard environment variables:
- TWILIO_ACCOUNT_SID
- TWILIO_AUTH_TOKEN
- TWILIO_FROM_NUMBER
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

import httpx

from app.services.sms.base import SMSDeliveryStatus, SMSProvider, SMSResult

logger = logging.getLogger("salvus.sms.twilio")


class TwilioSMSProvider(SMSProvider):
    """Production cellular carrier SMS provider via Twilio."""

    def __init__(
        self,
        account_sid: str,
        auth_token: str,
        from_number: str,
        timeout_seconds: float = 8.0,
    ):
        self.account_sid = account_sid.strip()
        self.auth_token = auth_token.strip()
        self.from_number = from_number.strip()
        self.timeout_seconds = timeout_seconds
        self.endpoint_url = (
            f"https://api.twilio.com/2010-04-01/Accounts/{self.account_sid}/Messages.json"
        )

    @property
    def provider_name(self) -> str:
        return "twilio"

    def is_demo(self) -> bool:
        return False

    async def send_sms(
        self,
        recipient_phone: str,
        message: str,
        context: dict[str, Any] | None = None,
    ) -> SMSResult:
        """Transmit real SMS to carrier network via Twilio Messages API."""
        masked_phone = (
            f"{recipient_phone[:3]}***{recipient_phone[-4:]}" if len(recipient_phone) > 7 else "***"
        )
        logger.info(
            f"[Twilio Provider] Dispatching real emergency SMS to {masked_phone} "
            f"from {self.from_number}"
        )

        payload = {
            "To": recipient_phone,
            "From": self.from_number,
            "Body": message,
        }

        try:
            async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
                response = await client.post(
                    self.endpoint_url,
                    data=payload,
                    auth=(self.account_sid, self.auth_token),
                )

            if response.status_code in (200, 201):
                data = response.json()
                sid = data.get("sid")
                raw_status = str(data.get("status", "sent")).lower()

                mapped_status = (
                    SMSDeliveryStatus.DELIVERED
                    if raw_status == "delivered"
                    else SMSDeliveryStatus.SENT
                    if raw_status in ("sent", "queued", "sending")
                    else SMSDeliveryStatus.QUEUED
                )

                logger.info(
                    f"[Twilio Provider] Dispatched message successfully: SID={sid}, "
                    f"Status={mapped_status.value}"
                )
                return SMSResult(
                    success=True,
                    provider="twilio",
                    status=mapped_status,
                    recipient_phone=recipient_phone,
                    message_id=sid,
                    error_message=None,
                    is_demo=False,
                    delivered_at=datetime.now(UTC).isoformat(),
                )

            error_data = {}
            try:
                error_data = response.json()
            except ValueError:
                pass
            err_msg = (
                f"Twilio HTTP {response.status_code}: "
                f"{error_data.get('message', response.text[:200])}"
            )
            logger.error(f"[Twilio Provider] Transmission failed: {err_msg}")
            return SMSResult(
                success=False,
                provider="twilio",
                status=SMSDeliveryStatus.FAILED,
                recipient_phone=recipient_phone,
                message_id=None,
                error_message=err_msg,
                is_demo=False,
                delivered_at=None,
            )

        except httpx.TimeoutException:
            err_msg = f"Twilio API request timed out after {self.timeout_seconds}s"
            logger.warning(f"[Twilio Provider] {err_msg}")
            return SMSResult(
                success=False,
                provider="twilio",
                status=SMSDeliveryStatus.FAILED,
                recipient_phone=recipient_phone,
                error_message=err_msg,
                is_demo=False,
            )
        except Exception as exc:
            err_msg = f"Twilio client error: {str(exc)}"
            logger.error(f"[Twilio Provider] Exception: {err_msg}", exc_info=True)
            return SMSResult(
                success=False,
                provider="twilio",
                status=SMSDeliveryStatus.FAILED,
                recipient_phone=recipient_phone,
                error_message=err_msg,
                is_demo=False,
            )
