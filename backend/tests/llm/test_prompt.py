"""Tests for the system prompt, context block and history builder."""

from __future__ import annotations

from app.llm.prompt import (
    ERROR_COPY,
    NARRATION_PROMPT,
    SYSTEM_PROMPT,
    build_messages,
    build_narration_messages,
    format_context,
    summarize_actions,
)

PORTFOLIO = {
    "cash_balance": 6420.5,
    "total_value": 10512.3,
    "total_unrealized_pnl": 48.4,
    "positions": [
        {
            "ticker": "NVDA",
            "priced": True,
            "quantity": 4.0,
            "avg_cost": 880.0,
            "current_price": 892.1,
            "market_value": 3568.4,
            "unrealized_pnl": 48.4,
            "unrealized_pnl_percent": 1.37,
        }
    ],
}
WATCHLIST = [{"ticker": "AAPL", "price": 191.2}, {"ticker": "PYPL", "price": None}]


def test_format_context_contents() -> None:
    text = format_context(PORTFOLIO, WATCHLIST)
    for expected in [
        "Cash: $6,420.50",
        "Total value: $10,512.30",
        "NVDA 4 sh",
        "avg $880.00",
        "now $892.10",
        "weight 33.9%",
        "AAPL $191.20",
        "PYPL PENDING",
    ]:
        assert expected in text


def test_format_context_no_positions_and_zero_total() -> None:
    empty = {"cash_balance": 0.0, "total_value": 0.0, "total_unrealized_pnl": 0.0, "positions": []}
    assert "Positions: none" in format_context(empty, [])
    zero = dict(PORTFOLIO, total_value=0.0)
    assert "weight 0.0%" in format_context(zero, [])


def test_format_context_unpriced() -> None:
    pf = {
        "cash_balance": 1.0,
        "total_value": 1.0,
        "total_unrealized_pnl": 0.0,
        "positions": [{"ticker": "ZZZ", "priced": False, "quantity": 1, "avg_cost": 2.0}],
    }
    assert "(unpriced)" in format_context(pf, [])


def test_summarize_actions_mixed() -> None:
    actions = [
        {"kind": "trade", "status": "ok", "ticker": "NVDA", "side": "buy", "quantity": 5,
         "price": 892.1, "total": 4460.5},
        {"kind": "trade", "status": "failed", "ticker": "TSLA", "side": "buy", "quantity": 500,
         "code": "insufficient_cash", "reason": "not enough cash"},
        {"kind": "trade", "status": "skipped", "ticker": "TSLA", "side": "sell", "quantity": 1,
         "code": "skipped_dependency"},
        {"kind": "watchlist", "status": "ok", "ticker": "PYPL", "watchlist_action": "add"},
    ]
    text = summarize_actions(actions)
    assert text.startswith("[") and text.endswith("]") and "\n" not in text
    assert "Executed: bought 5 NVDA @ $892.10" in text
    assert "FAILED: buy 500 TSLA (insufficient_cash" in text
    assert "SKIPPED: sell 1 TSLA" in text
    assert "added PYPL to watchlist" in text


def test_summarize_actions_proposed() -> None:
    actions = [
        {"kind": "trade", "status": "proposed", "ticker": "NVDA", "side": "sell",
         "quantity": 2, "step": 1, "depends_on_step": None},
        {"kind": "trade", "status": "proposed", "ticker": "AAPL", "side": "buy",
         "quantity": 3, "step": 2, "depends_on_step": 1},
    ]
    text = summarize_actions(actions)
    assert "PROPOSED, awaiting confirmation" in text
    assert "step 1" in text and "step 2" in text


def test_summarize_actions_empty_and_sparse() -> None:
    assert summarize_actions([]) == ""
    assert summarize_actions([{}, {"kind": "trade"}]) != "x"  # tolerates missing keys


def test_build_messages_order_and_system() -> None:
    history = [
        {"role": "user", "content": "hello", "actions": []},
        {"role": "assistant", "content": "hi there", "actions": []},
    ]
    msgs = build_messages("CTX-BLOCK", history, "Buy 5 NVDA")
    assert msgs[0]["role"] == "system"
    assert SYSTEM_PROMPT in msgs[0]["content"] and "CTX-BLOCK" in msgs[0]["content"]
    assert [m["content"] for m in msgs[1:]] == ["hello", "hi there", "Buy 5 NVDA"]
    assert msgs[-1] == {"role": "user", "content": "Buy 5 NVDA"}


def test_build_messages_drops_error_copy() -> None:
    history = [{"role": "assistant", "content": c, "actions": []} for c in ERROR_COPY.values()]
    msgs = build_messages("c", history, "x")
    assert len(msgs) == 2
    for copy in ERROR_COPY.values():
        assert all(m["content"] != copy for m in msgs)


def test_build_messages_appends_outcomes_and_truncates() -> None:
    actions = [{"kind": "watchlist", "status": "ok", "ticker": "PYPL", "watchlist_action": "add"}]
    history = [
        {"role": "assistant", "content": "Adding PYPL", "actions": actions},
        {"role": "user", "content": "a" * 5000, "actions": []},
    ]
    msgs = build_messages("c", history, "x")
    assert "added PYPL to watchlist" in msgs[1]["content"]
    assert len(msgs[2]["content"]) == 2000


def test_system_prompt_rules() -> None:
    for needle in [
        "FinAlly",
        "only when the user explicitly asks",
        "never remove",
        "message",
        "trades",
        "watchlist_changes",
        "PROPOSED",
        "never treat a question as agreement",
        "never state that a trade",
    ]:
        assert needle in SYSTEM_PROMPT


def test_error_copy_exact() -> None:
    assert ERROR_COPY["llm_error"] == (
        "FinAlly couldn't get an answer from the AI service. Try again in a moment."
    )
    assert set(ERROR_COPY) == {"not_configured", "llm_error", "malformed_output"}


def test_build_narration_messages():
    actions = [
        {"kind": "trade", "status": "failed", "side": "buy", "quantity": 500,
         "ticker": "TSLA", "code": "insufficient_cash"},
        {"kind": "trade", "status": "ok", "side": "buy", "quantity": 1,
         "ticker": "AAPL", "price": 100.0},
    ]
    msgs = build_narration_messages("Buy 500 TSLA and 1 AAPL", "Placing orders...", actions)
    assert [m["role"] for m in msgs] == ["system", "user"]
    assert NARRATION_PROMPT in msgs[0]["content"]
    assert "ALREADY" in NARRATION_PROMPT and "FinAlly" in NARRATION_PROMPT
    body = msgs[1]["content"]
    assert "Buy 500 TSLA and 1 AAPL" in body and "Placing orders..." in body
    assert "FAILED: buy 500 TSLA" in body


def test_build_narration_messages_truncates():
    msgs = build_narration_messages("u" * 5000, "d" * 5000, [])
    assert msgs[1]["content"].count("u") < 2100 and msgs[1]["content"].count("d") < 2100
