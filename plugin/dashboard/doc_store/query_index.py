"""Disposable per-project SQLite derived read-model for ``.dbase`` queries, built from ``.files.jsonl`` shard caches.

Lives at ``<root>/.daydayos/dbase.sqlite`` (separate from ``<root>/.daydayos/refs.sqlite``, which holds the
project-wide reference graph). Can be deleted at any time: ``.files.jsonl`` per-folder shards remain the
shared shard cache, and Markdown / ``.dbase`` files on disk remain the source of truth. Never modifies
``.files.jsonl`` or ``.md`` files.

Provides:
- ``sync_from_scope(root, scope)``: incremental sync from ``scope.folders`` into ``docs`` and ``refs``.
- ``resolve_dbase_folders(root, db_path, scope=None)``: scoped folder/reference resolution shared by
  ``/scan`` and ``/dbase/query`` (supports ``schema.sources``, ``schema.properties[].folder``, literal
  ``file.folder == "..."`` / ``file.inFolder("...")``, ``views[].filters``, default same-stem folder, glob,
  ``re:...``, and live ``.dbase`` refs).
- ``eval_formula(expr, env)``: ANTLR4-powered safe formula evaluator (``doc_store.formula_engine``, zero ``eval``/``exec``).
- ``query_dbase(root, scope, db_path, ...)``: strict schema coercion, ``.dbase`` -> ``.dbase``/``view`` relation
  JOINs with target schema coercion, ANTLR4 formula evaluation, structured/JSONLogic filters, search, sort,
  grouping, aggregates, and pagination.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import re
import sqlite3
import threading
import time
from contextlib import closing
from datetime import date, datetime
from pathlib import Path
from typing import Any, Callable, Optional
from urllib.parse import unquote

from . import dbase_refs, formula_engine, migrations, rules
from .formula_engine import (  # noqa: F401 - re-exported for callers/tests
    FormulaSyntaxError,
    MAX_FORMULA_CHARS,
    MAX_FORMULA_NODES,
    eval_formula,
    parse_formula,
    validate_formula,
)
from .index import FOLDER

MAX_SOURCE_DEPTH = 8
DB_FILE_NAME = rules.DBASE_DB_FILE_NAME

_DB_LOCKS_GUARD = threading.Lock()
_DB_LOCKS: dict[str, threading.Lock] = {}

_FILE_EXT_EQ_RE = re.compile(r'^file\.ext\s*==\s*["\']([^"\']*)["\']$')
_NUMBER_STR_RE = re.compile(r"^[+-]?(?:\d+\.?\d*|\.\d+)$")
_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS docs (
    id TEXT,
    path TEXT PRIMARY KEY,
    folder TEXT,
    name TEXT,
    ext TEXT,
    mtime INTEGER,
    size INTEGER,
    frontmatter_json TEXT,
    tags_json TEXT,
    shard_mtime_ns INTEGER
);
CREATE INDEX IF NOT EXISTS idx_docs_id ON docs(id);
CREATE INDEX IF NOT EXISTS idx_docs_folder ON docs(folder);
CREATE TABLE IF NOT EXISTS refs (
    src_path TEXT,
    src_id TEXT,
    field TEXT,
    target_id TEXT,
    raw_path TEXT
);
CREATE INDEX IF NOT EXISTS idx_refs_src_path ON refs(src_path);
CREATE INDEX IF NOT EXISTS idx_refs_target_id ON refs(target_id);
CREATE INDEX IF NOT EXISTS idx_refs_field ON refs(field);
CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT
);
"""


def _db_lock(db_path: Path) -> threading.Lock:
    key = str(db_path)
    with _DB_LOCKS_GUARD:
        lock = _DB_LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _DB_LOCKS[key] = lock
        return lock


def query_db_path(root: Path) -> Path:
    return root / rules.STATE_DIR / DB_FILE_NAME


def _json_default(value: Any) -> Any:
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    if isinstance(value, (set, tuple)):
        return list(value)
    return str(value)


SCHEMA_VERSION = 1
_MIGRATIONS: tuple[migrations.Migration, ...] = ()


def _open_rw(db_path: Path) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(2):
        conn = sqlite3.connect(str(db_path), timeout=5.0)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("PRAGMA synchronous=NORMAL")
            migrations.apply_migrations(
                conn,
                latest_version=SCHEMA_VERSION,
                base_sql=_SCHEMA_SQL,
                migrations=_MIGRATIONS,
            )
            return conn
        except sqlite3.DatabaseError:
            conn.close()
            # Disposable derived read-model: recreate cleanly on corruption or incompatible version.
            for suffix in ("", "-wal", "-shm"):
                try:
                    Path(f"{db_path}{suffix}").unlink(missing_ok=True)
                except OSError:
                    pass
            if attempt == 1:
                raise
    raise sqlite3.DatabaseError("无法打开数据库查询缓存库。")


# ------------------------------------------------------------------ YAML & ref parsing

def parse_dbase_yaml(db_path: Path) -> tuple[dict[str, Any], Optional[str]]:
    """Parse a ``.dbase`` file safely; returns ``(mapping, error_or_None)``."""
    try:
        text = db_path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        return {}, str(exc)
    return dbase_refs.parse_dbase_yaml_text(text)


parse_ref = dbase_refs.parse_ref
_clean_rel = dbase_refs.clean_rel
_is_inside = dbase_refs.is_inside
compile_glob = dbase_refs.compile_glob
_resolve_folder_token = dbase_refs.resolve_folder_token
_is_dbase_source = dbase_refs.is_dbase_source
_extract_filter_folders = dbase_refs.extract_filter_folders


def _candidate_folders(root: Path, scope: Any = None) -> list[str]:
    """Return sorted relative folder paths inside ``root``, preferring ``scope.folders`` cache."""
    found: set[str] = set()
    if scope is not None:
        try:
            scope.ensure_loaded()
        except Exception:  # noqa: BLE001
            pass
        cached = getattr(scope, "folders", None) or {}
        if cached:
            for folder in cached:
                folder_path = Path(folder)
                if folder_path == root:
                    found.add("")
                elif folder_path.is_relative_to(root):
                    rel = folder_path.relative_to(root).as_posix()
                    if rel:
                        found.add(rel)
                        parts = rel.split("/")
                        for idx in range(1, len(parts)):
                            found.add("/".join(parts[:idx]))
            return sorted(found)

    # Cold-cache fallback: directory names only, zero file reads or file stats.
    found.add("")
    for current, dirs, _files in os.walk(root, followlinks=False):
        dirs[:] = sorted(name for name in dirs if not rules.skipped_dir(name))
        parent = Path(current)
        for name in dirs:
            child = parent / name
            if child.is_symlink():
                continue
            rel = child.relative_to(root).as_posix()
            found.add(rel)
    return sorted(found)


def _resolve_dbase_ref(raw: str, root: Path, current_db: Path, scope: Any = None) -> Optional[Path]:
    ref = parse_ref(raw)
    ref_path = ref["path"] if ref else raw.strip()
    ref_id = ref["id"] if ref else None
    if ref_path:
        if ref_path.startswith("./") or ref_path.startswith("../"):
            cand = Path(os.path.normpath(current_db.parent / ref_path))
            if cand.is_file() and _is_inside(cand, root):
                return Path(os.path.realpath(cand))
        else:
            cleaned = ref_path.lstrip("/")
            for base in (root, current_db.parent):
                cand = Path(os.path.normpath(base / cleaned))
                if cand.is_file() and _is_inside(cand, root):
                    return Path(os.path.realpath(cand))
    if ref_id and scope is not None:
        try:
            scope.ensure_loaded()
            matches = (getattr(scope, "by_id", None) or {}).get(ref_id, [])
            if len(matches) == 1:
                cand = Path(os.path.realpath(matches[0]))
                if cand.is_file() and _is_inside(cand, root):
                    return cand
        except Exception:  # noqa: BLE001
            pass
    return None


