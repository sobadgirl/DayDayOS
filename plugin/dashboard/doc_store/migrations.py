"""Minimal stdlib SQLite schema migration runner for ``doc_store`` local databases.

All four local SQLite databases (``index.sqlite``, ``vectors.sqlite``, ``logs.sqlite``,
``dbase.sqlite``) share one versioning convention: SQLite's built-in ``PRAGMA user_version``
(monotonically increasing integer).

Rules:
1. ``base_sql`` creates the latest schema cleanly for brand-new empty databases.
2. ``migrations`` is an append-only list of ``(target_version, fn)`` steps in ascending order.
   Never edit a released migration step; add a new version instead.
3. Additive columns/indexes live inside migration steps (using ``ensure_column`` before
   ``CREATE INDEX``) — never add indexes for migrated columns into an unsafe top-level block
   that would fail before ``ALTER TABLE`` runs.
4. All SQLite databases here are disposable local state: callers may delete and recreate on
   corruption or unrecognized/newer schema versions.
"""

from __future__ import annotations

import sqlite3
from typing import Callable, Optional, Sequence

Migration = tuple[int, Callable[[sqlite3.Connection], None]]


def user_version(conn: sqlite3.Connection) -> int:
    row = conn.execute("PRAGMA user_version").fetchone()
    return int(row[0]) if row is not None else 0


def set_user_version(conn: sqlite3.Connection, version: int) -> None:
    conn.execute(f"PRAGMA user_version = {int(version)}")


def has_tables(conn: sqlite3.Connection) -> bool:
    row = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' LIMIT 1"
    ).fetchone()
    return row is not None


def table_columns(conn: sqlite3.Connection, table: str) -> set[str]:
    return {str(row[1]) for row in conn.execute(f"PRAGMA table_info({table})").fetchall()}


def ensure_column(conn: sqlite3.Connection, table: str, column: str, definition: str) -> bool:
    """Idempotently add ``column`` to ``table``. Returns True when the column was added."""
    if column in table_columns(conn, table):
        return False
    conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")
    return True


def read_meta_version(conn: sqlite3.Connection, key: str = "schema_version") -> Optional[int]:
    """Read a legacy integer-like version from ``meta`` if present (returns None otherwise)."""
    has_meta = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta' LIMIT 1"
    ).fetchone()
    if not has_meta:
        return None
    row = conn.execute("SELECT value FROM meta WHERE key = ?", (key,)).fetchone()
    if row is None:
        return None
    try:
        return int(str(row[0]).strip())
    except ValueError:
        return None


def apply_migrations(
    conn: sqlite3.Connection,
    *,
    latest_version: int,
    base_sql: str,
    migrations: Sequence[Migration] = (),
    on_init: Optional[Callable[[sqlite3.Connection], None]] = None,
    legacy_version: Optional[Callable[[sqlite3.Connection], Optional[int]]] = None,
    min_supported_version: int = 1,
) -> int:
    """Initialize or migrate ``conn`` up to ``latest_version`` and return the resulting version.

    Raises ``sqlite3.DatabaseError`` when the on-disk version is newer than ``latest_version``
    or older than ``min_supported_version`` (unmigratable legacy DB), letting callers reset.
    """
    current = user_version(conn)
    if current == latest_version:
        return current
    if current > latest_version:
        raise sqlite3.DatabaseError(f"Unsupported newer schema version: {current} > {latest_version}")

    if current == 0:
        if not has_tables(conn):
            conn.executescript(base_sql)
            if on_init is not None:
                on_init(conn)
            set_user_version(conn, latest_version)
            return latest_version
        detected = legacy_version(conn) if legacy_version is not None else None
        if detected is None or detected < min_supported_version:
            raise sqlite3.DatabaseError(f"Unrecognized legacy schema version: {detected!r}")
        if detected > latest_version:
            raise sqlite3.DatabaseError(f"Unsupported newer legacy schema version: {detected} > {latest_version}")
        current = detected
        set_user_version(conn, current)

    if current < min_supported_version:
        raise sqlite3.DatabaseError(f"Schema version too old to migrate: {current} < {min_supported_version}")

    for target, step in sorted(migrations, key=lambda item: item[0]):
        if target <= current or target > latest_version:
            continue
        step(conn)
        set_user_version(conn, target)
        current = target

    if current < latest_version:
        set_user_version(conn, latest_version)
        current = latest_version
    return current
