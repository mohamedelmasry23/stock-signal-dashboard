# Stock Signal Dashboard

A dashboard for a Donchian channel breakout strategy on the S&P 500 and
commodity ETFs, plus a backtester that checks whether the strategy actually
works.

![Python](https://img.shields.io/badge/python-3.12+-blue)
![FastAPI](https://img.shields.io/badge/FastAPI-backend-009688)
![React](https://img.shields.io/badge/React-19-61dafb)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178c6)
![Tests](https://img.shields.io/badge/tests-375%20passing-brightgreen)

https://github.com/user-attachments/assets/b4027a25-f73b-4373-b18b-645face11125

![Dashboard, with example holdings](docs/screenshots/dashboard.png)

## Run it

You need Python 3.12+ and Node 20.19+. Use two terminals:

```bash
cd backend
pip3 install -r requirements.txt
python3 -m uvicorn app.main:app --port 8000
```

```bash
cd frontend
npm install
npm run dev
```

Then open http://localhost:5173.

The repo includes a copy of the live dashboard's data: real signals and
backtests, with no holdings. That means it works straight away, with no
internet or API keys. To refresh the signals to today (takes about three
minutes and needs internet), run `python3 -m app.pipeline` from `backend/`.

## What it does

- **Scans every weekday after the US close.** It checks about 520 tickers
  for 55-day breakouts (buy) and 20-day breakdowns (sell).
- **Shows what to act on.** You see sell signals on your holdings, the 10
  strongest new breakouts, and a position size for each one that risks 1% of
  your account.
- **Keeps the record straight.** Recording a buy or a sale moves your cash,
  and both can be undone for a few seconds.
- **Charts any ticker.** Each chart shows the ticker's channel and every
  past signal.
- **Watches during market hours.** `python3 -m app.watch` lists what's
  trading above its 55-day high right now. Outside US market hours that
  panel stays empty.

![Ticker detail](docs/screenshots/ticker.png)

## Does it work?

Backtested over 2016–2026 with trading costs, trading each company only
while it was actually in the S&P 500:

| | Strategy | SPY buy & hold |
|---|---|---|
| Total return | 145% | 316% |
| Max drawdown | −28.5% | −33.7% |
| Sharpe | 0.57 | 0.82 |

**No, it doesn't beat buying and holding SPY.** The backtester exists to
find that out, not to hide it.

- **Survivorship bias is most of the naive result.** Running the same
  strategy on today's S&P list gives 768%, because that list lets the
  backtest buy future winners before they joined the index.
- **The strategy loses more than it plans to.** It sizes each trade to lose
  1% at most, but 25% of its losing trades lost more than that.

![Backtest](docs/screenshots/backtest.png)

[research/README.md](research/README.md) records every attempt to improve
the strategy, including short selling, volatility filters and rotation.
None of them beat it.

## Tests

```bash
cd backend && pip3 install -r requirements-dev.txt && python3 -m pytest tests/ -q
```

The suite has 375 tests and needs no network.

## More

- [backend/README.md](backend/README.md) covers the strategy, backtesting,
  scheduling and the API.
- [frontend/README.md](frontend/README.md) covers the dashboard's code.
- **Data:** prices come from Yahoo Finance. Historical S&P 500 membership was
  compiled from [fja05680/sp500](https://github.com/fja05680/sp500) and
  Wikipedia's change log.

This is not investment advice. The code is under the [MIT](LICENSE) license.