def _glob_prefix_folders(root: Path, raw: str, deny: Callable[[Path], bool]) -> Optional[list[str]]:
    """List relative folders strictly under the literal prefix of a glob pattern.

    Returns ``None`` when the pattern has no literal directory prefix (e.g. ``*`` or ``**/foo``),
    so callers can fall back to full candidate enumeration.
    """
    cleaned = raw.strip().replace("\\", "/").strip("/")
    if not cleaned:
        return None
    parts = cleaned.split("/")
    prefix_parts: list[str] = []
    for part in parts:
        if any(ch in part for ch in "*?"):
            break
        prefix_parts.append(part)
    if not prefix_parts:
        return None
    prefix_rel = "/".join(prefix_parts)
    prefix_dir = root / prefix_rel
    if not prefix_dir.is_dir() or prefix_dir.is_symlink() or not _is_inside(prefix_dir, root) or deny(prefix_dir):
        return []
    found: list[str] = [prefix_rel]
    for current, dirs, _files in os.walk(prefix_dir, followlinks=False):
        dirs[:] = sorted(name for name in dirs if not rules.skipped_dir(name))
        parent = Path(current)
        for name in dirs:
            child = parent / name
            if child.is_symlink() or deny(child):
                continue
            found.append(child.relative_to(root).as_posix())
    return found


def resolve_dbase_folders(
    root: Path,
    db_path: Path,
    *,
    scope: Any = None,
    deny: Callable[[Path], bool] = lambda _p: False,
) -> dict[str, Any]:
    """Resolve ONLY the folders and referenced ``.dbase`` files needed for ``db_path``."""
    root = Path(os.path.realpath(root))
    db_real = Path(os.path.realpath(db_path))
    parsed, parse_error = parse_dbase_yaml(db_real)
    candidates: Optional[list[str]] = None

    def get_candidates() -> list[str]:
        nonlocal candidates
        if candidates is None:
            candidates = _candidate_folders(root, scope)
        return candidates

    source_folders: list[str] = []
    seen_source_folders: set[str] = set()
    property_folders: list[str] = []
    seen_property_folders: set[str] = set()
    resolved_folders: list[str] = []
    seen_folders: set[str] = set()
    ref_dbases: list[Path] = []
    seen_dbases: set[Path] = {db_real}
    warnings: list[str] = []
    if parse_error:
        warnings.append(f"YAML parse error: {parse_error}")

    def add_folder(rel: Optional[str], *, kind: str = "source") -> None:
        if rel is None:
            return
        folder = root / rel if rel else root
        if not folder.is_dir() or folder.is_symlink() or not _is_inside(folder, root) or deny(folder):
            return
        if kind == "source" and rel not in seen_source_folders:
            seen_source_folders.add(rel)
            source_folders.append(rel)
        elif kind == "property" and rel not in seen_property_folders:
            seen_property_folders.add(rel)
            property_folders.append(rel)
        if rel not in seen_folders:
            seen_folders.add(rel)
            resolved_folders.append(rel)

    def collect_property_folders(data: dict[str, Any], cur_db: Path, depth: int, visiting: set[Path]) -> None:
        schema = data.get("schema")
        if not isinstance(schema, dict):
            return
        props = schema.get("properties")
        if not isinstance(props, list):
            return
        for prop in props:
            if not isinstance(prop, dict):
                continue
            raw_folder = prop.get("folder")
            if isinstance(raw_folder, str):
                add_folder(_resolve_folder_token(raw_folder, root, cur_db), kind="property")

        rel_targets = dbase_refs.resolve_relation_targets(cur_db, data, root, scope)
        for fname, info in rel_targets.items():
            target_db = info.get("databasePath")
            if info.get("error"):
                warnings.append(f"Relation '{fname}': {info['error']}")
                continue
            if target_db is None or target_db in visiting or depth >= MAX_SOURCE_DEPTH:
                continue
            if target_db not in seen_dbases:
                seen_dbases.add(target_db)
                ref_dbases.append(target_db)
            target_data, target_err = parse_dbase_yaml(target_db)
            if target_err:
                warnings.append(f"Malformed relation target {target_db.name}: {target_err}")
                continue
            # Expand target `.dbase` folders as property folders (for relation JOINs & /scan), not source rows.
            sub_info = resolve_dbase_folders(root, target_db, scope=scope, deny=deny) if depth == 0 else None
            if sub_info is not None:
                for rel_f in sub_info["sourceFolders"]:
                    add_folder(rel_f, kind="property")
            else:
                collect_property_folders(target_data, target_db, depth + 1, visiting | {target_db})

    def expand_db(data: dict[str, Any], cur_db: Path, depth: int, visiting: set[Path]) -> None:
        collect_property_folders(data, cur_db, depth, visiting)
        schema = data.get("schema") if isinstance(data.get("schema"), dict) else {}
        raw_sources = schema.get("sources")
        sources_list: Optional[list[str]] = None
        if isinstance(raw_sources, list):
            sources_list = [item.strip() for item in raw_sources if isinstance(item, str)]
        elif isinstance(raw_sources, dict) and isinstance(raw_sources.get("primary"), str):
            sources_list = [raw_sources["primary"].strip()]
            others = raw_sources.get("others")
            if isinstance(others, list):
                sources_list.extend(item.strip() for item in others if isinstance(item, str))

        if sources_list is not None:
            for raw in sources_list:
                if raw == "" or raw == "/":
                    add_folder("")
                    continue
                if _is_dbase_source(raw):
                    target_db = _resolve_dbase_ref(raw, root, cur_db, scope)
                    if target_db is None:
                        warnings.append(f"Missing referenced dbase: {raw}")
                        continue
                    if target_db in visiting:
                        warnings.append(f"Cycle detected in dbase sources: {raw}")
                        continue
                    if depth >= MAX_SOURCE_DEPTH:
                        warnings.append(f"Max dbase source depth exceeded: {raw}")
                        continue
                    if target_db not in seen_dbases:
                        seen_dbases.add(target_db)
                        ref_dbases.append(target_db)
                    target_data, target_err = parse_dbase_yaml(target_db)
                    if target_err:
                        warnings.append(f"Malformed referenced dbase {target_db.name}: {target_err}")
                        continue
                    expand_db(target_data, target_db, depth + 1, visiting | {target_db})
                    continue
                if raw.startswith("re:"):
                    try:
                        pattern = re.compile(raw[3:])
                    except re.error as exc:
                        warnings.append(f"Invalid regex {raw}: {exc}")
                        continue
                    for folder_rel in get_candidates():
                        if pattern.search(folder_rel):
                            add_folder(folder_rel)
                    continue
                if any(ch in raw for ch in "*?"):
                    pattern = compile_glob(raw)
                    scoped_cands = _glob_prefix_folders(root, raw, deny)
                    folder_pool = get_candidates() if scoped_cands is None else scoped_cands
                    for folder_rel in folder_pool:
                        if pattern.match(folder_rel):
                            add_folder(folder_rel)
                    continue
                add_folder(_resolve_folder_token(raw, root, cur_db))
            return

        filter_folders, saw_filter = _extract_filter_folders(data.get("filters"), root, cur_db)
        if not saw_filter and isinstance(data.get("views"), list):
            for view in data["views"]:
                if isinstance(view, dict) and view.get("filters"):
                    v_folders, v_saw = _extract_filter_folders(view.get("filters"), root, cur_db)
                    if v_saw:
                        saw_filter = True
                        filter_folders.extend(v_folders)
        for rel in filter_folders:
            add_folder(rel)
        if not saw_filter:
            stem_dir = cur_db.parent / cur_db.stem
            if stem_dir.is_dir() and _is_inside(stem_dir, root):
                add_folder("" if stem_dir == root else stem_dir.relative_to(root).as_posix())

    expand_db(parsed, db_real, 0, {db_real})
    return {
        "parsed": parsed,
        "folders": sorted(resolved_folders),
        "sourceFolders": sorted(source_folders),
        "propertyFolders": sorted(property_folders),
        "referencedDbases": ref_dbases,
        "warnings": warnings,
        "parseError": parse_error,
    }


# ------------------------------------------------------------------ incremental SQLite sync

