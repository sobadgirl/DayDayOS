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

from . import tasks
from .scope import Scope

VALID_KINDS = ("index", "dbase", "trash")
_INDEX_PRIORITY = {"stopping": 6, "running": 5, "started": 4, "error": 3, "stopped": 2, "interrupted": 1, "idle": 0}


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


def _index_snapshot(roots: list[Path], results: list[dict], *, last: Optional[dict] = None, deduplicated: bool = False) -> dict:
    if not results:
        return {
            "running": False, "status": "idle", "runs": 0, "stage": None, "done": None, "total": None,
            "current": None, "startedAt": None, "finishedAt": None, "checkedAt": None, "pending": None,
            "error": None, "last": last,
        }
    primary = max(results, key=lambda item: _INDEX_PRIORITY.get(item.get("status", "idle"), 0))
    status = str(primary.get("status") or "idle")
    running = any(item.get("status") in ("started", "running", "stopping") for item in results)
    pending_vals = [int(item["pending"]) for item in results if item.get("pending") is not None]
    snap = {
        "running": running,
        "status": status,
        "runs": sum(int(item.get("runs") or 0) for item in results),
        "stage": primary.get("stage"),
        "done": primary.get("done"),
        "total": primary.get("total"),
        "current": primary.get("current"),
        "startedAt": primary.get("startedAt"),
        "finishedAt": primary.get("finishedAt"),
        "checkedAt": primary.get("checkedAt"),
        "pending": sum(pending_vals) if pending_vals else None,
        "error": next((item.get("error") for item in results if item.get("error")), None),
        "last": last,
    }
    failures = [item.get("failures") for item in results if isinstance(item.get("failures"), dict)]
    if failures:
        snap["failures"] = {
            "total": sum(int(f.get("total") or 0) for f in failures),
            "ignored": sum(int(f.get("ignored") or 0) for f in failures),
        }
    if deduplicated:
        snap["deduplicated"] = True
    return snap


def _index_statuses(roots: list[Path]) -> list[dict]:
    return [tasks.status(root) for root in roots if root.is_dir()]


def trigger(
    roots: list[Path],
    kind: str,
    deny: Callable[[Path], bool] = lambda path: False,
    stamp: bool = True,
) -> dict:
    """Trigger one idempotent reconcile task for ``roots``.

    ``index`` delegates to the detached cross-process ``tasks`` runner (OS-locked with ``files.lock`` and
    ``tree.lock``). ``dbase`` and ``trash`` run as client-triggered single-flight threads.
    """
    if kind not in VALID_KINDS:
        raise ValueError(f"Unknown reconcile kind: {kind}")
    entry = _ensure_entry(roots, deny, stamp)
    if kind == "index":
        results = [tasks.trigger(root, source="web", stamp=stamp) for root in roots if root.is_dir()]
        deduplicated = bool(results) and all(item.get("status") == "running" for item in results)
        snap = _index_snapshot(roots, results, last=entry.scope.last, deduplicated=deduplicated)
        return {
            "kind": "index",
            **snap,
            "revision": entry.scope.revision,
            "pending": snap["pending"] if snap["pending"] is not None else len(entry.scope.pending),
        }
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


def stop(roots: list[Path]) -> dict:
    """Stop the detached ``index`` task for ``roots`` and return its snapshot."""
    results = [tasks.stop(root) for root in roots if root.is_dir()]
    with _lock:
        entry = _scopes.get(_key(roots))
        last = entry.scope.last if entry else None
        revision = entry.scope.revision if entry else 0
        fallback_pending = len(entry.scope.pending) if entry else 0
    snap = _index_snapshot(roots, results, last=last)
    return {"kind": "index", **snap, "revision": revision, "pending": snap["pending"] if snap["pending"] is not None else fallback_pending}


def resume(roots: list[Path], deny: Callable[[Path], bool] = lambda path: False, stamp: bool = True) -> dict:
    """Resume a stopped detached ``index`` task for ``roots`` and return its snapshot."""
    entry = _ensure_entry(roots, deny, stamp)
    results = [tasks.resume(root, source="web", stamp=stamp) for root in roots if root.is_dir()]
    snap = _index_snapshot(roots, results, last=entry.scope.last)
    return {
        "kind": "index",
        **snap,
        "revision": entry.scope.revision,
        "pending": snap["pending"] if snap["pending"] is not None else len(entry.scope.pending),
    }


def history(roots: list[Path], limit: int = 30) -> dict:
    """Return task run/change/event history from ``logs.sqlite`` for the primary root."""
    if not roots:
        return {"runs": [], "changes": [], "events": []}
    return tasks.history(roots[0], limit)


