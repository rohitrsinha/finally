"""POST /api/portfolio/trade tests."""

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


def _trade(c, ticker="aapl", side="buy", quantity=5):
    return c.post(
        "/api/portfolio/trade", json={"ticker": ticker, "side": side, "quantity": quantity}
    )


@pytest.fixture
def app_client(make_app):
    app = make_app(source=StubSource())
    with TestClient(app) as c:
        app.state.trade_service.price_wait = 0.05
        app.state.price_cache.update("AAPL", 100.0)
        yield app, c


def test_buy_happy_path(app_client):
    app, c = app_client
    r = _trade(c)
    assert r.status_code == 200
    body = r.json()
    trade = body["trade"]
    assert trade["ticker"] == "AAPL"
    assert trade["side"] == "buy"
    assert trade["quantity"] == 5.0
    assert trade["price"] == 100.0
    assert trade["total"] == 500.0
    assert trade["id"] and trade["executed_at"]
    assert body["portfolio"]["cash_balance"] == 9500.0
    pos = body["portfolio"]["positions"][0]
    assert pos["quantity"] == 5.0
    assert pos["avg_cost"] == 100.0
    assert c.get("/api/portfolio").json() == body["portfolio"]


def test_weighted_avg_and_sell(app_client):
    app, c = app_client
    assert _trade(c, quantity=10).status_code == 200
    app.state.price_cache.update("AAPL", 110.0)
    assert _trade(c, quantity=10).status_code == 200
    assert repository.list_positions(_db(app))[0].avg_cost == 105.0
    cash_before = repository.get_cash_balance(_db(app))
    assert _trade(c, side="sell", quantity=5).status_code == 200
    assert repository.list_positions(_db(app))[0].avg_cost == 105.0
    assert repository.get_cash_balance(_db(app)) == pytest.approx(cash_before + 550.0)


def test_full_close_and_trade_rows(app_client):
    app, c = app_client
    _trade(c, quantity=3)
    _trade(c, side="sell", quantity=3)
    cash, positions, n = _snapshot(app)
    assert positions == []
    assert cash == 10000.0
    assert n == 2


def test_dust_free_close(app_client):
    app, c = app_client
    _trade(c, quantity=0.1)
    _trade(c, quantity=0.2)
    assert _trade(c, side="sell", quantity=0.3).status_code == 200
    assert repository.list_positions(_db(app)) == []
    with connect(_db(app)) as conn:
        assert conn.execute("SELECT COUNT(*) AS n FROM positions").fetchone()["n"] == 0


def test_insufficient_cash(app_client):
    app, c = app_client
    before = _snapshot(app)
    r = _trade(c, quantity=1000)
    assert r.status_code == 409
    d = r.json()["detail"]
    assert d["code"] == "insufficient_cash"
    assert d["available_cash"] == 10000.0
    assert _snapshot(app) == before


def test_insufficient_shares(app_client):
    app, c = app_client
    before = _snapshot(app)
    r = _trade(c, side="sell", quantity=1)
    assert r.status_code == 409
    d = r.json()["detail"]
    assert d["code"] == "insufficient_shares"
    assert d["held_quantity"] == 0.0
    assert _snapshot(app) == before


def test_no_price(app_client):
    app, c = app_client
    before = _snapshot(app)
    r = _trade(c, ticker="ZZZZ")
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "no_price"
    assert _snapshot(app) == before


def test_invalid_side(app_client):
    app, c = app_client
    before = _snapshot(app)
    r = _trade(c, side="hold")
    assert r.status_code == 400
    assert r.json()["detail"]["code"] == "invalid_side"
    assert _snapshot(app) == before


@pytest.mark.parametrize("ticker", ["", "BAD TICKER"])
def test_invalid_ticker(app_client, ticker):
    app, c = app_client
    before = _snapshot(app)
    r = _trade(c, ticker=ticker)
    assert r.status_code == 400
    assert r.json()["detail"]["code"] == "invalid_ticker"
    assert _snapshot(app) == before


@pytest.mark.parametrize("qty", [0, -1, 1.23456, 1000001, True, "abc", "NaN", "Infinity"])
def test_invalid_quantity(app_client, qty):
    app, c = app_client
    before = _snapshot(app)
    r = _trade(c, quantity=qty)
    assert r.status_code == 400
    assert r.json()["detail"]["code"] == "invalid_quantity"
    assert _snapshot(app) == before


def test_missing_quantity_is_422(app_client):
    _, c = app_client
    r = c.post("/api/portfolio/trade", json={"ticker": "AAPL", "side": "buy"})
    assert r.status_code == 422


def test_tracked_set_sync(make_app):
    source = StubSource()
    app = make_app(source=source)
    with TestClient(app) as c:
        app.state.price_cache.update("PYPL", 50.0)
        app.state.price_cache.update("AAPL", 100.0)
        assert _trade(c, ticker="PYPL", quantity=1).status_code == 200
        assert source.added == ["PYPL"]
        assert _trade(c, ticker="PYPL", side="sell", quantity=1).status_code == 200
        assert "PYPL" in source.removed
        _trade(c, ticker="AAPL", quantity=1)
        _trade(c, ticker="AAPL", side="sell", quantity=1)
        assert "AAPL" not in source.removed


def test_post_commit_portfolio_failure_returns_200(app_client, monkeypatch):
    app, c = app_client

    def boom(*_a, **_k):
        raise RuntimeError("read failed")

    monkeypatch.setattr("app.services.trades.get_portfolio", boom)
    r = _trade(c, quantity=1)
    assert r.status_code == 200
    body = r.json()
    assert body["portfolio"] is None
    assert body["trade"]["ticker"] == "AAPL"


def test_untracked_buy_via_simulator(make_app):
    app = make_app()
    with TestClient(app) as c:
        assert _trade(c, ticker="PYPL", quantity=1).status_code == 200
        assert any(p.ticker == "PYPL" for p in repository.list_positions(_db(app)))
        assert "PYPL" in app.state.source.get_tickers()
        tickers = [w["ticker"] for w in c.get("/api/watchlist").json()]
        assert "PYPL" not in tickers


def test_orphan_sweep_wired_into_snapshot_loop(make_app):
    """GR-02: the periodic snapshot loop runs the trade service's orphan sweep."""
    app = make_app(source=StubSource())
    hooks = app.state.snapshot_service._maintenance
    assert app.state.trade_service.sweep_orphans_locked in hooks
