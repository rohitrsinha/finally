"""End-to-end chat over HTTP with the deterministic MockLLMClient (LLM_MOCK=true path)."""

from __future__ import annotations

import sys

from fastapi.testclient import TestClient

from app.llm import MockLLMClient
from app.market import PriceCache
from tests.api.conftest import StubSource

SEED = {"NVDA": 50.0, "TSLA": 250.0, "AAPL": 100.0, "META": 300.0, "PYPL": 60.0}


class SeededSource(StubSource):
    """Writes fixed seed prices so results never depend on the simulator."""

    def __init__(self, cache: PriceCache | None = None) -> None:
        super().__init__()
        self.cache = cache

    def _seed(self) -> None:
        if self.cache is not None:
            for t, p in SEED.items():
                self.cache.update(t, p)

    async def start(self, tickers: list[str]) -> None:
        await super().start(tickers)
        self._seed()

    async def add_ticker(self, ticker: str) -> None:
        await super().add_ticker(ticker)
        self._seed()


def _client(make_app):
    source = SeededSource()
    app = make_app(source=source, llm=MockLLMClient())
    source.cache = app.state.price_cache
    return app, TestClient(app)


def _say(c, text):
    r = c.post("/api/chat", json={"message": text})
    assert r.status_code == 200, r.text
    return r.json()


def _sequence(c):
    out = []
    for text in [
        "Buy 5 NVDA",
        "Add PYPL to my watchlist",
        "Buy 500 TSLA",
        "mock:malformed",
        "mock:error",
        "mock:multi",
        "mock:chain",
        "why do these depend on each other?",
        "mock:chain",
        "yes",
    ]:
        out.append((text, _say(c, text)))
    return out


def _summary(seq):
    return [
        (t, r["message"], r["error"], [(a["kind"], a["status"]) for a in r["actions"]])
        for t, r in seq
    ]


def test_mock_pipeline_end_to_end(make_app):
    app, tc = _client(make_app)
    with tc as c:
        seq = dict()
        results = []
        for text, r in _sequence(c):
            results.append((text, r))
            seq.setdefault(text, []).append(r)

        buy = seq["Buy 5 NVDA"][0]
        assert [a["status"] for a in buy["actions"]] == ["ok"]
        assert buy["actions"][0]["kind"] == "trade"
        assert isinstance(buy["actions"][0]["price"], (int, float))
        assert isinstance(buy["actions"][0]["total"], (int, float))

        add = seq["Add PYPL to my watchlist"][0]
        assert [a["status"] for a in add["actions"]] == ["ok"]
        wl = c.get("/api/watchlist").json()
        assert "PYPL" in str(wl)

        fail = seq["Buy 500 TSLA"][0]
        assert fail["actions"][0]["status"] == "failed"
        assert fail["actions"][0]["code"] == "insufficient_cash"

        assert seq["mock:malformed"][0]["error"] == "malformed_output"
        assert seq["mock:error"][0]["error"] == "llm_error"

        multi = seq["mock:multi"][0]
        assert [a["status"] for a in multi["actions"]] == ["failed", "ok", "failed"]
        # PYPL was already added earlier in the sequence
        assert multi["actions"][2]["code"] == "watchlist_duplicate"

        first, second = seq["mock:chain"]
        for proposal in (first, second):
            assert [a["status"] for a in proposal["actions"]] == ["proposed", "proposed"]

        question = seq["why do these depend on each other?"][0]
        assert question["actions"] == []
        assert question["error"] is None

        yes = seq["yes"][0]
        assert [a["status"] for a in yes["actions"]] == ["ok", "ok"]
        assert [a["step"] for a in yes["actions"]] == [1, 2]

        history = c.get("/api/chat/history?limit=200").json()["messages"]
        users = [m["content"] for m in history if m["role"] == "user"]
        assert users == [t for t, _ in results]
        assert [m["role"] for m in history] == ["user", "assistant"] * len(results)

    assert "litellm" not in sys.modules


def test_chain_proposal_does_not_execute(make_app):
    app, tc = _client(make_app)
    with tc as c:
        r = _say(c, "mock:chain")
        assert [a["status"] for a in r["actions"]] == ["proposed", "proposed"]
        assert "META" not in str(c.get("/api/portfolio").json()["positions"])
        _say(c, "why do these depend on each other?")
        assert "META" not in str(c.get("/api/portfolio").json()["positions"])
        _say(c, "mock:chain")
        assert "META" not in str(c.get("/api/portfolio").json()["positions"])
    assert "litellm" not in sys.modules


def test_mock_is_deterministic(tmp_path):
    from app.config import AppConfig
    from app.main import create_app
    from app.market import MarketDataConfig

    summaries = []
    for i in range(2):
        source = SeededSource()
        app = create_app(
            AppConfig(db_path=tmp_path / str(i) / "f.db", static_dir=tmp_path / "none"),
            source=source,
            market_config=MarketDataConfig(simulator_interval=0.05, simulator_seed=1),
            llm=MockLLMClient(),
        )
        source.cache = app.state.price_cache
        with TestClient(app) as c:
            summaries.append(_summary(_sequence(c)))
    assert summaries[0] == summaries[1]
    assert "litellm" not in sys.modules
