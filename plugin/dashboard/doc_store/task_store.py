"""``logs.sqlite``: what the background tasks are doing (state) and what happened to the files (history).

State is one row per task, overwritten in place. History is kept from growing by what each record is for, not by
its age: repeated edits of one file on one day share a row, runs that found nothing share a row, and every table
has a ceiling. Rows that say the app itself changed a user's file are kept longest. Paths are always relative.
"""

from __future__ import annotations

import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator, Optional

from . import migrations
from .errors import DocStoreError
from .run_lock import RunLock

FILE_NAME = "logs.sqlite"
SCHEMA_VERSION = 3
MAX_INDEX_FAILURES = 3

MAX_EVENTS = 20_000
MAX_RUNS = 2_000
MAX_CHANGES = 30_000
MAX_AUTOMATIC = 20_000
DETAILS_PER_RUN = 200
ADDED, MODIFIED, REMOVED = "新增", "变更", "消失"
SEEN = (ADDED, MODIFIED, REMOVED)  # found on disk; every other action is something the app did to a file by itself

_SCHEMA = """
CREATE TABLE IF NOT EXISTS tasks (
    task TEXT PRIMARY KEY, stopped INTEGER NOT NULL DEFAULT 0, requested_at INTEGER, started_at INTEGER,
    finished_at INTEGER, heartbeat_at INTEGER, outcome TEXT, error TEXT, stage TEXT, done INTEGER, total INTEGER,
    current TEXT, event_seq INTEGER NOT NULL DEFAULT 0, checked_at INTEGER, pending INTEGER
);
CREATE TABLE IF NOT EXISTS events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, action TEXT NOT NULL, path TEXT NOT NULL,
    old_path TEXT, source TEXT NOT NULL, actor TEXT, times INTEGER NOT NULL DEFAULT 1,
    first_at INTEGER NOT NULL, last_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS events_path ON events(path, day, action);
CREATE TABLE IF NOT EXISTS runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, task TEXT NOT NULL, source TEXT NOT NULL, outcome TEXT NOT NULL,
    started_at INTEGER NOT NULL, finished_at INTEGER NOT NULL, took_ms INTEGER NOT NULL, added INTEGER NOT NULL,
    modified INTEGER NOT NULL, removed INTEGER NOT NULL, automatic INTEGER NOT NULL, error TEXT,
    times INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS reconcile_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, run_id INTEGER NOT NULL, at INTEGER NOT NULL, action TEXT NOT NULL,
    path TEXT NOT NULL, note TEXT
);
CREATE TABLE IF NOT EXISTS vector_log (
    path TEXT PRIMARY KEY, sha256 TEXT, chunks INTEGER NOT NULL DEFAULT 0, took_ms INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL, error TEXT, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS index_failures (
    scope TEXT NOT NULL, path TEXT NOT NULL, sha256 TEXT, reason TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL,
    PRIMARY KEY(scope, path)
);
"""


def now_ms() -> int:
    return int(time.time() * 1000)


def _v2_add_vector_log(conn: sqlite3.Connection) -> None:
    conn.execute(
        "CREATE TABLE IF NOT EXISTS vector_log ("
        "path TEXT PRIMARY KEY, sha256 TEXT, chunks INTEGER NOT NULL DEFAULT 0, "
        "took_ms INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL, error TEXT, updated_at INTEGER NOT NULL)"
    )


def _v3_add_index_failures(conn: sqlite3.Connection) -> None:
    conn.execute(
        "CREATE TABLE IF NOT EXISTS index_failures ("
        "scope TEXT NOT NULL, path TEXT NOT NULL, sha256 TEXT, reason TEXT NOT NULL, "
        "attempts INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL, "
        "PRIMARY KEY(scope, path))"
    )


_MIGRATIONS: tuple[migrations.Migration, ...] = (
    (2, _v2_add_vector_log),
    (3, _v3_add_index_failures),
)


