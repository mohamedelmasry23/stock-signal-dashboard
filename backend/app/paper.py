"""
Paper-trades the Donchian strategy forward, in a ledger file. No broker.

    python3 -m app.paper                        # update data/paper_ledger.json
    python3 -m app.paper --ledger path/to.json  # somewhere else
    python3 -m app.paper --start-cash 50000     # only used when creating the ledger

Each run catches the ledger up to the last completed session. For every
session since the previous run, it repeats the backtest engine's bar step,
one bar at a time:

  1. Fill: last session's decisions fill at this session's real open.
     Exits first, so their proceeds fund the entries. Then entries in rank
     order, sized exactly as the engine sizes them: suggested_shares() on
     the decision bar's equity, capped at max_position_fraction and at
     cash, priced at open x (1 + costs).
  2. Mark: value the account at this session's close.
  3. Decide: exits for held tickers, and every ranked entry signal, kept
     for the next session's open.

Signals come from compute_signal_frame() after drop_in_progress_bar(), the
same as every other consumer. Sizing caps and costs are read from
BacktestConfig's defaults.

It reads nothing from the local database and needs no account anywhere,
so it runs on a cloud schedule with the Mac shut (see
scripts/paper-trade.workflow.yml). A missed night costs nothing: the next
run catches up, deciding and filling each session in order. Running twice
on the same data does nothing the second time.

## Where it differs from the backtest

  * Raw prices, not dividend-adjusted: fills are at the price you could
    have traded at. Dividends are not credited, so the ledger slightly
    understates total return against the adjusted backtest.
  * The universe is the S&P list as of each run, not the point-in-time
    constituents file. Going forward, those are the same thing.
  * No stale-position sweep. A held ticker that stops printing is
    carried at its last close and reported.
"""

import argparse
import json
import math
import os
import sys
import tempfile
import time
from datetime import date, datetime
from pathlib import Path
from typing import Callable, Dict, List, Optional

import pandas as pd

from .account import suggested_shares
from .backtest.config import BacktestConfig
from .config import DATA_DIR, DEMO_MODE
from .pipeline import (
    CHUNK_SIZE,
    PAUSE_BETWEEN_CHUNKS_SEC,
    RETRY_PAUSE_SEC,
    configure_yfinance_cache,
    drop_in_progress_bar,
    fetch_ohlc_batch,
    get_commodity_tickers,
    get_extra_equity_tickers,
    get_sp500_tickers,
    market_now_et,
)
from .signals import compute_signal_frame

# The headline backtest's settings, from its own defaults, so the ledger
# and the backtest can't drift apart.
_BT = BacktestConfig(start=date(2000, 1, 1), end=date(2000, 1, 2))
RISK_FRACTION = _BT.risk_fraction
MAX_POSITIONS = _BT.max_positions
MAX_POSITION_FRACTION = _BT.max_position_fraction
MIN_NOTIONAL = _BT.min_notional
COST_RATE = _BT.total_cost_rate
START_CASH = _BT.initial_equity

DEFAULT_LEDGER = DATA_DIR / "paper_ledger.json"

# A date counts as a session only when at least this share of the fetched
# tickers printed a bar on it. Keeps a futures-only holiday bar (GC=F
# trades some days the stock market doesn't) from becoming a session.
SESSION_COVERAGE = 0.5

# The newest session is only processed once this share of tickers has a
# bar for it. Processing is permanent — a ticker missing tonight would
# never get that session's decision — so a patchy Yahoo night defers the
# session to the next run instead.
NEWEST_SESSION_COVERAGE = 0.9


class Refused(RuntimeError):
    """A reason not to update tonight. Printed, exit code 1."""


# --- the ledger file --------------------------------------------------------

def new_ledger(start_cash: float) -> dict:
    return {
        "version": 1,
        "start_cash": start_cash,
        "cash": start_cash,
        "last_session": None,
        "last_run": None,
        "positions": {},   # ticker -> {qty, entry_price, entry_date}
        "pending": None,   # {decided, equity, sells: [ticker], buys: [{ticker, rank, stop_distance}]}
        "trades": [],      # closed round trips
        "equity": [],      # [[session, equity], ...]
    }


