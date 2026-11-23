# Stack Research

**Domain:** AI-powered simulated trading workstation (FinAlly), remaining stack on top of existing market-data backend
**Researched:** 2026-11-23
**Confidence:** MEDIUM-HIGH (versions verified live against npm/PyPI registries and the Next.js docs on 2026-11-23; library API details for LiteLLM/Lightweight Charts/Recharts are from training knowledge plus the project skill file and must be smoke-tested at install time)

The stack is locked by `planning/PLAN.md`. This document pins versions and picks within the locked choices.

## Recommended Stack

### Core Technologies — Backend (add to existing `backend/pyproject.toml`)

| Technology | Version (verified latest) | Purpose | Why Recommended |
|------------|---------|---------|-----------------|
| FastAPI | 0.165.0 (lock currently 0.128.7; `uv lock --upgrade-package fastapi`) | REST + SSE + static serving | Already in use. Re-lock to current; floor `>=0.115` in pyproject is stale but harmless. |
| Uvicorn[standard] | 0.54.0 | ASGI server | Already in use. |
| LiteLLM | 1.110.2 (needs Python <3.16, >=3.10) | LLM call to OpenRouter -> Cerebras | Mandated by PLAN + `.claude/skills/cerebras/SKILL.md`. Pulls in `openai`, `httpx`, `python-dotenv`, `aiohttp`, `tiktoken` etc., so it is a heavy dep (bigger image, slower `uv sync`). Accept it. |
| Pydantic | 2.14.4 | Structured-output schema (`ChatResponse`), request/response models | Skill requires it; `response_format=PydanticModel` + `model_validate_json`. FastAPI already depends on it. |
| sqlite3 (stdlib) | Python 3.12 | Persistence | See decision below. Zero deps. |
| python-dotenv | 1.2.4 (transitive via litellm) | Load root `.env` | Already arrives with LiteLLM; declare explicitly since app code imports it. Load from project root path, not CWD. |

**SQLite decision: stdlib `sqlite3`, not aiosqlite.** Single user, microsecond queries, one file. Use plain `def` route handlers (FastAPI runs them in its threadpool) with a connection per request (`sqlite3.connect(path, timeout=5)`; `PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000`). Trade execution (cash check, position upsert, trade insert, snapshot) must be a single `BEGIN IMMEDIATE` transaction, which is easier to reason about and unit-test synchronously than with aiosqlite (0.22.1, which just wraps a thread anyway). The 30s snapshot background task should call the same sync function via `asyncio.to_thread`. Confidence: HIGH on reasoning, MEDIUM on preference (aiosqlite is a legitimate alternative).

**LiteLLM call pattern (from skill file, verified present in repo):**
- `MODEL = "openrouter/openai/gpt-oss-120b"`, `EXTRA_BODY = {"provider": {"order": ["cerebras"]}}`, `reasoning_effort="low"`, `response_format=ChatResponse`.
- The skill shows sync `completion`. Inside an `async def` route use `await litellm.acompletion(...)` (same kwargs) or run `completion` via `asyncio.to_thread`; a bare sync call inside `async def` would block the event loop and stall the SSE stream. Alternatively declare the chat route as plain `def`.
- Always `ChatResponse.model_validate_json(...)` inside try/except; on failure return a graceful assistant message (PLAN requires malformed-response handling). Set a `timeout=` on the call.
- `LLM_MOCK=true` should short-circuit before importing/calling litellm (litellm import is slow; lazy-import it inside the real-call function to keep startup and tests fast).
- Confidence: MEDIUM. Structured output via `response_format` on gpt-oss through OpenRouter/Cerebras is the documented project pattern, but provider-side JSON-schema support can change; keep a fallback that parses JSON from content.

### Core Technologies — Frontend

