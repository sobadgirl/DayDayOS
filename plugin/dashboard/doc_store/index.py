"""One folder's index: ``.index.jsonl``, one JSON line per direct child, rebuilt from the folder when stale.

The index is a disposable cache. It records only the folder's own children (a sub-folder is a single
pointer line), and every name is relative to this folder, so renaming or moving an ancestor never makes
it wrong. A corrupt line is skipped; an unknown version is ignored and rebuilt.
"""

from __future__ import annotations

import hashlib
import json
import os
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

from . import config as folder_config
from . import dbase_refs, frontmatter, links
from .fsutil import atomic_write
from .ids import new_id
from .rules import FILES_INDEX_NAME, INDEX_NAME, MAX_DOCUMENT_BYTES, is_database, is_document, skipped_dir, skipped_file, stamp_excluded

VERSION = 4
QUIET_SECONDS = 1.5
_HASH_CHUNK_BYTES = 1024 * 1024
Deny = Callable[[Path], bool]

DOC, FILE, FOLDER = "文档", "文件", "文件夹"


@dataclass
class FolderScan:
    entries: dict[str, dict] = field(default_factory=dict)
    old: dict[str, dict] = field(default_factory=dict)
    stamped: list[tuple[Path, str]] = field(default_factory=list)
    stats: dict[str, os.stat_result] = field(default_factory=dict)
    deferred: int = 0
    wrote: bool = False


def split_jsonl(text: str) -> list[str]:
    """Split JSONL text strictly on LF (never U+2028/U+2029/VT/FF/NEL inside JSON strings)."""
    return [line[:-1] if line.endswith("\r") else line for line in text.split("\n")]


def read_index(folder: Path) -> dict[str, dict]:
    try:
        lines = split_jsonl((folder / INDEX_NAME).read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError):
        return {}
    entries: dict[str, dict] = {}
    for position, line in enumerate(lines):
        try:
            record = json.loads(line)
        except ValueError:
            continue
        if not isinstance(record, dict):
            continue
        if position == 0 and "版本" in record:
            if record["版本"] != VERSION:
                return {}
            continue
        name = record.get("名")
        if isinstance(name, str):
            entries[name] = record  # the last line for a name wins
    return entries


def _serialise(entries: dict[str, dict]) -> str:
    lines = [json.dumps({"版本": VERSION}, ensure_ascii=False)]
    lines += [json.dumps(entries[name], ensure_ascii=False, separators=(",", ":")) for name in sorted(entries)]
    return "\n".join(lines) + "\n"


def write_index(folder: Path, entries: dict[str, dict]) -> bool:
    """Write ``.files.jsonl``; returns whether the file changed. Empty folders get no index file."""
    path = folder / INDEX_NAME
    try:
        current = path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        current = None
    if not entries:
        if current is None:
            return False
        try:
            path.unlink()
        except OSError:
            return False
        return True
    text = _serialise(entries)
    if text == current:
        return False
    try:
        atomic_write(path, text.encode("utf-8"))
    except OSError:
        return False
    return True


def sha256_file(path: Path) -> str | None:
    """Compute SHA-256 hex digest in 1 MB chunks (constant memory for large media)."""
    digest = hashlib.sha256()
    try:
        with path.open("rb") as stream:
            while True:
                chunk = stream.read(_HASH_CHUNK_BYTES)
                if not chunk:
                    break
                digest.update(chunk)
    except OSError:
        return None
    return digest.hexdigest()


def _shard_digest(data: bytes) -> str:
    return hashlib.sha1(data).hexdigest()[:12]


def _manifest_root_hash(rows: list[dict]) -> str:
    payload = "\n".join(f"{row['dir']}\0{row['docs']}\0{row['rev']}" for row in rows)
    return hashlib.sha1(payload.encode("utf-8")).hexdigest()[:16]


