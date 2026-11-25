"""Single trade path: TradeService.execute (reused by the AI chat in Phase 3)."""

from __future__ import annotations

import asyncio
import logging
from decimal import Decimal, InvalidOperation
from pathlib import Path

from app.db import repository
from app.market import MarketDataSource, PriceCache, normalize_ticker
from app.services.portfolio import get_portfolio
from app.services.snapshots import SnapshotService
from app.services.trade_errors import TradeError

__all__ = ["MAX_QTY", "TradeError", "TradeService", "parse_quantity"]

logger = logging.getLogger(__name__)

MAX_QTY = Decimal("1000000")
_Q4 = Decimal("0.0001")


def parse_quantity(raw: object) -> Decimal:
    if isinstance(raw, bool) or not isinstance(raw, (int, float, str)):
        raise TradeError("invalid_quantity", "Quantity must be a number")
    try:
        q = Decimal(repr(raw)) if isinstance(raw, float) else Decimal(str(raw).strip())
    except InvalidOperation:
        raise TradeError("invalid_quantity", "Quantity must be a number") from None
    if not q.is_finite() or q <= 0:
        raise TradeError("invalid_quantity", "Quantity must be greater than zero")
    if q > MAX_QTY:
        raise TradeError("invalid_quantity", "Quantity is too large")
    if q != q.quantize(_Q4):
        raise TradeError("invalid_quantity", "Quantity supports up to 4 decimal places")
    return q.quantize(_Q4)


