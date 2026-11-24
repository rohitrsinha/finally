"""Watchlist router (read side)."""

from __future__ import annotations

from fastapi import APIRouter

from app.services.watchlist import WatchlistService


def create_watchlist_router(service: WatchlistService) -> APIRouter:
    router = APIRouter(prefix="/api/watchlist", tags=["watchlist"])

    @router.get("")
    def get_watchlist() -> list[dict]:
        return service.list_items()

    return router
