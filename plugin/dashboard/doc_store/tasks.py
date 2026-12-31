"""Background tasks that run in a process of their own: one at a time per project, to the end, until told to stop.

Whoever wants work done calls ``trigger`` and gets an answer at once: ``started``, or the state it is already in.
Works without Hermes: the app, the command line and a scheduler all use these functions. Whether a task is
running is never read from a stored flag but from its lock, which the system releases when the process dies.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path
from typing import Optional

from . import cpu_throttle, file_index, index, runlog, settings as doc_settings, vector_runtime, vector_store
from .errors import DocStoreError
from .local_store import Project, overlapping, project_for
from .rules import FILES_INDEX_NAME, MAX_FTS_TEXT_BYTES, default_deny
from .run_lock import RunLock, held
from .scope import Scope
from .task_store import ADDED, MODIFIED, REMOVED, TaskStore, now_ms

FILES = "files"  # walk the folders, stamp ids, bring .files.jsonl and the indexes made from it up to date
VECTORS = "vectors"  # build/update local vectors.sqlite with EmbeddingGemma 2 edge + sqlite-vec
TASKS = (FILES, VECTORS)

START_GRACE_MS = 10_000  # how long a launched process may take before another launch is allowed
QUIET_MS = 3_000  # changes arriving closer together than this are handled as one batch
MAX_WAIT_MS = 30_000
PROGRESS_SECONDS = 0.3
MAX_RETURNS = 3  # extra passes for documents too fresh to be given an id; one being typed in must not hold us forever

_children: list[subprocess.Popen] = []


class Stopped(Exception):
    """The user asked the task to stop."""


def _check(task: str) -> None:
    if task not in TASKS:
        raise DocStoreError(f"没有这个后台任务：{task}", 400)


def _gate(project: Project, task: str) -> Path:
    return project.folder / f"{task}.lock"


# ------------------------------------------------------------------------ what callers use


def status(root: Path, task: str = FILES) -> dict:
    """``idle`` / ``running`` / ``stopping`` / ``stopped`` / ``interrupted`` / ``error``, with progress and last result."""
    _check(task)
    project = project_for(root)
    store = TaskStore(project.folder)
    snap = _status(project, task, store.task(task), runs=store.runs_count(task))
    if task == FILES:
        snap["failures"] = store.index_failure_counts()
    return snap


def _status(project: Project, task: str, row: dict, *, runs: int = 0) -> dict:
    alive = held(_gate(project, task))
    requested, started, finished = (row.get(key) or 0 for key in ("requested_at", "started_at", "finished_at"))
    launching = requested > started and now_ms() - requested < START_GRACE_MS
    if alive or (launching and not row["stopped"]):
        state = "stopping" if row["stopped"] else "running"
    elif row["stopped"]:
        state = "stopped"
    elif started > finished:
        state = "interrupted"
    else:
        state = "error" if row.get("outcome") == "error" else "idle"
    return {
        "task": task, "status": state, "stage": row.get("stage") if alive else None,
        "done": row.get("done") if alive else None, "total": row.get("total") if alive else None,
        "current": row.get("current") if alive else None, "startedAt": row.get("started_at"),
        "finishedAt": row.get("finished_at"), "checkedAt": row.get("checked_at"), "pending": row.get("pending"),
        "error": row.get("error"), "runs": runs,
    }


def trigger(root: Path, task: str = FILES, *, source: str = "manual", stamp: bool = True) -> dict:
    """Make sure the task runs. Returns at once; a task that is running or stopped is only reported."""
    _check(task)
    if task == VECTORS:
        rt = vector_runtime.detect()
        if not rt.available:
            raise DocStoreError(rt.reason or "未配置语义检索运行时。", 503)
    project = project_for(root)
    store = TaskStore(project.folder)
    runs = store.runs_count(task)
    now = _status(project, task, store.task(task), runs=runs)
    if now["status"] in ("running", "stopping", "stopped"):
        return now
    if not store.claim_start(task, START_GRACE_MS):  # somebody else launched it, or stopped it, just now
        return _status(project, task, store.task(task), runs=store.runs_count(task))
    try:
        _spawn(project.root, task, source, stamp)
    except OSError as error:
        store.update(task, requested_at=None)
        runlog.failure(f"{task} {project.id} 启动失败", error)
        raise DocStoreError(f"后台任务启动失败：{error.strerror or error}", 500) from error
    return {**now, "status": "started", "error": None}


def stop(root: Path, task: str = FILES) -> dict:
    """End the task after the item in hand and keep it from starting again until ``resume``."""
    _check(task)
    project = project_for(root)
    store = TaskStore(project.folder)
    store.update(task, stopped=1, requested_at=None)
    runlog.write(f"{task} {project.id} 用户停止")
    return _status(project, task, store.task(task), runs=store.runs_count(task))


def resume(root: Path, task: str = FILES, *, source: str = "manual", stamp: bool = True) -> dict:
    """Undo ``stop`` and carry on."""
    _check(task)
    project = project_for(root)
    TaskStore(project.folder).update(task, stopped=0)
    runlog.write(f"{task} {project.id} 用户继续")
    return trigger(root, task, source=source, stamp=stamp)


def retry_failed_vectors(root: Path, *, source: str = "manual") -> dict:
    """Clear permanent failure rows in ``vectors.sqlite`` and resume vector indexing."""
    vector_store.retry_failed(root)
    return resume(root, VECTORS, source=source)


def retry_failed_files(root: Path, *, source: str = "manual") -> dict:
    """Clear file/FTS failure counts in ``logs.sqlite`` and resume file indexing."""
    project = project_for(root)
    TaskStore(project.folder).reset_index_failures()
    return resume(root, FILES, source=source)


def emit(root: Path, action: str, path: Path, old: Optional[Path] = None, *, source: str, actor: Optional[str] = None) -> int:
    """Write down that a file was changed by us. Starts nothing."""
    project = project_for(root)
    return TaskStore(project.folder).add_event(
        action, _relative(path, project.root), _relative(old, project.root) if old else None, source, actor)


def history(root: Path, limit: int = 30) -> dict:
    return TaskStore(project_for(root).folder).history(limit)


def _relative(path: Path, root: Path) -> str:
    try:
        return Path(path).relative_to(root).as_posix()
    except ValueError:
        raise DocStoreError("路径不在项目里。", 400) from None


def _spawn(root: Path, task: str, source: str, stamp: bool) -> None:
    """Start a background task detached, so it outlives the page, the command and Hermes itself."""
    _children[:] = [child for child in _children if child.poll() is None]
    package = Path(__file__).resolve().parent.parent
    if task == VECTORS:
        rt = vector_runtime.detect()
        if not rt.available or not rt.python:
            raise DocStoreError(rt.reason or "未配置语义检索运行时。", 503)
        command = [rt.python, "-m", "doc_store", "--root", str(root), "vector", "run", "--source", source]
    else:
        command = [sys.executable, "-m", "doc_store", "--root", str(root), *([] if stamp else ["--no-stamp"]),
                   "index", "run", "--source", source]
    log = runlog.path()
    log.parent.mkdir(parents=True, exist_ok=True)
    if sys.platform == "win32":
        detached = {"creationflags": subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP}
    else:
        detached = {"start_new_session": True}
    with log.open("ab") as output:
        # The working directory is the package's own: Python must not pick up modules lying in a user's project.
        child_env = vector_runtime.clean_env(pythonpath=str(package)) if task == VECTORS else {**os.environ, "PYTHONPATH": str(package)}
        _children.append(subprocess.Popen(command, cwd=package, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                          stderr=output, env=child_env, **detached))


# ------------------------------------------------------------------------ the process itself


def run(root: Path, task: str = FILES, *, source: str = "manual", stamp: bool = True, include_video: Optional[bool] = None) -> dict:
    """Do the work in this process, unless it is already being done. Ends when nothing is left to handle."""
    _check(task)
    project = project_for(root)
    store = TaskStore(project.folder)
    gate = RunLock(_gate(project, task))
    if task == VECTORS:
        if not gate.acquire(wait=1.0):
            return _status(project, task, store.task(task), runs=store.runs_count(task))
        try:
            if not store.task(task)["stopped"]:
                _run_vectors(project, store, source, include_video=include_video)
        finally:
            gate.release()
        return _status(project, task, store.task(task), runs=store.runs_count(task))
    while True:
        if not gate.acquire(wait=1.0):  # the wait outlasts a status check, which holds it for a moment
            return _status(project, task, store.task(task), runs=store.runs_count(task))
        try:
            if not store.task(task)["stopped"]:
                _passes(project, store, task, source, stamp)
        finally:
            gate.release()
        # Whoever spoke up between the last look and the release was told "running", so look once more:
        # a change recorded meanwhile, or a "resume" that arrived while the task was stopping.
        row = store.task(task)
        outcome = row.get("outcome")
        if row["stopped"] or outcome == "error" or (outcome == "done" and store.last_event()[0] <= row["event_seq"]):
            return _status(project, task, row, runs=store.runs_count(task))
        source = "event"


def _passes(project: Project, store: TaskStore, task: str, source: str, stamp: bool) -> None:
    runlog.write(f"{task} {project.id} 开始 来源={source}")
    store.update(task, started_at=now_ms(), heartbeat_at=now_ms(), stage="等待", error=None)
    returns = 0
    while True:
        outcome, waiting = _pass(project, store, task, source, stamp)
        if outcome == "done" and waiting and returns < MAX_RETURNS:
            returns += 1
            time.sleep(index.QUIET_SECONDS)
        elif outcome != "done" or store.last_event()[0] <= store.task(task)["event_seq"]:
            runlog.write(f"{task} {project.id} 结束 结果={outcome}")
            if task == FILES and outcome == "done":
                _maybe_trigger_vectors(project, store)
            return
        source = "event"


def _maybe_trigger_vectors(project: Project, store: TaskStore) -> None:
    """Keep vectors up to date when the project already opted in OR ``vector.autoRun`` is enabled."""
    if os.environ.get("DAYDAYOS_VECTOR_AUTO") == "off":
        return
    auto_env = os.environ.get("DAYDAYOS_VECTOR_AUTO") == "on"
    vec_db = vector_store.db_path_for(project.root)
    vec_auto = bool(doc_settings.load_settings(project.root)["effective"]["vector"].get("autoRun"))
    if not auto_env and not vec_auto and not vec_db.is_file():
        return
    if store.task(VECTORS)["stopped"]:
        return
    try:
        if vector_runtime.detect().available:
            trigger(project.root, VECTORS, source="event")
    except Exception as exc:  # noqa: BLE001 - never break files pass
        runlog.failure(f"{VECTORS} {project.id} 自动触发失败", exc)


def _run_vectors(project: Project, store: TaskStore, source: str, *, include_video: Optional[bool] = None) -> None:
    started = now_ms()
    cpu_throttle.lower_process_priority()
    monitor = cpu_throttle.SystemCpuMonitor()
    runlog.write(f"{VECTORS} {project.id} 开始 来源={source} (cpu_pause={monitor.thresholds.pause_percent:.0f}% cpu_resume={monitor.thresholds.resume_percent:.0f}%)")
    store.update(VECTORS, started_at=started, heartbeat_at=started, stage="等待其他项目", done=0, total=None, current=None, error=None)
    global_lock = RunLock(vector_runtime.global_lock_path())
    try:
        while not global_lock.acquire(wait=PROGRESS_SECONDS):
            _stop_if_asked(store, VECTORS)
        store.update(VECTORS, stage="建向量索引", heartbeat_at=now_ms())
        told = [0.0]

        def on_progress(done: int, total: int, rel_path: str) -> None:
            if time.monotonic() - told[0] >= PROGRESS_SECONDS or done == total:
                told[0] = time.monotonic()
                store.update(VECTORS, heartbeat_at=now_ms(), done=done, total=total, current=rel_path)

        def on_cpu_state(paused: bool, label: str) -> None:
            stage = f"高负载暂停（{label}）" if paused else "建向量索引"
            store.update(VECTORS, heartbeat_at=now_ms(), stage=stage)
            if paused:
                runlog.write(f"{VECTORS} {project.id} 低优先级暂停 {label}")
            else:
                runlog.write(f"{VECTORS} {project.id} 负载恢复，继续建向量索引")

        res = vector_store.sync_project(
            project.root,
            should_stop=lambda: bool(store.task(VECTORS)["stopped"]),
            on_progress=on_progress,
            include_video=include_video,
            cpu_monitor=monitor,
            on_cpu_state=on_cpu_state,
        )
        if res.get("skipped"):
            store.finish_run(VECTORS, source=source, outcome="done", started_at=started, counts={}, details=[], error=res.get("reason"))
            return
        outcome = "stopped" if res.get("stopped") else "done"
        err = f"{res['failed']} 个文件向量化失败" if res.get("failed") else None
        store.finish_run(
            VECTORS,
            source=source,
            outcome=outcome,
            started_at=started,
            counts={ADDED: int(res.get("processed") or 0)},
            details=[],
            error=err,
        )
        runlog.write(f"{VECTORS} {project.id} 结束 结果={outcome} 处理={res.get('processed')} 切片={res.get('chunks')} 失败={res.get('failed')}")
    except Stopped:
        store.finish_run(VECTORS, source=source, outcome="stopped", started_at=started, counts={}, details=[])
    except Exception as exc:  # noqa: BLE001
        store.finish_run(VECTORS, source=source, outcome="error", started_at=started, counts={}, details=[], error=runlog.describe(exc))
        runlog.failure(f"{VECTORS} {project.id} 出错", exc)
    finally:
        global_lock.release()


def _pass(project: Project, store: TaskStore, task: str, source: str, stamp: bool) -> tuple[str, int]:
    """One look at the whole project, written down however it ends: ``(outcome, documents still without an id)``."""
    started = now_ms()
    work = _FilesPass(project, store, stamp)
    trees = [RunLock(folder / "tree.lock") for folder in overlapping(project)]
    try:
        try:
            _settle(store, task)
            for tree in trees:  # always in the same order, so two projects cannot wait for each other
                while not tree.acquire(wait=PROGRESS_SECONDS):
                    _stop_if_asked(store, task)
            started = now_ms()
            seq = store.last_event()[0]
            store.update(task, started_at=started, heartbeat_at=started, stage="核对文件")
            pending = work.reconcile()
        finally:
            for tree in trees:
                tree.release()
        if not work.report.get("截断"):
            work.index_content()
    except Stopped:
        counts, details = work.changes(partial=True)
        store.finish_run(task, source=source, outcome="stopped", started_at=started, counts=counts, details=details)
        return "stopped", 0
    except Exception as error:  # noqa: BLE001 - whatever went wrong is the result of this pass
        counts, details = work.changes(partial=True)
        store.finish_run(task, source=source, outcome="error", started_at=started, counts=counts, details=details,
                         error=runlog.describe(error))
        runlog.failure(f"{task} {project.id} 出错", error)
        return "error", 0
    cut = work.report["截断"]
    note = f"文件太多，只核对了前 {work.scope.max_files} 个" if (cut and work.scope.max_files is not None) else None
    if note:
        runlog.write(f"{task} {project.id} {note}", "WARN")
    counts, details = work.changes(partial=cut)
    store.finish_run(task, source=source, outcome="done", started_at=started, counts=counts, details=details, error=note,
                     event_seq=seq, pending=pending)
    return "done", work.report["待补编号"]


def _stop_if_asked(store: TaskStore, task: str) -> None:
    if store.task(task)["stopped"]:
        raise Stopped


def _settle(store: TaskStore, task: str) -> None:
    """Let a burst of changes finish, so saving fifteen files is one batch."""
    deadline = now_ms() + MAX_WAIT_MS
    while True:
        _stop_if_asked(store, task)
        seq, last = store.last_event()
        left = min(last + QUIET_MS, deadline) - now_ms()
        if seq <= store.task(task)["event_seq"] or left <= 0:
            return
        time.sleep(min(left / 1000, PROGRESS_SECONDS))


class _FilesPass:
    """One reconcile of ``.files.jsonl`` and what it changed, also when it was cut short."""

    def __init__(self, project: Project, store: TaskStore, stamp: bool):
        self.project, self.store = project, store
        self.idx_cfg = doc_settings.load_settings(project.root)["effective"]["index"]
        base_deny = default_deny()
        exclude_dirs = list(self.idx_cfg.get("excludeDirs") or [])
        root_real = Path(os.path.realpath(project.root))

        def _deny(path: Path) -> bool:
            if base_deny(path):
                return True
            if exclude_dirs:
                try:
                    rel = Path(os.path.realpath(path)).relative_to(root_real).as_posix()
                    if doc_settings.is_excluded_rel(rel, exclude_dirs):
                        return True
                except ValueError:
                    pass
            return False

        self.deny = _deny
        effective_stamp = bool(stamp and self.idx_cfg.get("autoStamp", True))
        self.scope = Scope([project.root], deny=self.deny, stamp=effective_stamp)
        self.scope.on_folder = self._on_folder
        self.known = _manifest(project.root)
        self.before: dict[Path, dict[str, dict]] = {}
        self.visited: list[Path] = []
        self.stamps: list[list[tuple[Path, str]]] = []
        self.report: dict = {}
        self._told = 0.0

    def reconcile(self) -> int:
        self.report = self.scope.reconcile_index(log_journal=False)
        if not self.report.get("截断"):
            file_index.sync_from_manifest(self.project.root, deny=self.deny)
        return self.report["待处理"]

    def index_content(self) -> None:
        self.store.update(FILES, heartbeat_at=now_ms(), stage="建全文索引", done=0, total=None, current=None)
        self._told = 0.0

        def on_progress(done: int, total: int, rel_path: str) -> None:
            if time.monotonic() - self._told >= PROGRESS_SECONDS or done == total:
                self._told = time.monotonic()
                self.store.update(FILES, heartbeat_at=now_ms(), done=done, total=total, current=rel_path)

        fts_types = set(self.idx_cfg.get("ftsTypes") or doc_settings.SUPPORTED_FTS_TYPES)
        ignored_fts = self.store.ignored_index_paths("fts")

        def on_file_failure(rel_path: str, reason: str, sha256: Optional[str]) -> None:
            self.store.record_index_failure("fts", rel_path, reason, sha256=sha256)

        def on_file_success(rel_path: str) -> None:
            if rel_path in ignored_fts:
                return
            self.store.clear_index_failure("fts", rel_path)

        result = file_index.index_content(
            self.project.root,
            deny=self.deny,
            should_stop=lambda: bool(self.store.task(FILES)["stopped"]),
            on_progress=on_progress,
            fts_types=fts_types,
            max_doc_bytes=MAX_FTS_TEXT_BYTES,
            exclude_dirs=list(self.idx_cfg.get("excludeDirs") or []),
            ignored_paths=ignored_fts,
            on_file_failure=on_file_failure,
            on_file_success=on_file_success,
        )
        self.report["全文索引"] = result
        if result.get("stopped"):
            raise Stopped

    def _on_folder(self, folder: Path, stamped: list[tuple[Path, str]]) -> None:
        if not self.stamps or self.stamps[-1] is not stamped:
            self.stamps.append(stamped)
            self.visited = []  # the walk starts over after something was renamed
        name = _relative(folder, self.project.root)
        if time.monotonic() - self._told >= PROGRESS_SECONDS:
            self._told = time.monotonic()
            _stop_if_asked(self.store, FILES)
            done_count = len(self.visited)
            total_count = max(len(self.known), done_count) or None
            self.store.update(FILES, heartbeat_at=now_ms(), done=done_count, total=total_count, current=name)
        self.visited.append(folder)
        if folder not in self.before:
            # A folder new to this place counts as added even when it was moved here together with its old cache.
            # Without a manifest an earlier first run was cut short, and the caches say how far it had come.
            self.before[folder] = index.read_index(folder) if name in self.known or not self.known else {}

    def changes(self, *, partial: bool) -> tuple[dict[str, int], list[tuple[str, str, Optional[str]]]]:
        """``(counts, details)``; a pass that ended early only speaks for the folders it had read."""
        root = self.project.root
        after = {folder: index.read_index(folder) for folder in self.visited} if partial else self.scope.folders
        counts = {ADDED: 0, MODIFIED: 0, REMOVED: 0}
        details: list[tuple[str, str, Optional[str]]] = []
        for folder, new in after.items():
            old = self.before.get(folder, {})
            for name in {**old, **new}:
                left, right = old.get(name), new.get(name)
                if (right or left)["类型"] == index.FOLDER or _seen(left) == _seen(right):
                    continue
                action = ADDED if left is None else REMOVED if right is None else MODIFIED
                counts[action] += 1
                details.append((action, _relative(folder / name, root), None))
        if not partial:
            present = {_relative(folder, root) for folder in after}
            for name in sorted(set(self.known) - present):  # its files went with it; only their number is still known
                counts[REMOVED] += self.known[name]
                details.append((REMOVED, name + "/", f"文件夹，原有 {self.known[name]} 个文件"))
        stamped = [pair for walk in self.stamps for pair in walk]
        details += [("补编号", _relative(path, root), doc_id) for path, doc_id in stamped]
        details += [("同名跟随", _relative(Path(item["到"]), root), _relative(Path(item["从"]), root))
                    for item in self.report.get("自动改名", ())]
        details += [("认领同名文件夹", _relative(Path(item["文件夹"]), root), item["id"])
                    for item in self.report.get("自动认领", ())]
        return counts, details


def _manifest(root: Path) -> dict[str, int]:
    """``{folder: number of files directly in it}`` as of the last complete pass; the project itself is ``.``."""
    try:
        lines = index.split_jsonl((root / FILES_INDEX_NAME).read_text(encoding="utf-8"))[1:]
        rows = {row["dir"] or ".": row["count"] for row in map(json.loads, (line for line in lines if line))}
    except (OSError, ValueError, KeyError, TypeError):
        return {}
    files = dict(rows)
    for name in rows:  # a folder's count includes its sub-folders
        parent = Path(name).parent.as_posix()
        if name != "." and parent in files:
            files[parent] -= 1
    return files


def _seen(entry: Optional[dict]) -> Optional[tuple]:
    return entry and (entry.get("修改"), entry.get("大小"), entry["类型"])
