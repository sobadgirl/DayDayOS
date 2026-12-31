"""Per-project full file index, reference graph, and FTS5 content search stored at ``<DAYDAYOS_HOME>/db/<id>/index.sqlite``.

Lives outside the synced project directory (never synced to other devices). Derived from ``<root>/.files.index.jsonl``
and per-folder ``.files.jsonl`` shards; safe to delete or corrupt at any time and rebuilt cleanly on next sync.

- ``files`` holds every file in the project (not only Markdown/database docs), keyed by relative POSIX path.
- ``refs`` holds document references (Markdown links/embeds and ``.dbase`` sources/relations).
- ``fts`` holds ONLY tokenized search terms (contentless FTS5 when SQLite >= 3.43), never raw prose.
- Cross-process writes are serialized with ``index.lock`` in the same local database folder.
"""

from __future__ import annotations

import json
import logging
import os
import re
import sqlite3
import sys
import threading
import time
import xml.etree.ElementTree as ET
import zipfile
from contextlib import closing
from pathlib import Path
from typing import Any, Callable, Optional
from urllib.parse import unquote

from . import dbase_refs, frontmatter, index, local_store, migrations, rules
from .errors import DocStoreError
from .ids import new_id
from .run_lock import RunLock

SCHEMA_VERSION = 3
LOCK_NAME = "index.lock"
LOCK_WAIT_SECONDS = 10.0
BATCH_SIZE = 20
CONTENT_SUFFIXES = frozenset({".md", ".markdown", ".txt", ".docx", ".pptx", ".pdf"})
MAX_ZIP_MEMBER_BYTES = 16 * 1024 * 1024
_SLIDE_RE = re.compile(r"^ppt/slides/slide(\d+)\.xml$")
_TOKEN_RUN = re.compile(r"[a-z0-9_]+|[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+")
_HAS_WORD_CHAR = re.compile(r"[\w\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]")
_CONTENTLESS_DELETE = sqlite3.sqlite_version_info >= (3, 43, 0)
_CJK_RUN = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+")

_JIEBA: Any = None
_JIEBA_CHECKED = False
_VENDOR_DIR = str(Path(__file__).resolve().parent / "_vendor")