def _extract_frontmatter_dict(entry: dict[str, Any]) -> dict[str, Any]:
    raw_head = entry.get("头")
    if isinstance(raw_head, str) and raw_head.strip():
        try:
            import yaml

            class _SafeFrontmatterLoader(yaml.SafeLoader):
                pass

            def _construct_timestamp_or_raw(loader, node):
                try:
                    return yaml.SafeLoader.construct_yaml_timestamp(loader, node)
                except ValueError:
                    return loader.construct_scalar(node)

            _SafeFrontmatterLoader.add_constructor("tag:yaml.org,2002:timestamp", _construct_timestamp_or_raw)
            loaded = yaml.load(raw_head, Loader=_SafeFrontmatterLoader)
            if isinstance(loaded, dict):
                return loaded
        except Exception:  # noqa: BLE001
            pass
    props = entry.get("属性")
    return dict(props) if isinstance(props, dict) else {}


def _iter_refs_for_doc(
    rel_path: str,
    doc_id: Optional[str],
    frontmatter: dict[str, Any],
    entry: dict[str, Any],
) -> list[tuple[str, Optional[str], str, Optional[str], str]]:
    rows: list[tuple[str, Optional[str], str, Optional[str], str]] = []
    for key, value in frontmatter.items():
        if not isinstance(key, str) or key == "_id":
            continue
        values = value if isinstance(value, list) else [value]
        for item in values:
            ref = parse_ref(item)
            if ref is not None:
                rows.append((rel_path, doc_id, key, ref.get("id") or None, ref["path"]))
    for outgoing in entry.get("出链") or ():
        if isinstance(outgoing, dict) and isinstance(outgoing.get("路径"), str):
            rows.append((rel_path, doc_id, "$outgoing", outgoing.get("id") or None, outgoing["路径"]))
    return rows


def sync_from_scope(
    root: Path,
    scope: Any,
    *,
    refresh_folders: Optional[list[str]] = None,
    scoped_only: bool = False,
    deny: Callable[[Path], bool] = lambda _p: False,
) -> dict[str, Any]:
    """Incrementally sync ``docs`` and ``refs`` from ``scope.folders`` (or only ``refresh_folders`` when ``scoped_only``).

    When ``refresh_folders`` is provided, only those relative folders are re-read from disk (read-only,
    ``stamp=False, write=False``) so recent edits reflect immediately without a full-project scan.
    When ``scoped_only=True``, avoids loading the full project's ``.files.jsonl`` shards and leaves
    unrelated folders untouched in SQLite.
    """
    root_real = Path(os.path.realpath(root))
    folders_map: dict[Path, dict[str, dict]] = {}
    force_rels: set[str] = set()
    if scoped_only and refresh_folders is not None:
        from . import index as doc_index

        for rel in refresh_folders:
            folder_path = root_real / rel if rel else root_real
            if not folder_path.is_dir() or folder_path.is_symlink() or not _is_inside(folder_path, root_real) or deny(folder_path):
                continue
            scanned = doc_index.scan_folder(folder_path, deny=deny, stamp=False, write=False, read_owners=False)
            folders_map[folder_path] = scanned.entries
            force_rels.add(rel)
    else:
        if scope is not None:
            scope.ensure_loaded()
        folders_map = dict(getattr(scope, "folders", None) or {})
        if refresh_folders:
            from . import index as doc_index

            for rel in refresh_folders:
                folder_path = root_real / rel if rel else root_real
                if not folder_path.is_dir() or folder_path.is_symlink() or not _is_inside(folder_path, root_real) or deny(folder_path):
                    continue
                scanned = doc_index.scan_folder(folder_path, deny=deny, stamp=False, write=False, read_owners=False)
                # Drop stale cache key if symlink/realpath differs, then overlay fresh entries.
                folders_map[folder_path] = scanned.entries
                force_rels.add(rel)
    db_path = query_db_path(root_real)
    lock = _db_lock(db_path)

    with lock:
        with closing(_open_rw(db_path)) as conn:
            existing: dict[str, tuple[int, int, Optional[str], int]] = {}
            if scoped_only and refresh_folders is not None:
                if refresh_folders:
                    placeholders = ",".join("?" for _ in refresh_folders)
                    existing_rows = conn.execute(
                        f"SELECT path, mtime, size, id, shard_mtime_ns FROM docs WHERE folder IN ({placeholders})",
                        list(refresh_folders),
                    ).fetchall()
                else:
                    existing_rows = []
            else:
                existing_rows = conn.execute("SELECT path, mtime, size, id, shard_mtime_ns FROM docs").fetchall()
            for row in existing_rows:
                existing[str(row["path"])] = (
                    int(row["mtime"] or 0),
                    int(row["size"] or 0),
                    row["id"],
                    int(row["shard_mtime_ns"] or 0),
                )

            seen_paths: set[str] = set()
            sig_parts: list[tuple[str, int, int, str]] = []
            updated = 0
            to_upsert: list[tuple] = []
            refs_to_replace: list[tuple[str, list[tuple[str, Optional[str], str, Optional[str], str]]]] = []

            for folder_obj, entries in folders_map.items():
                folder_path = Path(folder_obj)
                if folder_path != root_real and not folder_path.is_relative_to(root_real):
                    continue
                rel_folder = "" if folder_path == root_real else folder_path.relative_to(root_real).as_posix()
                try:
                    shard_mtime_ns = os.stat(folder_path / rules.INDEX_NAME).st_mtime_ns
                except OSError:
                    shard_mtime_ns = 0
                for name, entry in entries.items():
                    if not isinstance(entry, dict) or entry.get("类型") == FOLDER:
                        continue
                    rel_path = name if not rel_folder else f"{rel_folder}/{name}"
                    seen_paths.add(rel_path)
                    mtime = int(entry.get("修改") or 0)
                    size = int(entry.get("大小") or 0)
                    doc_id = entry.get("_id") if isinstance(entry.get("_id"), str) and entry.get("_id") else None
                    sig_parts.append((rel_path, mtime, size, doc_id or ""))

                    prev = existing.get(rel_path)
                    if rel_folder not in force_rels and prev is not None and prev[0] == mtime and prev[1] == size and prev[2] == doc_id:
                        continue

                    fm = _extract_frontmatter_dict(entry)
                    tags_raw = entry.get("标签")
                    tags = [str(t) for t in tags_raw] if isinstance(tags_raw, list) else []
                    ext = Path(name).suffix.lower().lstrip(".")
                    to_upsert.append((
                        doc_id,
                        rel_path,
                        rel_folder,
                        name,
                        ext,
                        mtime,
                        size,
                        json.dumps(fm, ensure_ascii=False, default=_json_default),
                        json.dumps(tags, ensure_ascii=False),
                        shard_mtime_ns,
                    ))
                    refs_to_replace.append((rel_path, _iter_refs_for_doc(rel_path, doc_id, fm, entry)))
                    updated += 1

            stale_paths = [path for path in existing if path not in seen_paths]
            sig_parts.sort()
            sig_raw = json.dumps(sig_parts, ensure_ascii=False, separators=(",", ":"))
            signature = hashlib.sha1(sig_raw.encode("utf-8")).hexdigest()[:16]

            with conn:
                if stale_paths:
                    for i in range(0, len(stale_paths), 500):
                        batch = stale_paths[i:i + 500]
                        placeholders = ",".join("?" for _ in batch)
                        conn.execute(f"DELETE FROM docs WHERE path IN ({placeholders})", batch)
                        conn.execute(f"DELETE FROM refs WHERE src_path IN ({placeholders})", batch)
                if to_upsert:
                    conn.executemany(
                        "INSERT OR REPLACE INTO docs "
                        "(id, path, folder, name, ext, mtime, size, frontmatter_json, tags_json, shard_mtime_ns) "
                        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                        to_upsert,
                    )
                    del_paths = [item[0] for item in refs_to_replace]
                    for i in range(0, len(del_paths), 500):
                        batch = del_paths[i:i + 500]
                        placeholders = ",".join("?" for _ in batch)
                        conn.execute(f"DELETE FROM refs WHERE src_path IN ({placeholders})", batch)
                    all_refs = [ref for _, items in refs_to_replace for ref in items]
                    if all_refs:
                        conn.executemany(
                            "INSERT INTO refs (src_path, src_id, field, target_id, raw_path) VALUES (?, ?, ?, ?, ?)",
                            all_refs,
                        )
                if not scoped_only:
                    conn.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('signature', ?)", (signature,))
                conn.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('synced_at', ?)", (str(int(time.time() * 1000)),))

            return {
                "updated": updated,
                "deleted": len(stale_paths),
                "total": len(seen_paths),
                "signature": signature,
                "dbPath": str(db_path),
            }


