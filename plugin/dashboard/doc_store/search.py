"""Index-only file, folder, and document search for ``doc_store``.

Reads directly from the project's existing indexes without walking the filesystem or rebuilding caches:
- ``<DAYDAYOS_HOME>/db/<project_id>/index.sqlite`` (SQLite read-only: ALL files, synthetic folders, docs, FTS5 content)
- ``<root>/.files.index.jsonl`` + per-folder ``<dir>/.files.jsonl`` shards (fallback when ``index.sqlite`` is absent)

Supports Hermes-compatible ``@`` reference queries (``@``, ``@file:``, ``@folder:``, ``@dir/``, ``@keyword``)
as well as plain keyword queries for the ``doc_store search`` CLI and Web search endpoint.
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Callable, Iterable, Optional

from . import file_index, index, rules, vector_daemon

_DIRECTIVE_HINTS: tuple[tuple[str, str], ...] = (
    ("@diff", "git diff"),
    ("@staged", "staged diff"),
    ("@file:", "引用文件"),
    ("@folder:", "引用文件夹"),
    ("@url:", "抓取链接"),
    ("@git:", "git log"),
)
_BUILTIN_PREFIXES = frozenset({"file", "folder", "url", "git", "diff", "staged"})

_DEFAULT_LIMIT = 30
_MAX_LIMIT = 100
MAX_SEARCH_RESULTS = 500


def _item(text: str, meta: str, display: Optional[str] = None, *, path: str = "", kind: str = "") -> dict[str, str]:
    out = {"text": text, "display": display if display is not None else text, "meta": meta}
    if path:
        out["path"] = path
    if kind:
        out["kind"] = kind
    return out


def _invalid_chars(value: str) -> bool:
    return any(ord(ch) < 0x20 or ord(ch) == 0x7F for ch in value)


def _match_rank(name: str, query: str) -> Optional[tuple[int, int]]:
    """Return a sortable rank tuple if *name* matches *query*, else ``None``.

    Lower tuple sorts first:
      0 = exact match
      1 = prefix match
      2 = substring match
      3 = ordered subsequence (fuzzy) match
    """
    n = name.lower()
    q = query.lower()
    if not q:
        return (0, 0)
    if n == q:
        return (0, len(n))
    if n.startswith(q):
        return (1, len(n) - len(q))
    idx = n.find(q)
    if idx >= 0:
        return (2, idx * 10 + len(n))
    # Only allow ordered-subsequence fuzzy matching for ASCII queries; CJK subsequence
    # causes unrelated matches such as "如果" hitting "如何...结果".
    if not q.isascii():
        return None
    qi = 0
    last = -1
    gaps = 0
    for ni, ch in enumerate(n):
        if ch == q[qi]:
            if last >= 0:
                gaps += ni - last - 1
            last = ni
            qi += 1
            if qi == len(q):
                return (3, gaps * 10 + ni)
    return None


def _quote_token(kind: str, rel: str) -> Optional[str]:
    """Quote a path token using a quote character absent from *rel* (Hermes parser has no escaping)."""
    for quote in ("`", '"', "'"):
        if quote not in rel:
            return f"@{kind}:{quote}{rel}{quote}"
    return None


def _directive_items(query: str) -> list[dict[str, str]]:
    q = query.lower()
    if not q:
        return [_item(text, meta, kind="directive") for text, meta in _DIRECTIVE_HINTS]
    out: list[dict[str, str]] = []
    for text, meta in _DIRECTIVE_HINTS:
        bare = text[1:].rstrip(":").lower()
        if bare.startswith(q):
            out.append(_item(text, meta, kind="directive"))
    return out


# --- Index readers (zero os.scandir) ------------------------------------------

def _read_manifest_dirs(root: Path) -> Optional[list[str]]:
    manifest_path = root / rules.FILES_INDEX_NAME
    if not manifest_path.is_file():
        return None
    try:
        lines = index.split_jsonl(manifest_path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError):
        return None
    dirs: list[str] = []
    for pos, line in enumerate(lines):
        try:
            record = json.loads(line)
        except ValueError:
            continue
        if not isinstance(record, dict):
            continue
        if pos == 0 and "版本" in record:
            continue
        rel_dir = record.get("dir")
        if isinstance(rel_dir, str):
            dirs.append(rel_dir)
    return dirs


def _iter_shard_entries(root: Path, dirs: Iterable[str]) -> Iterable[tuple[str, str, str, bool]]:
    """Yield ``(rel_path, folder, name, is_dir)`` from each listed shard's ``.files.jsonl``."""
    for rel_dir in dirs:
        folder_path = root / rel_dir if rel_dir else root
        entries = index.read_index(folder_path)
        for name, entry in entries.items():
            if not isinstance(entry, dict) or not name:
                continue
            rel_path = name if not rel_dir else f"{rel_dir}/{name}"
            is_dir = entry.get("类型") == index.FOLDER
            yield (rel_path, rel_dir, name, is_dir)


