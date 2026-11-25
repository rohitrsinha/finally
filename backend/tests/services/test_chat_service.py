"""ChatService tests: core turn, failure ladder, D-21 plans, time budget."""

from __future__ import annotations

import asyncio
import json
import sqlite3
import time
from datetime import UTC, datetime, timedelta

import pytest

from app.db import init_db, repository
from app.llm import ERROR_COPY, LLMClient, LLMUnavailable
from app.market import PriceCache
from app.services import chat as chat_mod
from app.services.chat import (
    PLAN_COPY,
    ChatService,
    confirmation_summary,
    outcome_note,
)
from app.services.chat_actions import ActionExecutor
from app.services.trades import TradeService
from app.services.watchlist import WatchlistService
from tests.api.conftest import StubSource


class FakeLLMClient(LLMClient):
    def __init__(self, replies=(), available=True, delay=0.0):
        self.replies = list(replies)
        self._available = available
        self.delay = delay
        self.calls: list[list[dict]] = []
        self.timeouts: list[float | None] = []

    @property
    def available(self):
        return self._available

    async def complete(self, messages, *, timeout=None):
        self.calls.append(messages)
        self.timeouts.append(timeout)
        if self.delay:
            await asyncio.sleep(self.delay)
        item = self.replies.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


def reply(message="ok", trades=(), wl=()):
    return json.dumps(
        {"message": message, "trades": list(trades), "watchlist_changes": list(wl)}
    )


def t(ticker, side, qty):
    return {"ticker": ticker, "side": side, "quantity": qty}


def make(tmp_path, llm, **kw):
    path = tmp_path / "finally.db"
    init_db(path)
    cache = PriceCache()
    for tk, p in (("AAPL", 100.0), ("NVDA", 50.0), ("TSLA", 250.0), ("META", 100.0)):
        cache.update(tk, p)
    source = StubSource()
    lock = asyncio.Lock()
    trades = TradeService(path, cache, source, lock, price_wait=0.05)
    wl = WatchlistService(path, cache, source, lock)
    ex = ActionExecutor(path, cache, trades, wl)
    return path, ChatService(path, cache, ex, wl, llm, **kw)


def cash(path):
    return repository.get_cash_balance(path)


# ---- core -----------------------------------------------------------------------


@pytest.mark.parametrize("bad", ["  ", 5, "x" * 2001, None])
async def test_invalid_message(tmp_path, bad):
    path, svc = make(tmp_path, FakeLLMClient())
    with pytest.raises(ValueError):
        await svc.handle(bad)
    assert repository.list_chat_messages(path, 10) == []


async def test_analysis_and_context(tmp_path):
    llm = FakeLLMClient([reply("analysis")])
    path, svc = make(tmp_path, llm)
    out = await svc.handle("how am I doing?")
    assert out["message"] == "analysis" and out["actions"] == [] and out["error"] is None
    assert out["id"] and out["user_message_id"] and out["created_at"]
    rows = repository.list_chat_messages(path, 10)
    assert [r["role"] for r in rows] == ["user", "assistant"]
    assert rows[1]["actions"] == []
    msgs = llm.calls[0]
    assert "Cash: $" in msgs[0]["content"]
    assert msgs[-1] == {"role": "user", "content": "how am I doing?"}


async def test_history_window(tmp_path):
    llm = FakeLLMClient([reply("a")] * 15)
    path, svc = make(tmp_path, llm, history_limit=20)
    for i in range(15):
        await svc.handle(f"q{i}")
    msgs = llm.calls[-1]
    assert len(msgs) == 1 + 20 + 1
    assert msgs[1]["content"] != "q0"


async def test_not_configured(tmp_path):
    llm = FakeLLMClient(available=False)
    path, svc = make(tmp_path, llm)
    out = await svc.handle("hi")
    assert out["error"] == "not_configured"
    assert out["message"] == ERROR_COPY["not_configured"]
    assert llm.calls == []
    assert len(repository.list_chat_messages(path, 10)) == 2


@pytest.mark.parametrize(
    "item,code",
    [
        (LLMUnavailable("x"), "llm_error"),
        (RuntimeError("boom"), "llm_error"),
        ("not json {", "malformed_output"),
    ],
)
async def test_failure_ladder(tmp_path, item, code):
    path, svc = make(tmp_path, FakeLLMClient([item]))
    out = await svc.handle("buy something")
    assert out["error"] == code
    assert out["message"] == ERROR_COPY[code]
    assert cash(path) == 10000.0
    assert len(repository.list_chat_messages(path, 10)) == 2


async def test_independent_execution(tmp_path):
    path, svc = make(tmp_path, FakeLLMClient([reply("done", [t("NVDA", "buy", 5)])]))
    out = await svc.handle("buy nvda")
    assert [a["status"] for a in out["actions"]] == ["ok"]
    assert out["message"] == "done"
    assert repository.list_chat_messages(path, 10)[1]["actions"] == out["actions"]
    assert cash(path) == 9750.0


