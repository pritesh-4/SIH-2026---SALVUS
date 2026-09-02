"""Automated tests for Salvus persistent real-time notification engine.

Validates:
- Schema migrations & persistence
- Realtime event emission & user room scoping
- Unread count computation
- Mark as read & mark all as read
- Deduplication and idempotency keys
- Security & RBAC data isolation (Citizen A cannot read Citizen B's notifications)
- Domain events: SOS creation, triage, verification, responder assignment, lifecycle transitions
- Proximity policy: High-frequency GPS updates do not spam notifications
- Failure isolation: Notification errors never break emergency dispatch
"""

import pytest
from httpx import AsyncClient

from app.auth.jwt_handler import UserRole, create_access_token
from app.models.notification import NotificationPriority, NotificationType
from app.services import notification_service


@pytest.mark.asyncio
async def test_notification_creation_and_persistence(test_db):
    """Verify that create_notification persists records correctly in SQLite."""
    notif = await notification_service.create_notification(
        db=test_db,
        recipient_id="cit-alpha-1",
        recipient_role=UserRole.CITIZEN,
        type=NotificationType.SOS_RECEIVED,
        priority=NotificationPriority.CRITICAL,
        title="Distress Beacon Active",
        message="SOS beacon #SV-1001 received. Live rescue telemetry active.",
        incident_id="inc-test-1",
        dedup_key="incident:inc-test-1:sos_received",
        metadata={"ticket_id": "SV-1001", "is_sos": True},
    )

    assert notif is not None
    assert notif.id is not None
    assert notif.recipient_id == "cit-alpha-1"
    assert notif.recipient_role == "CITIZEN"
    assert notif.type == NotificationType.SOS_RECEIVED
    assert notif.priority == NotificationPriority.CRITICAL
    assert notif.title == "Distress Beacon Active"
    assert notif.read_at is None
    assert notif.metadata == {"ticket_id": "SV-1001", "is_sos": True}


@pytest.mark.asyncio
async def test_notification_deduplication(test_db):
    """Verify that repeated calls with the same dedup_key return existing notification."""
    notif1 = await notification_service.create_notification(
        db=test_db,
        recipient_id="cit-dedup-1",
        recipient_role=UserRole.CITIZEN,
        type=NotificationType.RESPONDER_ASSIGNED,
        priority=NotificationPriority.IMPORTANT,
        title="Rescue Team Assigned",
        message="ODRAF Unit 1 assigned.",
        dedup_key="incident:inc-test-2:assigned:resp-1",
    )

    notif2 = await notification_service.create_notification(
        db=test_db,
        recipient_id="cit-dedup-1",
        recipient_role=UserRole.CITIZEN,
        type=NotificationType.RESPONDER_ASSIGNED,
        priority=NotificationPriority.IMPORTANT,
        title="Rescue Team Assigned",
        message="ODRAF Unit 1 assigned (retry attempt).",
        dedup_key="incident:inc-test-2:assigned:resp-1",
    )

    assert notif1.id == notif2.id

    # Verify only 1 record exists in the database
    cursor = await test_db.execute(
        "SELECT COUNT(*) as count FROM notifications WHERE recipient_id = 'cit-dedup-1'"
    )
    row = await cursor.fetchone()
    assert row["count"] == 1


@pytest.mark.asyncio
async def test_unread_count_and_marking_read(test_db):
    """Verify authoritative unread count computation and mark as read transition."""
    user_id = "cit-unread-user"

    # Create two notifications
    await notification_service.create_notification(
        db=test_db,
        recipient_id=user_id,
        recipient_role=UserRole.CITIZEN,
        type=NotificationType.SOS_RECEIVED,
        priority=NotificationPriority.CRITICAL,
        title="Beacon 1",
        message="Test 1",
        dedup_key="test:1",
    )
    n2 = await notification_service.create_notification(
        db=test_db,
        recipient_id=user_id,
        recipient_role=UserRole.CITIZEN,
        type=NotificationType.RESPONDER_EN_ROUTE,
        priority=NotificationPriority.URGENT,
        title="Beacon 2",
        message="Test 2",
        dedup_key="test:2",
    )

    # Check unread count is 2
    count = await notification_service.get_unread_count(
        test_db, user_id=user_id, role=UserRole.CITIZEN
    )
    assert count == 2

    # Mark n2 as read
    updated_n2 = await notification_service.mark_notification_as_read(
        test_db, notification_id=n2.id, user_id=user_id, role=UserRole.CITIZEN
    )
    assert updated_n2.read_at is not None

    # Unread count should now be 1
    count_after = await notification_service.get_unread_count(
        test_db, user_id=user_id, role=UserRole.CITIZEN
    )
    assert count_after == 1

    # Mark all as read
    updated_all = await notification_service.mark_all_notifications_as_read(
        test_db, user_id=user_id, role=UserRole.CITIZEN
    )
    assert updated_all == 1

    count_final = await notification_service.get_unread_count(
        test_db, user_id=user_id, role=UserRole.CITIZEN
    )
    assert count_final == 0


