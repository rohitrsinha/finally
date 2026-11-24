"""Watchlist add/remove endpoint tests."""

from __future__ import annotations

import time

from fastapi.testclient import TestClient

from tests.api.conftest import StubSource


def test_add_returns_201_with_price(client):
    time.sleep(0.2)
    r = client.post("/api/watchlist", json={"ticker": " pypl "})
    assert r.status_code == 201
    body = r.json()
    assert body["ticker"] == "PYPL"
    assert isinstance(body["price"], float) and body["price"] > 0
    items = client.get("/api/watchlist").json()
    assert len(items) == 11
    assert items[-1]["ticker"] == "PYPL"


def test_add_invalid_duplicate_and_422(client):
    r = client.post("/api/watchlist", json={"ticker": "1AB"})
    assert r.status_code == 400
    assert "Invalid ticker symbol" in r.json()["detail"]
    r = client.post("/api/watchlist", json={"ticker": "AAPL"})
    assert r.status_code == 409
    assert r.json() == {"detail": "AAPL is already on your watchlist"}
    assert client.post("/api/watchlist", json={}).status_code == 422


def test_delete(client):
    assert client.delete("/api/watchlist/aapl").status_code == 204
    r = client.delete("/api/watchlist/aapl")
    assert r.status_code == 404
    assert r.json() == {"detail": "AAPL is not on your watchlist"}
    assert client.delete("/api/watchlist/1AB").status_code == 400
    assert "AAPL" not in [i["ticker"] for i in client.get("/api/watchlist").json()]


def test_pending_ticker(make_app):
    with TestClient(make_app(source=StubSource())) as c:
        r = c.post("/api/watchlist", json={"ticker": "ZZZZ"})
        assert r.status_code == 201
        assert r.json()["price"] is None
        items = {i["ticker"]: i for i in c.get("/api/watchlist").json()}
        assert items["ZZZZ"]["price"] is None


def test_persistence_across_apps(make_app):
    with TestClient(make_app(source=StubSource())) as c:
        assert c.post("/api/watchlist", json={"ticker": "PYPL"}).status_code == 201
        assert c.delete("/api/watchlist/NFLX").status_code == 204
    with TestClient(make_app(source=StubSource())) as c2:
        tickers = [i["ticker"] for i in c2.get("/api/watchlist").json()]
    assert "PYPL" in tickers
    assert "NFLX" not in tickers


class FailOnceSource(StubSource):
    def __init__(self) -> None:
        super().__init__()
        self.failed = False

    async def add_ticker(self, ticker: str) -> None:
        if not self.failed:
            self.failed = True
            raise RuntimeError("source down")
        await super().add_ticker(ticker)


def test_add_failure_rolls_back_and_retry_succeeds(make_app):
    with TestClient(make_app(source=FailOnceSource()), raise_server_exceptions=False) as c:
        assert c.post("/api/watchlist", json={"ticker": "PYPL"}).status_code == 500
        assert "PYPL" not in [i["ticker"] for i in c.get("/api/watchlist").json()]
        assert c.post("/api/watchlist", json={"ticker": "PYPL"}).status_code == 201
