"""Aggregated, read-only session, quick-access project session, and workspace bootstrap endpoints.

Reads each profile's ``state.db`` directly with short-lived ``mode=ro`` SQLite connections (avoiding
Hermes's 24-permit process-wide read pool semaphore), uses ``idx_sessions_source`` ``source IN (...)``
rewriting so huge cron-dominated DBs return non-cron rows in milliseconds, caches unchanged profiles
by ``(db_mtime_ns, db_size, wal_mtime_ns, wal_size)`` with per-profile single-flight locking, and
fetches message previews only for the final paginated window.
The project bootstrap is the exception: it now reads the official projects service,
whose own additive schema migration may run when a new-version project store opens.
"""

from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import threading
import time
from contextlib import closing
from pathlib import Path
from typing import Any, Callable, Optional

from fastapi import HTTPException, Request, Response

_DEFAULT_EXCLUDED_SOURCES = frozenset({"cron"})
_ACTIVE_WINDOW_SECONDS = 300.0
_PREVIEW_MAX_CHARS = 180
_SQLITE_TIMEOUT_SECONDS = 2.0

_CACHE_LOCK = threading.Lock()
_PROFILE_LOCKS: dict[str, threading.Lock] = {}
# Key: (profile_name, db_path, include_cron) -> (stamp, rows, had_error)
_PROFILE_CACHE: dict[tuple[str, str, bool], tuple[tuple[int, int, int, int], list[dict[str, Any]]]] = {}
_SCHEMA_COLS_CACHE: dict[tuple[str, int, int], set[str]] = {}


def _profile_lock(key: str) -> threading.Lock:
    with _CACHE_LOCK:
        lock = _PROFILE_LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _PROFILE_LOCKS[key] = lock
        return lock


def _db_stamp(db_path: Path) -> Optional[tuple[int, int, int, int]]:
    try:
        st = os.stat(db_path)
    except OSError:
        return None
    wal = db_path.with_name(db_path.name + "-wal")
    try:
        wst = os.stat(wal)
        wal_stamp = (wst.st_mtime_ns, wst.st_size)
    except OSError:
        wal_stamp = (0, 0)
    return (st.st_mtime_ns, st.st_size, wal_stamp[0], wal_stamp[1])


def _open_ro(db_path: Path) -> sqlite3.Connection:
    # Quote '?' / '#' / '%' safely for SQLite URI syntax.
    escaped = str(db_path).replace("%", "%25").replace("?", "%3F").replace("#", "%23")
    conn = sqlite3.connect(f"file:{escaped}?mode=ro", uri=True, timeout=_SQLITE_TIMEOUT_SECONDS)
    conn.row_factory = sqlite3.Row
    return conn