class TradeService:
    def __init__(
        self,
        db_path: Path,
        cache: PriceCache,
        source: MarketDataSource,
        lock: asyncio.Lock,
        *,
        snapshots: SnapshotService | None = None,
        price_wait: float = 2.0,
        orphan_ttl: float = 120.0,
    ) -> None:
        # Seconds to wait for a first quote after starting to track a ticker. The wait
        # runs outside the shared lock; the price is re-read under the lock before filling.
        self.price_wait = price_wait
        # Seconds a ticker that a failed buy started tracking may stay tracked without
        # being held or watched, before ``sweep_orphans_locked`` drops it (GR-02).
        self.orphan_ttl = orphan_ttl
        # Trade-initiated tickers not yet bought: ticker -> loop time of last attempt.
        self._pending: dict[str, float] = {}
        self._snapshots = snapshots
        self._db_path = db_path
        self._cache = cache
        self._source = source
        self._lock = lock

    async def execute(self, ticker: object, side: object, quantity: object) -> dict:
        """Execute a market order and return ``{"trade": ..., "portfolio": ...}``.

        Once ``apply_trade`` commits, nothing after it can raise. ``portfolio`` may be
        None if the post-trade read failed; callers (the frontend, the Phase 3 chat)
        must refetch the portfolio in that case rather than retry the trade.
        """
        try:
            t = normalize_ticker(ticker)
        except ValueError:
            raise TradeError("invalid_ticker", "Invalid ticker") from None
        # Same normalisation as the chat planner (action_plan._plan_one), so a side like
        # "buy " is valid on every path rather than only on the confirmation path.
        s = side.strip().lower() if isinstance(side, str) else side
        if s not in ("buy", "sell"):
            raise TradeError("invalid_side", "Side must be buy or sell")
        qty = parse_quantity(quantity)
        started_tracking = False
        async with self._lock:
            price = self._cache.get_price(t)
            if price is not None:
                return await self._fill_locked(t, s, qty, price)
            if s == "sell":
                held = await asyncio.to_thread(repository.has_open_position, self._db_path, t)
                if not held:
                    raise TradeError(
                        "insufficient_shares",
                        f"Not enough shares of {t} to sell",
                        held_quantity=0.0,
                    )
                raise TradeError(
                    "no_price", f"No live price for {t} yet; try again in a few seconds"
                )
            if t not in self._source.get_tickers():
                try:
                    await self._source.add_ticker(t)
                except Exception:
                    logger.exception("Could not start tracking %s", t)
                    raise TradeError(
                        "no_price", f"No live price for {t} yet; try again in a few seconds"
                    ) from None
                started_tracking = True
            if started_tracking or t in self._pending:
                self._pending[t] = asyncio.get_running_loop().time()
        try:
            # GR-01: wait for the first quote WITHOUT holding the shared lock, so other
            # trades, watchlist edits and snapshots are not stalled for ``price_wait``.
            await self._await_price(t)
            async with self._lock:
                # Re-read under the lock: the fill price must be the cache value at the
                # moment the trade is applied (D-16); the ticker may have been untracked.
                price = self._cache.get_price(t)
                if price is None:
                    await self._on_no_price_locked(t)
                    raise TradeError(
                        "no_price", f"No live price for {t} yet; try again in a few seconds"
                    )
                return await self._fill_locked(t, s, qty, price)
        except TradeError as exc:
            if started_tracking and exc.code != "no_price":
                await self._release_pending(t)
            raise
        except BaseException:
            # GR-02: DB errors and cancellation must not leave an orphan tracked. If this
            # inline cleanup cannot run, the ``_pending`` entry lets the sweep catch it.
            if started_tracking:
                await self._release_pending(t)
            raise

    async def _fill_locked(self, t: str, s: str, qty: Decimal, price: float) -> dict:
        """Apply the trade at ``price`` and do best-effort post-commit work (lock held)."""
        trade = await asyncio.to_thread(
            repository.apply_trade,
            self._db_path,
            ticker=t,
            side=s,
            quantity=qty,
            price=Decimal(repr(price)),
        )
        self._pending.pop(t, None)
        await self._sync_tracking_locked(t, s)
        try:
            portfolio = await asyncio.to_thread(get_portfolio, self._db_path, self._cache)
        except Exception:
            logger.exception(
                "Post-trade portfolio read failed; trade %s is committed", trade["id"]
            )
            portfolio = None
        if self._snapshots is not None:
            try:
                await self._snapshots._record_locked()
            except Exception:
                logger.exception("post-trade snapshot failed")
        return {"trade": trade, "portfolio": portfolio}

    async def _sync_tracking_locked(self, ticker: str, side: str) -> None:
        try:
            if side == "buy":
                if ticker not in self._source.get_tickers():
                    await self._source.add_ticker(ticker)
            else:
                await self._untrack_if_orphan_locked(ticker)
        except Exception:
            logger.exception("Tracked-set sync failed for %s", ticker)

    async def _await_price(self, ticker: str) -> float | None:
        """Poll the cache until a price appears or ``price_wait`` seconds elapse.

        Must be called WITHOUT the shared lock held (GR-01).
        """
        loop = asyncio.get_running_loop()
        deadline = loop.time() + self.price_wait
        while True:
            price = self._cache.get_price(ticker)
            if price is not None or loop.time() >= deadline:
                return price
            await asyncio.sleep(0.05)

    async def _on_no_price_locked(self, ticker: str) -> None:
        """Decide whether a ticker that timed out without a quote stays tracked.

        Trade-off (GR-02): Massive prices a new ticker only on its next rate-limited poll
        (>= 12s after the previous one), so untracking on every timeout would make each
        retry re-add the ticker and time out again. We therefore keep it tracked for
        ``orphan_ttl`` seconds so a retry can fill, and ``sweep_orphans_locked`` drops it
        afterwards unless it is held or watched. If the source already reports the
        symbol as unpriced (Massive polled it and got no data), it is likely invalid and
        is dropped at once.
        """
        if ticker not in self._pending:
            return
        unpriced = getattr(self._source, "unpriced_tickers", None) or ()
        if ticker in unpriced:
            self._pending.pop(ticker, None)
            await self._untrack_if_orphan_locked(ticker)

    async def _release_pending(self, ticker: str) -> None:
        """Untrack a trade-initiated ticker after a failed buy. Never raises."""
        try:
            async with self._lock:
                self._pending.pop(ticker, None)
                await self._untrack_if_orphan_locked(ticker)
        except BaseException:
            # Cancelled again or lock unavailable: the sweep will retry via _pending.
            logger.warning("Deferred orphan cleanup for %s to the periodic sweep", ticker)

    async def sweep_orphans_locked(self) -> None:
        """Drop trade-initiated tickers older than ``orphan_ttl`` that are neither held
        nor watched. Caller must hold the shared lock; called by the snapshot loop."""
        now = asyncio.get_running_loop().time()
        for ticker, since in list(self._pending.items()):
            if now - since >= self.orphan_ttl:
                self._pending.pop(ticker, None)
                await self._untrack_if_orphan_locked(ticker)

    async def _untrack_if_orphan_locked(self, ticker: str) -> None:
        """Stop tracking a ticker unless it is held or watched. Never raises."""
        try:
            held = await asyncio.to_thread(repository.has_open_position, self._db_path, ticker)
            watched = await asyncio.to_thread(repository.is_watched, self._db_path, ticker)
            if not held and not watched:
                await self._source.remove_ticker(ticker)
        except Exception:
            logger.exception("Orphan untrack failed for %s", ticker)