def load_ledger(path: Path, start_cash: float = START_CASH) -> dict:
    if not path.exists():
        return new_ledger(start_cash)
    return json.loads(path.read_text())


def save_ledger(path: Path, ledger: dict) -> None:
    """Write to a temp file and rename, so a crash mid-write can't leave
    half a ledger."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".paper_ledger.")
    with os.fdopen(fd, "w") as f:
        json.dump(ledger, f, indent=2)
        f.write("\n")
    os.replace(tmp, path)


# --- prices and signals -----------------------------------------------------

def signal_frames(frames: Dict[str, pd.DataFrame], now_et: datetime) -> Dict[str, pd.DataFrame]:
    """Each ticker's signal frame over completed sessions, indexed by date."""
    out = {}
    for ticker, df in frames.items():
        try:
            df = drop_in_progress_bar(df, now_et)
            if df is None or df.empty:
                continue
            sf = compute_signal_frame(df)
            # Same formula as /api/entry-candidates and the backtest's Rank.
            sf["Rank"] = (sf["Close"] - sf["DonchianHigh_N"]) / sf["ATR"]
            sf.index = [ts.date() if hasattr(ts, "date") else ts for ts in sf.index]
            out[ticker] = sf
        except Exception as e:
            print(f"[paper] WARNING: signal calc failed for {ticker} ({e})")
    return out


def value(sf: Optional[pd.DataFrame], day: date, column: str) -> float:
    if sf is None or day not in sf.index:
        return math.nan
    v = sf.at[day, column]
    return float(v) if pd.notna(v) else math.nan


def last_close(sf: Optional[pd.DataFrame], day: date) -> float:
    if sf is None:
        return math.nan
    closes = sf.loc[[d for d in sf.index if d <= day], "Close"].dropna()
    return float(closes.iloc[-1]) if len(closes) else math.nan


def sessions(sfs: Dict[str, pd.DataFrame], after: Optional[date]) -> List[date]:
    """Trading sessions after `after`, oldest first."""
    counts: Dict[date, int] = {}
    for sf in sfs.values():
        for d in sf.index:
            counts[d] = counts.get(d, 0) + 1
    floor = SESSION_COVERAGE * len(sfs)
    days = sorted(d for d, n in counts.items() if n >= floor)
    return [d for d in days if after is None or d > after]


# --- one session ------------------------------------------------------------

def fill(ledger: dict, sfs: Dict[str, pd.DataFrame], day: date) -> List[str]:
    """Fills the pending decisions at `day`'s open. Returns what happened."""
    events: List[str] = []
    pending = ledger.get("pending")
    if not pending:
        return events
    positions = ledger["positions"]

    # Exits. No print today: carry the sell to the next session.
    carried = []
    for ticker in pending["sells"]:
        pos = positions.get(ticker)
        if pos is None:
            continue
        price = value(sfs.get(ticker), day, "Open")
        if not math.isfinite(price):
            carried.append(ticker)
            continue
        proceeds = pos["qty"] * price
        exit_cost = proceeds * COST_RATE
        ledger["cash"] += proceeds - exit_cost
        entry_cost = pos["qty"] * pos["entry_price"] * COST_RATE
        pnl = proceeds - exit_cost - pos["qty"] * pos["entry_price"] - entry_cost
        ledger["trades"].append({
            "ticker": ticker, "qty": pos["qty"],
            "entry_date": pos["entry_date"], "entry_price": pos["entry_price"],
            "exit_date": day.isoformat(), "exit_price": price,
            "pnl": round(pnl, 2),
        })
        del positions[ticker]
        events.append(f"SOLD   {ticker:<6} {pos['qty']:.4f} @ {price:,.2f}  (P&L {pnl:+,.2f})")

    # Entries, best rank first. Signalled but no print today: cancelled,
    # as in the engine (carrying would pick the entry bar with hindsight).
    equity = pending["equity"]
    buys = sorted(pending["buys"], key=lambda b: (-b["rank"], b["ticker"]))
    skipped = 0
    for b in buys:
        ticker = b["ticker"]
        if ticker in positions:
            continue
        if len(positions) >= MAX_POSITIONS:
            skipped += 1
            continue
        raw = value(sfs.get(ticker), day, "Open")
        if not (math.isfinite(raw) and raw > 0):
            continue
        fill_price = raw * (1 + COST_RATE)
        target = suggested_shares(b["stop_distance"], equity, RISK_FRACTION)
        if target is None or target <= 0:
            continue
        shares = min(target, MAX_POSITION_FRACTION * equity / fill_price,
                     ledger["cash"] / fill_price)
        if shares <= 0 or shares * fill_price < MIN_NOTIONAL:
            skipped += 1
            continue
        notional = shares * raw
        ledger["cash"] -= notional * (1 + COST_RATE)
        positions[ticker] = {
            "qty": shares, "entry_price": raw, "entry_date": day.isoformat(),
        }
        events.append(f"BOUGHT {ticker:<6} {shares:.4f} @ {raw:,.2f}")
    if skipped:
        events.append(f"{skipped} entry signal(s) skipped: no free slot or cash")

    ledger["pending"] = {**pending, "sells": carried, "buys": []} if carried else None
    return events


