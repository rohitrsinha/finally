# Phase 2: Trading & Portfolio - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-11-24
**Phase:** 02-trading-portfolio
**Areas discussed:** Trade bar & feedback, Positions table, Heatmap & P&L chart, Phase 1 carry-overs

---

## Trade bar & feedback

| Question | Options | Selected |
|----------|---------|----------|
| Placement | Above positions (Rec.) / Under chart header / Bottom of watchlist | Above positions |
| Quantity precision | Up to 4 decimals (Rec.) / 2 decimals / 6 decimals | Up to 4 decimals |
| Fill confirmation | Inline line + row flash (Rec.) / Inline line only / Toast | Inline line + row flash |
| After trade | Keep ticker, clear qty (Rec.) / Clear both / Keep both | Keep ticker, clear qty |

## Positions table

| Question | Options | Selected |
|----------|---------|----------|
| Sort | Market value desc (Rec.) / Click-to-sort / Ticker A-Z | Market value desc |
| Row click selects chart | Yes (Rec.) / No | Yes |
| P&L motion | Color only (Rec.) / Flash like prices | Color only |
| Extra columns | Add Market Value (Rec.) / Exactly PLAN.md / Value + Weight % | Add Market Value |

## Heatmap & P&L chart

| Question | Options | Selected |
|----------|---------|----------|
| Heat color | Diverging ±5% (Rec.) / Diverging ±10% / Binary | Diverging ±5% |
| Tile labels | Ticker + P&L % (Rec.) / Ticker + weight + P&L % / Ticker only | Ticker + P&L % |
| P&L range | All snapshots + live point (Rec.) / All, no live point / Session only | All snapshots + live point |
| Heatmap refresh | ~1s throttle (Rec.) / Every tick / Only after trades | ~1s throttle |

## Phase 1 carry-overs

| Question | Options | Selected |
|----------|---------|----------|
| Which review findings to fix (multi) | WR-02 / WR-01 / WR-04 / WR-05 | All four |
| WR-04 red timing | ~10s (Rec.) / ~5s / ~30s | ~10s |

**Notes:** First AskUserQuestion for area selection returned empty; re-asked once per workflow, user then selected all four areas.

## Claude's Discretion

- Pixel sizes, Buy/Sell accent styling, treemap implementation, snapshot history downsampling, periodic refetch schedule, unselected review items (WR-03/06/08, IN-*)

## Deferred Ideas

- Trade bar prefill (POL-01), click-to-sort columns, unselected Phase 1 review items
