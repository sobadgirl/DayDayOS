"""Holds per-project ``Scope`` instances and runs client-triggered, single-flight reconcile jobs.

No background timer loop lives in Python: every reconcile run is explicitly triggered by the client
(on its own schedule) through one of three independent tasks (``index``, ``dbase``, ``trash``). Each
``(project, kind)`` pair runs at most one execution at a time (single-flight) and is idempotent.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Optional

from .scope import Scope

VALID_KINDS = ("index", "dbase", "trash")


@dataclass
class _TaskState:
    running: bool = False
    status: str = "idle"  # idle | running | done | error
    runs: int = 0
    started_at: Optional[int] = None
    finished_at: Optional[int] = None
    error: Optional[str] = None
    last: Optional[dict] = None
    thread: Optional[threading.Thread] = None

    def snapshot(self, *, deduplicated: bool = False) -> dict:
        data = {
            "running": self.running,
            "status": self.status,
            "runs": self.runs,
            "startedAt": self.started_at,
            "finishedAt": self.finished_at,
            "error": self.error,
            "last": self.last,
        }
        if deduplicated:
            data["deduplicated"] = True
        return data


@dataclass
class _Entry:
    scope: Scope
    tasks: dict[str, _TaskState] = field(default_factory=lambda: {kind: _TaskState() for kind in VALID_KINDS})


_lock = threading.RLock()
_scopes: dict[tuple, _Entry] = {}


def _key(roots: list[Path]) -> tuple:
    return tuple(sorted(str(root) for root in roots))


def _ensure_entry(roots: list[Path], deny: Callable[[Path], bool] = lambda path: False, stamp: bool = True) -> _Entry:
    with _lock:
        key = _key(roots)
        entry = _scopes.get(key)
        if entry is None:
            entry = _scopes[key] = _Entry(Scope(roots, deny=deny, stamp=stamp))
        return entry


def scope_for(roots: list[Path], deny: Callable[[Path], bool] = lambda path: False, stamp: bool = True) -> Scope:
    """The shared scope for these project folders (created on first use)."""
    return _ensure_entry(roots, deny, stamp).scope


def _run_kind(entry: _Entry, kind: str) -> dict:
    if kind == "index":
        return entry.scope.reconcile_index()
    if kind == "dbase":
        return entry.scope.reconcile_dbase()
    if kind == "trash":
        return entry.scope.reconcile_trash()
    raise ValueError(f"Unknown reconcile kind: {kind}")


def trigger(
    roots: list[Path],
    kind: str,
    deny: Callable[[Path], bool] = lambda path: False,
    stamp: bool = True,
) -> dict:
    """Trigger one idempotent reconcile task for ``roots`` (single-flight per project and kind).

    Returns immediately without blocking on a full tree scan. If the same task is already running for this
    project, no duplicate thread is spawned and ``deduplicated: True`` is included in the response.
    """
    if kind not in VALID_KINDS:
        raise ValueError(f"Unknown reconcile kind: {kind}")
    entry = _ensure_entry(roots, deny, stamp)
    key = _key(roots)
    with _lock:
        task = entry.tasks[kind]
        if task.running:
            return {
                "kind": kind,
                **task.snapshot(deduplicated=True),
                "revision": entry.scope.revision,
                "pending": len(entry.scope.pending),
            }
        task.running = True
        task.status = "running"
        task.started_at = int(time.time() * 1000)
        task.error = None

        def worker() -> None:
            result: Optional[dict] = None
            err: Optional[str] = None
            try:
                result = _run_kind(entry, kind)
            except Exception as exc:  # noqa: BLE001 - a failing reconcile must not crash or leave task stuck
                err = f"{type(exc).__name__}: {exc}"
            finally:
                with _lock:
                    # Only update if this scope entry has not been replaced by stop_all().
                    if _scopes.get(key) is entry:
                        task.running = False
                        task.finished_at = int(time.time() * 1000)
                        task.runs += 1
                        if err is not None:
                            task.status = "error"
                            task.error = err
                        else:
                            task.status = "done"
                            task.error = None
                            task.last = result
                        task.thread = None

        thread = threading.Thread(target=worker, name=f"daydayos-reconcile-{kind}", daemon=True)
        task.thread = thread
        thread.start()
        return {
            "kind": kind,
            **task.snapshot(),
            "revision": entry.scope.revision,
            "pending": len(entry.scope.pending),
        }


def watch(roots: list[Path], deny: Callable[[Path], bool] = lambda path: False, stamp: bool = True) -> dict:
    """Backward-compatible wrapper: triggers one single-flight ``index`` reconcile (NO Python timer loop)."""
    snap = trigger(roots, "index", deny=deny, stamp=stamp)
    return {
        "watching": False,
        "mode": "client-driven",
        **snap,
        "last": snap.get("last") or scope_for(roots, deny, stamp).last,
    }


def reconcile_status(roots: list[Path]) -> dict:
    """Snapshot of all three independent reconcile tasks for ``roots`` without starting any work."""
    with _lock:
        entry = _scopes.get(_key(roots))
        if entry is None:
            return {
                "running": False,
                "revision": 0,
                "pending": 0,
                "tasks": {kind: _TaskState().snapshot() for kind in VALID_KINDS},
            }
        tasks = {kind: entry.tasks[kind].snapshot() for kind in VALID_KINDS}
        return {
            "running": any(entry.tasks[kind].running for kind in VALID_KINDS),
            "revision": entry.scope.revision,
            "pending": len(entry.scope.pending),
            "tasks": tasks,
        }


def state(roots: list[Path]) -> dict:
    """Backward-compatible status summary (no background polling loop)."""
    with _lock:
        entry = _scopes.get(_key(roots))
        if entry is None:
            return {"watching": False, "mode": "client-driven", "running": False, "tasks": {kind: _TaskState().snapshot() for kind in VALID_KINDS}}
        tasks = {kind: entry.tasks[kind].snapshot() for kind in VALID_KINDS}
        index_task = entry.tasks["index"]
        return {
            "watching": False,
            "mode": "client-driven",
            "running": any(entry.tasks[kind].running for kind in VALID_KINDS),
            "runs": index_task.runs,
            "error": index_task.error,
            "last": entry.scope.last,
            "tasks": tasks,
        }


def stop_all() -> None:
    """Wait briefly for any in-flight single-shot reconcile threads and forget every scope (tests, shutdown)."""
    with _lock:
        threads = [
            entry.tasks[kind].thread
            for entry in _scopes.values()
            for kind in VALID_KINDS
            if entry.tasks[kind].thread is not None
        ]
        _scopes.clear()
    for thread in threads:
        if thread is not None and thread.is_alive():
            thread.join(timeout=5)