def watch(roots: list[Path], deny: Callable[[Path], bool] = lambda path: False, stamp: bool = True) -> dict:
    """Backward-compatible wrapper: triggers one detached ``index`` reconcile (NO Python timer loop)."""
    snap = trigger(roots, "index", deny=deny, stamp=stamp)
    return {
        "watching": False,
        "mode": "client-driven",
        **snap,
        "last": snap.get("last") or scope_for(roots, deny, stamp).last,
    }


def _vector_snapshot(roots: list[Path]) -> tuple[dict, Optional[dict]]:
    from . import vector_store

    if not roots:
        empty = _index_snapshot([], [])
        return empty, None
    results = [tasks.status(root, tasks.VECTORS) for root in roots if root.is_dir()]
    return _index_snapshot(roots, results), vector_store.stats(roots[0])


def vector_status(roots: list[Path]) -> dict:
    task_snap, vec_stats = _vector_snapshot(roots)
    return {"task": task_snap, "stats": vec_stats}


def vector_trigger(roots: list[Path]) -> dict:
    results = [tasks.trigger(root, tasks.VECTORS, source="web") for root in roots if root.is_dir()]
    deduplicated = bool(results) and all(item.get("status") == "running" for item in results)
    snap = _index_snapshot(roots, results, deduplicated=deduplicated)
    from . import vector_store
    return {"kind": "vectors", **snap, "stats": vector_store.stats(roots[0]) if roots else None}


def vector_stop(roots: list[Path]) -> dict:
    results = [tasks.stop(root, tasks.VECTORS) for root in roots if root.is_dir()]
    return {"kind": "vectors", **_index_snapshot(roots, results)}


def vector_resume(roots: list[Path]) -> dict:
    results = [tasks.resume(root, tasks.VECTORS, source="web") for root in roots if root.is_dir()]
    return {"kind": "vectors", **_index_snapshot(roots, results)}


def vector_retry_failed(roots: list[Path]) -> dict:
    results = [tasks.retry_failed_vectors(root, source="web") for root in roots if root.is_dir()]
    return {"kind": "vectors", **_index_snapshot(roots, results)}


def reconcile_retry_failed(roots: list[Path]) -> dict:
    results = [tasks.retry_failed_files(root, source="web") for root in roots if root.is_dir()]
    return {"kind": "index", **_index_snapshot(roots, results)}


def reconcile_status(roots: list[Path]) -> dict:
    """Snapshot of all three independent reconcile tasks (plus vector status) without starting any work."""
    from . import file_index

    index_results = _index_statuses(roots)
    stats_snap = file_index.cached_stats(roots[0]) if roots else None
    vector_snap, vec_stats = _vector_snapshot(roots)
    with _lock:
        entry = _scopes.get(_key(roots))
        index_snap = _index_snapshot(roots, index_results, last=entry.scope.last if entry else None)
        if entry is None:
            tasks_map = {
                "index": index_snap,
                "dbase": _TaskState().snapshot(),
                "trash": _TaskState().snapshot(),
            }
            return {
                "running": any(item["running"] for item in tasks_map.values()),
                "revision": 0,
                "pending": index_snap["pending"] if index_snap["pending"] is not None else 0,
                "stats": stats_snap,
                "vector": vector_snap,
                "vectorStats": vec_stats,
                "tasks": tasks_map,
            }
        tasks_map = {
            "index": index_snap,
            "dbase": entry.tasks["dbase"].snapshot(),
            "trash": entry.tasks["trash"].snapshot(),
        }
        return {
            "running": any(item["running"] for item in tasks_map.values()),
            "revision": entry.scope.revision,
            "pending": index_snap["pending"] if index_snap["pending"] is not None else len(entry.scope.pending),
            "stats": stats_snap,
            "vector": vector_snap,
            "vectorStats": vec_stats,
            "tasks": tasks_map,
        }


def state(roots: list[Path]) -> dict:
    """Backward-compatible status summary (no background polling loop)."""
    index_results = _index_statuses(roots)
    with _lock:
        entry = _scopes.get(_key(roots))
        index_snap = _index_snapshot(roots, index_results, last=entry.scope.last if entry else None)
        if entry is None:
            tasks_map = {
                "index": index_snap,
                "dbase": _TaskState().snapshot(),
                "trash": _TaskState().snapshot(),
            }
            return {
                "watching": False,
                "mode": "client-driven",
                "running": any(item["running"] for item in tasks_map.values()),
                "runs": index_snap["runs"],
                "error": index_snap["error"],
                "last": index_snap["last"],
                "tasks": tasks_map,
            }
        tasks_map = {
            "index": index_snap,
            "dbase": entry.tasks["dbase"].snapshot(),
            "trash": entry.tasks["trash"].snapshot(),
        }
        return {
            "watching": False,
            "mode": "client-driven",
            "running": any(item["running"] for item in tasks_map.values()),
            "runs": index_snap["runs"],
            "error": index_snap["error"],
            "last": entry.scope.last,
            "tasks": tasks_map,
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