| Technology | Version (verified latest) | Purpose | Why Recommended |
|------------|---------|---------|-----------------|
| Next.js | 16.4.6 (engines: Node >=20.9; React ^18.2 or ^19) | Static-export SPA | Current major. `output: 'export'` still supported (docs updated 2026-08-09). Only one page needed. |
| React / React DOM | 19.3.1 | UI | Required by Next 16 App Router. |
| TypeScript | **~5.9.3 (pin; do NOT take 7.0.2)** | Types | `typescript@latest` is now 7.0.2 (native port) but `typescript-eslint` 8.74 peers `<6.1.0`; 5.9.3 is the safe, universally supported choice. 6.0.3 is the upper bound if desired. |
| Tailwind CSS | 4.3.5 + `@tailwindcss/postcss` 4.3.5 | Styling with custom dark theme | v4 is CSS-first: no `tailwind.config.js`. `postcss.config.mjs` with `plugins: { "@tailwindcss/postcss": {} }`, `globals.css` starts with `@import "tailwindcss";` and defines the palette in `@theme { --color-bg: #0d1117; --color-accent: #ecad0a; --color-primary: #209dd7; --color-secondary: #753991; }`. |
| Lightweight Charts | 5.3.0 | Main ticker chart, P&L line chart | Canvas, tiny (~45KB), built for financial time series. **v5 API changed**: `chart.addSeries(LineSeries, opts)` / `AreaSeries`, not `addLineSeries()`. Use `series.update({time, value})` for streaming ticks. Time must be strictly ascending UTC seconds; dedupe same-second SSE ticks. |
| Recharts | 3.11.1 | Portfolio heatmap via `<Treemap>` only | Lightweight Charts has no treemap. Recharts `Treemap` with a custom `content` renderer gives sized-by-weight, colored-by-P&L rectangles in ~40 lines. Supports React 19. SVG, which is fine for <=20 positions. |
| Zustand | 5.1.0 | Client store for live prices, sparkline history, portfolio, chat | One SSE connection feeding a store; components subscribe to slices so a 500ms tick doesn't re-render the whole page. Avoids Context re-render storms. |

**Chart choices (opinionated):**
- Main chart + P&L chart: Lightweight Charts 5.
- Watchlist sparklines: **do not instantiate 10+ Lightweight Charts**. Render each as a tiny hand-written SVG `<polyline>` (or one `<canvas>`) from the last ~120 points in the store. Cheaper and avoids chart-lifecycle bugs.
- Heatmap: Recharts `Treemap`. Alternative `d3-hierarchy` 3.1.3 + divs if Recharts bundle size/animation bothers you (set `isAnimationActive={false}` on Treemap since data updates every tick).
- Next.js specifics: all chart components must be `'use client'` and create the chart in `useEffect` (static prerender has no `window`). Call `chart.remove()` in cleanup (React strict mode double-mounts in dev).

### Supporting Libraries

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| clsx | 2.1.1 | Conditional classNames (flash-up/flash-down classes) | Price flash logic. |
| @types/react / @types/react-dom | 19.3.0 / 19.3.0 | Types | Always. |
| @types/node | ^22 (match Node major) | Types | Always; v26 types exist but don't match Node 22 runtime. |
| pytest-asyncio | 1.5.0 (lock has 1.3.0) | Async backend tests | Already configured `asyncio_mode = "auto"`. |
| httpx | 0.28.1 | Required by FastAPI `TestClient` | Add to `dev` extras (currently arrives transitively via litellm, but declare explicitly for tests). |

No data-fetching library (SWR/TanStack Query) needed: a few `fetch('/api/...')` calls wrapped in small typed helpers plus the Zustand store are enough. Fewer deps, fewer surprises in static export.

### Development Tools

