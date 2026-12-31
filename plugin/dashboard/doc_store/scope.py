"""A scope is the set of project folders this layer looks after, held in memory.

``refresh`` is the reconcile step: walk the folders, bring each folder's ``.index.jsonl`` up to date
(stamping missing ``_id`` on the way), rebuild the lookup tables, and bring every document/folder pair
back into step. It is idempotent: running it again changes nothing. Only the per-folder index files are
persisted; the project-wide tables exist only here and are rebuilt in a moment.
"""

from __future__ import annotations

import os
import threading
import time
from collections import defaultdict
from pathlib import Path
from typing import Callable, Optional
from urllib.parse import unquote

from . import config as folder_config
from . import file_index, journal, local_store
from .errors import DocStoreError
import hashlib
import json

from . import links as doc_links
from . import refs_index
from .index import DOC, FOLDER, read_index, scan_folder, write_files_index
from .rules import CONFIG_NAME, FILES_INDEX_NAME, LEGACY_CONFIG_NAME, MAX_DOCUMENT_BYTES, ORDER_SUFFIX, is_database, is_document
from .run_lock import RunLock
from .links import Moves, NameIndex

MAX_FILES: Optional[int] = None
MAX_PASSES = 3
NORMAL, STALE, UNVERIFIED, BROKEN, AMBIGUOUS = "正常", "路径过期", "未验证", "断开", "有歧义"


def norm(path: os.PathLike | str) -> Path:
    return Path(os.path.normpath(path))


def _only_view_order(folder: Path) -> bool:
    try:
        return all(item.name.startswith(".") or item.name in (CONFIG_NAME, LEGACY_CONFIG_NAME) or item.name.endswith(ORDER_SUFFIX) for item in folder.iterdir())
    except OSError:
        return False


