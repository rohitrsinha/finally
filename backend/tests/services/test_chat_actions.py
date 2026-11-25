"""ActionExecutor tests against the real TradeService / WatchlistService."""

from __future__ import annotations

import asyncio
import sqlite3

import pytest

from app.db import init_db, repository
from app.market import PriceCache
from app.services.chat_actions import ActionExecutor
from app.services.trades import TradeService
from app.services.watchlist import WatchlistService
from tests.api.conftest import StubSource


@pytest.fixture
def parts(tmp_path):
    path = tmp_path / "finally.db"
    init_db(path)
    cache = PriceCache()
    cache.update("AAPL", 100.0)
    cache.update("NVDA", 50.0)
    cache.update("TSLA", 250.0)
    cache.update("META", 100.0)
    source = StubSource()
    lock = asyncio.Lock()
    trades = TradeService(path, cache, source, lock, price_wait=0.05)
    wl = WatchlistService(path, cache, source, lock)
    return path, cache, trades, ActionExecutor(path, cache, trades, wl)


async def _run(ex, trades=(), wl=(), **kw):
    plan = await ex.plan(list(trades), list(wl))
    return await ex.run(plan.actions, plan.over_cap, **kw)


def _t(ticker, side, qty):
    return {"ticker": ticker, "side": side, "quantity": qty}


async def test_buy_ok(parts):
    path, _, _, ex = parts
    res = await _run(ex, [_t("NVDA", "buy", 5)])
    assert res == [
        {
            "kind": "trade", "status": "ok", "ticker": "NVDA", "side": "buy",
            "quantity": 5.0, "price": 50.0, "total": 250.0,
        }
    ]
    assert repository.get_cash_balance(path) == 9750.0


async def test_independent_failure(parts):
    _, _, _, ex = parts
    res = await _run(ex, [_t("TSLA", "buy", 500), _t("AAPL", "buy", 1)])
    assert res[0]["status"] == "failed" and res[0]["code"] == "insufficient_cash"
    assert res[0]["have"] == 10000.0 and res[0]["need"] == 125000.0
    assert res[0]["reason"]
    assert res[1]["status"] == "ok"


async def test_d12_worked_example(parts):
    path, _, _, ex = parts
    await _run(ex, [_t("AAPL", "buy", 14)])
    c = sqlite3.connect(path)
    c.execute("UPDATE users_profile SET cash_balance = 50")
    c.commit()
    c.close()
    res = await _run(
        ex, [_t("AAPL", "buy", 6), _t("AAPL", "sell", 15), _t("AAPL", "sell", 10)]
    )
    assert res[0]["code"] == "insufficient_cash"
    assert res[1]["status"] == "skipped" and res[1]["code"] == "skipped_dependency"
    assert res[1]["depends_on"] == {
        "kind": "trade", "side": "buy", "quantity": 6.0, "ticker": "AAPL", "status": "failed",
    }
    assert res[2]["status"] == "ok"
    assert repository.list_positions(path)[0].quantity == 4.0


async def test_invalid_inputs_never_raise(parts):
    _, _, _, ex = parts
    res = await _run(
        ex,
        [
            {"ticker": None, "side": "buy", "quantity": 5},
            _t("AAPL", "hold", 1),
            _t("AAPL", "buy", "abc"),
            7,
        ],
    )
    assert [r["code"] for r in res] == [
        "invalid_ticker", "invalid_side", "invalid_quantity", "invalid_order",
    ]
    assert res[0]["ticker"] is None
    assert all(r["status"] == "failed" for r in res)


async def test_sell_without_holding(parts):
    _, _, _, ex = parts
    res = await _run(ex, [_t("AAPL", "sell", 999)])
    assert res[0]["code"] == "insufficient_shares" and res[0]["held"] == 0.0


async def test_watchlist_results(parts):
    _, _, _, ex = parts
    res = await _run(
        ex,
        wl=[
            {"ticker": "PYPL", "action": "add"},
            {"ticker": "AAPL", "action": "add"},
            {"ticker": "ZZZZ", "action": "remove"},
            {"ticker": "bad ticker!", "action": "add"},
            {"ticker": "PYPL", "action": "drop"},
        ],
    )
    assert res[0]["status"] == "ok" and res[0]["watchlist_action"] == "add"
    assert res[1]["code"] == "watchlist_duplicate"
    assert res[1]["reason"] == "AAPL is already on your watchlist"
    assert res[2]["code"] == "watchlist_not_found"
    assert res[3]["code"] == "invalid_ticker"
    assert res[4]["code"] == "invalid_order"


async def test_trades_before_watchlist(parts):
    _, _, _, ex = parts
    plan = await ex.plan([_t("AAPL", "buy", 1)], [{"ticker": "PYPL", "action": "add"}])
    assert [a.kind for a in plan.actions] == ["trade", "watchlist"]
    res = await ex.run(plan.actions, plan.over_cap)
    assert [r["kind"] for r in res] == ["trade", "watchlist"]


async def test_cap(parts):
    path, _, _, ex = parts
    res = await _run(ex, [_t("AAPL", "buy", 1)] * 12)
    assert [r["status"] for r in res].count("ok") == 10
    assert [r["code"] for r in res[10:]] == ["skipped_cap", "skipped_cap"]
    assert repository.list_positions(path)[0].quantity == 10.0