async def test_independent_failure_note(tmp_path):
    llm = FakeLLMClient([reply("bought", [t("TSLA", "buy", 500), t("AAPL", "buy", 1)])])
    path, svc = make(tmp_path, llm)
    out = await svc.handle("go")
    assert [a["status"] for a in out["actions"]] == ["failed", "ok"]
    assert out["message"] == "bought\n\n" + outcome_note(out["actions"])


async def test_insert_failure_still_replies(tmp_path, monkeypatch):
    path, svc = make(tmp_path, FakeLLMClient([reply("hello")]))
    real = repository.insert_chat_message

    def flaky(db, role, *a, **k):
        if role == "assistant":
            raise sqlite3.OperationalError("disk")
        return real(db, role, *a, **k)

    monkeypatch.setattr(repository, "insert_chat_message", flaky)
    out = await svc.handle("hi")
    assert out["message"] == "hello" and out["id"]


async def test_turns_serialized(tmp_path):
    llm = FakeLLMClient([reply("a"), reply("b")], delay=0.1)
    path, svc = make(tmp_path, llm)
    start = time.monotonic()
    await asyncio.gather(svc.handle("1"), svc.handle("2"))
    assert time.monotonic() - start >= 0.19
    assert [r["role"] for r in repository.list_chat_messages(path, 10)] == [
        "user", "assistant", "user", "assistant",
    ]


# ---- D-21 -------------------------------------------------------------------------

CHAIN = [t("META", "buy", 2), t("META", "sell", 2)]


async def _propose(svc):
    out = await svc.handle("buy then sell meta")
    assert out["message"] == PLAN_COPY
    return out


async def test_plan_proposed_and_confirmed(tmp_path):
    llm = FakeLLMClient([reply("x", CHAIN)])
    path, svc = make(tmp_path, llm)
    out = await _propose(svc)
    assert cash(path) == 10000.0 and repository.list_positions(path) == []
    assert [a["status"] for a in out["actions"]] == ["proposed", "proposed"]
    assert [a["step"] for a in out["actions"]] == [1, 2]
    assert [a["depends_on_step"] for a in out["actions"]] == [None, 1]
    done = await svc.handle("yes")
    assert len(llm.calls) == 1
    assert [a["status"] for a in done["actions"]] == ["ok", "ok"]
    assert [a["step"] for a in done["actions"]] == [1, 2]
    assert done["message"] == confirmation_summary(done["actions"])
    # consumed: a second yes goes to the LLM
    llm.replies.append(reply("nothing pending"))
    await svc.handle("yes")
    assert len(llm.calls) == 2


@pytest.mark.parametrize("text", ["do it", "Yes."])
async def test_other_affirmatives(tmp_path, text):
    llm = FakeLLMClient([reply("x", CHAIN)])
    path, svc = make(tmp_path, llm)
    await _propose(svc)
    out = await svc.handle(text)
    assert len(llm.calls) == 1 and out["actions"][0]["status"] == "ok"


async def test_non_affirmative_goes_to_llm(tmp_path):
    llm = FakeLLMClient([reply("x", CHAIN), reply("sure, which one?")])
    path, svc = make(tmp_path, llm)
    await _propose(svc)
    out = await svc.handle("only the first one")
    assert len(llm.calls) == 2 and out["actions"] == []
    assert repository.list_positions(path) == []


async def test_pending_plan_question_with_identical_actions_reproposes(tmp_path):
    llm = FakeLLMClient([reply("x", CHAIN), reply("because...", CHAIN)])
    path, svc = make(tmp_path, llm)
    await _propose(svc)
    out = await svc.handle("why do these depend on each other?")
    assert out["message"] == PLAN_COPY
    assert [a["status"] for a in out["actions"]] == ["proposed", "proposed"]
    assert cash(path) == 10000.0 and repository.list_positions(path) == []
    # the new plan is pending and confirmable
    done = await svc.handle("yes")
    assert done["actions"][0]["status"] == "ok"


async def test_pending_then_independent_executes(tmp_path):
    llm = FakeLLMClient([reply("x", CHAIN), reply("bought", [t("AAPL", "buy", 1)])])
    path, svc = make(tmp_path, llm)
    await _propose(svc)
    out = await svc.handle("actually just buy aapl")
    assert out["actions"][0]["status"] == "ok"
    llm.replies.append(reply("n/a"))
    await svc.handle("yes")
    assert len(llm.calls) == 3  # old plan no longer pending


async def test_confirmed_plan_failure_daisy_chain(tmp_path):
    llm = FakeLLMClient([reply("x", CHAIN)])
    path, svc = make(tmp_path, llm)
    await _propose(svc)
    c = sqlite3.connect(path)
    c.execute("UPDATE users_profile SET cash_balance = 10")
    c.commit()
    c.close()
    out = await svc.handle("yes")
    a = out["actions"]
    assert a[0]["status"] == "failed"
    assert a[1]["status"] == "skipped" and a[1]["code"] == "skipped_dependency"
    assert a[1]["depends_on"]["side"] == "buy"


