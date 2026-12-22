# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

The project rules (engineering rules, AI limits, simulated-data labelling, GPS privacy, change workflow) live in AGENTS.md and are binding:

@AGENTS.md

## Commands

Frontend, from the repo root:

```bash
npm ci
npm run dev            # Vite on :5173, proxies /api and /socket.io to :8000
npm run build
npm run lint
npm run format         # Prettier write; format:check is a CI gate and covers Markdown too
npm test               # Node's built-in test runner, no Jest/Vitest; the script lists the folders
node --test src/lib/stateMachine.test.js                                  # one file
node --test --test-name-pattern="RouteManager" src/services/routingService.test.js   # one test
```

Backend, from `backend/` with its virtualenv active:

```bash
pip install -r requirements-dev.txt   # requirements.txt alone is what production installs
uvicorn app.main:combined_asgi_app --reload --port 8000   # OpenAPI docs at /docs
python -m pytest                                          # full suite, about a minute
python -m pytest tests/test_state_machine.py              # one file
python -m pytest tests/test_state_machine.py -k terminal  # by name
ruff check . && ruff format --check .
```

- Serve `combined_asgi_app`, not `app`: the plain FastAPI `app` has no Socket.IO.
- Start uvicorn from `backend/`. The default `DATABASE_PATH=data/salvus.db` is relative to the working directory, so starting it elsewhere silently creates a second database.
- `docker compose up` runs the backend only, with `DEMO_MODE=true`.
- CI (`.github/workflows/ci.yml`) runs format, lint, tests and build for the frontend, and ruff and pytest for the backend.
- The pre-commit hook only covers JS, CSS and docs. Run ruff by hand for Python changes.

## Architecture

One React SPA serves two role-gated portals, `/citizen` and `/authority` (`src/App.jsx`), backed by one FastAPI + Socket.IO process on SQLite. Each request gets its own connection (`app/db/__init__.py`).

### Incident lifecycle

Everything revolves around this state machine:

`NEW → TRIAGE_PENDING → VERIFIED → ASSIGNED → EN_ROUTE → (NEARBY) → ON_SCENE → RESOLVED`, with `CANCELLED` reachable from any non-terminal state and `VERIFIED → RESOLVED` allowed directly. The only way back is a released or replaced unit, which returns the incident to `VERIFIED` or `ASSIGNED`.

It is defined twice and the copies must stay in sync: `backend/app/services/state_machine.py` (which also covers responders and assignments) and `src/lib/stateMachine.js`. The citizen UI uses its own names for the first two states (`SOS_ACTIVE`, `TRIAGING`); convert with `normalizeToUiState` / `normalizeToBackendStatus`. To reject stale realtime packets, read events with `incidentStateFromEvent` and pass the status and both timestamps through `shouldAcceptStatusUpdate` before applying them.

### Report-to-dispatch flow

1. `POST /api/incidents` persists the report (deduplicated by idempotency key), emits `incident.created`, writes notifications, and returns. For a citizen or anonymous caller the response includes a JWT scoped to that incident.
2. Background tasks then run AI triage (`services/async_triage_task.py`) and, for an SOS, SMS to the emergency contacts. Failures there, and in socket emits, must never fail the request.
3. Triage goes through `services/ai/service.py`: PII is sanitized, then Gemini, Groq and a rule-based heuristic are tried in order. The app and tests work with no AI keys.
4. A human verifies or adjusts the triage (`routes/triage.py`).
5. `candidate_generation.py` filters eligible responders and `allocation_engine.py` scores them with fixed weights totalling 100. No LLM is involved.
6. An authority sends a unit. `mission_service.py` is the only code that writes mission statuses: it moves the incident, assignment and unit together, and requires a `VERIFIED` incident. Call one of its actions, then `announce(db, mission)` for notifications and live events. `assignment_service.py` and `responder_service.py` only read, plus GPS positions.

### Backend conventions

