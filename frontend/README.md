# Stock Signal Dashboard — Frontend

React + TypeScript + Tailwind v4 dashboard for the signal API in
`../backend`. Read-only view of your holdings' exit signals plus the
strongest entry candidates, with add/remove/edit for holdings.

## Run

The frontend needs the API running alongside it — two terminals:

```bash
cd backend && uvicorn app.main:app --reload --port 8000
```

```bash
cd frontend && npm install && npm run dev
```

Then open `http://localhost:5173`.

Vite proxies `/api` to `localhost:8000` (see `vite.config.ts`), so the
browser only ever talks to one origin in dev and CORS never comes into
play. If the API isn't running, the dashboard says so explicitly rather
than rendering an empty shell.

To point at the demo database instead, start the backend with
`DEMO_MODE=true` — the header picks up the flag from `/api/status` and
shows a "Demo data" badge.

## Layout

Three hash routes: `#/` (Today), `#/research`, `#/ticker/<SYMBOL>`.

**Today** is built around one decision: what to sell and buy at the next open.

- **Header** — page tabs, which close the signals describe, when the pipeline
  ran, and how many tickers it reached (`517/517 scanned`; red below 95%).
  A "No Dec 10 run yet" badge appears only when a trading session is missing,
  judged by the NYSE calendar in `src/lib/market.ts` — append next year's
  holidays there each December.
- **Heading** — the verdict for the close ("Dec 9 close: no exits, 7
  breakouts"), with the greeting as a quiet line above it.
- **Account** — one line: equity, cash, risk per position. Edit opens the
  inputs; changes save on Enter or Save (never on blur), a risk above 5% asks
  twice, and each save can be undone for a few seconds.
- **Orders for the next open** — sells (amount, value, the close vs. the exit
  level), or an explicit "No sells" line; then buys as a sortable table with
  size, unit and cost, checked against cash.
- **Recording trades moves cash.** "Record buy" pre-fills the suggested amount
  and the last close, and pays from cash when cash covers it (one request,
  `paid_from_cash`). "Record sale" credits amount × fill price to cash
  (`POST /api/holdings/{ticker}/sell`); selling less than the whole position
  keeps the rest held; with cash not set, the proceeds stay out of cash
  unless ticked. "Remove (recorded by mistake)", behind a holding's amount
  Edit, deletes a holding that was never really bought and gives back any
  cash its buy paid
  (`DELETE ...?refund=true`). A recorded buy can be undone the same way from
  its toast. On a night with no breakouts, the add form's "I just bought it"
  option records a buy paid from cash. Cash shows "not set" until someone
  enters it. Sales and deletes wait 10 seconds with Undo
  (paused while hovered) before they're sent; re-adding the ticker in that
  window cancels them.
- **Holdings** — amount (shares or oz), value, today's move, distance above
  the exit. Live is per row (green dot), because GC=F trades overnight.
- **Intraday** — the live scan during market hours; after the close it
  collapses to one line.

**Research** holds the backtest: neutral numbers with the gap to SPY in
points, a log-scale equity chart, and the survivorship comparison lines
behind a toggle.

Each panel loads and fails on its own. Explanations live behind (i) buttons
that work by tap and keyboard. Keys: `r` reload, `/` add a holding, `j`/`k`
step through buys, `Esc` back (to the same place on the page); the footer can
turn them off. Tickers are real links, so Cmd-click opens a chart in a new tab.
The add-holding field suggests symbols from the scan list and asks before
adding one that isn't on it.

## Theming

`src/index.css` holds the design tokens. Light values are on `:root`,
dark on `.dark`, and `@custom-variant dark (&:is(.dark *))` points
Tailwind's `dark:` variant at that class — Tailwind v4 otherwise
defaults `dark:` to `prefers-color-scheme`, which would ignore the
toggle. `useTheme` persists the choice to localStorage and falls back to
the system preference on first load.

Two notes on the token block, since it differs slightly from a stock
shadcn setup:

- Font tokens are registered under `--font-*` inside `@theme inline`,
  not `--color-*`. Registered as colours they'd generate a meaningless
  `text-font-mono` utility and no `font-mono` at all.
- `--radius-sm/md/lg` are derived from `--radius` so the `rounded-*`
  utilities resolve; `--color-radius` wouldn't produce them.

## Notes

- Timestamps from the API carry an explicit `+00:00` offset. That's
  load-bearing — see the "Timestamps" section in `../backend/README.md`
  for why, and don't strip it.
- Staleness is judged against the trading calendar (`src/lib/market.ts`),
  not a flat 24h, so weekends and holidays don't raise it.
- A holding added for a ticker the pipeline hasn't scanned yet renders
  with a "No signal yet" note rather than blank cells. Note the backend
  doesn't validate that a ticker actually exists, so a typo lands here
  too and stays until you remove it.
