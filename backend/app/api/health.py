"""Health check router."""

from __future__ import annotations

from fastapi import APIRouter

from app.market import MarketDataSource


def create_health_router(source: MarketDataSource) -> APIRouter:
    router = APIRouter(prefix="/api", tags=["system"])

    @router.get("/health")
    async def health() -> dict:
        return {"status": "ok", "market_data": source.name, "data": source.data_status()}

    return router
