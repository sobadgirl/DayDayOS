"""Per-project multimodal vector database stored at ``<DAYDAYOS_HOME>/db/<project_id>/vectors.sqlite``.

- Derived from ``index.sqlite`` using ``(db_id, change_seq)`` waterline; never stored inside synced project folders.
- ``stats(root)`` uses plain stdlib ``sqlite3`` only (never touches ``vec`` virtual table), so Hermes Python 3.11
  can read progress/size/failure counts without ``sqlite_vec`` installed.
- Vector writes and cosine similarity searches load ``sqlite_vec`` and run inside the vector runtime Python.
- Vectors are stored quantized as ``int8[768]`` with ``distance_metric=cosine``, partitioned by ``kind``.
"""

from __future__ import annotations

import concurrent.futures
import os
import queue
import sqlite3
import tempfile
import threading
import time
from pathlib import Path
from typing import Any, Callable, Optional

from . import file_index, local_store, migrations, rules, settings as doc_settings, vector_chunks, vector_runtime
from .run_lock import RunLock
from .task_store import TaskStore, now_ms

SCHEMA_VERSION = 1
UNUSED_GRACE_MS = 7 * 24 * 60 * 60 * 1000
MAX_FAILURES = 3
LOCK_NAME = "vectors-db.lock"
COMMIT_BATCH_CHUNKS = 32
RESOURCE_BUDGET = 400  # background CPU/IO budget out of 1000 points so the machine stays snappy
RESOURCE_COST = {"text": 1, "image": 10, "pdf": 20, "audio": 30, "video": 100}
PREFETCH_WORKERS = 4
PREFETCH_BUFFER = 8
QUERY_PREFIX = "task: search result | query: "
ALL_KINDS = ("video", "image", "text", "pdf", "audio")
_CATEGORY_TO_KIND = {
    "md": "text",
    "txt": "text",
    "word": "text",
    "ppt": "text",
    "excel": "text",
    "dbase": "text",
    "image": "image",
    "pdf": "pdf",
    "video": "video",
    "audio": "audio",
}

