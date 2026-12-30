"""The paper ledger, offline: synthetic bars and no network."""

import copy
import math
from datetime import date, datetime

import pandas as pd
import pytest

from app import paper as p
from app.account import suggested_shares
from app.pipeline import NEW_YORK

D1 = date(2026, 12, 9)    # Wed
D2 = date(2026, 12, 10)   # Thu
D3 = date(2026, 12, 11)   # Fri


def evening(day: date) -> datetime:
    return datetime(day.year, day.month, day.day, 20, 30, tzinfo=NEW_YORK)


def bars(end: date, moves=None, n: int = 80, base: float = 100.0) -> pd.DataFrame:
    """Flat at `base` with a 1-point range, ending at `end`. `moves` maps a
    date to (open, close) for the bars that should do something."""
    idx = pd.bdate_range(end=end, periods=n)
    moves = moves or {}
    opens, closes = [], []
    for ts in idx:
        o, c = moves.get(ts.date(), (base, base))
        opens.append(o)
        closes.append(c)
    return pd.DataFrame({
        "Open": opens,
        "High": [max(o, c) + 1 for o, c in zip(opens, closes)],
        "Low": [min(o, c) - 1 for o, c in zip(opens, closes)],
        "Close": closes,
        "Volume": [1_000] * n,
    }, index=idx)


def market(end: date, **moves) -> dict:
    """Four tickers through `end`. AAA breaks out on D1, OLD breaks down
    on D2; FLAT and FILL do nothing."""
    aaa = {D1: (100.0, 130.0), D2: (131.0, 131.0), D3: (132.0, 132.0)}
    old = {D2: (100.0, 70.0), D3: (68.0, 68.0)}
    frames = {
        "AAA": bars(end, aaa),
        "OLD": bars(end, old),
        "FLAT": bars(end),
        "FILL": bars(end),
    }
    for t, m in moves.items():
        frames[t] = bars(end, m)
    return frames


@pytest.fixture(autouse=True)
def plain_universe(monkeypatch):
    monkeypatch.setattr(p, "get_extra_equity_tickers", lambda: [])
    monkeypatch.setattr(p, "get_commodity_tickers", lambda: [])


def run(ledger, frames, day, sp500=None):
    sp500 = sp500 if sp500 is not None else sorted(frames)
    return p.run(ledger, now_et=evening(day), sp500_fn=lambda: sp500,
                 fetch_fn=lambda chunk: {t: frames[t] for t in chunk if t in frames},
                 pause=lambda s: None)


# --- the life of a trade ----------------------------------------------------

def test_a_new_ledger_starts_at_the_latest_session_and_only_decides():
    ledger = p.new_ledger(100_000.0)
    run(ledger, market(D1), D1)

    assert ledger["last_session"] == D1.isoformat()
    assert ledger["positions"] == {}
    assert ledger["equity"] == [[D1.isoformat(), 100_000.0, None]]
    assert [b["ticker"] for b in ledger["pending"]["buys"]] == ["AAA"]


def test_a_breakout_fills_at_the_next_open_sized_like_the_engine():
    ledger = p.new_ledger(100_000.0)
    run(ledger, market(D1), D1)
    stop_distance = ledger["pending"]["buys"][0]["stop_distance"]

    run(ledger, market(D2), D2)

    fill_price = 131.0 * (1 + p.COST_RATE)
    expected = min(
        suggested_shares(stop_distance, 100_000.0, p.RISK_FRACTION),
        p.MAX_POSITION_FRACTION * 100_000.0 / fill_price,
        100_000.0 / fill_price,
    )
    pos = ledger["positions"]["AAA"]
    assert pos["entry_price"] == 131.0 and pos["entry_date"] == D2.isoformat()
    assert pos["qty"] == pytest.approx(expected)
    assert ledger["cash"] == pytest.approx(100_000.0 - expected * 131.0 * (1 + p.COST_RATE))