# ------------------------------------------------------------------ strict YAML coercion

def _coerce_value(
    prop_type: str,
    raw: Any,
    options: set[str],
) -> tuple[Any, Optional[str]]:
    if raw is None or raw == "":
        return None, None
    if prop_type == "number":
        if isinstance(raw, bool):
            return None, "expected number, got boolean"
        if isinstance(raw, (int, float)):
            if isinstance(raw, float) and (math.isnan(raw) or math.isinf(raw)):
                return None, "non-finite number"
            return raw, None
        if isinstance(raw, str):
            stripped = raw.strip()
            if _NUMBER_STR_RE.match(stripped):
                return float(stripped) if "." in stripped else int(stripped), None
            return None, f"invalid number: {raw!r}"
        return None, f"expected number, got {type(raw).__name__}"
    if prop_type == "checkbox":
        if isinstance(raw, bool):
            return raw, None
        if isinstance(raw, str):
            low = raw.strip().lower()
            if low == "true":
                return True, None
            if low == "false":
                return False, None
        return None, f"invalid checkbox boolean: {raw!r}"
    if prop_type == "date":
        if isinstance(raw, datetime):
            return raw.date().isoformat(), None
        if isinstance(raw, date):
            return raw.isoformat(), None
        if isinstance(raw, str):
            stripped = raw.strip()
            if _ISO_DATE_RE.match(stripped):
                try:
                    return date.fromisoformat(stripped).isoformat(), None
                except ValueError:
                    pass
        return None, f"invalid ISO date: {raw!r}"
    if prop_type == "datetime":
        if isinstance(raw, datetime):
            return raw.isoformat(), None
        if isinstance(raw, date):
            return raw.isoformat(), None
        if isinstance(raw, str):
            stripped = raw.strip()
            try:
                if "T" in stripped or "t" in stripped or " " in stripped:
                    return datetime.fromisoformat(stripped.replace("Z", "+00:00")).isoformat(), None
                if _ISO_DATE_RE.match(stripped):
                    return date.fromisoformat(stripped).isoformat(), None
            except ValueError:
                pass
        return None, f"invalid ISO datetime: {raw!r}"
    if prop_type in ("select", "status"):
        if not isinstance(raw, str):
            return None, f"expected string for {prop_type}, got {type(raw).__name__}"
        if options and raw not in options:
            return raw, f"value {raw!r} not in defined options"
        return raw, None
    if prop_type == "multi_select":
        if not isinstance(raw, list):
            return None, f"expected list for multi_select, got {type(raw).__name__}"
        for item in raw:
            if not isinstance(item, str):
                return None, f"multi_select item must be string, got {type(item).__name__}"
            if options and item not in options:
                return raw, f"multi_select item {item!r} not in defined options"
        return raw, None
    if prop_type == "relation":
        if isinstance(raw, str):
            return [raw], None
        if isinstance(raw, list) and all(isinstance(item, str) for item in raw):
            return raw, None
        return None, "expected string or list of strings for relation"
    if prop_type == "text":
        if isinstance(raw, str):
            return raw, None
        return None, f"expected string for text, got {type(raw).__name__}"
    return raw, None


def _schema_properties(parsed_db: dict[str, Any]) -> list[dict[str, Any]]:
    schema = parsed_db.get("schema")
    if not isinstance(schema, dict):
        return []
    raw_props = schema.get("properties")
    if not isinstance(raw_props, list):
        return []
    result: list[dict[str, Any]] = []
    for item in raw_props:
        if not isinstance(item, dict) or not isinstance(item.get("name"), str) or not item["name"].strip():
            continue
        opt_names: set[str] = set()
        if isinstance(item.get("options"), list):
            for opt in item["options"]:
                if isinstance(opt, str) and opt:
                    opt_names.add(opt)
                elif isinstance(opt, dict) and isinstance(opt.get("name"), str) and opt["name"]:
                    opt_names.add(opt["name"])
        result.append({
            "name": item["name"].strip(),
            "type": str(item.get("type") or "text"),
            "options": opt_names,
            "formula": item.get("formula") if isinstance(item.get("formula"), str) else "",
        })
    return result


# Formula evaluation is implemented via ANTLR4 in ``doc_store.formula_engine``.
# Helpers ``eval_formula``, ``parse_formula``, ``validate_formula``, and ``FormulaSyntaxError``
# are re-exported at module top level.


def _coerce_doc_properties(
    fm: dict[str, Any],
    schema_props: list[dict[str, Any]],
) -> tuple[dict[str, Any], list[tuple[str, Any, str]]]:
    coerced: dict[str, Any] = dict(fm)
    errs: list[tuple[str, Any, str]] = []
    for prop in schema_props:
        if prop["type"] == "formula":
            continue
        fname = prop["name"]
        if fname not in fm:
            continue
        val, err = _coerce_value(prop["type"], fm[fname], prop["options"])
        coerced[fname] = val
        if err:
            errs.append((fname, fm[fname], err))
    return coerced, errs


def _load_relation_target_context(
    root: Path,
    db_path: Path,
    parsed_db: dict[str, Any],
    scope: Any,
) -> tuple[dict[str, dict[str, Any]], dict[str, list[dict[str, Any]]], list[dict[str, Any]]]:
    raw_targets = dbase_refs.resolve_relation_targets(db_path, parsed_db, root, scope)
    meta: dict[str, dict[str, Any]] = {}
    schemas: dict[str, list[dict[str, Any]]] = {}
    warnings: list[dict[str, Any]] = []
    db_rel = db_path.relative_to(root).as_posix() if db_path.is_relative_to(root) else ""

    for fname, info in raw_targets.items():
        target_db: Optional[Path] = info.get("databasePath")
        target_rel = target_db.relative_to(root).as_posix() if target_db and target_db.is_relative_to(root) else None
        view_ref = info.get("view")
        err = info.get("error")
        schema_fields: list[dict[str, str]] = []

        if target_db is not None and not err:
            target_parsed, parse_err = parse_dbase_yaml(target_db)
            if parse_err:
                err = f"目标数据库解析失败：{parse_err}"
            else:
                target_props = _schema_properties(target_parsed)
                schemas[fname] = target_props
                schema_fields = [{"name": p["name"], "type": p["type"]} for p in target_props]
                if view_ref:
                    views = target_parsed.get("views")
                    matched = isinstance(views, list) and any(
                        isinstance(v, dict) and (v.get("id") == view_ref or v.get("name") == view_ref)
                        for v in views
                    )
                    if not matched:
                        err = f"目标数据库 {target_rel or target_db.name} 中找不到视图「{view_ref}」"

        meta[fname] = {
            "database": target_rel,
            "view": view_ref,
            "folder": info.get("folderRaw"),
            "error": err,
            "schemaFields": schema_fields,
        }
        if err:
            warnings.append({"path": db_rel, "field": fname, "raw": info.get("databaseRaw"), "reason": err})
    return meta, schemas, warnings


def _make_relation_resolver(
    src_path: str,
    relations_by_src: dict[str, dict[str, list[dict[str, Any]]]],
    target_docs: dict[str, dict[str, Any]],
    target_coerced: dict[tuple[str, str], dict[str, Any]],
    relation_schemas: dict[str, list[dict[str, Any]]],
    conn: Optional[sqlite3.Connection] = None,
) -> Callable[[list[str]], Any]:
    def resolve_field(doc_path: str, rel_field: str, target_field: str) -> Any:
        doc = target_docs.get(doc_path)
        if doc is None:
            return None
        if target_field == "file.path":
            return doc["path"]
        if target_field == "file.name":
            return doc["name"]
        if target_field == "file.basename":
            return Path(doc["name"]).stem
        if target_field == "file.folder":
            return doc["folder"]
        if target_field == "file.tags":
            return doc["tags"]
        cache_key = (rel_field, doc_path)
        if cache_key not in target_coerced:
            props = relation_schemas.get(rel_field)
            if props:
                coerced, _ = _coerce_doc_properties(doc["fm"], props)
                target_coerced[cache_key] = coerced
            else:
                target_coerced[cache_key] = doc["fm"]
        return target_coerced[cache_key].get(target_field)

    def resolve_segments(segments: list[str]) -> Any:
        rel_field = segments[0]
        linked = relations_by_src.get(src_path, {}).get(rel_field, [])
        paths = [item["path"] for item in linked if item.get("path")]
        if not paths:
            return None
        if len(segments) == 2:
            vals = [resolve_field(p, rel_field, segments[1]) for p in paths]
            vals = [v for v in vals if v is not None]
            if not vals:
                return None
            return vals[0] if len(paths) == 1 else vals
        # 2-hop chain: `[订单].[客户].[城市]` (resolved against cached refs in target docs)
        cur_paths = paths
        cur_rel_field = rel_field
        for hop in range(1, len(segments) - 1):
            next_field = segments[hop]
            next_paths: list[str] = []
            for p in cur_paths:
                for sub in relations_by_src.get(p, {}).get(next_field, []):
                    if sub.get("path"):
                        next_paths.append(sub["path"])
            cur_paths = next_paths
            cur_rel_field = next_field
            if not cur_paths:
                return None
        vals = [resolve_field(p, cur_rel_field, segments[-1]) for p in cur_paths]
        vals = [v for v in vals if v is not None]
        if not vals:
            return None
        return vals[0] if len(cur_paths) == 1 else vals

    return resolve_segments