class TaskStore:
    def __init__(self, folder: Path):
        self.path = folder / FILE_NAME
        if self._version() == SCHEMA_VERSION:
            return
        creating = RunLock(folder / "logs.lock")  # several processes may meet a new project at the same moment
        if not creating.acquire(wait=10):
            raise DocStoreError("本机日志库正忙，请稍后再试。", 503)
        try:
            if self._version() != SCHEMA_VERSION:
                with self._db() as db:
                    db.execute("PRAGMA auto_vacuum = INCREMENTAL")  # only takes effect before the first table exists
                    db.execute("PRAGMA journal_mode = WAL")
                    migrations.apply_migrations(
                        db,
                        latest_version=SCHEMA_VERSION,
                        base_sql=_SCHEMA,
                        migrations=_MIGRATIONS,
                    )
        finally:
            creating.release()

    def _version(self) -> int:
        if not self.path.exists():
            return 0
        with self._db() as db:
            return migrations.user_version(db)

    @contextmanager
    def _db(self, write: bool = False) -> Iterator[sqlite3.Connection]:
        db = sqlite3.connect(self.path, timeout=5, isolation_level=None)
        db.row_factory = sqlite3.Row
        try:
            db.execute("PRAGMA synchronous = NORMAL")
            if write:
                db.execute("BEGIN IMMEDIATE")
            yield db
            if write:
                db.execute("COMMIT")
        except BaseException:
            if db.in_transaction:
                db.execute("ROLLBACK")
            raise
        finally:
            db.close()

    # ------------------------------------------------------------------ state

    def task(self, task: str) -> dict:
        with self._db() as db:
            row = db.execute("SELECT * FROM tasks WHERE task = ?", (task,)).fetchone()
        return dict(row) if row else {"task": task, "stopped": 0, "event_seq": 0}

    def update(self, task: str, **values) -> None:
        columns = ", ".join(f"{name} = ?" for name in values)
        with self._db(write=True) as db:
            db.execute("INSERT OR IGNORE INTO tasks(task) VALUES (?)", (task,))
            db.execute(f"UPDATE tasks SET {columns} WHERE task = ?", (*values.values(), task))

    def claim_start(self, task: str, grace_ms: int) -> bool:
        """Let exactly one caller launch the task; a launch that never came alive may be repeated after ``grace_ms``."""
        now = now_ms()
        with self._db(write=True) as db:
            db.execute("INSERT OR IGNORE INTO tasks(task) VALUES (?)", (task,))
            return db.execute(
                "UPDATE tasks SET requested_at = ? WHERE task = ? AND stopped = 0 AND "
                "(requested_at IS NULL OR requested_at <= ? OR requested_at <= COALESCE(started_at, 0))",
                (now, task, now - grace_ms)).rowcount == 1

    # ----------------------------------------------------------------- events

    def add_event(self, action: str, path: str, old_path: Optional[str], source: str, actor: Optional[str]) -> int:
        """Record one change. It always gets a new number, even when it joins the day's row for the same file."""
        now, day = now_ms(), time.strftime("%Y-%m-%d")
        with self._db(write=True) as db:
            same = db.execute(
                "SELECT seq, times, first_at FROM events WHERE path = ? AND day = ? AND action = ? AND source = ? "
                "AND old_path IS ? AND actor IS ?", (path, day, action, source, old_path, actor)).fetchone()
            if same:
                db.execute("DELETE FROM events WHERE seq = ?", (same["seq"],))
            seq = db.execute(
                "INSERT INTO events(day, action, path, old_path, source, actor, times, first_at, last_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (day, action, path, old_path, source, actor, same["times"] + 1 if same else 1,
                 same["first_at"] if same else now, now)).lastrowid
            if seq % 500 == 0:
                self._trim(db, "events", "seq", MAX_EVENTS)
        return seq

    def last_event(self) -> tuple[int, int]:
        """``(number, time)`` of the newest event."""
        with self._db() as db:
            row = db.execute("SELECT seq, last_at FROM events ORDER BY seq DESC LIMIT 1").fetchone()
        return (row["seq"], row["last_at"]) if row else (0, 0)

    # ---------------------------------------------------------------- history

    def finish_run(self, task: str, *, source: str, outcome: str, started_at: int, counts: dict[str, int],
                   details: list[tuple[str, str, Optional[str]]], error: Optional[str] = None,
                   event_seq: Optional[int] = None, pending: Optional[int] = None) -> int:
        """Close one pass: its history, its place in the events and the task's state change together or not at all."""
        now = now_ms()
        automatic = [item for item in details if item[0] not in SEEN]
        found = [item for item in details if item[0] in SEEN]
        numbers = (counts.get(ADDED, 0), counts.get(MODIFIED, 0), counts.get(REMOVED, 0), len(automatic))
        with self._db(write=True) as db:
            last = db.execute("SELECT * FROM runs WHERE task = ? ORDER BY id DESC LIMIT 1", (task,)).fetchone()
            repeat = (not any(numbers) and last is not None and last["outcome"] == outcome and last["error"] == error
                      and not (last["added"] or last["modified"] or last["removed"] or last["automatic"]))
            if repeat:
                run_id = last["id"]
                db.execute("UPDATE runs SET times = times + 1, finished_at = ?, took_ms = ?, source = ? WHERE id = ?",
                           (now, now - started_at, source, run_id))
            else:
                run_id = db.execute(
                    "INSERT INTO runs(task, source, outcome, started_at, finished_at, took_ms, added, modified, removed, "
                    "automatic, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    (task, source, outcome, started_at, now, now - started_at, *numbers, error)).lastrowid
            db.executemany(
                "INSERT INTO reconcile_log(run_id, at, action, path, note) VALUES (?, ?, ?, ?, ?)",
                [(run_id, now, *item) for item in automatic + found[:DETAILS_PER_RUN]])
            db.execute("INSERT OR IGNORE INTO tasks(task) VALUES (?)", (task,))
            db.execute("UPDATE tasks SET finished_at = ?, heartbeat_at = ?, outcome = ?, error = ?, stage = NULL, "
                       "done = NULL, total = NULL, current = NULL WHERE task = ?", (now, now, outcome, error, task))
            if event_seq is not None:
                db.execute("UPDATE tasks SET event_seq = MAX(event_seq, ?), checked_at = ?, pending = ? WHERE task = ?",
                           (event_seq, started_at, pending, task))
            if not repeat:
                self._trim_history(db)
        if not repeat:
            try:
                with self._db() as db:
                    db.execute("PRAGMA incremental_vacuum").fetchall()
            except sqlite3.OperationalError:
                pass  # somebody is writing; the space is given back after a later pass
        return run_id

    @staticmethod
    def _trim(db: sqlite3.Connection, table: str, key: str, keep: int, where: str = "1", values: tuple = ()) -> None:
        db.execute(f"DELETE FROM {table} WHERE {where} AND {key} <= (SELECT {key} FROM {table} WHERE {where} "
                   f"ORDER BY {key} DESC LIMIT 1 OFFSET ?)", (*values, *values, keep))

    def _trim_history(self, db: sqlite3.Connection) -> None:
        marks = ", ".join("?" * len(SEEN))
        # An event dropped before it was handled costs nothing: every pass compares all files anyway.
        self._trim(db, "events", "seq", MAX_EVENTS)
        for (task,) in db.execute("SELECT DISTINCT task FROM runs").fetchall():
            self._trim(db, "runs", "id", MAX_RUNS, "task = ?", (task,))
        db.execute(f"DELETE FROM reconcile_log WHERE action IN ({marks}) AND run_id NOT IN (SELECT id FROM runs)", SEEN)
        self._trim(db, "reconcile_log", "id", MAX_CHANGES, f"action IN ({marks})", SEEN)
        self._trim(db, "reconcile_log", "id", MAX_AUTOMATIC, f"action NOT IN ({marks})", SEEN)

    def record_journal(self, op: str, path: str, note: Optional[str] = None, *, run_id: int = 0) -> None:
        """Record an automatic or direct doc-store operation in ``reconcile_log`` (never writes inside the project)."""
        now = now_ms()
        marks = ", ".join("?" * len(SEEN))
        with self._db(write=True) as db:
            row_id = db.execute(
                "INSERT INTO reconcile_log(run_id, at, action, path, note) VALUES (?, ?, ?, ?, ?)",
                (run_id, now, op, path, note),
            ).lastrowid
            if row_id % 200 == 0:
                self._trim(db, "reconcile_log", "id", MAX_AUTOMATIC, f"action NOT IN ({marks})", SEEN)

    def runs_count(self, task: str) -> int:
        with self._db() as db:
            row = db.execute("SELECT COALESCE(SUM(times), 0) FROM runs WHERE task = ?", (task,)).fetchone()
        return int(row[0]) if row and row[0] is not None else 0

    def automatic_records(self, limit: int = 50) -> list[dict]:
        """Return recent non-SEEN records formatted for ``journal.read``."""
        marks = ", ".join("?" * len(SEEN))
        with self._db() as db:
            rows = db.execute(
                f"SELECT at, action, path, note FROM reconcile_log WHERE action NOT IN ({marks}) "
                "ORDER BY at DESC, id DESC LIMIT ?",
                (*SEEN, max(1, int(limit or 50))),
            ).fetchall()
        out: list[dict] = []
        for row in rows:
            item = {"时间": row["at"], "操作": row["action"], "结果": "ok", "路径": row["path"]}
            if row["note"]:
                item["说明"] = row["note"]
            out.append(item)
        return out

    def record_vector_log(self, path: str, sha256: Optional[str], chunks: int, took_ms: int, status: str, error: Optional[str]) -> None:
        with self._db(write=True) as db:
            db.execute(
                "INSERT INTO vector_log(path, sha256, chunks, took_ms, status, error, updated_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?) "
                "ON CONFLICT(path) DO UPDATE SET sha256 = excluded.sha256, chunks = excluded.chunks, "
                "took_ms = excluded.took_ms, status = excluded.status, error = excluded.error, updated_at = excluded.updated_at",
                (path, sha256, int(chunks), int(took_ms), status, error[:240] if error else None, now_ms()),
            )

    def delete_vector_log(self, path: str) -> None:
        with self._db(write=True) as db:
            db.execute("DELETE FROM vector_log WHERE path = ?", (path,))

    # ------------------------------------------------------- index failures

    def record_index_failure(self, scope: str, path: str, reason: str, *, sha256: Optional[str] = None) -> int:
        """Increment failure attempts for ``(scope, path)``; returns the new attempt count."""
        now = now_ms()
        with self._db(write=True) as db:
            db.execute(
                "INSERT INTO index_failures(scope, path, sha256, reason, attempts, updated_at) "
                "VALUES (?, ?, ?, ?, 1, ?) "
                "ON CONFLICT(scope, path) DO UPDATE SET "
                "sha256 = COALESCE(excluded.sha256, index_failures.sha256), "
                "reason = excluded.reason, "
                "attempts = index_failures.attempts + 1, "
                "updated_at = excluded.updated_at",
                (scope, path, sha256, reason[:240], now),
            )
            row = db.execute(
                "SELECT attempts FROM index_failures WHERE scope = ? AND path = ?",
                (scope, path),
            ).fetchone()
            return int(row["attempts"]) if row else 1

    def clear_index_failure(self, scope: str, path: str) -> None:
        with self._db(write=True) as db:
            db.execute("DELETE FROM index_failures WHERE scope = ? AND path = ?", (scope, path))

    def ignored_index_paths(self, scope: str, max_attempts: int = MAX_INDEX_FAILURES) -> set[str]:
        with self._db() as db:
            rows = db.execute(
                "SELECT path FROM index_failures WHERE scope = ? AND attempts >= ?",
                (scope, int(max_attempts)),
            ).fetchall()
        return {str(row["path"]) for row in rows}

    def index_failure_counts(self, max_attempts: int = MAX_INDEX_FAILURES) -> dict[str, int]:
        with self._db() as db:
            row = db.execute(
                "SELECT COUNT(*) AS total, "
                "SUM(CASE WHEN attempts >= ? THEN 1 ELSE 0 END) AS ignored "
                "FROM index_failures",
                (int(max_attempts),),
            ).fetchone()
        return {
            "total": int(row["total"] or 0) if row else 0,
            "ignored": int(row["ignored"] or 0) if row else 0,
        }

    def list_index_failures(self, limit: int = 50, max_attempts: int = MAX_INDEX_FAILURES) -> list[dict]:
        with self._db() as db:
            rows = db.execute(
                "SELECT scope, path, sha256, reason, attempts, updated_at "
                "FROM index_failures ORDER BY attempts DESC, updated_at DESC LIMIT ?",
                (max(1, int(limit or 50)),),
            ).fetchall()
        return [
            {
                "scope": str(r["scope"]),
                "path": str(r["path"]),
                "sha256": r["sha256"],
                "reason": str(r["reason"]),
                "attempts": int(r["attempts"]),
                "ignored": int(r["attempts"]) >= int(max_attempts),
                "updatedAt": int(r["updated_at"]),
            }
            for r in rows
        ]

    def reset_index_failures(self, scope: Optional[str] = None) -> int:
        with self._db(write=True) as db:
            if scope:
                return int(db.execute("DELETE FROM index_failures WHERE scope = ?", (scope,)).rowcount or 0)
            return int(db.execute("DELETE FROM index_failures").rowcount or 0)

    def history(self, limit: int = 30) -> dict:
        with self._db() as db:
            out = {name: [dict(row) for row in db.execute(f"SELECT * FROM {table} ORDER BY {key} DESC LIMIT ?", (limit,))]
                   for name, table, key in (("runs", "runs", "id"), ("changes", "reconcile_log", "id"), ("events", "events", "seq"))}
            out["vector_logs"] = [dict(row) for row in db.execute("SELECT * FROM vector_log ORDER BY updated_at DESC LIMIT ?", (limit,))]
            out["index_failures"] = [
                {
                    "scope": str(r["scope"]),
                    "path": str(r["path"]),
                    "sha256": r["sha256"],
                    "reason": str(r["reason"]),
                    "attempts": int(r["attempts"]),
                    "ignored": int(r["attempts"]) >= MAX_INDEX_FAILURES,
                    "updatedAt": int(r["updated_at"]),
                }
                for r in db.execute(
                    "SELECT scope, path, sha256, reason, attempts, updated_at "
                    "FROM index_failures ORDER BY attempts DESC, updated_at DESC LIMIT ?",
                    (limit,),
                ).fetchall()
            ]
            return out