def _iter_sqlite_nodes(
    root: Path,
    *,
    folder: Optional[str] = None,
    only_docs: bool = False,
) -> Optional[list[tuple[str, str, str, bool]]]:
    """Read ``(rel_path, folder, name, is_dir)`` from local ``index.sqlite``."""
    return file_index.list_entries(root, folder=folder, only_docs=only_docs)


def _load_entries(
    root: Path,
    *,
    source: str = "auto",
    folder: Optional[str] = None,
    only_docs: bool = False,
) -> list[tuple[str, str, str, bool]]:
    """Load index entries strictly from ``index.sqlite`` and/or ``.files.index.jsonl`` shards."""
    if source in ("sqlite", "auto"):
        rows = _iter_sqlite_nodes(root, folder=folder, only_docs=only_docs)
        if rows is not None:
            return rows
        if source == "sqlite":
            return []

    dirs = _read_manifest_dirs(root)
    if dirs is not None:
        if folder is not None:
            target = folder.strip("/")
            wanted = [target] if target in dirs else ([target] if not target and "" in dirs else [])
            return list(_iter_shard_entries(root, wanted))
        return list(_iter_shard_entries(root, dirs))

    return []


# --- Search & listing ---------------------------------------------------------

def _format_entry(
    rel_path: str,
    folder: str,
    name: str,
    is_dir: bool,
    prefix_tag: str,
    include_meta_fields: bool,
) -> dict[str, str]:
    kind = "folder" if is_dir else (prefix_tag or "file")
    suffix = "/" if is_dir else ""
    meta = "dir" if is_dir else folder
    return _item(
        f"@{kind}:{rel_path}{suffix}",
        meta,
        name + suffix,
        path=rel_path if include_meta_fields else "",
        kind=kind if include_meta_fields else "",
    )


def _list_dir_from_index(
    root: Path,
    path_part: str,
    prefix_tag: str,
    limit: int,
    *,
    source: str,
    only_docs: bool,
    include_meta_fields: bool,
    deny: Optional[Callable[[Path], bool]],
) -> list[dict[str, str]]:
    cleaned = path_part.replace("\\", "/")
    if any(part == ".." for part in cleaned.split("/")):
        return []
    if cleaned.startswith("/"):
        cleaned = cleaned.lstrip("/")

    if not cleaned or cleaned == "." or cleaned.endswith("/"):
        rel_dir = cleaned.rstrip("/")
        match = ""
    else:
        rel_dir, _, match = cleaned.rpartition("/")

    entries = _load_entries(root, source=source, folder=rel_dir, only_docs=only_docs)
    # If refs.sqlite was empty/missing this folder on direct shard read, already handled by _load_entries.
    match_lower = match.lower()
    want_hidden = match.startswith(".") or any(p.startswith(".") for p in rel_dir.split("/") if p)

    entries.sort(key=lambda row: (not row[3], row[2].lower()))
    out: list[dict[str, str]] = []
    for rel_path, folder, name, is_dir in entries:
        if match_lower and not name.lower().startswith(match_lower):
            continue
        if not want_hidden and name.startswith("."):
            continue
        if prefix_tag and (prefix_tag == "folder") != is_dir:
            continue
        if deny is not None and not is_dir:
            try:
                if deny((root / rel_path).resolve()):
                    continue
            except Exception:
                continue
        out.append(_format_entry(rel_path, folder, name, is_dir, prefix_tag, include_meta_fields))
        if len(out) >= limit:
            break
    return out


