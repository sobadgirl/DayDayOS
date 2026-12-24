"""Operations that change files on purpose: sub-document folders, copies, duplicates, link repair, trash.

Each one works on whole document/folder pairs, writes through a temporary file, checks that a document
did not change under it, and leaves a line in the journal. None of them is atomic across files; a copy
interrupted halfway leaves what was copied, and the next reconcile reports what is inconsistent.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import time
from pathlib import Path
from typing import Optional
from urllib.parse import unquote

from . import config as folder_config
from . import dbase_config, frontmatter, journal
from .errors import DocStoreError
from .fsutil import atomic_write
from .ids import new_id
from .links import decode_local_links, find_links, link_target, retarget
from .paths import free, inside
from .rules import (
    CONFIG_NAME,
    INDEX_NAME,
    MAX_DOCUMENT_BYTES,
    ORDER_SUFFIX,
    SKIP_DIRS,
    TRASH_DIR,
    TRASH_INDEX_NAME,
    TRASH_NAME,
    dbase_config_dir,
    dbase_config_name,
    is_database,
    is_dbase_config_dir,
    is_document,
    is_markdown,
    skipped_dir,
    stamp_excluded,
)
from .scope import STALE, Scope, norm


def _read(path: Path) -> tuple[bytes, str]:
    data = path.read_bytes()
    return data, data.decode("utf-8")


def _write_if_unchanged(path: Path, before: bytes, text: str) -> bool:
    if hashlib.sha256(path.read_bytes()).digest() != hashlib.sha256(before).digest():
        return False
    atomic_write(path, text.encode("utf-8"))
    return True


def _markdown_under(root: Path):
    for current, directories, files in os.walk(root, followlinks=False):
        directories[:] = sorted(name for name in directories if not skipped_dir(name))
        for name in sorted(files):
            path = Path(current) / name
            if is_markdown(name) and not path.is_symlink():
                yield path


# --------------------------------------------------------------------- ids and folders

def ensure_id(scope: Scope, doc: Path, *, refresh: bool = True) -> str:
    """The document's ``_id``, written now if it has none (an explicit request needs no waiting)."""
    if not doc.is_file() or not is_document(doc.name):
        raise DocStoreError("只有 Markdown 文档和数据库有编号。", 400)
    data, text = _read(doc)
    existing = frontmatter.read_id(doc.name, text)
    if existing:
        return existing
    if stamp_excluded(doc.name):
        raise DocStoreError("README、AGENTS 这类标准文件不写入编号，不能挂子文档。", 400)
    doc_id = new_id()
    updated = frontmatter.write_id(doc.name, text, doc_id)
    if updated == text:
        raise DocStoreError("这篇文档的属性格式读不懂，编号写不进去，请先在源码里修正。", 400)
    if not _write_if_unchanged(doc, data, updated):
        raise DocStoreError("文档刚被修改，请稍后再试。", 409)
    journal.log(scope._root_of(doc), "补编号", {"路径": str(doc), "id": doc_id})
    if refresh:
        scope.refresh(auto=False)
    return doc_id


def ensure_children_folder(scope: Scope, doc: Path) -> Path:
    """The same-name folder that holds ``doc``'s sub-documents and attachments, created when missing."""
    doc_id = ensure_id(scope, doc)
    folder = doc.parent / doc.stem
    if folder.exists() and not folder.is_dir():
        raise DocStoreError("同名的文件已存在，不能创建子文档文件夹。", 409)
    config = folder_config.read(folder) if folder.exists() else folder_config.FolderConfig()
    if config.owner_id and config.owner_id != doc_id:
        raise DocStoreError("同名文件夹已经属于另一篇文档。", 409)
    folder.mkdir(exist_ok=True)
    config.owner_id, config.declined = doc_id, False
    folder_config.write(folder, config)
    journal.log(scope._root_of(doc), "建子文档文件夹", {"文档": str(doc), "文件夹": str(folder), "id": doc_id})
    scope.refresh(auto=False)
    return folder


def unbind_children_folder(scope: Scope, doc: Path) -> bool:
    """Break the 1:1 binding between ``doc`` and its paired same-name folder (if any)."""
    folder = scope.paired_folder(doc)
    if folder is None:
        return False
    config = folder_config.read(folder)
    config.owner_id, config.declined = None, True
    folder_config.write(folder, config)
    journal.log(scope._root_of(doc), "解除同名绑定", {"文档": str(doc), "文件夹": str(folder)})
    scope.refresh(auto=False)
    return True


# ------------------------------------------------------------------- database row order

