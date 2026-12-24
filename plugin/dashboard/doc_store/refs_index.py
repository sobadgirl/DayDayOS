"""Disposable per-project reference index stored at ``<root>/.daydayos/refs.sqlite``.

Distinct from ``<root>/.daydayos/dbase.sqlite`` (which powers ``.dbase`` structured queries, schema coercion,
formulas, and aggregates): ``refs.sqlite`` is the unified project-wide reference graph derived strictly from
doc-bearing ``.files.jsonl`` shards listed in ``<root>/.files.index.jsonl``.

Properties:
- Never reads or parses raw ``.md`` / ``.dbase`` source files; relies solely on shard caches.
- Only ingests doc-bearing shards (``docs > 0``) and skips unchanged shards via ``(mtimeNs, size, rev)``
  and header ``rootHash``, so nested-project updates only re-ingest the changed shards.
- Safe to delete or corrupt at any time; rebuilt automatically from shards.
"""

from __future__ import annotations

import json
import os
import sqlite3
import threading
import time
from contextlib import closing
from pathlib import Path
from typing import Any, Iterable, Optional
from urllib.parse import unquote

from . import dbase_refs, index, rules

SCHEMA_VERSION = "1"
_LOCKS_GUARD = threading.Lock()
_LOCKS: dict[str, threading.Lock] = {}

