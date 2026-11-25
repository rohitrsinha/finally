"""LLM contract layer for FinAlly chat.

Public API:
    ChatReply, TradeAction, WatchlistChange - strict response_format schema
    extract_json, parse_reply, ParsedReply   - tolerant output parsing
"""

from .parse import ParsedReply, extract_json, parse_reply
from .schema import ChatReply, TradeAction, WatchlistChange

__all__ = [
    "ChatReply",
    "TradeAction",
    "WatchlistChange",
    "ParsedReply",
    "extract_json",
    "parse_reply",
]
