"""Strict response schema sent to the model as ``response_format``.

OpenAI strict json_schema mode requires every field to be required with no defaults,
so the models avoid Optional, defaults and Field constraints and stay minimal. Tolerance for sloppy output lives in ``parse.py``.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict


class TradeAction(BaseModel):
    """A market order requested by the model."""

    model_config = ConfigDict(extra="forbid")

    ticker: str
    side: Literal["buy", "sell"]
    quantity: float


class WatchlistChange(BaseModel):
    """A watchlist add/remove requested by the model."""

    model_config = ConfigDict(extra="forbid")

    ticker: str
    action: Literal["add", "remove"]


class ChatReply(BaseModel):
    """Full structured reply: message plus optional-by-emptiness action arrays."""

    model_config = ConfigDict(extra="forbid")

    message: str
    trades: list[TradeAction]
    watchlist_changes: list[WatchlistChange]