# ------------------------------------------------------------------ filters (structured tree & JSONLogic)

def _field_value(row: dict[str, Any], field: str) -> Any:
    if field == "file.path":
        return row["path"]
    if field == "file.name":
        return row["name"]
    if field == "file.basename":
        return Path(row["name"]).stem
    if field == "file.folder":
        return row["folder"]
    if field == "file.ext":
        return row["ext"]
    if field == "file.size":
        return row["size"]
    if field == "file.mtime":
        return row["mtime"]
    if field == "file.tags":
        return row["tags"]
    if field in ("_id", "id"):
        return row.get("id")
    if field.startswith("note."):
        return row["properties"].get(field[5:])
    if field in row["properties"]:
        return row["properties"][field]
    return row["computed"].get(field)


def _is_empty(val: Any) -> bool:
    return val is None or val == "" or val == [] or val == {}


def _cmp_values(op: str, left: Any, right: Any) -> bool:
    if op == "eq":
        return left == right
    if op == "neq":
        return left != right
    if op == "empty":
        return _is_empty(left)
    if op == "not_empty":
        return not _is_empty(left)
    if op == "contains":
        if left is None:
            return False
        if isinstance(left, list):
            return right in left or any(str(right).casefold() in str(item).casefold() for item in left if right is not None)
        return str(right or "").casefold() in str(left).casefold()
    if op == "in":
        if right is None:
            return False
        if isinstance(right, (list, tuple, set)):
            return left in right
        return str(left or "") in str(right)
    if left is None or right is None:
        return False
    try:
        if op == "gt":
            return left > right
        if op == "gte":
            return left >= right
        if op == "lt":
            return left < right
        if op == "lte":
            return left <= right
    except TypeError:
        return False
    return False


def _eval_jsonlogic(node: Any, row: dict[str, Any]) -> Any:
    if not isinstance(node, dict):
        return node
    if len(node) != 1:
        return True
    op, arg = next(iter(node.items()))
    if op == "var":
        if isinstance(arg, list) and arg:
            val = _field_value(row, str(arg[0]))
            return val if val is not None else (arg[1] if len(arg) > 1 else None)
        return _field_value(row, str(arg))
    if op == "and" and isinstance(arg, list):
        return all(bool(_eval_jsonlogic(item, row)) for item in arg)
    if op == "or" and isinstance(arg, list):
        return any(bool(_eval_jsonlogic(item, row)) for item in arg)
    if op == "!":
        target = arg[0] if isinstance(arg, list) and arg else arg
        return not bool(_eval_jsonlogic(target, row))
    if op == "!!" :
        target = arg[0] if isinstance(arg, list) and arg else arg
        return bool(_eval_jsonlogic(target, row))
    if op in ("==", "!=", ">", ">=", "<", "<=", "in") and isinstance(arg, list) and len(arg) == 2:
        left = _eval_jsonlogic(arg[0], row)
        right = _eval_jsonlogic(arg[1], row)
        mapping = {"==": "eq", "!=": "neq", ">": "gt", ">=": "gte", "<": "lt", "<=": "lte", "in": "in"}
        return _cmp_values(mapping[op], left, right)
    return True


def _eval_filter(node: Any, row: dict[str, Any]) -> bool:
    if node is None:
        return True
    if not isinstance(node, dict):
        return True
    if "op" in node:
        op = str(node.get("op") or "").lower()
        if op == "and":
            items = node.get("filters") or node.get("conditions") or node.get("items") or []
            return all(_eval_filter(item, row) for item in items)
        if op == "or":
            items = node.get("filters") or node.get("conditions") or node.get("items") or []
            return any(_eval_filter(item, row) for item in items)
        if op == "not":
            return not _eval_filter(node.get("filter"), row)
        field = str(node.get("field") or "")
        return _cmp_values(op, _field_value(row, field), node.get("value"))
    return bool(_eval_jsonlogic(node, row))


def _extract_dbase_ext_filter(filters: Any) -> Optional[str]:
    found: Optional[str] = None

    def walk(node: Any) -> None:
        nonlocal found
        if isinstance(node, str):
            match = _FILE_EXT_EQ_RE.match(node.strip())
            if match:
                found = match.group(1).lstrip(".").lower()
        elif isinstance(node, dict):
            items = node.get("and")
            if isinstance(items, list):
                for item in items:
                    walk(item)

    walk(filters)
    return found


def _sort_key_for_value(val: Any) -> tuple:
    if val is None or val == "":
        return (1, 0, "")
    if isinstance(val, bool):
        return (0, 0, int(val))
    if isinstance(val, (int, float)):
        return (0, 1, float(val))
    return (0, 2, str(val).casefold())


def _normalize_sort(sort: Any) -> list[tuple[str, bool]]:
    if not sort:
        return []
    raw_items = sort if isinstance(sort, list) else [sort]
    specs: list[tuple[str, bool]] = []
    for item in raw_items:
        if isinstance(item, str) and item.strip():
            specs.append((item.strip(), False))
        elif isinstance(item, dict):
            field = item.get("field") or item.get("property")
            if isinstance(field, str) and field.strip():
                direction = str(item.get("direction") or item.get("dir") or "ASC").upper()
                specs.append((field.strip(), direction == "DESC"))
    return specs


