"""Conditional narration step (D-11): failures rewrite the reply, never execute."""

from __future__ import annotations

import asyncio

import pytest

from app.db import repository
from app.llm import LLMUnavailable
from app.services import chat as chat_mod
from app.services.chat import outcome_note
from tests.services.test_chat_service import FakeLLMClient, cash, make, reply, t


class NoNarrationClient(FakeLLMClient):
    @property
    def supports_narration(self):
        return False


MIXED = [t("TSLA", "buy", 500), t("AAPL", "buy", 1)]


def positions(path):
    return {p.ticker for p in repository.list_positions(path)}


async def test_narration_replaces_reply(tmp_path):
    llm = FakeLLMClient([reply("Placing orders", MIXED), reply("TSLA failed; AAPL bought.")])
    path, svc = make(tmp_path, llm)
    out = await svc.handle("buy tsla and aapl")
    assert len(llm.calls) == 2
    assert out["message"] == "TSLA failed; AAPL bought."
    assert "Note:" not in out["message"]
    rows = repository.list_chat_messages(path, 10)
    assert rows[-1]["content"] == "TSLA failed; AAPL bought."
    assert "FAILED: buy 500 TSLA" in llm.calls[1][1]["content"]


async def test_narration_trades_ignored(tmp_path):
    llm = FakeLLMClient([reply("Placing orders", MIXED), reply("done", [t("NVDA", "buy", 100)])])
    path, svc = make(tmp_path, llm)
    out = await svc.handle("buy tsla and aapl")
    assert "NVDA" not in positions(path)
    assert all(a["ticker"] != "NVDA" for a in out["actions"])
    assert len(out["actions"]) == 2


@pytest.mark.parametrize("item", [LLMUnavailable("x"), "not json", RuntimeError("boom")])
async def test_narration_failure_falls_back(tmp_path, item):
    llm = FakeLLMClient([reply("Placing orders", MIXED), item])
    path, svc = make(tmp_path, llm)
    out = await svc.handle("buy tsla and aapl")
    assert out["message"].startswith("Placing orders\n\n")
    assert outcome_note(out["actions"]) in out["message"]


async def test_narration_timeout_falls_back(tmp_path, monkeypatch):
    monkeypatch.setattr(chat_mod, "NARRATION_TIMEOUT", 0.1)
    llm = FakeLLMClient([reply("Placing orders", MIXED), reply("late")])
    orig = llm.complete

    async def slow(messages, *, timeout=None):
        if len(llm.calls) == 1:
            await asyncio.sleep(1.0)
        return await orig(messages, timeout=timeout)

    monkeypatch.setattr(llm, "complete", slow)
    path, svc = make(tmp_path, llm)
    out = await svc.handle("buy tsla and aapl")
    assert out["message"].startswith("Placing orders\n\n")
    assert "Note:" in out["message"]


async def test_no_narration_when_all_ok(tmp_path):
    llm = FakeLLMClient([reply("Buying", [t("AAPL", "buy", 1)])])
    path, svc = make(tmp_path, llm)
    out = await svc.handle("buy aapl")
    assert len(llm.calls) == 1 and out["message"] == "Buying"


async def test_no_narration_when_unsupported(tmp_path):
    llm = NoNarrationClient([reply("Placing orders", MIXED)])
    path, svc = make(tmp_path, llm)
    out = await svc.handle("buy tsla and aapl")
    assert len(llm.calls) == 1
    assert "Note:" in out["message"]


async def test_no_narration_for_proposed_plan_and_confirmation(tmp_path):
    plan = [t("NVDA", "buy", 1), t("NVDA", "sell", 1)]
    llm = FakeLLMClient([reply("plan", plan)])
    path, svc = make(tmp_path, llm)
    out = await svc.handle("buy then sell nvda")
    assert len(llm.calls) == 1
    assert all(a["status"] == "proposed" for a in out["actions"])
    await svc.handle("yes")
    assert len(llm.calls) == 1


async def test_no_narration_when_budget_short(tmp_path, monkeypatch):
    monkeypatch.setattr(chat_mod, "NARRATION_TIMEOUT", 20.0)
    llm = FakeLLMClient([reply("Placing orders", MIXED)])
    path, svc = make(tmp_path, llm, turn_budget=17.0)
    out = await svc.handle("buy tsla and aapl")
    assert len(llm.calls) == 1
    assert "Note:" in out["message"]


async def test_narration_timeout_capped(tmp_path):
    llm = FakeLLMClient([reply("Placing orders", MIXED), reply("narrated")])
    path, svc = make(tmp_path, llm)
    await svc.handle("buy tsla and aapl")
    assert llm.timeouts[1] <= chat_mod.NARRATION_TIMEOUT
    assert cash(path) < 10000.0