_SCHEMA_TABLES = """
CREATE TABLE IF NOT EXISTS shards (
    dir TEXT PRIMARY KEY,
    mtime_ns INTEGER NOT NULL,
    size INTEGER NOT NULL,
    rev TEXT NOT NULL,
    count INTEGER NOT NULL,
    docs_count INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS files (
    path TEXT PRIMARY KEY,
    sha256 TEXT,
    size INTEGER NOT NULL,
    mtime INTEGER NOT NULL,
    kind TEXT NOT NULL,
    doc_id TEXT,
    name TEXT NOT NULL,
    folder TEXT NOT NULL,
    searchable INTEGER NOT NULL DEFAULT 0,
    fts_sha256 TEXT,
    shard_dir TEXT NOT NULL,
    change_seq INTEGER NOT NULL,
    last_accessed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_files_doc_id ON files(doc_id);
CREATE INDEX IF NOT EXISTS idx_files_sha256 ON files(sha256);
CREATE INDEX IF NOT EXISTS idx_files_folder ON files(folder);
CREATE INDEX IF NOT EXISTS idx_files_kind ON files(kind);
CREATE INDEX IF NOT EXISTS idx_files_name ON files(name COLLATE NOCASE);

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


# ------------------------------------------------------------------ paths & locking

def index_db_path(root: Path) -> Path:
    """Return ``<DAYDAYOS_HOME>/db/<project_id>/index.sqlite`` (registers project id if missing)."""
    return local_store.project_for(root).folder / rules.INDEX_DB_FILE_NAME


def existing_db_path(root: Path) -> Optional[Path]:
    """Return the path to ``index.sqlite`` only if the project is already registered locally (no side effects)."""
    root_real = Path(os.path.realpath(root))
    project_id = local_store._read_id(root_real)
    if project_id is not None:
        folder = local_store.db_home() / project_id
        if local_store.location_of(folder) == root_real:
            return folder / rules.INDEX_DB_FILE_NAME
    for folder in local_store._folders():
        if local_store.location_of(folder) == root_real:
            return folder / rules.INDEX_DB_FILE_NAME
    return None


def _acquire_lock(db_path: Path, wait: float = LOCK_WAIT_SECONDS) -> RunLock:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    lock = RunLock(db_path.parent / LOCK_NAME)
    if not lock.acquire(wait=wait):
        raise DocStoreError("本机文件索引库正忙，请稍后再试。", 503)
    return lock


def _reset_db_files(db_path: Path) -> None:
    for suffix in ("", "-wal", "-shm"):
        try:
            Path(f"{db_path}{suffix}").unlink(missing_ok=True)
        except OSError:
            pass


def _create_fts(conn: sqlite3.Connection) -> str:
    row = conn.execute("SELECT value FROM meta WHERE key = 'fts_mode'").fetchone()
    if row is not None:
        return str(row["value"])
    if _CONTENTLESS_DELETE:
        try:
            conn.execute("CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts5(tokens, content='', contentless_delete=1, tokenize='unicode61')")
            conn.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('fts_mode', 'contentless_delete')")
            return "contentless_delete"
        except sqlite3.OperationalError:
            pass
    conn.execute("CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts5(tokens, tokenize='unicode61')")
    conn.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('fts_mode', 'regular')")
    return "regular"


def _v3_add_last_accessed(conn: sqlite3.Connection) -> None:
    migrations.ensure_column(conn, "files", "last_accessed", "INTEGER NOT NULL DEFAULT 0")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_files_last_accessed ON files(last_accessed DESC)")


_MIGRATIONS: tuple[migrations.Migration, ...] = (
    (3, _v3_add_last_accessed),
)


def _init_schema(conn: sqlite3.Connection) -> None:
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=NORMAL")

    def _on_new_db(db: sqlite3.Connection) -> None:
        db.execute("CREATE INDEX IF NOT EXISTS idx_files_last_accessed ON files(last_accessed DESC)")
        _create_fts(db)

    migrations.apply_migrations(
        conn,
        latest_version=SCHEMA_VERSION,
        base_sql=_SCHEMA_TABLES,
        migrations=_MIGRATIONS,
        on_init=_on_new_db,
        legacy_version=migrations.read_meta_version,
        min_supported_version=2,
    )
    conn.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', ?)", (str(SCHEMA_VERSION),))
    conn.execute("INSERT OR IGNORE INTO meta (key, value) VALUES ('db_id', ?)", (new_id(),))
    conn.execute("INSERT OR IGNORE INTO meta (key, value) VALUES ('change_seq', '0')")
    conn.execute("INSERT OR IGNORE INTO meta (key, value) VALUES ('tokenizer', ?)", (tokenizer_name(),))


def _open_rw(db_path: Path) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(2):
        conn = sqlite3.connect(str(db_path), timeout=5.0)
        conn.row_factory = sqlite3.Row
        try:
            _init_schema(conn)
            return conn
        except sqlite3.DatabaseError:
            conn.close()
            _reset_db_files(db_path)
            if attempt == 1:
                raise
    raise sqlite3.DatabaseError("无法打开文件索引库。")


def _open_ro(db_path: Path) -> Optional[sqlite3.Connection]:
    if not db_path.is_file():
        return None
    try:
        conn = sqlite3.connect(f"{db_path.as_uri()}?mode=ro", uri=True, timeout=2.0)
        conn.row_factory = sqlite3.Row
        if migrations.user_version(conn) != SCHEMA_VERSION:
            conn.close()
            return None
        return conn
    except sqlite3.DatabaseError:
        return None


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


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


# ------------------------------------------------------------------ tokenizer & text extraction

def _load_jieba() -> Any:
    global _JIEBA, _JIEBA_CHECKED
    if not _JIEBA_CHECKED:
        _JIEBA_CHECKED = True
        try:
            if _VENDOR_DIR not in sys.path:
                sys.path.insert(0, _VENDOR_DIR)
            import jieba  # type: ignore[import-not-found]
            jieba.setLogLevel(logging.ERROR)
            # Scope marshal cache per Python minor version so 3.11 / 3.14 don't thrash the same file.
            dt = getattr(jieba, "dt", None)
            if dt is not None and getattr(dt, "cache_file", None) is None:
                dt.cache_file = f"jieba.py{sys.version_info[0]}{sys.version_info[1]}.cache"
            _JIEBA = jieba
        except Exception:  # noqa: BLE001 - optional dependency
            _JIEBA = None
    return _JIEBA


def title_match_tokens(plan: dict[str, Any]) -> list[str]:
    """Tokens usable for multi-term title/path matching (keeps single-char CJK tokens like ``远``)."""
    return [
        t for t in (plan.get("matchTokens") or ())
        if len(t) >= 2 or bool(_CJK_RUN.search(t))
    ]


def tokenizer_name() -> str:
    return "jieba" if _load_jieba() is not None else "cjk-bi"


def tokenize(text: str) -> str:
    """Return space-separated lowercase search tokens (no raw prose stored in FTS5)."""
    if not text:
        return ""
    jieba = _load_jieba()
    seen: set[str] = set()
    tokens: list[str] = []

    def add(tok: str) -> None:
        if tok and tok not in seen:
            seen.add(tok)
            tokens.append(tok)

    if jieba is not None:
        for raw in jieba.cut_for_search(text):
            tok = raw.strip().lower()
            if tok and _HAS_WORD_CHAR.search(tok):
                add(tok)
        return " ".join(tokens)

    for match in _TOKEN_RUN.finditer(text.lower()):
        run = match.group(0)
        if run[0].isascii():
            add(run)
        elif len(run) == 1:
            add(run)
        else:
            for i in range(len(run) - 1):
                add(run[i:i + 2])
            for ch in run:
                add(ch)
    return " ".join(tokens)


def _split_cjk_terms(run: str) -> tuple[list[str], list[str], list[str]]:
    """Return ``(overlapping_bigrams, word_pairs, or_terms)`` for a CJK run under ``cjk-bi``."""
    if len(run) <= 2:
        return [run], [run], [run]
    overlapping = [run[i:i + 2] for i in range(len(run) - 1)]
    word_pairs = [run[i:i + 2] for i in range(0, len(run), 2)] if len(run) >= 4 and len(run) % 2 == 0 else []
    return overlapping, word_pairs, overlapping


def _quote_fts(token: str, *, prefix_ascii: bool = True) -> str:
    escaped = token.replace('"', '""')
    if prefix_ascii and token.isascii() and token.isalnum() and len(token) >= 3:
        return f'"{escaped}"*'
    return f'"{escaped}"'


def _dedupe(items: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for item in items:
        if item and item not in seen:
            seen.add(item)
            out.append(item)
    return out


def query_plan(query: str) -> dict[str, Any]:
    """Build tiered FTS5 expressions plus segmented highlight/snippet terms for *query*."""
    cleaned = query.strip().lower()
    if not cleaned:
        return {
            "exactExpr": "",
            "wordExpr": "",
            "orExpr": "",
            "matchTokens": [],
            "displayTerms": [],
            "fallbackTerms": [],
            "phrase": "",
        }
    jieba = _load_jieba()
    if jieba is not None:
        raw_tokens = [raw.strip().lower() for raw in jieba.cut_for_search(cleaned)]
        tokens = _dedupe([tok for tok in raw_tokens if tok and _HAS_WORD_CHAR.search(tok)])
        quoted = [_quote_fts(tok) for tok in tokens]
        exact_expr = " ".join(quoted)
        or_expr = " OR ".join(quoted) if len(quoted) >= 2 else ""
        display_terms = sorted(_dedupe([cleaned, *tokens]), key=len, reverse=True)
        return {
            "exactExpr": exact_expr,
            "wordExpr": "",
            "orExpr": or_expr,
            "matchTokens": tokens,
            "displayTerms": display_terms,
            "fallbackTerms": tokens,
            "phrase": cleaned,
        }

    exact_parts: list[str] = []
    word_parts: list[str] = []
    or_parts: list[str] = []
    match_tokens: list[str] = []
    display_candidates: list[str] = [cleaned]
    fallback_terms: list[str] = []
    has_odd_cjk = False
    for match in _TOKEN_RUN.finditer(cleaned):
        run = match.group(0)
        if run[0].isascii():
            q = _quote_fts(run)
            exact_parts.append(q)
            word_parts.append(q)
            or_parts.append(q)
            match_tokens.append(run)
            display_candidates.append(run)
            fallback_terms.append(run)
            continue
        ov, wt, ort = _split_cjk_terms(run)
        exact_parts.extend(_quote_fts(t, prefix_ascii=False) for t in ov)
        or_parts.extend(_quote_fts(t, prefix_ascii=False) for t in ort)
        display_candidates.append(run)
        fallback_terms.extend(ov)
        if wt:
            word_parts.extend(_quote_fts(t, prefix_ascii=False) for t in wt)
            match_tokens.extend(wt)
            display_candidates.extend(wt)
        else:
            has_odd_cjk = True
            match_tokens.append(run)

    exact_list = _dedupe(exact_parts)
    word_list = _dedupe(word_parts)
    or_list = _dedupe(or_parts)
    exact_expr = " ".join(exact_list)
    word_expr = " ".join(word_list) if (word_list and not has_odd_cjk and word_list != exact_list) else ""
    or_expr = " OR ".join(or_list) if len(or_list) >= 2 else ""
    match_deduped = _dedupe(match_tokens)
    display_terms = sorted(_dedupe(display_candidates), key=len, reverse=True)
    return {
        "exactExpr": exact_expr,
        "wordExpr": word_expr,
        "orExpr": or_expr,
        "matchTokens": match_deduped,
        "displayTerms": display_terms,
        "fallbackTerms": _dedupe(fallback_terms),
        "phrase": cleaned,
    }


def _query_tokens(query: str) -> tuple[list[str], list[str]]:
    """Return ``(fts_match_terms, snippet_terms)`` for safe FTS5 querying."""
    plan = query_plan(query)
    if not plan["exactExpr"]:
        return [], []
    return plan["exactExpr"].split(), plan["displayTerms"]


def _xml_text(data: bytes, *, para_tag: str = "p") -> str:
    root = ET.fromstring(data)
    parts: list[str] = []
    total = 0

    def walk(node: ET.Element) -> None:
        nonlocal total
        if total >= rules.MAX_FTS_TEXT_BYTES:
            return
        local = node.tag.rsplit("}", 1)[-1]
        if local == "t" and node.text:
            parts.append(node.text)
            total += len(node.text)
        for child in node:
            walk(child)
        if local == para_tag and parts and parts[-1] != "\n":
            parts.append("\n")
            total += 1

    walk(root)
    return "".join(parts)


def extract_text(path: Path, size: int) -> tuple[Optional[str], bool]:
    """Extract plain text from supported document formats within size/decompression bounds."""
    suffix = path.suffix.lower()
    if suffix in (".md", ".markdown", ".txt"):
        if size > rules.MAX_FTS_TEXT_BYTES:
            return None, False
        try:
            return path.read_bytes().decode("utf-8"), True
        except (OSError, UnicodeDecodeError):
            return None, False
    if suffix == ".docx":
        try:
            with zipfile.ZipFile(path) as archive:
                info = archive.getinfo("word/document.xml")
                if info.file_size > MAX_ZIP_MEMBER_BYTES:
                    return None, False
                data = archive.read(info)
            return _xml_text(data, para_tag="p")[:rules.MAX_FTS_TEXT_BYTES], True
        except (OSError, KeyError, zipfile.BadZipFile, ET.ParseError, ValueError):
            return None, False
    if suffix == ".pptx":
        try:
            with zipfile.ZipFile(path) as archive:
                slides = sorted(
                    ((int(m.group(1)), name) for name in archive.namelist() if (m := _SLIDE_RE.match(name))),
                    key=lambda item: item[0],
                )
                chunks: list[str] = []
                read_bytes = 0
                out_chars = 0
                for _, name in slides:
                    info = archive.getinfo(name)
                    read_bytes += info.file_size
                    if read_bytes > MAX_ZIP_MEMBER_BYTES or out_chars >= rules.MAX_FTS_TEXT_BYTES:
                        break
                    text = _xml_text(archive.read(info), para_tag="p")
                    if text:
                        chunks.append(text)
                        out_chars += len(text)
            return "\n".join(chunks)[:rules.MAX_FTS_TEXT_BYTES], True
        except (OSError, KeyError, zipfile.BadZipFile, ET.ParseError, ValueError):
            return None, False
    if suffix == ".pdf":
        return _extract_pdf(path)
    return None, False


def _extract_pdf(path: Path) -> tuple[Optional[str], bool]:
    try:
        from pypdf import PdfReader  # type: ignore[import-not-found]
        reader = PdfReader(str(path))
        chunks: list[str] = []
        total = 0
        for page in reader.pages:
            text = page.extract_text() or ""
            if text:
                chunks.append(text)
                total += len(text)
                if total >= rules.MAX_FTS_TEXT_BYTES:
                    break
        return "\n".join(chunks)[:rules.MAX_FTS_TEXT_BYTES], True
    except ImportError:
        pass
    except Exception:  # noqa: BLE001 - corrupt/encrypted pdf
        return None, False
    try:
        import fitz  # type: ignore[import-not-found]
        with fitz.open(str(path)) as doc:
            chunks = []
            total = 0
            for page in doc:
                text = page.get_text() or ""
                if text:
                    chunks.append(text)
                    total += len(text)
                    if total >= rules.MAX_FTS_TEXT_BYTES:
                        break
        return "\n".join(chunks)[:rules.MAX_FTS_TEXT_BYTES], True
    except Exception:  # noqa: BLE001 - optional dep or unreadable pdf
        return None, False


def _strip_frontmatter_for_snippet(text: str) -> str:
    head = frontmatter.split(text)
    if head is not None:
        return text[head.end:]
    return text


def _best_snippet_pos(flat_low: str, terms: list[str], max_len: int) -> tuple[int, list[str]]:
    term_positions: list[tuple[str, list[int]]] = []
    for term in terms:
        if not term:
            continue
        found: list[int] = []
        start = 0
        while len(found) < 6:
            idx = flat_low.find(term, start)
            if idx < 0:
                break
            found.append(idx)
            start = idx + len(term)
        if found:
            term_positions.append((term, found))
    if not term_positions:
        return -1, []
    if len(term_positions) == 1:
        return term_positions[0][1][0], [term_positions[0][0]]
    all_anchors = sorted({pos for _, positions in term_positions for pos in positions})
    best_pos = all_anchors[0]
    best_hits: list[str] = []
    for anchor in all_anchors:
        win_start = max(0, anchor - 24)
        win_end = win_start + max_len
        hits = [term for term, positions in term_positions if any(win_start <= p < win_end for p in positions)]
        if len(hits) > len(best_hits):
            best_hits = hits
            best_pos = anchor
    return best_pos, best_hits


def _snippet_info_for(
    path: Path,
    size: int,
    phrase: str,
    terms: list[str],
    fallback_terms: Optional[list[str]] = None,
    max_len: int = 110,
) -> tuple[str, bool, int]:
    """Return ``(snippet, literal_phrase_hit, distinct_matched_terms)`` with YAML frontmatter stripped."""
    text, ok = extract_text(path, size)
    if not ok or not text:
        return "", False, 0
    body = _strip_frontmatter_for_snippet(text) if path.suffix.lower() in (".md", ".markdown") else text
    flat = re.sub(r"\s+", " ", body).strip()
    if not flat:
        return "", False, 0
    low = flat.lower()
    phrase_low = phrase.strip().lower()
    literal_hit = bool(phrase_low and phrase_low in low)
    if literal_hit:
        pos = low.find(phrase_low)
        hit_count = max(1, len(terms))
    else:
        search_terms = _dedupe([t.lower() for t in terms if t and t.lower() != phrase_low])
        if not search_terms:
            search_terms = _dedupe([t.lower() for t in (fallback_terms or []) if t])
        pos, matched = _best_snippet_pos(low, search_terms, max_len)
        if pos < 0 and fallback_terms:
            fb = _dedupe([t.lower() for t in fallback_terms if t])
            pos, matched = _best_snippet_pos(low, fb, max_len)
        hit_count = len(matched)
    if pos < 0:
        return flat[:max_len] + ("…" if len(flat) > max_len else ""), False, 0
    start = max(0, pos - 24)
    end = min(len(flat), start + max_len)
    if end - start < max_len and start > 0:
        start = max(0, end - max_len)
    excerpt = flat[start:end].strip()
    if start > 0:
        excerpt = "…" + excerpt
    if end < len(flat):
        excerpt = excerpt + "…"
    return excerpt, literal_hit, hit_count


def _snippet_for(path: Path, size: int, terms: list[str], max_len: int = 110) -> str:
    phrase = terms[0] if terms else ""
    snippet, _, _ = _snippet_info_for(path, size, phrase, terms, terms, max_len=max_len)
    return snippet


# ------------------------------------------------------------------ manifest sync

def _read_manifest(root: Path) -> tuple[Optional[dict[str, Any]], list[dict[str, Any]]]:
    manifest_path = root / rules.FILES_INDEX_NAME
    if not manifest_path.is_file():
        return None, []
    try:
        lines = index.split_jsonl(manifest_path.read_text(encoding="utf-8"))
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
    deny: Optional[Callable[[Path], bool]],
) -> tuple[list[tuple], list[tuple]]:
    folder = root / rel_dir if rel_dir else root
    files_rows: list[tuple] = []
    refs_rows: list[tuple] = []
    for name, entry in entries.items():
        if not isinstance(entry, dict) or entry.get("类型") == index.FOLDER:
            continue
        rel_path = name if not rel_dir else f"{rel_dir}/{name}"
        full_path = folder / name
        if deny is not None:
            try:
                if deny(full_path):
                    continue
            except Exception:  # noqa: BLE001
                continue
        entry_type = entry.get("类型")
        is_doc = entry_type == index.DOC
        is_db = is_doc and rules.is_database(name)
        kind = "dbase" if is_db else ("md" if is_doc else "file")
        doc_id = entry.get("_id") if is_doc and isinstance(entry.get("_id"), str) and entry.get("_id") else None
        sha256 = entry.get("指纹") if isinstance(entry.get("指纹"), str) and entry.get("指纹") else None
        mtime = int(entry.get("修改") or 0)
        size = int(entry.get("大小") or 0)
        files_rows.append((rel_path, sha256, size, mtime, kind, doc_id, name, rel_dir, rel_dir))

        if not is_doc:
            continue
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
                    refs_rows.append((rel_path, doc_id, kind, ref_kind, target_kind, raw, target_id, raw, field))
                elif target_kind == "dbase":
                    resolved = dbase_refs.resolve_dbase_ref_path(raw, root, full_path)
                    target_rel = _rel_under(resolved[0], root) if resolved is not None else None
                    if target_rel is not None:
                        refs_rows.append((rel_path, doc_id, kind, ref_kind, "dbase", target_rel, target_id, raw, field))
                    elif target_id:
                        refs_rows.append((rel_path, doc_id, kind, ref_kind, "dbase", "", target_id, raw, field))
                elif target_kind == "folder":
                    raw_path = str(item.get("path") if item.get("path") is not None else raw)
                    target_rel = dbase_refs.resolve_folder_token(raw_path, root, full_path)
                    if target_rel is not None:
                        refs_rows.append((rel_path, doc_id, kind, ref_kind, "folder", target_rel, target_id, raw, field))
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
                refs_rows.append((rel_path, doc_id, kind, ref_kind, "file", target_rel or "", target_id, written, None))
    return files_rows, refs_rows


def sync_from_manifest(root: Path, *, deny: Optional[Callable[[Path], bool]] = None) -> dict[str, Any]:
    """Incrementally sync ALL shards from ``<root>/.files.index.jsonl`` into ``index.sqlite``."""
    root_real = Path(os.path.realpath(root))
    db_path = index_db_path(root_real)
    lock = _acquire_lock(db_path)
    try:
        header, manifest_rows = _read_manifest(root_real)
        if header is None:
            return {"updatedShards": 0, "deletedShards": 0, "totalShards": 0, "skipped": True, "dbPath": str(db_path)}
        root_hash = str(header.get("rootHash") or "")
        with closing(_open_rw(db_path)) as conn:
            meta_hash_row = conn.execute("SELECT value FROM meta WHERE key = 'root_hash'").fetchone()
            existing_shards = {
                str(r["dir"]): (int(r["mtime_ns"]), int(r["size"]), str(r["rev"]), int(r["count"]), int(r["docs_count"]))
                for r in conn.execute("SELECT dir, mtime_ns, size, rev, count, docs_count FROM shards").fetchall()
            }
            if (
                root_hash
                and meta_hash_row is not None
                and str(meta_hash_row["value"]) == root_hash
                and len(existing_shards) == len(manifest_rows)
            ):
                return {
                    "updatedShards": 0,
                    "deletedShards": 0,
                    "totalShards": len(manifest_rows),
                    "rootHash": root_hash,
                    "dbPath": str(db_path),
                }

            seen_dirs: set[str] = set()
            changed_rows: list[dict[str, Any]] = []
            for row in manifest_rows:
                rel_dir = row["dir"].replace("\\", "/")
                seen_dirs.add(rel_dir)
                sig = (
                    int(row.get("mtimeNs") or 0),
                    int(row.get("size") or 0),
                    str(row.get("rev") or ""),
                    int(row.get("count") or 0),
                    int(row.get("docs") or 0),
                )
                prev = existing_shards.get(rel_dir)
                if prev is not None and sig[2] and prev == sig:
                    continue
                changed_rows.append({**row, "dir": rel_dir})

            deleted_dirs = [rel_dir for rel_dir in existing_shards if rel_dir not in seen_dirs]
            now_ms = int(time.time() * 1000)
            to_upsert_shards: list[tuple] = []
            to_upsert_files: list[tuple] = []
            to_upsert_refs: list[tuple] = []
            replace_dirs: list[str] = []

            for row in changed_rows:
                rel_dir = row["dir"]
                folder = root_real / rel_dir if rel_dir else root_real
                entries = index.read_index(folder)
                files_rows, refs_rows = _extract_shard_rows(root_real, rel_dir, entries, deny)
                replace_dirs.append(rel_dir)
                to_upsert_files.extend(files_rows)
                to_upsert_refs.extend(refs_rows)
                to_upsert_shards.append((
                    rel_dir,
                    int(row.get("mtimeNs") or 0),
                    int(row.get("size") or 0),
                    str(row.get("rev") or ""),
                    int(row.get("count") or 0),
                    int(row.get("docs") or 0),
                    now_ms,
                ))

            seq_row = conn.execute("SELECT value FROM meta WHERE key = 'change_seq'").fetchone()
            change_seq = int(seq_row["value"]) if seq_row else 0
            mutated = bool(changed_rows or deleted_dirs)
            if mutated:
                change_seq += 1

            purge_dirs = list(dict.fromkeys([*deleted_dirs, *replace_dirs]))
            new_paths = {item[0] for item in to_upsert_files}

            with conn:
                removed_by_id: dict[str, list[int]] = {}
                removed_by_sha: dict[str, list[int]] = {}
                if purge_dirs:
                    for i in range(0, len(purge_dirs), 500):
                        batch = purge_dirs[i:i + 500]
                        placeholders = ",".join("?" for _ in batch)
                        conn.execute(
                            f"DELETE FROM refs WHERE src_path IN (SELECT path FROM files WHERE shard_dir IN ({placeholders}))",
                            batch,
                        )
                        existing_in_batch = conn.execute(
                            f"SELECT rowid, path, doc_id, sha256, last_accessed FROM files WHERE shard_dir IN ({placeholders})",
                            batch,
                        ).fetchall()
                        removed = [r for r in existing_in_batch if r["path"] not in new_paths]
                        for r in removed:
                            conn.execute("DELETE FROM fts WHERE rowid = ?", (r["rowid"],))
                            la = int(r["last_accessed"] or 0)
                            if la > 0:
                                if r["doc_id"]:
                                    removed_by_id.setdefault(str(r["doc_id"]), []).append(la)
                                if r["sha256"]:
                                    removed_by_sha.setdefault(str(r["sha256"]), []).append(la)
                        if removed:
                            rem_paths = [r["path"] for r in removed]
                            for j in range(0, len(rem_paths), 500):
                                pbatch = rem_paths[j:j + 500]
                                pmarks = ",".join("?" for _ in pbatch)
                                conn.execute(f"DELETE FROM files WHERE path IN ({pmarks})", pbatch)
                if deleted_dirs:
                    for i in range(0, len(deleted_dirs), 500):
                        batch = deleted_dirs[i:i + 500]
                        placeholders = ",".join("?" for _ in batch)
                        conn.execute(f"DELETE FROM shards WHERE dir IN ({placeholders})", batch)

                # Clear stale FTS entries for files whose sha256 changed, keeping rowid & fts_sha256 for unchanged files.
                for item in to_upsert_files:
                    rel_path, sha256, size, mtime, kind, doc_id, name, folder_rel, shard_dir = item
                    prev_file = conn.execute("SELECT rowid, sha256 FROM files WHERE path = ?", (rel_path,)).fetchone()
                    if prev_file is not None:
                        old_sha = prev_file["sha256"]
                        if sha256 is None or old_sha != sha256:
                            conn.execute("DELETE FROM fts WHERE rowid = ?", (prev_file["rowid"],))
                            conn.execute(
                                "UPDATE files SET sha256=?, size=?, mtime=?, kind=?, doc_id=?, name=?, folder=?, "
                                "searchable=0, fts_sha256=NULL, shard_dir=?, change_seq=? WHERE rowid=?",
                                (sha256, size, mtime, kind, doc_id, name, folder_rel, shard_dir, change_seq, prev_file["rowid"]),
                            )
                        else:
                            conn.execute(
                                "UPDATE files SET size=?, mtime=?, kind=?, doc_id=?, name=?, folder=?, "
                                "shard_dir=?, change_seq=? WHERE rowid=?",
                                (size, mtime, kind, doc_id, name, folder_rel, shard_dir, change_seq, prev_file["rowid"]),
                            )
                    else:
                        inherited_access = 0
                        if doc_id and len(removed_by_id.get(str(doc_id), ())) == 1:
                            inherited_access = removed_by_id[str(doc_id)][0]
                        elif sha256 and len(removed_by_sha.get(str(sha256), ())) == 1:
                            inherited_access = removed_by_sha[str(sha256)][0]
                        conn.execute(
                            "INSERT INTO files (path, sha256, size, mtime, kind, doc_id, name, folder, searchable, fts_sha256, shard_dir, change_seq, last_accessed) "
                            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, ?)",
                            (rel_path, sha256, size, mtime, kind, doc_id, name, folder_rel, shard_dir, change_seq, inherited_access),
                        )

                if to_upsert_refs:
                    conn.executemany(
                        "INSERT INTO refs (src_path, src_id, src_kind, ref_kind, target_kind, target, target_id, raw, field) "
                        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                        to_upsert_refs,
                    )
                if to_upsert_shards:
                    conn.executemany(
                        "INSERT OR REPLACE INTO shards (dir, mtime_ns, size, rev, count, docs_count, updated_at) "
                        "VALUES (?, ?, ?, ?, ?, ?, ?)",
                        to_upsert_shards,
                    )
                conn.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('root_hash', ?)", (root_hash,))
                conn.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('change_seq', ?)", (str(change_seq),))
                conn.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('synced_at', ?)", (str(now_ms),))

            return {
                "updatedShards": len(changed_rows),
                "deletedShards": len(deleted_dirs),
                "totalShards": len(manifest_rows),
                "rootHash": root_hash,
                "changeSeq": change_seq,
                "dbPath": str(db_path),
            }
    finally:
        lock.release()


def ensure_synced(root: Path, *, deny: Optional[Callable[[Path], bool]] = None) -> bool:
    """Sync ``index.sqlite`` from ``.files.index.jsonl`` if present; returns whether ``index.sqlite`` is usable."""
    root_real = Path(os.path.realpath(root))
    if not (root_real / rules.FILES_INDEX_NAME).is_file():
        db = existing_db_path(root_real)
        return db is not None and db.is_file()
    info = sync_from_manifest(root_real, deny=deny)
    return not info.get("skipped") and index_db_path(root_real).is_file()


def touch_file_access(root: Path, rel_path: str, accessed_at: Optional[int] = None) -> bool:
    """Update ``last_accessed`` in-place without bumping ``change_seq`` (no vector/index churn)."""
    root_real = Path(os.path.realpath(root))
    cleaned = rel_path.replace("\\", "/").lstrip("/")
    if not cleaned:
        return False
    db_path = existing_db_path(root_real)
    if db_path is None or not db_path.is_file():
        return False
    stamp = int(accessed_at if accessed_at is not None else time.time() * 1000)
    try:
        lock = _acquire_lock(db_path, wait=2.0)
    except DocStoreError:
        return False
    try:
        conn = _open_rw(db_path)
        with closing(conn), conn:
            cur = conn.execute(
                "UPDATE files SET last_accessed = ? WHERE path = ?",
                (stamp, cleaned),
            )
            return cur.rowcount > 0
    except sqlite3.DatabaseError:
        return False
    finally:
        lock.release()


def apply_moves(root: Path, pairs: list[tuple[Path, Path]]) -> int:
    """Update ``files`` paths in-place for API-driven move/rename pairs, preserving rowid, FTS5 and ``last_accessed``."""
    if not pairs:
        return 0
    root_real = Path(os.path.realpath(root))
    db_path = existing_db_path(root_real)
    if db_path is None or not db_path.is_file():
        return 0
    rel_pairs: list[tuple[str, str]] = []
    for old_abs, new_abs in pairs:
        try:
            old_real = Path(os.path.realpath(old_abs))
            new_real = Path(os.path.realpath(new_abs))
            if not old_real.is_relative_to(root_real) or not new_real.is_relative_to(root_real):
                continue
            old_rel = old_real.relative_to(root_real).as_posix()
            new_rel = new_real.relative_to(root_real).as_posix()
        except (OSError, ValueError):
            continue
        if old_rel and new_rel and old_rel != new_rel:
            rel_pairs.append((old_rel, new_rel))
    if not rel_pairs:
        return 0
    try:
        lock = _acquire_lock(db_path, wait=5.0)
    except DocStoreError:
        return 0
    updated = 0
    try:
        conn = _open_rw(db_path)
        with closing(conn), conn:
            for old_rel, new_rel in rel_pairs:
                # 1) Single file exact match
                row = conn.execute("SELECT rowid FROM files WHERE path = ?", (old_rel,)).fetchone()
                if row is not None:
                    new_folder, _, new_name = new_rel.rpartition("/")
                    clash = conn.execute("SELECT rowid FROM files WHERE path = ?", (new_rel,)).fetchone()
                    if clash is not None and clash["rowid"] != row["rowid"]:
                        conn.execute("DELETE FROM fts WHERE rowid = ?", (clash["rowid"],))
                        conn.execute("DELETE FROM files WHERE rowid = ?", (clash["rowid"],))
                    conn.execute(
                        "UPDATE files SET path=?, name=?, folder=?, shard_dir=? WHERE rowid=?",
                        (new_rel, new_name, new_folder, new_folder, row["rowid"]),
                    )
                    conn.execute("UPDATE refs SET src_path=? WHERE src_path=?", (new_rel, old_rel))
                    updated += 1
                    continue
                # 2) Folder / companion folder prefix move
                prefix = f"{_escape_like(old_rel)}/%"
                children = conn.execute(
                    "SELECT rowid, path FROM files WHERE path LIKE ? ESCAPE '\\'",
                    (prefix,),
                ).fetchall()
                for child in children:
                    old_child_path = str(child["path"])
                    suffix = old_child_path[len(old_rel) + 1:]
                    new_child_path = f"{new_rel}/{suffix}"
                    new_folder, _, new_name = new_child_path.rpartition("/")
                    clash = conn.execute("SELECT rowid FROM files WHERE path = ?", (new_child_path,)).fetchone()
                    if clash is not None and clash["rowid"] != child["rowid"]:
                        conn.execute("DELETE FROM fts WHERE rowid = ?", (clash["rowid"],))
                        conn.execute("DELETE FROM files WHERE rowid = ?", (clash["rowid"],))
                    conn.execute(
                        "UPDATE files SET path=?, name=?, folder=?, shard_dir=? WHERE rowid=?",
                        (new_child_path, new_name, new_folder, new_folder, child["rowid"]),
                    )
                    conn.execute("UPDATE refs SET src_path=? WHERE src_path=?", (new_child_path, old_child_path))
                    updated += 1
        return updated
    except sqlite3.DatabaseError:
        return updated
    finally:
        lock.release()


# ------------------------------------------------------------------ background FTS content indexing

def _flush_fts_batch(db_path: Path, batch: list[tuple[str, str, int, Optional[str]]]) -> None:
    if not batch:
        return
    lock = _acquire_lock(db_path)
    try:
        with closing(_open_rw(db_path)) as conn:
            with conn:
                for rel_path, expected_sha, searchable, tokens_str in batch:
                    row = conn.execute("SELECT rowid, sha256 FROM files WHERE path = ?", (rel_path,)).fetchone()
                    if row is None or row["sha256"] != expected_sha:
                        continue
                    rowid = row["rowid"]
                    conn.execute("DELETE FROM fts WHERE rowid = ?", (rowid,))
                    if searchable and tokens_str:
                        conn.execute("INSERT INTO fts (rowid, tokens) VALUES (?, ?)", (rowid, tokens_str))
                    conn.execute(
                        "UPDATE files SET searchable = ?, fts_sha256 = ? WHERE rowid = ?",
                        (searchable if tokens_str else 0, expected_sha, rowid),
                    )
    finally:
        lock.release()


def index_content(
    root: Path,
    *,
    deny: Optional[Callable[[Path], bool]] = None,
    should_stop: Optional[Callable[[], bool]] = None,
    on_progress: Optional[Callable[[int, int, str], None]] = None,
    fts_types: Optional[set[str]] = None,
    max_doc_bytes: Optional[int] = None,
    exclude_dirs: Optional[list[str]] = None,
    ignored_paths: Optional[set[str]] = None,
    on_file_failure: Optional[Callable[[str, str, Optional[str]], Any]] = None,
    on_file_success: Optional[Callable[[str], Any]] = None,
) -> dict[str, Any]:
    """Incrementally tokenize eligible file contents into FTS5 (background task only)."""
    root_real = Path(os.path.realpath(root))
    db_path = existing_db_path(root_real)
    if db_path is None or not db_path.is_file():
        return {"indexed": 0, "skipped": 0, "failed": 0, "total": 0, "stopped": False}

    tok_name = tokenizer_name()
    lock = _acquire_lock(db_path)
    try:
        with closing(_open_rw(db_path)) as conn:
            cur_tok = conn.execute("SELECT value FROM meta WHERE key = 'tokenizer'").fetchone()
            if cur_tok is None or str(cur_tok["value"]) != tok_name:
                with conn:
                    conn.execute("DELETE FROM fts")
                    conn.execute("UPDATE files SET fts_sha256 = NULL, searchable = 0")
                    conn.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('tokenizer', ?)", (tok_name,))
            rows = conn.execute(
                "SELECT path, sha256, size FROM files "
                "WHERE kind IN ('md', 'file') AND sha256 IS NOT NULL "
                "AND (fts_sha256 IS NULL OR fts_sha256 != sha256) "
                "ORDER BY path"
            ).fetchall()
    finally:
        lock.release()

    from . import settings as doc_settings

    size_limit = int(max_doc_bytes) if max_doc_bytes is not None else rules.MAX_FTS_TEXT_BYTES
    excl_dirs = exclude_dirs or []
    skipped_ignored = ignored_paths or set()
    pending = []
    for r in rows:
        rel_p = str(r["path"])
        if rel_p in skipped_ignored:
            continue
        if Path(rel_p).suffix.lower() not in CONTENT_SUFFIXES:
            continue
        if excl_dirs and doc_settings.is_excluded_rel(rel_p, excl_dirs):
            continue
        if fts_types is not None:
            tkey = doc_settings.type_key_for(rel_p)
            if tkey not in fts_types:
                continue
        pending.append((rel_p, str(r["sha256"]), int(r["size"])))
    total = len(pending)
    indexed = 0
    skipped = 0
    failed = 0
    stopped = False
    batch: list[tuple[str, str, int, Optional[str]]] = []

    for done, (rel_path, expected_sha, size) in enumerate(pending, start=1):
        if should_stop is not None and should_stop():
            stopped = True
            break
        full_path = root_real / rel_path
        if deny is not None:
            try:
                if deny(full_path):
                    skipped += 1
                    continue
            except Exception:  # noqa: BLE001
                skipped += 1
                continue
        if not full_path.is_file():
            skipped += 1
            continue

        suffix = full_path.suffix.lower()
        text: Optional[str] = None
        ok = False
        fail_reason: Optional[str] = None
        try:
            if suffix in (".md", ".markdown", ".txt"):
                if size > size_limit:
                    skipped += 1
                    continue
                try:
                    raw = full_path.read_bytes()
                except OSError as exc:
                    failed += 1
                    fail_reason = f"读取失败: {exc.strerror or type(exc).__name__}"
                    if on_file_failure is not None:
                        on_file_failure(rel_path, fail_reason, expected_sha)
                    else:
                        skipped += 1
                    continue
                import hashlib
                if hashlib.sha256(raw).hexdigest() != expected_sha:
                    skipped += 1
                    continue
                try:
                    text = raw.decode("utf-8")
                    ok = True
                except UnicodeDecodeError:
                    ok = False
                    fail_reason = "不是有效的 UTF-8 文本"
            else:
                actual_sha = index.sha256_file(full_path)
                if actual_sha != expected_sha:
                    skipped += 1
                    continue
                text, ok = extract_text(full_path, size)
                if not ok:
                    fail_reason = f"无法提取 {suffix or '文档'} 文本"

            if ok and text is not None:
                tokens_str = tokenize(text)
                batch.append((rel_path, expected_sha, 1 if tokens_str else 0, tokens_str or None))
                indexed += 1
                if on_file_success is not None:
                    on_file_success(rel_path)
            else:
                if on_file_failure is not None:
                    failed += 1
                    on_file_failure(rel_path, fail_reason or "全文索引失败", expected_sha)
                else:
                    batch.append((rel_path, expected_sha, 0, None))
                    skipped += 1
        except Exception as exc:  # noqa: BLE001 - single file failure must not stop batch
            failed += 1
            if on_file_failure is not None:
                on_file_failure(rel_path, f"{type(exc).__name__}: {str(exc)[:180]}", expected_sha)

        if on_progress is not None:
            on_progress(done, total, rel_path)
        if len(batch) >= BATCH_SIZE:
            _flush_fts_batch(db_path, batch)
            batch.clear()

    if batch:
        _flush_fts_batch(db_path, batch)
    return {"indexed": indexed, "skipped": skipped, "failed": failed, "total": total, "stopped": stopped}


# ------------------------------------------------------------------ read-only queries

def _synthetic_folders(conn: sqlite3.Connection, *, folder: Optional[str]) -> list[tuple[str, str, str, bool]]:
    dirs: set[str] = set()
    for table, col in (("shards", "dir"), ("files", "folder")):
        for row in conn.execute(f"SELECT DISTINCT {col} FROM {table}").fetchall():
            value = str(row[0] or "").strip("/")
            while value:
                if value in dirs:
                    break
                dirs.add(value)
                value = value.rpartition("/")[0]
    out: list[tuple[str, str, str, bool]] = []
    target = folder.strip("/") if folder is not None else None
    for d in sorted(dirs):
        parent, _, name = d.rpartition("/")
        if target is None or parent == target:
            out.append((d, parent, name, True))
    return out


def list_entries(
    root: Path,
    *,
    folder: Optional[str] = None,
    only_docs: bool = False,
) -> Optional[list[tuple[str, str, str, bool]]]:
    """Read ``(rel_path, folder, name, is_dir)`` from ``index.sqlite`` without rebuilding or touching disk."""
    db_path = existing_db_path(root)
    if db_path is None:
        return None
    conn = _open_ro(db_path)
    if conn is None:
        return None
    with closing(conn):
        try:
            clauses: list[str] = []
            params: list[Any] = []
            if only_docs:
                clauses.append("kind IN ('md', 'dbase')")
            if folder is not None:
                clauses.append("folder = ?")
                params.append(folder.strip("/"))
            where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
            rows = conn.execute(f"SELECT path, folder, name FROM files {where}", params).fetchall()
            out: list[tuple[str, str, str, bool]] = [
                (str(r["path"]), str(r["folder"]), str(r["name"]), False)
                for r in rows
                if r["path"] and r["name"]
            ]
            if not only_docs:
                out.extend(_synthetic_folders(conn, folder=folder))
            return out
        except sqlite3.DatabaseError:
            return None


_IMG_EXTS = frozenset({".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".bmp", ".heic", ".avif", ".ico"})
_VID_EXTS = frozenset({".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v"})
_AUD_EXTS = frozenset({".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg"})
_WORD_EXTS = frozenset({".doc", ".docx", ".rtf"})
_PPT_EXTS = frozenset({".ppt", ".pptx", ".key"})
_EXCEL_EXTS = frozenset({".xls", ".xlsx", ".csv", ".numbers"})
VALID_CATEGORIES = frozenset({"md", "dbase", "txt", "pdf", "word", "ppt", "excel", "image", "video", "audio", "other"})


def file_category(name: str, kind: str = "") -> str:
    """Classify one file into a flat UI filter category matching ``VALID_CATEGORIES``."""
    lower = name.lower()
    if kind == "md" or lower.endswith(rules.MARKDOWN_SUFFIXES):
        return "md"
    if kind == "dbase" or lower.endswith(rules.DATABASE_SUFFIX):
        return "dbase"
    ext = Path(lower).suffix
    if ext == ".txt":
        return "txt"
    if ext == ".pdf":
        return "pdf"
    if ext in _WORD_EXTS:
        return "word"
    if ext in _PPT_EXTS:
        return "ppt"
    if ext in _EXCEL_EXTS:
        return "excel"
    if ext in _IMG_EXTS:
        return "image"
    if ext in _VID_EXTS:
        return "video"
    if ext in _AUD_EXTS:
        return "audio"
    return "other"


def _matches_category(name: str, kind: str, category: Optional[str]) -> bool:
    if not category or category == "all":
        return True
    return file_category(name, kind) == category


def search_files(
    root: Path,
    query: str,
    *,
    limit: int = 30,
    offset: int = 0,
    kind: Optional[str] = None,
    category: Optional[str] = None,
    deny: Optional[Callable[[Path], bool]] = None,
) -> list[dict[str, Any]]:
    """Search files by name (or list most recently modified when ``query`` is empty) from ``index.sqlite``."""
    db_path = existing_db_path(root)
    trimmed = query.strip()
    if db_path is None:
        return []
    conn = _open_ro(db_path)
    if conn is None:
        return []
    root_real = Path(os.path.realpath(root))
    cat = category if category in VALID_CATEGORIES else None
    cap = max(1, min(int(limit or 30), 200))
    off = max(0, int(offset or 0))
    need = off + cap
    scan_cap = need * 12 if cat else need * 3
    with closing(conn):
        try:
            where: list[str] = []
            params: list[Any] = []
            if trimmed:
                where.append("name LIKE ? ESCAPE '\\' COLLATE NOCASE")
                params.append(f"%{_escape_like(trimmed.lower())}%")
            if kind == "doc":
                where.append("kind IN ('md', 'dbase')")
            elif kind in ("md", "dbase", "file"):
                where.append("kind = ?")
                params.append(kind)
            clause = f"WHERE {' AND '.join(where)}" if where else ""
            order = "length(name), name COLLATE NOCASE" if trimmed else "mtime DESC, name COLLATE NOCASE"
            rows = conn.execute(
                f"SELECT path, folder, name, kind, size, mtime, doc_id, sha256, last_accessed FROM files "
                f"{clause} ORDER BY {order} LIMIT ?",
                (*params, scan_cap),
            ).fetchall()
            # If category filtering narrowed past the first page, scan more matching rows up to a safe cap.
            if cat and len(rows) == scan_cap:
                rows = conn.execute(
                    f"SELECT path, folder, name, kind, size, mtime, doc_id, sha256, last_accessed FROM files "
                    f"{clause} ORDER BY {order}",
                    params,
                ).fetchall()
        except sqlite3.DatabaseError:
            return []
    out: list[dict[str, Any]] = []
    skipped = 0
    for row in rows:
        name = str(row["name"])
        row_kind = str(row["kind"])
        if cat and not _matches_category(name, row_kind, cat):
            continue
        rel_path = str(row["path"])
        if deny is not None:
            try:
                if deny(root_real / rel_path):
                    continue
            except Exception:  # noqa: BLE001
                continue
        if skipped < off:
            skipped += 1
            continue
        out.append({
            "path": rel_path,
            "folder": str(row["folder"]),
            "name": name,
            "kind": row_kind,
            "category": file_category(name, row_kind),
            "size": int(row["size"]),
            "mtime": int(row["mtime"]),
            "lastAccessed": int(row["last_accessed"] or 0),
            "docId": row["doc_id"],
            "sha256": row["sha256"],
        })
        if len(out) >= cap:
            break
    return out


def _run_fts_expr(
    conn: sqlite3.Connection,
    match_expr: str,
    *,
    kind: Optional[str],
    limit: int,
) -> list[sqlite3.Row]:
    if not match_expr:
        return []
    where = ["fts MATCH ?"]
    params: list[Any] = [match_expr]
    if kind == "doc":
        where.append("f.kind IN ('md', 'dbase')")
    elif kind in ("md", "dbase", "file"):
        where.append("f.kind = ?")
        params.append(kind)
    return conn.execute(
        f"SELECT f.path, f.folder, f.name, f.kind, f.size, f.mtime, f.doc_id, bm25(fts) AS score "
        f"FROM fts JOIN files f ON f.rowid = fts.rowid "
        f"WHERE {' AND '.join(where)} ORDER BY score LIMIT ?",
        (*params, limit),
    ).fetchall()


def search_fts_candidates(
    root: Path,
    query: str,
    *,
    limit: int = 120,
    kind: Optional[str] = None,
    category: Optional[str] = None,
    include_partial: bool = True,
    deny: Optional[Callable[[Path], bool]] = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Run tiered FTS5 search without reading files from disk; returns ``(candidates, plan)``."""
    plan = query_plan(query)
    if not plan["exactExpr"]:
        return [], plan
    db_path = existing_db_path(root)
    if db_path is None:
        return [], plan
    conn = _open_ro(db_path)
    if conn is None:
        return [], plan
    root_real = Path(os.path.realpath(root))
    cat = category if category in VALID_CATEGORIES else None
    cap = max(1, min(int(limit or 120), 400))
    scan_cap = cap * 6 if cat else cap * 2
    seen: set[str] = set()
    candidates: list[dict[str, Any]] = []

    def collect(expr: str, tier: int, *, need_more: int) -> None:
        if not expr or need_more <= 0:
            return
        try:
            rows = _run_fts_expr(conn, expr, kind=kind, limit=scan_cap if cat else need_more)
        except sqlite3.DatabaseError:
            return
        for row in rows:
            rel_path = str(row["path"])
            if rel_path in seen:
                continue
            name = str(row["name"])
            row_kind = str(row["kind"])
            if cat and not _matches_category(name, row_kind, cat):
                continue
            if deny is not None:
                try:
                    if deny(root_real / rel_path):
                        continue
                except Exception:  # noqa: BLE001
                    continue
            seen.add(rel_path)
            candidates.append({
                "path": rel_path,
                "folder": str(row["folder"]),
                "name": name,
                "kind": row_kind,
                "category": file_category(name, row_kind),
                "size": int(row["size"]),
                "mtime": int(row["mtime"]),
                "docId": row["doc_id"],
                "bm25": float(row["score"]),
                "tier": tier,
            })
            if len(candidates) >= cap:
                return

    with closing(conn):
        collect(plan["exactExpr"], 1, need_more=cap * 2)
        if len(candidates) < cap and plan["wordExpr"]:
            collect(plan["wordExpr"], 2, need_more=cap * 2)
        if include_partial and not candidates and plan["orExpr"]:
            collect(plan["orExpr"], 3, need_more=cap * 2)
    return candidates, plan


