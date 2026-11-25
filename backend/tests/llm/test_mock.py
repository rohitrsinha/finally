"""Tests for the deterministic MockLLMClient."""

from __future__ import annotations

import sys

import pytest

from app.llm import LLMUnavailable, MockLLMClient, parse_reply


async def ask(text, system="sys"):
    msgs = [{"role": "system", "content": system}, {"role": "user", "content": text}]
    return await MockLLMClient().complete(msgs)


async def parsed(text, **kw):
    p = parse_reply(await ask(text, **kw))
    assert p is not None and p.message
    return p


async def test_flags():
    c = MockLLMClient()
    assert c.available is True and c.supports_narration is False


async def test_chip_analyze_uses_cash_line():
    p = await parsed("Analyze my portfolio", system="Header\nCash: $10,000.00\nmore")
    assert "Cash: $10,000.00" in p.message and not p.trades and not p.watchlist_changes


async def test_chip_analyze_without_system_cash():
    p = await parsed("Analyze my portfolio")
    assert not p.trades


async def test_chip_risk():
    p = await parsed("What's my biggest risk?")
    assert "concentration" in p.message and not p.trades


async def test_chip_buy():
    p = await parsed("Buy 5 NVDA")
    assert p.trades == [{"ticker": "NVDA", "side": "buy", "quantity": 5}]
    assert "success" not in p.message.lower()


async def test_chip_watchlist():
    p = await parsed("Add PYPL to my watchlist")
    assert p.watchlist_changes == [{"ticker": "PYPL", "action": "add"}]
    p = await parsed("remove pypl from my watchlist")
    assert p.watchlist_changes == [{"ticker": "PYPL", "action": "remove"}]


async def test_multiple_trades():
    p = await parsed("buy 6 NVDA then sell 15 NVDA")
    assert p.trades == [
        {"ticker": "NVDA", "side": "buy", "quantity": 6},
        {"ticker": "NVDA", "side": "sell", "quantity": 15},
    ]


async def test_fractional_and_bad_values():
    p = await parsed("buy 0.5 aapl")
    assert p.trades[0]["quantity"] == 0.5 and p.trades[0]["ticker"] == "AAPL"
    p = await parsed("buy lots TSLA")
    assert p.trades[0]["quantity"] == "lots"
    p = await parsed("buy 3 null")
    assert p.trades[0]["ticker"] is None


async def test_multi():
    p = await parsed("mock:multi")
    assert [t["ticker"] for t in p.trades] == ["TSLA", "AAPL"]
    assert p.trades[0]["quantity"] == 500
    assert p.watchlist_changes == [{"ticker": "PYPL", "action": "add"}]


async def test_chain():
    p = await parsed("mock:chain")
    assert [(t["side"], t["ticker"]) for t in p.trades] == [("buy", "META"), ("sell", "META")]


async def test_malformed():
    raw = await ask("mock:malformed")
    assert parse_reply(raw) is None


async def test_error():
    with pytest.raises(LLMUnavailable):
        await ask("MOCK:ERROR")


async def test_deterministic_and_no_litellm():
    assert await ask("Buy 5 NVDA") == await ask("Buy 5 NVDA")
    assert "litellm" not in sys.modules
