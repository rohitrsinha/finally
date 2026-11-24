---
phase: 01-live-streaming-terminal
plan: 03
subsystem: frontend
tags: [nextjs, tailwind-v4, vitest, static-export, formatting]
requires: []
provides:
  - Next 16 static-export frontend scaffold (frontend/out)
  - Tailwind v4 @theme dark tokens, self-hosted Inter/JetBrains Mono
  - Terminal CSS-grid shell with empty-state panels
  - lib/format.ts, lib/ticker.ts
affects: [01-05, 01-07, 01-08]
tech-stack:
  added: [next 16.4.6, react 19.3.1, lightweight-charts 5.3.0, zustand 5.1.0, tailwindcss 4.3.5, vitest 5.1.1, typescript ~5.9.3]
  patterns: [static export, CSS grid named areas, TDD for pure utils]
key-files:
  created:
    - frontend/package.json
    - frontend/app/layout.tsx
    - frontend/app/globals.css
    - frontend/app/page.tsx
    - frontend/components/Panel.tsx
    - frontend/components/EmptyState.tsx
    - frontend/components/Shimmer.tsx
    - frontend/components/ChartPanel.tsx
    - frontend/components/PortfolioPanels.tsx
    - frontend/lib/format.ts
    - frontend/lib/ticker.ts
    - frontend/tests/format.test.ts
    - frontend/tests/ticker.test.ts
    - frontend/tests/PortfolioPanels.test.tsx
  modified:
    - .gitignore
key-decisions:
  - "Root .gitignore ignores Python lib/; added !frontend/lib/ so frontend/lib is tracked"
  - "tsconfig types include vitest/globals and jest-dom so next build type-checks tests"
requirements-completed: [UI-01, UI-10]
duration: ~10min
completed: 2026-11-24
---

# Phase 1 Plan 03: Frontend Scaffold Summary

Next 16 static-export frontend with Tailwind v4 dark theme, self-hosted fonts, Vitest, a terminal grid shell with genuine empty-state panels, and tested formatting/ticker-validation utilities.

## Task 1 (checkpoint): package legitimacy
Pre-approved by the human in the orchestrator session ("approved", no packages dropped). Recorded; installs proceeded at pinned versions.

## Commits
- 837d48b feat(01-03): scaffold Next 16 static-export frontend
- 4f8c91f test(01-03): failing tests for formatting and ticker validation (RED)
- e5ba77b feat(01-03): implement formatting and ticker validation (GREEN)

## Verification
- `npx vitest run`: 3 files, 27 tests pass.
- `npm run build`: exit 0; out/index.html, out/404.html, woff2 fonts, `--color-page` in built CSS, all panel testids and "FinAlly" present in index.html; no `#000` in app/components.

## Deviations from Plan

**1. [Rule 3 - Blocking] Root .gitignore hid frontend/lib** - Python `lib/` rule matched frontend/lib; added `!frontend/lib/` negation.
**2. [Rule 3 - Blocking] next build type-check failed on test globals** - added `types: ["node","vitest/globals","@testing-library/jest-dom"]` to tsconfig.
**3. Minor:** package versions saved exact by npm; typescript manually set to `~5.9.3` per acceptance criteria. Added `chart-panel` testid on ChartPanel (additive).

## Known Stubs
Intentional: watchlist panel body is empty (plan 01-05), chart panel shows empty state (01-07), portfolio panels static empty states (01-08). Header shows only wordmark (values wired in later plans).

## Self-Check: PASSED