def query_dbase(
    root: Path,
    scope: Any,
    db_path: Path,
    *,
    view: Optional[str] = None,
    filters: Any = None,
    sort: Any = None,
    group_by: Any = None,
    offset: int = 0,
    limit: int = 100,
    search: Optional[str] = None,
    include_aggregates: bool = True,
    refresh: bool = False,
    deny: Callable[[Path], bool] = lambda _p: False,
) -> dict[str, Any]:
    """Query a ``.dbase`` against the disposable SQLite read-model derived from ``.files.jsonl``."""
    root_real = Path(os.path.realpath(root))
    db_real = Path(os.path.realpath(db_path))
    db_info = resolve_dbase_folders(root_real, db_real, scope=scope, deny=deny)
    scoped_folders = list(db_info["folders"])
    use_scoped_sync = not refresh and bool(scoped_folders)
    sync_info = sync_from_scope(
        root_real,
        scope,
        refresh_folders=scoped_folders if (refresh or use_scoped_sync) else None,
        scoped_only=bool(scoped_folders),
        deny=deny,
    )
    parsed_db = db_info["parsed"]
    schema_props = _schema_properties(parsed_db)
    target_folders: list[str] = db_info["sourceFolders"]
    db_rel = db_real.relative_to(root_real).as_posix() if db_real.is_relative_to(root_real) else ""

    # Apply view defaults when view matches by id or name.
    effective_sort = sort
    effective_group = group_by
    views = parsed_db.get("views")
    if view and isinstance(views, list):
        matched_view = next(
            (v for v in views if isinstance(v, dict) and (v.get("id") == view or v.get("name") == view)),
            None,
        )
        if matched_view is not None:
            if not effective_sort and matched_view.get("sort"):
                effective_sort = matched_view.get("sort")
            if effective_group is None and matched_view.get("groupBy"):
                effective_group = matched_view.get("groupBy")

    ext_only = _extract_dbase_ext_filter(parsed_db.get("filters"))
    field_errors: list[dict[str, Any]] = []
    if db_info["parseError"]:
        field_errors.append({"path": db_rel, "field": "__schema__", "raw": None, "reason": db_info["parseError"]})

    relation_targets_meta, relation_schemas, rel_warnings = _load_relation_target_context(
        root_real, db_real, parsed_db, scope,
    )
    field_errors.extend(rel_warnings)

    sql_db = query_db_path(root_real)
    lock = _db_lock(sql_db)
    raw_rows: list[sqlite3.Row] = []
    relations_by_src: dict[str, dict[str, list[dict[str, Any]]]] = {}
    target_docs: dict[str, dict[str, Any]] = {}

    with lock:
        with closing(_open_rw(sql_db)) as conn:
            if target_folders:
                placeholders = ",".join("?" for _ in target_folders)
                params: list[Any] = list(target_folders)
                sql = f"SELECT id, path, folder, name, ext, mtime, size, frontmatter_json, tags_json FROM docs WHERE folder IN ({placeholders})"
                if ext_only:
                    sql += " AND ext = ?"
                    params.append(ext_only)
                if db_rel:
                    sql += " AND path != ?"
                    params.append(db_rel)
                raw_rows = conn.execute(sql, params).fetchall()

            src_paths = [str(r["path"]) for r in raw_rows]
            if src_paths:
                # Batch JOIN lookup of relation targets via refs table.
                path_targets: list[tuple[str, str, str, str]] = []
                for i in range(0, len(src_paths), 500):
                    batch = src_paths[i:i + 500]
                    placeholders = ",".join("?" for _ in batch)
                    rel_sql = (
                        "SELECT r.src_path, r.field, r.target_id, r.raw_path, "
                        "d.id AS resolved_id, d.path AS resolved_path, d.name AS resolved_name "
                        "FROM refs r "
                        "LEFT JOIN docs d ON r.target_id IS NOT NULL AND r.target_id != '' AND r.target_id = d.id "
                        f"WHERE r.field != '$outgoing' AND r.src_path IN ({placeholders})"
                    )
                    for ref_row in conn.execute(rel_sql, batch).fetchall():
                        src_path = str(ref_row["src_path"])
                        field = str(ref_row["field"])
                        if ref_row["resolved_path"]:
                            relations_by_src.setdefault(src_path, {}).setdefault(field, []).append({
                                "id": ref_row["resolved_id"],
                                "path": str(ref_row["resolved_path"]),
                                "title": Path(str(ref_row["resolved_name"])).stem,
                                "raw": ref_row["raw_path"],
                            })
                        else:
                            path_targets.append((src_path, field, str(ref_row["raw_path"] or ""), str(ref_row["target_id"] or "")))

                if path_targets:
                    fallback_paths: dict[tuple[str, str, str], str] = {}
                    for src_path, field, raw_path, _tid in path_targets:
                        parent = str(Path(src_path).parent.as_posix())
                        cand = os.path.normpath(os.path.join("" if parent == "." else parent, raw_path)).replace("\\", "/")
                        fallback_paths[(src_path, field, raw_path)] = cand
                    unique_cands = sorted(set(fallback_paths.values()))
                    doc_by_path: dict[str, tuple[Optional[str], str, str]] = {}
                    for i in range(0, len(unique_cands), 500):
                        batch = unique_cands[i:i + 500]
                        placeholders = ",".join("?" for _ in batch)
                        for drow in conn.execute(
                            f"SELECT id, path, name FROM docs WHERE path IN ({placeholders})", batch
                        ).fetchall():
                            doc_by_path[str(drow["path"])] = (drow["id"], str(drow["path"]), Path(str(drow["name"])).stem)
                    for src_path, field, raw_path, tid in path_targets:
                        resolved = doc_by_path.get(fallback_paths[(src_path, field, raw_path)])
                        if resolved:
                            relations_by_src.setdefault(src_path, {}).setdefault(field, []).append({
                                "id": resolved[0],
                                "path": resolved[1],
                                "title": resolved[2],
                                "raw": raw_path,
                            })
                        else:
                            relations_by_src.setdefault(src_path, {}).setdefault(field, []).append({
                                "id": tid or None,
                                "path": None,
                                "title": Path(raw_path).stem if raw_path else raw_path,
                                "raw": raw_path,
                            })

                # Batch-load linked target docs for cross-table formula lookups `[客户].[城市]` (zero N+1!).
                linked_paths = sorted({
                    item["path"]
                    for field_map in relations_by_src.values()
                    for items in field_map.values()
                    for item in items
                    if item.get("path")
                })
                for i in range(0, len(linked_paths), 500):
                    batch = linked_paths[i:i + 500]
                    placeholders = ",".join("?" for _ in batch)
                    for drow in conn.execute(
                        f"SELECT id, path, folder, name, frontmatter_json, tags_json FROM docs WHERE path IN ({placeholders})",
                        batch,
                    ).fetchall():
                        try:
                            dfm = json.loads(drow["frontmatter_json"] or "{}")
                            if not isinstance(dfm, dict):
                                dfm = {}
                        except ValueError:
                            dfm = {}
                        try:
                            dtags = json.loads(drow["tags_json"] or "[]")
                            if not isinstance(dtags, list):
                                dtags = []
                        except ValueError:
                            dtags = []
                        target_docs[str(drow["path"])] = {
                            "id": drow["id"],
                            "path": str(drow["path"]),
                            "folder": str(drow["folder"]),
                            "name": str(drow["name"]),
                            "fm": dfm,
                            "tags": dtags,
                        }

    formula_props = [p for p in schema_props if p["type"] == "formula"]
    target_coerced_cache: dict[tuple[str, str], dict[str, Any]] = {}

    rows: list[dict[str, Any]] = []
    for r in raw_rows:
        rel_path = str(r["path"])
        try:
            fm = json.loads(r["frontmatter_json"] or "{}")
            if not isinstance(fm, dict):
                fm = {}
        except ValueError:
            fm = {}
        try:
            tags = json.loads(r["tags_json"] or "[]")
            if not isinstance(tags, list):
                tags = []
        except ValueError:
            tags = []

        coerced, coerce_errs = _coerce_doc_properties(fm, schema_props)
        for fname, raw_val, reason in coerce_errs:
            field_errors.append({"path": rel_path, "field": fname, "raw": raw_val, "reason": reason})

        computed: dict[str, Any] = {}
        row_env: dict[str, Any] = {
            **coerced,
            "file.path": rel_path,
            "file.name": str(r["name"]),
            "file.folder": str(r["folder"]),
            "file.ext": str(r["ext"]),
            "file.size": int(r["size"] or 0),
            "file.mtime": int(r["mtime"] or 0),
            "file.tags": tags,
        }
        rel_resolver = _make_relation_resolver(
            rel_path, relations_by_src, target_docs, target_coerced_cache, relation_schemas,
        )
        for fprop in formula_props:
            fname = fprop["name"]
            expr = fprop["formula"]
            if not expr.strip():
                computed[fname] = None
                continue
            try:
                val = eval_formula(expr, row_env, relation_resolver=rel_resolver)
                computed[fname] = val
                row_env[fname] = val
            except Exception as exc:  # noqa: BLE001 - syntax/runtime error must degrade gracefully
                computed[fname] = None
                field_errors.append({"path": rel_path, "field": fname, "raw": expr, "reason": str(exc)})

        rows.append({
            "id": r["id"],
            "path": rel_path,
            "folder": str(r["folder"]),
            "name": str(r["name"]),
            "ext": str(r["ext"]),
            "mtime": int(r["mtime"] or 0),
            "size": int(r["size"] or 0),
            "tags": tags,
            "properties": coerced,
            "computed": computed,
            "relations": relations_by_src.get(rel_path, {}),
        })

    # Apply structured/JSONLogic filter and search.
    needle = (search or "").strip().casefold()
    filtered: list[dict[str, Any]] = []
    for row in rows:
        if filters is not None and not _eval_filter(filters, row):
            continue
        if needle:
            prop_text = " ".join(str(v) for v in row["properties"].values() if isinstance(v, (str, int, float, bool)))
            hay = f"{row['name']} {row['path']} {row.get('id') or ''} {' '.join(row['tags'])} {prop_text}".casefold()
            if needle not in hay:
                continue
        filtered.append(row)

    # Sort.
    sort_specs = _normalize_sort(effective_sort)
    for field, desc in reversed(sort_specs):
        # Keep empty/None values at the end regardless of ASC/DESC.
        present = [row for row in filtered if not _is_empty(_field_value(row, field))]
        empty = [row for row in filtered if _is_empty(_field_value(row, field))]
        present.sort(key=lambda row: _sort_key_for_value(_field_value(row, field)), reverse=desc)
        filtered = present + empty
    if not sort_specs:
        filtered.sort(key=lambda row: row["path"])

    total = len(filtered)

    # Group counts.
    group_field: Optional[str] = None
    if isinstance(effective_group, str) and effective_group.strip():
        group_field = effective_group.strip()
    elif isinstance(effective_group, dict) and isinstance(effective_group.get("property"), str):
        group_field = effective_group["property"].strip()

    groups: list[dict[str, Any]] = []
    if group_field:
        counts: dict[str, int] = {}
        for row in filtered:
            raw_key = _field_value(row, group_field)
            key = "" if raw_key is None else (json.dumps(raw_key, ensure_ascii=False) if isinstance(raw_key, (list, dict)) else str(raw_key))
            counts[key] = counts.get(key, 0) + 1
        groups = [{"key": k, "count": v} for k, v in counts.items()]

    # Aggregates.
    aggregates: dict[str, Any] = {"count": total, "fields": {}}
    if include_aggregates:
        agg_fields = [p["name"] for p in schema_props if p["type"] in ("number", "formula")]
        for fname in agg_fields:
            nums: list[float] = []
            for row in filtered:
                val = _field_value(row, fname)
                if isinstance(val, (int, float)) and not isinstance(val, bool) and not math.isnan(val) and not math.isinf(val):
                    nums.append(val)
            if nums:
                aggregates["fields"][fname] = {
                    "count": len(nums),
                    "sum": sum(nums),
                    "avg": sum(nums) / len(nums),
                    "min": min(nums),
                    "max": max(nums),
                }

    safe_offset = max(0, int(offset))
    safe_limit = max(1, min(int(limit), 1000))
    page = filtered[safe_offset:safe_offset + safe_limit]
    next_offset = safe_offset + len(page)
    has_more = next_offset < total

    return {
        "rows": page,
        "total": total,
        "offset": safe_offset,
        "limit": safe_limit,
        "hasMore": has_more,
        "nextOffset": next_offset if has_more else None,
        "groups": groups,
        "aggregates": aggregates,
        "fieldErrors": field_errors,
        "relationTargets": relation_targets_meta,
        "formulaExprs": {p["name"]: p["formula"] for p in formula_props},
        "signature": sync_info["signature"],
        "mode": "sqlite-derived",
    }


