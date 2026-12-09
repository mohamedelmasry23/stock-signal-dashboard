"""
Account equity and position sizing.

The strategy sizes a position so that a stop-out costs a fixed fraction of
the account:

    shares = (risk_fraction x equity) / stop_distance

`stop_distance` (2 x ATR) is a market fact — the pipeline computes and
stores it. `equity` is not: it's how much money you have, which changes
when you deposit, withdraw or trade, with no price moving at all. So
equity is resolved here at read time rather than frozen into the signals
table, which is what lets a cash-balance edit re-size every suggestion on
the spot instead of waiting for the next daily run.

Equity is resolved in three tiers:

  1. `equity_override`, if set — you state the number explicitly.
  2. Otherwise the derived figure: market value of holdings (shares x last
     close) plus `cash_balance`.
  3. Otherwise DEFAULT_EQUITY — the fresh-install / demo fallback, so a
     brand-new database still shows plausible sizing rather than zeros.

Tier 2 is what keeps sizing tied to reality: change a holding and the
next read reflects it, with no pipeline run in between.

Note that "shares" is whatever unit the ticker is quoted in, so a
per-ounce commodity like GC=F values correctly as ounces x price.
"""

from typing import Optional

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .models import AccountSettings, Holding, Signal

# Matches the original brief's fixed notional. Only used when there's
# nothing to derive equity from — see tier 3 above.
DEFAULT_EQUITY = 100_000.0

SETTINGS_ID = 1


def get_settings(db: Session) -> AccountSettings:
    """Fetches the single settings row, creating it with defaults on first
    use so callers never have to handle a missing row.

    On a new database the dashboard's first requests arrive together, and
    each can find no row and try to create one. The loser of that race gets
    a duplicate-key error; it rolls back and reads the row the winner
    wrote, instead of failing the request."""
    row = db.get(AccountSettings, SETTINGS_ID)
    if row is None:
        db.add(AccountSettings(id=SETTINGS_ID, cash_balance=0.0, risk_fraction=0.01))
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
        row = db.get(AccountSettings, SETTINGS_ID)
    return row


def positions_value(db: Session, prices: Optional[dict] = None) -> tuple[float, int]:
    """Market value of all holdings, plus a count of holdings that couldn't
    be valued. A holding is unvaluable when its share count is unset (the
    ticker was added without one) or the pipeline hasn't computed a close
    for it yet — both are normal states, not errors, but they mean the
    equity figure understates the account, so the count is surfaced to the
    UI rather than silently swallowed.

    `prices` optionally supplies live quotes as {ticker: price}, which take
    precedence over the stored close. Only *valuation* uses them — the
    signal columns on the same rows stay end-of-day, because those are what
    define the strategy.
    """
    total = 0.0
    unvalued = 0
    prices = prices or {}

    rows = (
        db.query(Holding, Signal)
        .outerjoin(Signal, Signal.ticker == Holding.ticker)
        .all()
    )
    for holding, signal in rows:
        # Check the live quote before the stored close: it can value a
        # holding the pipeline has never priced, e.g. one added today.
        price = prices.get(holding.ticker)
        if price is None and signal is not None:
            price = signal.close
        if holding.shares is None or price is None:
            unvalued += 1
            continue
        total += holding.shares * price

    return total, unvalued


def resolve_equity(db: Session, prices: Optional[dict] = None) -> tuple[float, str]:
    """Returns (equity, source) where source is one of "override",
    "derived" or "default" — the UI shows it so the number on screen is
    never an unexplained figure."""
    settings = get_settings(db)

    if settings.equity_override is not None and settings.equity_override > 0:
        return settings.equity_override, "override"

    value, _ = positions_value(db, prices)
    derived = value + (settings.cash_balance or 0.0)
    if derived > 0:
        return derived, "derived"

    return DEFAULT_EQUITY, "default"


def suggested_shares(
    stop_distance: Optional[float],
    equity: float,
    risk_fraction: float,
) -> Optional[float]:
    """Position size at the configured risk. None when stop_distance is
    missing or non-positive — dividing by it would be meaningless, and a
    ticker with too little history for an ATR legitimately has neither."""
    if stop_distance is None or stop_distance <= 0:
        return None
    return (risk_fraction * equity) / stop_distance
