import asyncio
import logging
from decimal import Decimal

import pytest

from app.db import init_db, repository
from app.db.repository import SnapshotRow
from app.market import PriceCache
from app.services import snapshots as snap_mod
from app.services.snapshots import SnapshotService, downsample_snapshots
from app.services.trades import TradeService
from tests.api.conftest import StubSource


@pytest.fixture
def parts(tmp_path):
    p = tmp_path / "f.db"
    init_db(p)
    cache = PriceCache()
    lock = asyncio.Lock()
    return p, cache, lock, SnapshotService(p, cache, lock, interval=0.01)


async def test_record_fresh(parts):
    p, _, _, svc = parts
    assert await svc.record() is True
    assert [r.total_value for r in repository.list_snapshots(p)] == [10000.0]


async def test_record_unpriced_uses_avg_cost(parts, caplog):
    p, cache, lock, svc = parts
    cache.update("AAPL", 100.0)
    await TradeService(p, cache, StubSource(), lock).execute("AAPL", "buy", 1)
    svc2 = SnapshotService(p, PriceCache(), lock)
    with caplog.at_level(logging.WARNING):
        assert await svc2.record() is True
    assert repository.list_snapshots(p)[0].total_value == 10000.0
    assert any("AAPL" in r.getMessage() for r in caplog.records if r.levelname == "WARNING")


async def test_post_trade_snapshot_with_unpriced_holding(parts, caplog):
    p, cache, lock, svc = parts
    repository.apply_trade(
        p, ticker="MSFT", side="buy", quantity=Decimal("1"), price=Decimal("50")
    )
    cache.update("AAPL", 100.0)
    before = len(repository.list_snapshots(p))
    trades = TradeService(p, cache, StubSource(), lock, snapshots=svc)
    with caplog.at_level(logging.WARNING):
        await trades.execute("AAPL", "buy", 1)
    rows = repository.list_snapshots(p)
    assert len(rows) == before + 1
    assert rows[-1].total_value == 10000.0
    assert any("MSFT" in r.getMessage() for r in caplog.records if r.levelname == "WARNING")


async def test_run_survives_errors_and_cancels(parts, monkeypatch):
    p, _, _, svc = parts
    real = snap_mod.get_portfolio
    calls = {"n": 0}

    def flaky(*a, **k):
        calls["n"] += 1
        if calls["n"] == 1:
            raise RuntimeError("boom")
        return real(*a, **k)

    monkeypatch.setattr(snap_mod, "get_portfolio", flaky)
    task = asyncio.create_task(svc.run())
    await asyncio.sleep(0.15)
    assert len(repository.list_snapshots(p)) >= 2
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    n = len(repository.list_snapshots(p))
    await asyncio.sleep(0.05)
    assert len(repository.list_snapshots(p)) == n


async def test_trade_records_snapshot_without_deadlock(parts):
    p, cache, lock, svc = parts
    cache.update("AAPL", 100.0)
    trades = TradeService(p, cache, StubSource(), lock, snapshots=svc)
    res = await asyncio.wait_for(trades.execute("AAPL", "buy", 5), 2)
    rows = repository.list_snapshots(p)
    assert len(rows) == 1
    assert rows[0].total_value == res["portfolio"]["total_value"]


async def test_trade_survives_snapshot_failure(parts, monkeypatch):
    p, cache, lock, svc = parts
    cache.update("AAPL", 100.0)

    async def boom():
        raise RuntimeError("x")

    monkeypatch.setattr(svc, "_record_locked", boom)
    trades = TradeService(p, cache, StubSource(), lock, snapshots=svc)
    res = await trades.execute("AAPL", "buy", 1)
    assert res["trade"]["ticker"] == "AAPL"
    assert repository.list_positions(p)[0].quantity == 1


def _rows(n):
    return [SnapshotRow(float(i), float(i)) for i in range(n)]


def test_downsample_small_unchanged():
    rows = _rows(10)
    assert downsample_snapshots(rows, 20) is rows


def test_downsample_keeps_first_last_and_bounds():
    rows = _rows(5000)
    out = downsample_snapshots(rows, 100)
    assert out[0] == rows[0] and out[-1] == rows[-1]
    assert len(out) <= 101
    times = [r.time for r in out]
    assert times == sorted(set(times))


async def test_run_invokes_maintenance_under_lock(parts):
    _, _, lock, svc = parts
    seen: list[bool] = []

    async def hook() -> None:
        seen.append(lock.locked())
        if len(seen) == 1:
            raise RuntimeError("hook failed")  # must not stop the loop

    svc.add_maintenance(hook)
    task = asyncio.create_task(svc.run())
    await asyncio.sleep(0.05)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert len(seen) >= 2
    assert all(seen)