def search_title_candidates(
    root: Path,
    query: str,
    *,
    limit: int = 120,
    kind: Optional[str] = None,
    category: Optional[str] = None,
    deny: Optional[Callable[[Path], bool]] = None,
) -> list[dict[str, Any]]:
    """Return files matching *query* by name substring, all segmented tokens in name, or folder path."""
    trimmed = query.strip()
    if not trimmed:
        return []
    db_path = existing_db_path(root)
    if db_path is None:
        return []
    conn = _open_ro(db_path)
    if conn is None:
        return []
    plan = query_plan(trimmed)
    root_real = Path(os.path.realpath(root))
    cat = category if category in VALID_CATEGORIES else None
    cap = max(1, min(int(limit or 120), 400))
    scan_cap = cap * 6 if cat else cap * 2
    tokens = title_match_tokens(plan)
    kind_clauses: list[str] = []
    kind_params: list[Any] = []
    if kind == "doc":
        kind_clauses.append("kind IN ('md', 'dbase')")
    elif kind in ("md", "dbase", "file"):
        kind_clauses.append("kind = ?")
        kind_params.append(kind)

    seen: set[str] = set()
    out: list[dict[str, Any]] = []

    def run_query(extra_where: list[str], extra_params: list[Any], order: str) -> None:
        if len(out) >= cap:
            return
        where = [*extra_where, *kind_clauses]
        params = [*extra_params, *kind_params, scan_cap]
        try:
            rows = conn.execute(
                f"SELECT path, folder, name, kind, size, mtime, doc_id, last_accessed FROM files "
                f"WHERE {' AND '.join(where)} ORDER BY {order} LIMIT ?",
                params,
            ).fetchall()
        except sqlite3.DatabaseError:
            return
        for row in rows:
            rel_path = str(row["path"])
            if rel_path in seen:
                continue
            name = str(row["name"])
            row_kind = str(row["kind"])
            if cat and not _matches_category(name, row_kind, cat):
                continue
            if deny is not None:
                try:
                    if deny(root_real / rel_path):
                        continue
                except Exception:  # noqa: BLE001
                    continue
            seen.add(rel_path)
            out.append({
                "path": rel_path,
                "folder": str(row["folder"]),
                "name": name,
                "kind": row_kind,
                "category": file_category(name, row_kind),
                "size": int(row["size"]),
                "mtime": int(row["mtime"]),
                "lastAccessed": int(row["last_accessed"] or 0),
                "docId": row["doc_id"],
            })
            if len(out) >= cap:
                return

    with closing(conn):
        escaped = f"%{_escape_like(trimmed.lower())}%"
        run_query(["name LIKE ? ESCAPE '\\' COLLATE NOCASE"], [escaped], "length(name), name COLLATE NOCASE")
        if len(tokens) >= 2:
            tok_where = ["name LIKE ? ESCAPE '\\' COLLATE NOCASE" for _ in tokens]
            tok_params = [f"%{_escape_like(t)}%" for t in tokens]
            run_query(tok_where, tok_params, "length(name), name COLLATE NOCASE")
        run_query(["folder LIKE ? ESCAPE '\\' COLLATE NOCASE"], [escaped], "length(folder), mtime DESC")
        if len(tokens) >= 2:
            path_where = ["(folder || '/' || name) LIKE ? ESCAPE '\\' COLLATE NOCASE" for _ in tokens]
            path_params = [f"%{_escape_like(t)}%" for t in tokens]
            run_query(path_where, path_params, "length(name), length(folder), mtime DESC")
    return out