def mark(ledger: dict, sfs: Dict[str, pd.DataFrame], day: date) -> float:
    equity = ledger["cash"]
    for ticker, pos in ledger["positions"].items():
        price = last_close(sfs.get(ticker), day)
        if not math.isfinite(price):
            price = pos["entry_price"]
        equity += pos["qty"] * price
    ledger["equity"].append([day.isoformat(), round(equity, 2)])
    return equity


def decide(ledger: dict, sfs: Dict[str, pd.DataFrame], day: date,
           universe: List[str], equity: float) -> None:
    carried = (ledger.get("pending") or {}).get("sells", [])
    sells = list(dict.fromkeys(carried + [
        t for t in sorted(ledger["positions"])
        if value(sfs.get(t), day, "ExitSignal") == 1.0
    ]))
    buys = []
    for t in universe:
        if t in ledger["positions"]:
            continue
        sf = sfs.get(t)
        if value(sf, day, "EntrySignal") != 1.0:
            continue
        rank, sd = value(sf, day, "Rank"), value(sf, day, "StopDistance")
        if math.isfinite(rank) and math.isfinite(sd) and sd > 0:
            buys.append({"ticker": t, "rank": rank, "stop_distance": sd})
    ledger["pending"] = {
        "decided": day.isoformat(), "equity": equity, "sells": sells, "buys": buys,
    }


def step(ledger: dict, sfs: Dict[str, pd.DataFrame], day: date,
         universe: List[str]) -> List[str]:
    events = fill(ledger, sfs, day)
    equity = mark(ledger, sfs, day)
    decide(ledger, sfs, day, universe, equity)
    ledger["last_session"] = day.isoformat()
    return events


# --- the run ----------------------------------------------------------------

def fetch_frames(
    tickers: List[str],
    fetch_fn: Callable[[List[str]], Dict[str, pd.DataFrame]] = fetch_ohlc_batch,
    pause: Callable[[float], None] = time.sleep,
) -> Dict[str, pd.DataFrame]:
    """Chunked like the pipeline, with its one retry for empty tickers."""
    frames: Dict[str, pd.DataFrame] = {}

    def run(batch: List[str]) -> List[str]:
        missing: List[str] = []
        for i in range(0, len(batch), CHUNK_SIZE):
            chunk = batch[i:i + CHUNK_SIZE]
            try:
                data = fetch_fn(chunk)
            except Exception as e:
                print(f"[paper] WARNING: fetch failed for a chunk ({e})")
                missing.extend(chunk)
                continue
            for t in chunk:
                df = data.get(t)
                if df is None or df.empty:
                    missing.append(t)
                else:
                    frames[t] = df
            if i + CHUNK_SIZE < len(batch):
                pause(PAUSE_BETWEEN_CHUNKS_SEC)
        return missing

    missing = run(tickers)
    if missing:
        print(f"[paper] Retrying {len(missing)} ticker(s) that came back empty...")
        pause(RETRY_PAUSE_SEC)
        run(missing)
    return frames


