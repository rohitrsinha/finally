"""Unit tests for the pure action ordering / dependency analysis module."""

from __future__ import annotations

from decimal import Decimal

import pytest

from app.services.action_plan import (
    MAX_ACTIONS,
    PlannedAction,
    PlanState,
    apply_effect,
    find_dependencies,
    is_affirmative,
    is_feasible,
    order_actions,
    runtime_skip,
)


def _state(cash="0", holdings=None, prices=None, watchlist=()) -> PlanState:
    return PlanState(
        cash=Decimal(str(cash)),
        holdings={k: Decimal(str(v)) for k, v in (holdings or {}).items()},
        prices=dict(prices or {}),
        watchlist=frozenset(watchlist),
    )


def _trade(ticker, side, qty) -> dict:
    return {"ticker": ticker, "side": side, "quantity": qty}


def _wl(ticker, action) -> dict:
    return {"ticker": ticker, "action": action}


def _plan(trades=(), wls=()) -> list[PlannedAction]:
    within, over = order_actions(list(trades), list(wls))
    assert over == []
    return within


# ---------------------------------------------------------------- order_actions


def test_max_actions_is_ten():
    assert MAX_ACTIONS == 10


def test_trades_ordered_before_watchlist():
    within, over = order_actions(
        [_trade("AAPL", "buy", 1), _trade("MSFT", "sell", 2)], [_wl("PYPL", "add")]
    )
    assert over == []
    assert [a.index for a in within] == [0, 1, 2]
    assert [a.kind for a in within] == ["trade", "trade", "watchlist"]


def test_cap_marks_overflow():
    trades = [_trade("AAPL", "buy", 1)] * 8
    wls = [_wl(f"T{i}", "add") for i in range(5)]
    within, over = order_actions(trades, wls)
    assert len(within) == 10
    assert [a.kind for a in within].count("trade") == 8
    assert [a.kind for a in within].count("watchlist") == 2
    assert len(over) == 3
    assert all(a.kind == "watchlist" for a in over)
    assert [a.index for a in over] == [10, 11, 12]


def test_null_ticker_is_not_invalid_order():
    (a,) = _plan([_trade(None, "buy", 5)])
    assert a.ticker is None
    assert a.display_ticker is None
    assert a.invalid_code is None


def test_normalizes_fields():
    (a,) = _plan([_trade("aapl", "BUY", "2.5")])
    assert a.ticker == "AAPL"
    assert a.display_ticker == "AAPL"
    assert a.side == "buy"
    assert a.quantity == Decimal("2.5000")
    assert a.raw == _trade("aapl", "BUY", "2.5")


def test_non_dict_items_are_invalid_order():
    within, _ = order_actions([7], ["x"])
    assert [a.invalid_code for a in within] == ["invalid_order", "invalid_order"]


def test_bad_watchlist_action_is_invalid_order():
    (a,) = _plan(wls=[_wl("PYPL", "drop")])
    assert a.invalid_code == "invalid_order"
    assert a.watchlist_action is None


def test_unnormalizable_ticker_keeps_display():
    (a,) = _plan([_trade("bad ticker!", "buy", 1)])
    assert a.ticker is None
    assert a.display_ticker == "bad ticker!"


def test_bad_quantity_and_side_parse_to_none():
    (a,) = _plan([_trade("AAPL", "hold", "abc")])
    assert a.side is None
    assert a.quantity is None
    assert a.invalid_code is None


# ------------------------------------------------------ is_feasible / apply_effect


def test_buy_feasible_on_cash():
    (a,) = _plan([_trade("X", "buy", 6)])
    assert is_feasible(a, _state(cash="60", prices={"X": 10.0})) is True
    assert is_feasible(a, _state(cash="59.99", prices={"X": 10.0})) is False


def test_buy_without_price_unknown():
    (a,) = _plan([_trade("X", "buy", 6)])
    assert is_feasible(a, _state(cash="1000")) is None


def test_buy_cost_rounds_up():
    (a,) = _plan([_trade("X", "buy", "0.3333")])
    assert is_feasible(a, _state(cash="1.00", prices={"X": 3.0})) is True
    assert is_feasible(a, _state(cash="0.99", prices={"X": 3.0})) is False


def test_sell_feasibility():
    (a15,) = _plan([_trade("X", "sell", 15)])
    (a14,) = _plan([_trade("X", "sell", 14)])
    st = _state(holdings={"X": 14})
    assert is_feasible(a15, st) is False
    assert is_feasible(a14, st) is True


def test_watchlist_feasibility():
    (add,) = _plan(wls=[_wl("X", "add")])
    (rem,) = _plan(wls=[_wl("X", "remove")])
    assert is_feasible(add, _state(watchlist={"X"})) is False
    assert is_feasible(add, _state()) is True
    assert is_feasible(rem, _state()) is False
    assert is_feasible(rem, _state(watchlist={"X"})) is True


def test_invalid_action_unknown_and_effect_noop():
    (a,) = _plan([_trade(None, "buy", 5)])
    st = _state(cash="100", prices={"X": 10.0})
    assert is_feasible(a, st) is None
    assert apply_effect(a, st) == st


def test_apply_effect_buy_and_sell():
    (buy,) = _plan([_trade("X", "buy", 6)])
    st = apply_effect(buy, _state(cash="100", prices={"X": 10.0}))
    assert st.holdings["X"] == Decimal("6")
    assert st.cash == Decimal("40.00")
    (sell,) = _plan([_trade("X", "sell", "0.3333")])
    st2 = apply_effect(sell, _state(cash="0", holdings={"X": 1}, prices={"X": 3.0}))
    assert st2.cash == Decimal("0.99")  # 0.9999 rounded down
    assert st2.holdings["X"] == Decimal("0.6667")


