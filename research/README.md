# Research experiments

Ideas tested against the Donchian system. **None was adopted**, and none is in
the app. This file records what was tried, so nothing needs re-running to know
the answer.

| # | Idea | Result |
|---|---|---|
| | **Long-only system (the baseline)** | **+164%**, Sharpe 0.63, max drawdown −28.5% |
| | **SPY buy & hold** | **+353%**, Sharpe 0.89, max drawdown −33.7% |
| 1 | Short after two sell signals | −45% |
| 2 | The same rules on SPY alone | −47% (long only: +53%) |
| 3 | Cover shorts on high volume, SPY | +36% at best (long only: +53%) |
| 4 | Cover shorts on high volume, stocks | +50% at best |
| 5 | Sell the weakest holding for a new breakout | +125% at best, by barely swapping |
| 6 | Stop buying when volatility is high | +98% |
| 7a | Skip breakouts whose level recently failed | +84% to +181%, noise |
| 7b | Fade failed breaks on NQ futures, intraday | +0.035R per trade, no edge |
| 8 | Three shorts on the Donchian levels | +47%, +140% and +126% with the longs |
| 9 | Four smaller checks on the backtest | See below |

## What they add up to

- **The long-only system is still the best tested, and it trails SPY.**
- **Shorting never helped.** All seven short rules lost. In 2016–2026, a stock
  that broke a low or failed at a high bounced about as often as it followed
  through. Moving opposite to the longs doesn't justify a short leg that loses
  money. A short worth testing needs a different entry, not just a different
  exit.
- **Filters remove the trades that pay.** The volatility filter (6) and the
  sweep veto (7a) block candidates more likely to become the few long runs the
  system earns from. Judge any new filter on the big winners it removes, not
  on its win rate.
- **Being fully invested isn't a problem to fix.** Breakouts skipped for lack
  of cash are about as good as the positions already held.
- **Chart-pattern strategies are look-ahead traps.** The first NQ run showed
  +25R, almost all of it a leak from future data (7b).

**The main caveat:** 2016–2026 was one long bull market with two sharp, fast
recoveries. A long, grinding bear market (2000–02, 2008) might favour shorts or
the volatility filter more, and this data can't test that.

## How they were run

Unless an experiment says otherwise:

- **Universe:** S&P 500 companies only while they were members, plus ETFs
  (`constituents:data/universes/sp500_constituents.csv,etfs`).
- **Period:** 2016-01-04 to 2026-08-11.
- **Signals:** buy on a close above the prior 55-day high, sell on a close
  crossing below the prior 20-day low. Decide on the close, fill at the next
  open.
- **Sizing:** 1% of equity risked per position ÷ 2×ATR, capped at 20% of
  equity, 20 slots, no margin. **All-in** means the whole account in one
  position.
- **Costs:** 5 bps commission + 5 bps slippage per side. Shorts also pay a
  0.5% a year borrow fee and any dividends owed.
- **Checked against the app:** each daily-bar script extends the app's
  backtest loop, and matched its equity curve to $0.00 with the new rule off.

The scripts for 1–6 were one-offs and aren't committed. Experiments 7 and 8 are
in `backend/research/`.

---

## 1. Short after two sell signals, cover on a buy signal

*2026-09-14*

**Rule.** Short after the second sell signal since the last buy. Cover on the
next buy signal, where the long side also re-enters. Longs and shorts share the
slots and the cash.

| Run | Total | Max DD | Sharpe | Shorts | Shorts won |
|---|---|---|---|---|---|
| Long only | **+164%** | −28.5% | 0.63 | — | — |
| **Long + short** | **−45%** | −54.9% | −0.23 | 118 | 20% |
| Shorts alone | −86% | −86.6% | −0.88 | 533 | 29% |
| Long + short, "two sells" = two closes in a row below the low | −45% | −56.0% | −0.22 | 105 | 15% |
| Shorts alone, two closes in a row | −90% | −90.7% | −1.02 | 542 | 27% |
| Long + short, with margin (up to 200%) | −70% | −73.8% | −0.21 | 154 | 21% |
| Shorts alone, no borrow fee | −80% | −80.6% | −0.64 | 532 | 29% |
| Shorts alone, cover at the 20-day high | −83% | −83.0% | −0.73 | 1,116 | 31% |
| Long + short, cover at the 20-day high | −23% | −37.0% | −0.04 | 126 | 22% |