async def test_stale_plan_not_pending(tmp_path):
    llm = FakeLLMClient([reply("fresh")])
    path, svc = make(tmp_path, llm)
    old = (datetime.now(UTC) - timedelta(seconds=3600)).isoformat()
    repository.insert_chat_message(
        path, "assistant", PLAN_COPY,
        [{"kind": "trade", "ticker": "META", "side": "buy", "quantity": 2.0,
          "status": "proposed", "step": 1, "depends_on_step": None}],
        created_at=old,
    )
    out = await svc.handle("yes")
    assert len(llm.calls) == 1 and out["message"] == "fresh"


async def test_different_plan_replaces(tmp_path):
    other = [t("AAPL", "buy", 3), t("AAPL", "sell", 3)]
    llm = FakeLLMClient([reply("x", CHAIN), reply("y", other)])
    path, svc = make(tmp_path, llm)
    await _propose(svc)
    out = await svc.handle("do aapl instead")
    assert out["message"] == PLAN_COPY and out["actions"][0]["ticker"] == "AAPL"
    await svc.handle("yes")
    assert [p.ticker for p in repository.list_positions(path)] == []
    assert len([r for r in repository.list_chat_messages(path, 50) if r["role"] == "user"]) == 3


async def test_cap_rows_dropped_on_confirm(tmp_path):
    trades = [t("AAPL", "buy", 1), t("AAPL", "sell", 1)] + [t("NVDA", "buy", 1)] * 10
    llm = FakeLLMClient([reply("x", trades)])
    path, svc = make(tmp_path, llm)
    out = await svc.handle("lots")
    statuses = [a["status"] for a in out["actions"]]
    assert statuses.count("proposed") == 10
    assert [a.get("code") for a in out["actions"] if a["status"] == "skipped"] == [
        "skipped_cap", "skipped_cap",
    ]
    done = await svc.handle("yes")
    assert len(done["actions"]) == 10


async def test_yes_without_plan_unavailable(tmp_path):
    path, svc = make(tmp_path, FakeLLMClient(available=False))
    out = await svc.handle("yes")
    assert out["error"] == "not_configured"


# ---- time budget ------------------------------------------------------------------


async def test_llm_slower_than_cap(tmp_path, monkeypatch):
    monkeypatch.setattr(chat_mod, "ACTION_RESERVE", 0.2)
    llm = FakeLLMClient([reply("late")], delay=5.0)
    path, svc = make(tmp_path, llm, turn_budget=1.7)
    start = time.monotonic()
    out = await svc.handle("hi")
    assert out["error"] == "llm_error"
    assert time.monotonic() - start < 1.7 + 0.5
    assert len(repository.list_chat_messages(path, 10)) == 2


async def test_llm_timeout_kwarg_capped(tmp_path):
    llm = FakeLLMClient([reply("a")])
    path, svc = make(tmp_path, llm, turn_budget=20.0)
    await svc.handle("hi")
    assert llm.timeouts[0] <= 10.0


async def test_actions_skipped_timeout(tmp_path, monkeypatch):
    monkeypatch.setattr(chat_mod, "ACTION_RESERVE", 0.1)
    monkeypatch.setattr(chat_mod, "PERSIST_RESERVE", 0.1)
    trades = [t("AAPL", "buy", 1)] * 4
    llm = FakeLLMClient([reply("go", trades)])
    path, svc = make(tmp_path, llm, turn_budget=3.0)
    svc._executor.action_start_min = 2.0
    real_read = svc._executor.read_state

    async def slow_read(*a, **k):
        await asyncio.sleep(0.5)
        return await real_read(*a, **k)

    svc._executor.read_state = slow_read  # later actions run out of budget
    start = time.monotonic()
    out = await svc.handle("go")
    codes = [a.get("code") for a in out["actions"]]
    assert out["actions"][0]["status"] == "ok"
    assert "skipped_timeout" in codes
    assert "**Note:**" in out["message"]
    assert time.monotonic() - start < 3.5


async def test_confirmation_uses_deadline(tmp_path, monkeypatch):
    monkeypatch.setattr(chat_mod, "ACTION_RESERVE", 0.2)
    llm = FakeLLMClient([reply("x", CHAIN)])
    path, svc = make(tmp_path, llm, turn_budget=3.0)
    await _propose(svc)
    svc._executor.action_start_min = 5.0  # nothing can start in the budget
    out = await svc.handle("yes")
    assert [a.get("code") for a in out["actions"]] == ["skipped_timeout"] * 2


async def test_normal_turn_no_timeout_rows(tmp_path):
    path, svc = make(tmp_path, FakeLLMClient([reply("ok", [t("NVDA", "buy", 1)])]))
    out = await svc.handle("buy")
    assert all(a.get("code") != "skipped_timeout" for a in out["actions"])