def test_a_breakdown_sells_at_the_next_open_and_books_the_trade():
    ledger = p.new_ledger(100_000.0)
    ledger["last_session"] = D1.isoformat()
    ledger["cash"] = 90_000.0
    ledger["positions"] = {"OLD": {"qty": 100.0, "entry_price": 100.0, "entry_date": "2026-11-02"}}

    run(ledger, market(D2), D2)
    assert ledger["pending"]["sells"] == ["OLD"]
    run(ledger, market(D3), D3)

    assert "OLD" not in ledger["positions"]
    trade = ledger["trades"][-1]
    assert trade["exit_price"] == 68.0 and trade["exit_date"] == D3.isoformat()
    assert ledger["cash"] == pytest.approx(90_000.0 + 100 * 68.0 * (1 - p.COST_RATE))
    assert trade["pnl"] == pytest.approx(
        100 * 68.0 * (1 - p.COST_RATE) - 100 * 100.0 * (1 + p.COST_RATE), abs=0.01)


def test_running_twice_on_the_same_data_changes_nothing():
    ledger = p.new_ledger(100_000.0)
    run(ledger, market(D1), D1)
    run(ledger, market(D2), D2)
    before = copy.deepcopy(ledger)

    events = run(ledger, market(D2), D2)

    before["last_run"] = ledger["last_run"]
    assert ledger == before
    assert any("nothing to do" in e for e in events)


def test_missed_nights_are_caught_up_in_order():
    ledger = p.new_ledger(100_000.0)
    run(ledger, market(D1), D1)

    run(ledger, market(D3), D3)   # D2's run never happened

    assert [row[0] for row in ledger["equity"]] == [D1.isoformat(), D2.isoformat(), D3.isoformat()]
    assert ledger["positions"]["AAA"]["entry_date"] == D2.isoformat()


# --- the engine's rules -----------------------------------------------------

def pending(buys, sells=(), equity=100_000.0):
    return {"decided": D1.isoformat(), "equity": equity, "sells": list(sells), "buys": buys}


def test_best_ranked_entries_take_the_free_slots():
    sfs = p.signal_frames(market(D2), evening(D2))
    for t in ("FLAT", "FILL", "AAA"):
        sfs[t].loc[D2, "Open"] = 50.0
    ledger = p.new_ledger(100_000.0)
    ledger["positions"] = {f"H{i}": {"qty": 1.0, "entry_price": 1.0, "entry_date": "x"}
                           for i in range(p.MAX_POSITIONS - 2)}
    ledger["pending"] = pending([
        {"ticker": "FLAT", "rank": 0.5, "stop_distance": 4.0},
        {"ticker": "AAA", "rank": 3.0, "stop_distance": 4.0},
        {"ticker": "FILL", "rank": 1.5, "stop_distance": 4.0},
    ])

    events = p.fill(ledger, sfs, D2)

    assert {"AAA", "FILL"} <= set(ledger["positions"]) and "FLAT" not in ledger["positions"]
    assert any("1 entry signal" in e for e in events)


def test_one_position_is_capped_at_a_fifth_of_equity():
    sfs = p.signal_frames(market(D2), evening(D2))
    ledger = p.new_ledger(100_000.0)
    ledger["pending"] = pending([{"ticker": "FLAT", "rank": 1.0, "stop_distance": 0.01}])

    p.fill(ledger, sfs, D2)

    assert ledger["positions"]["FLAT"]["qty"] * 100.0 * (1 + p.COST_RATE) == pytest.approx(
        p.MAX_POSITION_FRACTION * 100_000.0)