_META_SCHEMA = """
CREATE TABLE IF NOT EXISTS paths (
    path TEXT PRIMARY KEY,
    sha256 TEXT NOT NULL,
    kind TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_paths_sha256 ON paths(sha256);
CREATE INDEX IF NOT EXISTS idx_paths_done ON paths(done);

CREATE TABLE IF NOT EXISTS chunks (
    rowid INTEGER PRIMARY KEY AUTOINCREMENT,
    sha256 TEXT NOT NULL,
    loc TEXT NOT NULL,
    chunk_sha256 TEXT NOT NULL,
    model TEXT NOT NULL,
    kind TEXT NOT NULL,
    start_sec REAL,
    end_sec REAL,
    page INTEGER,
    snippet TEXT,
    UNIQUE(sha256, loc, model)
);
CREATE INDEX IF NOT EXISTS idx_chunks_sha_model ON chunks(sha256, model);
CREATE INDEX IF NOT EXISTS idx_chunks_chunk_sha ON chunks(chunk_sha256, model);
CREATE INDEX IF NOT EXISTS idx_chunks_kind ON chunks(kind);

CREATE TABLE IF NOT EXISTS failures (
    sha256 TEXT NOT NULL,
    loc TEXT NOT NULL,
    reason TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 1,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY(sha256, loc)
);

CREATE TABLE IF NOT EXISTS unused (
    sha256 TEXT PRIMARY KEY,
    since_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""


def db_path_for(root: Path) -> Path:
    return local_store.project_for(root).folder / rules.VECTORS_DB_FILE_NAME


def _db_bytes(path: Path) -> int:
    total = 0
    for suffix in ("", "-wal", "-shm"):
        candidate = Path(f"{path}{suffix}")
        try:
            if candidate.is_file():
                total += candidate.stat().st_size
        except OSError:
            pass
    return total


def _open_meta_ro(db_path: Path) -> Optional[sqlite3.Connection]:
    if not db_path.is_file():
        return None
    try:
        conn = sqlite3.connect(f"{db_path.as_uri()}?mode=ro", uri=True, timeout=2.0)
        conn.row_factory = sqlite3.Row
        has_meta = conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='meta'").fetchone()
        if not has_meta:
            conn.close()
            return None
        return conn
    except sqlite3.DatabaseError:
        return None


def stats(root: Path) -> dict[str, Any]:
    """Read vector database statistics using plain stdlib ``sqlite3`` (safe in Hermes Python 3.11)."""
    rt = vector_runtime.detect()
    folder = local_store.project_for(root).folder if root.is_dir() else None
    db_path = folder / rules.VECTORS_DB_FILE_NAME if folder is not None else None
    exists = bool(db_path is not None and db_path.is_file())
    out: dict[str, Any] = {
        "available": rt.available,
        "reason": rt.reason,
        "exists": exists,
        "model": rt.model_version if rt.available else None,
        "backend": rt.backend,
        "chunks": 0,
        "doneFiles": 0,
        "totalFiles": 0,
        "failedChunks": 0,
        "unusedSha": 0,
        "vectorsBytes": _db_bytes(db_path) if db_path is not None else 0,
        "countsByKind": {},
    }
    if not exists or db_path is None:
        return out
    conn = _open_meta_ro(db_path)
    if conn is None:
        return out
    try:
        meta = {str(r["key"]): str(r["value"]) for r in conn.execute("SELECT key, value FROM meta").fetchall()}
        if meta.get("model_version"):
            out["model"] = meta["model_version"]
        out["chunks"] = int(conn.execute("SELECT COUNT(*) FROM chunks").fetchone()[0])
        out["doneFiles"] = int(conn.execute("SELECT COUNT(*) FROM paths WHERE done = 1").fetchone()[0])
        out["totalFiles"] = int(conn.execute("SELECT COUNT(*) FROM paths").fetchone()[0])
        out["failedChunks"] = int(conn.execute("SELECT COUNT(*) FROM failures WHERE attempts >= ?", (MAX_FAILURES,)).fetchone()[0])
        out["unusedSha"] = int(conn.execute("SELECT COUNT(*) FROM unused").fetchone()[0])
        by_kind: dict[str, int] = {}
        for row in conn.execute("SELECT kind, COUNT(*) AS c FROM chunks GROUP BY kind").fetchall():
            by_kind[str(row["kind"])] = int(row["c"])
        out["countsByKind"] = by_kind
    except sqlite3.DatabaseError:
        pass
    finally:
        conn.close()
    return out


def retry_failed(root: Path) -> int:
    """Clear stored failure rows and reset unfinished paths so failed files retry on next run."""
    db_path = db_path_for(root)
    if not db_path.is_file():
        return 0
    lock = RunLock(db_path.parent / LOCK_NAME)
    if not lock.acquire(wait=5.0):
        return 0
    try:
        conn = sqlite3.connect(str(db_path), timeout=5.0)
        try:
            failed_shas = [r[0] for r in conn.execute("SELECT DISTINCT sha256 FROM failures").fetchall()]
            deleted = conn.execute("DELETE FROM failures").rowcount
            for sha in failed_shas:
                conn.execute("UPDATE paths SET done = 0 WHERE sha256 = ?", (sha,))
            conn.commit()
            return int(deleted or 0)
        finally:
            conn.close()
    finally:
        lock.release()


# ------------------------------------------------------------------ sqlite-vec runtime helpers

def _load_vec(conn: sqlite3.Connection) -> None:
    import sqlite_vec  # type: ignore[import-not-found]
    conn.enable_load_extension(True)
    sqlite_vec.load(conn)


def _quantize_int8(vector: Any) -> bytes:
    import numpy as np  # type: ignore[import-not-found]
    arr = np.asarray(vector, dtype=np.float32).reshape(-1)
    norm = float(np.linalg.norm(arr))
    if norm > 0.0:
        arr = arr / norm
    q = np.clip(np.round(arr * 127.0), -127, 127).astype(np.int8)
    return q.tobytes()


_MIGRATIONS: tuple[migrations.Migration, ...] = ()


def _open_vec_rw(db_path: Path, *, dim: int, model_version: str) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path), timeout=10.0)
    conn.row_factory = sqlite3.Row
    _load_vec(conn)
    conn.execute("PRAGMA auto_vacuum = INCREMENTAL")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA synchronous = NORMAL")
    migrations.apply_migrations(
        conn,
        latest_version=SCHEMA_VERSION,
        base_sql=_META_SCHEMA,
        migrations=_MIGRATIONS,
        legacy_version=migrations.read_meta_version,
        min_supported_version=1,
    )
    conn.execute(
        f"CREATE VIRTUAL TABLE IF NOT EXISTS vec USING vec0("
        f"kind text partition key, emb int8[{int(dim)}] distance_metric=cosine)"
    )
    conn.execute("INSERT OR IGNORE INTO meta(key, value) VALUES ('schema_version', ?)", (str(SCHEMA_VERSION),))
    conn.execute("INSERT OR IGNORE INTO meta(key, value) VALUES ('model_version', ?)", (model_version,))
    conn.commit()
    return conn


def _open_vec_ro(db_path: Path) -> Optional[sqlite3.Connection]:
    if not db_path.is_file():
        return None
    try:
        conn = sqlite3.connect(f"{db_path.as_uri()}?mode=ro", uri=True, timeout=2.0)
        conn.row_factory = sqlite3.Row
        _load_vec(conn)
        has_vec = conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='vec'").fetchone()
        if not has_vec:
            conn.close()
            return None
        return conn
    except Exception:  # noqa: BLE001
        return None


class _ResourceBudget:
    """Weighted semaphore limiting concurrent CPU/IO prep by resource points (out of 1000)."""

    def __init__(self, limit: int = RESOURCE_BUDGET):
        self.limit = max(1, int(limit))
        self._used = 0
        self._cond = threading.Condition()

    def acquire(self, cost: int, should_stop: Optional[Callable[[], bool]] = None) -> bool:
        need = max(1, min(int(cost), self.limit))
        with self._cond:
            while self._used + need > self.limit:
                if should_stop and should_stop():
                    return False
                self._cond.wait(timeout=0.25)
            if should_stop and should_stop():
                return False
            self._used += need
            return True

    def release(self, cost: int) -> None:
        need = max(1, min(int(cost), self.limit))
        with self._cond:
            self._used = max(0, self._used - need)
            self._cond.notify_all()


def _default_pool_size(runtime: vector_runtime.VectorRuntime) -> int:
    raw = (os.environ.get("DAYDAYOS_VECTOR_ENGINES") or "").strip()
    if raw.isdigit():
        return max(1, min(int(raw), 3))
    return 2 if runtime.backend == "gpu" else 1


class LiteRTEmbedder:
    """Thread-safe pool of EmbeddingGemma 2 edge instances (``litert_lm.EmbeddingEngine``)."""

    def __init__(self, runtime: vector_runtime.VectorRuntime, *, pool_size: int = 1):
        if not runtime.available or not runtime.model:
            raise RuntimeError(runtime.reason or "向量运行时不可用。")
        self.runtime = runtime
        self.pool_size = max(1, int(pool_size))
        self._litert: Any = None
        self._engines: list[Any] = []
        self._free: queue.Queue[Any] = queue.Queue()
        self._init_lock = threading.Lock()
        self._created = 0

    def _create_engine(self) -> tuple[Any, Any]:
        import litert_lm as L  # type: ignore[import-not-found]
        if self.runtime.cache_dir:
            Path(self.runtime.cache_dir).mkdir(parents=True, exist_ok=True)
        backend_cls = getattr(L.Backend, self.runtime.backend.upper(), L.Backend.CPU)
        engine = L.EmbeddingEngine(
            self.runtime.model,
            backend=backend_cls(),
            vision_backend=backend_cls(),
            audio_backend=backend_cls(),
            cache_dir=self.runtime.cache_dir,
            max_input_length=2048,
        )
        return engine, L

    def _borrow(self) -> tuple[Any, Any]:
        try:
            return self._free.get_nowait(), self._litert
        except queue.Empty:
            pass
        with self._init_lock:
            if self._created < self.pool_size:
                engine, L = self._create_engine()
                self._litert = L
                self._engines.append(engine)
                self._created += 1
                return engine, L
        return self._free.get(), self._litert

    def _release(self, engine: Any) -> None:
        self._free.put(engine)

    def close(self) -> None:
        with self._init_lock:
            for engine in self._engines:
                try:
                    if hasattr(engine, "close"):
                        engine.close()
                except Exception:  # noqa: BLE001
                    pass
            self._engines.clear()
            self._created = 0

    def embed_query(self, query: str) -> bytes:
        engine, L = self._borrow()
        try:
            res = engine.compute_embedding(
                f"{QUERY_PREFIX}{query}",
                L.EmbeddingOptions(normalize=True),
            )
            return _quantize_int8(res.embedding)
        finally:
            self._release(engine)

    def embed_text(self, text: str) -> bytes:
        engine, L = self._borrow()
        try:
            res = engine.compute_embedding(text, L.EmbeddingOptions(normalize=True))
            return _quantize_int8(res.embedding)
        finally:
            self._release(engine)

    def embed_texts_parallel(self, texts: list[str]) -> list[bytes]:
        if not texts:
            return []
        if self.pool_size <= 1 or len(texts) < 2:
            return [self.embed_text(t) for t in texts]
        workers = min(self.pool_size, len(texts))
        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as ex:
            return list(ex.map(self.embed_text, texts))

    def embed_image(self, path: Path) -> bytes:
        engine, L = self._borrow()
        try:
            res = engine.compute_embedding(
                L.Content.ImageFile(str(path)),
                L.EmbeddingOptions(normalize=True, vision_tokens_per_image=140),
            )
            return _quantize_int8(res.embedding)
        finally:
            self._release(engine)

    def embed_audio(self, wav_path: Path) -> bytes:
        engine, L = self._borrow()
        try:
            res = engine.compute_embedding(
                L.Content.AudioFile(str(wav_path)),
                L.EmbeddingOptions(normalize=True),
            )
            return _quantize_int8(res.embedding)
        finally:
            self._release(engine)

    def embed_video_window(self, frames: list[Path], wav_path: Optional[Path]) -> bytes:
        engine, L = self._borrow()
        try:
            items = [L.Content.ImageFile(str(p)) for p in frames]
            if wav_path is not None:
                items.append(L.Content.AudioFile(str(wav_path)))
            res = engine.compute_embedding(
                items,
                L.EmbeddingOptions(normalize=True, vision_tokens_per_image=140),
            )
            return _quantize_int8(res.embedding)
        finally:
            self._release(engine)


def _index_db_path(root: Path) -> Path:
    return local_store.project_for(root).folder / rules.INDEX_DB_FILE_NAME


def _index_meta_and_files(root: Path) -> tuple[Optional[str], int, dict[str, tuple[str, int]]]:
    """Read ``(db_id, change_seq, {rel_path: (sha256, size)})`` from ``index.sqlite``."""
    idx_path = _index_db_path(root)
    conn = file_index._open_ro(idx_path)
    if conn is None:
        return None, 0, {}
    try:
        meta = {str(r["key"]): str(r["value"]) for r in conn.execute("SELECT key, value FROM meta").fetchall()}
        db_id = meta.get("db_id")
        change_seq = int(meta.get("change_seq") or 0)
        files: dict[str, tuple[str, int]] = {}
        for row in conn.execute("SELECT path, sha256, size FROM files WHERE sha256 IS NOT NULL AND sha256 != ''").fetchall():
            rel = str(row["path"])
            if vector_chunks.vector_kind_for(rel) is not None:
                files[rel] = (str(row["sha256"]), int(row["size"] or 0))
        return db_id, change_seq, files
    finally:
        conn.close()


def _record_failure(conn: sqlite3.Connection, sha256: str, loc: str, reason: str) -> None:
    now = now_ms()
    conn.execute(
        "INSERT INTO failures(sha256, loc, reason, attempts, updated_at) VALUES (?, ?, ?, 1, ?) "
        "ON CONFLICT(sha256, loc) DO UPDATE SET reason = excluded.reason, attempts = attempts + 1, updated_at = excluded.updated_at",
        (sha256, loc, reason[:240], now),
    )


def _failure_attempts(conn: sqlite3.Connection, sha256: str, loc: str) -> int:
    row = conn.execute("SELECT attempts FROM failures WHERE sha256 = ? AND loc = ?", (sha256, loc)).fetchone()
    return int(row[0]) if row else 0


def _reuse_chunk_blob(conn: sqlite3.Connection, chunk_sha256: str, model: str, kind: str) -> Optional[bytes]:
    row = conn.execute(
        "SELECT rowid FROM chunks WHERE chunk_sha256 = ? AND model = ? AND kind = ? LIMIT 1",
        (chunk_sha256, model, kind),
    ).fetchone()
    if row is None:
        return None
    vec_row = conn.execute("SELECT emb FROM vec WHERE rowid = ? AND kind = ?", (int(row[0]), kind)).fetchone()
    return bytes(vec_row[0]) if vec_row and vec_row[0] is not None else None


def _store_chunk(
    conn: sqlite3.Connection,
    *,
    sha256: str,
    loc: str,
    chunk_sha256: str,
    model: str,
    kind: str,
    emb_bytes: bytes,
    snippet: str = "",
    start_sec: Optional[float] = None,
    end_sec: Optional[float] = None,
    page: Optional[int] = None,
) -> None:
    existing = conn.execute(
        "SELECT rowid FROM chunks WHERE sha256 = ? AND loc = ? AND model = ?",
        (sha256, loc, model),
    ).fetchone()
    if existing is not None:
        old_id = int(existing[0])
        conn.execute("DELETE FROM vec WHERE rowid = ?", (old_id,))
        conn.execute(
            "UPDATE chunks SET chunk_sha256 = ?, kind = ?, start_sec = ?, end_sec = ?, page = ?, snippet = ? WHERE rowid = ?",
            (chunk_sha256, kind, start_sec, end_sec, page, snippet, old_id),
        )
        rowid = old_id
    else:
        rowid = conn.execute(
            "INSERT INTO chunks(sha256, loc, chunk_sha256, model, kind, start_sec, end_sec, page, snippet) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (sha256, loc, chunk_sha256, model, kind, start_sec, end_sec, page, snippet),
        ).lastrowid
    conn.execute(
        "INSERT INTO vec(rowid, kind, emb) VALUES (?, ?, vec_int8(?))",
        (int(rowid), kind, emb_bytes),
    )
    conn.execute("DELETE FROM failures WHERE sha256 = ? AND loc = ?", (sha256, loc))


def _drop_stale_locs(conn: sqlite3.Connection, sha256: str, model: str, keep_locs: set[str]) -> None:
    rows = conn.execute("SELECT rowid, loc FROM chunks WHERE sha256 = ? AND model = ?", (sha256, model)).fetchall()
    for row in rows:
        if str(row["loc"]) not in keep_locs:
            conn.execute("DELETE FROM vec WHERE rowid = ?", (int(row["rowid"]),))
            conn.execute("DELETE FROM chunks WHERE rowid = ?", (int(row["rowid"]),))


def _purge_unused(conn: sqlite3.Connection, now: int) -> int:
    cutoff = now - UNUSED_GRACE_MS
    stale = [str(r[0]) for r in conn.execute("SELECT sha256 FROM unused WHERE since_ms <= ?", (cutoff,)).fetchall()]
    if not stale:
        return 0
    for sha in stale:
        rowids = [int(r[0]) for r in conn.execute("SELECT rowid FROM chunks WHERE sha256 = ?", (sha,)).fetchall()]
        for rid in rowids:
            conn.execute("DELETE FROM vec WHERE rowid = ?", (rid,))
        conn.execute("DELETE FROM chunks WHERE sha256 = ?", (sha,))
        conn.execute("DELETE FROM failures WHERE sha256 = ?", (sha,))
        conn.execute("DELETE FROM unused WHERE sha256 = ?", (sha,))
    conn.commit()
    try:
        conn.execute("PRAGMA incremental_vacuum").fetchall()
    except sqlite3.OperationalError:
        pass
    return len(stale)


def sync_project(
    root: Path,
    *,
    runtime: Optional[vector_runtime.VectorRuntime] = None,
    embedder: Optional[Any] = None,
    should_stop: Optional[Callable[[], bool]] = None,
    on_progress: Optional[Callable[[int, int, str], None]] = None,
    include_video: Optional[bool] = None,
    deny: Optional[Callable[[Path], bool]] = None,
    cpu_monitor: Optional[Any] = None,
    on_cpu_state: Optional[Callable[[bool, str], None]] = None,
) -> dict[str, Any]:
    """Incrementally sync ``vectors.sqlite`` from ``index.sqlite`` (commits per chunk/file)."""
    root = Path(os.path.realpath(root))
    rt = runtime or vector_runtime.detect()
    if not rt.available:
        return {"skipped": True, "reason": rt.reason or "向量运行时不可用。", "processed": 0, "chunks": 0, "failed": 0, "stopped": False}
    if include_video is None:
        include_video = rt.backend == "gpu"
    cfg_bundle = doc_settings.load_settings(root)
    idx_cfg = cfg_bundle["effective"]["index"]
    vec_cfg = cfg_bundle["effective"]["vector"]
    combined_excludes = list(dict.fromkeys([*(idx_cfg.get("excludeDirs") or []), *(vec_cfg.get("excludeDirs") or [])]))
    type_order = list(vec_cfg.get("typeOrder") or doc_settings.DEFAULT_TYPE_ORDER)
    order_rank = {k: i for i, k in enumerate(type_order)}
    sort_within = str(vec_cfg.get("sortWithin") or "mtime_desc")
    model = rt.model_version
    project = local_store.project_for(root)
    db_path = project.folder / rules.VECTORS_DB_FILE_NAME
    task_store = TaskStore(project.folder)

    db_id, change_seq, idx_files = _index_meta_and_files(root)
    if db_id is None:
        return {"skipped": True, "reason": "文件索引库尚未建立。", "processed": 0, "chunks": 0, "failed": 0, "stopped": False}

    check_deny = deny or rules.default_deny()
    lock = RunLock(project.folder / LOCK_NAME)
    if not lock.acquire(wait=5.0):
        return {"skipped": True, "reason": "向量库正忙。", "processed": 0, "chunks": 0, "failed": 0, "stopped": False}

    own_embedder = embedder is None
    eng = embedder or LiteRTEmbedder(rt, pool_size=_default_pool_size(rt))
    conn = _open_vec_rw(db_path, dim=rt.dim, model_version=model)
    processed = 0
    added_chunks = 0
    failed_files = 0
    stopped = False
    try:
        meta = {str(r["key"]): str(r["value"]) for r in conn.execute("SELECT key, value FROM meta").fetchall()}
        existing_paths = {
            str(r["path"]): (str(r["sha256"]), int(r["done"]))
            for r in conn.execute("SELECT path, sha256, done FROM paths").fetchall()
        }
        now = now_ms()
        same_waterline = meta.get("index_id") == db_id and meta.get("change_seq") == str(change_seq) and meta.get("model_version") == model
        has_pending_rows = any(done == 0 for _, done in existing_paths.values())

        if not same_waterline or has_pending_rows:
            # Remove vanished paths and mark newly unreferenced fingerprints.
            vanished = set(existing_paths) - set(idx_files)
            for rel in vanished:
                conn.execute("DELETE FROM paths WHERE path = ?", (rel,))
                task_store.delete_vector_log(rel)
            if vanished:
                active_shas = {r[0] for r in conn.execute("SELECT DISTINCT sha256 FROM paths").fetchall()}
                chunk_shas = {r[0] for r in conn.execute("SELECT DISTINCT sha256 FROM chunks").fetchall()}
                for sha in chunk_shas - active_shas:
                    conn.execute("INSERT OR IGNORE INTO unused(sha256, since_ms) VALUES (?, ?)", (sha, now))

            # Insert/update current paths; immediately reuse already-computed fingerprints.
            done_shas = {
                str(r[0]) for r in conn.execute(
                    "SELECT DISTINCT sha256 FROM chunks WHERE model = ?", (model,)
                ).fetchall()
            }
            for rel, (sha, _size) in idx_files.items():
                conn.execute("DELETE FROM unused WHERE sha256 = ?", (sha,))
                prev = existing_paths.get(rel)
                if prev is not None and prev[0] == sha and prev[1] == 1:
                    continue
                kind = vector_chunks.vector_kind_for(rel)
                if kind is None:
                    continue
                if sha in done_shas and prev != (sha, 0):
                    # Verify previous failure didn't leave this sha half-finished.
                    has_partial = conn.execute(
                        "SELECT 1 FROM failures WHERE sha256 = ? AND attempts >= ? LIMIT 1", (sha, MAX_FAILURES)
                    ).fetchone()
                    conn.execute(
                        "INSERT INTO paths(path, sha256, kind, done, updated_at) VALUES (?, ?, ?, ?, ?) "
                        "ON CONFLICT(path) DO UPDATE SET sha256 = excluded.sha256, kind = excluded.kind, done = excluded.done, updated_at = excluded.updated_at",
                        (rel, sha, kind, 0 if has_partial else 1, now),
                    )
                else:
                    conn.execute(
                        "INSERT INTO paths(path, sha256, kind, done, updated_at) VALUES (?, ?, ?, 0, ?) "
                        "ON CONFLICT(path) DO UPDATE SET sha256 = excluded.sha256, kind = excluded.kind, done = 0, updated_at = excluded.updated_at",
                        (rel, sha, kind, now),
                    )
            conn.commit()

        # Gather unique pending (sha256, kind) -> representative rel path, honoring settings filters and priority order.
        pending_rows = conn.execute(
            "SELECT path, sha256, kind FROM paths WHERE done = 0"
        ).fetchall()
        idx_meta_map: dict[str, tuple[int, int]] = {}
        idx_ro = file_index._open_ro(_index_db_path(root))
        if idx_ro is not None:
            try:
                for irow in idx_ro.execute("SELECT path, size, mtime FROM files").fetchall():
                    idx_meta_map[str(irow["path"])] = (int(irow["size"] or 0), int(irow["mtime"] or 0))
            finally:
                idx_ro.close()

        by_sha: dict[str, tuple[str, str, int, int]] = {}
        for row in pending_rows:
            sha = str(row["sha256"])
            rel = str(row["path"])
            kind = str(row["kind"])
            if kind == "video" and not include_video:
                continue
            if not doc_settings.vector_type_enabled(rel, vec_cfg):
                continue
            if combined_excludes and doc_settings.is_excluded_rel(rel, combined_excludes):
                continue
            fsize, fmtime = idx_meta_map.get(rel, (0, 0))
            if kind == "text" and fsize > rules.MAX_VECTOR_TEXT_BYTES:
                continue
            if kind == "video" and vec_cfg.get("maxVideoMB"):
                if fsize > int(vec_cfg["maxVideoMB"]) * 1024 * 1024:
                    continue
            if kind == "audio" and vec_cfg.get("maxAudioMB"):
                if fsize > int(vec_cfg["maxAudioMB"]) * 1024 * 1024:
                    continue
            if sha not in by_sha:
                by_sha[sha] = (rel, kind, fsize, fmtime)

        def _sort_key(item: tuple[str, tuple[str, str, int, int]]) -> tuple:
            rel_p, k_name, fsize, fmtime = item[1]
            rank = order_rank.get(k_name, 9)
            if sort_within == "size_asc":
                return (rank, fsize, rel_p)
            if sort_within == "path_asc":
                return (rank, rel_p)
            return (rank, -fmtime, rel_p)

        queue_items = sorted(by_sha.items(), key=_sort_key)
        total = len(queue_items)
        if on_progress and total:
            on_progress(0, total, queue_items[0][1][0])

        # Resource-budgeted CPU/IO prefetch pipeline keeps GPU fed without saturating the machine.
        ready_q: queue.Queue[Any] = queue.Queue(maxsize=PREFETCH_BUFFER)
        stop_flag = threading.Event()
        budget = _ResourceBudget(RESOURCE_BUDGET)
        _SENTINEL = object()

        def _should_abort() -> bool:
            return stop_flag.is_set() or bool(should_stop and should_stop())

        def _wait_cpu() -> bool:
            if cpu_monitor is None:
                return not _should_abort()
            return bool(
                cpu_monitor.wait_if_busy(
                    _should_abort,
                    on_pause=(lambda label: on_cpu_state(True, label)) if on_cpu_state else None,
                    on_resume=(lambda: on_cpu_state(False, "")) if on_cpu_state else None,
                )
            )

        def _prepare_one(item: tuple[str, tuple[str, str, int, int]]) -> Optional[dict[str, Any]]:
            sha, (rel, kind, _fsize, _fmtime) = item
            cost = RESOURCE_COST.get(kind, 10)
            if not budget.acquire(cost, should_stop=_should_abort):
                return None
            td: Optional[tempfile.TemporaryDirectory] = None
            try:
                full_path = root / rel
                if not full_path.is_file() or check_deny(full_path):
                    return {"sha": sha, "rel": rel, "kind": kind, "missing": True, "td": None}
                fsize = full_path.stat().st_size
                if kind == "text":
                    return {"sha": sha, "rel": rel, "kind": kind, "specs": vector_chunks.chunk_text_file(full_path, fsize), "td": None}
                if kind == "image":
                    if vector_chunks.is_wxgf_file(full_path):
                        return {"sha": sha, "rel": rel, "kind": kind, "skipped_reason": "微信私有 wxgf 格式，暂不支持解码", "td": None}
                    td = tempfile.TemporaryDirectory(prefix="ddos-img-")
                    ready = vector_chunks.prepare_image_file(full_path, Path(td.name), min_px=int(vec_cfg.get("minImagePx") or 0))
                    skipped_tiny = False
                    if ready is None:
                        try:
                            from PIL import Image  # type: ignore[import-not-found]
                            with Image.open(full_path) as probe_img:
                                w, h = probe_img.size
                            min_px = int(vec_cfg.get("minImagePx") or 0)
                            if min_px > 0 and max(w, h) < min_px:
                                skipped_tiny = True
                        except Exception:  # noqa: BLE001
                            pass
                    return {"sha": sha, "rel": rel, "kind": kind, "image": ready, "skipped_tiny": skipped_tiny, "td": td}
                if kind == "pdf":
                    if not rt.pdftoppm or not rt.pdfinfo:
                        return {"sha": sha, "rel": rel, "kind": kind, "error": "缺少 pdftoppm/pdfinfo", "td": None}
                    raw_pages = vector_chunks.pdf_page_count(full_path, rt.pdfinfo)
                    max_pages = vec_cfg.get("maxPdfPages")
                    pages = min(raw_pages, int(max_pages)) if max_pages else raw_pages
                    return {"sha": sha, "rel": rel, "kind": kind, "pages": pages, "full_path": full_path, "td": None}
                if kind in ("video", "audio"):
                    if not rt.ffmpeg or not rt.ffprobe:
                        return {"sha": sha, "rel": rel, "kind": kind, "error": "缺少 ffmpeg/ffprobe", "td": None}
                    duration, has_audio = vector_chunks.media_probe(full_path, rt.ffprobe)
                    return {"sha": sha, "rel": rel, "kind": kind, "duration": duration, "has_audio": has_audio, "full_path": full_path, "td": None}
                return {"sha": sha, "rel": rel, "kind": kind, "td": None}
            except Exception as exc:  # noqa: BLE001
                if td is not None:
                    td.cleanup()
                return {"sha": sha, "rel": rel, "kind": kind, "error": f"{type(exc).__name__}: {str(exc)[:180]}", "td": None}
            finally:
                budget.release(cost)

        def _producer() -> None:
            try:
                if total == 0:
                    return
                with concurrent.futures.ThreadPoolExecutor(max_workers=PREFETCH_WORKERS) as ex:
                    in_flight: list[concurrent.futures.Future] = []
                    for item in queue_items:
                        if _should_abort():
                            break
                        in_flight.append(ex.submit(_prepare_one, item))
                        if len(in_flight) >= PREFETCH_WORKERS:
                            fut = in_flight.pop(0)
                            res = fut.result()
                            if res is not None:
                                while not _should_abort():
                                    try:
                                        ready_q.put(res, timeout=0.25)
                                        break
                                    except queue.Full:
                                        continue
                                else:
                                    if res.get("td") is not None:
                                        res["td"].cleanup()
                    for fut in in_flight:
                        res = fut.result()
                        if res is not None:
                            if _should_abort():
                                if res.get("td") is not None:
                                    res["td"].cleanup()
                            else:
                                while not _should_abort():
                                    try:
                                        ready_q.put(res, timeout=0.25)
                                        break
                                    except queue.Full:
                                        continue
                                else:
                                    if res.get("td") is not None:
                                        res["td"].cleanup()
            finally:
                while True:
                    try:
                        ready_q.put(_SENTINEL, timeout=0.25)
                        break
                    except queue.Full:
                        if stop_flag.is_set():
                            break

        producer = threading.Thread(target=_producer, name="ddos-vector-prefetch", daemon=True)
        producer.start()

        idx = 0
        try:
            while True:
                if not _wait_cpu():
                    stopped = True
                    stop_flag.set()
                    break
                try:
                    prepared = ready_q.get(timeout=0.25)
                except queue.Empty:
                    continue
                if prepared is _SENTINEL:
                    break
                idx += 1
                sha = prepared["sha"]
                rel = prepared["rel"]
                kind = prepared["kind"]
                td = prepared.get("td")
                started_file = now_ms()
                try:
                    if prepared.get("missing"):
                        conn.execute("DELETE FROM paths WHERE path = ?", (rel,))
                        conn.commit()
                        continue
                    if on_progress:
                        on_progress(idx - 1, total, rel)
                    if prepared.get("skipped_reason"):
                        conn.execute("UPDATE paths SET done = 1, updated_at = ? WHERE sha256 = ?", (now_ms(), sha))
                        conn.commit()
                        task_store.record_vector_log(rel, sha, 0, now_ms() - started_file, "skipped", prepared["skipped_reason"])
                        continue
                    if prepared.get("error"):
                        _record_failure(conn, sha, "*", prepared["error"])
                        conn.commit()
                        failed_files += 1
                        task_store.record_vector_log(rel, sha, 0, now_ms() - started_file, "error", prepared["error"])
                        continue
                    n_chunks, err = _embed_prepared(
                        conn, eng, rt, prepared, model, _should_abort, vec_cfg=vec_cfg, wait_cpu=_wait_cpu
                    )
                    if err == "__STOPPED__":
                        stopped = True
                        stop_flag.set()
                        break
                    if err is None:
                        conn.execute("UPDATE paths SET done = 1, updated_at = ? WHERE sha256 = ?", (now_ms(), sha))
                        conn.commit()
                        processed += 1
                        added_chunks += n_chunks
                        task_store.record_vector_log(rel, sha, n_chunks, now_ms() - started_file, "ok", None)
                    else:
                        failed_files += 1
                        task_store.record_vector_log(rel, sha, n_chunks, now_ms() - started_file, "error", err)
                except Exception as exc:  # noqa: BLE001 - single file failure must not stop batch
                    failed_files += 1
                    msg = f"{type(exc).__name__}: {str(exc)[:180]}"
                    _record_failure(conn, sha, "*", msg)
                    conn.commit()
                    task_store.record_vector_log(rel, sha, 0, now_ms() - started_file, "error", msg)
                finally:
                    if td is not None:
                        try:
                            td.cleanup()
                        except OSError:
                            pass
                if on_progress:
                    on_progress(idx, total, rel)
        finally:
            stop_flag.set()
            # Drain any leftover temp dirs queued by producer.
            while True:
                try:
                    leftover = ready_q.get_nowait()
                except queue.Empty:
                    break
                if leftover is not _SENTINEL and leftover.get("td") is not None:
                    try:
                        leftover["td"].cleanup()
                    except OSError:
                        pass
            producer.join(timeout=5.0)

        purged = _purge_unused(conn, now_ms())
        if not stopped:
            conn.execute("INSERT OR REPLACE INTO meta(key, value) VALUES ('index_id', ?)", (db_id,))
            conn.execute("INSERT OR REPLACE INTO meta(key, value) VALUES ('change_seq', ?)", (str(change_seq),))
            conn.execute("INSERT OR REPLACE INTO meta(key, value) VALUES ('model_version', ?)", (model,))
            conn.execute("INSERT OR REPLACE INTO meta(key, value) VALUES ('synced_at', ?)", (str(now_ms()),))
            conn.commit()
        return {
            "skipped": False,
            "stopped": stopped,
            "processed": processed,
            "chunks": added_chunks,
            "failed": failed_files,
            "purged": purged,
            "total": total,
        }
    finally:
        if own_embedder and hasattr(eng, "close"):
            eng.close()
        conn.close()
        lock.release()


def _embed_prepared(
    conn: sqlite3.Connection,
    eng: Any,
    rt: vector_runtime.VectorRuntime,
    prepared: dict[str, Any],
    model: str,
    should_stop: Callable[[], bool],
    *,
    vec_cfg: dict[str, Any],
    wait_cpu: Optional[Callable[[], bool]] = None,
) -> tuple[int, Optional[str]]:
    sha = prepared["sha"]
    kind = prepared["kind"]

    if kind == "text":
        specs: list[vector_chunks.ChunkSpec] = prepared.get("specs") or []
        if not specs:
            return 0, None
        keep: set[str] = set()
        reused: list[tuple[vector_chunks.ChunkSpec, bytes]] = []
        need_embed: list[vector_chunks.ChunkSpec] = []
        for spec in specs:
            keep.add(spec.loc)
            existing = conn.execute(
                "SELECT chunk_sha256 FROM chunks WHERE sha256 = ? AND loc = ? AND model = ?",
                (sha, spec.loc, model),
            ).fetchone()
            if existing is not None and str(existing[0]) == spec.chunk_sha256:
                continue
            blob = _reuse_chunk_blob(conn, spec.chunk_sha256, model, "text")
            if blob is not None:
                reused.append((spec, blob))
            else:
                need_embed.append(spec)
        # Write reused chunks in one transaction.
        pending_writes = 0
        for spec, blob in reused:
            _store_chunk(conn, sha256=sha, loc=spec.loc, chunk_sha256=spec.chunk_sha256, model=model, kind="text", emb_bytes=blob, snippet=spec.snippet)
            pending_writes += 1
        # Batch-embed missing chunks concurrently across the GPU engine pool.
        batch_size = COMMIT_BATCH_CHUNKS
        for start in range(0, len(need_embed), batch_size):
            if should_stop() or (wait_cpu is not None and not wait_cpu()):
                if pending_writes:
                    conn.commit()
                return len(keep), "__STOPPED__"
            chunk_slice = need_embed[start:start + batch_size]
            if hasattr(eng, "embed_texts_parallel"):
                blobs = eng.embed_texts_parallel([s.text or "" for s in chunk_slice])
            else:
                blobs = [eng.embed_text(s.text or "") for s in chunk_slice]
            for spec, blob in zip(chunk_slice, blobs):
                _store_chunk(conn, sha256=sha, loc=spec.loc, chunk_sha256=spec.chunk_sha256, model=model, kind="text", emb_bytes=blob, snippet=spec.snippet)
                pending_writes += 1
            conn.commit()
            pending_writes = 0
        _drop_stale_locs(conn, sha, model, keep)
        conn.commit()
        return len(keep), None

    if kind == "image":
        loc = "img"
        if _failure_attempts(conn, sha, loc) >= MAX_FAILURES:
            return 0, "多次失败已跳过"
        chunk_sha = vector_chunks.file_chunk_sha256(sha, loc)
        if conn.execute("SELECT 1 FROM chunks WHERE sha256 = ? AND loc = ? AND model = ?", (sha, loc, model)).fetchone():
            return 1, None
        if prepared.get("skipped_tiny"):
            return 0, None
        ready = prepared.get("image")
        if ready is None:
            _record_failure(conn, sha, loc, "无法解码图片")
            conn.commit()
            return 0, "无法解码图片"
        blob = eng.embed_image(ready)
        _store_chunk(conn, sha256=sha, loc=loc, chunk_sha256=chunk_sha, model=model, kind="image", emb_bytes=blob)
        return 1, None

    if kind == "pdf":
        pages = int(prepared.get("pages") or 0)
        full_path = prepared["full_path"]
        if pages <= 0:
            _record_failure(conn, sha, "*", "无法读取 PDF 页数")
            conn.commit()
            return 0, "无法读取 PDF 页数"
        done_pages = 0
        # Prefetch next PDF page render while GPU embeds the current page.
        todo_pages: list[int] = []
        for page in range(1, pages + 1):
            loc = f"page:{page}"
            if conn.execute("SELECT 1 FROM chunks WHERE sha256 = ? AND loc = ? AND model = ?", (sha, loc, model)).fetchone():
                done_pages += 1
            elif _failure_attempts(conn, sha, loc) < MAX_FAILURES:
                todo_pages.append(page)
        if not todo_pages:
            return done_pages, None

        def _render(pg: int) -> tuple[int, Optional[Path], tempfile.TemporaryDirectory]:
            td_p = tempfile.TemporaryDirectory(prefix="ddos-pdf-")
            return pg, vector_chunks.render_pdf_page(full_path, pg, Path(td_p.name), rt.pdftoppm or ""), td_p

        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:
            futs = [ex.submit(_render, pg) for pg in todo_pages[:4]]
            next_idx = 4
            for _ in range(len(todo_pages)):
                if should_stop():
                    conn.commit()
                    return done_pages, "__STOPPED__"
                fut = futs.pop(0)
                if next_idx < len(todo_pages):
                    futs.append(ex.submit(_render, todo_pages[next_idx]))
                    next_idx += 1
                page, img, td_p = fut.result()
                loc = f"page:{page}"
                try:
                    if img is None:
                        _record_failure(conn, sha, loc, "PDF 页面渲染失败")
                        continue
                    blob = eng.embed_image(img)
                    _store_chunk(conn, sha256=sha, loc=loc, chunk_sha256=vector_chunks.file_chunk_sha256(sha, loc), model=model, kind="pdf", emb_bytes=blob, page=page, snippet=f"第 {page} 页")
                    done_pages += 1
                    if done_pages % 8 == 0:
                        conn.commit()
                finally:
                    td_p.cleanup()
        conn.commit()
        return done_pages, None

    if kind in ("video", "audio"):
        duration = float(prepared.get("duration") or 0.0)
        has_audio = bool(prepared.get("has_audio"))
        full_path = prepared["full_path"]
        if duration <= 0:
            _record_failure(conn, sha, "*", "无法读取媒体时长")
            conn.commit()
            return 0, "无法读取媒体时长"
        if kind == "audio" and not has_audio:
            return 0, None
        max_min = vec_cfg.get("maxVideoMinutes") if kind == "video" else vec_cfg.get("maxAudioMinutes")
        over_mode = str(vec_cfg.get("videoOverLimit" if kind == "video" else "audioOverLimit") or "skip")
        win_sec = int(vec_cfg.get("videoWindowSec") or 30) if kind == "video" else 30
        max_sec: Optional[int] = None
        if max_min and over_mode != "unlimited":
            limit_sec = int(max_min) * 60
            if over_mode == "skip" and duration > limit_sec:
                return 0, None
            if over_mode == "truncate":
                max_sec = limit_sec
        windows = list(vector_chunks.iter_media_windows(duration, window_sec=win_sec, max_seconds=max_sec))
        done_windows = 0
        todo_wins: list[tuple[float, float]] = []
        for s_sec, e_sec in windows:
            loc = f"t:{int(s_sec)}-{int(e_sec)}"
            if conn.execute("SELECT 1 FROM chunks WHERE sha256 = ? AND loc = ? AND model = ?", (sha, loc, model)).fetchone():
                done_windows += 1
            elif _failure_attempts(conn, sha, loc) < MAX_FAILURES:
                todo_wins.append((s_sec, e_sec))
        if not todo_wins:
            return done_windows, None

        def _extract(win: tuple[float, float]) -> tuple[float, float, Any, tempfile.TemporaryDirectory]:
            s_sec, e_sec = win
            td_w = tempfile.TemporaryDirectory(prefix="ddos-media-")
            if kind == "audio":
                wav = vector_chunks.extract_audio_window(full_path, s_sec, e_sec, Path(td_w.name), rt.ffmpeg or "")
                return s_sec, e_sec, wav, td_w
            frames, wav = vector_chunks.extract_video_window(full_path, s_sec, e_sec, has_audio, Path(td_w.name), rt.ffmpeg or "", window_sec=win_sec)
            return s_sec, e_sec, (frames, wav), td_w

        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:
            futs = [ex.submit(_extract, w) for w in todo_wins[:3]]
            next_idx = 3
            for _ in range(len(todo_wins)):
                if should_stop():
                    conn.commit()
                    return done_windows, "__STOPPED__"
                fut = futs.pop(0)
                if next_idx < len(todo_wins):
                    futs.append(ex.submit(_extract, todo_wins[next_idx]))
                    next_idx += 1
                start_sec, end_sec, payload, td_w = fut.result()
                loc = f"t:{int(start_sec)}-{int(end_sec)}"
                try:
                    if kind == "audio":
                        wav = payload
                        if wav is None:
                            _record_failure(conn, sha, loc, "音频切片失败")
                            continue
                        blob = eng.embed_audio(wav)
                    else:
                        frames, wav = payload
                        if not frames and wav is None:
                            _record_failure(conn, sha, loc, "视频抽帧失败")
                            continue
                        blob = eng.embed_video_window(frames, wav)
                    _store_chunk(conn, sha256=sha, loc=loc, chunk_sha256=vector_chunks.file_chunk_sha256(sha, loc), model=model, kind=kind, emb_bytes=blob, start_sec=start_sec, end_sec=end_sec)
                    done_windows += 1
                    if done_windows % 4 == 0:
                        conn.commit()
                finally:
                    td_w.cleanup()
        conn.commit()
        return done_windows, None

    return 0, None


def _embed_one_file(
    conn: sqlite3.Connection,
    eng: Any,
    rt: vector_runtime.VectorRuntime,
    full_path: Path,
    rel: str,
    sha: str,
    kind: str,
    file_size: int,
    model: str,
    should_stop: Optional[Callable[[], bool]],
    *,
    vec_cfg: Optional[dict[str, Any]] = None,
) -> tuple[int, Optional[str]]:
    cfg = vec_cfg or doc_settings.DEFAULT_SETTINGS["vector"]
    if kind == "text":
        specs = vector_chunks.chunk_text_file(full_path, file_size)
        if not specs:
            return 0, None
        keep: set[str] = set()
        for spec in specs:
            if should_stop and should_stop():
                return len(keep), "__STOPPED__"
            keep.add(spec.loc)
            existing = conn.execute(
                "SELECT chunk_sha256 FROM chunks WHERE sha256 = ? AND loc = ? AND model = ?",
                (sha, spec.loc, model),
            ).fetchone()
            if existing is not None and str(existing[0]) == spec.chunk_sha256:
                continue
            blob = _reuse_chunk_blob(conn, spec.chunk_sha256, model, "text")
            if blob is None:
                blob = eng.embed_text(spec.text or "")
            _store_chunk(
                conn, sha256=sha, loc=spec.loc, chunk_sha256=spec.chunk_sha256,
                model=model, kind="text", emb_bytes=blob, snippet=spec.snippet,
            )
            conn.commit()
        _drop_stale_locs(conn, sha, model, keep)
        conn.commit()
        return len(keep), None

    if kind == "image":
        loc = "img"
        if _failure_attempts(conn, sha, loc) >= MAX_FAILURES:
            return 0, "多次失败已跳过"
        if vector_chunks.is_wxgf_file(full_path):
            return 0, None
        chunk_sha = vector_chunks.file_chunk_sha256(sha, loc)
        if conn.execute("SELECT 1 FROM chunks WHERE sha256 = ? AND loc = ? AND model = ?", (sha, loc, model)).fetchone():
            return 1, None
        with tempfile.TemporaryDirectory(prefix="ddos-img-") as td:
            ready = vector_chunks.prepare_image_file(full_path, Path(td), min_px=int(cfg.get("minImagePx") or 0))
            if ready is None:
                # Tiny image skipped intentionally (not an error); unreadable image logs failure.
                try:
                    from PIL import Image  # type: ignore[import-not-found]
                    with Image.open(full_path) as probe_img:
                        w, h = probe_img.size
                    min_px = int(cfg.get("minImagePx") or 0)
                    if min_px > 0 and max(w, h) < min_px:
                        return 0, None
                except Exception:  # noqa: BLE001
                    pass
                _record_failure(conn, sha, loc, "无法解码图片")
                conn.commit()
                return 0, "无法解码图片"
            blob = eng.embed_image(ready)
        _store_chunk(conn, sha256=sha, loc=loc, chunk_sha256=chunk_sha, model=model, kind="image", emb_bytes=blob)
        conn.commit()
        return 1, None

    if kind == "pdf":
        if not rt.pdftoppm or not rt.pdfinfo:
            return 0, "缺少 pdftoppm/pdfinfo"
        raw_pages = vector_chunks.pdf_page_count(full_path, rt.pdfinfo)
        max_pages = cfg.get("maxPdfPages")
        pages = min(raw_pages, int(max_pages)) if max_pages else raw_pages
        if pages <= 0:
            _record_failure(conn, sha, "*", "无法读取 PDF 页数")
            conn.commit()
            return 0, "无法读取 PDF 页数"
        done_pages = 0
        for page in range(1, pages + 1):
            if should_stop and should_stop():
                return done_pages, "__STOPPED__"
            loc = f"page:{page}"
            if conn.execute("SELECT 1 FROM chunks WHERE sha256 = ? AND loc = ? AND model = ?", (sha, loc, model)).fetchone():
                done_pages += 1
                continue
            if _failure_attempts(conn, sha, loc) >= MAX_FAILURES:
                continue
            with tempfile.TemporaryDirectory(prefix="ddos-pdf-") as td:
                img = vector_chunks.render_pdf_page(full_path, page, Path(td), rt.pdftoppm)
                if img is None:
                    _record_failure(conn, sha, loc, "PDF 页面渲染失败")
                    conn.commit()
                    continue
                blob = eng.embed_image(img)
            _store_chunk(
                conn, sha256=sha, loc=loc, chunk_sha256=vector_chunks.file_chunk_sha256(sha, loc),
                model=model, kind="pdf", emb_bytes=blob, page=page, snippet=f"第 {page} 页",
            )
            conn.commit()
            done_pages += 1
        return done_pages, None

    if kind in ("video", "audio"):
        if not rt.ffmpeg or not rt.ffprobe:
            return 0, "缺少 ffmpeg/ffprobe"
        duration, has_audio = vector_chunks.media_probe(full_path, rt.ffprobe)
        if duration <= 0:
            _record_failure(conn, sha, "*", "无法读取媒体时长")
            conn.commit()
            return 0, "无法读取媒体时长"
        if kind == "audio" and not has_audio:
            return 0, None
        max_min = cfg.get("maxVideoMinutes") if kind == "video" else cfg.get("maxAudioMinutes")
        over_mode = str(cfg.get("videoOverLimit" if kind == "video" else "audioOverLimit") or "skip")
        win_sec = int(cfg.get("videoWindowSec") or 30) if kind == "video" else 30
        max_sec: Optional[int] = None
        if max_min and over_mode != "unlimited":
            limit_sec = int(max_min) * 60
            if over_mode == "skip" and duration > limit_sec:
                return 0, None
            if over_mode == "truncate":
                max_sec = limit_sec
        done_windows = 0
        for start_sec, end_sec in vector_chunks.iter_media_windows(duration, window_sec=win_sec, max_seconds=max_sec):
            if should_stop and should_stop():
                return done_windows, "__STOPPED__"
            loc = f"t:{int(start_sec)}-{int(end_sec)}"
            if conn.execute("SELECT 1 FROM chunks WHERE sha256 = ? AND loc = ? AND model = ?", (sha, loc, model)).fetchone():
                done_windows += 1
                continue
            if _failure_attempts(conn, sha, loc) >= MAX_FAILURES:
                continue
            with tempfile.TemporaryDirectory(prefix="ddos-media-") as td:
                if kind == "audio":
                    wav = vector_chunks.extract_audio_window(full_path, start_sec, end_sec, Path(td), rt.ffmpeg)
                    if wav is None:
                        _record_failure(conn, sha, loc, "音频切片失败")
                        conn.commit()
                        continue
                    blob = eng.embed_audio(wav)
                else:
                    frames, wav = vector_chunks.extract_video_window(full_path, start_sec, end_sec, has_audio, Path(td), rt.ffmpeg, window_sec=win_sec)
                    if not frames and wav is None:
                        _record_failure(conn, sha, loc, "视频抽帧失败")
                        conn.commit()
                        continue
                    blob = eng.embed_video_window(frames, wav)
            _store_chunk(
                conn, sha256=sha, loc=loc, chunk_sha256=vector_chunks.file_chunk_sha256(sha, loc),
                model=model, kind=kind, emb_bytes=blob, start_sec=start_sec, end_sec=end_sec,
            )
            conn.commit()
            done_windows += 1
        return done_windows, None

    return 0, None


# ------------------------------------------------------------------ cosine search

MAX_SEMANTIC_RESULTS = 500


def search_vectors(
    root: Path,
    query_blob: bytes,
    *,
    category: Optional[str] = None,
    limit: int = 40,
    offset: int = 0,
    deny: Optional[Callable[[Path], bool]] = None,
) -> dict[str, Any]:
    """Search ``vectors.sqlite`` per kind with pagination up to 500 unique files, verifying against ``index.sqlite``."""
    root = Path(os.path.realpath(root))
    db_path = db_path_for(root)
    idx_path = _index_db_path(root)
    vec_conn = _open_vec_ro(db_path)
    if vec_conn is None:
        return {"items": [], "totalChunks": 0, "hasMore": False, "offset": max(0, int(offset or 0))}
    idx_conn = file_index._open_ro(idx_path)
    if idx_conn is None:
        vec_conn.close()
        return {"items": [], "totalChunks": 0, "hasMore": False, "offset": max(0, int(offset or 0))}
    check_deny = deny or rules.default_deny()
    cfg_bundle = doc_settings.load_settings(root)
    idx_cfg = cfg_bundle["effective"]["index"]
    vec_cfg = cfg_bundle["effective"]["vector"]
    combined_excludes = list(dict.fromkeys([*(idx_cfg.get("excludeDirs") or []), *(vec_cfg.get("excludeDirs") or [])]))
    try:
        total_chunks = int(vec_conn.execute("SELECT COUNT(*) FROM chunks").fetchone()[0])
        off = max(0, int(offset or 0))
        if total_chunks == 0 or off >= MAX_SEMANTIC_RESULTS:
            return {"items": [], "totalChunks": total_chunks, "hasMore": False, "offset": off}
        target_kind = _CATEGORY_TO_KIND.get(category) if category and category != "all" else None
        if category and category != "all" and target_kind is None:
            return {"items": [], "totalChunks": total_chunks, "hasMore": False, "offset": off}
        kinds = (target_kind,) if target_kind else ALL_KINDS
        page_cap = max(1, min(int(limit or 40), 100))
        total_cap = min(MAX_SEMANTIC_RESULTS, off + page_cap)
        per_kind_k = total_cap if target_kind else max(40, min(total_cap, 220))
        overfetch = min(max(per_kind_k * 2, 40), 600)
        results: list[dict[str, Any]] = []
        for kname in kinds:
            rows = vec_conn.execute(
                "SELECT c.sha256, c.loc, c.kind, c.start_sec, c.end_sec, c.page, c.snippet, v.distance "
                "FROM (SELECT rowid, distance FROM vec WHERE kind = ? AND emb match vec_int8(?) AND k = ?) v "
                "JOIN chunks c ON c.rowid = v.rowid "
                "ORDER BY v.distance",
                (kname, query_blob, overfetch),
            ).fetchall()
            seen_files: set[str] = set()
            kind_hits = 0
            for row in rows:
                sha = str(row["sha256"])
                path_rows = vec_conn.execute("SELECT path FROM paths WHERE sha256 = ?", (sha,)).fetchall()
                for prow in path_rows:
                    rel = str(prow["path"])
                    if rel in seen_files:
                        continue
                    f_row = idx_conn.execute(
                        "SELECT name, size, mtime, kind, sha256 FROM files WHERE path = ? AND sha256 = ?",
                        (rel, sha),
                    ).fetchone()
                    if f_row is None:
                        continue
                    cat = file_index.file_category(str(f_row["name"]), str(f_row["kind"]))
                    if category and category != "all" and cat != category:
                        continue
                    if not doc_settings.vector_type_enabled(rel, vec_cfg):
                        continue
                    if combined_excludes and doc_settings.is_excluded_rel(rel, combined_excludes):
                        continue
                    if check_deny(root / rel):
                        continue
                    seen_files.add(rel)
                    hit: dict[str, Any] = {
                        "path": rel,
                        "name": str(f_row["name"]),
                        "kind": str(row["kind"]),
                        "category": cat,
                        "score": round(max(0.0, 1.0 - float(row["distance"])), 3),
                        "loc": str(row["loc"]),
                        "size": int(f_row["size"] or 0),
                        "mtime": int(f_row["mtime"] or 0),
                    }
                    if row["snippet"]:
                        hit["snippet"] = str(row["snippet"])
                    if row["start_sec"] is not None:
                        hit["startSec"] = float(row["start_sec"])
                    if row["end_sec"] is not None:
                        hit["endSec"] = float(row["end_sec"])
                    if row["page"] is not None:
                        hit["page"] = int(row["page"])
                    results.append(hit)
                    kind_hits += 1
                    break
                if kind_hits >= per_kind_k:
                    break
        results.sort(key=lambda item: float(item.get("score") or 0.0), reverse=True)
        effective_total = min(len(results), MAX_SEMANTIC_RESULTS)
        page_items = results[off:off + page_cap]
        # Peek one extra item when per-kind limit might have more matching rows on subsequent pages.
        has_more = (effective_total > off + len(page_items)) or (
            total_cap < MAX_SEMANTIC_RESULTS
            and len(results) >= total_cap
            and off + len(page_items) < MAX_SEMANTIC_RESULTS
        )
        return {"items": page_items, "totalChunks": total_chunks, "hasMore": has_more, "offset": off}
    finally:
        idx_conn.close()
        vec_conn.close()
