"""GET /api/portfolio tests."""

from __future__ import annotations

import sqlite3

from fastapi.testclient import TestClient

from app.db import init_db


def test_fresh_portfolio(client):
    r = client.get("/api/portfolio")
    assert r.status_code == 200
    body = r.json()
    assert body["cash_balance"] == 10000.0
    assert body["total_value"] == 10000.0
    assert body["total_unrealized_pnl"] == 0.0
    assert body["positions"] == []


def test_position_appears(make_app, tmp_path):
    db = tmp_path / "db" / "finally.db"
    init_db(db)
    conn = sqlite3.connect(db)
    conn.execute(
        "INSERT INTO positions (id, user_id, ticker, quantity, avg_cost, updated_at) "
        "VALUES ('p1', 'default', 'AAPL', 5, 100.0, '2026-01-01T00:00:00Z')"
    )
    conn.commit()
    conn.close()
    with TestClient(make_app()) as c:
        body = c.get("/api/portfolio").json()
    assert len(body["positions"]) == 1
    pos = body["positions"][0]
    assert pos["ticker"] == "AAPL"
    assert isinstance(pos["current_price"], float)