MAX_ORDER_IDS = dbase_config.MAX_ORDER_IDS
VIEW_ID = dbase_config.VIEW_ID
_order_name = dbase_config._order_name
read_view_order = dbase_config.read_view_order
write_view_order = dbase_config.write_view_order
_remap_view_order = dbase_config.remap_view_order


def view_ids(scope: Scope, documents: list[Path]) -> dict[str, str]:
    """``path -> _id`` for the records being ordered, stamping any that have none yet."""
    result = {}
    for document in documents:
        try:
            result[str(document)] = ensure_id(scope, document)
        except DocStoreError:
            continue  # README and the like carry no id; they keep their default place
    return result


# ---------------------------------------------------------------------------- copies

def remap_copy(scope: Scope, pairs: list[tuple[Path, Path]]) -> dict:
    """Give a copy its own identity. ``pairs`` are ``(original, copy)`` and the copy already exists on disk.

    New ids replace the copied ones in documents, in each folder's ``属于`` and ``顺序``, and in links that
    point inside the copied set; links to anything outside it are kept (re-spelled if the copy sits elsewhere).
    """
    def counterpart(path: Path) -> Optional[Path]:
        return next((new / path.relative_to(old) for old, new in pairs if path == old or path.is_relative_to(old)), None)

    def origin(path: Path) -> Path:
        return next((old / path.relative_to(new) for old, new in pairs if path == new or path.is_relative_to(new)), path)

    documents: list[Path] = []
    folders: list[Path] = []
    for _, new in pairs:
        if new.is_dir():
            folders.extend(Path(current) for current, directories, _files in os.walk(new, followlinks=False))
            documents.extend(_markdown_under(new))
        elif is_document(new.name):
            documents.append(new)
    # A copied folder may hold database files too (only Markdown is found by walking it above).
    documents += [path for folder in folders for path in sorted(folder.iterdir())
                  if is_database(path.name) and path.is_file() and not path.is_symlink() and path not in documents]
    mapping: dict[str, str] = {}
    location: dict[str, Path] = {}
    texts: dict[Path, tuple[bytes, str]] = {}
    for document in documents:
        try:
            texts[document] = _read(document)
        except (OSError, UnicodeDecodeError):
            continue
        old_id = frontmatter.read_id(document.name, texts[document][1])
        if old_id and not stamp_excluded(document.name):
            mapping[old_id] = new_id()
            location[old_id] = document
    changed = 0
    for folder in folders:
        if is_dbase_config_dir(folder.name):
            meta_owner = dbase_config.read_meta_id(folder)
            if meta_owner in mapping:
                dbase_config.write_meta_id(folder, mapping[meta_owner])
            _remap_view_order(folder, mapping)
            continue
        (folder / INDEX_NAME).unlink(missing_ok=True)
        config = folder_config.read(folder)
        updated = False
        if config.owner_id in mapping:
            config.owner_id, updated = mapping[config.owner_id], True
        order = [mapping.get(item, item) for item in config.order]
        if order != config.order:
            config.order, updated = order, True
        if updated:
            folder_config.write(folder, config)
        _remap_view_order(folder, mapping)
    for document, (data, text) in texts.items():
        old_id = frontmatter.read_id(document.name, text)
        updated_text = frontmatter.write_id(document.name, text, mapping[old_id]) if old_id in mapping else text
        if is_database(document.name):
            updated_text = frontmatter.write_key(document.name, updated_text, dbase_config.CONFIG_KEY, dbase_config_name(document.stem))

        def chooser(link, old_target: Path):
            if not old_target.exists() and not (link.id and link.id in location):
                return None
            internal = counterpart(old_target)
            if link.id in location and internal is None:
                internal = location[link.id]
            if internal is not None:
                return internal, mapping.get(link.id) if link.id else None
            return old_target, None

        updated_text, _ = retarget(updated_text, origin(document), document, chooser)
        if updated_text != text and _write_if_unchanged(document, data, updated_text):
            changed += 1
    journal.log(scope._root_of(pairs[0][1]), "复制", {"从": [str(old) for old, _ in pairs], "到": [str(new) for _, new in pairs],
                                                        "换编号": len(mapping), "改写文档": changed})
    scope.refresh(auto=False)
    return {"换编号": len(mapping), "改写文档": changed}


def _copy_tree(source: Path, target: Path) -> None:
    shutil.copytree(source, target, symlinks=False, ignore=shutil.ignore_patterns(INDEX_NAME))


