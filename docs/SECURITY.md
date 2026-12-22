# SECURITY.md — Security, RBAC & Privacy Governance

This document details the authentication protocols, role-based access controls (RBAC), middleware security hardening, location privacy protections, PII sanitization, and compliance boundaries in Salvus.

---

## 1. Authentication Architecture

Salvus uses signed JSON Web Tokens (HS256, `backend/app/auth/jwt_handler.py`) that belong to a login session:

- **Lifetime:** 7 days for citizens, so a long emergency never locks them out; 12 hours for staff.
- **Checked on every request:** the account must exist and be active, and the session must not be ended. Role and unit are read from the account, so changes apply at once.
- **Ending sessions:** logout ends one session. Changing a password or deactivating an account ends all of them and cuts live connections.
- **Anonymous reporters** get a token that only covers the incident they just reported.
- **Brute force:** repeated failed logins are blocked per network address and per account.
- **Signing key:** production refuses to start without a `SECRET_KEY` of 32+ characters. Development uses a new random key per start.

### Demo mode

The demo passwords are public in this repository. `DEMO_MODE=true` turns on the demo logins, sample data and simulation tools. Without it, those tools return 404 and accounts that still have a demo password are locked at startup.

### First authority account

Set `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD`. The account is created once, if no active authority exists besides the public demo one. A citizen account with that address becomes the authority account, with the configured password. All other staff accounts are created through `/api/users`.

### One email, two sides

An account has one role. A staff account can also sign in on the citizen side: that session's token says `CITIZEN` and never gets staff rights, so going back needs a new sign-in with the password. A citizen cannot open the staff side.

---

## 2. Role-Based Access Control (RBAC) Matrix

Salvus defines four explicit operational roles:

| Permission / Action                                                  |  `CITIZEN`  |  `RESPONDER`  | `AUTHORITY` | `SYSTEM` |
| :------------------------------------------------------------------- | :---------: | :-----------: | :---------: | :------: |
| **Create Distress SOS Beacon** (`POST /api/incidents`)               |     ✅      |      ✅       |     ✅      |    ✅    |
| **Cancel Own Active Incident** (`PATCH /api/incidents/{id}/status`)  |  ✅ (Own)   |      ❌       |     ✅      |    ✅    |
| **Verify / Resolve Incidents** (`PATCH /api/incidents/{id}/status`)  |     ❌      |      ❌       |     ✅      |    ✅    |
| **Trigger AI Triage Analysis** (`POST /api/triage/analyze/{id}`)     |     ❌      |      ❌       |     ✅      |    ✅    |
| **Approve / Adjust AI Triage** (`POST /api/triage/verify/{id}`)      |     ❌      |      ❌       |     ✅      |    ✅    |
| **Create Responder Assignment** (`POST /api/assignments`)            |     ❌      |      ❌       |     ✅      |    ✅    |
| **Advance Assignment Status** (`PATCH /api/assignments/{id}/status`) |     ❌      | ✅ (Own Unit) |     ✅      |    ✅    |
| **Update GPS Telemetry** (`POST /api/responders/{id}/location`)      |     ❌      | ✅ (Own Unit) |     ✅      |    ✅    |
| **Mutate Shelter Bed Capacity** (`PATCH /api/shelters/{id}`)         |     ❌      |      ❌       |     ✅      |    ✅    |
| **Subscribe to `authorities` Socket Room**                           |     ❌      |      ❌       |     ✅      |    ✅    |
| **Subscribe to `incident:{id}` Socket Room**                         | ✅ (Scoped) |  ✅ (Scoped)  |     ✅      |    ✅    |
| **Fleet Simulation Controls** (`/api/simulation/*`, demo mode only)  |     ❌      |      ❌       |     ✅      |    ✅    |
| **Manage Accounts** (`/api/users`)                                   |     ❌      |      ❌       |     ✅      |    ✅    |
| **Read Incidents, Assignments and Units**                            |  ✅ (Own)   | ✅ (Own Unit) |     ✅      |    ✅    |

---

## 3. Realtime Socket.IO Room Authorization

Socket connections and room subscriptions enforce strict cryptographic verification:

1. **Handshake:** clients send their token as `auth: { token }`. Tokens in the URL are not accepted, because URLs end up in logs. Only origins allowed by `CORS_ORIGIN` may connect.
2. **`authorities`:** authority accounts only.
3. **`incident:{id}`:** the citizen who reported it, units assigned to it, and authorities.
4. **`user:{id}`:** that account and authorities. Any other channel name is refused.

The same rules decide who may read an incident over HTTP. They live in `backend/app/auth/access.py`.

---

## 4. Defensive Middleware Hardening

```
Client Request
      ↓
[CorrelationIdMiddleware]    ──► Injects / Propagates 'X-Request-ID'
      ↓
[RequestLoggingMiddleware]  ──► Logs Client IP, Method, Route & Latency
      ↓
[PayloadLimitMiddleware]     ──► Rejects payloads > 5 MB (HTTP 413)
      ↓
[SecurityHeadersMiddleware]  ──► Injects HSTS, CSP, X-Frame-Options, etc.
      ↓
[CORSMiddleware]             ──► Enforces validated CORS origins
      ↓
FastAPI Router Handlers
```

### Injected Security Headers:

- `X-Content-Type-Options: nosniff` (Prevents MIME-sniffing exploits)
- `X-Frame-Options: DENY` (Mitigates clickjacking attacks)
- `X-XSS-Protection: 1; mode=block` (Enforces legacy browser XSS filters)
- `Referrer-Policy: strict-origin-when-cross-origin` (Prevents referrer leaks)
- `Strict-Transport-Security: max-age=31536000; includeSubDomains` (Enforces HTTPS in production)

---

## 5. Location Privacy & Telemetry Bounds

Salvus adheres to a strict emergency-only location tracking principle (`src/lib/location.js`):

- **On-Demand Only for Hazards:** Standard hazard reporting uses a single, one-off location query. Continuous GPS background polling is strictly forbidden.
- **Emergency-Only High Precision:** Continuous high-accuracy GPS tracking (`watchEmergencyLocation()`) is activated **strictly upon explicit user SOS confirmation**.
- **Instant Teardown on Resolution:** When an incident transitions to `RESOLVED` or `CANCELLED`, all browser geolocation watch handles are immediately unregistered.
- **Human-Readable Accuracy Tiers:** Raw meter errors are translated into operational ratings (`High Precision ±15m`, `Good Accuracy ±50m`, `Approximate ±200m`, `Cell Triangulation >200m`).

---

## 6. PII Sanitization & AI Data Minimization

Before any distress text is processed by external AI providers (Google Gemini or Groq Cloud), `sanitize_incident_for_ai` strips:

- Government ID numbers (12-digit grouped sequences)
- Citizen phone numbers
- Email addresses
- Explicit citizen surnames

Only generalized threat context, affected headcounts, and coordinates are processed.

---

## 7. Status of Security Controls

| Security Control                                  | Implementation Status | Notes                                                      |
| :------------------------------------------------ | :-------------------- | :--------------------------------------------------------- |
| **HMAC-SHA256 JWT Token Issuance & Verification** | **IMPLEMENTED ✅**    | Cryptographically verified in `app/auth/jwt_handler.py`.   |
| **FastAPI Dependency RBAC Guards**                | **IMPLEMENTED ✅**    | Enforced via `require_authority`, `require_responder`.     |
| **Socket.IO Room Join Authorization**             | **IMPLEMENTED ✅**    | Enforced in `socket_manager.py:join_room`.                 |
| **Security Headers Middleware**                   | **IMPLEMENTED ✅**    | Active across all HTTP responses.                          |
| **5MB Payload Body Size Limits**                  | **IMPLEMENTED ✅**    | Active via `PayloadLimitMiddleware`.                       |
| **Correlation ID & Structured Logging**           | **IMPLEMENTED ✅**    | Propagated via `CorrelationIdMiddleware`.                  |
| **PII Redaction Regex Pipeline**                  | **IMPLEMENTED ✅**    | Active in `services/ai/base.py`.                           |
| **Database Encryption at Rest**                   | **PLANNED 🔮**        | Planned for PostgreSQL migration with SQLCipher / AWS KMS. |
| **Hardware Security Token (FIDO2 / WebAuthn)**    | **PLANNED 🔮**        | Planned for official agency dispatcher logins.             |
| **CAP / EDXL Interoperability Auth**              | **PLANNED 🔮**        | Planned for national disaster authority gateways.          |