def test_no_print_cancels_a_buy_but_carries_a_sell():
    sfs = p.signal_frames(market(D2), evening(D2))
    sfs["FLAT"] = sfs["FLAT"].drop(index=D2)
    sfs["FILL"] = sfs["FILL"].drop(index=D2)
    ledger = p.new_ledger(100_000.0)
    ledger["positions"] = {"FILL": {"qty": 5.0, "entry_price": 100.0, "entry_date": "x"}}
    ledger["pending"] = pending([{"ticker": "FLAT", "rank": 1.0, "stop_distance": 4.0}],
                                sells=["FILL"])

    p.fill(ledger, sfs, D2)

    assert "FLAT" not in ledger["positions"]
    assert "FILL" in ledger["positions"]
    assert ledger["pending"]["sells"] == ["FILL"]


# --- data safety ------------------------------------------------------------

def test_the_session_in_progress_is_never_traded():
    ledger = p.new_ledger(100_000.0)
    frames = market(D3)
    p.run(ledger, now_et=datetime(2026, 12, 11, 11, 0, tzinfo=NEW_YORK),
          sp500_fn=lambda: sorted(frames), pause=lambda s: None,
          fetch_fn=lambda chunk: {t: frames[t] for t in chunk if t in frames})
    assert ledger["last_session"] == D2.isoformat()


@pytest.mark.parametrize("hour, minute, expected", [
    (16, 10, D2),   # closed, but Yahoo is still adjusting
    (17, 59, D2),
    (18, 0, D3),
])
def test_a_session_is_not_recorded_until_its_closes_settle(hour, minute, expected):
    ledger = p.new_ledger(100_000.0)
    frames = market(D3)
    p.run(ledger, now_et=datetime(2026, 12, 11, hour, minute, tzinfo=NEW_YORK),
          sp500_fn=lambda: sorted(frames), pause=lambda s: None,
          fetch_fn=lambda chunk: {t: frames[t] for t in chunk if t in frames})
    assert ledger["last_session"] == expected.isoformat()


def test_a_patchy_newest_session_waits_for_the_next_run():
    ledger = p.new_ledger(100_000.0)
    run(ledger, market(D1), D1)
    frames = market(D2)
    for t in ("OLD", "FLAT"):
        frames[t] = frames[t].iloc[:-1]   # half the tickers lack D2

    events = run(ledger, frames, D2)

    assert ledger["last_session"] == D1.isoformat()
    assert any("leaving it for the next run" in e for e in events)


def test_a_futures_only_holiday_bar_is_not_a_session():
    frames = market(D2)
    holiday = date(2026, 12, 12)  # Saturday stands in for a stock-market holiday
    gc = bars(D2)
    gc.loc[pd.Timestamp(holiday)] = gc.iloc[-1]
    frames["GC=F"] = gc
    sfs = p.signal_frames(frames, evening(date(2026, 12, 14)))
    assert holiday not in p.sessions(sfs, D1)


def test_refuses_without_the_sp500_list():
    with pytest.raises(p.Refused, match="S&P"):
        run(p.new_ledger(100_000.0), market(D1), D1, sp500=[])


def test_refuses_under_demo_mode(monkeypatch):
    monkeypatch.setattr(p, "DEMO_MODE", True)
    with pytest.raises(p.Refused, match="DEMO_MODE"):
        run(p.new_ledger(100_000.0), market(D1), D1)


def test_the_ledger_survives_a_round_trip(tmp_path):
    ledger = p.new_ledger(100_000.0)
    run(ledger, market(D1), D1)
    path = tmp_path / "ledger.json"
    p.save_ledger(path, ledger)
    assert p.load_ledger(path) == ledger
    assert list(tmp_path.iterdir()) == [path]   # no temp file left behind


def test_a_missing_ledger_file_starts_fresh(tmp_path):
    ledger = p.load_ledger(tmp_path / "none.json", 25_000.0)
    assert ledger["cash"] == 25_000.0 and ledger["last_session"] is None


# --- the benchmark and the dashboard ----------------------------------------

def test_the_benchmark_is_recorded_but_never_bought():
    frames = market(D2, SPY={D1: (100.0, 130.0)})   # SPY breaks out on D1
    ledger = p.new_ledger(100_000.0)
    run(ledger, frames, D1, sp500=["AAA", "OLD", "FLAT", "FILL"])
    assert "SPY" not in [b["ticker"] for b in ledger["pending"]["buys"]]
    assert ledger["equity"][-1][2] == 130.0