def _search_from_index(
    root: Path,
    query: str,
    prefix_tag: str,
    limit: int,
    *,
    source: str,
    only_docs: bool,
    include_meta_fields: bool,
    deny: Optional[Callable[[Path], bool]],
) -> list[dict[str, str]]:
    want_hidden = query.startswith(".")
    entries = _load_entries(root, source=source, folder=None, only_docs=only_docs)
    ranked: list[tuple[tuple[int, int, int, int, str], str, str, str, bool]] = []
    for rel_path, folder, name, is_dir in entries:
        if not want_hidden and name.startswith("."):
            continue
        if prefix_tag == "file" and is_dir:
            continue
        if prefix_tag == "folder" and not is_dir:
            continue
        rank = _match_rank(name, query)
        if rank is None:
            continue
        sort_key = (rank[0], rank[1], 0 if is_dir else 1, len(rel_path), rel_path)
        ranked.append((sort_key, rel_path, folder, name, is_dir))

    ranked.sort(key=lambda row: row[0])
    out: list[dict[str, str]] = []
    for _, rel_path, folder, name, is_dir in ranked:
        if deny is not None and not is_dir:
            try:
                if deny((root / rel_path).resolve()):
                    continue
            except Exception:
                continue
        out.append(_format_entry(rel_path, folder, name, is_dir, prefix_tag, include_meta_fields))
        if len(out) >= limit:
            break
    return out


def _content_query_of(trimmed: str) -> Optional[str]:
    if not trimmed:
        return None
    if not trimmed.startswith("@"):
        return trimmed if len(trimmed) >= 2 else None
    query = trimmed[1:]
    if not query or query.startswith(("folder:", "url:", "git:")) or query in {"diff", "staged", "file", "folder"}:
        return None
    if query.startswith("file:"):
        tail = query[5:]
        return tail if ("/" not in tail and len(tail) >= 2) else None
    if ":" in query or "/" in query:
        return None
    return query if len(query) >= 2 else None


def _item_path(item: dict[str, str]) -> str:
    if item.get("path"):
        return item["path"]
    text = item.get("text", "")
    if text.startswith("@file:"):
        return text[6:].strip("`\"'")
    return ""


def _append_content_hits(
    results: list[dict[str, str]],
    root: Path,
    trimmed: str,
    cap: int,
    *,
    kind: Optional[str],
    source: str,
    include_meta_fields: bool,
    deny: Optional[Callable[[Path], bool]],
) -> list[dict[str, str]]:
    if source == "shards" or kind == "folder" or len(results) >= cap:
        return results
    content_q = _content_query_of(trimmed)
    if not content_q:
        return results
    fts_kind = "doc" if kind == "doc" else ("file" if kind == "file" else None)
    remaining = min(10, cap - len(results))
    hits = file_index.search_fts(root, content_q, limit=remaining, kind=fts_kind, deny=deny)
    if not hits:
        return results
    seen = {p for item in results if (p := _item_path(item))}
    out = list(results)
    for hit in hits:
        rel = hit["path"]
        if rel in seen:
            continue
        seen.add(rel)
        text = _quote_token("file", rel) or f"@file:{rel}"
        out.append(_item(
            text,
            hit["snippet"] or hit["folder"],
            hit["name"],
            path=rel if include_meta_fields else "",
            kind="content" if include_meta_fields else "",
        ))
        if len(out) >= cap:
            break
    return out


