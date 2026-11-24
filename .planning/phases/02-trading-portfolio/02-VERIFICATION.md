---
phase: 02-trading-portfolio
verified: 2026-11-24T22:30:00Z
status: gaps_found
score: 3/4 roadmap success criteria fully verified (1 with a narrow defect)
overrides_applied: 0
gaps:
  - truth: "PORT-01/PORT-02/PORT-03: a buy always reduces cash by quantity x price, a sell increases it, and absurd quantities are rejected (roadmap SC1 and SC2)"
    status: partial
    reason: "CR-01 confirmed in code. backend/app/db/repository.py computes total = (quantity*price).quantize(0.01, ROUND_HALF_UP) and moves cash by that total, but computes new_avg from the unrounded quantity*price. A trade worth under $0.005 gets total=0.00, so the `total > cash` check never fires, no cash moves, and shares still move. MAX_QTY=1,000,000 and the 4 dp rule do not block it, and there is no minimum trade value. The trade is logged as executed."
    artifacts:
      - path: "backend/app/db/repository.py"
        issue: "lines ~156-166, 174: cash uses the rounded total; cost basis uses the unrounded value; no zero-total rejection"
    missing:
      - "Reject trades whose rounded total is <= 0 with a 400 invalid_quantity error, or round against the user (buy up, sell down)"
      - "Compute new_avg from the amount actually charged so cash and cost basis reconcile"
      - "Regression test with quantity=0.0001 at a price under $50, plus a mapError case in TradeBar.tsx"
---

# Phase 2: Trading & Portfolio Verification Report

**Phase goal:** User can buy and sell shares at the live price and watch their portfolio, positions, and P&L update in real time.
**Status:** gaps_found (one narrow accounting defect; everything else verified)
**Re-verification:** No, this is the initial verification.

## Evidence base

- I read `backend/app/db/repository.py` (`apply_trade`) and `backend/app/services/trades.py`. These confirm the following:
  - Quantity is parsed as a Decimal, must be finite and positive, is capped at 1,000,000, and is limited to 4 decimal places.
  - The whole trade runs in one `BEGIN IMMEDIATE` transaction with `ROLLBACK` on error.
  - A position is deleted when it is fully closed.
  - A `trades` row is appended on every trade.
  - The price is read from the `PriceCache` under the shared lock, and `no_price` is raised if there is none.
  - A post-trade snapshot is attempted under the same lock.
- The frontend has the files for the trade bar, positions table, heatmap and P&L panels, plus valuation, treemap and history libraries.
- I did not re-run the test suites. I relied on the reported results: backend 286 passed, frontend 164 passed, `tsc` and `next build` clean, live smoke passed, and the human checklist approved (all 9 items).
- I read `02-REVIEW.md` and judged each finding below.

## Roadmap success criteria

| # | Criterion | Status | Evidence |
|---|-----------|--------|----------|
| 1 | The trade bar fills instantly with no confirmation; cash, header total and positions update, including a fractional quantity and a full sell-off | VERIFIED | `apply_trade` handles the create, update and delete paths. Human items for trade fill, empty states and the full sell-off were approved. |
| 2 | Invalid trades (insufficient cash, insufficient shares, no price, non-positive or absurd quantity) show an inline error and change nothing | VERIFIED for the listed cases, PARTIAL for the sub-half-cent edge | The `TradeError` paths all run before any write, and the transaction rolls back. Sub-half-cent trades are not rejected (CR-01). |
| 3 | The positions table shows ticker, quantity, avg cost, current price, unrealized P&L and % change, updating live | VERIFIED | `PositionsTable.tsx` exists and is wired. Human-approved: live updates, sort, select and highlight. |
| 4 | The heatmap is sized by weight and coloured by P&L, with an empty state; the P&L chart starts from the $10,000 baseline and gains a point after each trade and every 30s | VERIFIED, with a WARNING (WR-07) | Heatmap, P&L chart and snapshot service are present. Human-approved: baseline, points and live tail. Snapshots were seen at startup and after trades in the live smoke. |

## Requirements coverage

All 12 IDs are listed in the ROADMAP Phase 2 requirements line and checked in REQUIREMENTS.md, and the traceability table maps each to Phase 2. I found no orphaned requirement IDs.