def copy_pair(scope: Scope, source: Path, target: Path) -> dict:
    """Copy a document with its sub-documents (or a folder with a document), always as a whole."""
    if source == target:
        raise DocStoreError("新位置和原来相同。", 400)
    if target.is_relative_to(source):
        raise DocStoreError("不能把文件夹复制进它自己里面。", 400)
    if source.is_dir():
        doc = scope.paired_doc(source)
        if doc is not None and not doc.is_relative_to(source):
            source, target = doc, target.parent / (target.name + doc.suffix)
    if not source.exists():
        raise DocStoreError("源文件不存在。", 404)
    if not free(target, source):
        raise DocStoreError("目标位置已经有同名的文件或文件夹。", 409)
    pairs = [(source, target)]
    folder = scope.paired_folder(source) if source.is_file() and is_document(source.name) else None
    if folder is not None:
        new_folder = target.parent / target.stem
        if os.path.lexists(new_folder):
            raise DocStoreError("配对的子文档文件夹在目标位置已有同名项目，请先处理。", 409)
        pairs.append((folder, new_folder))
    cfg_src = dbase_config.find_config_for_db(source, scope.roots, scope.id_of(source), deny=scope.deny) if source.is_file() and is_database(source.name) else None
    cfg_dst = target.parent / dbase_config_name(target.stem) if cfg_src is not None else None
    if cfg_src is not None and cfg_dst is not None:
        if os.path.lexists(cfg_dst):
            raise DocStoreError("目标位置已经有同名的数据库配置文件夹，请先处理。", 409)
        pairs.append((cfg_src, cfg_dst))
    target.parent.mkdir(parents=True, exist_ok=True)
    try:
        if source.is_dir():
            _copy_tree(source, target)
        else:
            shutil.copy2(source, target)
        if folder is not None:
            _copy_tree(folder, target.parent / target.stem)
        if cfg_src is not None and cfg_dst is not None:
            _copy_tree(cfg_src, cfg_dst)
    except OSError as exc:
        raise DocStoreError(f"复制失败：{exc.strerror or exc}", 500) from exc
    result = remap_copy(scope, pairs)
    return {"source": str(source), "target": str(target), "companion": str(target.parent / target.stem) if folder is not None else None, **result}


def resolve_duplicate(scope: Scope, doc_id: str, keep: Optional[Path] = None) -> dict:
    """Give every copy of ``doc_id`` but one (the original) its own ids, completing half-copied pairs.

    Without ``keep``, the original is whichever the index remembers; if that cannot be told, nothing is
    changed and the caller must say which document stays.
    """
    scope.refresh(auto=False, stamp=False)
    documents = scope.by_id.get(doc_id, [])
    folders = scope.owner_folders.get(doc_id, [])
    original = keep or scope.original_of(doc_id)
    handled: list[dict] = []
    skipped: list[dict] = []
    if len(documents) > 1:
        if original is None or original not in documents:
            raise DocStoreError("无法判断哪一份是原件，请指定保留哪一份。", 409)
        original_folder = scope.paired_folder(original)
        for copy in [path for path in documents if path != original]:
            own = next((f for f in folders if f.parent == copy.parent and f.name == copy.stem and f != original_folder), None)
            pairs = [(original, copy)]
            if original_folder is not None:
                if own is None:
                    own = copy.parent / copy.stem
                    if os.path.lexists(own):
                        skipped.append({"路径": str(copy), "原因": "配对文件夹的位置已被占用"})
                        continue
                    _copy_tree(original_folder, own)
                pairs.append((original_folder, own))
            remap_copy(scope, pairs)
            handled.append({"路径": str(copy), "补文件夹": original_folder is not None and own is not None})
    elif len(folders) > 1 and documents:
        document = documents[0]
        original_folder = scope.paired_folder(document)
        if original_folder is None:
            raise DocStoreError("无法判断哪个文件夹是原件。", 409)
        for copy_folder in [f for f in folders if f != original_folder]:
            new_doc = copy_folder.parent / (copy_folder.name + document.suffix)
            if os.path.lexists(new_doc):
                skipped.append({"路径": str(copy_folder), "原因": "配对文档的位置已被占用"})
                continue
            shutil.copy2(document, new_doc)
            remap_copy(scope, [(document, new_doc), (original_folder, copy_folder)])
            handled.append({"路径": str(copy_folder), "补文档": str(new_doc)})
    else:
        raise DocStoreError("这个编号没有重复。", 400)
    scope.refresh()
    return {"id": doc_id, "处理": handled, "跳过": skipped}


# ------------------------------------------------------------------------ link repair

def _documents(scope: Scope, only: Optional[list[Path]]) -> list[Path]:
    return sorted(path for path in scope.docs if only is None or path in only)