**Finding.** Every variant lost. In the long + short run, the shorts lost in
every year, including 2020 and 2022. They also took cash from the longs, whose
profit fell from $163k to $26k. Covering sooner still lost, so the entry is a
problem, not only the slow cover.

## 2. The same rules on SPY alone

*2026-09-16*

| Run (all-in) | Total | Max DD | Sharpe | Time in market |
|---|---|---|---|---|
| SPY buy & hold | **+353%** | −33.7% | 0.89 | 100% |
| Long only | +53% | −25.0% | 0.49 | 57% |
| Long + short | −47% | −56.3% | −0.32 | 82% |
| Shorts alone | −66% | −65.8% | −0.76 | 25% |
| Long + short, two closes in a row | −46% | −55.0% | −0.30 | 86% |

At normal sizing only ~12% is invested, and the order is the same: +9.5% long
only, −10.7% long + short, −18.4% shorts alone. Earning 2% a year on idle cash
lifts all-in long only to +67%.

**Finding.** All 16 shorts lost, and the rule makes that likely. A short covers
above the 55-day high, so any cover within 55 days is above the entry price.
Long only makes money but is out of the market 43% of the time, and misses most
of SPY's gain.

## 3. Cover shorts on high volume: SPY

*2026-09-16*

**Rule.** Same entry, but cover when a close comes on volume above its 52-week
average. A new short then needs a fresh sell signal. SPY beats that average on
36.5% of days.

| Cover when (all-in) | Total | Max DD | Sharpe | Shorts | Won | Avg hold |
|---|---|---|---|---|---|---|
| No shorts | **+53%** | −25.0% | 0.49 | — | — | — |
| Buy signal (experiment 2) | −47% | −56.3% | −0.32 | 16 | 0% | 42 days |
| **Volume > avg, or buy** | **+36%** | −34.3% | 0.33 | 38 | 42% | 1.7 days |
| Volume > avg only | +23% | −34.3% | 0.24 | 38 | 42% | 2.8 days |
| Volume > 1.5× avg, or buy | +16% | −23.1% | 0.18 | 30 | 40% | 5.6 days |
| Volume > 1.5× avg only | −25% | −39.1% | −0.18 | 29 | 41% | 13 days |
| Volume > 2× avg, or buy | −18% | −39.8% | −0.08 | 25 | 28% | 14 days |
| Volume > 2× avg only | −67% | −70.1% | −0.67 | 20 | 40% | 62 days |

At normal sizing: +9.5% with no shorts, +6.7% volume or buy, +4.6% volume only.

**Finding.** No version beats long only. High volume helps mainly by closing
shorts almost at once, since breakdowns usually come on heavy volume. Broadly,
the longer shorts run, the worse the result. The rule couldn't fire in 2016,
because the average needs a year of history.

## 4. Cover shorts on high volume: S&P stocks

*2026-09-16*

| Cover when | Total | Max DD | Sharpe | Shorts | Won | Avg hold | Short P&L |
|---|---|---|---|---|---|---|---|
| No shorts | **+164%** | −28.5% | 0.63 | — | — | — | — |
| Buy signal (experiment 1) | −45% | −54.9% | −0.23 | 118 | 20% | 82 days | −$70.4k |
| **Volume > avg, or buy** | **+50%** | −31.7% | 0.31 | 272 | 46% | 5.6 days | −$17.6k |
| Volume > avg only | +8% | −41.1% | 0.13 | 261 | 46% | 12 days | −$33.8k |
| Volume > 1.5× avg, or buy | −1% | −38.3% | 0.08 | 227 | 40% | 11 days | −$47.3k |
| Volume > 1.5× avg only | −30% | −49.7% | −0.10 | 224 | 43% | 20 days | −$60.0k |
| Volume > 2× avg, or buy | −31% | −45.9% | −0.14 | 196 | 37% | 20 days | −$50.5k |
| Volume > 2× avg only | −20% | −55.8% | −0.02 | 196 | 46% | 36 days | −$61.6k |

Shorts alone: −97% (volume or buy), −96% (volume only), −86% (buy signal).

**Finding.** Shorts lost in every version, and crowding out the longs cost even
more: in the best version, long profit fell from $163k to $67k. **Costs aren't
the cause.** With no costs or borrow fee, shorts alone still lost 79% (profit
factor 0.84), and long + short reached only +73%.