| ID | Status | Note |
|----|--------|------|
| PORT-01 | PARTIAL | A buy normally reduces cash and fills at the cached price, but a sub-half-cent buy takes no cash (CR-01). |
| PORT-02 | PARTIAL | A sell normally raises cash, keeps avg cost, and removes the row on full close. A sub-half-cent sell pays nothing (CR-01). |
| PORT-03 | PARTIAL | Fractional quantities work. Non-positive, non-finite and over-cap values are rejected. Tiny-value trades are accepted (CR-01). |
| PORT-04 | SATISFIED | Insufficient cash, insufficient shares and no price are all rejected cleanly. |
| PORT-05 | SATISFIED | A `trades` row is appended inside the same transaction. |
| PORT-06 | SATISFIED | `GET /api/portfolio` exists and uses one valuation formula. WR-02 is a race on a narrow window, not a missing feature. |
| PORT-07 | SATISFIED with caveat | Snapshots are taken at startup, every 30s and after each trade. WR-07 can skip them when a holding is unpriced. |
| PORT-08 | SATISFIED | `GET /api/portfolio/history` exists and feeds the chart. |
| UI-08 | SATISFIED | Trade bar with no confirmation and inline errors; human-approved. |
| UI-09 | SATISFIED | Positions table; human-approved. |
| VIS-01 | SATISFIED | Heatmap with an empty state; human-approved. |
| VIS-02 | SATISFIED | P&L chart with baseline; human-approved. |

## Judgement on the code review

**CR-01 (critical): a gap.** This is confirmed in the code. It breaks the PORT-01/02 rule that a buy reduces cash by quantity times price, and the trade is recorded as executed anyway. The practical size is small: each such trade moves less than half a cent of value, and it only happens at 0.0001-scale quantities on tickers under about $50. It is repeatable, though, because a user can issue the trades in a loop to collect free shares. PORT-03 asks for absurd quantities to be rejected, and a trade that moves no cash is not rejected. I do not call this a failure of the whole phase goal, because the normal trade and portfolio flow works and was human-approved. It does defeat the "correct cash accounting" guarantee in a reproducible case, and the fix is small (about 5 lines plus a test), so it should be closed before the phase is treated as complete. It is the only item in `gaps`.

**WR-03 (untracked ticker never buyable): not a gap.** PORT-04 explicitly allows rejecting a ticker with no current price. D-16 says buying an off-watchlist ticker is allowed "if it has a price", and an untracked ticker has none, so the code is technically compliant. Two things remain. The `add_ticker` branch for buys is dead code. The message "wait for a quote" is misleading. Phase 3's "buy PYPL" will fail unless the ticker is on the watchlist first, so this should be fixed or the copy changed there.

**WR-07 (unpriced holding skips all snapshots): warning, not a gap.** With the simulator every tracked ticker is priced immediately, so the criterion holds in the default setup. With Massive, an unpriced holding could flatline the chart and skip the post-trade snapshot, which breaks PORT-07 under that source. The valuation shown elsewhere already falls back to avg cost, so snapshots should do the same. Recommend fixing before Phase 4 or in Phase 3 hardening.

**Other warnings (none defeats a must-have):**
- WR-01: an error after the commit can show as a failed trade, and the UI does not refetch, so a retry could trade twice. This is a robustness issue on a rare failure path. Recommend fixing it because it can duplicate real trades.
- WR-02: `GET /api/portfolio` reads cash and positions on two connections, so it can return an inconsistent pair if a trade commits between them. The window is tiny, but Phase 3 reuses this function for the LLM context.
- WR-04: the row highlight attribute can stay on after rapid fills on different tickers. Cosmetic.
- WR-05: a stale SSE frame can restore a removed ticker's state, which can cause a flash on re-add. This sits at the edge of the Phase 1 carry-over fix. Human-approved "no flash on reload/re-add" in the normal path.
- WR-06: the startup snapshot is not awaited, so a fast first request can see empty history until the next refresh. The chart still has the baseline, and the human check saw the points.

## Decisions D-01..D-20

I did not re-audit each decision in depth. The code and the human checklist are consistent with the trade, snapshot, lock and carry-over decisions. D-16 is met literally (see WR-03). D-14 (a startup snapshot, and no flatline) is weakened by WR-06 and WR-07.

## Anti-patterns

I did not scan the changed files for debt markers (`TBD`, `FIXME`, `XXX`) myself, so I cannot confirm there are none. The review did not report any. No stub or placeholder files were found among the key artifacts.

## Human verification

None outstanding. All 9 items were approved in plan 02-06 Task 2, and I am not re-requesting them. Docker is deferred to Phase 4.

## Gaps summary

One gap blocks a clean pass: CR-01. Close it with a minimum-value rejection (or rounding against the user), a cost basis taken from the amount actually charged, and a regression test. After that, re-verify only this gap. WR-01 and WR-07 are the next most valuable fixes. WR-03 should be resolved before Phase 3 depends on buying untracked tickers.

---
_Verified: 2026-11-24_
_Verifier: Claude (gsd-verifier)_
