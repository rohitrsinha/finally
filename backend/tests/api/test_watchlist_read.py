"""Read-only watchlist endpoint tests."""

from __future__ import annotations

import time

from fastapi.testclient import TestClient

from app.db import DEFAULT_WATCHLIST
from tests.api.conftest import StubSource

KEYS = {
    "ticker", "price", "previous_price", "change", "direction",
    "day_change", "day_change_percent", "timestamp",
}


def test_watchlist_live_prices(client):
    time.sleep(0.3)  # let the fast simulator seed the cache
    r = client.get("/api/watchlist")
    assert r.status_code == 200
    items = r.json()
    assert [i["ticker"] for i in items] == list(DEFAULT_WATCHLIST)
    for item in items:
        assert KEYS <= set(item)
        assert item["price"] is not None


def test_watchlist_pending_shape(make_app):
    with TestClient(make_app(source=StubSource())) as c:
        items = c.get("/api/watchlist").json()
    assert len(items) == 10
    for item in items:
        assert KEYS <= set(item)
        for k in ("price", "previous_price", "day_change_percent", "direction"):
            assert item[k] is None