def run(
    ledger: dict,
    now_et: Optional[datetime] = None,
    sp500_fn: Callable[[], List[str]] = get_sp500_tickers,
    fetch_fn: Callable[[List[str]], Dict[str, pd.DataFrame]] = fetch_ohlc_batch,
    pause: Callable[[float], None] = time.sleep,
) -> List[str]:
    """Brings `ledger` up to the last completed session, in place."""
    if DEMO_MODE:
        raise Refused("DEMO_MODE is set; the paper ledger uses real market data only")
    now_et = now_et or market_now_et()

    sp500 = sp500_fn()
    if not sp500:
        raise Refused("couldn't fetch the S&P 500 list; the next run will catch up")
    universe = list(dict.fromkeys(sp500 + get_extra_equity_tickers() + get_commodity_tickers()))
    tickers = sorted(set(universe) | set(ledger["positions"]))
    print(f"[paper] {len(tickers)} tickers to fetch ({len(ledger['positions'])} held)")

    sfs = signal_frames(fetch_frames(tickers, fetch_fn, pause), now_et)
    if len(sfs) < SESSION_COVERAGE * len(tickers):
        raise Refused(f"only {len(sfs)} of {len(tickers)} tickers have prices")

    last = date.fromisoformat(ledger["last_session"]) if ledger["last_session"] else None
    todo = sessions(sfs, last)
    if last is None:
        todo = todo[-1:]  # a new ledger starts at the latest session, not in the past

    events: List[str] = []
    if todo:
        newest = todo[-1]
        have = sum(1 for sf in sfs.values() if newest in sf.index)
        if have < NEWEST_SESSION_COVERAGE * len(sfs):
            todo = todo[:-1]
            events.append(f"note: only {have} of {len(sfs)} tickers have a bar for "
                          f"{newest}; leaving it for the next run")
    for day in todo:
        for e in step(ledger, sfs, day, universe):
            events.append(f"{day}  {e}")

    for ticker in ledger["positions"]:
        if ticker not in sfs:
            events.append(f"note: {ticker} is held but returned no prices; carried at its last close")
    ledger["last_run"] = datetime.now().astimezone().isoformat(timespec="seconds")
    if not todo:
        events.append(f"No new session since {ledger['last_session']}; nothing to do.")
    return events


def report(ledger: dict, events: List[str]) -> str:
    lines = [f"[paper] Ledger at {ledger['last_session']}"]
    lines += [f"  {e}" for e in events]
    equity = ledger["equity"][-1][1] if ledger["equity"] else ledger["cash"]
    start = ledger["start_cash"]
    lines.append(f"  Equity ${equity:,.2f} ({equity / start - 1:+.2%} since start), "
                 f"cash ${round(ledger['cash'], 2) + 0.0:,.2f}, {len(ledger['positions'])} position(s)")
    pending = ledger.get("pending") or {}
    if pending.get("sells") or pending.get("buys"):
        buys = sorted(pending["buys"], key=lambda b: -b["rank"])
        names = ", ".join(b["ticker"] for b in buys[:10])
        more = f" (+{len(buys) - 10} more)" if len(buys) > 10 else ""
        lines.append(f"  At the next open: sell {', '.join(pending['sells']) or 'nothing'}; "
                     f"buy candidates {names or 'none'}{more}")
    return "\n".join(lines)


def main(argv: Optional[List[str]] = None) -> int:
    p = argparse.ArgumentParser(description="Paper-trade the Donchian strategy in a ledger file.")
    p.add_argument("--ledger", type=Path, default=DEFAULT_LEDGER)
    p.add_argument("--start-cash", type=float, default=START_CASH,
                   help="starting cash for a new ledger (ignored once it exists)")
    args = p.parse_args(argv)

    configure_yfinance_cache()
    ledger = load_ledger(args.ledger, args.start_cash)
    try:
        events = run(ledger)
    except Refused as e:
        print(f"[paper] NOT UPDATED: {e}")
        return 1
    save_ledger(args.ledger, ledger)
    print(report(ledger, events))
    return 0


if __name__ == "__main__":
    sys.exit(main())