def eval_formula_column(
    root: Path,
    scope: Any,
    db_path: Path,
    field: str,
    formula: str,
    *,
    paths: Optional[list[str]] = None,
    extra_computed: Optional[dict[str, dict[str, Any]]] = None,
    deny: Callable[[Path], bool] = lambda _p: False,
) -> dict[str, Any]:
    """Evaluate ONE formula column over already-indexed rows in ``dbase.sqlite``.

    Avoids full-table rescan, avoids re-evaluating unrelated formula columns, and uses the
    in-memory ``formula`` expression so newly added/edited formulas compute immediately
    without racing against debounced ``.dbase`` disk saves.
    """
    clean_field = (field or "").strip()
    if not clean_field:
        return {"field": "", "formula": formula, "values": {}, "errors": {}, "syntaxError": "字段名不能为空。"}
    if not isinstance(formula, str) or not formula.strip():
        return {"field": clean_field, "formula": "", "values": {}, "errors": {}, "syntaxError": None}
    try:
        parse_formula(formula)
    except FormulaSyntaxError as exc:
        return {
            "field": clean_field,
            "formula": formula,
            "values": {},
            "errors": {},
            "syntaxError": exc.message,
            "line": exc.line,
            "column": exc.column,
            "hint": exc.hint,
        }

    root_real = Path(os.path.realpath(root))
    db_real = Path(os.path.realpath(db_path))
    parsed_db, _parse_err = parse_dbase_yaml(db_real)
    schema_props = _schema_properties(parsed_db)
    _meta, relation_schemas, _rel_warn = _load_relation_target_context(root_real, db_real, parsed_db, scope)
    db_rel = db_real.relative_to(root_real).as_posix() if db_real.is_relative_to(root_real) else ""

    target_paths: Optional[list[str]] = None
    if paths is not None:
        target_paths = []
        for raw_p in paths:
            if not isinstance(raw_p, str) or not raw_p.strip():
                continue
            cleaned = raw_p.strip().replace("\\", "/")
            if cleaned.startswith(str(root_real)):
                cleaned = cleaned[len(str(root_real)):].lstrip("/")
            if cleaned != db_rel:
                target_paths.append(cleaned)
    else:
        db_info = resolve_dbase_folders(root_real, db_real, scope=scope, deny=deny)
        sync_from_scope(root_real, scope, deny=deny)
        target_folders: list[str] = db_info["sourceFolders"]
        if not target_folders:
            return {"field": clean_field, "formula": formula, "values": {}, "errors": {}, "syntaxError": None}

    sql_db = query_db_path(root_real)
    raw_rows: list[sqlite3.Row] = []
    relations_by_src: dict[str, dict[str, list[dict[str, Any]]]] = {}
    target_docs: dict[str, dict[str, Any]] = {}

    with _db_lock(sql_db):
        with closing(_open_rw(sql_db)) as conn:
            if target_paths is not None:
                for i in range(0, len(target_paths), 500):
                    batch = target_paths[i:i + 500]
                    placeholders = ",".join("?" for _ in batch)
                    raw_rows.extend(conn.execute(
                        "SELECT id, path, folder, name, ext, mtime, size, frontmatter_json, tags_json "
                        f"FROM docs WHERE path IN ({placeholders})",
                        batch,
                    ).fetchall())
            else:
                placeholders = ",".join("?" for _ in target_folders)
                params: list[Any] = list(target_folders)
                sql = f"SELECT id, path, folder, name, ext, mtime, size, frontmatter_json, tags_json FROM docs WHERE folder IN ({placeholders})"
                if db_rel:
                    sql += " AND path != ?"
                    params.append(db_rel)
                raw_rows = conn.execute(sql, params).fetchall()

            src_paths = [str(r["path"]) for r in raw_rows]
            if src_paths:
                path_targets: list[tuple[str, str, str, str]] = []
                for i in range(0, len(src_paths), 500):
                    batch = src_paths[i:i + 500]
                    placeholders = ",".join("?" for _ in batch)
                    rel_sql = (
                        "SELECT r.src_path, r.field, r.target_id, r.raw_path, "
                        "d.id AS resolved_id, d.path AS resolved_path, d.name AS resolved_name "
                        "FROM refs r "
                        "LEFT JOIN docs d ON r.target_id IS NOT NULL AND r.target_id != '' AND r.target_id = d.id "
                        f"WHERE r.field != '$outgoing' AND r.src_path IN ({placeholders})"
                    )
                    for ref_row in conn.execute(rel_sql, batch).fetchall():
                        src_path = str(ref_row["src_path"])
                        rfield = str(ref_row["field"])
                        if ref_row["resolved_path"]:
                            relations_by_src.setdefault(src_path, {}).setdefault(rfield, []).append({
                                "id": ref_row["resolved_id"],
                                "path": str(ref_row["resolved_path"]),
                                "title": Path(str(ref_row["resolved_name"])).stem,
                                "raw": ref_row["raw_path"],
                            })
                        else:
                            path_targets.append((src_path, rfield, str(ref_row["raw_path"] or ""), str(ref_row["target_id"] or "")))
                if path_targets:
                    fallback_paths: dict[tuple[str, str, str], str] = {}
                    for src_path, rfield, raw_path, _tid in path_targets:
                        parent = str(Path(src_path).parent.as_posix())
                        cand = os.path.normpath(os.path.join("" if parent == "." else parent, raw_path)).replace("\\", "/")
                        fallback_paths[(src_path, rfield, raw_path)] = cand
                    unique_cands = sorted(set(fallback_paths.values()))
                    doc_by_path: dict[str, tuple[Optional[str], str, str]] = {}
                    for i in range(0, len(unique_cands), 500):
                        batch = unique_cands[i:i + 500]
                        placeholders = ",".join("?" for _ in batch)
                        for drow in conn.execute(
                            f"SELECT id, path, name FROM docs WHERE path IN ({placeholders})", batch
                        ).fetchall():
                            doc_by_path[str(drow["path"])] = (drow["id"], str(drow["path"]), Path(str(drow["name"])).stem)
                    for src_path, rfield, raw_path, tid in path_targets:
                        resolved = doc_by_path.get(fallback_paths[(src_path, rfield, raw_path)])
                        if resolved:
                            relations_by_src.setdefault(src_path, {}).setdefault(rfield, []).append({
                                "id": resolved[0],
                                "path": resolved[1],
                                "title": resolved[2],
                                "raw": raw_path,
                            })
                        else:
                            relations_by_src.setdefault(src_path, {}).setdefault(rfield, []).append({
                                "id": tid or None,
                                "path": None,
                                "title": Path(raw_path).stem if raw_path else raw_path,
                                "raw": raw_path,
                            })

                linked_paths = sorted({
                    item["path"]
                    for field_map in relations_by_src.values()
                    for items in field_map.values()
                    for item in items
                    if item.get("path")
                })
                for i in range(0, len(linked_paths), 500):
                    batch = linked_paths[i:i + 500]
                    placeholders = ",".join("?" for _ in batch)
                    for drow in conn.execute(
                        f"SELECT id, path, folder, name, frontmatter_json, tags_json FROM docs WHERE path IN ({placeholders})",
                        batch,
                    ).fetchall():
                        try:
                            dfm = json.loads(drow["frontmatter_json"] or "{}")
                            if not isinstance(dfm, dict):
                                dfm = {}
                        except ValueError:
                            dfm = {}
                        try:
                            dtags = json.loads(drow["tags_json"] or "[]")
                            if not isinstance(dtags, list):
                                dtags = []
                        except ValueError:
                            dtags = []
                        target_docs[str(drow["path"])] = {
                            "id": drow["id"],
                            "path": str(drow["path"]),
                            "folder": str(drow["folder"]),
                            "name": str(drow["name"]),
                            "fm": dfm,
                            "tags": dtags,
                        }

    target_coerced_cache: dict[tuple[str, str], dict[str, Any]] = {}
    values: dict[str, Any] = {}
    errors: dict[str, str] = {}
    extra_map = extra_computed if isinstance(extra_computed, dict) else {}

    for r in raw_rows:
        rel_path = str(r["path"])
        try:
            fm = json.loads(r["frontmatter_json"] or "{}")
            if not isinstance(fm, dict):
                fm = {}
        except ValueError:
            fm = {}
        try:
            tags = json.loads(r["tags_json"] or "[]")
            if not isinstance(tags, list):
                tags = []
        except ValueError:
            tags = []
        coerced, _ = _coerce_doc_properties(fm, schema_props)
        row_extra = extra_map.get(rel_path)
        row_env: dict[str, Any] = {
            **coerced,
            **(row_extra if isinstance(row_extra, dict) else {}),
            "file.path": rel_path,
            "file.name": str(r["name"]),
            "file.folder": str(r["folder"]),
            "file.ext": str(r["ext"]),
            "file.size": int(r["size"] or 0),
            "file.mtime": int(r["mtime"] or 0),
            "file.tags": tags,
        }
        rel_resolver = _make_relation_resolver(
            rel_path, relations_by_src, target_docs, target_coerced_cache, relation_schemas,
        )
        try:
            values[rel_path] = eval_formula(formula, row_env, relation_resolver=rel_resolver)
        except Exception as exc:  # noqa: BLE001
            values[rel_path] = None
            errors[rel_path] = str(exc)

    return {
        "field": clean_field,
        "formula": formula,
        "values": values,
        "errors": errors,
        "syntaxError": None,
    }