def fix_stale_links(scope: Scope, only: Optional[list[Path]] = None) -> dict:
    """Re-point references whose path is out of date but whose id still names one document. Needs the user's say-so."""
    scope.refresh(auto=False, stamp=False)
    updated, failed = [], []
    for document in _documents(scope, only):
        try:
            if document.stat().st_size > MAX_DOCUMENT_BYTES:
                continue
            data, text = _read(document)

            def chooser(link, old_target: Path, document=document):
                if not link.id:
                    return None
                state = scope.resolve_link(unquote(link.raw), link.id, None, document)
                return (Path(state["路径"]), None) if state["状态"] == STALE else None

            new_text, changes = retarget(text, document, document, chooser)
            if not changes:
                continue
            if _write_if_unchanged(document, data, new_text):
                updated.append({"path": str(document), "changes": changes})
            else:
                failed.append({"path": str(document), "reason": "内容刚被修改，链接未更新"})
        except (OSError, UnicodeDecodeError) as exc:
            failed.append({"path": str(document), "reason": str(exc)})
    if updated:
        journal.log(scope._root_of(Path(updated[0]["path"])), "更新引用路径", {"文档": [item["path"] for item in updated]})
    scope.refresh(auto=False)
    return {"updated": updated, "failed": failed}


def decode_encoded_links(scope: Scope, only: Optional[list[Path]] = None, dry_run: bool = False) -> dict:
    """Convert percent-encoded local file links to readable UTF-8 (wrapping spaces/parens in ``<...>``)."""
    scope.refresh(auto=False, stamp=False)
    updated, failed = [], []
    for document in _documents(scope, only):
        try:
            if document.stat().st_size > MAX_DOCUMENT_BYTES:
                continue
            data, text = _read(document)
            new_text, changes = decode_local_links(text, document)
            if not changes:
                continue
            if dry_run:
                updated.append({"path": str(document), "changes": changes})
                continue
            if _write_if_unchanged(document, data, new_text):
                updated.append({"path": str(document), "changes": changes})
            else:
                failed.append({"path": str(document), "reason": "内容刚被修改，链接未规范化"})
        except (OSError, UnicodeDecodeError) as exc:
            failed.append({"path": str(document), "reason": str(exc)})
    if updated and not dry_run:
        journal.log(scope._root_of(Path(updated[0]["path"])), "规范化链接编码", {"文档": [item["path"] for item in updated]})
        scope.refresh(auto=False)
    return {"updated": updated, "failed": failed}


def seal_links(scope: Scope, only: Optional[list[Path]] = None) -> dict:
    """Add ``"id:…"`` to plain links that name a document with an id, so they survive renames. Needs the user's say-so."""
    scope.refresh(auto=False, stamp=False)
    updated, failed = [], []
    for document in _documents(scope, only):
        try:
            data, text = _read(document)
            pieces, position, added = [], 0, 0
            for link in find_links(text):
                found = link_target(link.raw, document)
                if link.id or not found:
                    continue
                target = norm(found[0])
                target_id = scope.id_of(target) if target in scope.docs else None
                close = link.end + (1 if link.angled else 0)
                if target_id and text[close:close + 1] == ")":
                    pieces += [text[position:close], f' "id:{target_id}"']
                    position = close
                    added += 1
            if not added:
                continue
            if _write_if_unchanged(document, data, "".join(pieces) + text[position:]):
                updated.append({"path": str(document), "added": added})
            else:
                failed.append({"path": str(document), "reason": "内容刚被修改，未补编号"})
        except (OSError, UnicodeDecodeError) as exc:
            failed.append({"path": str(document), "reason": str(exc)})
    if updated:
        journal.log(scope._root_of(Path(updated[0]["path"])), "补引用编号", {"文档": [item["path"] for item in updated]})
    scope.refresh(auto=False)
    return {"updated": updated, "failed": failed}


# --------------------------------------------------------------------------- trash


def _read_trash_index(trash_dir: Path) -> dict[str, dict]:
    index_file = trash_dir / TRASH_NAME
    if not index_file.is_file():
        return {}
    records: dict[str, dict] = {}
    try:
        for line in index_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line:
                continue
            item = json.loads(line)
            if isinstance(item, dict) and isinstance(item.get("trashName"), str):
                records[item["trashName"]] = item
    except (OSError, ValueError):
        return {}
    return records