## 5. Sell the weakest holding to fund a stronger breakout

*2026-09-16*

**Rule.** The system is ~97% invested and skips ~2,150 signals for lack of cash.
When a breakout can't be fully funded, sell the weakest holding to pay for it.
"Weakest" was measured three ways:

- **Momentum:** (close − 55-day high) ÷ ATR, the score that ranks breakouts
- **Nearest to exit:** (close − 20-day low) ÷ ATR
- **Worst return** so far

The breakout's momentum had to beat the holding's by a margin of 0, 0.5, 1 or
2 ATR.

**Without limits** it made 2,852–16,728 swaps and returned **−9% to −96%**,
because a stock signals every day it stays above its high.

**With limits** (first day of a breakout only, holdings kept 20+ trading days,
one swap a day):

| Version | Total | Max DD | Sharpe | Swaps |
|---|---|---|---|---|
| **No swaps** | **+164%** | −28.5% | **0.63** | 0 |
| Nearest to exit, margin 2 | +60% | −36.0% | 0.36 | 1,200 |
| Worst return, margin 1 | +52% | −42.9% | 0.33 | 1,237 |
| Momentum, margin 1 | +51% | −39.9% | 0.32 | 1,289 |
| Momentum, margin 1, holdings kept 60+ days | +125% | −26.5% | 0.55 | 164 |
| Momentum, margin 1, any breakout day | +61% | −39.0% | 0.35 | 1,237 |
| Momentum, margin 1, no daily limit | +32% | −44.3% | 0.24 | 1,260 |

Other combinations returned −3% to +39%. The best version also lost to no swaps
from 2017 (+38% vs +147%) and from 2018 (+32% vs +105%).

**Finding.** The stock bought was no better than the one sold. Over the next 20
trading days it did better about half the time, by −0.5% to +0.04% on average.
Swapping also cuts winners short, because a winner in a normal pullback looks
like the weakest holding: the win rate rose from 43% to 53% while the return
fell. The more a version protected holdings, the closer it got to no swaps.
Extra trading costs were only ~$10–15k, a minor part of the gap.

## 6. Stop buying when volatility is high

*2026-09-16*

**Rule.** Block new buys, but not exits, when any of these is true:

- **Market:** SPY's volatility is above 1.5× its normal.
- **Stock:** the stock's volatility is above 1.5× its normal.
- **Shock:** SPY or the stock moved more than 3× normal in one week. This
  blocks that week and the next three.

Volatility is the 13-week standard deviation of weekly log returns. "Normal" is
its median over the previous 5 years (at least 2). All settings were fixed
before seeing results, and a test with data cut at 2020-06-30 found no leak from
the future. Prices for 2010–2015 were fetched separately to give each ticker its
history. 162 of 710 tickers have no pre-2016 data, so their stock rule starts
after 2 years.

| Filter | Total | Max DD | Sharpe | Trades | 2020 | 2022 |
|---|---|---|---|---|---|---|
| **No filter** | **+164%** | −28.5% | **0.63** | 449 | +0.1% | −12.9% |
| Market only | +51% | −31.1% | 0.32 | 350 | −3.4% | −13.2% |
| Stock only | +89% | −27.5% | 0.45 | 427 | −0.3% | −15.3% |
| Shock only | +160% | −24.4% | 0.61 | 399 | +0.1% | −8.0% |
| **All three (the design)** | **+98%** | −29.6% | 0.47 | 334 | −9.5% | −8.8% |
| All three, only down weeks count as shocks | +61% | −32.5% | 0.36 | 346 | −7.0% | −11.3% |
| All three, "high" at 1.25× | +116% | −26.6% | 0.54 | 278 | +3.2% | −5.7% |
| All three, "high" at 2× | +105% | −29.7% | 0.50 | 370 | +0.1% | −15.4% |
| Also sell everything when SPY volatility is high | +99% | −24.3% | 0.50 | 342 | −13.9% | −4.5% |

By start date (total return, max drawdown, Sharpe):

| Start | No filter | All three | Shock only | Shock only, down weeks |
|---|---|---|---|---|
| 2016 | +164%, −28.5%, 0.63 | +98%, −29.6%, 0.47 | +160%, −24.4%, 0.61 | +129%, −31.8%, 0.54 |
| 2017 | +147%, −28.5%, 0.63 | +74%, −28.3%, 0.42 | +119%, −23.4%, 0.57 | +133%, −28.4%, 0.59 |
| 2018 | +105%, −28.5%, 0.56 | +25%, −27.8%, 0.23 | +81%, −24.2%, 0.49 | +120%, −25.1%, 0.61 |

