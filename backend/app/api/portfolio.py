"""Portfolio router (read side; trades and history arrive in Phase 2)."""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter

from app.market import PriceCache
from app.services.portfolio import get_portfolio


def create_portfolio_router(db_path: Path, cache: PriceCache) -> APIRouter:
    router = APIRouter(prefix="/api/portfolio", tags=["portfolio"])

    @router.get("")
    def read_portfolio() -> dict:
        return get_portfolio(db_path, cache)

    return router
