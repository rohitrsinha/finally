"""Portfolio router: read and trade (history arrives later in Phase 2)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.market import PriceCache
from app.services.portfolio import get_portfolio
from app.services.trades import TradeError, TradeService

_BAD_REQUEST = {"invalid_ticker", "invalid_side", "invalid_quantity"}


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

    @router.post("/trade")
    async def trade(body: TradeRequest) -> dict:
        try:
            return await trade_service.execute(body.ticker, body.side, body.quantity)
        except TradeError as e:
            raise HTTPException(
                status_code=400 if e.code in _BAD_REQUEST else 409, detail=e.to_detail()
            ) from None

    return router