def search_index(
    cwd: str | Path,
    word: str,
    *,
    limit: int = _DEFAULT_LIMIT,
    source: str = "auto",
    kind: Optional[str] = None,
    include_directives: bool = True,
    include_meta_fields: bool = False,
    include_content: bool = False,
    deny: Optional[Callable[[Path], bool]] = None,
) -> list[dict[str, str]]:
    """Search files/folders/docs purely from the project's existing indexes (and optional FTS5 content)."""
    raw_cwd = str(cwd)
    if not raw_cwd or _invalid_chars(raw_cwd) or _invalid_chars(word):
        return []
    raw_root = Path(raw_cwd).expanduser()
    if not raw_root.is_absolute():
        return []
    root = Path(os.path.realpath(raw_root))
    cap = max(1, min(int(limit or _DEFAULT_LIMIT), _MAX_LIMIT))
    trimmed = word.strip()
    if not trimmed:
        return []

    only_docs = kind == "doc"
    forced_tag = kind if kind in {"file", "folder"} else ""

    if not trimmed.startswith("@"):
        results = _search_from_index(
            root,
            trimmed,
            forced_tag,
            cap,
            source=source,
            only_docs=only_docs,
            include_meta_fields=include_meta_fields,
            deny=deny,
        )
        if include_content:
            results = _append_content_hits(
                results, root, trimmed, cap, kind=kind, source=source,
                include_meta_fields=include_meta_fields, deny=deny,
            )
        return results

    query = trimmed[1:]
    if not query:
        directives = _directive_items("") if include_directives else []
        top = _list_dir_from_index(
            root,
            "",
            forced_tag,
            max(0, cap - len(directives)),
            source=source,
            only_docs=only_docs,
            include_meta_fields=include_meta_fields,
            deny=deny,
        )
        return (directives + top)[:cap]

    if query.startswith(("url:", "git:")):
        prefix = query.split(":", 1)[0]
        return [_item(f"@{prefix}:", "抓取链接" if prefix == "url" else "git log", kind="directive")]
    if query in {"diff", "staged"}:
        return [_item(f"@{query}", "git diff" if query == "diff" else "staged diff", kind="directive")]

    if query in {"file", "folder"} or query.startswith(("file:", "folder:")):
        prefix_tag, _, path_part = query.partition(":")
        if not path_part or "/" in path_part or path_part == ".":
            return _list_dir_from_index(
                root,
                path_part,
                prefix_tag,
                cap,
                source=source,
                only_docs=only_docs,
                include_meta_fields=include_meta_fields,
                deny=deny,
            )
        results = _search_from_index(
            root,
            path_part,
            prefix_tag,
            cap,
            source=source,
            only_docs=only_docs,
            include_meta_fields=include_meta_fields,
            deny=deny,
        )
        if include_content and prefix_tag == "file":
            results = _append_content_hits(
                results, root, trimmed, cap, kind=kind, source=source,
                include_meta_fields=include_meta_fields, deny=deny,
            )
        return results

    if ":" in query:
        pfx = query.split(":", 1)[0]
        if pfx not in _BUILTIN_PREFIXES:
            return []

    if "/" in query:
        return _list_dir_from_index(
            root,
            query,
            forced_tag,
            cap,
            source=source,
            only_docs=only_docs,
            include_meta_fields=include_meta_fields,
            deny=deny,
        )

    directives = _directive_items(query) if include_directives else []
    hits = _search_from_index(
        root,
        query,
        forced_tag,
        max(0, cap - len(directives)),
        source=source,
        only_docs=only_docs,
        include_meta_fields=include_meta_fields,
        deny=deny,
    )
    results = (directives + hits)[:cap]
    if include_content:
        results = _append_content_hits(
            results, root, trimmed, cap, kind=kind, source=source,
            include_meta_fields=include_meta_fields, deny=deny,
        )
    return results


