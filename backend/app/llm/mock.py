"""Deterministic mock LLM (LLM_MOCK=true) for tests and E2E.

Rules apply to the last user message, case-insensitive, first match wins:

| Trigger                                   | Reply                                          |
|-------------------------------------------|------------------------------------------------|
| ``mock:error``                            | raises LLMUnavailable                          |
| ``mock:malformed``                        | ``not json {``                                 |
| ``mock:multi``                            | buy 500 TSLA, buy 1 AAPL, add PYPL             |
| ``mock:chain``                            | buy 2 META then sell 2 META (dependent pair)   |
| ``buy|sell <qty> <ticker>`` (each match)  | one trade per match, in order                  |
| ``add|remove <ticker> to|from``           | one watchlist change                           |
| contains ``risk``                         | concentration analysis, no actions             |
| anything else                             | analysis quoting the ``Cash:`` context line    |

``mock:chain`` is deterministic on a DB without a META position; a following "yes"
is handled by the backend confirmation path, not the mock.
"""

from __future__ import annotations

import json
import re

from .client import LLMClient, LLMUnavailable

_TRADE_RE = re.compile(
    r"\b(buy|sell)\s+([0-9]*\.?[0-9]+|\S+)\s+([A-Za-z][A-Za-z.\-]{0,9}|null)\b", re.IGNORECASE
)
_WATCH_RE = re.compile(r"\b(add|remove)\s+([A-Za-z][A-Za-z.\-]{0,9})\s+(to|from)\b", re.IGNORECASE)
_NUM_RE = re.compile(r"^[0-9]*\.?[0-9]+$")


def _dump(message: str, trades: list[dict] | None = None, watch: list[dict] | None = None) -> str:
    return json.dumps(
        {"message": message, "trades": trades or [], "watchlist_changes": watch or []}
    )


def _trade(ticker: str | None, side: str, quantity: object) -> dict:
    return {"ticker": ticker, "side": side, "quantity": quantity}


class MockLLMClient(LLMClient):
    """Keyword-scripted client; no network, no litellm."""

    @property
    def available(self) -> bool:
        return True

    @property
    def supports_narration(self) -> bool:
        return False

    async def complete(
        self, messages: list[dict[str, str]], *, timeout: float | None = None
    ) -> str:
        user = next((m["content"] for m in reversed(messages) if m.get("role") == "user"), "")
        text = user.lower()
        if "mock:error" in text:
            raise LLMUnavailable("mock error")
        if "mock:malformed" in text:
            return "not json {"
        if "mock:multi" in text:
            return _dump(
                "Placing orders to buy 500 TSLA and 1 AAPL, and adding PYPL to your watchlist.",
                [_trade("TSLA", "buy", 500), _trade("AAPL", "buy", 1)],
                [{"ticker": "PYPL", "action": "add"}],
            )
        if "mock:chain" in text:
            return _dump(
                "Placing orders to buy 2 META and then sell 2 META.",
                [_trade("META", "buy", 2), _trade("META", "sell", 2)],
            )
        matches = _TRADE_RE.findall(user)
        if matches:
            trades = []
            parts = []
            for side, qty, ticker in matches:
                side = side.lower()
                quantity: object = qty
                if _NUM_RE.match(qty):
                    number = float(qty)
                    quantity = int(number) if number.is_integer() else number
                tk = None if ticker.lower() == "null" else ticker.upper()
                trades.append(_trade(tk, side, quantity))
                parts.append(f"{side} {qty} {ticker.upper()}")
            return _dump("Placing an order to " + " and ".join(parts) + ".", trades)
        w = _WATCH_RE.search(user)
        if w:
            action, ticker = w.group(1).lower(), w.group(2).upper()
            verb = "Adding" if action == "add" else "Removing"
            prep = "to" if action == "add" else "from"
            return _dump(
                f"{verb} {ticker} {prep} your watchlist.",
                None,
                [{"ticker": ticker, "action": action}],
            )
        if "risk" in text:
            return _dump(
                "Your biggest risk is concentration: your largest positions dominate "
                "portfolio value, so a single drawdown moves total P&L materially."
            )
        system = next((m["content"] for m in messages if m.get("role") == "system"), "")
        cash = next(
            (ln.strip() for ln in system.splitlines() if ln.strip().startswith("Cash:")), ""
        )
        suffix = f" {cash}" if cash else ""
        return _dump("Here is a quick analysis of your portfolio." + suffix)