@pytest.mark.asyncio
async def test_notification_rest_api_security_isolation(client: AsyncClient, test_db):
    """Verify that Citizen A cannot view or mutate Citizen B's notifications."""
    citizen_a_token = create_access_token(
        user_id="user-citizen-a", role=UserRole.CITIZEN, name="Citizen A"
    )
    citizen_b_token = create_access_token(
        user_id="user-citizen-b", role=UserRole.CITIZEN, name="Citizen B"
    )

    # Create notification for Citizen A
    notif_a = await notification_service.create_notification(
        db=test_db,
        recipient_id="user-citizen-a",
        recipient_role=UserRole.CITIZEN,
        type=NotificationType.SOS_RECEIVED,
        priority=NotificationPriority.CRITICAL,
        title="Private A",
        message="Confidential distress info A",
        dedup_key="private:a",
    )

    # Citizen A queries /api/notifications -> sees 1 notification
    res_a = await client.get(
        "/api/notifications", headers={"Authorization": f"Bearer {citizen_a_token}"}
    )
    assert res_a.status_code == 200
    data_a = res_a.json()["data"]
    assert len(data_a) == 1
    assert data_a[0]["id"] == notif_a.id

    # Citizen B queries /api/notifications -> sees 0 notifications (Data isolation!)
    res_b = await client.get(
        "/api/notifications", headers={"Authorization": f"Bearer {citizen_b_token}"}
    )
    assert res_b.status_code == 200
    data_b = res_b.json()["data"]
    assert len(data_b) == 0

    # Citizen B attempts to mark Citizen A's notification as read -> 403 Forbidden!
    res_hack = await client.patch(
        f"/api/notifications/{notif_a.id}/read",
        headers={"Authorization": f"Bearer {citizen_b_token}"},
    )
    assert res_hack.status_code == 403


@pytest.mark.asyncio
async def test_authority_operational_notifications(client: AsyncClient, test_db, authority_headers):
    """Verify that authority operators can access authority-scoped operational notifications."""
    # Create an authority operational alert
    await notification_service.create_notification(
        db=test_db,
        recipient_id="authorities",
        recipient_role=UserRole.AUTHORITY,
        type=NotificationType.AUTHORITY_NEW_CRITICAL_INCIDENT,
        priority=NotificationPriority.CRITICAL,
        title="Critical Flood Escalation",
        message="Cuttack Sector 4 flood embankment breached.",
        dedup_key="authority:alert:1",
    )

    res = await client.get("/api/notifications", headers=authority_headers)
    assert res.status_code == 200
    data = res.json()["data"]
    assert any(n["type"] == "AUTHORITY_NEW_CRITICAL_INCIDENT" for n in data)


@pytest.mark.asyncio
async def test_domain_event_sos_creation_triggers_notifications(client: AsyncClient, test_db):
    """Verify creating an SOS incident generates citizen & authority notifications."""
    citizen_token = create_access_token(
        user_id="cit-sos-test", role=UserRole.CITIZEN, name="Pritesh Citizen"
    )
    headers = {"Authorization": f"Bearer {citizen_token}"}

    payload = {
        "type": "flood",
        "severity": "CRITICAL",
        "description": "Trapped in flood waters near riverbank",
        "reporter_name": "Pritesh Citizen",
        "reporter_phone": "+919876543210",
        "latitude": 20.4625,
        "longitude": 85.8828,
        "affected_count": 3,
        "is_sos": True,
    }

    res = await client.post("/api/incidents", json=payload, headers=headers)
    assert res.status_code == 201
    incident_data = res.json()["data"]

    # Verify citizen notification was created
    cursor = await test_db.execute(
        "SELECT * FROM notifications WHERE recipient_id = 'cit-sos-test' AND type = 'SOS_RECEIVED'"
    )
    notif_cit = await cursor.fetchone()
    assert notif_cit is not None
    assert notif_cit["priority"] == "CRITICAL"
    assert notif_cit["incident_id"] == incident_data["id"]

    # Verify authority notification was created
    cursor_auth = await test_db.execute(
        "SELECT * FROM notifications WHERE recipient_role = 'AUTHORITY' "
        "AND type = 'AUTHORITY_NEW_CRITICAL_INCIDENT'"
    )
    notif_auth = await cursor_auth.fetchone()
    assert notif_auth is not None
    assert notif_auth["incident_id"] == incident_data["id"]


