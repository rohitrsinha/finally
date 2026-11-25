---
phase: 02-trading-portfolio
verified: 2026-11-25T01:00:00Z
status: passed
score: 4/4 roadmap success criteria verified; 12/12 requirements satisfied
overrides_applied: 0
re_verification:
  previous_status: gaps_found
  previous_score: 3/4 roadmap success criteria fully verified
  gaps_closed:
    - "CR-01: sub-half-cent trades moved no cash (PORT-01/02/03)"
  gaps_remaining: []
  regressions: []
---

# Phase 2: Trading & Portfolio Verification Report

**Phase goal:** User can buy and sell shares at the live price and watch their portfolio, positions, and P&L update in real time.
**Status:** passed
**Re-verification:** Yes, after gap closure (plans 02-07..02-10).

## CR-01 closure (verified in code and tests)

`backend/app/db/repository.py` `apply_trade` now does the following:
- `MIN_TRADE_VALUE = 0.01`. A trade whose `quantity * price` is below it raises `TradeError("trade_too_small")` before any write. The one exemption is a full close of a dust position, which cannot create money.
- The cash total is rounded against the user: `ROUND_UP` on a buy, `ROUND_DOWN` on a sell. A trade can no longer add shares without moving cash.
- Cost basis comes from the amount actually charged: `new_avg = (held*avg + total)/new_qty`. Cash and basis now reconcile.
- The API maps `trade_too_small` to a 400, and `TradeBar.tsx` has copy for it.
- Regression tests exist and pass:
  - `backend/tests/db/test_repository_trades.py`: sub-cent buy rejected, sub-cent partial sell rejected, exactly one cent fills, rounding against the user, dust full close allowed while partial is rejected, cash and basis reconcile.
  - `backend/tests/api/test_trade_min_value.py`: sub-cent buy returns 400, repeated sub-cent buys change nothing, one-cent buy fills.

## Independent test runs

- Backend `uv run pytest`: 305 passed. `ruff check app/ tests/`: clean.
- Frontend `vitest run`: 22 files, 170 tests passed. `tsc --noEmit`: clean (no output).
- No `TBD`, `FIXME` or `XXX` markers in the changed backend or frontend files.

## Roadmap success criteria

| # | Criterion | Status | Evidence |
|---|-----------|--------|----------|
| 1 | Instant fill, no confirmation; cash, header and positions update; fractional quantity; full sell-off | VERIFIED | `apply_trade` create, update and delete paths. Human-approved in 02-06. |
| 2 | Invalid trades (insufficient cash or shares, no price, non-positive or absurd quantity, and now sub-cent value) show an inline error and change nothing | VERIFIED | All `TradeError` paths raise before any write and roll back. The sub-cent hole is closed. |
| 3 | Positions table shows all required columns, live | VERIFIED | Unchanged since the previous verification and human-approved. The frontend suite passes. |
| 4 | Heatmap sized by weight and coloured by P&L with an empty state; P&L chart from the $10,000 baseline, gaining points after trades and every 30s | VERIFIED | WR-07 is also fixed: an unpriced holding is valued at avg cost in snapshots, so snapshots no longer skip. |

## Requirements coverage

All 12 IDs appear in PLAN frontmatter (02-01, 02-03, 02-04, 02-05, 02-06 through 02-10). They are marked complete in REQUIREMENTS.md and mapped to Phase 2. No orphaned IDs.

| ID | Status |
|----|--------|
| PORT-01 | SATISFIED (CR-01 closed; untracked buy via `add_ticker` works under the simulator) |
| PORT-02 | SATISFIED (CR-01 closed) |
| PORT-03 | SATISFIED (sub-cent trades now rejected) |
| PORT-04 | SATISFIED |
| PORT-05 | SATISFIED |
| PORT-06 | SATISFIED (see WR-02 caveat) |
| PORT-07 | SATISFIED (WR-07 fixed) |
| PORT-08 | SATISFIED |
| UI-08 | SATISFIED (new copy for `trade_too_small` and `no_price`) |
| UI-09 | SATISFIED |
| VIS-01 | SATISFIED |
| VIS-02 | SATISFIED |

## Judgement on the gap re-review (GR-01..GR-06)

None of them defeats a must-have in the default (simulator) setup.

- **GR-01 (price wait holds the shared lock for up to 2s):** Warning. With the simulator the price is seeded synchronously, so the wait returns immediately. The stall and the near-certain `no_price` apply only under Massive. Recommend fixing before Phase 3 batches LLM trades for new tickers.
- **GR-02 (orphan tracked ticker after `no_price`):** Warning. It does not break any Phase 2 truth. It is a Massive-only resource leak, and it also needs an invalid symbol. Recommend a cleanup in Phase 3 or Phase 4 hardening.
- **GR-03 (copy after 5xx or network error still says "try again"):** Warning. WR-01's backend half is resolved: a post-commit failure no longer becomes a failed trade, and the UI refetches. The remaining risk is a rare double-trade after an uncertain error. This is a UX improvement and does not break PORT-01..04.
- **GR-04 (`trade_too_small` precedes `insufficient_shares`):** Info. The error copy can mislead in an edge case, and the trade is correctly rejected either way.
- **GR-05 (avg-cost snapshot at startup or log noise under Massive):** Info.
- **GR-06 (weak assertion in a frontend test):** Info. Test quality only.

The earlier deferred warnings WR-02, WR-04, WR-05 and WR-06 are unchanged. They are cosmetic or narrow-window and were already judged not to defeat a must-have.

## Human verification

None outstanding. The 9 items approved in 02-06 are not re-requested. The 02-10 changes (TradeBar error copy and refetch) are covered by unit tests and the live HTTP smoke.

## Advisory carry-forward

Fix GR-01, GR-02 and GR-03 (and the deferred WR-02, WR-05 and WR-06) before or during Phase 3, because the LLM chat will batch trades for new tickers and reuse `get_portfolio` for its context.

---
_Verified: 2026-11-25_
_Verifier: Claude (gsd-verifier)_