| Tool | Version | Purpose | Notes |
|------|---------|---------|-------|
| Vitest | 5.1.1 | Frontend unit tests | Faster than Jest, ESM/TS-native, no Babel config with Next. **Requires Node `^22.12 || ^24 || >=26`.** |
| vite | 8.3.8 (install explicitly) | Vitest's transform engine | `@vitejs/plugin-react` 6.3.0 peers `vite ^8`; Vitest 5 allows 6.4-8. Use 8. |
| @vitejs/plugin-react | 6.3.0 | JSX transform in Vitest | Node `^20.19 || >=22.12`. |
| jsdom | 31.0.1 | DOM env | Safer than happy-dom 21 for Testing Library compat. |
| @testing-library/react | 16.3.3 | Component tests | Needs `@testing-library/dom` ^10 as an explicit peer. |
| @testing-library/dom | ^10 | Peer of RTL 16 | Must be installed manually. |
| @testing-library/jest-dom | 8.0.0 | Matchers | Import `@testing-library/jest-dom/vitest` in setup file. |
| @testing-library/user-event | 14.6.13 | Interaction | Trade bar, watchlist add/remove, chat input. |
| @vitest/coverage-v8 | 5.1.1 | Coverage | Must match Vitest version exactly. |
| @playwright/test | **1.65.0 (exact pin)** | E2E in `test/` | Pin to match Docker image tag `mcr.microsoft.com/playwright:v1.65.0-jammy`. npm latest is 1.65.1 but no matching image tag was seen; mismatched browser builds fail to launch. |
| ESLint + eslint-config-next | 10.15.0 / 16.4.6 | Lint | Optional; eslint-config-next peers `eslint >=9`. Do not block the roadmap on it. |
| ruff | 0.17.6 (lock 0.15.0) | Python lint | Existing config fine. |
| uv | 0.13.9 | Python env | Pin the Docker copy to the same minor. |

### Infrastructure

| Technology | Version | Purpose | Notes |
|------------|---------|---------|-------|
| Docker stage 1 | `node:22-slim` | Build static export | **Deviation from PLAN's "Node 20":** Next 16 itself runs on Node >=20.9, so Node 20 *builds* fine, but Vitest 5 / Playwright tooling want Node 22. Using 22 everywhere avoids a split. If strict PLAN adherence is wanted, keep `node:20-slim` for the build stage only (it works) and require Node 22 on dev machines. Use `npm ci` with a committed `package-lock.json`. |
| Docker stage 2 | `python:3.12-slim` | Runtime | `COPY --from=ghcr.io/astral-sh/uv:0.13.9 /uv /usr/local/bin/uv`; `uv sync --frozen --no-dev --no-install-project`; env `UV_COMPILE_BYTECODE=1`. Copy `frontend/out` to `/app/static`. CMD `uv run --no-sync uvicorn app.main:app --host 0.0.0.0 --port 8000`. |
| Playwright container | `mcr.microsoft.com/playwright:v1.65.0-jammy` | E2E runner in `test/docker-compose.test.yml` | App service with `LLM_MOCK=true`, healthcheck on `/api/health`, Playwright service `depends_on: condition: service_healthy`, `baseURL=http://app:8000`. Set `SIMULATOR_SEED` for determinism where tests assert prices. |
| SQLite DB path | `db/finally.db` | Persistence | Resolve path from env var (default `/app/db/finally.db` in container); create parent dir if missing. |

## Key Configuration

**`frontend/next.config.ts`**
```ts
import type { NextConfig } from "next";
const config: NextConfig = {
  output: "export",           // emits frontend/out
  images: { unoptimized: true }, // default loader unsupported in export
  trailingSlash: false,
};
export default config;
```
Unsupported with export (verified in docs): rewrites, redirects, headers, proxy, Server Actions, cookies, dynamic routes without `generateStaticParams`, default image loader. Single `app/page.tsx` + `layout.tsx` avoids all of it.

**Dev workflow gotcha:** because rewrites are unsupported with `output: 'export'`, `next dev` cannot proxy `/api` to FastAPI. Options: (a) primary: run `next build` and let FastAPI serve `out/` (same origin as prod, matches E2E); (b) for hot-reload, make the API base configurable via `NEXT_PUBLIC_API_BASE` and enable `CORSMiddleware` in FastAPI only when a `DEV_CORS=1` env var is set. Recommend (a) by default, (b) as optional.

