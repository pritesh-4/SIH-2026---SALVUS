"""Unit tests for SMS Provider Abstraction and Adapters."""

from unittest.mock import AsyncMock, patch

import httpx
import pytest

from app.services.sms.base import SMSDeliveryStatus
from app.services.sms.demo_provider import DemoSMSProvider
from app.services.sms.factory import get_sms_provider
from app.services.sms.twilio_provider import TwilioSMSProvider


@pytest.mark.asyncio
async def test_demo_sms_provider():
    """Verify DemoSMSProvider simulates SMS transmission and explicitly marks is_demo=True."""
    provider = DemoSMSProvider()
    assert provider.is_demo() is True
    assert provider.provider_name == "demo"

    res = await provider.send_sms(
        recipient_phone="+919876543210",
        message="SALVUS TEST ALERT: Distress beacon active.",
    )

    assert res.success is True
    assert res.is_demo is True
    assert res.provider == "demo"
    assert res.status == SMSDeliveryStatus.SENT  # Never falsely claims carrier DELIVERED
    assert res.recipient_phone == "+919876543210"
    assert res.message_id.startswith("demo-sms-")
    assert res.error_message is None


@pytest.mark.asyncio
async def test_twilio_sms_provider_success():
    """Verify TwilioSMSProvider parses successful API responses."""
    provider = TwilioSMSProvider(
        account_sid="ACmockedaccountsid1234567890",
        auth_token="mockedauthtoken1234567890",
        from_number="+15550001111",
    )
    assert provider.is_demo() is False
    assert provider.provider_name == "twilio"

    mock_response = httpx.Response(
        status_code=201,
        json={
            "sid": "SMmockedsid999",
            "status": "queued",
            "to": "+919876543210",
            "from": "+15550001111",
        },
        request=httpx.Request("POST", "https://api.twilio.com"),
    )

    with patch.object(httpx.AsyncClient, "post", new_callable=AsyncMock) as mock_post:
        mock_post.return_value = mock_response

        res = await provider.send_sms(
            recipient_phone="+919876543210",
            message="SALVUS REAL TEST",
        )

        assert res.success is True
        assert res.is_demo is False
        assert res.provider == "twilio"
        assert res.message_id == "SMmockedsid999"
        assert res.status in (SMSDeliveryStatus.QUEUED, SMSDeliveryStatus.SENT)


@pytest.mark.asyncio
async def test_twilio_sms_provider_failure():
    """Verify TwilioSMSProvider gracefully handles carrier API errors."""
    provider = TwilioSMSProvider(
        account_sid="ACmockedaccountsid1234567890",
        auth_token="mockedauthtoken1234567890",
        from_number="+15550001111",
    )

    mock_response = httpx.Response(
        status_code=400,
        json={"code": 21211, "message": "The 'To' number is not a valid phone number."},
        request=httpx.Request("POST", "https://api.twilio.com"),
    )

    with patch.object(httpx.AsyncClient, "post", new_callable=AsyncMock) as mock_post:
        mock_post.return_value = mock_response

        res = await provider.send_sms(
            recipient_phone="invalid-phone",
            message="SALVUS FAIL TEST",
        )

        assert res.success is False
        assert res.is_demo is False
        assert res.status == SMSDeliveryStatus.FAILED
        assert "not a valid phone number" in res.error_message


def test_factory_fallback(monkeypatch):
    """Verify factory safely falls back to Demo when Twilio credentials are missing."""
    monkeypatch.setenv("SMS_PROVIDER", "twilio")
    monkeypatch.delenv("TWILIO_ACCOUNT_SID", raising=False)
    monkeypatch.delenv("TWILIO_AUTH_TOKEN", raising=False)

    provider = get_sms_provider(force_refresh=True)
    assert isinstance(provider, DemoSMSProvider)
    assert provider.is_demo() is True


def test_factory_real_provider(monkeypatch):
    """Verify factory initializes TwilioSMSProvider when credentials are valid."""
    monkeypatch.setenv("SMS_PROVIDER", "twilio")
    monkeypatch.setenv("TWILIO_ACCOUNT_SID", "ACtest123")
    monkeypatch.setenv("TWILIO_AUTH_TOKEN", "authtoken123")
    monkeypatch.setenv("TWILIO_FROM_NUMBER", "+15551234567")

    provider = get_sms_provider(force_refresh=True)
    assert isinstance(provider, TwilioSMSProvider)
    assert provider.is_demo() is False