class Scope:
    def __init__(self, roots: list[Path], deny: Callable[[Path], bool] = lambda path: False, stamp: bool = True,
                 max_files: Optional[int] = MAX_FILES):
        self.roots = [Path(root) for root in roots]
        self.deny = deny
        self.stamp = stamp
        self.max_files = max_files
        self.lock = threading.RLock()
        self.dbase_lock = threading.RLock()
        self.trash_lock = threading.RLock()
        self.folders: dict[Path, dict[str, dict]] = {}
        self.docs: dict[Path, dict] = {}
        self.files: dict[Path, dict] = {}
        self.by_id: dict[str, list[Path]] = {}
        self.owner_folders: dict[str, list[Path]] = {}
        self.names: NameIndex = {}
        self.link_targets: dict[Path, set[Path]] = {}
        self.id_refs: dict[str, set[Path]] = {}
        self.known_path: dict[str, Path] = {}
        self.index_pending: list[dict] = []
        self.dbase_pending: list[dict] = []
        self.pending: list[dict] = []
        self.mismatches: list[dict] = []
        self.truncated = False
        self.revision = 0  # counts renames and claims made on its own, so a client knows to reload its tree
        self.last: dict = {}
        self.last_index: dict = {}
        self.last_dbase: dict = {}
        self.last_trash: dict = {}
        # Called with each folder before it is read and the ids written so far; may raise to end the walk early.
        self.on_folder: Optional[Callable[[Path, list[tuple[Path, str]]], None]] = None

    # ------------------------------------------------------------------ walking

    def _extra_exclude(self) -> frozenset[str]:
        names: set[str] = set()
        for root in self.roots:
            names.update(item.lower() for item in folder_config.read(root).exclude)
        return frozenset(names)

    def _walk(self, *, write: bool = True, stamp: Optional[bool] = None) -> dict:
        use_stamp = self.stamp if stamp is None else stamp
        folders: dict[Path, dict[str, dict]] = {}
        old: dict[Path, dict[str, dict]] = {}
        stamped: list[tuple[Path, str]] = []
        deferred = total = 0
        truncated = False
        extra = self._extra_exclude()
        stack = [root for root in self.roots if root.is_dir()]
        while stack:
            folder = stack.pop()
            if self.on_folder is not None:
                self.on_folder(folder, stamped)
            if write and use_stamp and not self.deny(folder):
                folder_config.migrate_legacy(folder)
            scan = scan_folder(folder, deny=self.deny, stamp=use_stamp, extra_exclude=extra, write=write)
            folders[folder], old[folder] = scan.entries, scan.old
            stamped += scan.stamped
            deferred += scan.deferred
            total += len(scan.entries)
            if self.max_files is not None and total > self.max_files:
                truncated = True
                break
            stack.extend(folder / name for name, entry in scan.entries.items() if entry["类型"] == FOLDER)
        if write and not truncated:
            for root in self.roots:
                scoped = {folder: entries for folder, entries in folders.items() if folder == root or folder.is_relative_to(root)}
                write_files_index(root, scoped)
                try:
                    file_index.sync_from_manifest(root, deny=self.deny)
                except Exception:  # noqa: BLE001 - derived index rebuild must never block reconcile
                    pass
        return {"folders": folders, "old": old, "stamped": stamped, "deferred": deferred, "truncated": truncated}

    def load_from_cache(self) -> bool:
        """Populate in-memory lookup tables purely from existing ``.files.index.jsonl`` / ``.files.jsonl`` caches."""
        from .index import VERSION, split_jsonl

        folders: dict[Path, dict[str, dict]] = {}
        for root in self.roots:
            if not root.is_dir():
                continue
            index_path = root / FILES_INDEX_NAME
            if not index_path.is_file():
                return False
            try:
                lines = split_jsonl(index_path.read_text(encoding="utf-8"))
            except (OSError, UnicodeDecodeError):
                return False
            if not lines:
                return False
            for pos, line in enumerate(lines):
                try:
                    pointer = json.loads(line)
                except ValueError:
                    continue
                if not isinstance(pointer, dict):
                    continue
                if pos == 0 and "版本" in pointer:
                    if pointer["版本"] != VERSION:
                        return False
                    continue
                rel_dir = pointer.get("dir")
                if not isinstance(rel_dir, str):
                    continue
                folder = root / rel_dir if rel_dir else root
                folders[folder] = read_index(folder)
        if not folders:
            return False
        self._rebuild(folders)
        return True

    def ensure_loaded(self) -> bool:
        """Ensure in-memory lookup tables are populated from memory or disk cache without walking the filesystem."""
        if self.folders:
            return True
        with self.lock:
            if self.folders:
                return True
            return self.load_from_cache()

    def _rebuild(self, folders: dict[Path, dict[str, dict]]) -> None:
        self.folders = folders
        self.docs, self.files = {}, {}
        by_id: dict[str, list[Path]] = defaultdict(list)
        owners: dict[str, list[Path]] = defaultdict(list)
        names: NameIndex = defaultdict(list)
        targets: dict[Path, set[Path]] = defaultdict(set)
        id_refs: dict[str, set[Path]] = defaultdict(set)
        for folder, entries in folders.items():
            for name, entry in entries.items():
                path = folder / name
                kind = entry["类型"]
                if kind == FOLDER:
                    if entry.get("_id"):
                        owners[entry["_id"]].append(path)
                    continue
                self.files[path] = entry
                names[name.lower()].append(path)
                if kind != DOC:
                    continue
                self.docs[path] = entry
                if entry.get("_id"):
                    by_id[entry["_id"]].append(path)
                for link in entry.get("出链", ()):
                    if "路径" in link:
                        targets[norm(folder / link["路径"])].add(path)
                        if link.get("id"):
                            id_refs[link["id"]].add(path)
        for paths in names.values():
            paths.sort(key=lambda item: (len(item.parts), str(item)))
        self.by_id, self.owner_folders, self.names = dict(by_id), dict(owners), dict(names)
        self.link_targets, self.id_refs = dict(targets), dict(id_refs)

    @staticmethod
    def _old_state(old: dict[Path, dict[str, dict]]) -> tuple[dict[str, list[Path]], dict[str, list[Path]]]:
        docs: dict[str, list[Path]] = defaultdict(list)
        folders: dict[str, list[Path]] = defaultdict(list)
        for folder, entries in old.items():
            for name, entry in entries.items():
                if not entry.get("_id"):
                    continue
                if entry["类型"] == DOC:
                    docs[entry["_id"]].append(folder / name)
                elif entry["类型"] == FOLDER:
                    folders[entry["_id"]].append(folder / name)
        return docs, folders

    # --------------------------------------------------------------- reconcile

    def refresh_if_cold(self, *, stamp: bool = False) -> None:
        """Populate the in-memory lookup tables once when this scope has not been scanned yet."""
        if self.folders:
            return
        with self.lock:
            if not self.folders:
                self.refresh(auto=False, stamp=stamp)

    def refresh(self, auto: bool = True, stamp: Optional[bool] = None) -> dict:
        """Full reconcile (index + dbase configs + trash indexes). Retained for CLI, explicit status checks, and tests."""
        with self.lock:
            saved, self.stamp = self.stamp, self.stamp if stamp is None else stamp
            try:
                return self._refresh(auto)
            finally:
                self.stamp = saved

    def reconcile_index(self, auto: bool = True, stamp: Optional[bool] = None, *, log_journal: bool = True) -> dict:
        """Independent task 1: walk docs/folders, stamp missing ``_id``, align pairs, claim folders, update ``.files.jsonl``."""
        with self.lock:
            saved, self.stamp = self.stamp, self.stamp if stamp is None else stamp
            try:
                report = self._reconcile_index_locked(auto, log_journal=log_journal)
                self.last_index = report
                self.last = report
                return report
            finally:
                self.stamp = saved

    def _refresh_touched_folders(self, touched_dirs: set[Path]) -> None:
        if not touched_dirs:
            return
        extra = self._extra_exclude()
        for folder in sorted(touched_dirs):
            if folder.is_dir():
                scan = scan_folder(folder, deny=self.deny, stamp=False, extra_exclude=extra, write=True)
                self.folders[folder] = scan.entries
        self._rebuild(self.folders)
        for root in self.roots:
            scoped = {f: e for f, e in self.folders.items() if f == root or f.is_relative_to(root)}
            write_files_index(root, scoped)
            try:
                file_index.sync_from_manifest(root, deny=self.deny)
            except Exception:  # noqa: BLE001 - derived index rebuild must never block reconcile
                pass

    def reconcile_dbase(self) -> dict:
        """Independent task 2: globally check ``.<stem>_dbase_config/`` pairing, duplicates, moves, and legacy orders."""
        from .dbase_config import reconcile_dbase_configs

        with self.dbase_lock:
            started = time.time()
            lock_folders: set[Path] = set()
            for root in self.roots:
                if root.is_dir():
                    lock_folders.update(local_store.overlapping(local_store.project_for(root)))
            trees = [RunLock(folder / "tree.lock") for folder in sorted(lock_folders)]
            acquired: list[RunLock] = []
            try:
                for tree in trees:
                    if not tree.acquire(wait=30):
                        return {
                            "数据库": 0,
                            "动作": [],
                            "冲突": list(self.dbase_pending),
                            "待处理": len(self.dbase_pending),
                            "总待处理": len(self.pending),
                            "版本": self.revision,
                            "忙": True,
                            "耗时毫秒": int((time.time() - started) * 1000),
                            "时间": int(time.time() * 1000),
                        }
                    acquired.append(tree)
                loaded = self.ensure_loaded()
                snapshot = self
                if not loaded:
                    walk = self._walk(write=False, stamp=False)
                    snapshot = Scope(self.roots, deny=self.deny, stamp=False, max_files=self.max_files)
                    snapshot._rebuild(walk["folders"])
                    with self.lock:
                        if not self.folders:
                            self._rebuild(walk["folders"])
                            self.truncated = walk.get("truncated", False)
                db_count = sum(1 for path in snapshot.docs if is_database(path.name))
                dbase_actions, dbase_mismatches = reconcile_dbase_configs(snapshot)
                touched_dirs = {Path(item["数据库"]).parent for item in dbase_actions if isinstance(item.get("数据库"), str)}
                with self.lock:
                    if touched_dirs and self.folders:
                        self._refresh_touched_folders(touched_dirs)
                    self.dbase_pending = dbase_mismatches
                    self.pending = self.index_pending + self.dbase_pending
                    self.revision += len(dbase_actions)
                    report = {
                        "数据库": db_count,
                        "动作": dbase_actions,
                        "冲突": dbase_mismatches,
                        "待处理": len(dbase_mismatches),
                        "总待处理": len(self.pending),
                        "版本": self.revision,
                        "耗时毫秒": int((time.time() - started) * 1000),
                        "时间": int(time.time() * 1000),
                    }
                    self.last_dbase = report
                return report
            finally:
                for tree in reversed(acquired):
                    tree.release()

    def reconcile_trash(self) -> dict:
        """Independent task 3: reconcile ``.trash`` indexes across roots, writing only when changed."""
        from .ops import reconcile_trash_root

        with self.trash_lock:
            started = time.time()
            total_dirs = 0
            changed = False
            for root in self.roots:
                if not root.is_dir():
                    continue
                count, wrote = reconcile_trash_root(root)
                total_dirs += count
                changed = changed or wrote
            report = {
                "回收站": total_dirs,
                "变更": changed,
                "耗时毫秒": int((time.time() - started) * 1000),
                "时间": int(time.time() * 1000),
            }
            self.last_trash = report
            return report

    def _reconcile_index_locked(self, auto: bool, *, log_journal: bool = True) -> dict:
        started = time.time()
        actions: list[dict] = []
        stamped: list[tuple[Path, str]] = []
        walk: dict = {}
        old_docs: dict[str, list[Path]] = {}
        for pass_no in range(MAX_PASSES):
            walk = self._walk()
            self._rebuild(walk["folders"])
            stamped += walk["stamped"]
            old_docs, old_folders = self._old_state(walk["old"])
            if pass_no == 0:
                for doc_id, paths in old_docs.items():
                    if len(paths) == 1:
                        self.known_path.setdefault(doc_id, paths[0])
            done = self._align(old_docs, old_folders, log_journal=log_journal) if auto else []
            actions += done
            if not done:
                break
        claimed = self._claim(log_journal=log_journal) if auto and self.stamp and not walk.get("truncated") else []
        if claimed:
            walk = self._walk()
            self._rebuild(walk["folders"])
            stamped += walk["stamped"]
        self.revision += len(actions) + len(claimed)
        for doc_id, paths in self.by_id.items():
            if len(paths) == 1:
                self.known_path[doc_id] = paths[0]
        self.truncated = walk.get("truncated", False)
        self.index_pending = self._diagnose()
        self.pending = self.index_pending + self.dbase_pending
        if log_journal:
            for path, doc_id in stamped:
                journal.log(self._root_of(path), "补编号", {"路径": str(path), "id": doc_id})
        return {
            "文件夹": len(self.folders), "文档": len(self.docs), "文件": len(self.files),
            "新补编号": [{"路径": str(path), "id": doc_id} for path, doc_id in stamped],
            "待补编号": walk.get("deferred", 0), "自动改名": actions, "自动认领": claimed, "版本": self.revision,
            "待处理": len(self.pending),
            "截断": self.truncated, "耗时毫秒": int((time.time() - started) * 1000), "时间": int(time.time() * 1000),
        }

    def _refresh(self, auto: bool) -> dict:
        started = time.time()
        index_report = self._reconcile_index_locked(auto)
        dbase_actions: list[dict] = []
        dbase_mismatches: list[dict] = []
        if auto and self.stamp and not self.truncated:
            from .dbase_config import reconcile_dbase_configs
            dbase_actions, dbase_mismatches = reconcile_dbase_configs(self)
            self.dbase_pending = dbase_mismatches
            self.revision += len(dbase_actions)
            touched_dirs = {Path(item["数据库"]).parent for item in dbase_actions if isinstance(item.get("数据库"), str)}
            self._refresh_touched_folders(touched_dirs)
        if auto and not self.truncated:
            from .ops import sync_trash_index
            for root in self.roots:
                sync_trash_index(root)
        self.pending = self.index_pending + self.dbase_pending
        self.last_index = index_report
        self.last = {
            **index_report,
            "版本": self.revision,
            "待处理": len(self.pending),
            "耗时毫秒": int((time.time() - started) * 1000),
            "时间": int(time.time() * 1000),
        }
        return self.last

    def _root_of(self, path: Path) -> Path:
        return next((root for root in self.roots if path == root or path.is_relative_to(root)), self.roots[0])

    def _rename(self, source: Path, target: Path, doc_id: str, reason: str, *, log_journal: bool = True) -> dict:
        if os.path.lexists(target) and not (target.exists() and os.path.samefile(source, target)):
            raise DocStoreError("目标位置已经有同名的文件或文件夹。", 409)
        os.rename(source, target)
        action = {"原因": reason, "id": doc_id, "从": str(source), "到": str(target)}
        if log_journal:
            journal.log(self._root_of(target), "同名跟随", action)
        return action

    def _align(self, old_docs: dict[str, list[Path]], old_folders: dict[str, list[Path]], *, log_journal: bool = True) -> list[dict]:
        """Make each document and its same-name folder agree again, following whichever side was changed."""
        actions: list[dict] = []
        self.mismatches = []
        for doc_id, folders in self.owner_folders.items():
            docs = self.by_id.get(doc_id, [])
            if len(docs) != 1 or len(folders) != 1:
                continue
            doc, folder = docs[0], folders[0]
            if folder.parent == doc.parent and folder.name == doc.stem:
                continue
            before_doc, before_folder = old_docs.get(doc_id, []), old_folders.get(doc_id, [])
            doc_moved = len(before_doc) == 1 and before_doc[0] != doc
            folder_moved = len(before_folder) == 1 and before_folder[0] != folder
            try:
                if doc_moved and not folder_moved:
                    actions.append(self._rename(folder, doc.parent / doc.stem, doc_id, "文档动了，文件夹跟随", log_journal=log_journal))
                elif folder_moved and not doc_moved:
                    actions.append(self._rename(doc, folder.parent / (folder.name + doc.suffix), doc_id, "文件夹动了，文档跟随", log_journal=log_journal))
                else:
                    self.mismatches.append({"类型": "名称不一致", "id": doc_id, "文档": str(doc), "文件夹": str(folder),
                                            "原因": "两边都变了或没有历史记录，无法判断以谁为准"})
            except (DocStoreError, OSError) as error:
                self.mismatches.append({"类型": "名称不一致", "id": doc_id, "文档": str(doc), "文件夹": str(folder),
                                        "原因": error.message if isinstance(error, DocStoreError) else (error.strerror or str(error))})
        return actions

    def _claim(self, *, log_journal: bool = True) -> list[dict]:
        """A same-name folder nobody has spoken for belongs to its document: write that down, so they move as one."""
        claimed: list[dict] = []
        for parent, entries in self.folders.items():
            stems: dict[str, list[str]] = defaultdict(list)
            for name, entry in entries.items():
                # .dbase binds to its same-name folder (default data source and manual order).
                if entry["类型"] == DOC:
                    stems[Path(name).stem].append(name)
            for name, entry in entries.items():
                documents = stems.get(name, [])
                if entry["类型"] != FOLDER or entry.get("_id") or len(documents) != 1:
                    continue
                doc_id = entries[documents[0]].get("_id")
                # A shared id, or a document that already has its folder elsewhere, is for the user to sort out.
                if not doc_id or len(self.by_id.get(doc_id, [])) != 1 or self.owner_folders.get(doc_id):
                    continue
                folder = parent / name
                try:
                    if not folder_config.claim(folder, doc_id):
                        continue
                except OSError:
                    continue
                record = {"id": doc_id, "文档": str(parent / documents[0]), "文件夹": str(folder)}
                if log_journal:
                    journal.log(self._root_of(folder), "认领同名文件夹", record)
                claimed.append(record)
        return claimed

    def original_of(self, doc_id: str) -> Optional[Path]:
        """Which of several documents sharing ``doc_id`` was there first, if that can be told."""
        paths = self.by_id.get(doc_id, [])
        known = self.known_path.get(doc_id)
        if known in paths:
            return known
        try:
            born = sorted((getattr(path.stat(), "st_birthtime", path.stat().st_mtime), path) for path in paths)
        except OSError:
            return None
        return born[0][1] if len(born) > 1 and born[1][0] - born[0][0] > 1 else None

    def _diagnose(self) -> list[dict]:
        pending = list(self.mismatches)
        for doc_id, paths in self.by_id.items():
            if len(paths) > 1:
                original = self.original_of(doc_id)
                pending.append({"类型": "重复编号", "id": doc_id, "路径": [str(path) for path in paths],
                                "原件": str(original) if original else None})
        for doc_id, folders in self.owner_folders.items():
            docs = self.by_id.get(doc_id, [])
            if len(folders) > 1 and len(docs) <= 1:
                pending.append({"类型": "重复文件夹", "id": doc_id, "路径": [str(path) for path in folders]})
            elif not docs and not self.truncated:  # a partial scan cannot tell "missing" from "not looked at"
                pending.append({"类型": "孤立文件夹", "id": doc_id, "路径": [str(path) for path in folders]})
        return pending

    # ------------------------------------------------------------------ lookups

    def id_of(self, path: Path) -> Optional[str]:
        entry = self.docs.get(path)
        return entry.get("_id") if entry else None

    def paired_folder(self, doc: Path) -> Optional[Path]:
        doc_id = self.id_of(doc)
        folders = self.owner_folders.get(doc_id, []) if doc_id else []
        return next((folder for folder in folders if folder.parent == doc.parent and folder.name == doc.stem), None) \
            or (folders[0] if len(folders) == 1 else None)

    def paired_doc(self, folder: Path) -> Optional[Path]:
        owner = folder_config.read(folder).owner_id
        docs = self.by_id.get(owner, []) if owner else []
        return docs[0] if len(docs) == 1 else None

    def find(self, *, doc_id: str | None = None, name: str | None = None) -> list[Path]:
        if doc_id:
            hits = list(self.by_id.get(doc_id, []))
            if hits or self.docs:
                return hits
            found: list[Path] = []
            for root in self.roots:
                found.extend(file_index.find_by_id(root, doc_id))
            return found
        if name:
            key = name.lower()
            hits = [path for path in self.docs if path.stem.lower() == key or path.name.lower() == key]
            if hits or self.docs:
                return hits
            found = []
            for root in self.roots:
                found.extend(file_index.find_by_name(root, name))
            return found
        return []

    def resolve_link(self, path: str | None, link_id: str | None, label: str | None, document: Path) -> dict:
        """Where a reference points now. Never reports "断开" just because a target is outside this scope."""
        if path:
            target = norm(document.parent / unquote(path.partition("#")[0]))
            if target.is_file():
                inside = any(target.is_relative_to(root) for root in self.roots)
                target_id = self.id_of(target) if inside else None
                if not inside:
                    return {"状态": UNVERIFIED, "路径": str(target), "id": link_id}
                if link_id is None or target_id == link_id:
                    return {"状态": NORMAL, "路径": str(target), "id": target_id}
        if link_id:
            found = self.by_id.get(link_id, [])
            if len(found) == 1:
                return {"状态": STALE, "路径": str(found[0]), "id": link_id}
            if len(found) > 1:
                return {"状态": AMBIGUOUS, "候选": [str(item) for item in found], "id": link_id}
        if label:
            found = [item for item in self.docs if item.stem.lower() == label.strip().lower()]
            if len(found) == 1:
                return {"状态": STALE, "路径": str(found[0]), "id": self.id_of(found[0]), "依据": "标题"}
            if len(found) > 1:
                return {"状态": AMBIGUOUS, "候选": [str(item) for item in found], "依据": "标题"}
        return {"状态": BROKEN}

    def backlinks(self, path: Path) -> list[Path]:
        """Documents (``.md`` and ``.dbase``) that refer to ``path`` by path or by id."""
        doc_id = self.id_of(path)
        root = self._root_of(path) if any(path == r or path.is_relative_to(r) for r in self.roots) else None
        if root is not None:
            existing_db = file_index.existing_db_path(root)
            if (existing_db is not None and existing_db.is_file()) or (root / FILES_INDEX_NAME).is_file():
                if (existing_db is not None and existing_db.is_file()) or refs_index.ensure_synced(root):
                    return refs_index.backlinks(root, path, doc_id)
        refs: set[Path] = set(self.link_targets.get(path, ()))
        if doc_id:
            refs |= self.id_refs.get(doc_id, set())
        refs.discard(path)
        return sorted(refs)

    def stale_links(self) -> dict:
        """References whose written path no longer points at the document their id names."""
        stale, ambiguous, broken = [], 0, 0
        for document, entry in self.docs.items():
            for link in entry.get("出链", ()):
                if "路径" not in link or not link.get("id"):
                    continue
                state = self.resolve_link(link["路径"], link["id"], None, document)
                if state["状态"] == STALE:
                    stale.append({"文档": str(document), "链接路径": link["路径"], "id": link["id"], "新路径": state["路径"]})
                elif state["状态"] == AMBIGUOUS:
                    ambiguous += 1
                elif state["状态"] == BROKEN:
                    broken += 1
        return {"过期": stale, "有歧义": ambiguous, "断开": broken}

    def outgoing_status(self, document: Path) -> list[dict]:
        """Each local standard Markdown reference written in ``document`` and where it points now.

        Reads from the in-memory index when available, or parses only ``document`` itself when cold (no full walk).
        """
        entry = self.docs.get(document)
        if entry is not None:
            outgoing = entry.get("出链", ())
        elif document.is_file():
            try:
                raw = document.read_bytes()
                if len(raw) > MAX_DOCUMENT_BYTES:
                    return []
                outgoing = doc_links.outgoing(raw.decode("utf-8"), document)
            except (OSError, UnicodeDecodeError):
                return []
        else:
            return []
        result = []
        for link in outgoing:
            if "路径" in link:
                result.append({"写法": link["路径"], "id": link.get("id"), **self.resolve_link(link["路径"], link.get("id"), None, document)})
        return result

    def candidates_for_moves(self, moves: Moves) -> set[Path]:
        """Documents (``.md`` and ``.dbase``) a move may change: inside what moves, or referencing it via ``index.sqlite``."""
        found: set[Path] = set()
        used_sqlite_roots: set[Path] = set()
        for root in self.roots:
            existing_db = file_index.existing_db_path(root)
            if existing_db is not None and existing_db.is_file():
                used_sqlite_roots.add(root)
                found |= refs_index.candidates_for_moves(root, moves)
        sources = [source for source, _ in moves]
        inside = lambda path: any(path == source or path.is_relative_to(source) for source in sources)
        if len(used_sqlite_roots) < len(self.roots):
            moved_ids = {self.id_of(path) for path in self.docs if inside(path) and self.id_of(path)}
            for path in self.docs:
                if inside(path):
                    found.add(path)
            for target, refs in self.link_targets.items():
                if inside(target):
                    found |= refs
            for doc_id in moved_ids:
                found |= self.id_refs.get(doc_id, set())
        else:
            # Always include moved docs directly in case an id or unindexed entry is involved.
            found |= {path for path in self.docs if inside(path)}
        return found

    # -------------------------------------------------------------- folder view

    def children(self, folder: Path, *, fresh: bool = False) -> list[dict]:
        """The folder's contents in the order the user set (``顺序``), the rest by name; a document's
        same-name folder is folded into the document as ``子文档``."""
        if fresh:
            entries = scan_folder(folder, deny=self.deny, stamp=False, write=False).entries
        else:
            entries = self.folders.get(folder)
            if entries is None:
                entries = scan_folder(folder, deny=self.deny, stamp=False, write=False).entries
        known_ids = self.by_id
        stems = {Path(name).stem: entry.get("_id") for name, entry in entries.items() if entry["类型"] == DOC}
        paired_folders = {name for name, entry in entries.items()
                          if entry["类型"] == FOLDER and entry.get("_id") and stems.get(name) == entry["_id"]}
        order = folder_config.read(folder).order
        rank = {key: position for position, key in enumerate(order)}

        def key(entry: dict) -> tuple:
            ident = entry.get("_id") if entry["类型"] == DOC else None
            position = rank.get(ident, rank.get(entry["名"], len(order)))
            return (position, entry["名"].lower())

        result = []
        for entry in sorted((entry for name, entry in entries.items() if name not in paired_folders), key=key):
            item = {"名": entry["名"], "类型": entry["类型"], "路径": str(folder / entry["名"])}
            if entry.get("_id"):
                item["_id"] = entry["_id"]
            if "修改" in entry:
                item["修改"] = entry["修改"]
            if "大小" in entry:
                item["大小"] = entry["大小"]
            if entry["类型"] == DOC:
                item["子文档"] = Path(entry["名"]).stem in paired_folders
                # 数据库的同名文件夹只放手动排序时，不显示成子文档。
                if item["子文档"] and is_database(entry["名"]) and _only_view_order(folder / Path(entry["名"]).stem):
                    item["子文档"], item["仅排序"] = False, True
            elif entry["类型"] == FOLDER and entry.get("_id") and entry["_id"] in known_ids:
                item["绑定文档"] = True
            result.append(item)
        return result

    def children_page(
        self,
        folder: Path,
        *,
        fresh: bool = True,
        offset: Optional[int] = None,
        limit: Optional[int] = None,
        sort: Optional[str] = None,
        mix: Optional[bool] = None,
        nest_doc_folders: bool = True,
        known_signature: Optional[str] = None,
    ) -> dict:
        """Single-folder listing with metadata, optional change-signature shortcut, and optional server-side paging.

        Never triggers a whole-project walk or acquires ``self.lock``.
        """
        cfg = folder_config.read(folder) if folder.is_dir() else folder_config.FolderConfig()
        effective_mix = cfg.mix if mix is None else bool(mix)
        effective_sort = sort if (sort in folder_config.VALID_SORTS) else (cfg.sort or ("custom" if cfg.order else "name_asc"))
        items = self.children(folder, fresh=fresh)
        sig_payload = json.dumps(
            {
                "order": cfg.order,
                "mix": effective_mix,
                "sort": effective_sort,
                "nest": bool(nest_doc_folders),
                "items": [(it["名"], it["类型"], it.get("_id"), it.get("修改"), it.get("大小"), it.get("子文档"), it.get("仅排序"), it.get("绑定文档")) for it in items],
            },
            ensure_ascii=False,
            separators=(",", ":"),
        )
        signature = hashlib.sha1(sig_payload.encode("utf-8")).hexdigest()[:16]
        if known_signature and known_signature == signature and offset is None and limit is None:
            return {
                "unchanged": True,
                "signature": signature,
                "order": cfg.order,
                "mix": cfg.mix,
                "sort": cfg.sort or ("custom" if cfg.order else "name_asc"),
                "total": len(items),
            }
        if offset is None and limit is None:
            return {
                "children": items,
                "order": cfg.order,
                "mix": cfg.mix,
                "sort": cfg.sort or ("custom" if cfg.order else "name_asc"),
                "total": len(items),
                "signature": signature,
            }

        arranged = [it for it in items if not it.get("仅排序") and not it["名"].endswith(ORDER_SUFFIX)]
        if not nest_doc_folders:
            raw_entries = scan_folder(folder, deny=self.deny, stamp=False, write=False).entries if fresh else (self.folders.get(folder) or {})
            arranged = []
            for entry in raw_entries.values():
                if entry["名"].endswith(ORDER_SUFFIX):
                    continue
                if entry["类型"] == FOLDER and _only_view_order(folder / entry["名"]):
                    stem_name = entry["名"]
                    if any(e["类型"] == DOC and is_database(e["名"]) and Path(e["名"]).stem == stem_name for e in raw_entries.values()):
                        continue
                row = {"名": entry["名"], "类型": entry["类型"], "路径": str(folder / entry["名"])}
                if entry.get("_id"):
                    row["_id"] = entry["_id"]
                if "修改" in entry:
                    row["修改"] = entry["修改"]
                if "大小" in entry:
                    row["大小"] = entry["大小"]
                arranged.append(row)

        rank = {key: pos for pos, key in enumerate(cfg.order)}

        def ext_of(it: dict) -> str:
            if it["类型"] == FOLDER:
                return ""
            name = it["名"]
            dot = name.rfind(".")
            return name[dot + 1:].lower() if dot > 0 else ""

        def sort_key(it: dict) -> tuple:
            kind_bucket = 0 if effective_mix else (0 if it["类型"] == FOLDER else 1)
            name_low = it["名"].lower()
            if effective_sort == "custom":
                ident = it.get("_id") if it["类型"] == DOC else None
                pos = rank.get(ident, rank.get(it["名"], len(cfg.order)))
                return (kind_bucket, pos, name_low, it["名"])
            if effective_sort == "name_desc":
                return (kind_bucket, tuple(-ord(ch) for ch in name_low), tuple(-ord(ch) for ch in it["名"]))
            if effective_sort == "mtime_desc":
                mtime = it.get("修改")
                return (kind_bucket, 1 if mtime is None else 0, -(mtime or 0), name_low, it["名"])
            if effective_sort == "mtime_asc":
                mtime = it.get("修改")
                return (kind_bucket, 1 if mtime is None else 0, mtime or 0, name_low, it["名"])
            if effective_sort == "type":
                return (kind_bucket, ext_of(it), name_low, it["名"])
            return (kind_bucket, name_low, it["名"])

        arranged.sort(key=sort_key)
        total = len(arranged)
        safe_offset = max(0, int(offset or 0))
        safe_limit = max(1, min(int(limit or 200), 1000))
        page = arranged[safe_offset:safe_offset + safe_limit]
        next_offset = safe_offset + len(page)
        has_more = next_offset < total
        return {
            "children": page,
            "order": cfg.order,
            "mix": cfg.mix,
            "sort": cfg.sort or ("custom" if cfg.order else "name_asc"),
            "total": total,
            "offset": safe_offset,
            "limit": safe_limit,
            "hasMore": has_more,
            "nextOffset": next_offset if has_more else None,
            "signature": signature,
        }

    def set_order(self, folder: Path, order: list[str] | None = None, *,
                  mix: bool | None = None, sort: str | None = None) -> bool:
        if sort is not None and sort not in folder_config.VALID_SORTS:
            raise DocStoreError("不支持的排序方式。", 400)
        config = folder_config.read(folder)
        changed = False
        if order is not None and config.order != list(order):
            config.order = list(order)
            changed = True
        if order is not None and sort is None and config.sort != "custom":
            config.sort = "custom"
            changed = True
        if mix is not None and config.mix != bool(mix):
            config.mix = bool(mix)
            changed = True
        if sort is not None and config.sort != sort:
            config.sort = sort
            changed = True
        if not changed:
            return False
        folder_config.write(folder, config)
        action = "改顺序" if order is not None else "改排序"
        payload = {"路径": str(folder)}
        if order is not None:
            payload["数量"] = len(order)
        if mix is not None:
            payload["混排"] = bool(mix)
        if sort is not None:
            payload["排序"] = sort
        journal.log(self._root_of(folder), action, payload)
        return True