def _write_trash_index(trash_dir: Path, records: dict[str, dict]) -> bool:
    index_file = trash_dir / TRASH_NAME
    if not records:
        if not index_file.exists():
            return False
        index_file.unlink(missing_ok=True)
        return True
    ordered = sorted(records.values(), key=lambda item: (-int(item.get("trashedAt") or 0), str(item.get("name") or "").lower()))
    content = "\n".join(json.dumps(item, ensure_ascii=False, separators=(",", ":")) for item in ordered) + "\n"
    try:
        if index_file.read_text(encoding="utf-8") == content:
            return False
    except (OSError, UnicodeDecodeError):
        pass
    atomic_write(index_file, content.encode("utf-8"))
    return True


def _read_root_trash_index(root: Path) -> dict[str, dict] | None:
    index_file = root / TRASH_INDEX_NAME
    if not index_file.is_file():
        return None
    pointers: dict[str, dict] = {}
    try:
        for line in index_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line:
                continue
            item = json.loads(line)
            if isinstance(item, dict) and isinstance(item.get("trashDir"), str):
                pointers[item["trashDir"]] = item
    except (OSError, ValueError):
        return None
    return pointers


def _write_root_trash_index(root: Path, pointers: dict[str, dict]) -> bool:
    index_file = root / TRASH_INDEX_NAME
    if not pointers:
        if not index_file.exists():
            return False
        index_file.unlink(missing_ok=True)
        return True
    ordered = sorted(pointers.values(), key=lambda item: str(item.get("trashDir") or ""))
    content = "\n".join(json.dumps(item, ensure_ascii=False, separators=(",", ":")) for item in ordered) + "\n"
    try:
        if index_file.read_text(encoding="utf-8") == content:
            return False
    except (OSError, UnicodeDecodeError):
        pass
    atomic_write(index_file, content.encode("utf-8"))
    return True


def _update_root_trash_pointer(root: Path, trash_dir: Path, count: int) -> None:
    pointers = _read_root_trash_index(root)
    if pointers is None:
        pointers = {}
    rel_dir = str(trash_dir.relative_to(root))
    if count <= 0:
        pointers.pop(rel_dir, None)
    else:
        pointers[rel_dir] = {
            "trashDir": rel_dir,
            "indexPath": f"{rel_dir}/{TRASH_NAME}",
            "count": count,
            "updatedAt": int(time.time() * 1000),
        }
    _write_root_trash_index(root, pointers)


def _item_binding_ids(item: Path) -> tuple[str | None, str | None]:
    """Read ``docId`` for a document or ``ownerId`` for a bound same-name folder / ``.<stem>_dbase_config``."""
    if item.is_dir() and not item.is_symlink():
        if is_dbase_config_dir(item.name):
            return None, dbase_config.read_meta_id(item)
        return None, folder_config.read(item).owner_id
    if item.is_file() and is_document(item.name):
        try:
            text = item.read_bytes().decode("utf-8")
            return frontmatter.read_id(item.name, text), None
        except (OSError, UnicodeDecodeError):
            return None, None
    return None, None


def _trash_entry(root: Path, trashed_item: Path, original_name: str, trashed_at: int,
                 doc_id: str | None = None, owner_id: str | None = None) -> dict:
    trash_rel = str(trashed_item.relative_to(root))
    parent_dir = trashed_item.parent.parent
    try:
        restore_rel = str((parent_dir / original_name).relative_to(root))
    except ValueError:
        restore_rel = original_name
    entry: dict = {
        "trashPath": trash_rel,
        "trashName": trashed_item.name,
        "name": original_name,
        "relativePath": restore_rel,
        "kind": "folder" if trashed_item.is_dir() else "file",
        "trashedAt": trashed_at,
    }
    if doc_id:
        entry["docId"] = doc_id
    if owner_id:
        entry["ownerId"] = owner_id
    return entry


def record_trashed(root: Path, trashed_item: Path, original_name: str,
                   doc_id: str | None = None, owner_id: str | None = None) -> None:
    """Append or update one item in ``<trashed_item.parent>/.trash.jsonl`` and ``<root>/.trash.index.jsonl``."""
    trash_dir = trashed_item.parent
    records = _read_trash_index(trash_dir)
    if doc_id is None and owner_id is None:
        doc_id, owner_id = _item_binding_ids(trashed_item)
    entry = _trash_entry(root, trashed_item, original_name, int(time.time() * 1000), doc_id, owner_id)
    records[entry["trashName"]] = entry
    _write_trash_index(trash_dir, records)
    _update_root_trash_pointer(root, trash_dir, len(records))


