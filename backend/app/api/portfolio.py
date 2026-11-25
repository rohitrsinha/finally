"""Portfolio router: read and trade (history arrives later in Phase 2)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.db import repository
from app.db.schema import DEFAULT_CASH
from app.market import PriceCache
from app.services.portfolio import get_portfolio
from app.services.snapshots import downsample_snapshots
from app.services.trades import TradeError, TradeService

_BAD_REQUEST = {"invalid_ticker", "invalid_side", "invalid_quantity", "trade_too_small"}


class TradeRequest(BaseModel):
    # Loose types so business validation returns uniform {code, message} bodies.
    ticker: Any
    side: Any
    quantity: Any


def create_portfolio_router(
    db_path: Path, cache: PriceCache, trade_service: TradeService
) -> APIRouter:
    router = APIRouter(prefix="/api/portfolio", tags=["portfolio"])

    @router.get("")
    def read_portfolio() -> dict:
        return get_portfolio(db_path, cache)

    @router.get("/history")
    def read_history(max_points: int = 2000) -> dict:
        limit = min(max(max_points, 100), 10000)
        rows = downsample_snapshots(repository.list_snapshots(db_path), limit)
        return {
            "baseline": DEFAULT_CASH,
            "snapshots": [{"time": r.time, "total_value": r.total_value} for r in rows],
        }

    @router.post("/trade")
    async def trade(body: TradeRequest) -> dict:
        try:
            return await trade_service.execute(body.ticker, body.side, body.quantity)
        except TradeError as e:
            raise HTTPException(
                status_code=400 if e.code in _BAD_REQUEST else 409, detail=e.to_detail()
            ) from None

    return router
