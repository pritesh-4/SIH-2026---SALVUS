"""Integration tests for Emergency Contact SMS dispatch and delivery tracking."""

import pytest
from httpx import AsyncClient

from app.auth.jwt_handler import UserRole, create_access_token
from app.models import IncidentCreate, IncidentSeverity, IncidentType
from app.services import incident_service, sms_service


@pytest.mark.asyncio
async def test_sos_dispatches_emergency_contact_sms(test_db):
    """Verify that creating an SOS incident resolves contacts and dispatches simulated SMS."""
    # 1. Seed citizen profile and emergency contact
    citizen_id = "cit-sms-test-1"
    await test_db.execute(
        """
        INSERT INTO citizen_profiles (
            id, emergency_id, full_name, phone, blood_group, is_verified, created_at, updated_at
        ) VALUES (
            ?, 'SLV-CIT-0001', 'Ramesh Kumar', '+919988776655', 'O+', 1,
            datetime('now'), datetime('now')
        )
        """,
        (citizen_id,),
    )
    contact_id = "ec-test-1"
    await test_db.execute(
        """
        INSERT INTO emergency_contacts (
            id, user_id, name, relationship, phone, is_primary, notify_on_sos,
            created_at, updated_at
        ) VALUES (
            ?, ?, 'Sunita Kumar', 'Spouse', '+919876543210', 1, 1,
            datetime('now'), datetime('now')
        )
        """,
        (contact_id, citizen_id),
    )
    await test_db.commit()

    # 2. Create SOS incident
    inc = await incident_service.create_incident(
        test_db,
        IncidentCreate(
            type=IncidentType.FLOOD,
            severity=IncidentSeverity.CRITICAL,
            description="Water entering ground floor",
            reporter_name="Ramesh Kumar",
            latitude=20.2961,
            longitude=85.8245,
            affected_count=2,
            is_sos=True,
        ),
        reporter_id=citizen_id,
    )

    # 3. Trigger emergency contact dispatch
    deliveries = await sms_service.dispatch_sos_emergency_contacts(test_db, inc.id)

    assert len(deliveries) == 1
    d = deliveries[0]
    assert d["contact_id"] == contact_id
    assert d["recipient_phone"] == "+919876543210"
    assert d["status"] == "SENT"
    assert d["is_demo"] is True

    # Verify recorded in notification_deliveries table
    cursor = await test_db.execute(
        "SELECT * FROM notification_deliveries WHERE incident_id = ?",
        (inc.id,),
    )
    rows = await cursor.fetchall()
    assert len(rows) == 1
    assert rows[0]["provider"] == "demo"
    assert rows[0]["is_demo"] == 1


@pytest.mark.asyncio
async def test_emergency_contact_sms_anti_spam_idempotency(test_db):
    """Verify that repeated dispatches for the same SOS do not send duplicate SMS."""
    citizen_id = "cit-sms-test-2"
    await test_db.execute(
        """
        INSERT INTO citizen_profiles (id, emergency_id, full_name, phone, created_at, updated_at)
        VALUES (?, 'SLV-CIT-0002', 'Ananya Das', '+919123456789', datetime('now'), datetime('now'))
        """,
        (citizen_id,),
    )
    await test_db.execute(
        """
        INSERT INTO emergency_contacts (
            id, user_id, name, relationship, phone, is_primary, notify_on_sos,
            created_at, updated_at
        ) VALUES (
            'ec-test-2', ?, 'Subhash Das', 'Father', '+919876500000', 1, 1,
            datetime('now'), datetime('now')
        )
        """,
        (citizen_id,),
    )
    await test_db.commit()

    inc = await incident_service.create_incident(
        test_db,
        IncidentCreate(
            type=IncidentType.STRUCTURAL,
            severity=IncidentSeverity.CRITICAL,
            description="Tin roof damaged",
            reporter_name="Ananya Das",
            latitude=20.3000,
            longitude=85.8000,
            affected_count=1,
            is_sos=True,
        ),
        reporter_id=citizen_id,
    )

    # First dispatch -> Dispatches SMS
    d1 = await sms_service.dispatch_sos_emergency_contacts(test_db, inc.id)
    assert len(d1) == 1

    # Second dispatch (e.g. User retried or page refreshed) -> Idempotency skips
    d2 = await sms_service.dispatch_sos_emergency_contacts(test_db, inc.id)
    assert len(d2) == 1

    # Ensure only 1 record in database
    cursor = await test_db.execute(
        "SELECT COUNT(*) as c FROM notification_deliveries WHERE incident_id = ?",
        (inc.id,),
    )
    row = await cursor.fetchone()
    assert row["c"] == 1


