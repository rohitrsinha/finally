"""Fixtures for API tests."""

from __future__ import annotations

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.config import AppConfig
from app.main import create_app
from app.market import MarketDataConfig, MarketDataSource


class StubSource(MarketDataSource):
    """Records lifecycle calls; never writes a cache."""

    def __init__(self) -> None:
        self.started_with: list[str] | None = None
        self.added: list[str] = []
        self.removed: list[str] = []
        self.stopped = False
        self.start_calls = 0

    async def start(self, tickers: list[str]) -> None:
        self.start_calls += 1
        self.started_with = list(tickers)

    async def stop(self) -> None:
        self.stopped = True

    async def add_ticker(self, ticker: str) -> None:
        self.added.append(ticker)

    async def remove_ticker(self, ticker: str) -> None:
        self.removed.append(ticker)

    def get_tickers(self) -> list[str]:
        return list(self.started_with or [])

    @property
    def name(self) -> str:
        return "stub"


@pytest.fixture
def make_app(tmp_path):
    def _make(source=None, static_dir=None, snapshot_interval: float = 30.0) -> FastAPI:
        config = AppConfig(
            db_path=tmp_path / "db" / "finally.db",
            static_dir=static_dir or tmp_path / "no-static",
        )
        return create_app(
            config,
            source=source,
            market_config=MarketDataConfig(simulator_interval=0.05, simulator_seed=1),
            snapshot_interval=snapshot_interval,
        )

    return _make


@pytest.fixture
def client(make_app):
    with TestClient(make_app()) as c:
        yield c