def _bm25_bonus(raw_bm25: float, max_bonus: float = 40.0) -> float:
    """Smooth monotonic BM25 bonus avoiding flat saturation on typical FTS5 scores (-10 to -20)."""
    val = max(0.0, -float(raw_bm25))
    return max_bonus * (val / (val + 10.0))


def _title_path_score(name: str, folder: str, query: str, tokens: list[str]) -> tuple[float, bool]:
    """Return ``(score, matched_title)`` weighting exact/prefix/substring title hits above path hits."""
    n = name.lower()
    stem = Path(n).stem
    q = query.lower()
    if n == q or stem == q:
        return 1000.0, True
    if n.startswith(q) or stem.startswith(q):
        return 700.0, True
    if q in n:
        return 450.0, True
    if len(tokens) >= 2 and all(tok in n for tok in tokens):
        return 280.0, True
    if folder and q in folder.lower():
        return 160.0, False
    if len(tokens) >= 2 and folder:
        rel_low = f"{folder}/{n}".lower()
        if all(tok in rel_low for tok in tokens):
            return (145.0 if any(tok in n for tok in tokens) else 90.0), False
    return 0.0, False


def _normalize_rel_path(raw: Optional[str], root: Path) -> Optional[str]:
    if not raw or not isinstance(raw, str):
        return None
    cleaned = raw.strip().replace("\\", "/")
    if not cleaned:
        return None
    root_posix = Path(os.path.realpath(root)).as_posix().rstrip("/")
    if cleaned.startswith(f"{root_posix}/"):
        cleaned = cleaned[len(root_posix) + 1:]
    else:
        raw_root_posix = root.as_posix().rstrip("/")
        if cleaned.startswith(f"{raw_root_posix}/"):
            cleaned = cleaned[len(raw_root_posix) + 1:]
    cleaned = cleaned.lstrip("/")
    if not cleaned or ".." in cleaned.split("/"):
        return None
    return cleaned


def directory_distance(from_path: str, candidate_path: str) -> int:
    """Tree distance between current file's folder and candidate's folder (companion folder counts as 0)."""
    from_parts = [p for p in from_path.replace("\\", "/").split("/") if p]
    target_parts = [p for p in candidate_path.replace("\\", "/").split("/") if p]
    if not from_parts:
        return max(0, len(target_parts) - 1)
    from_name = from_parts[-1]
    from_dir = from_parts[:-1]
    target_dir = target_parts[:-1]
    shared = 0
    limit = min(len(from_dir), len(target_dir))
    while shared < limit and from_dir[shared] == target_dir[shared]:
        shared += 1
    dist = (len(from_dir) - shared) + (len(target_dir) - shared)
    # Companion folder of the active document (e.g. `D/课件.md` -> `D/课件/画板.excalidraw`) sits at distance 0.
    stem = re.sub(r"\.(md|markdown|dbase)$", "", from_name, flags=re.IGNORECASE)
    if stem and dist > 0:
        companion_dir = [*from_dir, stem]
        if len(target_dir) >= len(companion_dir) and target_dir[:len(companion_dir)] == companion_dir:
            dist -= 1
    return dist