def _iter_trash_dirs(root: Path) -> list[Path]:
    found: list[Path] = []
    for current, dirs, _ in os.walk(root):
        current_path = Path(current)
        if TRASH_DIR in dirs:
            candidate = current_path / TRASH_DIR
            if candidate.is_dir() and not candidate.is_symlink():
                found.append(candidate)
        dirs[:] = [name for name in dirs if not name.startswith(".") and name not in SKIP_DIRS]
    return found


def trash_pair(scope: Scope, path: Path, trash_dir: Optional[Path] = None, force: bool = False,
               only_folder: bool = False) -> dict:
    """Move a document with its sub-document folder (or only the folder when ``only_folder`` is True) to ``.trash``."""
    scope.refresh(auto=False, stamp=False)
    doc = path if path.is_file() else scope.paired_doc(path)
    folder = scope.paired_folder(path) if path.is_file() else path
    if only_folder:
        if folder is None or not folder.exists():
            raise DocStoreError("找不到关联的子文件夹。", 404)
        items = [folder]
    else:
        cfg_dir = dbase_config.find_config_for_db(doc, scope.roots, scope.id_of(doc), deny=scope.deny) if doc is not None and is_database(doc.name) else None
        items = [item for item in (doc, folder, cfg_dir) if item is not None and item.exists()]
    if not items:
        raise DocStoreError("找不到这个文件。", 404)
    inner = {item for item in scope.docs if any(item == it or item.is_relative_to(it) for it in items)}
    referrers = sorted({ref for item in inner for ref in scope.backlinks(item)} - inner)
    if referrers and not force:
        return {"needsConfirm": True, "referrers": [str(ref) for ref in referrers], "items": [str(item) for item in items]}
    dest_dir = trash_dir or (items[0].parent / TRASH_DIR)
    if dest_dir.is_symlink() or (dest_dir.exists() and not dest_dir.is_dir()):
        raise DocStoreError("回收站目录不可用。", 409)
    dest_dir.mkdir(exist_ok=True)
    trashed = []
    root = scope._root_of(items[0])
    for item in items:
        doc_id, owner_id = _item_binding_ids(item)
        target, count = dest_dir / item.name, 1
        while os.path.lexists(target):
            count += 1
            target = dest_dir / (f"{item.stem} {count}{item.suffix}" if item.is_file() else f"{item.name} {count}")
        os.rename(item, target)
        record_trashed(root, target, item.name, doc_id, owner_id)
        trashed.append(str(target))
    journal.log(root, "移入回收站", {"项目": [str(item) for item in items], "引用者": len(referrers)})
    scope.refresh(auto=False)
    return {"needsConfirm": False, "trashed": trashed, "referrers": [str(ref) for ref in referrers]}


def _sync_single_trash_dir(root: Path, trash_dir: Path) -> dict[str, dict]:
    existing = _read_trash_index(trash_dir)
    rebuilt: dict[str, dict] = {}
    for entry in trash_dir.iterdir():
        if entry.name.startswith(".") and not is_dbase_config_dir(entry.name):
            continue
        old = existing.get(entry.name)
        if old and isinstance(old.get("name"), str):
            trashed_at = int(old.get("trashedAt") or 0)
            orig_name = old["name"]
            doc_id = old.get("docId")
            owner_id = old.get("ownerId")
        else:
            try:
                trashed_at = int(entry.stat().st_mtime * 1000)
            except OSError:
                trashed_at = 0
            orig_name = entry.name
            doc_id = owner_id = None
        if doc_id is None and owner_id is None:
            doc_id, owner_id = _item_binding_ids(entry)
        rebuilt[entry.name] = _trash_entry(root, entry, orig_name, trashed_at, doc_id, owner_id)
    if rebuilt != existing:
        _write_trash_index(trash_dir, rebuilt)
    if not rebuilt:
        _cleanup_empty_trash(trash_dir)
    return rebuilt


def _collapse_paired_trash(records: dict[str, dict]) -> list[dict]:
    """Fold a bound same-name folder into its paired document entry when both are in the same ``.trash``."""
    docs_by_id = {entry["docId"]: name for name, entry in records.items() if entry.get("kind") == "file" and entry.get("docId")}
    paired_folders = {name for name, entry in records.items() if entry.get("kind") == "folder" and entry.get("ownerId") in docs_by_id}
    folder_owners = {entry["ownerId"] for name, entry in records.items() if name in paired_folders}
    visible: list[dict] = []
    for name, entry in records.items():
        if name in paired_folders:
            continue
        item = dict(entry)
        if item.get("kind") == "file" and item.get("docId") in folder_owners:
            item["hasCompanion"] = True
        visible.append(item)
    return visible


