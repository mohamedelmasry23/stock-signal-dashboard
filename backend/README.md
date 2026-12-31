# Backend

FastAPI + SQLite API, the daily signal pipeline, and the backtester.

## Run it

```bash
cd backend
pip3 install -r requirements.txt
python3 -m uvicorn app.main:app --reload --port 8000
```

The first start creates `data/real.db` from the shipped snapshot: real signals
and backtests, no holdings. Every endpoint can be tried at
http://localhost:8000/docs.

| Command | What it does |
|---|---|
| `python3 -m app.pipeline` | Refresh signals to the latest close (about 3 minutes) |
| `python3 -m app.watch` | List tickers above their 55-day high now (US market hours only) |
| `python3 -m app.backtest` | Run a backtest |
| `python3 -m app.paper` | Update the paper-trading ledger |
| `DEMO_MODE=true python3 -m app.seed_demo` | Create `data/demo.db` with fake data, no network |

To serve the demo data, start the API with `DEMO_MODE=true` too.

## The strategy

- **Buy** when the close is above the prior 55-day high.
- **Sell** when the close is below the prior 20-day low.
- **Size** each position as `(risk % × equity) / (2 × ATR)`, risking 1% by
  default.
- **Rank** buys by how many ATRs the close is above the breakout level.

Signals use completed daily closes only. Live quotes change a holding's value
and the suggested sizes, never the signals.

Equity is your holdings' value plus cash, unless you set `equity_override`.
With neither, it falls back to a $100k placeholder.

**Holding gold bullion?** Add it as `GC=F` with troy ounces as the amount, not
as `GLD`, whose shares are each a fraction of an ounce.

## Backtesting

This is the run behind the dashboard's headline:

```bash
python3 -m app.backtest --universe constituents:data/universes/sp500_constituents.csv,etfs \
  --start 2016-01-01 --both-variants --save
```

`--save` shows the result on the dashboard. `--offline` uses only cached
prices. `--help` lists the rest.

Results from 2016-01-04 to 2026-12-11, after trading costs:

| | Strategy | + 2×ATR stop | Today's S&P list | SPY |
|---|---|---|---|---|
| Total return | **145%** | 181% | 768% | 316% |
| Max drawdown | **−28.5%** | −39.1% | −31.8% | −33.7% |
| Sharpe | **0.57** | 0.57 | 1.01 | 0.82 |
| Trades | 467 | 603 | 441 | — |

- **It doesn't beat buying and holding SPY.** The 768% comes from
  survivorship bias: today's list only holds companies that made it.
- **145% is still optimistic.** 87 of the 707 companies have no Yahoo price
  data, and those are disproportionately the failures.
- **A stop doesn't fix it.** It returns more, but with a deeper drawdown and
  the same Sharpe.

How it stays honest:

- Signals are read on one bar and filled at the next open, and a test fails if
  future data leaks in.
- Companies are tradeable only while they were in the index. Membership comes
  from `data/universes/sources/`, converted by
  `python3 -m app.backtest.sp500_constituents`.
- Prices include dividends, for the strategy and for SPY.
- `GC=F` is never traded, because its contract rolls look like price moves.

One known gap: in the older `sp500_events.csv` universe, Dow Chemical and the
old DuPont share the ticker `DD`, so they can't be told apart.

Ideas that were tested and rejected are in
[research/README.md](../research/README.md).

## Schedule it

Run `scripts/daily_pipeline.sh` on weekdays, 30–60 minutes after the US close.
It logs one line per run to `pipeline.log`: `ok`, `WARNING` or `ERROR`.

**macOS:** copy `scripts/com.stock-tracker.pipeline.plist.example` to
`~/Library/LaunchAgents/`, fill in the paths, then `launchctl load` it.

- Use launchd, not cron, which skips jobs while the Mac is asleep.
- Keep the project out of Desktop, Documents and Downloads. macOS blocks
  scheduled jobs from reading them.
- Keep the plist's `NumberOfFiles` setting. Without it, about half the tickers
  fail with "unable to open database file".

**Linux:** use cron, with the time in the server's timezone:
`30 21 * * 1-5 /path/to/backend/scripts/daily_pipeline.sh`

## Configuration

Set these as environment variables. The defaults suit localhost only.

| Variable | Default | Purpose |
|---|---|---|
| `DEMO_MODE` | `false` | Use `demo.db` instead of `real.db` |
| `DATABASE_URL` | `sqlite:///data/<db>` | Use another database |
| `ALLOWED_ORIGINS` | the local Vite server | Comma-separated CORS allowlist |
| `API_KEY` | unset | Require a matching `X-API-Key` header on writes |
| `READ_ONLY` | `false` | Block all writes |

**Writes are open unless you set `API_KEY` or `READ_ONLY`.** For a public demo
use `READ_ONLY`: a key shipped in a browser bundle isn't secret.

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Liveness check |
| GET | `/api/status` | When signals were last computed |
| GET | `/api/holdings` | Holdings with their signals (`?live=true` for current prices) |
| POST | `/api/holdings` | Add a holding |
| PATCH | `/api/holdings/{ticker}` | Change the amount |
| DELETE | `/api/holdings/{ticker}` | Remove a holding (`?refund=true` returns its cost to cash) |
| POST | `/api/holdings/{ticker}/sell` | Record a sale |
| GET | `/api/entry-candidates` | The strongest new breakouts |
| GET | `/api/watch` | The latest intraday scan |
| GET | `/api/account` | Equity, cash and risk (`?live=true` for current prices) |
| PATCH | `/api/account` | Change cash, risk or the equity override |
| GET | `/api/universe` | Every scanned ticker |
| GET | `/api/ticker/{ticker}` | Chart data and past signals |
| GET | `/api/backtest` | Saved backtest results |

## Good to know

- **Timestamps:** stored as naive UTC and sent with `+00:00`. Keep the offset,
  or browsers read them as local time.
- **Schema changes:** new nullable columns are added at startup. Anything else
  needs a real migration.

## Tests

```bash
pip3 install -r requirements-dev.txt
python3 -m pytest tests/ -q
```

No network needed, and the tests never touch `real.db`.