_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS shards (
    dir TEXT PRIMARY KEY,
    mtime_ns INTEGER NOT NULL,
    size INTEGER NOT NULL,
    rev TEXT NOT NULL,
    docs_count INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS nodes (
    path TEXT PRIMARY KEY,
    doc_id TEXT,
    folder TEXT NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    mtime INTEGER NOT NULL,
    size INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_nodes_id ON nodes(doc_id);
CREATE INDEX IF NOT EXISTS idx_nodes_folder ON nodes(folder);

CREATE TABLE IF NOT EXISTS refs (
    src_path TEXT NOT NULL,
    src_id TEXT,
    src_kind TEXT NOT NULL,
    ref_kind TEXT NOT NULL,
    target_kind TEXT NOT NULL,
    target TEXT NOT NULL,
    target_id TEXT,
    raw TEXT NOT NULL,
    field TEXT
);
CREATE INDEX IF NOT EXISTS idx_refs_src_path ON refs(src_path);
CREATE INDEX IF NOT EXISTS idx_refs_target ON refs(target);
CREATE INDEX IF NOT EXISTS idx_refs_target_id ON refs(target_id);
CREATE INDEX IF NOT EXISTS idx_refs_target_kind ON refs(target_kind);

CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""


def _db_lock(db_path: Path) -> threading.Lock:
    key = str(db_path)
    with _LOCKS_GUARD:
        lock = _LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _LOCKS[key] = lock
        return lock


def refs_db_path(root: Path) -> Path:
    return root / rules.STATE_DIR / rules.REFS_DB_FILE_NAME


def _reset_db_files(db_path: Path) -> None:
    for suffix in ("", "-wal", "-shm"):
        try:
            Path(f"{db_path}{suffix}").unlink(missing_ok=True)
        except OSError:
            pass


def _open_rw(db_path: Path) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path), timeout=5.0)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA synchronous=NORMAL")
        conn.executescript(_SCHEMA_SQL)
        row = conn.execute("SELECT value FROM meta WHERE key = 'schema_version'").fetchone()
        if row is not None and str(row["value"]) != SCHEMA_VERSION:
            conn.close()
            _reset_db_files(db_path)
            conn = sqlite3.connect(str(db_path), timeout=5.0)
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("PRAGMA synchronous=NORMAL")
            conn.executescript(_SCHEMA_SQL)
        conn.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', ?)", (SCHEMA_VERSION,))
    except sqlite3.DatabaseError:
        conn.close()
        _reset_db_files(db_path)
        conn = sqlite3.connect(str(db_path), timeout=5.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA synchronous=NORMAL")
        conn.executescript(_SCHEMA_SQL)
        conn.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', ?)", (SCHEMA_VERSION,))
    return conn


def _rel_under(path: Path, root: Path) -> Optional[str]:
    try:
        norm_path = Path(os.path.normpath(path))
        if norm_path == root:
            return ""
        if norm_path.is_relative_to(root):
            return norm_path.relative_to(root).as_posix()
        real_path = Path(os.path.realpath(path))
        if real_path == root:
            return ""
        if real_path.is_relative_to(root):
            return real_path.relative_to(root).as_posix()
    except OSError:
        return None
    return None


def _read_manifest(root: Path) -> tuple[Optional[dict[str, Any]], list[dict[str, Any]]]:
    manifest_path = root / rules.FILES_INDEX_NAME
    if not manifest_path.is_file():
        return None, []
    try:
        lines = manifest_path.read_text(encoding="utf-8").splitlines()
    except (OSError, UnicodeDecodeError):
        return None, []
    header: Optional[dict[str, Any]] = None
    rows: list[dict[str, Any]] = []
    for pos, line in enumerate(lines):
        try:
            record = json.loads(line)
        except ValueError:
            continue
        if not isinstance(record, dict):
            continue
        if pos == 0 and "版本" in record:
            if record["版本"] != index.VERSION:
                return None, []
            header = record
            continue
        if isinstance(record.get("dir"), str):
            rows.append(record)
    return header, rows


def _extract_shard_rows(
    root: Path,
    rel_dir: str,
    entries: dict[str, dict],
) -> tuple[list[tuple], list[tuple]]:
    folder = root / rel_dir if rel_dir else root
    nodes: list[tuple] = []
    refs: list[tuple] = []
    for name, entry in entries.items():
        if not isinstance(entry, dict) or entry.get("类型") != index.DOC:
            continue
        rel_path = name if not rel_dir else f"{rel_dir}/{name}"
        doc_path = folder / name
        doc_id = entry.get("_id") if isinstance(entry.get("_id"), str) and entry.get("_id") else None
        is_db = rules.is_database(name)
        src_kind = "dbase" if is_db else "md"
        mtime = int(entry.get("修改") or 0)
        size = int(entry.get("大小") or 0)
        nodes.append((rel_path, doc_id, rel_dir, name, src_kind, mtime, size))

        if is_db:
            for item in entry.get("引用") or ():
                if not isinstance(item, dict):
                    continue
                ref_kind = str(item.get("kind") or "")
                target_kind = str(item.get("targetKind") or "")
                raw = str(item.get("raw") or "")
                field = str(item["field"]) if isinstance(item.get("field"), str) and item.get("field") else None
                target_id = str(item["id"]) if isinstance(item.get("id"), str) and item.get("id") else None
                if target_kind in ("glob", "regex"):
                    refs.append((rel_path, doc_id, src_kind, ref_kind, target_kind, raw, target_id, raw, field))
                elif target_kind == "dbase":
                    resolved = dbase_refs.resolve_dbase_ref_path(raw, root, doc_path)
                    target_rel = _rel_under(resolved[0], root) if resolved is not None else None
                    if target_rel is not None:
                        refs.append((rel_path, doc_id, src_kind, ref_kind, "dbase", target_rel, target_id, raw, field))
                    elif target_id:
                        refs.append((rel_path, doc_id, src_kind, ref_kind, "dbase", "", target_id, raw, field))
                elif target_kind == "folder":
                    raw_path = str(item.get("path") if item.get("path") is not None else raw)
                    target_rel = dbase_refs.resolve_folder_token(raw_path, root, doc_path)
                    if target_rel is not None:
                        refs.append((rel_path, doc_id, src_kind, ref_kind, "folder", target_rel, target_id, raw, field))
        else:
            embed_links = {
                unquote(item.get("link", ""))
                for item in (entry.get("嵌入") or ())
                if isinstance(item, dict) and isinstance(item.get("link"), str)
            }
            for item in entry.get("出链") or ():
                if not isinstance(item, dict) or not isinstance(item.get("路径"), str):
                    continue
                written = item["路径"]
                target_id = item.get("id") if isinstance(item.get("id"), str) and item.get("id") else None
                raw_target = Path(os.path.normpath(folder / written))
                target_rel = _rel_under(raw_target, root)
                if target_rel is None and not target_id:
                    continue
                ref_kind = "embed" if written in embed_links else "link"
                refs.append((
                    rel_path,
                    doc_id,
                    src_kind,
                    ref_kind,
                    "file",
                    target_rel or "",
                    target_id,
                    written,
                    None,
                ))
    return nodes, refs


def sync_from_manifest(root: Path) -> dict[str, Any]:
    """Incrementally sync ``<root>/.daydayos/refs.sqlite`` from ``<root>/.files.index.jsonl``.

    Skips all shards with ``docs == 0`` and never opens unchanged shards whose ``(mtimeNs, size, rev)`` match
    what is already recorded in ``refs.sqlite``.
    """
    root_real = Path(os.path.realpath(root))
    db_path = refs_db_path(root_real)
    lock = _db_lock(db_path)

    with lock:
        header, manifest_rows = _read_manifest(root_real)
        if header is None:
            return {"updatedShards": 0, "deletedShards": 0, "totalShards": 0, "skipped": True, "dbPath": str(db_path)}
        root_hash = str(header.get("rootHash") or "")
        doc_rows = [row for row in manifest_rows if int(row.get("docs") or 0) > 0]

        with closing(_open_rw(db_path)) as conn:
            meta_hash_row = conn.execute("SELECT value FROM meta WHERE key = 'root_hash'").fetchone()
            existing_shards = {
                str(r["dir"]): (int(r["mtime_ns"]), int(r["size"]), str(r["rev"]), int(r["docs_count"]))
                for r in conn.execute("SELECT dir, mtime_ns, size, rev, docs_count FROM shards").fetchall()
            }
            if (
                root_hash
                and meta_hash_row is not None
                and str(meta_hash_row["value"]) == root_hash
                and len(existing_shards) == len(doc_rows)
            ):
                return {
                    "updatedShards": 0,
                    "deletedShards": 0,
                    "totalShards": len(doc_rows),
                    "rootHash": root_hash,
                    "dbPath": str(db_path),
                }

            seen_dirs: set[str] = set()
            changed_rows: list[dict[str, Any]] = []
            for row in doc_rows:
                rel_dir = row["dir"]
                seen_dirs.add(rel_dir)
                mtime_ns = int(row.get("mtimeNs") or 0)
                size = int(row.get("size") or 0)
                rev = str(row.get("rev") or "")
                docs_count = int(row.get("docs") or 0)
                prev = existing_shards.get(rel_dir)
                if prev is not None and rev and prev == (mtime_ns, size, rev, docs_count):
                    continue
                changed_rows.append(row)

            deleted_dirs = [rel_dir for rel_dir in existing_shards if rel_dir not in seen_dirs]
            now_ms = int(time.time() * 1000)
            to_upsert_shards: list[tuple] = []
            to_upsert_nodes: list[tuple] = []
            to_upsert_refs: list[tuple] = []
            replace_dirs: list[str] = []

            for row in changed_rows:
                rel_dir = row["dir"]
                folder = root_real / rel_dir if rel_dir else root_real
                entries = index.read_index(folder)
                nodes, refs = _extract_shard_rows(root_real, rel_dir, entries)
                replace_dirs.append(rel_dir)
                to_upsert_nodes.extend(nodes)
                to_upsert_refs.extend(refs)
                to_upsert_shards.append((
                    rel_dir,
                    int(row.get("mtimeNs") or 0),
                    int(row.get("size") or 0),
                    str(row.get("rev") or ""),
                    int(row.get("docs") or 0),
                    now_ms,
                ))

            with conn:
                purge_dirs = list(dict.fromkeys([*deleted_dirs, *replace_dirs]))
                for i in range(0, len(purge_dirs), 500):
                    batch = purge_dirs[i:i + 500]
                    placeholders = ",".join("?" for _ in batch)
                    conn.execute(f"DELETE FROM refs WHERE src_path IN (SELECT path FROM nodes WHERE folder IN ({placeholders}))", batch)
                    conn.execute(f"DELETE FROM nodes WHERE folder IN ({placeholders})", batch)
                if deleted_dirs:
                    for i in range(0, len(deleted_dirs), 500):
                        batch = deleted_dirs[i:i + 500]
                        placeholders = ",".join("?" for _ in batch)
                        conn.execute(f"DELETE FROM shards WHERE dir IN ({placeholders})", batch)
                if to_upsert_nodes:
                    conn.executemany(
                        "INSERT OR REPLACE INTO nodes (path, doc_id, folder, name, kind, mtime, size) VALUES (?, ?, ?, ?, ?, ?, ?)",
                        to_upsert_nodes,
                    )
                if to_upsert_refs:
                    conn.executemany(
                        "INSERT INTO refs (src_path, src_id, src_kind, ref_kind, target_kind, target, target_id, raw, field) "
                        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                        to_upsert_refs,
                    )
                if to_upsert_shards:
                    conn.executemany(
                        "INSERT OR REPLACE INTO shards (dir, mtime_ns, size, rev, docs_count, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                        to_upsert_shards,
                    )
                conn.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('root_hash', ?)", (root_hash,))
                conn.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('synced_at', ?)", (str(now_ms),))

            return {
                "updatedShards": len(changed_rows),
                "deletedShards": len(deleted_dirs),
                "totalShards": len(doc_rows),
                "rootHash": root_hash,
                "dbPath": str(db_path),
            }


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def ensure_synced(root: Path) -> bool:
    """Sync ``refs.sqlite`` from ``.files.index.jsonl`` if the manifest exists; returns whether ``refs.sqlite`` is usable."""
    root_real = Path(os.path.realpath(root))
    if not (root_real / rules.FILES_INDEX_NAME).is_file():
        return refs_db_path(root_real).is_file()
    info = sync_from_manifest(root_real)
    return not info.get("skipped") and refs_db_path(root_real).is_file()


def backlinks(root: Path, target_path: Path, target_id: Optional[str] = None) -> list[Path]:
    """Return every document (``.md`` or ``.dbase``) referencing ``target_path`` (file or folder) or ``target_id``."""
    root_real = Path(os.path.realpath(root))
    target_rel = _rel_under(target_path, root_real)
    if target_rel is None and not target_id:
        return []
    db_path = refs_db_path(root_real)
    if not db_path.is_file():
        if not ensure_synced(root_real):
            return []
    lock = _db_lock(db_path)
    results: set[Path] = set()
    with lock:
        if not db_path.is_file():
            return []
        with closing(_open_rw(db_path)) as conn:
            clauses: list[str] = []
            params: list[Any] = []
            if target_rel is not None:
                clauses.append("target = ?")
                params.append(target_rel)
            if target_id:
                clauses.append("target_id = ?")
                params.append(target_id)
            if clauses:
                sql = f"SELECT DISTINCT src_path FROM refs WHERE {' OR '.join(clauses)}"
                for row in conn.execute(sql, params).fetchall():
                    results.add(root_real / str(row["src_path"]))
            # Include glob/regex .dbase sources matching a folder target.
            if target_rel is not None and target_path.is_dir():
                patterns = conn.execute(
                    "SELECT DISTINCT src_path, target_kind, target FROM refs WHERE target_kind IN ('glob', 'regex')"
                ).fetchall()
                if patterns:
                    move_pair = [(target_path, target_path)]
                    for row in patterns:
                        if dbase_refs.pattern_matches_moves(str(row["target_kind"]), str(row["target"]), move_pair, root_real, [target_rel]):
                            results.add(root_real / str(row["src_path"]))
    results.discard(Path(os.path.normpath(target_path)))
    return sorted(results)


def candidates_for_moves(root: Path, moves: list[tuple[Path, Path]]) -> set[Path]:
    """Find every ``.md`` and ``.dbase`` document in ``root`` that could be affected by ``moves``."""
    root_real = Path(os.path.realpath(root))
    db_path = refs_db_path(root_real)
    if not db_path.is_file():
        return set()
    moved_rels: list[str] = []
    for source, _ in moves:
        rel = _rel_under(source, root_real)
        if rel is not None:
            moved_rels.append(rel)
    if not moved_rels:
        return set()

    lock = _db_lock(db_path)
    found: set[Path] = set()
    with lock:
        if not db_path.is_file():
            return set()
        with closing(_open_rw(db_path)) as conn:
            moved_ids: set[str] = set()
            for rel in moved_rels:
                if rel == "":
                    for row in conn.execute("SELECT path, doc_id FROM nodes").fetchall():
                        found.add(root_real / str(row["path"]))
                        if row["doc_id"]:
                            moved_ids.add(str(row["doc_id"]))
                    continue
                prefix = _escape_like(rel) + "/%"
                for row in conn.execute(
                    "SELECT path, doc_id FROM nodes WHERE path = ? OR path LIKE ? ESCAPE '\\'",
                    (rel, prefix),
                ).fetchall():
                    found.add(root_real / str(row["path"]))
                    if row["doc_id"]:
                        moved_ids.add(str(row["doc_id"]))
                for row in conn.execute(
                    "SELECT DISTINCT src_path FROM refs WHERE target = ? OR target LIKE ? ESCAPE '\\'",
                    (rel, prefix),
                ).fetchall():
                    found.add(root_real / str(row["src_path"]))

            if moved_ids:
                id_list = sorted(moved_ids)
                for i in range(0, len(id_list), 500):
                    batch = id_list[i:i + 500]
                    placeholders = ",".join("?" for _ in batch)
                    for row in conn.execute(
                        f"SELECT DISTINCT src_path FROM refs WHERE target_id IN ({placeholders})",
                        batch,
                    ).fetchall():
                        found.add(root_real / str(row["src_path"]))

            # Also detect .dbase files referencing a moved folder via glob/regex sources (cannot be reverse-keyed).
            patterns = conn.execute(
                "SELECT DISTINCT src_path, target_kind, target FROM refs WHERE target_kind IN ('glob', 'regex')"
            ).fetchall()
            if patterns:
                all_folders = [
                    str(r["folder"])
                    for r in conn.execute("SELECT DISTINCT folder FROM nodes").fetchall()
                ]
                for row in patterns:
                    if dbase_refs.pattern_matches_moves(
                        str(row["target_kind"]),
                        str(row["target"]),
                        moves,
                        root_real,
                        all_folders,
                    ):
                        found.add(root_real / str(row["src_path"]))
    return found


def pattern_matches_for_moves(root: Path, moves: list[tuple[Path, Path]]) -> dict[Path, list[str]]:
    """Return ``{db_path: [glob_or_regex_raw, ...]}`` for ``.dbase`` sources that match moved folders."""
    root_real = Path(os.path.realpath(root))
    db_path = refs_db_path(root_real)
    if not db_path.is_file():
        return {}
    lock = _db_lock(db_path)
    hits: dict[Path, list[str]] = {}
    with lock:
        if not db_path.is_file():
            return {}
        with closing(_open_rw(db_path)) as conn:
            patterns = conn.execute(
                "SELECT DISTINCT src_path, target_kind, target FROM refs WHERE target_kind IN ('glob', 'regex')"
            ).fetchall()
            if not patterns:
                return {}
            all_folders = [
                str(r["folder"])
                for r in conn.execute("SELECT DISTINCT folder FROM nodes").fetchall()
            ]
            for row in patterns:
                kind, raw = str(row["target_kind"]), str(row["target"])
                if dbase_refs.pattern_matches_moves(kind, raw, moves, root_real, all_folders):
                    hits.setdefault(root_real / str(row["src_path"]), []).append(raw)
    return hits


def stats(root: Path) -> dict[str, Any]:
    """Return lightweight row counts for ``<root>/.daydayos/refs.sqlite`` without rebuilding."""
    root_real = Path(os.path.realpath(root))
    db_path = refs_db_path(root_real)
    if not db_path.is_file():
        return {"exists": False, "dbPath": str(db_path)}
    lock = _db_lock(db_path)
    with lock:
        try:
            with closing(_open_rw(db_path)) as conn:
                shards = conn.execute("SELECT COUNT(*) FROM shards").fetchone()[0]
                nodes = conn.execute("SELECT COUNT(*) FROM nodes").fetchone()[0]
                refs = conn.execute("SELECT COUNT(*) FROM refs").fetchone()[0]
                root_hash_row = conn.execute("SELECT value FROM meta WHERE key = 'root_hash'").fetchone()
                return {
                    "exists": True,
                    "dbPath": str(db_path),
                    "shards": int(shards),
                    "nodes": int(nodes),
                    "refs": int(refs),
                    "rootHash": str(root_hash_row["value"]) if root_hash_row else "",
                }
        except sqlite3.DatabaseError:
            return {"exists": False, "dbPath": str(db_path)}


def graph_snapshot(root: Path) -> dict[str, Any]:
    """Read nodes and edges directly from ``<root>/.daydayos/refs.sqlite`` for graph / impact queries."""
    root_real = Path(os.path.realpath(root))
    ensure_synced(root_real)
    db_path = refs_db_path(root_real)
    if not db_path.is_file():
        return {"nodes": [], "edges": [], "dbPath": str(db_path)}
    lock = _db_lock(db_path)
    with lock:
        with closing(_open_rw(db_path)) as conn:
            nodes = [dict(row) for row in conn.execute("SELECT path, doc_id, folder, name, kind, mtime, size FROM nodes ORDER BY path").fetchall()]
            edges = [dict(row) for row in conn.execute("SELECT src_path, src_id, src_kind, ref_kind, target_kind, target, target_id, raw, field FROM refs").fetchall()]
            return {"nodes": nodes, "edges": edges, "dbPath": str(db_path)}
