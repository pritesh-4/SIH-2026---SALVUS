# TESTING.md — Quality Verification & Test Benchmarks

This document details the automated testing suites, quality gates, test execution instructions, and verified benchmark metrics for Salvus across both backend and frontend codebases.

---

## 1. Quality Assurance Suite & Commands

### 1.1 Backend Quality & Test Commands:

```bash
# Navigate to backend directory
cd backend

# 1. Run complete Pytest test suite
pytest -v

# 2. Run emergency readiness & profile tests specifically
pytest tests/test_emergency_readiness_api.py tests/test_profile_api.py -v

# 3. Run Ruff Linter
ruff check app tests

# 4. Check Python code formatting (Ruff)
ruff format --check app tests
```

### 1.2 Frontend Quality & Build Commands:

```bash
# In repository root:

# 1. ESLint syntax and code quality verification
npm run lint

# 2. Automated code formatting check (Prettier)
npm run format:check

# 3. Automated code formatting auto-fix
npm run format

# 4. Run frontend unit tests (Node Test Runner)
npm test

# 5. Production build compilation (Vite)
npm run build
```

---

## 2. Backend Test Suite

The main test modules:

| Test Module                                                                             | Domain Coverage                                                                                                                             |
| :-------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------ |
| [`test_auth_foundation.py`](../backend/tests/test_auth_foundation.py)                   | Real credential validation, citizen/authority logins, 401 generic failures, inactive users, JWT claims, bcrypt hashing, idempotent seeding. |
| [`test_role_routing_backend.py`](../backend/tests/test_role_routing_backend.py)         | Backend RBAC endpoint protection, 403 Forbidden on role mismatch, profile caller binding, unauthenticated 401 guards.                       |
| [`test_state_machine.py`](../backend/tests/test_state_machine.py)                       | Exhaustive finite state machine matrix, forward transitions, terminal state immutability, role permissions.                                 |
| [`test_profile_api.py`](../backend/tests/test_profile_api.py)                           | Citizen profile GET/PATCH endpoints, JWT subject binding, system-managed field protection, medical info preservation.                       |
| [`test_emergency_readiness_api.py`](../backend/tests/test_emergency_readiness_api.py)   | Contact CRUD, single-primary enforcement, priority ranking, automatic promotion on deletion, locked safety settings.                        |
| [`test_security_hardening.py`](../backend/tests/test_security_hardening.py)             | HMAC-SHA256 JWT minting, verification, expiration, RBAC dependency guards, middleware headers, payload limits.                              |
| [`test_allocation_engine.py`](../backend/tests/test_allocation_engine.py)               | 6-factor deterministic scoring, normalization formulas, explainable justifications, multi-level tie-breaking.                               |
| [`test_candidate_generation.py`](../backend/tests/test_candidate_generation.py)         | Responder eligibility partitioning, capability hard filtering, exclusion reasons.                                                           |
| [`test_routing_service.py`](../backend/tests/test_routing_service.py)                   | OSRM integration, profiles, 5-minute TTL cache hit/miss, 15-waypoint fallback vector corridor, Haversine accuracy.                          |
| [`test_ai_triage.py`](../backend/tests/test_ai_triage.py)                               | PII sanitization regex, strict Pydantic `LLMTriageOutputSchema` validation, Gemini/Groq providers, fallback to heuristics.                  |
| [`test_assignments_api.py`](../backend/tests/test_assignments_api.py)                   | Assignment REST API, single active assignment constraints, score storage, milestone timestamps.                                             |
| [`test_incident_api.py`](../backend/tests/test_incident_api.py)                         | Distress beacon ingestion, 4-second deduplication window, status filtering, audit event creation.                                           |
| [`test_async_intelligence.py`](../backend/tests/test_async_intelligence.py)             | Async background worker tasks, telemetry logging, SHA-256 triage hash caching.                                                              |
| [`test_phase5_intelligence.py`](../backend/tests/test_phase5_intelligence.py)           | Grounded situation briefing synthesis, active incident metrics.                                                                             |
| [`test_responders_api.py`](../backend/tests/test_responders_api.py)                     | Fleet inventory, GPS telemetry updates, manual lifecycle overrides.                                                                         |
| [`test_shelters_api.py`](../backend/tests/test_shelters_api.py)                         | Shelter logistics, bed intake adjustments, occupancy percentage derivations.                                                                |
| [`test_production_deployment.py`](../backend/tests/test_production_deployment.py)       | Render health checks (`/health`), root identification (`/`), CORS origin parsing.                                                           |
| [`test_disaster_intelligence.py`](../backend/tests/test_disaster_intelligence.py)       | Normalized hazard feeds (Open-Meteo, USGS), spatial distance filters.                                                                       |
| [`test_realtime_assignment_sync.py`](../backend/tests/test_realtime_assignment_sync.py) | Socket.IO assignment event broadcast to `authorities` and `incident:{id}` rooms.                                                            |
| [`test_assignment_flow.py`](../backend/tests/test_assignment_flow.py)                   | Transactional consistency across incident, assignment, and responder state commits.                                                         |
| [`test_realtime_dispatch_loop.py`](../backend/tests/test_realtime_dispatch_loop.py)     | End-to-end realtime dispatch cycle from creation to verification and resolution.                                                            |

---

## 3. Frontend Unit & Integration Tests

Salvus uses the native Node.js test runner for blazingly fast, dependency-free frontend domain verification:

| Frontend Test Suite                                                                                     | Domain Coverage                                                                                                                                              |
| :------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`loginExperience.test.js`](../src/lib/__tests__/loginExperience.test.js)                               | Email regex validation, error state categorization, demo credential structure, password show/hide toggle, emergency cache detection, role clarity.           |
| [`protectedRouting.test.js`](../src/lib/__tests__/protectedRouting.test.js)                             | Role-based route guard authorization rules, cross-role redirection, token clearing, realtime socket cleanup, return URL preservation.                        |
| [`realtimeMultiTabReconciliation.test.js`](../src/lib/__tests__/realtimeMultiTabReconciliation.test.js) | Disconnect/reconnect state preservation, monotonic ranking, multi-tab broadcast sync, concurrent SOS submission race safeguards.                             |
| [`emergencyReadinessPhase3.test.js`](../src/lib/__tests__/emergencyReadinessPhase3.test.js)             | Deterministic readiness calculation (`READY` vs `SETUP INCOMPLETE`), pass staleness math, cache purge on toggle off, Web Audio siren fallback safety.        |
| [`emergencyReadiness.test.js`](../src/lib/__tests__/emergencyReadiness.test.js)                         | Single-primary contact enforcement, primary promotion upon deletion, medical bounds sanitization, locked location sharing, offline pass schema verification. |
| [`profileService.test.js`](../src/lib/__tests__/profileService.test.js)                                 | Server profile fetching, profile PATCH mutations, non-mocking error transparency, form state preservation on rejection, protected fields immutability.       |

---

## 4. Realtime Test Against a Real Server

[`test_live_mission.py`](../backend/tests/test_live_mission.py) starts the server on a free port with its own database, then follows one rescue over real Socket.IO connections:

1. A citizen reports an SOS and the command center hears `incident.created`.
2. The citizen joins their own incident room and is refused the `authorities` room.
3. An authority verifies the report, sends a unit and advances it to the scene and back.
4. The citizen receives `VERIFIED`, `ASSIGNED`, `EN_ROUTE`, `ON_SCENE` and `RESOLVED`, in that order.

It runs with the rest of the suite. Alone: `python -m pytest tests/test_live_mission.py`.
