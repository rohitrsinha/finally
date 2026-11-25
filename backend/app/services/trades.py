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
    ) -> None:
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
        s = side.lower() if isinstance(side, str) else side
        if s not in ("buy", "sell"):
            raise TradeError("invalid_side", "Side must be buy or sell")
        qty = parse_quantity(quantity)
        async with self._lock:
            price = self._cache.get_price(t)
            if price is None:
                raise TradeError("no_price", f"No live price for {t} yet")
            trade = await asyncio.to_thread(
                repository.apply_trade,
                self._db_path,
                ticker=t,
                side=s,
                quantity=qty,
                price=Decimal(repr(price)),
            )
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
                held = await asyncio.to_thread(
                    repository.has_open_position, self._db_path, ticker
                )
                watched = await asyncio.to_thread(
                    repository.is_watched, self._db_path, ticker
                )
                if not held and not watched:
                    await self._source.remove_ticker(ticker)
        except Exception:
            logger.exception("Tracked-set sync failed for %s", ticker)
