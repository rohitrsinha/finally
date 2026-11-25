"""TradeService, parse_quantity tests."""

from __future__ import annotations

import asyncio
from decimal import Decimal

import pytest

from app.db import connect, init_db, repository
from app.market import PriceCache
from app.services.trades import MAX_QTY, TradeError, TradeService, parse_quantity
from tests.api.conftest import StubSource


@pytest.fixture
def parts(tmp_path):
    path = tmp_path / "finally.db"
    init_db(path)
    cache = PriceCache()
    cache.update("AAPL", 100.0)
    source = StubSource()
    svc = TradeService(path, cache, source, asyncio.Lock())
    return path, cache, source, svc


def test_max_qty():
    assert MAX_QTY == Decimal("1000000")


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("5", Decimal("5.0000")),
        (2.5, Decimal("2.5000")),
        (0.0001, Decimal("0.0001")),
        (1000000, Decimal("1000000.0000")),
    ],
)
def test_parse_quantity_valid(raw, expected):
    assert parse_quantity(raw) == expected


@pytest.mark.parametrize(
    "raw",
    [0, -1, 0.00001, 1.23456, 1000000.0001, 1e9, True, None, "abc",
     float("nan"), float("inf")],
)
def test_parse_quantity_invalid(raw):
    with pytest.raises(TradeError) as exc:
        parse_quantity(raw)
    assert exc.value.code == "invalid_quantity"


async def test_weighted_average(parts):
    path, cache, _, svc = parts
    await svc.execute("AAPL", "buy", 10)
    cache.update("AAPL", 110.0)
    await svc.execute("AAPL", "buy", 10)
    pos = repository.list_positions(path)[0]
    assert pos.quantity == 20.0
    assert pos.avg_cost == 105.0
    await svc.execute("AAPL", "sell", 5)
    assert repository.list_positions(path)[0].avg_cost == 105.0


async def test_dust_removed(parts):
    path, _, _, svc = parts
    await svc.execute("AAPL", "buy", 0.1)
    await svc.execute("AAPL", "buy", 0.2)
    await svc.execute("AAPL", "sell", 0.3)
    assert repository.list_positions(path) == []
    with connect(path) as conn:
        assert conn.execute("SELECT COUNT(*) AS n FROM positions").fetchone()["n"] == 0


async def test_concurrent_buys(parts):
    path, _, _, svc = parts
    await asyncio.wait_for(
        asyncio.gather(*(svc.execute("AAPL", "buy", 1) for _ in range(20))), 5
    )
    assert repository.get_cash_balance(path) == 8000.0
    assert repository.list_positions(path)[0].quantity == 20.0
    with connect(path) as conn:
        assert conn.execute("SELECT COUNT(*) AS n FROM trades").fetchone()["n"] == 20


async def test_tracked_set(parts):
    _, cache, source, svc = parts
    cache.update("PYPL", 50.0)
    await svc.execute("PYPL", "buy", 1)
    assert source.added == ["PYPL"]
    await svc.execute("PYPL", "sell", 1)
    assert "PYPL" in source.removed
    await svc.execute("AAPL", "buy", 1)
    await svc.execute("AAPL", "sell", 1)
    assert "AAPL" not in source.removed


async def test_error_codes(parts):
    _, _, _, svc = parts
    with pytest.raises(TradeError) as e:
        await svc.execute("ZZZZ", "buy", 1)
    assert e.value.code == "no_price"
    with pytest.raises(TradeError) as e:
        await svc.execute(None, "buy", 1)
    assert e.value.code == "invalid_ticker"
    with pytest.raises(TradeError) as e:
        await svc.execute("AAPL", "hold", 1)
    assert e.value.code == "invalid_side"


async def test_post_commit_portfolio_failure_is_best_effort(parts, monkeypatch):
    path, _, _, svc = parts

    def boom(*_a, **_k):
        raise RuntimeError("read failed")

    monkeypatch.setattr("app.services.trades.get_portfolio", boom)
    result = await svc.execute("AAPL", "buy", 1)
    assert result["trade"]["ticker"] == "AAPL"
    assert result["portfolio"] is None
    assert repository.get_cash_balance(path) == 9900.0
    with connect(path) as conn:
        assert conn.execute("SELECT COUNT(*) AS n FROM trades").fetchone()["n"] == 1
