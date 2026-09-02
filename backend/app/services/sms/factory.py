"""Factory for resolving and instantiating the active SMS Provider."""

from __future__ import annotations

import logging
import os

from app.services.sms.base import SMSProvider
from app.services.sms.demo_provider import DemoSMSProvider
from app.services.sms.twilio_provider import TwilioSMSProvider

logger = logging.getLogger("salvus.sms.factory")

_cached_provider: SMSProvider | None = None


def get_sms_provider(force_refresh: bool = False) -> SMSProvider:
    """Resolve and return the configured SMSProvider.

    Environment variables:
        SMS_PROVIDER: "demo" (default) or "twilio"
        TWILIO_ACCOUNT_SID: Twilio Account SID
        TWILIO_AUTH_TOKEN: Twilio Auth Token
        TWILIO_FROM_NUMBER: Sender phone number
    """
    global _cached_provider

    if _cached_provider is not None and not force_refresh:
        return _cached_provider

    provider_choice = os.getenv("SMS_PROVIDER", "demo").strip().lower()

    if provider_choice == "twilio":
        account_sid = os.getenv("TWILIO_ACCOUNT_SID", "").strip()
        auth_token = os.getenv("TWILIO_AUTH_TOKEN", "").strip()
        from_number = os.getenv("TWILIO_FROM_NUMBER", "").strip()

        if account_sid and auth_token and from_number:
            logger.info(f"[SMS Factory] Initialized TwilioSMSProvider with sender: {from_number}")
            _cached_provider = TwilioSMSProvider(
                account_sid=account_sid,
                auth_token=auth_token,
                from_number=from_number,
            )
            return _cached_provider
        else:
            logger.warning(
                "[SMS Factory] SMS_PROVIDER=twilio specified, but required credentials "
                "(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER) are incomplete. "
                "Falling back safely to DemoSMSProvider."
            )

    logger.info("[SMS Factory] Active provider: DemoSMSProvider (Simulated delivery)")
    _cached_provider = DemoSMSProvider()
    return _cached_provider
