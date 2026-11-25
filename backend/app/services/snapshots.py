"""Portfolio snapshot recording (startup, periodic, post-trade) and downsampling."""

from __future__ import annotations

import asyncio
import logging
import math
from collections.abc import Awaitable, Callable
from pathlib import Path

from app.db import repository
from app.db.repository import SnapshotRow
from app.market import PriceCache
from app.services.portfolio import get_portfolio

__all__ = ["SnapshotService", "downsample_snapshots"]

logger = logging.getLogger(__name__)


class SnapshotService:
    def __init__(
        self,
        db_path: Path,
        cache: PriceCache,
        lock: asyncio.Lock,
        *,
        interval: float = 30.0,
    ) -> None:
        self._db_path = db_path
        self._cache = cache
        self._lock = lock
        self._interval = interval
        # Callables run under the shared lock after each periodic snapshot (e.g. the
        # trade service's orphan-ticker sweep, GR-02).
        self._maintenance: list[Callable[[], Awaitable[None]]] = []

    def add_maintenance(self, hook: Callable[[], Awaitable[None]]) -> None:
        """Register ``hook`` to run under the shared lock on every periodic tick."""
        self._maintenance.append(hook)

    async def _run_maintenance(self) -> None:
        if not self._maintenance:
            return
        async with self._lock:
            for hook in self._maintenance:
                try:
                    await hook()
                except Exception:
                    logger.exception("Snapshot-loop maintenance hook failed")

    async def record(self) -> bool:
        async with self._lock:
            return await self._record_locked()

    async def _record_locked(self) -> bool:
        """Record a snapshot; caller must already hold the shared lock.

        Unpriced holdings are valued at avg cost (same rule as ``value_portfolio`` and the
        frontend), so one missing quote never blocks snapshots (WR-07, PORT-07, D-14).
        """
        portfolio = await asyncio.to_thread(get_portfolio, self._db_path, self._cache)
        unpriced = [p["ticker"] for p in portfolio["positions"] if not p["priced"]]
        if unpriced:
            logger.warning(
                "Recording portfolio snapshot with avg-cost fallback for unpriced: %s",
                ", ".join(unpriced),
            )
        await asyncio.to_thread(
            repository.insert_snapshot, self._db_path, portfolio["total_value"]
        )
        return True

    async def run(self) -> None:
        while True:
            try:
                await self.record()
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("Portfolio snapshot failed; will retry")
            await self._run_maintenance()
            await asyncio.sleep(self._interval)


def downsample_snapshots(rows: list[SnapshotRow], max_points: int) -> list[SnapshotRow]:
    """Keep the last row per time bucket, always retaining the first and last rows."""
    if len(rows) <= max_points:
        return rows
    start = rows[0].time
    span = rows[-1].time - start
    width = max(1, math.ceil(span / max(1, max_points - 1)))
    buckets: dict[int, SnapshotRow] = {}
    for r in rows:
        buckets[int((r.time - start) // width)] = r
    out = list(buckets.values())
    if out[0] is not rows[0]:
        out.insert(0, rows[0])
    return out