**Finding.** The filter blocks the *better* trades: the 162 it would have
blocked averaged **+3.0%**, against **+1.7%** for the other 287.

- **It blocks recoveries.** Volatility stays high for months after a crash,
  which is when breakouts run furthest. The market rule blocks 26% of days.
- **It can't cut exposure in a crash,** because the book stays ~97% invested.
  Even selling everything improved the drawdown by only 4 points, for 65 points
  of return.
- **The settings look like noise.** 1.25× and 2× both beat 1.5×, and counting
  only down weeks helped from some start dates and hurt from others.
- **Shock only came closest.** It cut the drawdown by 4–5 points from every
  start, but cost 4, 28 and 23 points of return. That's a trade-off, not an
  improvement.

## 7. Liquidity-sweep reversal: fading the break that fails

*`backend/research/sweep/` · from 2026-09-17*

**Idea.** Stops cluster just past obvious levels. Price pushes through to
trigger them, then reverses. So wait for a level to break and close back inside,
confirm with a market structure shift, and enter on the pullback into the price
gap (fair value gap) that shift left. The stop goes past the sweep's wick and
the target is the next level.

It's the opposite bet to Donchian at the same price: Donchian buys a close above
the 55-day high, while this fades a push above it that closes back below. It
also has its own stop and target, so it avoids the cover problem from
experiment 2.

### 7a. As a filter on the daily system

No shorting. **Skip** drops a breakout if its level was swept and rejected in
the last N bars. **Exit** sells a holding on the bar that does it.

| Variant | Total | Max DD | Sharpe | Trades | Win | Profit factor |
|---|---|---|---|---|---|---|
| **Baseline** | **+164%** | −28.5% | **0.63** | 449 | 43.0% | 1.51 |
| Skip, 1 bar (parity check) | +164% | −28.5% | 0.63 | 449 | 43.0% | 1.51 |
| Skip, 2 bars | +161% | −27.9% | 0.60 | 432 | 43.5% | 1.48 |
| Skip, 3 bars | +125% | −32.3% | 0.53 | 410 | 43.2% | 1.32 |
| Skip, 5 bars | +145% | −29.3% | 0.57 | 430 | 42.1% | 1.35 |
| Skip, 10 bars | **+181%** | −29.2% | 0.66 | 408 | 42.4% | 1.44 |
| Skip, 20 bars | +84% | −33.6% | 0.43 | 405 | 43.2% | 1.28 |
| Exit on the sweep | +125% | −30.4% | 0.55 | 2,306 | 58.4% | 1.21 |

A 1-bar window can't block anything, so it must match the baseline, and it does.

The baseline's own trades, split by whether the level was swept beforehand
(p from a permutation test on the means):

| Window | Swept: trades, mean, median, win | Clean: trades, mean, median, win | p |
|---|---|---|---|
| 3 | 105, +1.18%, −0.77%, 46.7% | 344, +2.19%, −1.90%, 41.9% | — |
| 5 | 162, +1.44%, −1.08%, 45.7% | 287, +2.24%, −1.91%, 41.5% | 0.64 |
| 10 | 254, +1.51%, −1.49%, 43.7% | 195, +2.53%, −1.75%, 42.1% | 0.54 |
| 20 | 317, +1.41%, −1.40%, 42.9% | 132, +3.27%, −2.45%, 43.2% | — |

**Finding.** Swept breakouts did earn less on average at every window, but the
gap is **indistinguishable from noise** and comes entirely from a few big
winners. **Don't read the +181% as a result:** the effect changes sign between
windows, so picking 10 bars would be curve-fitting. Exiting on the sweep raised
the win rate to 58% and still cut the return, because it sells winners early.

### 7b. Intraday on NQ futures

*2026-09-24 · `python -m research.sweep.futures_eval --symbols NQ`*

**Setup.** Databento one-minute NQ bars (`GLBX.MDP3`, 2022-01-02 to 2026-08-31),
resampled to 5 minutes and up. All 18 quarterly rolls were back-adjusted using
both contracts' prices at the same minute. Costs are $1.25 plus one tick ($5)
per side per contract. Each trade risks 1% of equity, with fractional contracts
standing in for Micro NQ.

