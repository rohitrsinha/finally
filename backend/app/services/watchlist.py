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
    def __init__(self, db_path: Path, cache: PriceCache, source: MarketDataSource) -> None:
        self._db_path = db_path
        self._cache = cache
        self._source = source

    async def add(self, raw: object) -> dict:
        ticker = normalize_ticker(raw)
        inserted = await asyncio.to_thread(
            repository.add_watchlist_ticker, self._db_path, ticker
        )
        if not inserted:
            raise DuplicateTickerError(ticker)
        await self._source.add_ticker(ticker)
        return self.item_for(ticker)

    async def remove(self, raw: object) -> None:
        ticker = normalize_ticker(raw)
        removed = await asyncio.to_thread(
            repository.remove_watchlist_ticker, self._db_path, ticker
        )
        if not removed:
            raise TickerNotFoundError(ticker)
        # WATCH-04: a held ticker keeps streaming so the position can be valued.
        held = await asyncio.to_thread(repository.has_open_position, self._db_path, ticker)
        if not held:
            await self._source.remove_ticker(ticker)

    def list_items(self) -> list[dict]:
        return [self.item_for(t) for t in repository.list_watchlist(self._db_path)]

    def item_for(self, ticker: str) -> dict:
        update = self._cache.get(ticker)
        if update is None:
            return {"ticker": ticker, **dict.fromkeys(_PENDING_KEYS)}
        return {"ticker": ticker, **update.to_dict()}