def search_fts(
    root: Path,
    query: str,
    *,
    limit: int = 15,
    kind: Optional[str] = None,
    category: Optional[str] = None,
    deny: Optional[Callable[[Path], bool]] = None,
) -> list[dict[str, Any]]:
    """Run tiered tokenized FTS5 search against ``index.sqlite`` and lazily extract short snippets from disk."""
    cap = max(1, min(int(limit or 15), 100))
    candidates, plan = search_fts_candidates(
        root,
        query,
        limit=cap * 2,
        kind=kind,
        category=category,
        include_partial=True,
        deny=deny,
    )
    if not candidates:
        return []
    root_real = Path(os.path.realpath(root))
    hits: list[dict[str, Any]] = []
    for row in candidates:
        full_path = root_real / row["path"]
        if not full_path.is_file():
            continue
        snippet, literal_hit, matched_count = _snippet_info_for(
            full_path,
            row["size"],
            plan["phrase"],
            plan["displayTerms"],
            plan["fallbackTerms"],
        )
        hits.append({
            **row,
            "snippet": snippet,
            "score": row["bm25"],
            "literalHit": literal_hit,
            "matchedTermsCount": matched_count,
        })
        if len(hits) >= cap:
            break
    return hits


def match_type_counts(
    root: Path,
    query: str,
    *,
    kind: Optional[str] = None,
    include_content: bool = True,
    deny: Optional[Callable[[Path], bool]] = None,
) -> dict[str, int]:
    """Count unique matched files per category for ``query`` (title + tiered FTS5) without reading bodies."""
    trimmed = query.strip()
    if not trimmed:
        return {}
    db_path = existing_db_path(root)
    if db_path is None:
        return {}
    conn = _open_ro(db_path)
    if conn is None:
        return {}
    plan = query_plan(trimmed)
    tokens = title_match_tokens(plan)
    root_real = Path(os.path.realpath(root))
    seen: set[str] = set()
    counts: dict[str, int] = {}

    def add_row(rel_path: str, name: str, row_kind: str) -> None:
        if rel_path in seen:
            return
        if deny is not None:
            try:
                if deny(root_real / rel_path):
                    return
            except Exception:  # noqa: BLE001
                return
        seen.add(rel_path)
        cat = file_category(name, row_kind)
        counts[cat] = counts.get(cat, 0) + 1

    kind_where: list[str] = []
    kind_params: list[Any] = []
    if kind == "doc":
        kind_where.append("kind IN ('md', 'dbase')")
    elif kind in ("md", "dbase", "file"):
        kind_where.append("kind = ?")
        kind_params.append(kind)

    def collect_sql(sql: str, params: list[Any]) -> None:
        try:
            for row in conn.execute(sql, params).fetchall():
                add_row(str(row["path"]), str(row["name"]), str(row["kind"]))
        except sqlite3.DatabaseError:
            pass

    def collect_fts(expr: str) -> None:
        if not expr:
            return
        f_where = ["fts MATCH ?"]
        f_params: list[Any] = [expr]
        if kind == "doc":
            f_where.append("f.kind IN ('md', 'dbase')")
        elif kind in ("md", "dbase", "file"):
            f_where.append("f.kind = ?")
            f_params.append(kind)
        collect_sql(
            f"SELECT f.path, f.name, f.kind FROM fts JOIN files f ON f.rowid = fts.rowid "
            f"WHERE {' AND '.join(f_where)}",
            f_params,
        )

    with closing(conn):
        escaped = f"%{_escape_like(trimmed.lower())}%"
        name_cond = " AND ".join(["name LIKE ? ESCAPE '\\' COLLATE NOCASE", *kind_where])
        collect_sql(
            f"SELECT path, name, kind FROM files WHERE {name_cond}",
            [escaped, *kind_params],
        )
        if len(tokens) >= 2:
            tok_conds = ["name LIKE ? ESCAPE '\\' COLLATE NOCASE" for _ in tokens]
            collect_sql(
                f"SELECT path, name, kind FROM files WHERE {' AND '.join([*tok_conds, *kind_where])}",
                [*(f"%{_escape_like(t)}%" for t in tokens), *kind_params],
            )
        folder_cond = " AND ".join(["folder LIKE ? ESCAPE '\\' COLLATE NOCASE", *kind_where])
        collect_sql(
            f"SELECT path, name, kind FROM files WHERE {folder_cond}",
            [escaped, *kind_params],
        )
        if len(tokens) >= 2:
            path_conds = ["(folder || '/' || name) LIKE ? ESCAPE '\\' COLLATE NOCASE" for _ in tokens]
            collect_sql(
                f"SELECT path, name, kind FROM files WHERE {' AND '.join([*path_conds, *kind_where])}",
                [*(f"%{_escape_like(t)}%" for t in tokens), *kind_params],
            )
        if include_content and kind != "folder":
            collect_fts(plan["exactExpr"])
            if plan["wordExpr"]:
                collect_fts(plan["wordExpr"])
            if not seen and plan["orExpr"]:
                collect_fts(plan["orExpr"])
    return counts


