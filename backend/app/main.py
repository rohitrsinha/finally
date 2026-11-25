"""FastAPI application factory.

Run with:
    uv run uvicorn app.main:create_app --factory --host 0.0.0.0 --port 8000 \
        --timeout-graceful-shutdown 3

Without --timeout-graceful-shutdown, shutdown hangs forever on open SSE clients.
Single worker, no --reload in production. No middleware is installed on purpose
(GZip/CORS/BaseHTTPMiddleware buffer SSE; the app is single-origin).
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from app.api.chat import create_chat_router
from app.api.health import create_health_router
from app.api.portfolio import create_portfolio_router
from app.api.watchlist import create_watchlist_router
from app.config import AppConfig
from app.db import init_db, repository
from app.llm import LLMClient, MockLLMClient, create_llm_client
from app.market import (
    MarketDataConfig,
    MarketDataSource,
    PriceCache,
    create_market_data_source,
    create_stream_router,
)
from app.services.chat import ChatService
from app.services.chat_actions import ActionExecutor
from app.services.snapshots import SnapshotService
from app.services.trades import TradeService
from app.services.watchlist import WatchlistService

logger = logging.getLogger(__name__)

_API_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"]


def create_app(
    config: AppConfig | None = None,
    *,
    source: MarketDataSource | None = None,
    market_config: MarketDataConfig | None = None,
    snapshot_interval: float = 30.0,
    llm: LLMClient | None = None,
) -> FastAPI:
    if not logging.getLogger().handlers:
        logging.basicConfig(level=logging.INFO)

    config = config or AppConfig.from_env()
    cache = PriceCache()
    source = source or create_market_data_source(cache, market_config)
    lock = asyncio.Lock()
    watchlist_service = WatchlistService(config.db_path, cache, source, lock)
    snapshot_service = SnapshotService(config.db_path, cache, lock, interval=snapshot_interval)
    trade_service = TradeService(config.db_path, cache, source, lock, snapshots=snapshot_service)
    snapshot_service.add_maintenance(trade_service.sweep_orphans_locked)
    llm = llm or create_llm_client()
    executor = ActionExecutor(config.db_path, cache, trade_service, watchlist_service)
    chat_service = ChatService(config.db_path, cache, executor, watchlist_service, llm)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        await asyncio.to_thread(init_db, config.db_path)
        tickers = await asyncio.to_thread(repository.tracked_tickers, config.db_path)
        await source.start(tickers)
        snap_task = asyncio.create_task(snapshot_service.run(), name="portfolio-snapshots")
        warm_task: asyncio.Task | None = None
        if llm.available and not isinstance(llm, MockLLMClient):
            warm_task = asyncio.create_task(llm.warm(), name="llm-warm")
        try:
            yield
        finally:
            if warm_task is not None:
                warm_task.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await warm_task
            snap_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await snap_task
            await source.stop()

    app = FastAPI(title="FinAlly", lifespan=lifespan)
    app.state.config = config
    app.state.price_cache = cache
    app.state.source = source
    app.state.watchlist_service = watchlist_service
    app.state.trade_service = trade_service
    app.state.trade_lock = lock
    app.state.snapshot_service = snapshot_service
    app.state.llm = llm
    app.state.chat_service = chat_service

    app.include_router(create_stream_router(cache, data_status=source.data_status))
    app.include_router(create_health_router(source))
    app.include_router(create_watchlist_router(watchlist_service))
    app.include_router(create_portfolio_router(config.db_path, cache, trade_service))
    app.include_router(create_chat_router(chat_service, config.db_path))

    async def api_not_found() -> JSONResponse:
        return JSONResponse({"detail": "Not found"}, status_code=404)

    app.add_api_route("/api", api_not_found, methods=_API_METHODS, include_in_schema=False)
    app.add_api_route(
        "/api/{path:path}", api_not_found, methods=_API_METHODS, include_in_schema=False
    )

    if config.static_dir.is_dir():
        app.mount("/", StaticFiles(directory=config.static_dir, html=True), name="static")
    else:
        logger.warning("Static dir %s not found; frontend will not be served", config.static_dir)

    return app