def sync_trash_index(root: Path) -> dict[str, dict]:
    """Scan all ``.trash`` directories under ``root`` and update ``<root>/.trash.index.jsonl`` only when changed."""
    existing_pointers = _read_root_trash_index(root) or {}
    pointers: dict[str, dict] = {}
    now_ms = int(time.time() * 1000)
    for trash_dir in _iter_trash_dirs(root):
        rebuilt = _sync_single_trash_dir(root, trash_dir)
        if rebuilt:
            rel_dir = str(trash_dir.relative_to(root))
            index_path = f"{rel_dir}/{TRASH_NAME}"
            count = len(rebuilt)
            prev = existing_pointers.get(rel_dir)
            if (isinstance(prev, dict) and prev.get("indexPath") == index_path
                    and prev.get("count") == count and isinstance(prev.get("updatedAt"), int)):
                updated_at = prev["updatedAt"]
            else:
                updated_at = now_ms
            pointers[rel_dir] = {"trashDir": rel_dir, "indexPath": index_path, "count": count, "updatedAt": updated_at}
    _write_root_trash_index(root, pointers)
    return pointers


def reconcile_trash_root(root: Path) -> tuple[int, bool]:
    """Sync one project root's trash indexes; returns ``(trash_dir_count, wrote_root_index)``."""
    existing_pointers = _read_root_trash_index(root) or {}
    pointers: dict[str, dict] = {}
    now_ms = int(time.time() * 1000)
    for trash_dir in _iter_trash_dirs(root):
        rebuilt = _sync_single_trash_dir(root, trash_dir)
        if rebuilt:
            rel_dir = str(trash_dir.relative_to(root))
            index_path = f"{rel_dir}/{TRASH_NAME}"
            count = len(rebuilt)
            prev = existing_pointers.get(rel_dir)
            if (isinstance(prev, dict) and prev.get("indexPath") == index_path
                    and prev.get("count") == count and isinstance(prev.get("updatedAt"), int)):
                updated_at = prev["updatedAt"]
            else:
                updated_at = now_ms
            pointers[rel_dir] = {"trashDir": rel_dir, "indexPath": index_path, "count": count, "updatedAt": updated_at}
    wrote = _write_root_trash_index(root, pointers)
    return len(pointers), wrote


def list_trash(root: Path, _unused_trash_dir: Optional[Path] = None) -> list[dict]:
    """Read ``<root>/.trash.index.jsonl`` to locate each ``.trash/.trash.jsonl`` without a full tree walk when valid."""
    pointers = _read_root_trash_index(root)
    if pointers is None:
        pointers = sync_trash_index(root)
    all_items: list[dict] = []
    stale = False
    for rel_dir in list(pointers):
        trash_dir = root / rel_dir
        if not trash_dir.is_dir() or trash_dir.is_symlink():
            stale = True
            break
        rebuilt = _sync_single_trash_dir(root, trash_dir)
        if not rebuilt:
            stale = True
            break
        all_items.extend(_collapse_paired_trash(rebuilt))
    if stale:
        sync_trash_index(root)
        all_items = []
        for trash_dir in _iter_trash_dirs(root):
            all_items.extend(_collapse_paired_trash(_sync_single_trash_dir(root, trash_dir)))
    return sorted(all_items, key=lambda item: (-int(item["trashedAt"]), str(item["name"]).lower()))


def _match_trash_file(items: list[dict], target_rel: str, doc_id: str | None) -> dict | None:
    files = [item for item in items if item.get("kind") == "file"]
    files.sort(key=lambda item: (-int(item.get("trashedAt") or 0), str(item.get("name") or "").lower()))
    for item in files:
        if item.get("relativePath") == target_rel:
            return dict(item)
    if doc_id:
        for item in files:
            if item.get("docId") == doc_id:
                return dict(item)
    return None


def find_in_trash(root: Path, path: Path, doc_id: str | None = None) -> dict | None:
    """Find a missing file inside ``root``'s ``.trash`` directories without a full tree walk when indexed."""
    try:
        target_rel = str(path.relative_to(root))
    except ValueError:
        return None
    clean_id = doc_id.strip() if isinstance(doc_id, str) and doc_id.strip() else None
    local_trash = path.parent / TRASH_DIR
    if local_trash.is_dir() and not local_trash.is_symlink():
        rebuilt = _sync_single_trash_dir(root, local_trash)
        if rebuilt:
            rel_dir = str(local_trash.relative_to(root))
            pointers = _read_root_trash_index(root)
            prev = (pointers or {}).get(rel_dir)
            if not isinstance(prev, dict) or prev.get("count") != len(rebuilt):
                _update_root_trash_pointer(root, local_trash, len(rebuilt))
            match = _match_trash_file(_collapse_paired_trash(rebuilt), target_rel, clean_id)
            if match is not None:
                return match
    return _match_trash_file(list_trash(root), target_rel, clean_id)


