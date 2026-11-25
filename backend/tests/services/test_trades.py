"""TradeService, parse_quantity tests."""

from __future__ import annotations

import asyncio
import sqlite3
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
    svc = TradeService(path, cache, source, asyncio.Lock(), price_wait=0.05)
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


async def test_side_is_stripped_like_the_planner(parts):
    """WR-05: planner and executor must agree on padded/mixed-case sides."""
    _, _, _, svc = parts
    assert (await svc.execute("AAPL", " Buy ", 2))["trade"]["side"] == "buy"
    assert (await svc.execute("AAPL", "sell ", 1))["trade"]["side"] == "sell"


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


class SeedingSource(StubSource):
    def __init__(self, cache, delay=0.0):
        super().__init__()
        self.cache = cache
        self.delay = delay

    async def add_ticker(self, ticker):
        await super().add_ticker(ticker)
        self.started_with = (self.started_with or []) + [ticker]
        if self.delay:
            asyncio.get_running_loop().call_later(
                self.delay, self.cache.update, ticker, 25.0
            )
        else:
            self.cache.update(ticker, 25.0)


def _svc(tmp_path, delay=None, wait=0.05):
    path = tmp_path / "finally.db"
    init_db(path)
    cache = PriceCache()
    source = StubSource() if delay is None else SeedingSource(cache, delay)
    return path, source, TradeService(path, cache, source, asyncio.Lock(), price_wait=wait)


async def test_untracked_buy_seeded_fills(tmp_path):
    path, source, svc = _svc(tmp_path, delay=0.0)
    res = await svc.execute("PYPL", "buy", 2)
    assert res["trade"]["price"] == 25.0
    assert source.added == ["PYPL"]
    assert repository.list_positions(path)[0].quantity == 2.0


async def test_untracked_buy_waits_for_delayed_price(tmp_path):
    _, _, svc = _svc(tmp_path, delay=0.1, wait=1.0)
    res = await svc.execute("PYPL", "buy", 1)
    assert res["trade"]["price"] == 25.0


async def test_no_price_keeps_tracking(tmp_path):
    path, source, svc = _svc(tmp_path)
    with pytest.raises(TradeError) as e:
        await svc.execute("ZZZZ", "buy", 1)
    assert e.value.code == "no_price"
    assert source.added == ["ZZZZ"]
    assert source.removed == []
    assert repository.get_cash_balance(path) == 10000.0
    with connect(path) as conn:
        assert conn.execute("SELECT COUNT(*) AS n FROM trades").fetchone()["n"] == 0


async def test_insufficient_cash_untracks_orphan(tmp_path):
    _, source, svc = _svc(tmp_path, delay=0.0)
    with pytest.raises(TradeError) as e:
        await svc.execute("PYPL", "buy", 1_000_000)
    assert e.value.code == "insufficient_cash"
    assert source.removed == ["PYPL"]


async def test_sell_unheld_unpriced_is_insufficient_shares(tmp_path):
    _, source, svc = _svc(tmp_path)
    with pytest.raises(TradeError) as e:
        await svc.execute("ZZZZ", "sell", 1)
    assert e.value.code == "insufficient_shares"
    assert e.value.extra["held_quantity"] == 0.0
    assert source.added == []


async def test_price_wait_does_not_hold_lock(tmp_path):
    """GR-01: other trades proceed while an untracked buy waits for its first quote."""
    path = tmp_path / "finally.db"
    init_db(path)
    cache = PriceCache()
    cache.update("AAPL", 100.0)
    lock = asyncio.Lock()
    svc = TradeService(path, cache, SeedingSource(cache, delay=0.5), lock, price_wait=2.0)
    slow = asyncio.create_task(svc.execute("PYPL", "buy", 1))
    await asyncio.sleep(0.1)
    assert not lock.locked()
    # Completes well before the PYPL quote arrives.
    await asyncio.wait_for(svc.execute("AAPL", "buy", 1), 0.3)
    assert not slow.done()
    res = await slow
    assert res["trade"]["price"] == 25.0