def find_by_id(root: Path, doc_id: str) -> list[Path]:
    db_path = existing_db_path(root)
    if db_path is None or not doc_id:
        return []
    conn = _open_ro(db_path)
    if conn is None:
        return []
    root_real = Path(os.path.realpath(root))
    with closing(conn):
        try:
            rows = conn.execute(
                "SELECT path FROM files WHERE doc_id = ? AND kind IN ('md', 'dbase') ORDER BY path",
                (doc_id,),
            ).fetchall()
            return [root_real / str(r["path"]) for r in rows]
        except sqlite3.DatabaseError:
            return []


def find_by_name(root: Path, name: str) -> list[Path]:
    db_path = existing_db_path(root)
    if db_path is None or not name:
        return []
    conn = _open_ro(db_path)
    if conn is None:
        return []
    root_real = Path(os.path.realpath(root))
    key = name.lower()
    with closing(conn):
        try:
            rows = conn.execute(
                "SELECT path, name FROM files WHERE kind IN ('md', 'dbase') ORDER BY path"
            ).fetchall()
            return [
                root_real / str(r["path"])
                for r in rows
                if str(r["name"]).lower() == key or Path(str(r["name"])).stem.lower() == key
            ]
        except sqlite3.DatabaseError:
            return []


def backlinks(root: Path, target_path: Path, target_id: Optional[str] = None) -> list[Path]:
    """Return every document referencing ``target_path`` (file or folder) or ``target_id``."""
    root_real = Path(os.path.realpath(root))
    target_rel = _rel_under(target_path, root_real)
    if target_rel is None and not target_id:
        return []
    db_path = existing_db_path(root_real)
    if db_path is None or not db_path.is_file():
        if not ensure_synced(root_real):
            return []
        db_path = existing_db_path(root_real)
    if db_path is None:
        return []
    conn = _open_ro(db_path)
    if conn is None:
        return []
    results: set[Path] = set()
    with closing(conn):
        try:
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
            if target_rel is not None and target_path.is_dir():
                patterns = conn.execute(
                    "SELECT DISTINCT src_path, target_kind, target FROM refs WHERE target_kind IN ('glob', 'regex')"
                ).fetchall()
                if patterns:
                    move_pair = [(target_path, target_path)]
                    for row in patterns:
                        if dbase_refs.pattern_matches_moves(str(row["target_kind"]), str(row["target"]), move_pair, root_real, [target_rel]):
                            results.add(root_real / str(row["src_path"]))
        except sqlite3.DatabaseError:
            return []
    results.discard(Path(os.path.normpath(target_path)))
    return sorted(results)