def _resolve_trash_item(root: Path, trash_path: str) -> Path:
    if not trash_path:
        raise DocStoreError("回收站项目路径无效。", 400)
    candidate = (root / trash_path).resolve() if not Path(trash_path).is_absolute() else Path(trash_path)
    if not inside(candidate, [root]) or candidate.parent.name != TRASH_DIR or candidate.name.startswith("."):
        raise DocStoreError("回收站项目路径无效。", 400)
    if not os.path.lexists(candidate):
        raise DocStoreError("回收站里找不到这一项。", 404)
    return candidate


def _cleanup_empty_trash(trash_dir: Path) -> None:
    try:
        if trash_dir.is_dir() and not any(trash_dir.iterdir()):
            trash_dir.rmdir()
    except OSError:
        pass


def _paired_trash_items(trash_dir: Path, source: Path, records: dict[str, dict]) -> list[Path]:
    """Return ``source`` together with any bound companion in the same ``trash_dir``."""
    meta = records.get(source.name) or {}
    binding_id = meta.get("docId") or meta.get("ownerId")
    if not binding_id:
        doc_id, owner_id = _item_binding_ids(source)
        binding_id = doc_id or owner_id
    if not binding_id:
        return [source]
    paired = [source]
    for name, entry in records.items():
        if name == source.name:
            continue
        if entry.get("docId") == binding_id or entry.get("ownerId") == binding_id:
            candidate = trash_dir / name
            if os.path.lexists(candidate):
                paired.append(candidate)
    return paired


def restore_trash(scope: Scope, root: Path, trash_path: str) -> dict:
    """Restore an item (and its bound companion if present) from its directory's ``.trash``."""
    source = _resolve_trash_item(root, trash_path)
    trash_dir = source.parent
    records = _read_trash_index(trash_dir)
    items = _paired_trash_items(trash_dir, source, records)
    plan: list[tuple[Path, Path]] = []
    for item in items:
        meta = records.get(item.name)
        orig_name = meta["name"] if meta and isinstance(meta.get("name"), str) else item.name
        target = trash_dir.parent / orig_name
        if os.path.lexists(target):
            raise DocStoreError(f"原位置已存在同名项目（{target.name}），无法直接恢复。", 409)
        plan.append((item, target))
    for item, target in plan:
        os.rename(item, target)
        records.pop(item.name, None)
    _write_trash_index(trash_dir, records)
    _update_root_trash_pointer(root, trash_dir, len(records))
    _cleanup_empty_trash(trash_dir)
    journal.log(root, "从回收站恢复", {"目标": [str(target) for _, target in plan], "回收路径": trash_path})
    scope.refresh(auto=False)
    return {"restored": str(plan[0][1]), "items": [str(target) for _, target in plan]}


def delete_trash(root: Path, trash_path: str | None = None) -> dict:
    """Permanently delete one item with its bound companion (or all ``.trash`` contents under ``root``)."""
    deleted: list[str] = []
    if trash_path is not None:
        source = _resolve_trash_item(root, trash_path)
        trash_dir = source.parent
        records = _read_trash_index(trash_dir)
        for target in _paired_trash_items(trash_dir, source, records):
            rel = str(target.relative_to(root))
            if target.is_dir() and not target.is_symlink():
                shutil.rmtree(target)
            else:
                target.unlink(missing_ok=True)
            records.pop(target.name, None)
            deleted.append(rel)
        _write_trash_index(trash_dir, records)
        _update_root_trash_pointer(root, trash_dir, len(records))
        _cleanup_empty_trash(trash_dir)
    else:
        for trash_dir in _iter_trash_dirs(root):
            records = _read_trash_index(trash_dir)
            for entry in list(trash_dir.iterdir()):
                if entry.name.startswith(".") and not is_dbase_config_dir(entry.name):
                    continue
                rel = str(entry.relative_to(root))
                if entry.is_dir() and not entry.is_symlink():
                    shutil.rmtree(entry)
                else:
                    entry.unlink(missing_ok=True)
                records.pop(entry.name, None)
                deleted.append(rel)
            _write_trash_index(trash_dir, records)
            _cleanup_empty_trash(trash_dir)
        _write_root_trash_index(root, {})
    if deleted:
        journal.log(root, "彻底删除回收站内容", {"数量": len(deleted)})
    return {"deleted": deleted}

