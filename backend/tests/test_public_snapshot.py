"""The shareable snapshot must carry the dashboard and nothing about the
account it was built from."""

import sqlite3
from datetime import date

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.bootstrap import bootstrap, seed_if_missing
from app.public_snapshot import SnapshotRefused, build_snapshot


def _source_db(path):
    """A database with the app's real schema, one owner's holdings and
    settings, and an equity-sized signal — everything the scrub targets."""
    from app.database import Base
    from app import models

    engine = create_engine(f"sqlite:///{path}")
    Base.metadata.create_all(engine)
    s = sessionmaker(bind=engine)()
    s.add_all([
        models.Holding(ticker="ZZOWNED", shares=123.456),
        models.AccountSettings(id=1, cash_balance=98765.43, risk_fraction=0.02, equity_override=55555.0),
        models.Universe(ticker="SPYX", asset_class="equity", active=True),
        models.Signal(
            ticker="SPYX", as_of_date=date(2026, 11, 9), close=110.0,
            donchian_high=100.0, donchian_low=90.0, atr=2.0, stop_distance=4.0,
            entry_signal=True, exit_signal=False, suggested_shares=246.9,
        ),
    ])
    s.commit()
    s.close()
    engine.dispose()
    return path


def test_the_snapshot_keeps_signals_and_drops_everything_personal(tmp_path):
    src = _source_db(tmp_path / "real.db")
    dest = tmp_path / "snap" / "dashboard.db"

    counts = build_snapshot(src, dest)

    assert counts["holdings"] == 0
    assert counts["account_settings"] == 0
    assert counts["signals"] == 1
    conn = sqlite3.connect(dest)
    assert conn.execute("SELECT ticker, suggested_shares FROM signals").fetchall() == [("SPYX", None)]
    conn.close()
    # VACUUM rewrote the file, so the deleted rows aren't sitting in free pages.
    raw = dest.read_bytes()
    assert b"ZZOWNED" not in raw
    # The source is read, never written.
    assert sqlite3.connect(src).execute("SELECT COUNT(*) FROM holdings").fetchone() == (1,)


def test_an_unclassified_table_refuses_and_keeps_the_old_snapshot(tmp_path):
    src = _source_db(tmp_path / "real.db")
    dest = tmp_path / "dashboard.db"
    build_snapshot(src, dest)
    before = dest.read_bytes()

    conn = sqlite3.connect(src)
    conn.execute("CREATE TABLE broker_tokens (token TEXT)")
    conn.commit()
    conn.close()

    with pytest.raises(SnapshotRefused, match="broker_tokens"):
        build_snapshot(src, dest)
    assert dest.read_bytes() == before
    assert not (tmp_path / "dashboard.db.tmp").exists()


def _empty_app_db(path, **settings):
    """What starting the API on a missing database used to leave behind:
    every table, no signals, and one default account row."""
    from app import models
    from app.database import Base

    engine = create_engine(f"sqlite:///{path}")
    Base.metadata.create_all(engine)
    s = sessionmaker(bind=engine)()
    s.add(models.AccountSettings(id=1, **{"cash_balance": 0.0, "risk_fraction": 0.01, **settings}))
    s.commit()
    s.close()
    engine.dispose()
    return path


def test_a_missing_database_is_started_from_the_snapshot(tmp_path):
    snap = tmp_path / "dashboard.db"
    build_snapshot(_source_db(tmp_path / "src.db"), snap)
    target = tmp_path / "data" / "real.db"

    assert seed_if_missing(snap, target) is True
    assert target.read_bytes() == snap.read_bytes()

    target.write_bytes(b"anything at all")
    assert seed_if_missing(snap, target) is False
    assert target.read_bytes() == b"anything at all"


def test_bootstrap_replaces_a_database_that_holds_nothing_personal(tmp_path):
    """The trap this fixes: start the API first and it made an empty
    real.db, after which the snapshot could never be copied in."""
    snap = tmp_path / "dashboard.db"
    build_snapshot(_source_db(tmp_path / "src.db"), snap)
    target = _empty_app_db(tmp_path / "real.db")

    bootstrap(snap, target)

    assert target.read_bytes() == snap.read_bytes()


@pytest.mark.parametrize("setup", ["holding", "cash", "override", "risk", "garbage"])
def test_bootstrap_never_replaces_anything_personal(tmp_path, setup):
    from app import models

    snap = tmp_path / "dashboard.db"
    build_snapshot(_source_db(tmp_path / "src.db"), snap)
    target = tmp_path / "real.db"
    if setup == "garbage":
        target.write_bytes(b"not a database, so it can't be checked")
    else:
        _empty_app_db(target, **{
            "cash": {"cash_balance": 5000.0},
            "override": {"equity_override": 20000.0},
            "risk": {"risk_fraction": 0.02},
        }.get(setup, {}))
        if setup == "holding":
            engine = create_engine(f"sqlite:///{target}")
            s = sessionmaker(bind=engine)()
            s.add(models.Holding(ticker="AAPL", shares=1.0))
            s.commit()
            s.close()
            engine.dispose()
    before = target.read_bytes()

    with pytest.raises(FileExistsError):
        bootstrap(snap, target)
    assert target.read_bytes() == before


def test_the_api_on_a_snapshot_shows_no_holdings_and_the_placeholder_account(tmp_path):
    from fastapi.testclient import TestClient

    from app.account import DEFAULT_EQUITY
    from app.database import get_db
    from app.main import app

    snap = tmp_path / "dashboard.db"
    build_snapshot(_source_db(tmp_path / "real.db"), snap)

    engine = create_engine(f"sqlite:///{snap}", connect_args={"check_same_thread": False})
    session = sessionmaker(bind=engine)()
    app.dependency_overrides[get_db] = lambda: session
    try:
        with TestClient(app) as c:
            assert c.get("/api/holdings").json() == []
            account = c.get("/api/account").json()
            assert account["equity_source"] == "default"
            assert account["equity"] == DEFAULT_EQUITY
            # Sized from the placeholder at request time: 1% of 100k / 4.0.
            [cand] = c.get("/api/entry-candidates").json()
            assert cand["ticker"] == "SPYX"
            assert cand["suggested_shares"] == pytest.approx(250.0)
    finally:
        app.dependency_overrides.clear()
        session.close()
        engine.dispose()