def candidates_for_moves(root: Path, moves: list[tuple[Path, Path]]) -> set[Path]:
    """Find every document in ``root`` that could be affected by ``moves`` (read-only)."""
    root_real = Path(os.path.realpath(root))
    db_path = existing_db_path(root_real)
    if db_path is None:
        return set()
    moved_rels = [rel for source, _ in moves if (rel := _rel_under(source, root_real)) is not None]
    if not moved_rels:
        return set()
    conn = _open_ro(db_path)
    if conn is None:
        return set()
    found: set[Path] = set()
    with closing(conn):
        try:
            moved_ids: set[str] = set()
            for rel in moved_rels:
                if rel == "":
                    for row in conn.execute("SELECT path, doc_id FROM files WHERE kind IN ('md', 'dbase')").fetchall():
                        found.add(root_real / str(row["path"]))
                        if row["doc_id"]:
                            moved_ids.add(str(row["doc_id"]))
                    continue
                prefix = _escape_like(rel) + "/%"
                for row in conn.execute(
                    "SELECT path, doc_id FROM files WHERE kind IN ('md', 'dbase') AND (path = ? OR path LIKE ? ESCAPE '\\')",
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
            patterns = conn.execute(
                "SELECT DISTINCT src_path, target_kind, target FROM refs WHERE target_kind IN ('glob', 'regex')"
            ).fetchall()
            if patterns:
                all_folders = [str(r["folder"]) for r in conn.execute("SELECT DISTINCT folder FROM files").fetchall()]
                for row in patterns:
                    if dbase_refs.pattern_matches_moves(str(row["target_kind"]), str(row["target"]), moves, root_real, all_folders):
                        found.add(root_real / str(row["src_path"]))
        except sqlite3.DatabaseError:
            return set()
    return found


def pattern_matches_for_moves(root: Path, moves: list[tuple[Path, Path]]) -> dict[Path, list[str]]:
    """Return ``{db_path: [glob_or_regex_raw, ...]}`` for ``.dbase`` sources matching moved folders."""
    root_real = Path(os.path.realpath(root))
    db_path = existing_db_path(root_real)
    if db_path is None:
        return {}
    conn = _open_ro(db_path)
    if conn is None:
        return {}
    hits: dict[Path, list[str]] = {}
    with closing(conn):
        try:
            patterns = conn.execute(
                "SELECT DISTINCT src_path, target_kind, target FROM refs WHERE target_kind IN ('glob', 'regex')"
            ).fetchall()
            if not patterns:
                return {}
            all_folders = [str(r["folder"]) for r in conn.execute("SELECT DISTINCT folder FROM files").fetchall()]
            for row in patterns:
                kind, raw = str(row["target_kind"]), str(row["target"])
                if dbase_refs.pattern_matches_moves(kind, raw, moves, root_real, all_folders):
                    hits.setdefault(root_real / str(row["src_path"]), []).append(raw)
        except sqlite3.DatabaseError:
            return {}
    return hits


_STATS_CACHE_GUARD = threading.Lock()
_STATS_CACHE: dict[str, tuple[tuple[int, int, int, int], dict[str, Any]]] = {}


def _db_bytes(path: Optional[Path]) -> int:
    if path is None:
        return 0
    total = 0
    for suffix in ("", "-wal", "-shm"):
        try:
            total += Path(f"{path}{suffix}").stat().st_size
        except OSError:
            pass
    return total


def _stat_sig(path: Path) -> tuple[int, int, int, int]:
    try:
        main = path.stat()
        main_pair = (main.st_mtime_ns, main.st_size)
    except OSError:
        main_pair = (0, 0)
    try:
        wal = Path(f"{path}-wal").stat()
        wal_pair = (wal.st_mtime_ns, wal.st_size)
    except OSError:
        wal_pair = (0, 0)
    return (*main_pair, *wal_pair)


def _size_fields(db_path: Optional[Path]) -> dict[str, int]:
    index_bytes = _db_bytes(db_path)
    folder = db_path.parent if db_path is not None else None
    logs_bytes = _db_bytes(folder / "logs.sqlite") if folder is not None else 0
    vectors_bytes = _db_bytes(folder / rules.VECTORS_DB_FILE_NAME) if folder is not None else 0
    return {
        "indexBytes": index_bytes,
        "logsBytes": logs_bytes,
        "vectorsBytes": vectors_bytes,
        "totalBytes": index_bytes + logs_bytes + vectors_bytes,
    }


def cached_stats(root: Path) -> dict[str, Any]:
    """Lightweight stats for frequent UI polling (counts cached by db/wal signature; sizes refreshed via stat)."""
    db_path = existing_db_path(root)
    if db_path is None:
        return {"exists": False, **_size_fields(None)}
    sizes = _size_fields(db_path)
    if not db_path.is_file():
        return {"exists": False, **sizes}
    key = str(db_path)
    sig = _stat_sig(db_path)
    with _STATS_CACHE_GUARD:
        cached = _STATS_CACHE.get(key)
        if cached is not None and cached[0] == sig:
            return {**cached[1], **sizes}
    full = stats(root)
    public = {k: v for k, v in full.items() if k != "dbPath"}
    with _STATS_CACHE_GUARD:
        _STATS_CACHE[key] = (sig, public)
    return {**public, **sizes}


def stats(root: Path) -> dict[str, Any]:
    """Return lightweight row counts and disk byte sizes for ``index.sqlite`` without registering the project."""
    db_path = existing_db_path(root)
    sizes = _size_fields(db_path)
    if db_path is None or not db_path.is_file():
        return {"exists": False, "dbPath": str(db_path) if db_path else "", **sizes}
    conn = _open_ro(db_path)
    if conn is None:
        return {"exists": False, "dbPath": str(db_path), **sizes}
    with closing(conn):
        try:
            shards = conn.execute("SELECT COUNT(*) FROM shards").fetchone()[0]
            nodes = conn.execute("SELECT COUNT(*) FROM files WHERE kind IN ('md', 'dbase')").fetchone()[0]
            files_count = conn.execute("SELECT COUNT(*) FROM files").fetchone()[0]
            searchable = conn.execute("SELECT COUNT(*) FROM files WHERE searchable = 1").fetchone()[0]
            refs = conn.execute("SELECT COUNT(*) FROM refs").fetchone()[0]
            meta = {str(r["key"]): str(r["value"]) for r in conn.execute("SELECT key, value FROM meta").fetchall()}
            type_counts: dict[str, int] = {}
            for name, row_kind in conn.execute("SELECT name, kind FROM files").fetchall():
                cat = file_category(str(name), str(row_kind))
                type_counts[cat] = type_counts.get(cat, 0) + 1
            return {
                "exists": True,
                "dbPath": str(db_path),
                "dbId": meta.get("db_id", ""),
                "changeSeq": int(meta.get("change_seq") or 0),
                "shards": int(shards),
                "nodes": int(nodes),
                "files": int(files_count),
                "searchable": int(searchable),
                "refs": int(refs),
                "rootHash": meta.get("root_hash", ""),
                "tokenizer": meta.get("tokenizer", ""),
                "typeCounts": type_counts,
                **sizes,
            }
        except sqlite3.DatabaseError:
            return {"exists": False, "dbPath": str(db_path), **sizes}


def graph_snapshot(root: Path) -> dict[str, Any]:
    """Read document nodes and reference edges from ``index.sqlite``."""
    root_real = Path(os.path.realpath(root))
    ensure_synced(root_real)
    db_path = existing_db_path(root_real)
    if db_path is None:
        return {"nodes": [], "edges": [], "dbPath": ""}
    conn = _open_ro(db_path)
    if conn is None:
        return {"nodes": [], "edges": [], "dbPath": str(db_path)}
    with closing(conn):
        try:
            nodes = [
                dict(row)
                for row in conn.execute(
                    "SELECT path, doc_id, folder, name, kind, mtime, size FROM files "
                    "WHERE kind IN ('md', 'dbase') ORDER BY path"
                ).fetchall()
            ]
            edges = [
                dict(row)
                for row in conn.execute(
                    "SELECT src_path, src_id, src_kind, ref_kind, target_kind, target, target_id, raw, field FROM refs"
                ).fetchall()
            ]
            return {"nodes": nodes, "edges": edges, "dbPath": str(db_path)}
        except sqlite3.DatabaseError:
            return {"nodes": [], "edges": [], "dbPath": str(db_path)}
