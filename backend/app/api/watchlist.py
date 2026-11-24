"""Watchlist router."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel

from app.services.watchlist import (
    DuplicateTickerError,
    TickerNotFoundError,
    WatchlistService,
)


class AddTickerRequest(BaseModel):
    ticker: str


def create_watchlist_router(service: WatchlistService) -> APIRouter:
    router = APIRouter(prefix="/api/watchlist", tags=["watchlist"])

    @router.get("")
    def get_watchlist() -> list[dict]:
        return service.list_items()

    @router.post("", status_code=201)
    async def add_ticker(body: AddTickerRequest) -> dict:
        try:
            return await service.add(body.ticker)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e)) from e
        except DuplicateTickerError as e:
            raise HTTPException(
                status_code=409, detail=f"{e.ticker} is already on your watchlist"
            ) from e

    @router.delete("/{ticker}", status_code=204)
    async def remove_ticker(ticker: str) -> Response:
        try:
            await service.remove(ticker)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e)) from e
        except TickerNotFoundError as e:
            raise HTTPException(
                status_code=404, detail=f"{e.ticker} is not on your watchlist"
            ) from e
        return Response(status_code=204)

    return router