def write_files_index(root: Path, folders: dict[Path, dict[str, dict]]) -> bool:
    """Write ``<root>/.files.index.jsonl`` listing every folder that has a ``.files.jsonl``.

    Each row carries ``mtimeNs``, ``size`` and ``rev`` (short SHA-1 of the shard bytes) so consumers such as
    ``index.sqlite`` and parent projects in a nested-project tree can skip unchanged shards without opening them.
    """
    index_path = root / FILES_INDEX_NAME
    try:
        current = index_path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        current = None
    old_by_dir: dict[str, tuple] = {}
    old_header: dict | None = None
    if current is not None:
        for pos, line in enumerate(split_jsonl(current)):
            try:
                parsed = json.loads(line)
            except ValueError:
                continue
            if not isinstance(parsed, dict):
                continue
            if pos == 0 and "版本" in parsed:
                old_header = parsed
                continue
            if isinstance(parsed.get("dir"), str):
                old_by_dir[parsed["dir"]] = (
                    parsed.get("indexPath"),
                    parsed.get("count"),
                    parsed.get("docs"),
                    parsed.get("mtimeNs"),
                    parsed.get("size"),
                    parsed.get("rev"),
                )

    rows: list[dict] = []
    now_ms = int(time.time() * 1000)
    for folder in sorted(folders, key=lambda item: str(item)):
        entries = folders[folder]
        shard_path = folder / INDEX_NAME
        if not entries or not shard_path.is_file():
            continue
        try:
            st = shard_path.stat()
        except OSError:
            continue
        rel_dir = "" if folder == root else folder.relative_to(root).as_posix()
        rel_index = INDEX_NAME if not rel_dir else f"{rel_dir}/{INDEX_NAME}"
        docs_count = sum(1 for entry in entries.values() if entry.get("类型") == DOC)
        old_meta = old_by_dir.get(rel_dir)
        # Reuse existing rev when shard mtime_ns and size match; hash bytes only when the shard changed.
        if (
            old_meta is not None
            and old_meta[3] == st.st_mtime_ns
            and old_meta[4] == st.st_size
            and isinstance(old_meta[5], str)
            and old_meta[5]
        ):
            rev = old_meta[5]
        else:
            try:
                rev = _shard_digest(shard_path.read_bytes())
            except OSError:
                continue
        rows.append({
            "dir": rel_dir,
            "indexPath": rel_index,
            "count": len(entries),
            "docs": docs_count,
            "mtimeNs": st.st_mtime_ns,
            "size": st.st_size,
            "rev": rev,
            "updatedAt": now_ms,
        })
    if not rows:
        if current is None:
            return False
        index_path.unlink(missing_ok=True)
        return True
    root_hash = _manifest_root_hash(rows)
    if (
        old_header is not None
        and old_header.get("版本") == VERSION
        and old_header.get("rootHash") == root_hash
        and len(old_by_dir) == len(rows)
        and all(
            old_by_dir.get(r["dir"]) == (r["indexPath"], r["count"], r["docs"], r["mtimeNs"], r["size"], r["rev"])
            for r in rows
        )
    ):
        return False
    lines = [json.dumps({"版本": VERSION, "rootHash": root_hash}, ensure_ascii=False)]
    lines += [json.dumps(row, ensure_ascii=False, separators=(",", ":")) for row in rows]
    try:
        atomic_write(index_path, ("\n".join(lines) + "\n").encode("utf-8"))
    except OSError:
        return False
    return True


def read_all_files(root: Path) -> list[dict]:
    """Merge every ``.files.jsonl`` listed in ``<root>/.files.index.jsonl`` into one flat file list."""
    index_path = root / FILES_INDEX_NAME
    if not index_path.is_file():
        return []
    merged: list[dict] = []
    try:
        lines = split_jsonl(index_path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError):
        return []
    for pos, line in enumerate(lines):
        try:
            pointer = json.loads(line)
        except ValueError:
            continue
        if not isinstance(pointer, dict):
            continue
        if pos == 0 and "版本" in pointer:
            if pointer["版本"] != VERSION:
                return []
            continue
        rel_dir = pointer.get("dir")
        if not isinstance(rel_dir, str):
            continue
        folder = root / rel_dir if rel_dir else root
        for name, entry in read_index(folder).items():
            if entry.get("类型") == FOLDER:
                continue
            rel_path = name if not rel_dir else f"{rel_dir}/{name}"
            merged.append({**entry, "relativePath": rel_path, "dir": rel_dir})
    return merged


def _stat_pair(info: os.stat_result) -> tuple[int, int]:
    return int(info.st_mtime * 1000), info.st_size