def test_rows_from_before_the_benchmark_get_it_filled_in():
    ledger = p.new_ledger(100_000.0)
    ledger["last_session"] = D1.isoformat()
    ledger["equity"] = [[D1.isoformat(), 100_000.0]]
    run(ledger, market(D2, SPY={}), D2, sp500=["AAA", "OLD", "FLAT", "FILL"])
    assert ledger["equity"][0] == [D1.isoformat(), 100_000.0, 100.0]


def test_marking_records_each_positions_last_price():
    ledger = p.new_ledger(100_000.0)
    run(ledger, market(D1), D1)
    run(ledger, market(D3), D3)
    pos = ledger["positions"]["AAA"]
    assert pos["last_price"] == 132.0 and pos["last_date"] == D3.isoformat()


def test_the_dashboard_of_a_new_ledger():
    md = p.render_dashboard(p.new_ledger(100_000.0))
    assert "$100,000.00" in md and "None yet." in md
    assert "```mermaid" not in md


def test_the_dashboard_of_a_working_ledger():
    ledger = p.new_ledger(100_000.0)
    run(ledger, market(D1), D1)                          # decides to buy AAA
    ledger["equity"] = [[D1.isoformat(), 100_000.0]]     # an old two-element row
    ledger["cash"] = 90_000.0
    ledger["positions"] = {"OLD": {"qty": 100.0, "entry_price": 100.0, "entry_date": "2026-11-02"}}
    run(ledger, market(D3, SPY={D3: (100.0, 102.0)}), D3)   # D2 buys AAA, D3 sells OLD

    md = p.render_dashboard(ledger)
    assert "```mermaid" in md and "xychart-beta" in md
    assert "| OLD | 2026-11-02 | $100.00 | 2026-12-11 | $68.00 |" in md   # closed trade
    assert "| AAA |" in md                                                # open position
    assert "SPY over the same days | +2.00%" in md
    assert "1 won" not in md and "0 won (0%)" in md


def test_the_dashboard_lists_tomorrows_candidates_best_first():
    ledger = p.new_ledger(100_000.0)
    ledger["pending"] = {"decided": D1.isoformat(), "equity": 100_000.0, "sells": ["XYZ"],
                         "buys": [{"ticker": "LOW", "rank": 0.4, "stop_distance": 1.0},
                                  {"ticker": "TOP", "rank": 2.5, "stop_distance": 1.0}]}
    md = p.render_dashboard(ledger)
    assert md.index("| 1 | TOP |") < md.index("| 2 | LOW |")
    assert "**Sell:** XYZ" in md


def test_main_writes_the_dashboard(tmp_path, monkeypatch):
    frames = market(D1)
    fetch = lambda chunk: {t: frames[t] for t in chunk if t in frames}
    real_run = p.run
    monkeypatch.setattr(p, "configure_yfinance_cache", lambda: None)
    monkeypatch.setattr(p, "run", lambda ledger: real_run(
        ledger, now_et=evening(D1), sp500_fn=lambda: sorted(frames),
        fetch_fn=fetch, pause=lambda s: None))

    code = p.main(["--ledger", str(tmp_path / "l.json"), "--dashboard", str(tmp_path / "README.md")])

    assert code == 0
    assert "Prices through **2026-12-09**" in (tmp_path / "README.md").read_text()


# --- the 2xATR stop ---------------------------------------------------------

def stop_ledger(atr_stop=True):
    """AAA decided on D1 and bought at D2's open of 131."""
    ledger = p.new_ledger(100_000.0)
    ledger["atr_stop"] = atr_stop
    run(ledger, market(D1), D1)
    sd = ledger["pending"]["buys"][0]["stop_distance"]
    run(ledger, market(D2), D2)
    return ledger, sd