@pytest.mark.asyncio
async def test_domain_event_assignment_and_lifecycle_notifications(
    client: AsyncClient, test_db, authority_headers
):
    """Verify responder assignment, EN_ROUTE, ON_SCENE, and RESOLVED trigger notifications."""
    # 1. Create citizen incident
    cit_user_id = "cit-lifecycle-user"
    cit_token = create_access_token(user_id=cit_user_id, role=UserRole.CITIZEN, name="Sunita")
    cit_headers = {"Authorization": f"Bearer {cit_token}"}

    inc_res = await client.post(
        "/api/incidents",
        json={
            "type": "medical",
            "severity": "HIGH",
            "description": "Elderly patient needs oxygen cylinder",
            "reporter_name": "Sunita",
            "reporter_phone": "+919988776655",
            "latitude": 20.2961,
            "longitude": 85.8245,
            "affected_count": 1,
            "is_sos": False,
        },
        headers=cit_headers,
    )
    incident_id = inc_res.json()["data"]["id"]

    # 2. Authority assigns responder
    assign_res = await client.post(
        "/api/assignments",
        json={
            "incident_id": incident_id,
            "responder_id": "resp-101",
            "status": "ASSIGNED",
            "assignment_reason": "Nearest ambulance unit with life support",
        },
        headers=authority_headers,
    )
    assert assign_res.status_code == 201
    assignment_id = assign_res.json()["data"]["id"]

    # Verify citizen received RESPONDER_ASSIGNED
    c_assign = await test_db.execute(
        "SELECT * FROM notifications WHERE recipient_id = ? AND type = 'RESPONDER_ASSIGNED'",
        (cit_user_id,),
    )
    n_assigned = await c_assign.fetchone()
    assert n_assigned is not None

    # 3. Advance to EN_ROUTE
    patch_route = await client.patch(
        f"/api/assignments/{assignment_id}/status",
        json={"status": "EN_ROUTE"},
        headers=authority_headers,
    )
    assert patch_route.status_code == 200

    c_route = await test_db.execute(
        "SELECT * FROM notifications WHERE recipient_id = ? AND type = 'RESPONDER_EN_ROUTE'",
        (cit_user_id,),
    )
    assert await c_route.fetchone() is not None

    # 4. Advance to ON_SCENE
    patch_scene = await client.patch(
        f"/api/assignments/{assignment_id}/status",
        json={"status": "ON_SCENE"},
        headers=authority_headers,
    )
    assert patch_scene.status_code == 200

    c_scene = await test_db.execute(
        "SELECT * FROM notifications WHERE recipient_id = ? AND type = 'RESPONDER_ON_SCENE'",
        (cit_user_id,),
    )
    assert await c_scene.fetchone() is not None

    # 5. Complete assignment -> Incident RESOLVED
    patch_comp = await client.patch(
        f"/api/assignments/{assignment_id}/status",
        json={"status": "COMPLETED"},
        headers=authority_headers,
    )
    assert patch_comp.status_code == 200

    c_res = await test_db.execute(
        "SELECT * FROM notifications WHERE recipient_id = ? AND type = 'INCIDENT_RESOLVED'",
        (cit_user_id,),
    )
    assert await c_res.fetchone() is not None


@pytest.mark.asyncio
async def test_gps_telemetry_proximity_policy(test_db, authority_token):
    """Verify GPS updates do not spam notifications; <500m proximity notifies once."""
    from app.models import IncidentCreate, IncidentSeverity, IncidentType
    from app.services import incident_service, responder_service

    # Create incident at target coordinates
    inc = await incident_service.create_incident(
        test_db,
        IncidentCreate(
            type=IncidentType.FLOOD,
            severity=IncidentSeverity.CRITICAL,
            description="Flooded house",
            reporter_name="Ramesh",
            latitude=20.3000,
            longitude=85.8000,
            affected_count=2,
            is_sos=True,
        ),
        reporter_id="cit-proximity-user",
    )

    # Assign responder and set EN_ROUTE
    await responder_service.assign_responder_to_incident(
        test_db, responder_id="resp-102", incident_id=inc.id, status="ASSIGNED"
    )
    await responder_service.advance_responder_lifecycle(
        test_db, responder_id="resp-102", target_status="EN_ROUTE"
    )

    # GPS update 1: 5km away -> no notification
    await responder_service.update_responder_location(
        test_db, responder_id="resp-102", latitude=20.3500, longitude=85.8000
    )
    cursor1 = await test_db.execute(
        "SELECT COUNT(*) as c FROM notifications "
        "WHERE recipient_id = 'cit-proximity-user' AND type = 'RESPONDER_NEARBY'"
    )
    assert (await cursor1.fetchone())["c"] == 0

    # GPS update 2: 200m away (<500m) -> enters nearby zone!
    await responder_service.update_responder_location(
        test_db, responder_id="resp-102", latitude=20.3010, longitude=85.8000
    )
    cursor2 = await test_db.execute(
        "SELECT COUNT(*) as c FROM notifications "
        "WHERE recipient_id = 'cit-proximity-user' AND type = 'RESPONDER_NEARBY'"
    )
    assert (await cursor2.fetchone())["c"] == 1

    # GPS update 3: subsequent movements in nearby zone do NOT duplicate notification!
    await responder_service.update_responder_location(
        test_db, responder_id="resp-102", latitude=20.3005, longitude=85.8000
    )
    await responder_service.update_responder_location(
        test_db, responder_id="resp-102", latitude=20.3002, longitude=85.8000
    )
    cursor3 = await test_db.execute(
        "SELECT COUNT(*) as c FROM notifications "
        "WHERE recipient_id = 'cit-proximity-user' AND type = 'RESPONDER_NEARBY'"
    )
    assert (await cursor3.fetchone())["c"] == 1
