"""Watchlist read model: DB tickers joined with live cached prices."""

from __future__ import annotations

from pathlib import Path

from app.db import repository
from app.market import MarketDataSource, PriceCache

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

    def list_items(self) -> list[dict]:
        return [self.item_for(t) for t in repository.list_watchlist(self._db_path)]

    def item_for(self, ticker: str) -> dict:
        update = self._cache.get(ticker)
        if update is None:
            return {"ticker": ticker, **dict.fromkeys(_PENDING_KEYS)}
        return {"ticker": ticker, **update.to_dict()}