def _unified_text_search(
    root: Path,
    trimmed: str,
    *,
    cap: int,
    offset: int = 0,
    kind: Optional[str],
    cat: Optional[str],
    content_eligible: bool,
    from_path: Optional[str] = None,
    deny: Optional[Callable[[Path], bool]],
) -> tuple[list[dict], list[str], bool]:
    """Merge title/path and tiered FTS5 body matches into one relevance-ranked, paginated list."""
    plan = file_index.query_plan(trimmed)
    tokens = file_index.title_match_tokens(plan)
    merged: dict[str, dict] = {}
    off = max(0, int(offset or 0))
    if off >= MAX_SEARCH_RESULTS:
        return [], plan["displayTerms"], False
    page_cap = min(cap, MAX_SEARCH_RESULTS - off)
    pool_limit = min(1000, max(MAX_SEARCH_RESULTS * 2, 600))

    for row in file_index.search_title_candidates(root, trimmed, limit=pool_limit, kind=kind, category=cat, deny=deny):
        t_score, title_hit = _title_path_score(row["name"], row["folder"], trimmed, tokens)
        if t_score <= 0:
            continue
        merged[row["path"]] = {
            **row,
            "titleScore": t_score,
            "titleHit": title_hit,
            "bodyTier": None,
            "bm25": 0.0,
        }

    if content_eligible:
        content_q = _content_query_of(trimmed) or trimmed
        fts_rows, fts_plan = file_index.search_fts_candidates(
            root,
            content_q,
            limit=pool_limit,
            kind=kind,
            category=cat,
            include_partial=not merged,
            deny=deny,
        )
        plan = fts_plan
        for row in fts_rows:
            rel = row["path"]
            existing = merged.get(rel)
            if existing is not None:
                existing["bodyTier"] = row["tier"]
                existing["bm25"] = row["bm25"]
            else:
                t_score, title_hit = _title_path_score(row["name"], row["folder"], trimmed, tokens)
                merged[rel] = {
                    **row,
                    "titleScore": t_score,
                    "titleHit": title_hit,
                    "bodyTier": row["tier"],
                    "bm25": row["bm25"],
                }

    def prelim_score(entry: dict) -> float:
        score = float(entry["titleScore"])
        tier = entry["bodyTier"]
        if tier == 1:
            score += 220.0 + _bm25_bonus(entry["bm25"], 40.0)
        elif tier == 2:
            score += 100.0 + _bm25_bonus(entry["bm25"], 40.0)
        elif tier == 3:
            score += 25.0 + _bm25_bonus(entry["bm25"], 20.0)
        return score

    def sort_key(entry: dict, score: float):
        if from_path:
            return (
                -score,
                -int(entry.get("lastAccessed") or 0),
                directory_distance(from_path, entry["path"]),
                len(entry["name"]),
                entry["path"],
            )
        return (-score, len(entry["name"]), -int(entry["mtime"]), entry["path"])

    ranked_pool = sorted(
        merged.values(),
        key=lambda e: sort_key(e, prelim_score(e)),
    )
    # Inspect snippets only on the requested page window (+ small margin so Tier 1 collisions downgrade cleanly).
    slice_end = min(len(ranked_pool), off + page_cap + 15)
    page_pool = ranked_pool[off:slice_end]
    enriched: list[tuple[float, dict]] = []
    for entry in page_pool:
        tier = entry["bodyTier"]
        snippet = ""
        score = float(entry["titleScore"])
        if tier is not None:
            full_path = root / entry["path"]
            literal_hit = False
            if full_path.is_file():
                snippet, literal_hit, _ = file_index._snippet_info_for(
                    full_path,
                    entry["size"],
                    plan["phrase"],
                    plan["displayTerms"],
                    plan["fallbackTerms"],
                )
            bm25_bonus = _bm25_bonus(entry["bm25"], 40.0)
            if tier == 1:
                score += (220.0 if literal_hit else 110.0) + bm25_bonus
            elif tier == 2:
                score += 100.0 + bm25_bonus
            else:
                score += 25.0 + _bm25_bonus(entry["bm25"], 20.0)
        enriched.append((score, {**entry, "snippet": snippet, "rankScore": round(score, 2)}))

    enriched.sort(key=lambda pair: sort_key(pair[1], pair[0]))
    items: list[dict] = []
    for _, entry in enriched[:page_cap]:
        rel = entry["path"]
        token = _quote_token("file", rel) or f"@file:{rel}"
        item_kind = ("doc" if entry["kind"] in ("md", "dbase") else "file") if entry["titleHit"] else "content"
        item = {
            "text": token,
            "display": entry["name"],
            "name": entry["name"],
            "meta": entry["snippet"] or entry["folder"],
            "path": rel,
            "kind": item_kind,
            "category": entry["category"],
            "size": entry["size"],
            "mtime": entry["mtime"],
            "lastAccessed": int(entry.get("lastAccessed") or 0),
            "score": entry["rankScore"],
        }
        if entry["snippet"]:
            item["snippet"] = entry["snippet"]
        items.append(item)
    effective_total = min(len(ranked_pool), MAX_SEARCH_RESULTS)
    has_more = effective_total > off + len(items)
    return items, plan["displayTerms"], has_more


