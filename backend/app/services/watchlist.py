"""Watchlist read model: DB tickers joined with live cached prices."""

from __future__ import annotations

import asyncio
from pathlib import Path

from app.db import repository
from app.market import MarketDataSource, PriceCache, normalize_ticker


class DuplicateTickerError(Exception):
    def __init__(self, ticker: str) -> None:
        super().__init__(ticker)
        self.ticker = ticker


class TickerNotFoundError(Exception):
    def __init__(self, ticker: str) -> None:
        super().__init__(ticker)
        self.ticker = ticker

_PENDING_KEYS = (
    "price",
    "previous_price",
    "timestamp",
    "change",
    "change_percent",
    "direction",
    "reference_price",
    "day_change",
    "day_change_percent",
)


class WatchlistService:
    def __init__(
        self,
        db_path: Path,
        cache: PriceCache,
        source: MarketDataSource,
        lock: asyncio.Lock | None = None,
    ) -> None:
        self._lock = lock or asyncio.Lock()
        self._db_path = db_path
        self._cache = cache
        self._source = source

    async def add(self, raw: object) -> dict:
        ticker = normalize_ticker(raw)
        async with self._lock:
            inserted = await asyncio.to_thread(
                repository.add_watchlist_ticker, self._db_path, ticker
            )
            if not inserted:
                raise DuplicateTickerError(ticker)
            try:
                await self._source.add_ticker(ticker)
            except Exception:
                # Compensate so a retry does not hit a permanent 409 (WR-05).
                await asyncio.to_thread(
                    repository.remove_watchlist_ticker, self._db_path, ticker
                )
                raise
        return self.item_for(ticker)

    async def remove(self, raw: object) -> None:
        ticker = normalize_ticker(raw)
        async with self._lock:
            removed = await asyncio.to_thread(
                repository.remove_watchlist_ticker, self._db_path, ticker
            )
            if not removed:
                raise TickerNotFoundError(ticker)
            try:
                # WATCH-04: a held ticker keeps streaming so the position can be valued.
                held = await asyncio.to_thread(
                    repository.has_open_position, self._db_path, ticker
                )
                if not held:
                    await self._source.remove_ticker(ticker)
            except Exception:
                await asyncio.to_thread(
                    repository.add_watchlist_ticker, self._db_path, ticker
                )
                raise

    def list_items(self) -> list[dict]:
        return [self.item_for(t) for t in repository.list_watchlist(self._db_path)]

    def item_for(self, ticker: str) -> dict:
        update = self._cache.get(ticker)
        if update is None:
            return {"ticker": ticker, **dict.fromkeys(_PENDING_KEYS)}
        return {"ticker": ticker, **update.to_dict()}
