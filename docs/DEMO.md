# DEMO.md — Judge-Ready Golden Demo Script & Simulation Runbook

This document provides the minute-by-minute live presentation script, dual-window demonstration workflow, technology mapping, failure recovery protocols, and simulation controls for hackathon judges inspecting Salvus.

---

## 0. Demo Authentication Credentials

Salvus uses real credential-validated authentication. The following demo accounts are pre-seeded on startup:

| Role          | Email                   | Password               |
| :------------ | :---------------------- | :--------------------- |
| **Citizen**   | `citizen@salvus.demo`   | `Salvus@Citizen2026`   |
| **Authority** | `authority@salvus.demo` | `Salvus@Authority2026` |

> **Security Note**: Passwords are stored as bcrypt hashes in the database. These plaintext values are documented here solely for hackathon evaluation purposes.

---

## 1. Demo Setup & Preparation (30 Seconds Pre-Demo)

1. Open your browser and navigate to `http://localhost:5173/login`.
2. **For Citizen window**:
   - Click **As a citizen** (or enter `citizen@salvus.demo` / `Salvus@Citizen2026`).
   - The real `POST /api/auth/login` request validates against bcrypt records and securely routes you to the Citizen Safety Console (`/citizen`).
3. **For Authority window**:
   - Open a second browser window, navigate to `http://localhost:5173/login`.
   - Click **As a coordinator** (or enter `authority@salvus.demo` / `Salvus@Authority2026`).
   - The real `POST /api/auth/login` request validates and securely routes you to the Authority Command Center (`/authority`).
4. Arrange both windows side-by-side.
5. In the Authority window, confirm the `[SIMULATION]` strip shows under the top bar and no connection problem is reported.
6. If needed, open the account menu → **Demo tools** → **Reset data** to put the original practice data back.

---

## 2. 3-Minute Live Golden Path Script

| Timestamp       | Stage                                         | Action & Visuals                                                                                                   | Technology Behind It                                                                                                                        | What Judge Sees & Expected Result                                                                                                                                                                           |
| :-------------- | :-------------------------------------------- | :----------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0:00 – 0:45** | **Platform Introduction & Operational State** | Point to dual-window layout. Show the calm list, large map and single next step.                                   | React 19, Leaflet dark-theme CSS filter, Tailwind v4 design tokens.                                                                         | _"Salvus closes the critical coordination gap between citizens and disaster coordinators through real-time geospatial synchronization."_                                                                    |
| **0:45 – 1:15** | **Citizen Distress SOS Trigger**              | In Left Window (Citizen), tap **Send SOS**, choose what is happening, then **Send SOS now**.                       | Browser Geolocation API (`watchEmergencyLocation()`), `POST /api/incidents`.                                                                | The citizen sees "Your SOS was received" with its number. On the Right Window, the incident **appears in the priority queue and map instantly without page reload** via `incident.created` Socket.IO event. |
| **1:15 – 1:45** | **Automated AI Triage & Verification**        | Select the incident in the list. Open **Show details** for the AI reasoning. Click **Verify report**.              | `AIService` (Gemini 2.5 $\rightarrow$ Groq $\rightarrow$ Heuristic waterfall), PII sanitization, `POST /api/triage/verify/{id}`.            | The details show Flood, Critical and the suggested unit. Upon verification, Left Window (Citizen) **instantly flips from `TRIAGING` to `VERIFIED`** in real time.                                           |
| **1:45 – 2:15** | **Deterministic Allocation & Dispatch**       | The best unit is on top with its arrival time and route. Click **Send**, then **Send unit** in the dialog.         | `allocation_engine.py` (6-factor formula: Capability 30, Availability 20, Distance 15, ETA 15, Workload 10, Severity Fit 10), OSRM routing. | The scores are under **Show details**. Clicking dispatch creates a first-class assignment (`POST /api/assignments`). The citizen sees which unit was sent and who leads it.                                 |
| **2:15 – 2:45** | **Live Telemetry & Proximity Signaling**      | Click **Simulate the drive** and watch the unit move along the OSRM route corridor toward the citizen coordinates. | `routing_service.py` (OSRM + vector corridor), `POST /api/simulation/step`, Socket.IO `responder.location_updated`.                         | The citizen's map shows the unit coming closer and its distance. When it is close, the page asks the citizen to show a light or shout.                                                                      |
| **2:45 – 3:00** | **Shelter Reception & Safe Resolution**       | Click **Mark arrived**, then **Mark resolved**.                                                                    | Atomic SQLite transaction, `incident_events` audit append, `incident.response_state_changed`.                                               | The citizen sees that the SOS is closed. Zero orphaned records.                                                                                                                                             |

---

## 3. Demo Failure Recovery & Resilience Protocols

If network disruption or unexpected external API latency occurs during a live presentation:

### Scenario A: Wi-Fi or Socket Drops

- **Symptom:** Connection indicator switches to `RECONNECTING...`.
- **Explanation to Judge:** _"In extreme disasters, cellular networks fluctuate. Salvus is built defensively: the citizen is immediately reassured that their SOS remains queued on the server. When connection recovers, the client automatically re-subscribes and catches up without refreshing the page."_
- **Recovery:** Socket reconnects automatically within 3 seconds.

### Scenario B: AI Provider Rate Limits / Missing API Keys

- **Symptom:** External LLM key is absent or rate-limited.
- **Explanation to Judge:** _"Salvus enforces a 3-tier provider waterfall. If Gemini is unreachable, the system fails over to Groq Llama-3.3, and if cloud networks are completely down, local deterministic heuristics take over seamlessly with zero service disruption."_
- **Recovery:** The card renders clean heuristic triage with a `[RULE-BASED TRIAGE]` badge.

---

## 4. Demo Controls

- **Coordinators:** account menu → **Demo tools** has practice data, reset, a test SOS and a dropped connection.
- **Citizens:** the account menu can switch sample alerts on and off.

---

## 5. Live vs. Simulated Boundaries for Judges

| Component                  | Status for Live Demo | Architecture in Production                                             |
| :------------------------- | :------------------- | :--------------------------------------------------------------------- |
| **SOS Ingestion & Triage** | **GENUINE (LIVE)**   | Real SQLite database insert, Pydantic validation, Socket.IO broadcast. |
| **Allocation Scoring**     | **GENUINE (LIVE)**   | Real-time mathematical calculation over live fleet data.               |
| **OSRM Route Geometry**    | **GENUINE (LIVE)**   | Live HTTP query to OpenStreetMap routing engine with cache.            |
| **Responder GPS Movement** | **SIMULATED**        | Deterministic telemetry simulation streaming waypoints over WebSocket. |
| **Evacuation Shelters**    | **GENUINE (LIVE)**   | Real database storage with live bed capacity arithmetic.               |
