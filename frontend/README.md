# Frontend

The dashboard: React, TypeScript and Tailwind v4, built with Vite.

## Run it

Start the [backend](../backend/README.md) on port 8000, then:

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. Vite proxies `/api` to the backend.

## Pages

- **Today** (`#/`): what to sell and buy at the next open, plus your account,
  your holdings and the intraday scan.
- **Research** (`#/research`): the backtest against SPY.
- **Ticker** (`#/ticker/<SYMBOL>`): a chart with the channel and every past
  signal.

Shortcuts: `r` reload, `/` add a holding, `j`/`k` step through buys, `Esc` back.

## Where things are

- `src/components/`: the panels, one file each
- `src/hooks/`: routing, theme and other shared hooks
- `src/lib/`: API client, formatting, and order and trade logic
- `src/index.css`: colours, fonts and light/dark themes

## Good to know

- **Add next year's NYSE holidays to `src/lib/market.ts` each December.** The
  missing-run warning depends on them.
- **Recording a trade moves cash.** Sales and deletes wait 10 seconds, with
  Undo, before they're sent.
- **"No signal yet"** means the pipeline hasn't scanned that ticker, or that
  it's a typo.

## Check it

```bash
npm run build
npm run lint
```

Use `npm run build` to type-check. `tsc --noEmit` checks nothing here.
