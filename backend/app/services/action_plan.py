"""Pure ordering, cap, feasibility and dependency analysis for LLM-proposed actions.

Two related rules live here, both outcome-based rather than "same ticker":

- D-12 (``runtime_skip``): after earlier actions really ran, an infeasible action is
  skipped only if it would have been feasible had an earlier *failed* action succeeded.
  Otherwise it is attempted and fails with its own reason.
- D-21 (``find_dependencies``): before running, flag a later action that is feasible
  only because an earlier action in the same reply succeeds.

The module is pure (no I/O, no asyncio), mirroring the GBMSimulator/SimulatorDataSource
split, so the rule is a one-place change. Parsing here is for analysis only: ``raw`` is
kept verbatim and the services remain the single validation point.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, replace
from decimal import ROUND_DOWN, ROUND_UP, Decimal
from typing import Literal

from app.market import normalize_ticker
from app.services.trades import TradeError, parse_quantity

__all__ = [
    "MAX_ACTIONS",
    "PlanState",
    "PlannedAction",
    "apply_effect",
    "find_dependencies",
    "is_affirmative",
    "is_feasible",
    "order_actions",
    "runtime_skip",
]

MAX_ACTIONS = 10
_CENT = Decimal("0.01")


@dataclass(frozen=True, slots=True)
class PlannedAction:
    """One LLM-proposed action with fields normalized for analysis."""

    index: int  # Position in the ordered list (0-based)
    kind: Literal["trade", "watchlist"]
    raw: object  # Original item, passed verbatim to the services
    ticker: str | None
    display_ticker: str | None
    side: str | None
    quantity: Decimal | None
    watchlist_action: str | None
    invalid_code: str | None


@dataclass(frozen=True, slots=True)
class PlanState:
    """Snapshot of what feasibility depends on."""

    cash: Decimal
    holdings: Mapping[str, Decimal]
    prices: Mapping[str, float]
    watchlist: frozenset[str]


def _plan_one(index: int, kind: Literal["trade", "watchlist"], item: object) -> PlannedAction:
    if not isinstance(item, dict):
        return PlannedAction(index, kind, item, None, None, None, None, None, "invalid_order")
    raw_ticker = item.get("ticker")
    ticker: str | None
    try:
        ticker = normalize_ticker(raw_ticker)
    except ValueError:
        ticker = None
    display = ticker or (raw_ticker if isinstance(raw_ticker, str) else None)
    side = quantity = wl_action = None
    invalid = None
    if kind == "trade":
        s = item.get("side")
        s = s.strip().lower() if isinstance(s, str) else None
        side = s if s in ("buy", "sell") else None
        try:
            quantity = parse_quantity(item.get("quantity"))
        except TradeError:
            quantity = None
    else:
        a = item.get("action")
        a = a.strip().lower() if isinstance(a, str) else None
        if a in ("add", "remove"):
            wl_action = a
        else:
            invalid = "invalid_order"
    return PlannedAction(index, kind, item, ticker, display, side, quantity, wl_action, invalid)


def order_actions(
    trades: list[object], watchlist_changes: list[object]
) -> tuple[list[PlannedAction], list[PlannedAction]]:
    """Return ``(within_cap, over_cap)``: trades first, then watchlist, model order kept."""
    planned = [_plan_one(i, "trade", t) for i, t in enumerate(trades)]
    planned += [
        _plan_one(len(trades) + i, "watchlist", w) for i, w in enumerate(watchlist_changes)
    ]
    return planned[:MAX_ACTIONS], planned[MAX_ACTIONS:]


def _cost(action: PlannedAction, state: PlanState) -> Decimal | None:
    """Trade value rounded like repository.apply_trade; None if the price is unknown."""
    if action.ticker is None or action.quantity is None:
        return None
    price = state.prices.get(action.ticker)
    if price is None:
        return None
    rounding = ROUND_UP if action.side == "buy" else ROUND_DOWN
    return (action.quantity * Decimal(repr(price))).quantize(_CENT, rounding)


def is_feasible(action: PlannedAction, state: PlanState) -> bool | None:
    """True/False if the action would succeed in ``state``; None if unknown."""
    if action.invalid_code is not None or action.ticker is None:
        return None
    if action.kind == "watchlist":
        if action.watchlist_action is None:
            return None
        watched = action.ticker in state.watchlist
        return not watched if action.watchlist_action == "add" else watched
    if action.side is None or action.quantity is None:
        return None
    if action.side == "sell":
        return state.holdings.get(action.ticker, Decimal(0)) >= action.quantity
    cost = _cost(action, state)
    if cost is None:
        return None
    return cost <= state.cash


def apply_effect(action: PlannedAction, state: PlanState) -> PlanState:
    """Return the state after the action succeeds; unknown cost leaves cash unchanged."""
    if action.invalid_code is not None or action.ticker is None:
        return state
    if action.kind == "watchlist":
        if action.watchlist_action == "add":
            return replace(state, watchlist=state.watchlist | {action.ticker})
        if action.watchlist_action == "remove":
            return replace(state, watchlist=state.watchlist - {action.ticker})
        return state
    if action.side is None or action.quantity is None:
        return state
    holdings = dict(state.holdings)
    held = holdings.get(action.ticker, Decimal(0))
    cost = _cost(action, state)
    cash = state.cash
    if action.side == "buy":
        holdings[action.ticker] = held + action.quantity
        if cost is not None:
            cash -= cost
    else:
        left = held - action.quantity
        if left > 0:
            holdings[action.ticker] = left
        else:
            holdings.pop(action.ticker, None)
        if cost is not None:
            cash += cost
    return replace(state, cash=cash, holdings=holdings)


def _simulate(actions: list[PlannedAction], state: PlanState) -> PlanState:
    """Apply each action that is not known to fail, in order."""
    for a in actions:
        if is_feasible(a, state) is not False:
            state = apply_effect(a, state)
    return state


def find_dependencies(actions: list[PlannedAction], state: PlanState) -> dict[int, int]:
    """Map action.index -> index of the earlier action it needs to be feasible (D-21)."""
    deps: dict[int, int] = {}
    for pos, action in enumerate(actions):
        earlier = actions[:pos]
        if is_feasible(action, _simulate(earlier, state)) is not True:
            continue
        # Only earlier actions that actually took effect can be prerequisites.
        applied = []
        cur = state
        for a in earlier:
            if is_feasible(a, cur) is not False:
                applied.append(a)
                cur = apply_effect(a, cur)
        for j in applied:
            without = [a for a in earlier if a is not j]
            if is_feasible(action, _simulate(without, state)) is False:
                deps[action.index] = j.index
                break
    return deps


def runtime_skip(
    action: PlannedAction, actual: PlanState, failed_prior: list[PlannedAction]
) -> PlannedAction | None:
    """Return the failed earlier action this one depends on (D-12), else None."""
    if is_feasible(action, actual) is not False:
        return None
    for prior in failed_prior:
        if is_feasible(action, apply_effect(prior, actual)) is True:
            return prior
    if failed_prior:
        combined = actual
        for prior in failed_prior:
            combined = apply_effect(prior, combined)
        if is_feasible(action, combined) is True:
            return failed_prior[-1]
    return None


_AFFIRMATIVE = frozenset(
    {
        "yes", "y", "yep", "yeah", "yes please", "yes do it", "do it", "go ahead",
        "confirm", "confirmed", "proceed", "ok", "okay", "sure", "run it", "execute",
        "sounds good", "please do", "yes go ahead", "ok do it", "yes run it", "execute it",
    }
)  # fmt: skip


def is_affirmative(text: str) -> bool:
    """True only for a clear, exact confirmation phrase."""
    t = text.lower().strip().rstrip(".!").replace(",", " ")
    return " ".join(t.split()) in _AFFIRMATIVE