**FastAPI static serving:** register all `/api/*` routers first (including `create_stream_router(price_cache)`), then `app.mount("/", StaticFiles(directory=static_dir, html=True), name="static")` last so it does not shadow the API. Guard with `if static_dir.exists()` so backend tests/dev run without a frontend build. Use a `lifespan` context manager (not deprecated `on_event`) to: init DB, create `PriceCache`, start `create_market_data_source`, seed it with the watchlist tickers from DB, start snapshot task, and on shutdown cancel the task and `await source.stop()`.

**SSE client:** `new EventSource("/api/stream/prices")` with `addEventListener("prices", ...)`; the server uses a named `prices` event, so `onmessage` will never fire. Map `readyState`/`onerror`/`onopen` to the green/yellow/red header dot.

**Vitest config:** `environment: "jsdom"`, `plugins: [react()]`, `setupFiles: ["./vitest.setup.ts"]`, `globals: true`, `css: false`. Mock `lightweight-charts` in unit tests (canvas does not run under jsdom); test flash-class logic and store reducers directly.

## Installation

```bash
# Backend (from backend/)
uv add litellm pydantic python-dotenv
uv add --optional dev httpx
uv lock --upgrade-package fastapi --upgrade-package uvicorn   # optional refresh

# Frontend (from frontend/)
npm install next@16.4.6 react@19.3.1 react-dom@19.3.1 lightweight-charts@5.3.0 recharts@3.11.1 zustand@5.1.0 clsx@2.1.1
npm install -D typescript@~5.9.3 @types/node@^22 @types/react@19.3.0 @types/react-dom@19.3.0 \
  tailwindcss@4.3.5 @tailwindcss/postcss@4.3.5 postcss \
  vitest@5.1.1 @vitest/coverage-v8@5.1.1 vite@^8 @vitejs/plugin-react@6.3.0 jsdom@31.0.1 \
  @testing-library/react@16.3.3 @testing-library/dom@^10 @testing-library/jest-dom@8.0.0 @testing-library/user-event@14.6.13

# E2E (from test/)
npm install -D --save-exact @playwright/test@1.65.0
```

## Alternatives Considered

| Recommended | Alternative | When to Use Alternative |
|-------------|-------------|-------------------------|
| stdlib `sqlite3` (sync, threadpool) | `aiosqlite` 0.22.1 | If you want every route `async def` and accept a thread-hop per query; no functional gain here. |
| Lightweight Charts 5 | Recharts for all charts | If you want one chart lib only; but SVG re-render at 2 Hz with growing series is heavier and less "terminal". |
| Recharts `Treemap` | `d3-hierarchy` + plain divs | If animation/bundle size matters or you need pixel-perfect tile styling. |
| Zustand | React Context / Redux Toolkit | Context re-renders everything per tick; RTK is overkill. |
| Vitest | Jest + next/jest | If the team must stay on Node 20 (Vitest 5 needs 22+); or pin Vitest 3/4 for Node 20. |
| `node:22-slim` build stage | `node:20-slim` (PLAN text) | If strict PLAN adherence required; Next 16 build works on 20.9+. |
| Hand-rolled SVG sparkline | Lightweight Charts per row | Never for 10+ rows. |

## What NOT to Use

| Avoid | Why | Use Instead |
|-------|-----|-------------|
| TypeScript 7.0.2 (npm `latest`) | typescript-eslint peers `<6.1.0`; ecosystem tooling lag | `typescript@~5.9.3` |
| Tailwind v3 patterns (`tailwind.config.js`, `@tailwind base;`, `tailwindcss` as PostCSS plugin) | v4 moved plugin to `@tailwindcss/postcss`, config to CSS `@theme` | v4 setup above |
| `chart.addLineSeries()` / `addAreaSeries()` | Removed in Lightweight Charts v5 | `chart.addSeries(LineSeries, ...)` |
| Next `rewrites()` / API routes / Server Actions / `next/image` default loader | Not supported with `output: 'export'` | Same-origin `fetch` to FastAPI; `images.unoptimized` |
| Sync `litellm.completion` inside `async def` route | Blocks event loop, freezes SSE | `acompletion` or plain `def` route |
| `app.mount("/", StaticFiles)` before routers | Shadows `/api/*` | Mount last |
| `@app.on_event("startup")` | Deprecated in FastAPI | `lifespan` |
| `EventSource.onmessage` for prices | Server sends named `prices` events | `addEventListener("prices", ...)` |
| SQLAlchemy / Alembic | Overkill for 6 tables, PLAN mandates lazy init and no migrations | Raw SQL schema string in `backend/app/db/` |
| socket.io / WebSockets | PLAN locks SSE | Native EventSource |
| Mismatched Playwright npm vs Docker image versions | Browser launch failures | Pin both to 1.65.0 |