- Routes handle auth, HTTP errors and socket emits; services handle SQL and domain logic. Emits go through the typed `emit_*` helpers in `realtime/socket_manager.py`, mostly called from routes.
- Raise errors with `api_error(status, code, message)` from `app/errors.py`.
- Take the actor and role from the verified token (`auth/dependencies.py`), never from the payload. Who may see or act on a record is decided in `auth/access.py`, for HTTP and Socket.IO alike.
- Read settings through `app/config.py`, at call time. Providers read their own keys.
- Never swallow an exception silently: catch the exact type, or log it. The `emit_*` helpers already catch and log, so they need no `try`.
- To change the schema, append a function to `MIGRATIONS` in `db/migrations.py`; each runs once, in a transaction, tracked by SQLite's `user_version`. Never edit one that has shipped. There is no Alembic. A new table also needs a `DELETE` in the `reset_seed_tables` fixture in `tests/conftest.py`.
- Pydantic models live in `app/models/`, one file per domain. Import them from `app.models`, and add new ones to its `__init__.py`.
- Distances come from `app/utils/geospatial.py`. Nearby places go through `adapters/facilities/orchestrator.py`.
- External integrations are swappable providers with fallbacks: hazard feeds (`adapters/`, one failed feed never blocks the others), nearby places (`adapters/facilities/`), file storage (`storage/`) and SMS (`services/sms/`). Storage and SMS are chosen by `STORAGE_PROVIDER` and `SMS_PROVIDER`.
- Wrap code that reads and then writes in `async with transaction(db):`. Inside it, call nothing that commits by itself, such as `create_notification`.
- Tests use a temporary database file reseeded before each test and cannot reach the network, except those marked `@pytest.mark.live`. `SALVUS_LIVE_TESTS=1` opens it for the whole suite. The `client` fixture is authenticated as an authority; use `anon_client`, or pass `citizen_headers` / `responder_headers`, to test access rules.

### Realtime

Events use dot names (`incident.response_state_changed`, `assignment.created`). Rooms are `authorities`, `incident:{id}` and `user:{id}`, and joins are authorized from the token in the socket handshake.

On the frontend, use the helpers in `src/lib/realtime/socket.js` (`joinRoom`, `subscribeToEvent`) rather than the raw client: they share one socket, rejoin rooms after a reconnect, and return an unsubscribe function that effects must call.

### Frontend conventions

- `src/services/api.js` owns the axios client, token storage and nearly all endpoint functions. These return `{ success, data, error }` instead of throwing, so check `success`. A 401 fires a `salvus:auth:unauthorized` window event that `AuthContext` handles.
- `AuthorityLayout` calls `useAuthorityWorkspace` once. Authority pages read its data with `useOutletContext()` and must not call the data hooks again. The open incident is `?incident=ID` in the URL.
- Both portals build their pages from `PortalPage`, `PortalNav` and `AccountMenu` in `src/components/common/`.
- Pages use the full width through the `page-frame` utility in `src/index.css`. `SideMap` / `WithSideMap` put a map beside the content on laptops and load nothing on a phone. Staff maps take `responderMapPoints` / `shelterMapPoints`, which have `lat` / `lng`; the plain lists do not.
- Add and edit dialogs are `FormDialog` with a list of fields (authority ones in `src/features/authority/records.js`); its rules live in `src/lib/formFields.js`. An edit sends only the changed fields.
- Feature hooks in `src/features/` own server state and socket subscriptions. `useEmergencyState.js` runs the whole citizen SOS journey: cache rehydration, cross-tab sync, GPS watch and socket updates; sending one is `useSendSos.js`. Only an SOS (`is_sos`) counts as the open emergency, never an ordinary report. The local cache and cross-tab messages are only hints; the server (`/api/incidents/active`) is the source of truth.
- Modules loaded by the Node tests need explicit `.js` extensions on their relative imports, all the way down, and cannot import JSX. Vite accepts extensionless imports, so this only breaks in `npm test`.
- Colors come from the CSS variables and `salvus-*` Tailwind v4 tokens in `src/index.css` (light and dark). There is no Tailwind config file.

### Demo and live modes

- Backend: `DEMO_MODE=true` seeds a demo scenario and enables the demo logins and `/api/simulation`. Without it, startup deletes the known demo records and locks accounts that still use a demo password; `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD` create the first authority.
- Frontend: `?demo=true` or `localStorage.salvus_demo_mode` allows falling back to `src/data/` mocks when the API fails. Outside demo mode, show a stale or unavailable state, never mock data.

## Docs

`docs/` has a file per topic (`API.md`, `DATABASE.md`, `REALTIME.md`, and ADRs in `DECISIONS.md`). Trust the code where they disagree.
