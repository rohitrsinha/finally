"""App factory, health, JSON 404, static mount and lifespan tests."""

from __future__ import annotations

import sqlite3

from fastapi.testclient import TestClient

from app.db import init_db
from tests.api.conftest import StubSource


def test_health(make_app):
    with TestClient(make_app(source=StubSource())) as c:
        r = c.get("/api/health")
    assert r.status_code == 200
    assert r.json() == {
        "status": "ok",
        "market_data": "stub",
        "data": {"source": "stub", "simulated": False, "reason": None},
    }


def test_unknown_api_paths_json_404(client):
    for method, path in [
        ("GET", "/api"),
        ("GET", "/api/nope"),
        ("GET", "/api/nope/deeper"),
        ("POST", "/api/health"),
    ]:
        r = client.request(method, path)
        assert r.status_code == 404, (method, path)
        assert r.headers["content-type"].startswith("application/json")
        assert r.json() == {"detail": "Not found"}


def test_static_served_and_html_404(make_app, tmp_path):
    static = tmp_path / "static"
    static.mkdir()
    (static / "index.html").write_text("<html>INDEX</html>")
    (static / "404.html").write_text("<html>NOTFOUND</html>")
    with TestClient(make_app(source=StubSource(), static_dir=static)) as c:
        r = c.get("/")
        assert r.status_code == 200
        assert "text/html" in r.headers["content-type"]
        r = c.get("/missing-page")
        assert r.status_code == 404
        assert "text/html" in r.headers["content-type"]


def test_missing_static_dir_still_builds(make_app, tmp_path):
    with TestClient(make_app(source=StubSource(), static_dir=tmp_path / "absent")) as c:
        assert c.get("/api/health").status_code == 200


def test_lifespan_starts_and_stops_source(make_app, tmp_path):
    db_path = tmp_path / "db" / "finally.db"
    init_db(db_path)
    conn = sqlite3.connect(db_path)
    conn.execute(
        "INSERT INTO positions (id, user_id, ticker, quantity, avg_cost, updated_at) "
        "VALUES ('p1', 'default', 'PYPL', 1, 50, '2026-01-01T00:00:00Z')"
    )
    conn.commit()
    conn.close()

    stub = StubSource()
    with TestClient(make_app(source=stub)):
        assert stub.start_calls == 1
        assert stub.started_with is not None
        assert "PYPL" in stub.started_with
        assert "AAPL" in stub.started_with
        assert len(stub.started_with) == 11
        assert not stub.stopped
    assert stub.stopped