@pytest.mark.asyncio
async def test_non_sos_incident_does_not_trigger_contact_sms(test_db):
    """Verify standard hazard report or non-SOS incident does not notify emergency contacts."""
    inc = await incident_service.create_incident(
        test_db,
        IncidentCreate(
            type=IncidentType.FIRE,
            severity=IncidentSeverity.MEDIUM,
            description="Minor garbage fire near corner",
            reporter_name="Tester",
            latitude=20.2500,
            longitude=85.8000,
            affected_count=1,
            is_sos=False,
        ),
        reporter_id="cit-non-sos-user",
    )

    deliveries = await sms_service.dispatch_sos_emergency_contacts(test_db, inc.id)
    assert len(deliveries) == 0

    cursor = await test_db.execute(
        "SELECT COUNT(*) as c FROM notification_deliveries WHERE incident_id = ?",
        (inc.id,),
    )
    row = await cursor.fetchone()
    assert row["c"] == 0


@pytest.mark.asyncio
async def test_location_privacy_formatting():
    """Verify safe location formatting adheres to privacy and never leaks raw street address."""
    # Default without explicit high-precision consent
    loc_coarse = sms_service.format_safe_location(20.296123, 85.824567, None)
    assert loc_coarse == "Approx. 20.30°N, 85.82°E"

    # With explicit emergency_location consent
    loc_consented = sms_service.format_safe_location(
        20.296123,
        85.824567,
        '[{"id": "emergency_location", "value": true}]',
    )
    assert loc_consented == "20.296°N, 85.825°E"

    msg = sms_service.build_emergency_alert_message(
        citizen_name="Pritesh",
        safe_location=loc_consented,
        ticket_id="SV-9999",
    )
    assert "SALVUS EMERGENCY ALERT: Pritesh" in msg
    assert "Location: 20.296°N, 85.825°E" in msg
    assert "Ref: #SV-9999" in msg
    # Never leaks medical notes
    assert "medical" not in msg.lower()
    assert "blood" not in msg.lower()


@pytest.mark.asyncio
async def test_delivery_tracking_api_endpoint(client: AsyncClient, test_db):
    """Verify deliveries endpoint returns masked phone and truthful is_demo flag."""
    cit_user = "cit-delivery-api-user"
    cit_token = create_access_token(user_id=cit_user, role=UserRole.CITIZEN, name="Arun")

    # Insert incident and delivery
    await test_db.execute(
        """
        INSERT INTO incidents (
            id, ticket_id, type, severity, description, reporter_name, reporter_id,
            latitude, longitude, affected_count, is_sos, status, created_at, updated_at
        ) VALUES (
            'inc-del-1', 'SV-5555', 'flood', 'CRITICAL', 'Help', 'Arun', ?,
            20.3, 85.8, 1, 1, 'REPORTED', datetime('now'), datetime('now')
        )
        """,
        (cit_user,),
    )
    await test_db.execute(
        """
        INSERT INTO notification_deliveries (
            id, incident_id, channel, recipient_id, recipient_phone, provider,
            status, is_demo, dedup_key, created_at, updated_at
        ) VALUES (
            'del-1', 'inc-del-1', 'sms', 'ec-1', '+919876543210', 'demo',
            'SENT', 1, 'dedup:1', datetime('now'), datetime('now')
        )
        """,
    )
    await test_db.commit()

    res = await client.get(
        "/api/notifications/deliveries", headers={"Authorization": f"Bearer {cit_token}"}
    )
    assert res.status_code == 200
    data = res.json()["data"]
    assert len(data) == 1
    assert data[0]["is_demo"] is True
    assert data[0]["provider"] == "demo"
    assert data[0]["recipient_phone"] == "+91***3210"  # Protected masked phone