## Stack Patterns by Variant

**If frontend dev needs hot reload:** run `next dev` on 3000 with `NEXT_PUBLIC_API_BASE=http://localhost:8000` and `DEV_CORS=1` on FastAPI. Otherwise rebuild the export.

**If Massive key is set:** no stack change; price cadence drops to 15s, so sparklines/flash simply update less often. Do not assume 500ms in frontend logic.

**If `LLM_MOCK=true`:** skip litellm import and return deterministic `ChatResponse` (e.g., keyword-triggered: "buy" -> a fixed trade, "add" -> a watchlist change) so E2E can assert inline trade confirmations.

## Version Compatibility

| Package A | Compatible With | Notes |
|-----------|-----------------|-------|
| next@16.4.6 | react/react-dom 19.3.1, Node >=20.9 | peer allows ^18.2 or ^19 |
| vitest@5.1.1 | Node ^22.12 / ^24 / >=26, vite 6.4-8, @types/node ^22 or >=24 | Node 20 NOT supported |
| @vitejs/plugin-react@6.3.0 | vite ^8 | Needs vite 8 explicitly |
| @testing-library/react@16.3.3 | @testing-library/dom ^10, React 18/19 | dom is a manual peer |
| @vitest/coverage-v8 | must equal vitest version | 5.1.1 |
| typescript@5.9.3 | typescript-eslint 8.74 (<6.1.0) | TS 7 breaks that peer range |
| litellm@1.110.2 | Python >=3.10,<3.16; pydantic >=2.11 | fine with 3.12 and pydantic 2.14 |
| @playwright/test@1.65.0 | `mcr.microsoft.com/playwright:v1.65.0-jammy` | exact match required |
| lightweight-charts@5.3.0 | any React (framework-agnostic) | v5 series API |

## Sources

- npm registry (`npm view`, 2026-11-23): next 16.4.6, react 19.3.1, tailwindcss 4.3.5, typescript dist-tags (latest 7.0.2; 5.9.3 and 6.0.3 available), lightweight-charts 5.3.0, recharts 3.11.1, vitest 5.1.1 (engines/peers), @vitejs/plugin-react 6.3.0 (peers), RTL 16.3.3, jest-dom 8.0.0, jsdom 31.0.1, zustand 5.1.0, @playwright/test 1.65.1 (HIGH)
- PyPI JSON API (2026-11-23): litellm 1.110.2 (+ requires_dist), pydantic 2.14.4, fastapi 0.165.0, uvicorn 0.54.0, aiosqlite 0.22.1, python-dotenv 1.2.4, httpx 0.28.1, pytest-asyncio 1.5.0, ruff 0.17.6, uv 0.13.9 (HIGH)
- https://nextjs.org/docs/app/guides/static-exports (lastUpdated 2026-08-09): export config and unsupported features (HIGH)
- MCR tag list `mcr.microsoft.com/v2/playwright/tags/list`: v1.65.0-jammy exists (HIGH)
- `.claude/skills/cerebras/SKILL.md`: required LiteLLM call pattern (HIGH, project-local)
- Lightweight Charts v5 API (`addSeries(LineSeries)`), Tailwind v4 CSS-first setup, Recharts Treemap custom content, Docker uv pattern: training knowledge, NOT re-verified against docs this session (MEDIUM; verify during first implementation task)

---
*Stack research for: AI trading workstation (FinAlly)*
*Researched: 2026-11-23*
