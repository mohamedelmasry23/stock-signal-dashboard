"""
Starts a freshly cloned copy from the real dashboard's data.

The repo ships `data/snapshot/dashboard.db`, built by `app.public_snapshot`
with no holdings or account settings in it. A fresh clone has no
`data/real.db`, so the first thing that opens the database (the API, the
pipeline or the watch scan) copies the snapshot into place: see
`seed_if_missing`, called from app/database.py. You get the same signals,
backtests and watchlist the author's dashboard shows, an empty holdings
list for your own positions, and sizes for the $100,000 placeholder account.

    python3 -m app.bootstrap

does the same by hand, and also repairs a `real.db` that was created empty
before the snapshot could be copied (by an older version of this code, or
with the snapshot missing). It replaces an existing database only when that
database holds nothing of yours: no holdings, and account settings still at
their defaults.
"""

from __future__ import annotations

import argparse
import os
import shutil
import sqlite3
import sys
from pathlib import Path

from .public_snapshot import DATA_DIR, DEFAULT_DEST as SNAPSHOT

DEFAULT_TARGET = DATA_DIR / "real.db"


def holds_personal_data(path: Path) -> bool:
    """True when `path` has holdings or account settings someone entered.

    The API creates an account row with default values on first use, so a
    row alone doesn't count: only a cash balance, an equity override or a
    changed risk fraction does. An unreadable file counts as personal, so a
    database this can't inspect is never replaced."""
    try:
        conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
        try:
            tables = {n for (n,) in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if "holdings" in tables and conn.execute("SELECT COUNT(*) FROM holdings").fetchone()[0]:
                return True
            if "account_settings" in tables:
                changed = conn.execute(
                    "SELECT COUNT(*) FROM account_settings WHERE COALESCE(cash_balance, 0) != 0 "
                    "OR equity_override IS NOT NULL OR COALESCE(risk_fraction, 0.01) != 0.01"
                ).fetchone()[0]
                if changed:
                    return True
        finally:
            conn.close()
    except sqlite3.Error:
        return True
    return False


def _copy(snapshot: Path, target: Path) -> None:
    # Copied beside the target, then renamed over it, so a process that
    # already has the old file open never reads a half-written one.
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_name(target.name + ".tmp")
    shutil.copyfile(snapshot, tmp)
    os.replace(tmp, target)


def seed_if_missing(snapshot: Path = SNAPSHOT, target: Path = DEFAULT_TARGET) -> bool:
    """Copies the snapshot to `target` if there is no database there yet.
    Returns whether it did. Never touches an existing file."""
    snapshot, target = Path(snapshot), Path(target)
    if target.exists() or not snapshot.exists():
        return False
    _copy(snapshot, target)
    return True


def bootstrap(snapshot: Path = SNAPSHOT, target: Path = DEFAULT_TARGET) -> None:
    """Puts the snapshot at `target`, replacing a database only if it holds
    nothing personal (see `holds_personal_data`)."""
    snapshot, target = Path(snapshot), Path(target)
    if not snapshot.exists():
        raise FileNotFoundError(f"no snapshot at {snapshot}")
    if target.exists() and holds_personal_data(target):
        raise FileExistsError(
            f"{target} holds your holdings or account settings; not overwriting it. "
            "Move it aside first if you really want to start from the snapshot."
        )
    _copy(snapshot, target)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--snapshot", type=Path, default=SNAPSHOT)
    parser.add_argument("--target", type=Path, default=DEFAULT_TARGET)
    args = parser.parse_args(argv)

    try:
        bootstrap(args.snapshot, args.target)
    except (FileExistsError, FileNotFoundError) as exc:
        print(f"[bootstrap] {exc}", file=sys.stderr)
        return 1

    print(f"[bootstrap] copied {args.snapshot.name} to {args.target}.")
    print("[bootstrap] Restart the API if it's running. To bring signals up to today:")
    print("                python3 -m app.pipeline")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