| Run | Trades | Win | Mean R | Total R | Profit factor | Max DD (R) | Return | Max DD |
|---|---|---|---|---|---|---|---|---|
| **Default (4-hour trend filter on)** | 147 | 26.5% | **+0.035** | +5.1 | 1.05 | −22.5 | +2.6% | −20.7% |
| No trend filter | 283 | 23.3% | −0.105 | −29.8 | 0.87 | −37.9 | −28.5% | −33.5% |
| Default, zero costs | 147 | 26.5% | +0.061 | +9.0 | 1.09 | −20.9 | +6.7% | −19.4% |
| Default, double costs | 147 | 26.5% | +0.008 | +1.2 | 1.01 | −24.2 | −1.4% | −22.0% |
| Longs only | 61 | 31.1% | +0.247 | +15.1 | 1.36 | −7.2 | | |
| Shorts only | 86 | 23.3% | −0.116 | −10.0 | 0.85 | −21.6 | | |

By year, 2022–2026: +7.2R, −10.1R, −12.5R, +15.1R, +5.4R.

**Finding.** No measurable edge: the 95% interval on mean R is
**[−0.258, +0.347]**. Only the trend filter clearly helps. The shorts lost, and
the longs' gain is within noise while NQ roughly doubled.

Where setups drop out: 4,536 sweeps → 2,204 against the trend → 1,789 with no
structure shift → 282 with no gap (70), under 1.5R (149) or no target (63) →
253 setups → 147 filled (73 skipped with a position already open, 33 expired).

**A look-ahead bug came first.** The first run showed +0.163R per trade and
+25R. Orders could go live before the structure shift that was meant to confirm
them, which happened in 25% of setups. It surfaced because loosening the
confirmation window from 12 to 48 bars raised the result to +248R, which made
no sense. Setups now go live at the close of the bar after the shift. Two
lessons:

- **Cutting the data at random points misses short leaks.** The test now cuts at
  each setup's own go-live time
  (`test_every_setup_is_reproducible_from_the_data_at_its_go_live`).
- **Check both directions.** The leak was a setup the full run had and the cut
  data lacked. The old test checked only the reverse.

The fix was also checked on real data: 14 setups across the period, each rebuilt
exactly from only the bars available at the time.

**One positive region, still only a hypothesis.** A wider `sweep_window` stays
positive after the fix:

| `sweep_window` (5-min bars) | Trades | Win | Mean R | Total R | Max DD | 95% interval |
|---|---|---|---|---|---|---|
| 12 (default) | 147 | 26.5% | +0.035 | +5.1 | −20.7% | [−0.26, +0.35] |
| **24** | 325 | 23.7% | **+0.276** | +89.6 | −34.0% | [−0.11, +0.77] |
| 48 | 431 | 23.0% | +0.229 | +98.6 | −32.0% | [−0.11, +0.64] |
| 96 | 459 | 22.2% | +0.190 | +87.2 | −36.1% | — |

- The interval still includes zero, after trying about 35 settings.
- At 24, two volatile years carry it: 2022 +56.9R, 2023 −11.5R, 2024 −24.6R,
  2025 +69.8R, 2026 −1.0R.
- Drawdowns are about a third of the account, with losing runs of 30–40R.

The other settings stay between about −6R and +14R, except `pivot_lookback`,
which spikes: +5R at 3, −25R at 2, −11R at 8.

**Next test, fixed in advance:** run ES, which is untouched data, with
**`sweep_window = 24` and everything else at default**. If it fails there, the NQ
result was noise. The ES download stopped after 2022 on a Databento billing
limit, and finishing it costs roughly $8.

**Fill rules in this simulator:**

- A limit order fills only if price trades *through* it, not on a touch.
- If one bar reaches both stop and target, it counts as the stop.
- On the bar an entry fills, the stop can trigger but the target can't.
- Gaps fill at the open.
- Sharpe uses daily equity.

## 8. Three shorts built on the Donchian levels

*2026-09-25 · `backend/research/donchian_shorts/` ·
`python -m research.donchian_shorts.evaluate`*

- **S1, breakdown.** Short a close crossing below the 20-day low, if there was
  no new 55-day high in the last 20 sessions. The stop is the 55-day high,
  trailing down. No target.
