"""Fixtures for API tests."""

from __future__ import annotations

import asyncio

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.config import AppConfig
from app.llm import LLMClient, MockLLMClient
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


class FakeLLMClient(LLMClient):
    """Queue of raw replies (str) or exceptions; records calls."""

    def __init__(self, replies: list | None = None, delay: float = 0.0) -> None:
        self.replies = list(replies or [])
        self.delay = delay
        self.calls: list[list[dict[str, str]]] = []
        self.timeouts: list[float | None] = []

    @property
    def available(self) -> bool:
        return True

    async def complete(self, messages, *, timeout=None) -> str:
        self.calls.append(messages)
        self.timeouts.append(timeout)
        if self.delay:
            await asyncio.sleep(self.delay)
        item = self.replies.pop(0)
        if isinstance(item, BaseException):
            raise item
        return item


@pytest.fixture
def make_app(tmp_path):
    def _make(
        source=None, static_dir=None, snapshot_interval: float = 30.0, llm=None
    ) -> FastAPI:
        config = AppConfig(
            db_path=tmp_path / "db" / "finally.db",
            static_dir=static_dir or tmp_path / "no-static",
        )
        return create_app(
            config,
            source=source,
            market_config=MarketDataConfig(simulator_interval=0.05, simulator_seed=1),
            snapshot_interval=snapshot_interval,
            llm=llm if llm is not None else MockLLMClient(),
        )

    return _make


@pytest.fixture
def client(make_app):
    with TestClient(make_app()) as c:
        yield c