def test_apply_effect_unknown_cost_leaves_cash():
    (buy,) = _plan([_trade("Z", "buy", 5)])
    st = apply_effect(buy, _state(cash="100"))
    assert st.cash == Decimal("100")
    assert st.holdings["Z"] == Decimal("5")


def test_apply_effect_returns_new_state_for_watchlist():
    (add,) = _plan(wls=[_wl("X", "add")])
    base = _state()
    st = apply_effect(add, base)
    assert "X" in st.watchlist
    assert base.watchlist == frozenset()


# --------------------------------------------------------------- find_dependencies


def test_dependency_buy_then_sell_more_than_held():
    acts = _plan([_trade("X", "buy", 6), _trade("X", "sell", 15)])
    st = _state(cash="1000", holdings={"X": 14}, prices={"X": 10.0})
    assert find_dependencies(acts, st) == {1: 0}


def test_independent_actions_have_no_dependency():
    acts = _plan([_trade("X", "buy", 6), _trade("X", "sell", 10)])
    st = _state(cash="1000", holdings={"X": 14}, prices={"X": 10.0})
    assert find_dependencies(acts, st) == {}


def test_buy_needs_sell_proceeds():
    acts = _plan([_trade("A", "sell", 10), _trade("B", "buy", 5)])
    st = _state(cash="0", holdings={"A": 10}, prices={"A": 50.0, "B": 90.0})
    assert find_dependencies(acts, st) == {1: 0}


def test_infeasible_action_is_not_a_prerequisite():
    acts = _plan([_trade("TSLA", "buy", 500), _trade("AAPL", "buy", 1)])
    st = _state(cash="1000", prices={"TSLA": 400.0, "AAPL": 100.0})
    assert find_dependencies(acts, st) == {}


def test_watchlist_add_then_remove_depends():
    acts = _plan(wls=[_wl("PYPL", "add"), _wl("PYPL", "remove")])
    assert find_dependencies(acts, _state()) == {1: 0}


def test_single_action_no_dependency():
    acts = _plan([_trade("X", "buy", 1)])
    assert find_dependencies(acts, _state(cash="100", prices={"X": 10.0})) == {}


def test_holdings_tracked_when_cost_unknown():
    acts = _plan([_trade("Z", "buy", 5), _trade("Z", "sell", 5)])
    assert find_dependencies(acts, _state(cash="100")) == {1: 0}


# ------------------------------------------------------------------ runtime_skip


def test_d12_worked_example_hold_14_buy_6_fails():
    acts = _plan([_trade("X", "buy", 6), _trade("X", "sell", 15), _trade("X", "sell", 10)])
    buy, sell15, sell10 = acts
    actual = _state(cash="0", holdings={"X": 14}, prices={"X": 10.0})
    assert runtime_skip(sell15, actual, [buy]) == buy
    assert runtime_skip(sell10, actual, [buy]) is None


def test_runtime_skip_feasible_action_attempted():
    buy, sell = _plan([_trade("X", "buy", 6), _trade("X", "sell", 5)])
    actual = _state(holdings={"X": 14}, prices={"X": 10.0})
    assert runtime_skip(sell, actual, [buy]) is None


def test_runtime_skip_still_infeasible_is_attempted():
    buy, sell = _plan([_trade("X", "buy", 6), _trade("X", "sell", 50)])
    actual = _state(cash="1000", holdings={"X": 14}, prices={"X": 10.0})
    assert runtime_skip(sell, actual, [buy]) is None


def test_runtime_skip_only_second_prior_helps():
    p1, p2, sell = _plan(
        [_trade("Y", "buy", 1), _trade("X", "buy", 6), _trade("X", "sell", 15)]
    )
    actual = _state(cash="0", holdings={"X": 14}, prices={"X": 10.0, "Y": 10.0})
    assert runtime_skip(sell, actual, [p1, p2]) == p2


def test_runtime_skip_only_both_together_help():
    p1, p2, sell = _plan(
        [_trade("X", "buy", 3), _trade("X", "buy", 3), _trade("X", "sell", 20)]
    )
    actual = _state(cash="0", holdings={"X": 14}, prices={"X": 10.0})
    assert runtime_skip(sell, actual, [p1, p2]) == p2


def test_runtime_skip_invalid_action_attempted():
    buy, bad = _plan([_trade("X", "buy", 6), _trade(None, "sell", 5)])
    assert runtime_skip(bad, _state(), [buy]) is None


# ---------------------------------------------------------------- is_affirmative


@pytest.mark.parametrize(
    "text",
    [
        "yes", "Yes.", "y", "yep", "yeah", "yes please", "yes, do it", "do it", "go ahead",
        "confirm", "confirmed", "proceed", "ok", "okay", "sure", "run it", "execute",
        "sounds good", "please do", "  YES!  ", "Go   ahead.", "yes go ahead", "ok do it",
        "yes run it", "execute it",
    ],
)
def test_affirmative_true(text):
    assert is_affirmative(text) is True


@pytest.mark.parametrize(
    "text",
    ["no", "yes but only the first", "what?", "", "buy 5 NVDA", "do it later", "not yet"],
)
def test_affirmative_false(text):
    assert is_affirmative(text) is False