def preview_formula(
    root: Path,
    scope: Any,
    db_path: Path,
    formula: str,
    *,
    sample_path: Optional[str] = None,
    deny: Callable[[Path], bool] = lambda _p: False,
) -> dict[str, Any]:
    """Validate and evaluate a candidate formula against one real record using ANTLR4 + SQLite refs."""
    if not isinstance(formula, str) or not formula.strip():
        return {"ok": False, "error": "请输入公式。", "line": 1, "column": 1, "hint": None, "value": None, "referencedFields": []}
    try:
        _tree, refs = parse_formula(formula)
    except FormulaSyntaxError as exc:
        return {
            "ok": False,
            "error": exc.message,
            "line": exc.line,
            "column": exc.column,
            "hint": exc.hint,
            "value": None,
            "referencedFields": [],
        }

    result = query_dbase(root, scope, db_path, limit=1000, include_aggregates=False, deny=deny)
    rows = result["rows"]
    if not rows:
        return {"ok": True, "error": None, "line": None, "column": None, "hint": None, "value": None, "samplePath": None, "referencedFields": refs}

    target_row = None
    if sample_path:
        clean_sample = sample_path.strip().replace("\\", "/")
        root_real = Path(os.path.realpath(root))
        if clean_sample.startswith(str(root_real)):
            clean_sample = clean_sample[len(str(root_real)):].lstrip("/")
        target_row = next((r for r in rows if r["path"] == clean_sample), None)
    if target_row is None:
        target_row = rows[0]

    env = {
        **target_row["properties"],
        **target_row["computed"],
        "file.path": target_row["path"],
        "file.name": target_row["name"],
        "file.folder": target_row["folder"],
        "file.ext": target_row["ext"],
        "file.size": target_row["size"],
        "file.mtime": target_row["mtime"],
        "file.tags": target_row["tags"],
    }

    # Resolve cross-table references from the relation target schemas already loaded by `query_dbase`.
    root_real = Path(os.path.realpath(root))
    db_real = Path(os.path.realpath(db_path))
    parsed_db, _ = parse_dbase_yaml(db_real)
    _meta, relation_schemas, _warn = _load_relation_target_context(root_real, db_real, parsed_db, scope)
    linked_paths = sorted({
        item["path"]
        for items in (target_row.get("relations") or {}).values()
        for item in items
        if item.get("path")
    })
    target_docs: dict[str, dict[str, Any]] = {}
    if linked_paths:
        sql_db = query_db_path(root_real)
        with _db_lock(sql_db):
            with closing(_open_rw(sql_db)) as conn:
                for i in range(0, len(linked_paths), 500):
                    batch = linked_paths[i:i + 500]
                    placeholders = ",".join("?" for _ in batch)
                    for drow in conn.execute(
                        f"SELECT id, path, folder, name, frontmatter_json, tags_json FROM docs WHERE path IN ({placeholders})",
                        batch,
                    ).fetchall():
                        try:
                            dfm = json.loads(drow["frontmatter_json"] or "{}")
                            if not isinstance(dfm, dict):
                                dfm = {}
                        except ValueError:
                            dfm = {}
                        try:
                            dtags = json.loads(drow["tags_json"] or "[]")
                            if not isinstance(dtags, list):
                                dtags = []
                        except ValueError:
                            dtags = []
                        target_docs[str(drow["path"])] = {
                            "id": drow["id"],
                            "path": str(drow["path"]),
                            "folder": str(drow["folder"]),
                            "name": str(drow["name"]),
                            "fm": dfm,
                            "tags": dtags,
                        }
    rel_map = {target_row["path"]: target_row.get("relations") or {}}
    rel_resolver = _make_relation_resolver(target_row["path"], rel_map, target_docs, {}, relation_schemas)

    try:
        val = eval_formula(formula, env, relation_resolver=rel_resolver)
        return {
            "ok": True,
            "error": None,
            "line": None,
            "column": None,
            "hint": None,
            "value": val,
            "samplePath": target_row["path"],
            "referencedFields": refs,
        }
    except Exception as exc:  # noqa: BLE001
        return {
            "ok": False,
            "error": str(exc),
            "line": 1,
            "column": 1,
            "hint": None,
            "value": None,
            "samplePath": target_row["path"],
            "referencedFields": refs,
        }
