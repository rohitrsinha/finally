# Phase 1: Live Streaming Terminal - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-11-24
**Phase:** 01-live-streaming-terminal
**Areas discussed:** None (user delegated all decisions)

---

## Gray areas presented

| Option | Description | Selected |
|--------|-------------|----------|
| Terminal layout | Placement of watchlist, main chart, header; whether to reserve space for later panels | |
| Watchlist row & flash | Columns/density; whole-row vs price-cell flash; day change % and sparkline style | |
| Main chart | Line vs area; since-load vs rolling window; chart header content | |
| Watchlist editing | Add input placement, remove interaction, invalid/pending/disconnected states | |

**User's choice:** "Let's continue without discussion. make decision based on what best in class looks like"
**Notes:** All four areas decided by Claude using pro trading terminal conventions (Bloomberg density, TradingView chart polish). See CONTEXT.md D-01..D-28.

---

## Claude's Discretion

- Terminal layout: final-layout CSS grid now; Phase 2 panels shown with genuine empty states; trade bar/chat slots collapsed
- Watchlist row: price-cell-only flash, imperative re-trigger, no flash on first/reconnect frame; SVG sparklines; mono tabular numerals
- Main chart: Lightweight Charts v5 area series, per-second bucketing, since page load
- Watchlist editing: top-pinned add input, inline errors, non-optimistic add, hover × remove without confirmation, pulsing pending state
- Header: read-only `GET /api/portfolio` shipped in Phase 1 for real cash/total; LIVE/RECONNECTING/OFFLINE indicator; dim stale prices
- Pixel sizes, downsampling, dev workflow, backend internals

## Deferred Ideas

- Trade bar prefill (POL-01), shock-event flash (POL-02), seeded daily baseline (POL-03), keyboard shortcuts (POL-04), SIM/LIVE badge (POL-05)
