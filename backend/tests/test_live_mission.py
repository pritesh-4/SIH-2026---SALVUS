"""A whole mission against a real server, watched over real Socket.IO connections."""

from __future__ import annotations

import asyncio
import os
import socket
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest
import socketio

BACKEND = Path(__file__).resolve().parent.parent


@pytest.fixture
def server(tmp_path):
    """Start uvicorn on a free port with its own database."""
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    env = {
        **os.environ,
        "DATABASE_PATH": str(tmp_path / "live.db"),
        "STORAGE_LOCAL_DIR": str(tmp_path / "uploads"),
    }
    log = tmp_path / "server.log"
    with log.open("w") as output:
        process = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "app.main:combined_asgi_app", "--port", str(port)],
            cwd=BACKEND,
            env=env,
            stdout=output,
            stderr=subprocess.STDOUT,
        )
        try:
            url = f"http://127.0.0.1:{port}"
            for _ in range(120):
                try:
                    httpx.get(f"{url}/health", timeout=1)
                    break
                except httpx.TransportError:
                    assert process.poll() is None, log.read_text()
                    time.sleep(0.25)
            else:
                pytest.fail(f"The server did not start:\n{log.read_text()}")
            yield url
        finally:
            process.terminate()
            process.wait()


async def _until(condition):
    async with asyncio.timeout(10):
        while not condition():
            await asyncio.sleep(0.05)


@pytest.mark.live
async def test_citizen_and_command_center_follow_a_mission_live(server):
    async with httpx.AsyncClient(base_url=server, timeout=20) as http:

        async def login(role):
            response = await http.post(
                "/api/auth/login",
                json={"email": f"{role.lower()}@salvus.demo", "password": f"Salvus@{role}2026"},
            )
            return response.json()["access_token"]

        async def connect(token, events):
            client = socketio.AsyncClient(reconnection=False)
            client.on("*", lambda name, data: events.append((name, data)))
            await client.connect(server, auth={"token": token})
            return client

        authority, citizen = await login("Authority"), await login("Citizen")
        command_events, citizen_events = [], []
        command = await connect(authority, command_events)
        phone = await connect(citizen, citizen_events)
        try:
            report = await http.post(
                "/api/incidents",
                headers={"Authorization": f"Bearer {citizen}"},
                json={
                    "type": "flood",
                    "severity": "HIGH",
                    "description": "Water on the first floor",
                    "latitude": 22.57,
                    "longitude": 88.36,
                    "is_sos": True,
                },
            )
            incident = report.json()["data"]["id"]
            await _until(lambda: any(name == "incident.created" for name, _ in command_events))

            await phone.emit("join_room", {"room": f"incident:{incident}"})
            await phone.emit("join_room", {"room": "authorities"})
            await _until(lambda: {"room_joined", "error"} <= {name for name, _ in citizen_events})
            refused = [data["room"] for name, data in citizen_events if name == "error"]
            assert refused == ["authorities"]

            async def order(path, body):
                response = await http.post(
                    path, headers={"Authorization": f"Bearer {authority}"}, json=body
                )
                assert response.is_success, response.text

            await order(f"/api/triage/verify/{incident}", {})
            await order("/api/responders/resp-101/assign", {"incident_id": incident})
            for status in ("EN_ROUTE", "ON_SCENE", "AVAILABLE"):
                await order("/api/responders/resp-101/lifecycle", {"target_status": status})

            def seen():
                return [
                    data["status"]
                    for name, data in citizen_events
                    if name == "incident.response_state_changed"
                ]

            await _until(lambda: "RESOLVED" in seen())
            assert seen() == ["VERIFIED", "ASSIGNED", "EN_ROUTE", "ON_SCENE", "RESOLVED"]
        finally:
            await command.disconnect()
            await phone.disconnect()