def _table_columns(conn: sqlite3.Connection, table: str, db_key: str, stamp: tuple[int, int, int, int]) -> set[str]:
    cache_key = (f"{db_key}:{table}", stamp)
    with _CACHE_LOCK:
        cached = _SCHEMA_COLS_CACHE.get(cache_key)
        if cached is not None:
            return cached
    cols = {str(row[1]) for row in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    with _CACHE_LOCK:
        if len(_SCHEMA_COLS_CACHE) > 512:
            _SCHEMA_COLS_CACHE.clear()
        _SCHEMA_COLS_CACHE[cache_key] = cols
    return cols


def _col(cols: set[str], name: str, default_sql: str = "NULL") -> str:
    return name if name in cols else f"{default_sql} AS {name}"


def _list_profile_homes(wanted: Optional[set[str]] = None) -> list[tuple[str, Path]]:
    from hermes_cli import profiles as profiles_mod

    rows: list[tuple[str, Path]] = []
    for info in profiles_mod.list_profiles(lazy_skill_count=True):
        name = str(getattr(info, "name", "") or "").strip()
        if not name or (wanted is not None and name not in wanted):
            continue
        raw_path = getattr(info, "path", None)
        home = Path(str(raw_path)) if raw_path else profiles_mod.get_profile_dir(profiles_mod.normalize_profile_name(name))
        rows.append((name, home))
    return rows


def _read_profile_rows(
    profile_name: str,
    db_path: Path,
    *,
    include_cron: bool,
) -> list[dict[str, Any]]:
    """Read compact session rows for one profile with stamp caching and single-flight locking."""
    stamp = _db_stamp(db_path)
    if stamp is None:
        return []
    cache_key = (profile_name, str(db_path), include_cron)
    with _CACHE_LOCK:
        cached = _PROFILE_CACHE.get(cache_key)
        if cached is not None and cached[0] == stamp:
            return cached[1]

    lock = _profile_lock(f"{profile_name}:{db_path}:{int(include_cron)}")
    with lock:
        stamp = _db_stamp(db_path)
        if stamp is None:
            return []
        with _CACHE_LOCK:
            cached = _PROFILE_CACHE.get(cache_key)
            if cached is not None and cached[0] == stamp:
                return cached[1]

        with closing(_open_ro(db_path)) as conn:
            cols = _table_columns(conn, "sessions", str(db_path), stamp)
            if not cols or "id" not in cols:
                return []

            where_parts: list[str] = []
            params: list[Any] = []
            if "hidden" in cols:
                where_parts.append("COALESCE(hidden, 0) = 0")
            if "parent_session_id" in cols:
                # Hermes stores user-created branches as children too. Only surface
                # a native fork marker for this parent, never arbitrary worker rows.
                visible = "parent_session_id IS NULL"
                if "model_config" in cols:
                    visible += (" OR CASE WHEN json_valid(model_config) THEN "
                                "json_extract(model_config, '$._branched_from') END = parent_session_id")
                where_parts.append(f"({visible})")

            if not include_cron and "source" in cols:
                distinct_rows = conn.execute("SELECT DISTINCT source FROM sessions").fetchall()
                keep_sources = [str(r[0]) for r in distinct_rows if r[0] is not None and str(r[0]) != "cron"]
                has_null = any(r[0] is None for r in distinct_rows)
                if len(keep_sources) > 500:
                    where_parts.append("(source IS NULL OR source != 'cron')")
                elif keep_sources and has_null:
                    placeholders = ",".join("?" for _ in keep_sources)
                    where_parts.append(f"(source IS NULL OR source IN ({placeholders}))")
                    params.extend(keep_sources)
                elif keep_sources:
                    placeholders = ",".join("?" for _ in keep_sources)
                    where_parts.append(f"source IN ({placeholders})")
                    params.extend(keep_sources)
                elif has_null:
                    where_parts.append("source IS NULL")
                else:
                    with _CACHE_LOCK:
                        _PROFILE_CACHE[cache_key] = (stamp, [])
                    return []

            select_sql = ", ".join([
                _col(cols, "id"),
                _col(cols, "source", "''"),
                _col(cols, "title"),
                _col(cols, "cwd"),
                _col(cols, "started_at", "0"),
                _col(cols, "ended_at"),
                _col(cols, "last_activity_at"),
                _col(cols, "message_count", "0"),
                _col(cols, "archived", "0"),
                _col(cols, "pinned", "0"),
                _col(cols, "git_branch"),
                _col(cols, "project_id"),
                _col(cols, "last_read_at"),
            ])
            where_sql = f"WHERE {' AND '.join(where_parts)}" if where_parts else ""
            sql = f"SELECT {select_sql} FROM sessions {where_sql}"
            fetched = conn.execute(sql, params).fetchall()

        rows: list[dict[str, Any]] = []
        for row in fetched:
            sid = str(row["id"] or "").strip()
            if not sid:
                continue
            started_at = _float_or_none(row["started_at"])
            ended_at = _float_or_none(row["ended_at"])
            last_activity_at = _float_or_none(row["last_activity_at"])
            last_active = last_activity_at or ended_at or started_at or 0.0
            last_read_at = _float_or_none(row["last_read_at"])
            project_id = row["project_id"]
            item: dict[str, Any] = {
                "id": sid,
                "profile": profile_name,
                "is_default_profile": profile_name == "default",
                "source": row["source"] or "",
                "title": row["title"],
                "cwd": row["cwd"],
                "started_at": started_at,
                "ended_at": ended_at,
                "last_active": last_active,
                "message_count": int(row["message_count"] or 0),
                "archived": bool(row["archived"]),
                "pinned": bool(row["pinned"]),
                "git_branch": row["git_branch"],
                "unread": bool(last_read_at is not None and last_activity_at is not None and last_activity_at > last_read_at),
                "preview": "",
            }
            if isinstance(project_id, str) and project_id.strip():
                item["project"] = {"id": project_id.strip()}
            rows.append(item)

        with _CACHE_LOCK:
            _PROFILE_CACHE[cache_key] = (stamp, rows)
        return rows


def _float_or_none(value: Any) -> Optional[float]:
    if value is None:
        return None
    try:
        num = float(value)
    except (TypeError, ValueError):
        return None
    return num if num == num else None


def _attach_previews(rows: list[dict[str, Any]], db_by_profile: dict[str, Path]) -> None:
    """Load short previews from ``messages`` strictly for the paginated result rows."""
    by_profile: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        if row.get("message_count", 0) <= 0:
            continue
        by_profile.setdefault(row["profile"], []).append(row)

    for profile_name, items in by_profile.items():
        db_path = db_by_profile.get(profile_name)
        if not db_path or not db_path.is_file():
            continue
        ids = [item["id"] for item in items]
        placeholders = ",".join("?" for _ in ids)
        previews: dict[str, str] = {}
        try:
            with closing(_open_ro(db_path)) as conn:
                sql = (
                    f"SELECT session_id, content FROM messages "
                    f"WHERE session_id IN ({placeholders}) AND role = 'user' AND content IS NOT NULL AND content != '' "
                    f"ORDER BY session_id ASC, id ASC"
                )
                for msg in conn.execute(sql, ids).fetchall():
                    sid = str(msg["session_id"])
                    if sid in previews:
                        continue
                    raw = msg["content"]
                    if isinstance(raw, str):
                        text = " ".join(raw.split())
                        if text:
                            previews[sid] = text[:_PREVIEW_MAX_CHARS]
        except sqlite3.Error:
            continue
        for item in items:
            if item["id"] in previews:
                item["preview"] = previews[item["id"]]


def _norm_prefix(value: str) -> str:
    raw = str(value or "").strip()
    if not raw:
        return ""
    if raw == "/":
        return "/"
    return raw.rstrip("/\\")


def _cwd_matches_prefix(cwd: Optional[str], prefix: str) -> bool:
    if not prefix or not cwd:
        return False
    norm_cwd = _norm_prefix(cwd)
    if prefix == "/":
        return norm_cwd.startswith("/")
    return norm_cwd == prefix or norm_cwd.startswith(prefix + "/") or norm_cwd.startswith(prefix + "\\")


def _csv_set(raw: Optional[str]) -> set[str]:
    if not raw:
        return set()
    return {item.strip() for item in raw.split(",") if item.strip()}


def compute_sessions_etag(
    *,
    profile_homes: list[tuple[str, Path]],
    limit: int = 100,
    offset: int = 0,
    min_messages: int = 0,
    archived: str = "exclude",
    order: str = "recent",
    source: Optional[str] = None,
    exclude_sources: Optional[str] = None,
    search: Optional[str] = None,
    cwd_prefix: Optional[str] = None,
    now: Optional[float] = None,
) -> str:
    """Compute a cheap ETag from each profile DB's stat stamp and normalized query parameters."""
    ts_now = time.time() if now is None else now
    stamps = [[name, _db_stamp(home / "state.db")] for name, home in sorted(profile_homes, key=lambda item: item[0])]
    basis = {
        "stamps": stamps,
        "limit": max(0, min(int(limit), 500)),
        "offset": max(0, int(offset)),
        "min_messages": max(0, int(min_messages)),
        "archived": archived,
        "order": order,
        "source": source or "",
        "exclude_sources": sorted(_csv_set(exclude_sources)),
        "search": (search or "").strip().casefold(),
        "cwd_prefix": _norm_prefix(cwd_prefix) if cwd_prefix else "",
        "bucket": int(ts_now // 60),
    }
    encoded = json.dumps(basis, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode("utf-8")
    return f'"{hashlib.sha1(encoded).hexdigest()[:20]}"'


def _conditional_json(request: Optional[Request], payload: dict[str, Any], etag: Optional[str] = None) -> Any:
    encoded = json.dumps(payload, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode("utf-8")
    resolved_etag = etag or f'"{hashlib.sha1(encoded).hexdigest()[:20]}"'
    headers = {"ETag": resolved_etag, "Cache-Control": "no-cache"}
    if request is not None:
        inm = request.headers.get("if-none-match")
        if inm and (resolved_etag in inm or inm.strip() == "*"):
            return Response(status_code=304, headers=headers)
    return Response(content=encoded, media_type="application/json", headers=headers)


def _clear_cache() -> None:
    with _CACHE_LOCK:
        _PROFILE_CACHE.clear()
        _SCHEMA_COLS_CACHE.clear()


def query_sessions(
    *,
    profile_homes: list[tuple[str, Path]],
    limit: int = 100,
    offset: int = 0,
    min_messages: int = 0,
    archived: str = "exclude",
    order: str = "recent",
    source: Optional[str] = None,
    exclude_sources: Optional[str] = None,
    search: Optional[str] = None,
    cwd_prefix: Optional[str] = None,
    now: Optional[float] = None,
) -> dict[str, Any]:
    if archived not in ("exclude", "only", "include"):
        raise HTTPException(400, "archived must be one of: exclude, only, include")
    if order not in ("created", "recent"):
        raise HTTPException(400, "order must be one of: created, recent")

    safe_limit = max(0, min(int(limit), 500))
    safe_offset = max(0, int(offset))
    min_msg = max(0, int(min_messages))
    excluded = _csv_set(exclude_sources)
    include_cron = (source == "cron") or (not source and "cron" not in excluded)
    if source == "cron":
        excluded.discard("cron")
    needle = (search or "").strip().casefold()
    norm_prefix = _norm_prefix(cwd_prefix) if cwd_prefix else ""
    ts_now = time.time() if now is None else now

    merged: list[dict[str, Any]] = []
    totals: dict[str, int] = {}
    errors: list[dict[str, str]] = []
    db_by_profile: dict[str, Path] = {}

    for name, home in profile_homes:
        db_path = home / "state.db"
        db_by_profile[name] = db_path
        if not db_path.is_file():
            totals[name] = 0
            continue
        try:
            raw_rows = _read_profile_rows(name, db_path, include_cron=include_cron)
        except sqlite3.Error as exc:
            errors.append({"profile": name, "error": str(exc)})
            continue

        count = 0
        for row in raw_rows:
            if archived == "exclude" and row["archived"]:
                continue
            if archived == "only" and not row["archived"]:
                continue
            if row["message_count"] < min_msg:
                continue
            src = row["source"]
            if source and src != source:
                continue
            if excluded and src in excluded:
                continue
            if norm_prefix and not _cwd_matches_prefix(row["cwd"], norm_prefix):
                continue
            if needle:
                hay = f"{row.get('title') or ''} {row['id']} {row.get('cwd') or ''} {name}".casefold()
                if needle not in hay:
                    continue
            count += 1
            merged.append(row)
        totals[name] = count

    sort_key = "last_active" if order == "recent" else "started_at"
    merged.sort(key=lambda item: (item.get(sort_key) or 0.0, item.get("started_at") or 0.0, item["id"]), reverse=True)
    total = len(merged)
    page_raw = merged[safe_offset:safe_offset + safe_limit]
    page = [dict(item) for item in page_raw]
    _attach_previews(page, db_by_profile)
    for item in page:
        active_ts = item.get("last_active") or 0.0
        item["is_active"] = bool(item.get("ended_at") is None and active_ts > 0 and (ts_now - active_ts) < _ACTIVE_WINDOW_SECONDS)

    next_offset = safe_offset + len(page)
    has_more = next_offset < total
    return {
        "sessions": page,
        "total": total,
        "profileTotals": totals,
        "limit": safe_limit,
        "offset": safe_offset,
        "hasMore": has_more,
        "nextOffset": next_offset if has_more else None,
        "errors": errors,
        "storage": {},
    }


def query_project_sessions(
    *,
    owner: str,
    project_id: str,
    roots: list[str],
    profile_homes: list[tuple[str, Path]],
    offset: int = 0,
    limit: int = 5,
    include_directory: bool = True,
    min_messages: int = 1,
    exclude_sources: Optional[list[str]] = None,
    search: Optional[str] = None,
    now: Optional[float] = None,
) -> dict[str, Any]:
    """Return one project's merged native + directory sessions in a single paginated response."""
    safe_limit = max(1, min(int(limit), 200))
    safe_offset = max(0, int(offset))
    min_msg = max(0, int(min_messages))
    raw_excluded = ["cron", "kanban", "oneshot"] if exclude_sources is None else exclude_sources
    excluded = {s.strip() for s in raw_excluded if s and s.strip()}
    include_cron = "cron" not in excluded
    norm_roots = [_norm_prefix(r) for r in roots if _norm_prefix(r)]
    needle = (search or "").strip().casefold()
    ts_now = time.time() if now is None else now

    deduped: dict[tuple[str, str], dict[str, Any]] = {}
    errors: list[dict[str, str]] = []
    db_by_profile: dict[str, Path] = {}

    for name, home in profile_homes:
        db_path = home / "state.db"
        db_by_profile[name] = db_path
        if not db_path.is_file():
            continue
        try:
            raw_rows = _read_profile_rows(name, db_path, include_cron=include_cron)
        except sqlite3.Error as exc:
            errors.append({"profile": name, "error": str(exc)})
            continue

        for row in raw_rows:
            if row["archived"]:
                continue
            if row["message_count"] < min_msg:
                continue
            if excluded and row["source"] in excluded:
                continue
            proj = row.get("project")
            is_native = bool(name == owner and isinstance(proj, dict) and proj.get("id") == project_id)
            is_dir = False
            if not is_native and include_directory and norm_roots:
                is_dir = any(_cwd_matches_prefix(row["cwd"], root) for root in norm_roots)
            if not is_native and not is_dir:
                continue
            if needle:
                hay = f"{row.get('title') or ''} {row['id']} {row.get('cwd') or ''} {name}".casefold()
                if needle not in hay:
                    continue
            deduped[(name, row["id"])] = row

    ordered = sorted(
        deduped.values(),
        key=lambda item: (item.get("last_active") or 0.0, item.get("started_at") or 0.0, item["id"]),
        reverse=True,
    )
    total = len(ordered)
    page = [dict(item) for item in ordered[safe_offset:safe_offset + safe_limit]]
    _attach_previews(page, db_by_profile)
    for item in page:
        active_ts = item.get("last_active") or 0.0
        item["is_active"] = bool(item.get("ended_at") is None and active_ts > 0 and (ts_now - active_ts) < _ACTIVE_WINDOW_SECONDS)

    next_offset = safe_offset + len(page)
    has_more = next_offset < total
    return {
        "sessions": page,
        "total": total,
        "offset": safe_offset,
        "limit": safe_limit,
        "hasMore": has_more,
        "nextOffset": next_offset if has_more else None,
        "errors": errors,
    }


def _read_profile_projects(profile_name: str, home: Path) -> list[dict[str, Any]]:
    """Use Hermes's project service, never infer project membership from raw project SQL."""
    from hermes_cli import projects_db
    shared = callable(getattr(projects_db, "shared_projects_root", None))
    database = projects_db.projects_db_path(home) if shared else home / "projects.db"
    if not database.is_file() and not (shared and (home / "projects.db").is_file()):
        return []
    scope = {"profile": profile_name} if shared else {}
    with projects_db.connect_closing(database, **scope) as conn:
        projects = projects_db.list_projects(conn, include_archived=False, **scope)
        active_id = projects_db.get_active_id(conn, **scope)
        return [{
            "id": project.id,
            "ownerProfile": profile_name,  # routing profile, not a native business owner
            **({"nativeAgents": list(project.agents)} if shared else {}),
            "name": project.name,
            "slug": project.slug,
            "description": project.description,
            "icon": project.icon,
            "color": project.color,
            "boardSlug": project.board_slug,
            "primaryPath": project.primary_path,
            "archived": project.archived,
            "active": project.id == active_id,
            "folderPaths": [folder.path for folder in project.folders],
            "folders": len(project.folders),
            "createdAt": project.created_at,
        } for project in projects]


def _read_hosted_rooms(owner_profile: str, db_path: Path) -> tuple[list[dict[str, Any]], set[str]]:
    if not db_path.is_file():
        return [], set()
    groups: list[dict[str, Any]] = []
    retired: set[str] = set()
    with closing(_open_ro(db_path)) as conn:
        tables = {str(r[0]) for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
        if "hosted_room_retired_ids" in tables:
            retired = {str(r[0]) for r in conn.execute("SELECT room_id FROM hosted_room_retired_ids").fetchall()}
        if "hosted_rooms" not in tables:
            return [], retired
        cols = {str(r[1]) for r in conn.execute("PRAGMA table_info(hosted_rooms)").fetchall()}
        if "room_id" not in cols:
            return [], retired
        where = "WHERE disbanded_at IS NULL" if "disbanded_at" in cols else ""
        select_sql = ", ".join([
            _col(cols, "room_id"),
            _col(cols, "name", "''"),
            _col(cols, "members_json", "'[]'"),
            _col(cols, "updated_at"),
        ])
        for row in conn.execute(f"SELECT {select_sql} FROM hosted_rooms {where}").fetchall():
            try:
                raw_members = json.loads(row["members_json"] or "[]")
            except (TypeError, ValueError):
                raw_members = []
            members = []
            if isinstance(raw_members, list):
                for m in raw_members:
                    if isinstance(m, dict):
                        members.append({
                            "profile": m.get("profile"),
                            "displayName": m.get("display_name") or m.get("displayName"),
                            "memberId": m.get("member_id") or m.get("memberId"),
                        })
            groups.append({
                "roomId": str(row["room_id"]),
                "name": str(row["name"] or ""),
                "ownerProfile": owner_profile,
                "updatedAt": _float_or_none(row["updated_at"]),
                "members": members,
            })
    return groups, retired


def workspace_bootstrap(profile_homes: list[tuple[str, Path]]) -> dict[str, Any]:
    """Read every profile's projects and hosted Bot Groups in one HTTP request."""
    projects: list[dict[str, Any]] = []
    project_errors: dict[str, str] = {}
    groups_by_key: dict[tuple[str, str], dict[str, Any]] = {}
    group_errors: dict[str, str] = {}

    for name, home in profile_homes:
        try:
            projects.extend(_read_profile_projects(name, home))
        except sqlite3.Error as exc:
            project_errors[name] = str(exc)
        for db_name in ("state.db", "shared-state.db"):
            try:
                rooms, retired = _read_hosted_rooms(name, home / db_name)
                for room in rooms:
                    groups_by_key[(name, room["roomId"])] = room
                for rid in retired:
                    groups_by_key.pop((name, rid), None)
            except sqlite3.Error as exc:
                group_errors[name] = str(exc)

    from hermes_cli import projects_db
    return {
        "nativeProjectSharing": callable(getattr(projects_db, "shared_projects_root", None)),
        "projects": projects,
        "projectErrors": project_errors,
        "groups": list(groups_by_key.values()),
        "groupErrors": group_errors,
    }


def list_profile_homes(wanted: Optional[set[str]] = None) -> list[tuple[str, Path]]:
    return _list_profile_homes(wanted)


def find_primary_bot_chat(profile: str = "default", title: str = "Bot Chat") -> Optional[dict[str, Any]]:
    """Locate a profile's canonical Bot Chat session even when ``hidden = 1`` (Hermes hides Bot Chat by default)."""
    wanted = {profile.strip() or "default"}
    homes = _list_profile_homes(wanted)
    if not homes:
        return None
    name, home = homes[0]
    db_path = home / "state.db"
    if not db_path.is_file():
        return None
    with closing(_open_ro(db_path)) as conn:
        stamp = _db_stamp(db_path)
        if stamp is None:
            return None
        cols = _table_columns(conn, "sessions", str(db_path), stamp)
        if not cols or "id" not in cols or "title" not in cols:
            return None
        where = ["title = ?"]
        params: list[Any] = [title]
        if "archived" in cols:
            where.append("COALESCE(archived, 0) = 0")
        order_expr = "COALESCE(last_activity_at, ended_at, started_at, 0)" if "last_activity_at" in cols else "COALESCE(ended_at, started_at, 0)"
        select_sql = ", ".join([
            _col(cols, "id"),
            _col(cols, "title"),
            _col(cols, "cwd"),
            _col(cols, "started_at", "0"),
            _col(cols, "ended_at"),
            _col(cols, "last_activity_at"),
            _col(cols, "message_count", "0"),
            _col(cols, "hidden", "0"),
            _col(cols, "archived", "0"),
        ])
        row = conn.execute(
            f"SELECT {select_sql} FROM sessions WHERE {' AND '.join(where)} ORDER BY {order_expr} DESC LIMIT 1",
            params,
        ).fetchone()
        if row is None:
            return None
        return {
            "id": str(row["id"]),
            "profile": name,
            "title": str(row["title"] or title),
            "cwd": row["cwd"],
            "startedAt": _float_or_none(row["started_at"]),
            "lastActive": _float_or_none(row["last_activity_at"]) or _float_or_none(row["ended_at"]) or _float_or_none(row["started_at"]),
            "messageCount": int(row["message_count"] or 0),
            "hidden": bool(row["hidden"]),
            "archived": bool(row["archived"]),
        }


def conditional_json(request: Optional[Request], payload: dict[str, Any], etag: Optional[str] = None) -> Any:
    return _conditional_json(request, payload, etag=etag)