async def test_price_changed_during_wait_fills_at_latest(tmp_path):
    """GR-01: a quote update between the wait and the fill is honoured."""
    path = tmp_path / "finally.db"
    init_db(path)
    cache = PriceCache()
    lock = asyncio.Lock()
    svc = TradeService(path, cache, SeedingSource(cache, delay=0.05), lock, price_wait=1.0)
    orig = svc._await_price

    async def wait_then_hold(ticker):
        price = await orig(ticker)
        cache.update(ticker, 30.0)  # a newer tick lands before the lock is re-acquired
        return price

    svc._await_price = wait_then_hold
    res = await svc.execute("PYPL", "buy", 1)
    assert res["trade"]["price"] == 30.0


# --- GR-02: orphan ticker cleanup -------------------------------------------------------


async def test_no_price_orphan_swept_after_ttl(tmp_path):
    path, source, svc = _svc(tmp_path)
    with pytest.raises(TradeError):
        await svc.execute("ZZZZ", "buy", 1)
    async with svc._lock:
        await svc.sweep_orphans_locked()
    assert source.removed == []  # still inside orphan_ttl: a retry can fill
    svc.orphan_ttl = 0.0
    async with svc._lock:
        await svc.sweep_orphans_locked()
    assert source.removed == ["ZZZZ"]
    assert svc._pending == {}


async def test_sweep_keeps_watched_ticker(tmp_path):
    path, source, svc = _svc(tmp_path)
    with pytest.raises(TradeError):
        await svc.execute("ZZZZ", "buy", 1)
    repository.add_watchlist_ticker(path, "ZZZZ")
    svc.orphan_ttl = 0.0
    async with svc._lock:
        await svc.sweep_orphans_locked()
    assert source.removed == []
    assert svc._pending == {}


class UnpricedSource(StubSource):
    unpriced_tickers = {"ZZZZ"}


async def test_no_price_known_unpriced_dropped_immediately(tmp_path):
    path = tmp_path / "finally.db"
    init_db(path)
    source = UnpricedSource()
    svc = TradeService(path, PriceCache(), source, asyncio.Lock(), price_wait=0.05)
    with pytest.raises(TradeError) as e:
        await svc.execute("ZZZZ", "buy", 1)
    assert e.value.code == "no_price"
    assert source.removed == ["ZZZZ"]
    assert svc._pending == {}


async def test_non_trade_error_untracks_orphan(tmp_path, monkeypatch):
    _, source, svc = _svc(tmp_path, delay=0.0)

    def busy(*_a, **_k):
        raise sqlite3.OperationalError("database is locked")

    monkeypatch.setattr(repository, "apply_trade", busy)
    with pytest.raises(sqlite3.OperationalError):
        await svc.execute("PYPL", "buy", 1)
    assert source.removed == ["PYPL"]
    assert svc._pending == {}


async def test_cancelled_buy_untracks_orphan(tmp_path):
    _, source, svc = _svc(tmp_path, delay=10.0, wait=5.0)
    task = asyncio.create_task(svc.execute("PYPL", "buy", 1))
    await asyncio.sleep(0.1)
    assert source.added == ["PYPL"]
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert source.removed == ["PYPL"]
    assert svc._pending == {}


async def test_retry_after_timeout_fills_and_clears_pending(tmp_path):
    path, source, svc = _svc(tmp_path)
    with pytest.raises(TradeError):
        await svc.execute("ZZZZ", "buy", 1)
    assert "ZZZZ" in svc._pending
    svc._cache.update("ZZZZ", 10.0)  # the next poll priced it
    res = await svc.execute("ZZZZ", "buy", 1)
    assert res["trade"]["price"] == 10.0
    assert svc._pending == {}
    svc.orphan_ttl = 0.0
    async with svc._lock:
        await svc.sweep_orphans_locked()
    assert source.removed == []