def search_content(
    cwd: str | Path,
    query: str,
    *,
    limit: int = _DEFAULT_LIMIT,
    offset: int = 0,
    kind: Optional[str] = None,
    category: Optional[str] = None,
    include_content: bool = True,
    include_semantic: bool = False,
    from_path: Optional[str] = None,
    deny: Optional[Callable[[Path], bool]] = None,
) -> dict:
    """Unified ranked title + FTS5 body + optional separate semantic vector search payload for Web API callers."""
    raw_cwd = str(cwd)
    trimmed = query.strip()
    off = max(0, int(offset or 0))
    cat = category if category in file_index.VALID_CATEGORIES else None
    if not raw_cwd or _invalid_chars(raw_cwd) or _invalid_chars(query):
        return {"items": [], "contentSearched": False, "indexReady": False, "hasMore": False, "offset": off}
    raw_root = Path(raw_cwd).expanduser()
    if not raw_root.is_absolute():
        return {"items": [], "contentSearched": False, "indexReady": False, "hasMore": False, "offset": off}
    root = Path(os.path.realpath(raw_root))
    index_stats = file_index.cached_stats(root)
    index_ready = bool(index_stats.get("exists"))
    content_q_raw = _content_query_of(trimmed) if trimmed else None
    if trimmed:
        type_counts = (
            file_index.match_type_counts(
                root,
                trimmed,
                kind=kind,
                include_content=bool(include_content and content_q_raw is not None),
                deny=deny,
            )
            if index_ready
            else {}
        )
        type_counts_scope = "match"
    else:
        type_counts = index_stats.get("typeCounts") if index_ready else {}
        type_counts_scope = "all"
    cap = max(1, min(int(limit or _DEFAULT_LIMIT), _MAX_LIMIT))

    if include_semantic and not include_content and len(trimmed) >= 2 and off > 0:
        return {
            "items": [],
            "contentSearched": False,
            "indexReady": index_ready,
            "typeCounts": {},
            "typeCountsScope": "match",
            "hasMore": False,
            "offset": off,
            "semantic": vector_daemon.search_via_daemon(root, trimmed, category=cat, limit=cap, offset=off, wait_start=False),
        }

    def _with_semantic(payload: dict) -> dict:
        payload["typeCountsScope"] = type_counts_scope
        payload.setdefault("offset", off)
        payload.setdefault("hasMore", False)
        if include_semantic and len(trimmed) >= 2:
            payload["semantic"] = vector_daemon.search_via_daemon(root, trimmed, category=cat, limit=cap, offset=off, wait_start=False)
        return payload

    if not trimmed:
        if not index_ready:
            return _with_semantic({"items": [], "contentSearched": False, "indexReady": False, "typeCounts": type_counts})
        norm_from = _normalize_rel_path(from_path, root)
        if norm_from:
            # Pull a broader slice so recency + distance ranking sees recently visited files.
            rows = file_index.search_files(root, "", limit=max(cap + off + 1, 200), offset=0, kind=kind, category=cat, deny=deny)
            rows.sort(key=lambda r: (
                -int(r.get("lastAccessed") or 0),
                directory_distance(norm_from, r["path"]),
                len(r["name"]),
                r["path"],
            ))
            has_more = len(rows) > off + cap
            rows = rows[off:off + cap]
        else:
            rows = file_index.search_files(root, "", limit=cap + 1, offset=off, kind=kind, category=cat, deny=deny)
            has_more = len(rows) > cap
            rows = rows[:cap]
        items: list[dict] = []
        seen: set[str] = set()
        for row in rows:
            rel = row["path"]
            if rel in seen:
                continue
            seen.add(rel)
            token = _quote_token("file", rel) or f"@file:{rel}"
            items.append({
                "text": token,
                "display": row["name"],
                "name": row["name"],
                "meta": row["folder"],
                "path": rel,
                "kind": "doc" if row["kind"] in ("md", "dbase") else "file",
                "category": row["category"],
                "size": row["size"],
                "mtime": row["mtime"],
                "lastAccessed": int(row.get("lastAccessed") or 0),
            })
        return _with_semantic({"items": items, "contentSearched": False, "indexReady": True, "typeCounts": type_counts, "hasMore": has_more, "offset": off})

    if index_ready and not trimmed.startswith("@"):
        content_eligible = bool(include_content and kind != "folder" and content_q_raw is not None)
        norm_from = _normalize_rel_path(from_path, root)
        items, query_terms, has_more = _unified_text_search(
            root,
            trimmed,
            cap=cap,
            offset=off,
            kind=kind,
            cat=cat,
            content_eligible=content_eligible,
            from_path=norm_from,
            deny=deny,
        )
        return _with_semantic({
            "items": items,
            "contentSearched": content_eligible,
            "indexReady": True,
            "typeCounts": type_counts,
            "queryTerms": query_terms,
            "hasMore": has_more,
            "offset": off,
        })

    if cat:
        return _with_semantic({"items": [], "contentSearched": False, "indexReady": index_ready, "typeCounts": type_counts})

    content_eligible = bool(include_content and index_ready and kind != "folder" and content_q_raw is not None)
    items = search_index(
        root,
        trimmed,
        limit=cap,
        source="auto",
        kind=kind,
        include_directives=trimmed.startswith("@"),
        include_meta_fields=True,
        include_content=include_content,
        deny=deny,
    )
    enriched = [
        {**item, "category": file_index.file_category(item.get("display") or item.get("path") or "", item.get("kind") or "")}
        if item.get("path") and item.get("kind") != "folder"
        else item
        for item in items
    ]
    return _with_semantic({"items": enriched, "contentSearched": content_eligible, "indexReady": index_ready, "typeCounts": type_counts})


def verify_in_index(
    cwd: str | Path,
    target_path: str | Path,
    *,
    source: str = "auto",
    deny: Optional[Callable[[Path], bool]] = None,
) -> Optional[dict[str, str]]:
    """Verify *target_path* appears as a non-folder entry in the index inside *cwd*."""
    raw_cwd = str(cwd)
    raw_target = str(target_path)
    if not raw_cwd or not raw_target or _invalid_chars(raw_cwd) or _invalid_chars(raw_target):
        return None
    root = Path(os.path.realpath(Path(raw_cwd).expanduser()))
    target = Path(os.path.realpath(Path(raw_target).expanduser()))
    if not target.is_relative_to(root) or target == root:
        return None
    rel = target.relative_to(root).as_posix()
    folder = rel.rpartition("/")[0]
    entries = _load_entries(root, source=source, folder=folder)
    matched = next((row for row in entries if row[0] == rel and not row[3]), None)
    if matched is None:
        return None
    if deny is not None:
        try:
            if deny(target):
                return None
        except Exception:
            return None
    token = _quote_token("file", rel)
    if not token:
        return None
    return {"token": token, "relative": rel, "path": str(target)}
