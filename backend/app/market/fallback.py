"""Massive source that falls back to the simulator when the API key is rejected."""

from __future__ import annotations

import asyncio
import contextlib
import logging
from collections.abc import Callable

from .interface import MarketDataSource
from .massive_client import MassiveDataSource

logger = logging.getLogger(__name__)


class FallbackMarketDataSource(MarketDataSource):
    """Runs Massive; switches to a simulator once if Massive rejects the key.

    A free-plan key gets 403 NOT_AUTHORIZED on the snapshot endpoint forever, so
    retrying is pointless and the terminal would never show prices. On the first
    rejection the Massive poller is stopped and a simulator is started on the same
    PriceCache with the same tickers. Only one source writes to the cache at a time.

    `data_status()` reports the switch so the UI can label the prices as simulated.
    """

    def __init__(
        self,
        primary: MassiveDataSource,
        simulator_factory: Callable[[], MarketDataSource],
    ) -> None:
        self._primary = primary
        self._factory = simulator_factory
        self._active: MarketDataSource = primary
        self._reason: str | None = None
        self._switch_task: asyncio.Task | None = None
        self._lock = asyncio.Lock()  # serialises the switch against add/remove
        self._stopped = False
        primary.on_auth_rejected = self._request_fallback

    # --- MarketDataSource ---

    async def start(self, tickers: list[str]) -> None:
        await self._primary.start(tickers)
        # Massive polls once inside start(); a rejected key requests the switch
        # there, so finish it before returning and the app starts with prices.
        if self._switch_task is not None:
            await self._switch_task

    async def stop(self) -> None:
        self._stopped = True
        if self._switch_task is not None and not self._switch_task.done():
            self._switch_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._switch_task
        async with self._lock:
            await self._primary.stop()
            if self._active is not self._primary:
                await self._active.stop()

    async def add_ticker(self, ticker: str) -> None:
        async with self._lock:
            await self._active.add_ticker(ticker)

    async def remove_ticker(self, ticker: str) -> None:
        async with self._lock:
            await self._active.remove_ticker(ticker)

    def get_tickers(self) -> list[str]:
        return self._active.get_tickers()

    @property
    def name(self) -> str:
        return self._active.name

    @property
    def unpriced_tickers(self) -> set[str]:
        return set(getattr(self._active, "unpriced_tickers", set()))

    def data_status(self) -> dict[str, object]:
        status = dict(self._active.data_status())
        status["reason"] = self._reason
        return status

    # --- Internal ---

    def _request_fallback(self, reason: str) -> None:
        """Hook called by MassiveDataSource on the event loop."""
        if self._switch_task is not None or self._stopped:
            return
        self._switch_task = asyncio.get_running_loop().create_task(
            self._switch(reason), name="market-fallback"
        )

    async def _switch(self, reason: str) -> None:
        async with self._lock:
            if self._stopped or self._active is not self._primary:
                return
            tickers = self._primary.get_tickers()
            await self._primary.stop()
            simulator = self._factory()
            await simulator.start(tickers)
            self._active = simulator
            self._reason = reason
        logger.warning(
            "Market data: %s; switched to the built-in simulator (%d tickers). "
            "Prices are simulated.",
            reason,
            len(tickers),
        )
