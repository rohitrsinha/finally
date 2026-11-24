"""End-to-end skeleton test against a real uvicorn subprocess.

Proves one process serves health, the seeded watchlist, SSE, JSON 404s and the
static export, and that SIGTERM with an open SSE client exits promptly (APP-03).
"""

from __future__ import annotations

import json
import os
import signal
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path

import httpx
import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
DEFAULT_TICKERS = ["AAPL", "GOOGL", "MSFT", "AMZN", "TSLA", "NVDA", "META", "JPM", "V", "NFLX"]


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture
def server(tmp_path):
    static = tmp_path / "static"
    static.mkdir()
    (static / "index.html").write_text("<html><body>SKELETON-INDEX</body></html>")
    (static / "404.html").write_text("<html><body>SKELETON-404</body></html>")
    db_path = tmp_path / "db" / "finally.db"
    port = _free_port()
    env = {
        **os.environ,
        "DB_PATH": str(db_path),
        "STATIC_DIR": str(static),
        "MASSIVE_API_KEY": "",
        "SIMULATOR_INTERVAL": "0.05",
        "SIMULATOR_SEED": "1",
    }
    proc = subprocess.Popen(
        [
            sys.executable, "-m", "uvicorn", "app.main:create_app", "--factory",
            "--host", "127.0.0.1", "--port", str(port),
            "--timeout-graceful-shutdown", "3",
        ],
        cwd=BACKEND_DIR,
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    base = f"http://127.0.0.1:{port}"
    try:
        yield {"base": base, "proc": proc, "db_path": db_path}
    finally:
        if proc.poll() is None:
            proc.kill()
        proc.wait(timeout=10)


def _wait_healthy(base: str, proc: subprocess.Popen) -> dict:
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            pytest.fail(f"server exited early with code {proc.returncode}")
        try:
            r = httpx.get(f"{base}/api/health", timeout=1.0)
            if r.status_code == 200:
                return r.json()
        except httpx.HTTPError:
            pass
        time.sleep(0.2)
    pytest.fail("server did not become healthy within 15s")


@pytest.mark.slow
class TestSkeletonEndToEnd:
    def test_happy_path_and_graceful_shutdown(self, server):
        base, proc = server["base"], server["proc"]

        assert _wait_healthy(base, proc)["status"] == "ok"

        r = httpx.get(f"{base}/", timeout=5)
        assert r.status_code == 200
        assert "text/html" in r.headers["content-type"]
        assert "SKELETON-INDEX" in r.text

        # Give the simulator a moment to seed the cache
        time.sleep(0.5)
        r = httpx.get(f"{base}/api/watchlist", timeout=5)
        assert r.status_code == 200
        items = r.json()
        assert [i["ticker"] for i in items] == DEFAULT_TICKERS
        for item in items:
            assert isinstance(item["price"], float) and item["price"] > 0

        r = httpx.get(f"{base}/api/does-not-exist", timeout=5)
        assert r.status_code == 404
        assert r.headers["content-type"].startswith("application/json")

        # Open SSE stream in a background thread and keep it open through SIGTERM
        got_event = threading.Event()
        payload: dict = {}
        stop_reading = threading.Event()

        def read_stream() -> None:
            try:
                with httpx.Client(timeout=10.0) as client:
                    with client.stream("GET", f"{base}/api/stream/prices") as resp:
                        saw_event = False
                        for line in resp.iter_lines():
                            if line.startswith("event: prices"):
                                saw_event = True
                            elif saw_event and line.startswith("data: "):
                                payload.update(json.loads(line[len("data: "):]))
                                got_event.set()
                                saw_event = False
                            if stop_reading.is_set():
                                break
            except httpx.HTTPError:
                pass  # server closed the connection during shutdown

        t = threading.Thread(target=read_stream, daemon=True)
        t.start()
        assert got_event.wait(10), "no SSE prices event received"
        assert isinstance(payload["AAPL"]["price"], (int, float))

        # Stream is still open: SIGTERM must still exit within the bound
        proc.send_signal(signal.SIGTERM)
        try:
            proc.wait(timeout=6)
        except subprocess.TimeoutExpired:
            pytest.fail("uvicorn did not exit within 6s of SIGTERM with open SSE client")
        stop_reading.set()
        t.join(timeout=5)
        assert proc.returncode is not None
        assert server["db_path"].exists()