class _SlowTrades:
    def __init__(self, inner):
        self._inner = inner
        self.price_wait = inner.price_wait

    async def execute(self, *a):
        await asyncio.sleep(0.1)
        return await self._inner.execute(*a)


async def test_deadline(parts):
    path, cache, trades, _ = parts
    wl = WatchlistService(path, cache, StubSource(), asyncio.Lock())
    ex = ActionExecutor(path, cache, _SlowTrades(trades), wl)
    loop = asyncio.get_running_loop()
    deadline = loop.time() + ex.action_start_min + 0.05
    res = await _run(ex, [_t("AAPL", "buy", 1)] * 3, deadline=deadline)
    assert res[0]["status"] == "ok"
    assert [r["code"] for r in res[1:]] == ["skipped_timeout"] * 2
    assert res[1]["reason"] == "not run: the request ran out of time"
    assert repository.list_positions(path)[0].quantity == 1.0


async def test_no_deadline_no_timeout(parts):
    _, _, _, ex = parts
    res = await _run(ex, [_t("AAPL", "buy", 1)] * 3)
    assert all(r["status"] == "ok" for r in res)


async def test_unknown_exception(parts, caplog):
    path, cache, trades, _ = parts

    class Boom:
        price_wait = 0.05

        async def execute(self, *a):
            raise RuntimeError("secret detail")

    wl = WatchlistService(path, cache, StubSource(), asyncio.Lock())
    ex = ActionExecutor(path, cache, Boom(), wl)
    res = await _run(ex, [_t("AAPL", "buy", 1), _t("NVDA", "buy", 1)])
    assert [r["code"] for r in res] == ["unknown_outcome", "unknown_outcome"]
    assert "secret detail" not in str(res)
    assert "chat action failed" in caplog.text


async def test_needs_confirmation(parts):
    _, _, _, ex = parts
    plan = await ex.plan([_t("META", "buy", 2), _t("META", "sell", 2)], [])
    assert plan.needs_confirmation is True
    assert plan.dependencies == {1: 0}
    plan2 = await ex.plan([_t("AAPL", "buy", 1)], [{"ticker": "PYPL", "action": "add"}])
    assert plan2.needs_confirmation is False


async def test_proposed_and_from_stored(parts):
    path, _, _, ex = parts
    plan = await ex.plan(
        [_t("META", "buy", 2), _t("META", "sell", 2)], [{"ticker": "PYPL", "action": "add"}]
    )
    rows = ex.proposed_rows(plan)
    assert [r["status"] for r in rows] == ["proposed"] * 3
    assert [r["step"] for r in rows] == [1, 2, 3]
    assert rows[1]["depends_on_step"] == 1 and rows[0]["depends_on_step"] is None
    actions, steps = ex.from_stored(rows)
    assert [(a.kind, a.ticker, a.side, a.watchlist_action) for a in actions] == [
        (a.kind, a.ticker, a.side, a.watchlist_action) for a in plan.actions
    ]
    assert [a.quantity for a in actions] == [a.quantity for a in plan.actions]
    res = await ex.run(actions, steps=steps)
    assert [r["status"] for r in res] == ["ok", "ok", "ok"]
    assert [r["step"] for r in res] == [1, 2, 3]
    assert res[1]["depends_on_step"] == 1
    assert repository.list_positions(path) == []


async def test_proposed_rows_include_cap(parts):
    _, _, _, ex = parts
    plan = await ex.plan([_t("AAPL", "buy", 1)] * 11, [])
    rows = ex.proposed_rows(plan)
    assert rows[-1]["code"] == "skipped_cap"
    actions, _ = ex.from_stored(rows)
    assert len(actions) == 10


async def test_no_portfolio_in_results(parts):
    _, _, _, ex = parts
    res = await _run(ex, [_t("AAPL", "buy", 1)])
    assert "portfolio" not in res[0]


async def test_state_read_failure_keeps_earlier_results(parts, monkeypatch):
    """WR-01: a read failure on action N must not drop the committed results of 1..N-1."""
    path, _, _, ex = parts
    plan = await ex.plan([_t("AAPL", "buy", 1), _t("NVDA", "buy", 2)], [])
    real = ex.read_state
    calls = {"n": 0}

    async def flaky(extra=()):
        calls["n"] += 1
        if calls["n"] == 2:
            raise sqlite3.OperationalError("database is locked")
        return await real(extra)

    monkeypatch.setattr(ex, "read_state", flaky)
    res = await ex.run(plan.actions, plan.over_cap)
    assert res[0]["status"] == "ok" and res[0]["ticker"] == "AAPL"
    assert res[1]["status"] == "failed" and res[1]["code"] == "state_unavailable"
    assert res[1]["reason"]
    assert [p.ticker for p in repository.list_positions(path)] == ["AAPL"]


async def test_padded_side_executes_directly(parts):
    """WR-05: a side the planner accepts must not fail with invalid_side when executed."""
    path, _, _, ex = parts
    res = await _run(ex, [_t("AAPL", "buy ", 2), _t("AAPL", " Sell", 1)])
    assert [r["status"] for r in res] == ["ok", "ok"]
    assert repository.list_positions(path)[0].quantity == 1.0