- **S2, fakeout (Turtle Soup).** Price trades above the 55-day high, then closes
  back below that line within 3 days. Stop 1¢ above the peak, target the 20-day
  low.
- **S3, pullback.** After a breakdown, at least 3 ATR below the 55-day high,
  price rallies on lighter volume to within ¼ ATR of the broken line. Short a
  bearish engulfing or shooting-star candle that closes below it. Stop 1¢ above
  the rally, target the low it started from.

Interpretation choices are listed in `rules.py`.

**Method.** Each short risks 1% on its actual stop and sets aside its full value
as collateral. Stops and targets are checked intraday, including on the entry
day, and the stop wins if a bar reaches both. Longs are funded first.

| Run | Total | Max DD | Sharpe | Shorts | Shorts won | Short P&L | Long P&L |
|---|---|---|---|---|---|---|---|
| **Long only** | **+164%** | −28.5% | **0.63** | — | — | — | $163k |
| SPY buy & hold | +355% | −33.7% | 0.89 | | | | |
| S1 alone | −70% | −69.9% | −0.72 | 698 | 27% | −$70k | — |
| S1 with the longs | +47% | −35.5% | 0.32 | 136 | 22% | −$46k | $92k |
| S1, separate 50/50 accounts | +47% | **−23.0%** | 0.36 | | | | |
| S2 alone | −97% | −97.1% | −1.75 | 5,009 | 6% | −$97k | — |
| S2 with the longs | +140% | −32.4% | 0.58 | 85 | 27% | +$1k | $139k |
| S2, separate 50/50 accounts | +33% | −30.3% | 0.26 | | | | |
| S3 alone | −88% | −88.3% | −2.03 | 2,448 | 38% | −$88k | — |
| S3 with the longs | +126% | −31.8% | 0.54 | 116 | 30% | −$21k | $147k |
| S3, separate 50/50 accounts | +38% | −27.4% | 0.29 | | | | |

Changing each judgement call, one at a time:

| Rule | What was varied | Alone | With the longs |
|---|---|---|---|
| S1 | Sessions since a 55-day high: no filter, 10, 20, 40 | −68% to −76% | +12% to +61% |
| S2 | Days to fail: same day, 1, 3, 5. Stop 1¢, ¼ or ½ ATR above the peak | −88% to −99% | +101% to +159% |
| S3 | 2, 3 or 5 ATR below the high. Touch within 0.1, ¼ or 0.5 ATR. Volume filter on or off | −80% to −96% | +96% to +163% |

**Finding.** None works, alone or alongside the longs.

- **All three lost on their own in every variant.** S2 and S3 also lost in
  every single year.
- **None of the 16 combined variants beat long only.** The best made +163% and
  +159%, against +164%.
- **S1 isn't a real hedge.** It made money in the two years Donchian lost (+5% in
  2018, +10% in 2022), then lost 20–33% in most of the strong years. In separate
  accounts it cut the drawdown to −23%, for 117 points of return and almost half
  the Sharpe. S1 and S2's monthly correlations with Donchian (−0.55 and −0.61)
  are what any short book shows in a rising market.
- **S2's stop is too close.** 61% of its shorts were stopped out the same day,
  because breakouts that fail tend to retest the high. The median trade lost
  1.35R. The −27R average is misleading: some entries land so close to the stop
  that a tiny risk turns into a huge multiple.

## 9. Four smaller checks on the backtest

SPY buy & hold is +353% here too. The announcement test used an older membership
file, so its long-only baseline is **+177%**, not +164%.

- **Trading S&P announcements: worse.** Buying additions and selling removals
  at the open after S&P announced them cut the return from 177% to **141%**.
  139 of 208 additions found no cash, and the 30 it bought lost 0.51% on
  average.
- **The 2016 S&P list: 202%, against 863% on today's list.** The worst drawdown
  went from −32% to −52%. Today's list flatters the result because it only holds
  companies that made it.
- **Trading costs: they take most of the return.** On commodities and ETFs, the
  total return was 167% at no cost, 148% at 5 bps per side, 86% at 25 bps and
  29% at 50 bps.
- **Buying during the session: no real edge.** Of 52,087 breakouts, 77% crossed
  the level during the day, and buying those early beat the next open by only
  0.04% on average, less than costs. The other 23% gapped over it at the open,
  where buying early gained 0.96%, but seeing a gap takes no intraday scan. That
  is why the intraday panel is for information only.
