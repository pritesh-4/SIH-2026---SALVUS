"""Database schema migrations for Salvus.

Each migration runs once, in order, inside a transaction; the last one applied is recorded in
SQLite's own `user_version`. To change the schema, append a function to MIGRATIONS. Never edit
one that has already shipped.
"""

from __future__ import annotations

import logging

import aiosqlite

logger = logging.getLogger("salvus.db")


async def _add_column(db: aiosqlite.Connection, table: str, column: str, definition: str) -> None:
    """Add a column unless the table already has it."""
    cursor = await db.execute(f"PRAGMA table_info({table})")
    if column not in {row[1] for row in await cursor.fetchall()}:
        await db.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


async def _baseline(db: aiosqlite.Connection) -> None:
    """Everything up to the first numbered version.

    Uses IF NOT EXISTS because databases created before numbering already have these tables.
    """

    # 0. Users Table (Authentication Foundation)
    await db.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            email TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            full_name TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'CITIZEN',
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
    """)

    # 1. Incidents Table
    await db.execute("""
        CREATE TABLE IF NOT EXISTS incidents (
            id TEXT PRIMARY KEY,
            ticket_id TEXT UNIQUE NOT NULL,
            type TEXT NOT NULL,
            severity TEXT NOT NULL DEFAULT 'MEDIUM',
            description TEXT NOT NULL DEFAULT '',
            reporter_name TEXT NOT NULL DEFAULT 'Anonymous',
            reporter_phone TEXT,
            reporter_id TEXT,
            latitude REAL NOT NULL,
            longitude REAL NOT NULL,
            affected_count INTEGER NOT NULL DEFAULT 1,
            is_sos INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'NEW',
            ai_state TEXT NOT NULL DEFAULT 'NOT_STARTED',
            triage_hash TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
    """)

    # 2. Incident Audit Events Table
    await db.execute("""
        CREATE TABLE IF NOT EXISTS incident_events (
            id TEXT PRIMARY KEY,
            incident_id TEXT NOT NULL,
            event_type TEXT NOT NULL,
            previous_status TEXT,
            new_status TEXT,
            actor TEXT NOT NULL DEFAULT 'system',
            metadata TEXT,
            created_at TEXT NOT NULL,
            FOREIGN KEY (incident_id) REFERENCES incidents(id) ON DELETE CASCADE
        )
    """)

    # 3. Responders Fleet Table
    await db.execute("""
        CREATE TABLE IF NOT EXISTS responders (
            id TEXT PRIMARY KEY,
            unit_name TEXT NOT NULL,
            team_lead TEXT NOT NULL,
            vehicle_type TEXT NOT NULL,
            capability TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'AVAILABLE',
            latitude REAL NOT NULL,
            longitude REAL NOT NULL,
            radio_channel TEXT NOT NULL,
            max_capacity INTEGER NOT NULL DEFAULT 6,
            current_load INTEGER NOT NULL DEFAULT 0,
            assigned_incident_id TEXT,
            last_seen TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (assigned_incident_id) REFERENCES incidents(id) ON DELETE SET NULL
        )
    """)

    # 4. Shelters Table
    await db.execute("""
        CREATE TABLE IF NOT EXISTS shelters (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            address TEXT NOT NULL,
            latitude REAL NOT NULL,
            longitude REAL NOT NULL,
            total_beds INTEGER NOT NULL,
            available_beds INTEGER NOT NULL,
            occupancy_rate TEXT NOT NULL DEFAULT '0%',
            supplies_status TEXT NOT NULL DEFAULT 'ADEQUATE',
            status TEXT NOT NULL DEFAULT 'OPEN',
            amenities TEXT NOT NULL DEFAULT '[]',
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
    """)

    # 5. AI Triage Assessments Table (Full Decision Support Audit Trail)
    await db.execute("""
        CREATE TABLE IF NOT EXISTS ai_triage_assessments (
            id TEXT PRIMARY KEY,
            incident_id TEXT NOT NULL,
            provider TEXT NOT NULL,
            model TEXT NOT NULL,
            assessment TEXT NOT NULL,
            confidence REAL NOT NULL,
            review_status TEXT NOT NULL DEFAULT 'PENDING',
            operator_adjustments TEXT,
            operator_id TEXT,
            created_at TEXT NOT NULL,
            reviewed_at TEXT,
            FOREIGN KEY (incident_id) REFERENCES incidents(id) ON DELETE CASCADE
        )
    """)

    # 6. Responder Assignments Table
    await db.execute("""
        CREATE TABLE IF NOT EXISTS assignments (
            id TEXT PRIMARY KEY,
            incident_id TEXT NOT NULL,
            responder_id TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'PROPOSED',
            assigned_by TEXT NOT NULL DEFAULT 'authority',
            assigned_at TEXT NOT NULL,
            accepted_at TEXT,
            started_at TEXT,
            nearby_at TEXT,
            arrived_at TEXT,
            completed_at TEXT,
            cancelled_at TEXT,
            score REAL,
            score_breakdown TEXT,
            assignment_reason TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (incident_id) REFERENCES incidents(id) ON DELETE CASCADE,
            FOREIGN KEY (responder_id) REFERENCES responders(id) ON DELETE CASCADE
        )
    """)

    # Column migrations if table already existed without amenities or nearby_at
    await _add_column(db, "shelters", "amenities", "TEXT NOT NULL DEFAULT '[]'")

    await _add_column(db, "assignments", "nearby_at", "TEXT")

    await _add_column(db, "incidents", "reporter_id", "TEXT")

    await _add_column(db, "incidents", "ai_state", "TEXT NOT NULL DEFAULT 'NOT_STARTED'")

    await _add_column(db, "incidents", "triage_hash", "TEXT")

    # 7. Incident Attachments Table (Evidence Photos)
    await db.execute("""
        CREATE TABLE IF NOT EXISTS incident_attachments (
            id TEXT PRIMARY KEY,
            incident_id TEXT NOT NULL,
            storage_key TEXT NOT NULL,
            secure_url TEXT NOT NULL,
            thumbnail_url TEXT,
            original_filename TEXT NOT NULL,
            mime_type TEXT NOT NULL,
            size_bytes INTEGER NOT NULL,
            width INTEGER,
            height INTEGER,
            checksum TEXT NOT NULL,
            uploaded_at TEXT NOT NULL,
            uploaded_by TEXT NOT NULL DEFAULT 'citizen',
            status TEXT NOT NULL DEFAULT 'AVAILABLE',
            FOREIGN KEY (incident_id) REFERENCES incidents(id) ON DELETE CASCADE
        )
    """)

    await _add_column(db, "incident_attachments", "thumbnail_url", "TEXT")

    # 8. Citizen Profiles Table (Real User Identity Foundation)
    await db.execute("""
        CREATE TABLE IF NOT EXISTS citizen_profiles (
            id TEXT PRIMARY KEY,
            emergency_id TEXT UNIQUE NOT NULL,
            full_name TEXT NOT NULL,
            phone TEXT,
            email TEXT,
            registered_address TEXT,
            blood_group TEXT NOT NULL DEFAULT 'UNKNOWN',
            avatar_initials TEXT,
            avatar_url TEXT,
            medical_info TEXT,
            privacy_settings TEXT,
            medications_note TEXT,
            is_verified INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
    """)

    await _add_column(db, "citizen_profiles", "privacy_settings", "TEXT")

    await _add_column(db, "citizen_profiles", "medications_note", "TEXT")

    # 9. Emergency Contacts Table (Emergency Readiness Layer)
    await db.execute("""
        CREATE TABLE IF NOT EXISTS emergency_contacts (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            name TEXT NOT NULL,
            relationship TEXT NOT NULL,
            phone TEXT NOT NULL,
            priority INTEGER NOT NULL DEFAULT 1,
            is_primary INTEGER NOT NULL DEFAULT 0,
            notify_on_sos INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES citizen_profiles(id) ON DELETE CASCADE
        )
    """)

    # 10. Idempotency Keys Table (Guarantees at-most-once emergency mutation)
    await db.execute("""
        CREATE TABLE IF NOT EXISTS idempotency_keys (
            key TEXT PRIMARY KEY,
            resource_type TEXT NOT NULL,
            resource_id TEXT NOT NULL,
            request_payload TEXT,
            created_at TEXT NOT NULL
        )
    """)

    # 11. Persistent Notifications Table (Authoritative Real-Time Engine)
    await db.execute("""
        CREATE TABLE IF NOT EXISTS notifications (
            id TEXT PRIMARY KEY,
            recipient_id TEXT NOT NULL,
            recipient_role TEXT NOT NULL,
            type TEXT NOT NULL,
            priority TEXT NOT NULL DEFAULT 'INFO',
            title TEXT NOT NULL,
            message TEXT NOT NULL,
            incident_id TEXT,
            assignment_id TEXT,
            metadata TEXT,
            read_at TEXT,
            dedup_key TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
    """)

    # 12. Notification Deliveries Table (External Delivery State Tracking & Audit Trail)
    await db.execute("""
        CREATE TABLE IF NOT EXISTS notification_deliveries (
            id TEXT PRIMARY KEY,
            notification_id TEXT,
            incident_id TEXT,
            channel TEXT NOT NULL,
            recipient_id TEXT,
            recipient_phone TEXT,
            provider TEXT NOT NULL,
            status TEXT NOT NULL,
            is_demo INTEGER NOT NULL DEFAULT 1,
            dedup_key TEXT,
            error_message TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
    """)

    # Indexes for high-performance spatial, status & identity queries
    await db.execute("CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status)")
    await db.execute(
        "CREATE INDEX IF NOT EXISTS idx_incidents_coords ON incidents(latitude, longitude)"
    )
    await db.execute(
        "CREATE INDEX IF NOT EXISTS idx_incident_events_incident_id ON incident_events(incident_id)"
    )
    await db.execute(
        "CREATE INDEX IF NOT EXISTS idx_incidents_created_at ON incidents(created_at DESC)"
    )
    await db.execute(
        "CREATE INDEX IF NOT EXISTS idx_incidents_active_sos ON incidents(reporter_id, is_sos) "
        "WHERE status NOT IN ('RESOLVED', 'CANCELLED')"
    )
    await db.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_incidents_unique_active_sos "
        "ON incidents(reporter_id) "
        "WHERE is_sos = 1 AND reporter_id IS NOT NULL AND status NOT IN ('RESOLVED', 'CANCELLED')"
    )
    await db.execute("CREATE INDEX IF NOT EXISTS idx_responders_status ON responders(status)")
    await db.execute(
        "CREATE INDEX IF NOT EXISTS idx_responders_assigned ON responders(assigned_incident_id)"
    )
    await db.execute("CREATE INDEX IF NOT EXISTS idx_shelters_status ON shelters(status)")
    await db.execute(
        "CREATE INDEX IF NOT EXISTS idx_ai_triage_incident_id ON ai_triage_assessments(incident_id)"
    )
    await db.execute(
        "CREATE INDEX IF NOT EXISTS idx_assignments_incident ON assignments(incident_id)"
    )
    await db.execute(
        "CREATE INDEX IF NOT EXISTS idx_assignments_responder ON assignments(responder_id)"
    )
    await db.execute("CREATE INDEX IF NOT EXISTS idx_assignments_status ON assignments(status)")
    # Concurrency invariants: At most one active assignment per incident and per responder
    await db.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_assignments_active_incident "
        "ON assignments(incident_id) "
        "WHERE status IN ('PROPOSED', 'ASSIGNED', 'EN_ROUTE', 'NEARBY', 'ON_SCENE')"
    )
    await db.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_assignments_active_responder "
        "ON assignments(responder_id) "
        "WHERE status IN ('PROPOSED', 'ASSIGNED', 'EN_ROUTE', 'NEARBY', 'ON_SCENE')"
    )
    await db.execute(
        "CREATE INDEX IF NOT EXISTS idx_incident_attachments_incident_id "
        "ON incident_attachments(incident_id)"
    )
    await db.execute(
        "CREATE INDEX IF NOT EXISTS idx_incident_attachments_checksum "
        "ON incident_attachments(checksum)"
    )
    await db.execute(
        "CREATE INDEX IF NOT EXISTS idx_citizen_profiles_emergency_id "
        "ON citizen_profiles(emergency_id)"
    )
    await db.execute(
        "CREATE INDEX IF NOT EXISTS idx_emergency_contacts_user_id ON emergency_contacts(user_id)"
    )
    await db.execute(
        "CREATE INDEX IF NOT EXISTS idx_idempotency_resource "
        "ON idempotency_keys(resource_type, resource_id)"
    )
    await db.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email)")
    await db.execute("CREATE INDEX IF NOT EXISTS idx_users_role ON users(role)")

    # Notification Engine Indexes
    await db.execute(
        "CREATE INDEX IF NOT EXISTS idx_notifications_recipient_unread "
        "ON notifications(recipient_id, read_at)"
    )
    await db.execute(
        "CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created "
        "ON notifications(recipient_id, created_at DESC)"
    )
    await db.execute(
        "CREATE INDEX IF NOT EXISTS idx_notifications_role_created "
        "ON notifications(recipient_role, created_at DESC)"
    )
    await db.execute(
        "CREATE INDEX IF NOT EXISTS idx_notifications_incident ON notifications(incident_id)"
    )
    await db.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedup "
        "ON notifications(recipient_id, dedup_key) "
        "WHERE dedup_key IS NOT NULL"
    )

    await db.execute(
        "CREATE INDEX IF NOT EXISTS idx_deliveries_incident_id "
        "ON notification_deliveries(incident_id)"
    )
    await db.execute(
        "CREATE INDEX IF NOT EXISTS idx_deliveries_recipient_id "
        "ON notification_deliveries(recipient_id)"
    )
    await db.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_deliveries_dedup "
        "ON notification_deliveries(dedup_key) WHERE dedup_key IS NOT NULL"
    )


async def _accounts(db: aiosqlite.Connection) -> None:
    """Login sessions that can be ended, and responder accounts linked to a unit."""
    await _add_column(db, "users", "credential_version", "INTEGER NOT NULL DEFAULT 0")
    await _add_column(
        db, "users", "responder_id", "TEXT REFERENCES responders(id) ON DELETE SET NULL"
    )
    await db.execute("""
        CREATE TABLE revoked_sessions (
            session_id TEXT PRIMARY KEY,
            expires_at TEXT NOT NULL
        )
    """)


async def _repair_missions(db: aiosqlite.Connection) -> None:
    """Undo what older versions left behind: half-moved missions and stored copies of reports."""
    active = "('PROPOSED', 'ASSIGNED', 'EN_ROUTE', 'NEARBY', 'ON_SCENE')"
    working = "('ASSIGNED', 'EN_ROUTE', 'NEARBY', 'ON_SCENE')"
    # A closed incident has no unit at work
    await db.execute(
        f"UPDATE assignments SET status = CASE (SELECT status FROM incidents "
        f"WHERE id = incident_id) WHEN 'RESOLVED' THEN 'COMPLETED' ELSE 'CANCELLED' END "
        f"WHERE status IN {active} AND incident_id IN "
        f"(SELECT id FROM incidents WHERE status IN ('RESOLVED', 'CANCELLED'))"
    )
    # The assignment decides what its incident and unit are doing
    await db.execute(
        f"UPDATE incidents SET status = COALESCE((SELECT status FROM assignments "
        f"WHERE incident_id = incidents.id AND status IN {working}), 'VERIFIED') "
        f"WHERE status IN {working} OR id IN "
        f"(SELECT incident_id FROM assignments WHERE status IN {working})"
    )
    await db.execute(
        f"UPDATE responders SET assigned_incident_id = (SELECT incident_id FROM assignments "
        f"WHERE responder_id = responders.id AND status IN {working})"
    )
    await db.execute(
        f"UPDATE responders SET status = COALESCE((SELECT status FROM assignments "
        f"WHERE responder_id = responders.id AND status IN {working}), 'AVAILABLE') "
        f"WHERE status != 'OFFLINE'"
    )
    # Only the key is needed to recognise a retry
    await db.execute("UPDATE idempotency_keys SET request_payload = NULL")


MIGRATIONS = [_baseline, _accounts, _repair_missions]


async def run_migrations(db: aiosqlite.Connection) -> None:
    """Bring the database up to the newest version."""
    cursor = await db.execute("PRAGMA user_version")
    current = (await cursor.fetchone())[0]
    for version, migrate in enumerate(MIGRATIONS[current:], start=current + 1):
        await db.execute("BEGIN IMMEDIATE")
        try:
            await migrate(db)
            await db.execute(f"PRAGMA user_version = {version}")
            await db.commit()
        except BaseException:
            await db.rollback()
            raise
        logger.info("Applied database migration %d (%s)", version, migrate.__name__.strip("_"))