def _document_entry(path: Path, info: os.stat_result, old: dict | None, *, stamp: bool, extra: frozenset[str],
                    now: float, result: FolderScan) -> dict:
    modified, size = _stat_pair(info)
    excluded = stamp_excluded(path.name, extra)
    # An unchanged note is not read again, unless it still waits for its id or fingerprint.
    has_fp = bool(old and isinstance(old.get("指纹"), str) and old["指纹"])
    if (old and old.get("类型") == DOC and old.get("修改") == modified and old.get("大小") == size
            and has_fp
            and (old.get("_id") or excluded or not stamp)
            and ("头" in old or is_database(path.name) or size > MAX_DOCUMENT_BYTES)):
        return old
    entry: dict = {"类型": DOC, "名": path.name, "修改": modified, "大小": size}
    if excluded:
        entry["排除"] = True
    if size > MAX_DOCUMENT_BYTES:
        digest = sha256_file(path)
        if digest:
            entry["指纹"] = digest
        return entry
    try:
        data = path.read_bytes()
        text = data.decode("utf-8")
    except (OSError, UnicodeDecodeError):
        digest = sha256_file(path)
        if digest:
            entry["指纹"] = digest
        return entry
    doc_id = frontmatter.read_id(path.name, text)
    if not doc_id and stamp and not excluded:
        if now - info.st_mtime < QUIET_SECONDS:
            result.deferred += 1
        else:
            stamped = _stamp(path, data, text, info)
            if stamped:
                doc_id, text, info = stamped
                data = text.encode("utf-8")
                modified, size = _stat_pair(info)
                entry["修改"], entry["大小"] = modified, size
                result.stamped.append((path, doc_id))
                result.stats[path.name] = info
    entry["指纹"] = hashlib.sha256(data).hexdigest()
    if doc_id:
        entry["_id"] = doc_id
    if is_database(path.name):
        db_refs = dbase_refs.extract_refs(text, path)
        if db_refs:
            entry["引用"] = db_refs
        return entry
    entry.update(links.view_fields(text, path))
    properties = frontmatter.properties(text)
    if properties:
        entry["属性"] = properties
    outgoing, tag_list = links.outgoing(text, path), links.tags(text)
    if outgoing:
        entry["出链"] = outgoing
    if tag_list:
        entry["标签"] = tag_list
    return entry


def _stamp(path: Path, data: bytes, text: str, info: os.stat_result):
    """Write a new ``_id`` into ``path`` unless it changed since it was read; ``None`` if it was left alone."""
    doc_id = new_id()
    try:
        current = path.stat()
        if (current.st_mtime_ns, current.st_size) != (info.st_mtime_ns, info.st_size):
            return None
        if hashlib.sha256(path.read_bytes()).digest() != hashlib.sha256(data).digest():
            return None
        updated = frontmatter.write_id(path.name, text, doc_id)
        if updated == text:  # properties that cannot be edited safely: leave the file alone
            return None
        atomic_write(path, updated.encode("utf-8"))
        return doc_id, updated, path.stat()
    except OSError:
        return None


def scan_folder(folder: Path, *, deny: Deny = lambda path: False, stamp: bool = True,
                extra_exclude: frozenset[str] = frozenset(), write: bool = True, read_owners: bool = True) -> FolderScan:
    result = FolderScan(old=read_index(folder))
    now = time.time()
    try:
        children = sorted(os.scandir(folder), key=lambda child: child.name)
    except OSError:
        return result
    for child in children:
        path = Path(child.path)
        try:
            if child.is_symlink():
                continue
            if child.is_dir(follow_symlinks=False):
                if skipped_dir(child.name) or deny(path):
                    continue
                info = child.stat(follow_symlinks=False)
                entry = {"类型": FOLDER, "名": child.name, "修改": int(info.st_mtime * 1000)}
                if read_owners:
                    owner = folder_config.read_owner_id(path)
                    if owner:
                        entry["_id"] = owner
                result.entries[child.name] = entry
            elif child.is_file(follow_symlinks=False):
                if skipped_file(child.name) or deny(path):
                    continue
                info = child.stat(follow_symlinks=False)
                result.stats[child.name] = info
                if is_document(child.name):
                    result.entries[child.name] = _document_entry(
                        path, info, result.old.get(child.name), stamp=stamp, extra=extra_exclude, now=now, result=result)
                else:
                    modified, size = _stat_pair(info)
                    old_entry = result.old.get(child.name)
                    if (old_entry and old_entry.get("类型") == FILE and old_entry.get("修改") == modified
                            and old_entry.get("大小") == size and isinstance(old_entry.get("指纹"), str) and old_entry["指纹"]):
                        fingerprint = old_entry["指纹"]
                    else:
                        fingerprint = sha256_file(path)
                    file_entry = {"类型": FILE, "名": child.name, "修改": modified, "大小": size}
                    if fingerprint:
                        file_entry["指纹"] = fingerprint
                    result.entries[child.name] = file_entry
        except OSError:
            continue
    if write:
        result.wrote = write_index(folder, result.entries)
    return result
