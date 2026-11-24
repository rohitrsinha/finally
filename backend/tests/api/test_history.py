import time
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from app.db import repository
from tests.api.conftest import StubSource


def test_fresh_history(make_app):
    with TestClient(make_app(source=StubSource())) as c:
        for _ in range(50):  # startup snapshot is written by a background task
            body = c.get("/api/portfolio/history").json()
            if body["snapshots"]:
                break
            time.sleep(0.05)
    assert body["baseline"] == 10000.0
    assert len(body["snapshots"]) == 1
    assert body["snapshots"][0]["total_value"] == 10000.0
    assert isinstance(body["snapshots"][0]["time"], float)


def test_history_after_trade(make_app):
    app = make_app(source=StubSource())
    with TestClient(app) as c:
        app.state.price_cache.update("AAPL", 100.0)
        for _ in range(50):
            if c.get("/api/portfolio/history").json()["snapshots"]:
                break
            time.sleep(0.05)
        r = c.post("/api/portfolio/trade", json={"ticker": "AAPL", "side": "buy", "quantity": 2})
        assert r.status_code == 200
        snaps = c.get("/api/portfolio/history").json()["snapshots"]
    assert len(snaps) == 2
    assert snaps[0]["time"] <= snaps[1]["time"]


def test_downsampling_and_clamps(make_app):
    app = make_app(source=StubSource())
    with TestClient(app) as c:
        db = app.state.config.db_path
        base = datetime(2026, 1, 1, tzinfo=UTC)
        for i in range(5000):
            stamp = (base + timedelta(seconds=i)).isoformat(timespec="microseconds")
            repository.insert_snapshot(db, float(i), recorded_at=stamp)
        full = repository.list_snapshots(db)
        out = c.get("/api/portfolio/history?max_points=100").json()["snapshots"]
        assert len(out) <= 101
        assert out[0]["time"] == full[0].time and out[-1]["time"] == full[-1].time
        times = [s["time"] for s in out]
        assert times == sorted(set(times))
        assert len(c.get("/api/portfolio/history?max_points=5").json()["snapshots"]) <= 101
        assert len(c.get("/api/portfolio/history?max_points=999999").json()["snapshots"]) >= 5000
        assert len(c.get("/api/portfolio/history").json()["snapshots"]) <= 2001


def test_shared_lock_and_shutdown(make_app):
    source = StubSource()
    app = make_app(source=source)
    with TestClient(app):
        lock = app.state.trade_lock
        assert app.state.trade_service._lock is lock
        assert app.state.watchlist_service._lock is lock
        assert app.state.snapshot_service._lock is lock
    assert source.stopped
