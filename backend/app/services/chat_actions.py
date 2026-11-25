"""Execute LLM-proposed trades and watchlist changes through the real services.

Every action yields exactly one result row (ok / failed / skipped / proposed) in the
shape the chat UI renders. Raw LLM values go straight to ``TradeService.execute`` and
``WatchlistService`` so validation stays in one place. The executor never takes the shared
lock itself; the services do.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Iterable
from dataclasses import dataclass
from decimal import ROUND_UP, Decimal
from pathlib import Path

from app.db import repository
from app.market import PriceCache
from app.services.action_plan import (
    PlannedAction,
    PlanState,
    find_dependencies,
    order_actions,
    runtime_skip,
)
from app.services.trades import TradeError, TradeService
from app.services.watchlist import DuplicateTickerError, TickerNotFoundError, WatchlistService

__all__ = ["ActionExecutor", "ActionPlan"]

logger = logging.getLogger(__name__)

_CENT = Decimal("0.01")
_TIMEOUT_REASON = "not run: the request ran out of time"
_CAP_REASON = "not run: too many actions in one reply"
_DEP_REASON = "not run: it depended on an earlier action that did not succeed"
_STATE_REASON = "Not run: your account could not be read"


@dataclass(frozen=True)
class ActionPlan:
    """Ordered actions within the cap, the over-cap remainder, and D-21 dependencies."""

    actions: list[PlannedAction]
    over_cap: list[PlannedAction]
    dependencies: dict[int, int]  # action index -> index of the action it needs

    @property
    def needs_confirmation(self) -> bool:
        return bool(self.dependencies)


def _base_row(a: PlannedAction) -> dict:
    row: dict = {"kind": a.kind, "ticker": a.display_ticker}
    if a.kind == "trade":
        row["side"] = a.side
        row["quantity"] = float(a.quantity) if a.quantity is not None else None
    else:
        row["watchlist_action"] = a.watchlist_action
    return row


def _describe(a: PlannedAction, status: str) -> dict:
    row = _base_row(a)
    row["status"] = status
    return row


class ActionExecutor:
    def __init__(
        self,
        db_path: Path,
        cache: PriceCache,
        trade_service: TradeService,
        watchlist_service: WatchlistService,
    ) -> None:
        self._db_path = db_path
        self._cache = cache
        self._trades = trade_service
        self._watchlist = watchlist_service
        # Do not start an action unless a price wait plus a little slack remains.
        self.action_start_min = trade_service.price_wait + 0.5

    async def read_state(self, extra_tickers: Iterable[str] = ()) -> PlanState:
        def _read() -> tuple[float, list, list[str]]:
            return (
                repository.get_cash_balance(self._db_path),
                repository.list_positions(self._db_path),
                repository.list_watchlist(self._db_path),
            )

        cash, positions, watchlist = await asyncio.to_thread(_read)
        tickers = {p.ticker for p in positions} | set(watchlist) | set(extra_tickers)
        prices = {}
        for t in tickers:
            price = self._cache.get_price(t)
            if price is not None:
                prices[t] = price
        return PlanState(
            cash=Decimal(repr(cash)),
            holdings={p.ticker: Decimal(repr(p.quantity)) for p in positions},
            prices=prices,
            watchlist=frozenset(watchlist),
        )

    async def plan(self, trades: list[object], watchlist_changes: list[object]) -> ActionPlan:
        actions, over_cap = order_actions(trades, watchlist_changes)
        extra = [a.ticker for a in actions if a.ticker]
        state = await self.read_state(extra)
        return ActionPlan(actions, over_cap, find_dependencies(actions, state))

    async def run(
        self,
        actions: list[PlannedAction],
        over_cap: Iterable[PlannedAction] = (),
        *,
        steps: dict[int, tuple[int, int | None]] | None = None,
        deadline: float | None = None,
    ) -> list[dict]:
        loop = asyncio.get_running_loop()
        results: list[dict] = []
        failed_prior: list[PlannedAction] = []
        statuses: dict[int, str] = {}
        timed_out = False
        for a in actions:
            if not timed_out and deadline is not None:
                if loop.time() + self.action_start_min > deadline:
                    timed_out = True
            if timed_out:
                row = _describe(a, "skipped")
                row.update(code="skipped_timeout", reason=_TIMEOUT_REASON)
                failed_prior.append(a)
                statuses[a.index] = "skipped"
            else:
                row = await self._run_one(a, failed_prior, statuses)
                statuses[a.index] = row["status"]
                if row["status"] != "ok":
                    failed_prior.append(a)
            if steps is not None and a.index in steps:
                step, dep_step = steps[a.index]
                row["step"] = step
                row["depends_on_step"] = dep_step
            results.append(row)
        for a in over_cap:
            row = _describe(a, "skipped")
            row.update(code="skipped_cap", reason=_CAP_REASON)
            results.append(row)
        return results

    async def _run_one(
        self,
        a: PlannedAction,
        failed_prior: list[PlannedAction],
        statuses: dict[int, str],
    ) -> dict:
        """Read state, apply the D-12 runtime skip, then execute one action.

        The state read sits inside this action's failure boundary: earlier actions may
        already have committed, so an exception here (database locked, missing profile)
        must yield a failed row rather than abort the turn and drop their results.
        """
        try:
            state = await self.read_state([a.ticker] if a.ticker else [])
        except Exception:
            logger.exception("chat action state read failed")
            row = _describe(a, "failed")
            # The service was never called, so the outcome is known: nothing ran.
            row.update(code="state_unavailable", reason=_STATE_REASON)
            return row
        prior = runtime_skip(a, state, failed_prior)
        if prior is not None:
            row = _describe(a, "skipped")
            dep = _base_row(prior)
            dep["status"] = statuses.get(prior.index, "failed")
            dep.pop("price", None)
            row.update(code="skipped_dependency", reason=_DEP_REASON, depends_on=dep)
            return row
        return await self._execute(a, state)

    async def _execute(self, a: PlannedAction, state: PlanState) -> dict:
        row = _describe(a, "failed")
        if a.invalid_code is not None or not isinstance(a.raw, dict):
            row.update(code="invalid_order", reason="This action was not a valid order")
            return row
        try:
            if a.kind == "trade":
                res = await self._trades.execute(
                    a.raw.get("ticker"), a.raw.get("side"), a.raw.get("quantity")
                )
                trade = res["trade"]
                row.update(
                    status="ok",
                    ticker=trade["ticker"],
                    side=trade["side"],
                    quantity=float(trade["quantity"]),
                    price=float(trade["price"]),
                    total=float(trade["total"]),
                )
            elif a.watchlist_action == "add":
                await self._watchlist.add(a.raw.get("ticker"))
                row["status"] = "ok"
                row["ticker"] = a.ticker
            else:
                await self._watchlist.remove(a.raw.get("ticker"))
                row["status"] = "ok"
                row["ticker"] = a.ticker
        except TradeError as exc:
            row.update(code=exc.code, reason=exc.message)
            if "available_cash" in exc.extra:
                row["have"] = float(exc.extra["available_cash"])
                if (
                    exc.code == "insufficient_cash"
                    and a.ticker in state.prices
                    and a.quantity is not None
                ):
                    price = Decimal(repr(state.prices[a.ticker]))
                    row["need"] = float((a.quantity * price).quantize(_CENT, ROUND_UP))
            if "held_quantity" in exc.extra:
                row["held"] = float(exc.extra["held_quantity"])
        except DuplicateTickerError as exc:
            row.update(code="watchlist_duplicate", reason=f"{exc.ticker} is already on your watchlist")
        except TickerNotFoundError as exc:
            row.update(code="watchlist_not_found", reason=f"{exc.ticker} is not on your watchlist")
        except ValueError:
            row.update(code="invalid_ticker", reason="Invalid ticker")
        except Exception:
            logger.exception("chat action failed")
            if a.kind == "trade":
                row.update(code="unknown_outcome", reason="The result of this trade is unknown")
            else:
                row.update(code="watchlist_error", reason="The watchlist change failed")
        return row

    def proposed_rows(self, plan: ActionPlan) -> list[dict]:
        rows = []
        for a in plan.actions:
            row = _describe(a, "proposed")
            row["step"] = a.index + 1
            dep = plan.dependencies.get(a.index)
            row["depends_on_step"] = dep + 1 if dep is not None else None
            rows.append(row)
        for a in plan.over_cap:
            row = _describe(a, "skipped")
            row.update(code="skipped_cap", reason=_CAP_REASON)
            rows.append(row)
        return rows

    def from_stored(
        self, rows: list[dict]
    ) -> tuple[list[PlannedAction], dict[int, tuple[int, int | None]]]:
        """Rebuild actions (and their steps) from stored proposed rows; cap rows are dropped."""
        trades: list[dict] = []
        watch: list[dict] = []
        trade_meta: list[tuple[int, int | None]] = []
        watch_meta: list[tuple[int, int | None]] = []
        for r in rows:
            if r.get("status") != "proposed":
                continue
            meta = (int(r.get("step", 0)), r.get("depends_on_step"))
            if r.get("kind") == "trade":
                trades.append(
                    {"ticker": r.get("ticker"), "side": r.get("side"), "quantity": r.get("quantity")}
                )
                trade_meta.append(meta)
            else:
                watch.append({"ticker": r.get("ticker"), "action": r.get("watchlist_action")})
                watch_meta.append(meta)
        actions, _ = order_actions(trades, watch)
        steps = dict(enumerate(trade_meta + watch_meta))
        return actions, steps