def market_d3(aaa_d3):
    """market(D3) with AAA's D3 bar replaced."""
    return market(D3, AAA={D1: (100.0, 130.0), D2: (131.0, 131.0), D3: aaa_d3})


def test_the_stop_sits_one_stop_distance_below_the_fill():
    ledger, sd = stop_ledger()
    assert ledger["positions"]["AAA"]["stop_price"] == pytest.approx(131.0 - sd)


def test_the_stop_fills_at_its_price_when_the_low_reaches_it():
    ledger, sd = stop_ledger()
    run(ledger, market_d3((132.0, 100.0)), D3)   # opens above the stop, falls through it

    assert "AAA" not in ledger["positions"]
    trade = ledger["trades"][-1]
    assert trade["reason"] == "atr_stop" and trade["exit_price"] == pytest.approx(131.0 - sd)


def test_a_gap_through_the_stop_fills_at_the_open():
    ledger, sd = stop_ledger()
    run(ledger, market_d3((110.0, 110.0)), D3)   # opens below the stop
    assert ledger["trades"][-1]["exit_price"] == 110.0 < 131.0 - sd


def test_no_stop_unless_it_is_switched_on():
    ledger, _ = stop_ledger(atr_stop=False)
    assert "stop_price" not in ledger["positions"]["AAA"]
    run(ledger, market_d3((132.0, 100.0)), D3)
    assert "AAA" in ledger["positions"]


def test_the_stop_is_not_checked_on_the_entry_day():
    ledger = p.new_ledger(100_000.0)
    ledger["atr_stop"] = True
    run(ledger, market(D1), D1)
    # Bought at D2's open of 131, then falls to a low of 99 the same day.
    run(ledger, market(D2, AAA={D1: (100.0, 130.0), D2: (131.0, 100.0)}), D2)
    assert "AAA" in ledger["positions"]


def test_stop_proceeds_fund_the_same_mornings_entries():
    sfs = p.signal_frames(market(D2), evening(D2))
    sfs["FILL"].loc[D2, "Low"] = 50.0
    ledger = p.new_ledger(100_000.0)
    ledger["cash"] = 0.0
    ledger["positions"] = {"FILL": {"qty": 200.0, "entry_price": 100.0, "entry_date": "x",
                                    "stop_price": 90.0}}
    ledger["pending"] = pending([{"ticker": "FLAT", "rank": 1.0, "stop_distance": 4.0}])

    p.fill(ledger, sfs, D2)

    assert "FILL" not in ledger["positions"] and "FLAT" in ledger["positions"]
    assert ledger["trades"][-1]["exit_price"] == 90.0


def test_the_dashboard_shows_stops_and_why_each_trade_closed():
    ledger, sd = stop_ledger()
    md = p.render_dashboard(ledger)
    assert f"| {p._money(131.0 - sd)} |" in md
    assert "falls 2×ATR below the entry" in md

    run(ledger, market_d3((132.0, 100.0)), D3)
    md = p.render_dashboard(ledger)
    assert "| stop |" in md and "1 stopped out" in md


def test_the_flag_is_kept_in_the_ledger(tmp_path, monkeypatch):
    frames = market(D1)
    real_run = p.run
    monkeypatch.setattr(p, "configure_yfinance_cache", lambda: None)
    monkeypatch.setattr(p, "run", lambda ledger: real_run(
        ledger, now_et=evening(D1), sp500_fn=lambda: sorted(frames),
        fetch_fn=lambda chunk: {t: frames[t] for t in chunk if t in frames},
        pause=lambda s: None))
    path = tmp_path / "l.json"

    p.main(["--ledger", str(path), "--atr-stop"])
    p.main(["--ledger", str(path)])
    assert p.load_ledger(path)["atr_stop"] is True

    p.main(["--ledger", str(path), "--no-atr-stop"])
    assert p.load_ledger(path)["atr_stop"] is False
