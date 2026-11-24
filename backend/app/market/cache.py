"""Thread-safe in-memory price cache."""

from __future__ import annotations

import time
from collections.abc import Iterable
from threading import Lock

from .models import PriceUpdate, round_price

# (ticker, price[, reference_price[, timestamp]])
BatchItem = (
    tuple[str, float]
    | tuple[str, float, float | None]
    | tuple[str, float, float | None, float | None]
)


class PriceCache:
    """Thread-safe in-memory cache of the latest price for each ticker.

    Writers: SimulatorDataSource or MassiveDataSource (one at a time).
    Readers: SSE streaming endpoint, portfolio valuation, trade execution.
    """

    def __init__(self) -> None:
        self._prices: dict[str, PriceUpdate] = {}
        self._lock = Lock()
        self._version: int = 0  # Monotonically increasing; bumped on every change

    def update(
        self,
        ticker: str,
        price: float,
        timestamp: float | None = None,
        reference_price: float | None = None,
    ) -> PriceUpdate:
        """Record a new price for a ticker. Returns the created PriceUpdate.

        - previous_price: last cached price, or ``price`` on first sight (direction='flat').
        - reference_price: the explicit argument, else the previously cached reference,
          else ``price`` on first sight. The simulator never passes it (daily change =
          change since the session started); Massive passes the previous close.
        """
        with self._lock:
            prev = self._prices.get(ticker)
            previous_price = prev.price if prev else price
            if reference_price is None:
                reference_price = prev.reference_price if prev else price

            update = PriceUpdate(
                ticker=ticker,
                price=round_price(price),
                previous_price=round_price(previous_price),
                timestamp=timestamp if timestamp is not None else time.time(),
                reference_price=round_price(reference_price) if reference_price else None,
            )
            self._prices[ticker] = update
            self._version += 1
            return update

    def update_many(
        self,
        items: Iterable[BatchItem],
        timestamp: float | None = None,
    ) -> list[PriceUpdate]:
        """Record many prices atomically. Returns the created PriceUpdates in input order.

        - one version bump per call (none for an empty batch)
        - same per-item semantics as ``update()``; items are
          ``(ticker, price[, reference_price[, timestamp]])``
        - a per-item timestamp wins over the batch ``timestamp``, which wins over now
        """
        batch = list(items)
        if not batch:
            return []
        now = timestamp if timestamp is not None else time.time()
        results: list[PriceUpdate] = []
        with self._lock:
            for item in batch:
                ticker, price = item[0], item[1]
                reference_price = item[2] if len(item) > 2 else None
                item_ts = item[3] if len(item) > 3 else None
                prev = self._prices.get(ticker)
                previous_price = prev.price if prev else price
                if reference_price is None:
                    reference_price = prev.reference_price if prev else price
                update = PriceUpdate(
                    ticker=ticker,
                    price=round_price(price),
                    previous_price=round_price(previous_price),
                    timestamp=item_ts if item_ts is not None else now,
                    reference_price=round_price(reference_price) if reference_price else None,
                )
                self._prices[ticker] = update
                results.append(update)
            self._version += 1
        return results

    def get(self, ticker: str) -> PriceUpdate | None:
        """Get the latest price for a single ticker, or None if unknown."""
        with self._lock:
            return self._prices.get(ticker)

    def get_all(self) -> dict[str, PriceUpdate]:
        """Snapshot of all current prices. Returns a shallow copy."""
        with self._lock:
            return dict(self._prices)

    def get_price(self, ticker: str) -> float | None:
        """Convenience: get just the price float, or None."""
        update = self.get(ticker)
        return update.price if update else None

    def remove(self, ticker: str) -> None:
        """Remove a ticker from the cache. Bumps the version so SSE clients see it go."""
        with self._lock:
            if self._prices.pop(ticker, None) is not None:
                self._version += 1

    @property
    def version(self) -> int:
        """Current version counter. Useful for SSE change detection."""
        with self._lock:
            return self._version

    def __len__(self) -> int:
        with self._lock:
            return len(self._prices)

    def __contains__(self, ticker: object) -> bool:
        with self._lock:
            return ticker in self._prices
