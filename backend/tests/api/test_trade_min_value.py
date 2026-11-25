"""HTTP regression tests for CR-01 (minimum trade value)."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.db import connect, repository
from tests.api.conftest import StubSource


def _db(app):
    return app.state.config.db_path


def _snapshot(app):
    with connect(_db(app)) as conn:
        n = conn.execute("SELECT COUNT(*) AS n FROM trades").fetchone()["n"]
    return (
        repository.get_cash_balance(_db(app)),
        repository.list_positions(_db(app)),
        n,
    )


def _trade(c, ticker, side, quantity):
    return c.post(
        "/api/portfolio/trade", json={"ticker": ticker, "side": side, "quantity": quantity}
    )


@pytest.fixture
def app_client(make_app):
    app = make_app(source=StubSource())
    with TestClient(app) as c:
        app.state.price_cache.update("F", 40.0)
        app.state.price_cache.update("AAPL", 100.0)
        yield app, c


def test_sub_cent_buy_returns_400(app_client):
    app, c = app_client
    before = _snapshot(app)
    r = _trade(c, "F", "buy", 0.0001)
    assert r.status_code == 400
    detail = r.json()["detail"]
    assert detail["code"] == "trade_too_small"
    assert detail["min_value"] == 0.01
    assert _snapshot(app) == before


def test_repeated_sub_cent_buys_change_nothing(app_client):
    app, c = app_client
    for _ in range(3):
        assert _trade(c, "F", "buy", 0.0001).status_code == 400
    cash, positions, n = _snapshot(app)
    assert cash == 10000.0
    assert positions == []
    assert n == 0


def test_sub_cent_partial_sell_returns_400(app_client):
    app, c = app_client
    assert _trade(c, "F", "buy", 1).status_code == 200
    r = _trade(c, "F", "sell", 0.0001)
    assert r.status_code == 400
    assert r.json()["detail"]["code"] == "trade_too_small"
    assert repository.list_positions(_db(app))[0].quantity == 1.0


def test_one_cent_buy_fills(app_client):
    app, c = app_client
    r = _trade(c, "AAPL", "buy", 0.0001)
    assert r.status_code == 200
    body = r.json()
    assert body["trade"]["total"] == 0.01
    assert body["portfolio"]["cash_balance"] == 9999.99
