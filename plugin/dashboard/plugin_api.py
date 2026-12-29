"""DayDayOS backend routes, mounted by Hermes at ``/api/plugins/daydayos/``.

Documents: ids, same-name sub-document folders, per-folder indexes, links, and move / copy / trash of a document
together with its folder. The logic lives in ``doc_store/`` next to this file (it also runs from the command line,
see ``doc_store/cli.py``); these routes only resolve the project, keep every path inside it and map refusals to
HTTP errors. Also: list a project's file metadata for ``.dbase`` views, and editor asset upload. The allowed area is
read from the owning profile's native project record: the client names a project, never a root directory.

``owner`` travels in the body, not ``?profile=``: Hermes only lets the launch profile's copy of a
user plugin answer, while a project may belong to any profile.
"""

from __future__ import annotations

import asyncio
import base64
import binascii
import hashlib
import importlib.util
import json
import os
import sys
from datetime import datetime
from pathlib import Path
from typing import Any, Optional


from fastapi import APIRouter, HTTPException, Query, Request, Response
from pydantic import BaseModel


def _load_doc_store():
    """Import the sibling ``doc_store`` package by path: Hermes loads this file on its own, not as part of a package."""
    name = "daydayos_doc_store"
    if name in sys.modules:
        return sys.modules[name]
    package = Path(__file__).resolve().parent / "doc_store"
    spec = importlib.util.spec_from_file_location(name, package / "__init__.py", submodule_search_locations=[str(package)])
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    try:
        spec.loader.exec_module(module)
    except BaseException:
        sys.modules.pop(name, None)
        raise
    return module


def _load_module(name: str, filename: str):
    if name in sys.modules:
        return sys.modules[name]
    target = Path(__file__).resolve().parent / filename
    spec = importlib.util.spec_from_file_location(name, target)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    try:
        spec.loader.exec_module(module)
    except BaseException:
        sys.modules.pop(name, None)
        raise
    return module


def _load_hub_client():
    return _load_module("daydayos_hub_client", "hub_client.py")


store = _load_doc_store()
hub_client = _load_hub_client()
sessions_api = _load_module("daydayos_sessions_api", "sessions_api.py")
references_api = _load_module("daydayos_references_api", "references_api.py")
links, moves, ops, paths, service, journal, folder_config, dbase_config, query_index, refs_index = (
    store.links, store.moves, store.ops, store.paths, store.service, store.journal, store.config, store.dbase_config,
    store.query_index, store.refs_index,
)
fsutil = store.fsutil
DocStoreError = store.DocStoreError

router = APIRouter()
PLUGIN_NAME = "daydayos"
PLUGIN_VERSION = "0.4.0"

MARKDOWN_SUFFIXES = store.rules.MARKDOWN_SUFFIXES
IMAGE_SUFFIXES = {".avif", ".bmp", ".gif", ".jpeg", ".jpg", ".png", ".svg", ".webp"}
MAX_IMAGE_BYTES = 25 * 1024 * 1024
MAX_ASSET_BYTES = 16 * 1024 * 1024



class MoveRequest(BaseModel):
    owner: str
    source: str
    target: str


class ApplyRequest(MoveRequest):
    token: str


def _notify_changed(
    roots: list[Path],
    action: str,
    path: Path,
    old: Optional[Path] = None,
    *,
    source: str = "api",
    actor: Optional[str] = None,
) -> None:
    """Record a write event and trigger the background file index without blocking or failing the request."""
    if os.environ.get("DAYDAYOS_BACKGROUND") == "off" or not roots:
        return
    try:
        root = next((item for item in roots if path == item or path.is_relative_to(item)), roots[0])
        store.tasks.emit(root, action, path, old, source=source, actor=actor)
        store.tasks.trigger(root, source="event", stamp=True)
    except Exception as error:  # noqa: BLE001 - the file is already written; the next full check catches up
        try:
            store.runlog.failure("接口改动没有通知后台", error)
        except Exception:  # noqa: BLE001
            pass


def _guard(call, *args, **kwargs):
    """Run a ``doc_store`` call, turning its refusals into the HTTP error the client shows."""
    try:
        return call(*args, **kwargs)
    except DocStoreError as error:
        raise HTTPException(error.status, error.message) from error


def _hub_guard(call, *args, **kwargs):
    try:
        return call(*args, **kwargs)
    except hub_client.HubClientError as error:
        raise HTTPException(error.status, error.message) from error


# --- Native Hermes lookups ----------------------------------------------------

def project_folders(owner: str, project_id: str) -> list[str]:
    """The folders of one native project of profile ``owner``."""
    from hermes_cli import profiles, projects_db

    if not profiles.profile_exists(owner):
        raise HTTPException(404, "找不到这个 BOT。")
    profile_name = profiles.normalize_profile_name(owner)
    home = profiles.get_profile_dir(profile_name)
    if callable(getattr(projects_db, "shared_projects_root", None)):
        database = projects_db.projects_db_path(home)
        if not database.is_file() and not (home / "projects.db").is_file():
            raise HTTPException(404, "找不到这个项目。")
        with projects_db.connect_closing(database, profile=profile_name) as conn:
            project = projects_db.get_project(conn, project_id, profile=profile_name)
    else:
        database = home / "projects.db"
        if not database.is_file():
            raise HTTPException(404, "找不到这个项目。")
        with projects_db.connect_closing(database) as conn:
            project = projects_db.get_project(conn, project_id)
    if project is None or project.id != project_id or project.archived:
        raise HTTPException(404, "找不到这个项目。")
    folders = [folder.path for folder in project.folders] or [project.primary_path]
    return [folder for folder in folders if folder]


def is_sensitive(path: Path) -> bool:
    """Hermes' own read denylist. Renaming a credential file would otherwise make it readable."""
    from hermes_cli.web_routers.files import _is_sensitive_path

    return _is_sensitive_path(path)


def remote_files(owner: str, path: str) -> bool:
    """Whether the profile's workspace lives on another machine (SSH backend)."""
    try:
        from hermes_cli.web_routers.files import _remote_fs_backend
    except ImportError:
        return False
    return _remote_fs_backend(path, owner) is not None


# --- Path rules ----------------------------------------------------------------

_roots, _inside = paths.roots_of, paths.inside


def _resolve(raw: str, roots: list[Path], action: str = "移动", allow_root: bool = False) -> Path:
    return _guard(paths.resolve, raw, roots, action, allow_root)


def _context(project_id: str, owner: str, sample: str = ""):
    """``(scope, roots)`` for a project's folders on this machine."""
    folders = project_folders(owner, project_id)
    if sample and remote_files(owner, sample):
        raise HTTPException(400, "这个 BOT 的文件在远程机器上，暂不支持这个操作。")
    roots = _roots(folders)
    if not roots:
        raise HTTPException(404, "项目目录在这台机器上不存在。")
    return service.scope_for(roots, deny=is_sensitive), roots


# --- Saving a text file --------------------------------------------------------

class WriteTextRequest(BaseModel):
    path: str
    content: str
    owner: Optional[str] = None
    session_id: Optional[str] = None


@router.post("/files/write-text")
async def write_text(body: WriteTextRequest) -> dict:
    """Hermes' text write, keeping the file's creation date and tags.

    Hermes replaces the file with a new one. Its own route still does the writing, so every guard it has
    (sensitive files, size, remote backends, sessions) applies unchanged. 501 tells the client to use the
    native route because this Hermes no longer offers these names.
    """
    try:
        from hermes_cli.web_routers.files import FsWriteText, fs_write_text
    except ImportError as error:
        raise HTTPException(501, "这个版本的 Hermes 不支持。") from error
    payload = FsWriteText(path=body.path, content=body.content, session_id=body.session_id)
    existing = None
    # Windows has no creation date to put back, and resolving a UNC path there before Hermes' checks is unsafe.
    if os.name == "posix" and not await asyncio.to_thread(remote_files, body.owner, body.path):
        target = os.path.realpath(os.path.expanduser(body.path))
        existing = Path(target) if os.path.isfile(target) else None
    with fsutil.keeping_metadata(existing) as restore:
        result = await fs_write_text(payload, profile=body.owner)
        # Only when Hermes wrote the very file that was looked at (not, say, a sandbox copy).
        if existing and os.path.realpath(result["path"]) == str(existing):
            restore(existing)
    return result


# --- Move / rename a document with its folder ----------------------------------

def _checked(project_id: str, body: MoveRequest):
    folders = project_folders(body.owner, project_id)
    if remote_files(body.owner, body.source):
        raise HTTPException(400, "这个 BOT 的文件在远程机器上，暂不支持移动。")
    roots = _roots(folders)
    if not roots:
        raise HTTPException(404, "项目目录在这台机器上不存在。")
    scope = service.scope_for(roots, deny=is_sensitive)
    return scope, _guard(moves.check_moves, body.source, body.target, folders, scope, is_sensitive)


# Plain ``def``: FastAPI runs these in its thread pool, so a large scan never blocks Hermes.
@router.post("/projects/{project_id}/move/preview")
def preview_move(project_id: str, body: MoveRequest) -> dict:
    scope, planned = _checked(project_id, body)
    return _guard(moves.plan_moves, scope, planned)


@router.post("/projects/{project_id}/move")
def move(project_id: str, body: ApplyRequest) -> dict:
    scope, planned = _checked(project_id, body)
    result = _guard(moves.apply_moves, scope, planned, body.token)
    _notify_changed(scope.roots, "移动", planned[0][1], planned[0][0])
    return result


# --- Vault scan for .dbase views ------------------------------------------------
# Returns every file's metadata; filtering, formulas and sorting happen in the client.

MAX_SCAN_FILES = 20_000


class ScanRequest(BaseModel):
    owner: str
    path: str  # the .dbase file
    knownSignature: Optional[str] = None


class DbaseQueryRequest(BaseModel):
    owner: str
    path: str
    view: Optional[str] = None
    filters: Optional[Any] = None
    sort: Optional[Any] = None
    groupBy: Optional[Any] = None
    offset: int = 0
    limit: int = 100
    search: Optional[str] = None
    includeAggregates: bool = True
    refresh: bool = False


class DbaseFormulaPreviewRequest(BaseModel):
    owner: str
    path: str
    formula: str
    samplePath: Optional[str] = None


class DbaseFormulaEvalColumnRequest(BaseModel):
    owner: str
    path: str
    field: str
    formula: str
    paths: Optional[list[str]] = None
    extraComputed: Optional[dict[str, dict[str, Any]]] = None


def vault_root(base: Path, roots: list[Path]) -> Path:
    """The project root folder containing ``base`` (no legacy ``.obsidian`` lookup)."""
    root = _inside(base, roots)
    if root is None:
        raise HTTPException(403, "只能查询当前项目目录里的文件。")
    return root


def _indexed(folder: Path):
    """``(path, index entry, stat_result | None)`` of every file and folder below ``folder``: files first, then sub-folders.

    Read only: a document unchanged since it was indexed is not opened again, a changed or new one is read
    but not saved, so a query writes no id or index and cannot get in the way of the watcher's renames.
    """
    scanned = store.index.scan_folder(folder, deny=is_sensitive, stamp=False, write=False, read_owners=False)
    entries = scanned.entries
    for name, entry in entries.items():
        if entry["类型"] != store.index.FOLDER:
            yield folder / name, entry, scanned.stats.get(name)
    for name, entry in entries.items():
        if entry["类型"] == store.index.FOLDER:
            child = folder / name
            yield child, entry, None
            yield from _indexed(child)


def scan_vault(root: Path, home: Optional[Path] = None) -> dict:
    """The files a database queries, taken from the document index.

    Past ``MAX_SCAN_FILES`` notes are kept before other files, and the database's own folder ``home`` first.
    """
    raw = list(_indexed(root))
    folders = sorted(path.relative_to(root).as_posix() for path, entry, _ in raw if entry["类型"] == store.index.FOLDER)
    found = [(path, entry, info) for path, entry, info in raw if entry["类型"] != store.index.FOLDER]
    truncated = len(found) > MAX_SCAN_FILES
    if truncated:
        own = home or root
        ranked = sorted((path for path, _, _ in found),
                        key=lambda path: (path.suffix.lower() not in MARKDOWN_SUFFIXES, not path.is_relative_to(own)))
        kept = set(ranked[:MAX_SCAN_FILES])
        found = [item for item in found if item[0] in kept]
    files, unread = [], 0
    for path, entry, info in found:
        if info is None:
            try:
                info = path.stat()
            except OSError:
                continue
        item = {"path": path.relative_to(root).as_posix(), "size": info.st_size,
                "ctime": int(getattr(info, "st_birthtime", info.st_ctime) * 1000),
                "mtime": int(info.st_mtime * 1000)}
        suffix = path.suffix.lower()
        if suffix in MARKDOWN_SUFFIXES:
            if "头" in entry:
                item.update(frontmatter=entry["头"], tags=[f"#{tag}" for tag in entry.get("标签", ())],
                            links=entry.get("链接", []), embeds=entry.get("嵌入", []))
            else:  # too large or not UTF-8: listed without properties
                unread += 1
        elif suffix == ".dbase" and entry.get("_id"):
            item["id"] = entry["_id"]
        files.append(item)
    return {"root": str(root), "files": files, "folders": folders, "truncated": truncated, "unread": unread}


def _format_scan_file(root: Path, path: Path, entry: dict, info: os.stat_result) -> tuple[dict, int]:
    """Serialize one indexed file entry for ``.dbase`` scan responses."""
    item = {
        "path": path.relative_to(root).as_posix(),
        "size": info.st_size,
        "ctime": int(getattr(info, "st_birthtime", info.st_ctime) * 1000),
        "mtime": int(info.st_mtime * 1000),
    }
    unread = 0
    suffix = path.suffix.lower()
    if suffix in MARKDOWN_SUFFIXES:
        if "头" in entry:
            item.update(
                frontmatter=entry["头"],
                tags=[f"#{tag}" for tag in entry.get("标签", ())],
                links=entry.get("链接", []),
                embeds=entry.get("嵌入", []),
            )
        else:
            unread = 1
    elif suffix == ".dbase" and entry.get("_id"):
        item["id"] = entry["_id"]
    return item, unread


def _add_ancestors(rel_folder: str, target: set[str]) -> None:
    if not rel_folder:
        return
    parts = rel_folder.split("/")
    for idx in range(1, len(parts) + 1):
        target.add("/".join(parts[:idx]))


def scan_dbase_scoped(
    root: Path,
    db_path: Path,
    scope=None,
    known_signature: Optional[str] = None,
) -> dict:
    """Scan ONLY the folders and referenced ``.dbase`` files needed by ``db_path``."""
    root_real = Path(os.path.realpath(root))
    db_real = Path(os.path.realpath(db_path))
    resolved = query_index.resolve_dbase_folders(root_real, db_real, scope=scope, deny=is_sensitive)
    scoped_rel_folders: list[str] = resolved["folders"]
    ref_dbases: list[Path] = resolved["referencedDbases"]

    found_by_rel: dict[str, tuple[Path, dict, os.stat_result | None]] = {}
    folder_set: set[str] = set()
    for rel in scoped_rel_folders:
        _add_ancestors(rel, folder_set)
        folder = root_real / rel if rel else root_real
        scanned = store.index.scan_folder(folder, deny=is_sensitive, stamp=False, write=False, read_owners=False)
        for name, entry in scanned.entries.items():
            if entry["类型"] == store.index.FOLDER:
                child_rel = name if not rel else f"{rel}/{name}"
                _add_ancestors(child_rel, folder_set)
                continue
            rel_path = name if not rel else f"{rel}/{name}"
            found_by_rel[rel_path] = (folder / name, entry, scanned.stats.get(name))

    # Always include the database itself and every referenced .dbase (without scanning unrelated siblings).
    must_include_files = [db_real, *ref_dbases]
    for fpath in must_include_files:
        if not fpath.is_file() or fpath.is_symlink() or not fpath.is_relative_to(root_real) or is_sensitive(fpath):
            continue
        parent_rel = "" if fpath.parent == root_real else fpath.parent.relative_to(root_real).as_posix()
        _add_ancestors(parent_rel, folder_set)
        rel_path = fpath.relative_to(root_real).as_posix()
        if rel_path in found_by_rel:
            continue
        try:
            info = fpath.stat(follow_symlinks=False)
        except OSError:
            continue
        old = store.index.read_index(fpath.parent)
        entry = store.index._document_entry(
            fpath, info, old.get(fpath.name), stamp=False, extra=frozenset(), now=0.0, result=store.index.FolderScan()
        )
        found_by_rel[rel_path] = (fpath, entry, info)

    found = list(found_by_rel.values())
    folders = sorted(folder_set)
    truncated = len(found) > MAX_SCAN_FILES
    if truncated:
        own = db_real.parent
        ranked = sorted(
            found,
            key=lambda item: (item[0].suffix.lower() not in MARKDOWN_SUFFIXES, not item[0].is_relative_to(own), item[0]),
        )
        found = ranked[:MAX_SCAN_FILES]
        found.sort(key=lambda item: item[0].relative_to(root_real).as_posix())

    files, unread = [], 0
    sig_files: list[tuple[str, int, int, str]] = []
    for path, entry, info in sorted(found, key=lambda item: item[0].relative_to(root_real).as_posix()):
        if info is None:
            try:
                info = path.stat()
            except OSError:
                continue
        item, is_unread = _format_scan_file(root_real, path, entry, info)
        unread += is_unread
        files.append(item)
        sig_files.append((item["path"], item["mtime"], item["size"], item.get("id") or ""))

    sig_payload = json.dumps({"folders": folders, "files": sig_files}, ensure_ascii=False, separators=(",", ":"))
    signature = hashlib.sha1(sig_payload.encode("utf-8")).hexdigest()[:16]
    if known_signature and known_signature == signature:
        return {"unchanged": True, "signature": signature, "root": str(root_real), "mode": "scoped"}
    return {
        "root": str(root_real),
        "files": files,
        "folders": folders,
        "truncated": truncated,
        "unread": unread,
        "signature": signature,
        "mode": "scoped",
        "scopedFolders": scoped_rel_folders,
    }


@router.post("/projects/{project_id}/scan")
def scan(project_id: str, body: ScanRequest) -> dict:
    folders = project_folders(body.owner, project_id)
    if remote_files(body.owner, body.path):
        raise HTTPException(400, "这个 BOT 的文件在远程机器上，暂不支持数据库视图。")
    if not body.path or "\0" in body.path or not os.path.isabs(body.path):
        raise HTTPException(400, "路径无效。")
    roots = _roots(folders)
    if not roots:
        raise HTTPException(404, "项目目录在这台机器上不存在。")
    base = Path(os.path.realpath(body.path))
    root = vault_root(base, roots)
    scope = service.scope_for(roots, deny=is_sensitive)
    return scan_dbase_scoped(root, base, scope=scope, known_signature=body.knownSignature)


@router.post("/projects/{project_id}/dbase/query")
def dbase_query(project_id: str, body: DbaseQueryRequest) -> dict:
    folders = project_folders(body.owner, project_id)
    if remote_files(body.owner, body.path):
        raise HTTPException(400, "这个 BOT 的文件在远程机器上，暂不支持数据库查询。")
    if not body.path or "\0" in body.path or not os.path.isabs(body.path):
        raise HTTPException(400, "路径无效。")
    roots = _roots(folders)
    if not roots:
        raise HTTPException(404, "项目目录在这台机器上不存在。")
    base = Path(os.path.realpath(body.path))
    root = vault_root(base, roots)
    if is_sensitive(base):
        raise HTTPException(403, "受保护的凭据文件不能查询。")
    scope = service.scope_for(roots, deny=is_sensitive)
    return query_index.query_dbase(
        root,
        scope,
        base,
        view=body.view,
        filters=body.filters,
        sort=body.sort,
        group_by=body.groupBy,
        offset=body.offset,
        limit=body.limit,
        search=body.search,
        include_aggregates=body.includeAggregates,
        refresh=body.refresh,
        deny=is_sensitive,
    )


@router.post("/projects/{project_id}/dbase/formula/preview")
def dbase_formula_preview(project_id: str, body: DbaseFormulaPreviewRequest) -> dict:
    folders = project_folders(body.owner, project_id)
    if remote_files(body.owner, body.path):
        raise HTTPException(400, "这个 BOT 的文件在远程机器上，暂不支持公式预览。")
    if not body.path or "\0" in body.path or not os.path.isabs(body.path):
        raise HTTPException(400, "路径无效。")
    roots = _roots(folders)
    if not roots:
        raise HTTPException(404, "项目目录在这台机器上不存在。")
    base = Path(os.path.realpath(body.path))
    root = vault_root(base, roots)
    if is_sensitive(base):
        raise HTTPException(403, "受保护的凭据文件不能预览。")
    scope = service.scope_for(roots, deny=is_sensitive)
    return query_index.preview_formula(
        root,
        scope,
        base,
        body.formula,
        sample_path=body.samplePath,
        deny=is_sensitive,
    )


@router.post("/projects/{project_id}/dbase/formula/eval-column")
def dbase_formula_eval_column(project_id: str, body: DbaseFormulaEvalColumnRequest) -> dict:
    folders = project_folders(body.owner, project_id)
    if remote_files(body.owner, body.path):
        raise HTTPException(400, "这个 BOT 的文件在远程机器上，暂不支持单列公式计算。")
    if not body.path or "\0" in body.path or not os.path.isabs(body.path):
        raise HTTPException(400, "路径无效。")
    roots = _roots(folders)
    if not roots:
        raise HTTPException(404, "项目目录在这台机器上不存在。")
    base = Path(os.path.realpath(body.path))
    root = vault_root(base, roots)
    if is_sensitive(base):
        raise HTTPException(403, "受保护的凭据文件不能计算。")
    scope = service.scope_for(roots, deny=is_sensitive)
    return query_index.eval_formula_column(
        root,
        scope,
        base,
        body.field,
        body.formula,
        paths=body.paths,
        extra_computed=body.extraComputed,
        deny=is_sensitive,
    )


class TrashRequest(BaseModel):
    owner: str
    path: str


def trash_target(path: Path, _roots: list[Path]) -> Path:
    """Where ``path`` goes: ``.trash`` in its own directory, never over an existing file."""
    if not path.is_file() or path.is_symlink():
        raise HTTPException(404, "找不到这个文件。")
    if is_sensitive(path):
        raise HTTPException(403, "受保护的凭据文件不能删除。")
    trash = path.parent / ".trash"
    if trash.is_symlink() or (trash.exists() and not trash.is_dir()):
        raise HTTPException(409, "回收站目录不可用。")
    target, index = trash / path.name, 1
    while os.path.lexists(target):
        index += 1
        target = trash / f"{path.stem} {index}{path.suffix}"
    return target


@router.post("/projects/{project_id}/mkdir")
def mkdir(project_id: str, body: TrashRequest) -> dict:
    folders = project_folders(body.owner, project_id)
    if remote_files(body.owner, body.path):
        raise HTTPException(400, "这个 BOT 的文件在远程机器上，暂不支持新建文件夹。")
    roots = _roots(folders)
    if not roots:
        raise HTTPException(404, "项目目录在这台机器上不存在。")
    target = _resolve(body.path, roots)
    if os.path.lexists(target):
        raise HTTPException(409, "同名文件或文件夹已经存在。")
    if not target.parent.is_dir():
        raise HTTPException(400, "父目录不存在。")
    try:
        target.mkdir(exist_ok=False)
    except OSError as exc:
        raise HTTPException(500, f"新建文件夹失败：{exc.strerror or exc}") from exc
    _notify_changed(roots, "新建", target)
    return {"created": str(target)}


@router.post("/projects/{project_id}/trash")
def trash(project_id: str, body: TrashRequest) -> dict:
    folders = project_folders(body.owner, project_id)
    if remote_files(body.owner, body.path):
        raise HTTPException(400, "这个 BOT 的文件在远程机器上，暂不支持删除。")
    roots = _roots(folders)
    path = _resolve(body.path, roots)
    target = trash_target(path, roots)
    try:
        target.parent.mkdir(exist_ok=True)
        os.rename(path, target)
        ops.record_trashed(vault_root(path, roots), target, path.name)
    except OSError as exc:
        raise HTTPException(500, f"删除失败：{exc.strerror or exc}") from exc
    _notify_changed(roots, "删除", path)
    return {"trashed": str(target)}


# --- Documents: ids, sub-document folders, indexes, links ------------------------

class OwnerRequest(BaseModel):
    owner: str


class PathRequest(OwnerRequest):
    path: str


class FindRequest(OwnerRequest):
    id: Optional[str] = None
    name: Optional[str] = None


class ResolveRequest(OwnerRequest):
    document: str
    path: Optional[str] = None
    id: Optional[str] = None
    label: Optional[str] = None


class FolderRequest(OwnerRequest):
    folder: str
    offset: Optional[int] = None
    limit: Optional[int] = None
    sort: Optional[str] = None
    mix: Optional[bool] = None
    nestDocFolders: bool = True
    knownSignature: Optional[str] = None


class OrderRequest(FolderRequest):
    order: Optional[list[str]] = None
    mix: Optional[bool] = None
    sort: Optional[str] = None


class DocumentRequest(OwnerRequest):
    document: str


class ViewOrderRequest(OwnerRequest):
    database: str
    view: str
    records: list[str] = []  # documents whose ids the caller needs


class ViewOrderSave(OwnerRequest):
    database: str
    view: str
    groups: list[dict]


class CopyRequest(OwnerRequest):
    source: str
    target: str


class DuplicateRequest(OwnerRequest):
    id: str
    keep: Optional[str] = None


class LinksFixRequest(OwnerRequest):
    documents: Optional[list[str]] = None


class TrashPairRequest(PathRequest):
    force: bool = False
    onlyFolder: bool = False


class MakeLinkRequest(OwnerRequest):
    source: str
    target: str
    label: Optional[str] = None


class JournalRequest(OwnerRequest):
    limit: int = 50


class DocSearchRequest(OwnerRequest):
    query: str = ""
    limit: int = 30
    offset: int = 0
    kind: Optional[str] = None
    category: Optional[str] = None
    content: bool = True
    semantic: bool = False
    fromPath: Optional[str] = None


class DocContentTargetRequest(OwnerRequest):
    path: Optional[str] = None
    id: Optional[str] = None


class DocContentPatchRequest(DocContentTargetRequest):
    expectedVersion: Optional[str] = None
    ops: list[dict]
    actor: str = "agent"


class DocContentSetPropRequest(DocContentTargetRequest):
    expectedVersion: Optional[str] = None
    key: str
    value: object = None
    delete: bool = False
    actor: str = "agent"


class DbaseRequest(OwnerRequest):
    database: str


class DbaseTemplateRequest(DbaseRequest):
    name: str


class DbaseTemplateSaveRequest(DbaseTemplateRequest):
    content: str
    createOnly: bool = False


class DbaseTemplateCopyRequest(DbaseTemplateRequest):
    source: str
    overwrite: bool = True


class DbaseTemplateRenameRequest(DbaseTemplateRequest):
    newName: str


class DbaseTemplateScheduleRequest(DbaseTemplateRequest):
    repeat: Optional[str] = None
    last: Optional[str] = None
    clearRepeat: bool = False


class DbaseTemplateMigrateRequest(DbaseRequest):
    templates: list[dict]


def _scoped(project_id: str, owner: str, *raw: str, allow_root: bool = False):
    """``(scope, roots, resolved paths)`` for the paths a request names, each required to be inside the project.

    ``allow_root`` lets a folder request name the project's top folder (listing and ordering only).
    """
    scope, roots = _context(project_id, owner, raw[0] if raw else "")
    return scope, roots, [_resolve(item, roots, "操作", allow_root) if item else None for item in raw]


@router.post("/projects/{project_id}/docs/status")
def docs_status(project_id: str, body: OwnerRequest) -> dict:
    """Read-only snapshot from existing caches, ``index.sqlite`` and ``logs.sqlite`` (never scans disk)."""
    scope, roots = _context(project_id, body.owner)
    scope.ensure_loaded()
    index_state = store.tasks.status(roots[0]) if roots else None
    report = {
        **(scope.last_index or {}),
        "待处理": len(scope.pending),
        "版本": scope.revision,
    }
    return {
        "report": report,
        "pending": scope.pending,
        "links": {key: (len(value) if isinstance(value, list) else value)
                  for key, value in scope.stale_links().items()},
        "refs": [{k: v for k, v in refs_index.stats(root).items() if k != "dbPath"} for root in roots],
        "index": index_state,
        "watch": service.state(roots),
    }


@router.post("/projects/{project_id}/docs/watch")
def docs_watch(project_id: str, body: OwnerRequest) -> dict:
    """Backward-compatible client-triggered single-flight ``index`` reconcile (NO Python timer loop)."""
    _, roots = _context(project_id, body.owner)
    return service.watch(roots, deny=is_sensitive)


@router.post("/projects/{project_id}/docs/reconcile/index")
def docs_reconcile_index(project_id: str, body: OwnerRequest) -> dict:
    """Client-triggered, OS-locked, detached-process file index task."""
    _, roots = _context(project_id, body.owner)
    return service.trigger(roots, "index", deny=is_sensitive)


@router.post("/projects/{project_id}/docs/reconcile/stop")
def docs_reconcile_stop(project_id: str, body: OwnerRequest) -> dict:
    """Stop the background file index after its current item and keep it stopped until resumed."""
    _, roots = _context(project_id, body.owner)
    return service.stop(roots)


@router.post("/projects/{project_id}/docs/reconcile/resume")
def docs_reconcile_resume(project_id: str, body: OwnerRequest) -> dict:
    """Clear the stopped flag and resume the background file index."""
    _, roots = _context(project_id, body.owner)
    return service.resume(roots)


@router.post("/projects/{project_id}/docs/reconcile/history")
def docs_reconcile_history(project_id: str, body: JournalRequest) -> dict:
    """Read background run history, changes and events from ``logs.sqlite``."""
    _, roots = _context(project_id, body.owner)
    return service.history(roots, max(1, min(body.limit, 500)))


@router.post("/projects/{project_id}/docs/search")
def docs_search(project_id: str, body: DocSearchRequest) -> dict:
    """Search filenames and (for 2+ chars) tokenized body text from ``index.sqlite`` without scanning disk."""
    _, roots = _context(project_id, body.owner)
    if not roots:
        return {"items": [], "contentSearched": False, "indexReady": False}
    return store.search.search_content(
        roots[0],
        body.query,
        limit=max(1, min(body.limit, 100)),
        offset=max(0, int(body.offset or 0)),
        kind=body.kind if body.kind in {"file", "folder", "doc"} else None,
        category=body.category,
        include_content=body.content,
        include_semantic=body.semantic,
        from_path=body.fromPath,
        deny=is_sensitive,
    )


@router.post("/projects/{project_id}/docs/touch")
def docs_touch(project_id: str, body: PathRequest) -> dict:
    """Record ``last_accessed`` in ``index.sqlite`` without bumping ``change_seq``."""
    _, roots = _context(project_id, body.owner)
    if not roots or not body.path.strip():
        return {"updated": False}
    raw = body.path.strip().replace("\\", "/")
    root = roots[0]
    root_real = Path(os.path.realpath(root))
    target = Path(raw) if raw.startswith("/") else (root_real / raw.lstrip("/"))
    try:
        resolved = Path(os.path.realpath(target))
    except OSError:
        return {"updated": False}
    if not resolved.is_relative_to(root_real) or resolved == root_real or is_sensitive(resolved):
        return {"updated": False}
    rel = resolved.relative_to(root_real).as_posix()
    updated = store.file_index.touch_file_access(root_real, rel)
    return {"updated": updated}


@router.post("/projects/{project_id}/docs/vector/status")
def docs_vector_status(project_id: str, body: OwnerRequest) -> dict:
    """Read semantic vector task state and ``vectors.sqlite`` statistics without starting work."""
    _, roots = _context(project_id, body.owner)
    return service.vector_status(roots)


@router.post("/projects/{project_id}/docs/vector/start")
def docs_vector_start(project_id: str, body: OwnerRequest) -> dict:
    """Start detached multimodal vector indexing in the vector runtime Python."""
    _, roots = _context(project_id, body.owner)
    return service.vector_trigger(roots)


@router.post("/projects/{project_id}/docs/vector/stop")
def docs_vector_stop(project_id: str, body: OwnerRequest) -> dict:
    """Stop vector indexing after the current file/chunk and remember the stopped state."""
    _, roots = _context(project_id, body.owner)
    return service.vector_stop(roots)


@router.post("/projects/{project_id}/docs/vector/resume")
def docs_vector_resume(project_id: str, body: OwnerRequest) -> dict:
    """Clear the stopped flag and resume vector indexing."""
    _, roots = _context(project_id, body.owner)
    return service.vector_resume(roots)


@router.post("/projects/{project_id}/docs/vector/retry-failed")
def docs_vector_retry_failed(project_id: str, body: OwnerRequest) -> dict:
    """Clear permanent chunk failures and resume vector indexing."""
    _, roots = _context(project_id, body.owner)
    return service.vector_retry_failed(roots)


class DocSettingsSaveRequest(OwnerRequest):
    section: str
    target: str = "local"
    patch: dict = {}


class DocSettingsResetRequest(OwnerRequest):
    section: str


@router.post("/projects/{project_id}/docs/settings/get")
def docs_settings_get(project_id: str, body: OwnerRequest) -> dict:
    """Read merged index/vector settings (defaults <- .daydayos/config.yaml <- ~/.daydayos/db/<id>/settings.json)."""
    _, roots = _context(project_id, body.owner)
    if not roots:
        raise HTTPException(400, "项目没有根目录。")
    return store.settings.load_settings(roots[0])


@router.post("/projects/{project_id}/docs/settings/save")
def docs_settings_save(project_id: str, body: DocSettingsSaveRequest) -> dict:
    """Save settings either locally (``~/.daydayos``) or as project defaults (``.daydayos/config.yaml``)."""
    if body.section not in ("index", "vector"):
        raise HTTPException(400, "无效的设置分组。")
    if body.target not in ("local", "project"):
        raise HTTPException(400, "无效的保存范围。")
    _, roots = _context(project_id, body.owner)
    if not roots:
        raise HTTPException(400, "项目没有根目录。")
    return store.settings.save_settings(roots[0], body.section, body.patch, target=body.target)


@router.post("/projects/{project_id}/docs/settings/reset")
def docs_settings_reset(project_id: str, body: DocSettingsResetRequest) -> dict:
    """Delete per-computer override for ``section`` so project/built-in defaults apply again."""
    if body.section not in ("index", "vector"):
        raise HTTPException(400, "无效的设置分组。")
    _, roots = _context(project_id, body.owner)
    if not roots:
        raise HTTPException(400, "项目没有根目录。")
    return store.settings.reset_local(roots[0], body.section)


@router.post("/projects/{project_id}/docs/reconcile/dbase")
def docs_reconcile_dbase(project_id: str, body: OwnerRequest) -> dict:
    """Client-triggered, idempotent, single-flight ``.<stem>_dbase_config/`` global reconcile."""
    _, roots = _context(project_id, body.owner)
    return service.trigger(roots, "dbase", deny=is_sensitive)


@router.post("/projects/{project_id}/docs/reconcile/trash")
def docs_reconcile_trash(project_id: str, body: OwnerRequest) -> dict:
    """Client-triggered, idempotent, single-flight ``.trash`` index reconcile."""
    _, roots = _context(project_id, body.owner)
    return service.trigger(roots, "trash", deny=is_sensitive)


@router.post("/projects/{project_id}/docs/reconcile/status")
def docs_reconcile_status(project_id: str, body: OwnerRequest) -> dict:
    """Read current state of all three independent reconcile tasks without starting any scan."""
    _, roots = _context(project_id, body.owner)
    return service.reconcile_status(roots)


@router.post("/projects/{project_id}/docs/find")
def docs_find(project_id: str, body: FindRequest) -> dict:
    scope, _ = _context(project_id, body.owner)
    scope.ensure_loaded()
    return {"documents": [{"path": str(path), "id": scope.id_of(path)} for path in scope.find(doc_id=body.id, name=body.name)]}


@router.post("/projects/{project_id}/docs/backlinks")
def docs_backlinks(project_id: str, body: PathRequest) -> dict:
    scope, _, (path,) = _scoped(project_id, body.owner, body.path)
    scope.ensure_loaded()
    return {"documents": [str(item) for item in scope.backlinks(path)]}


@router.post("/projects/{project_id}/docs/outgoing")
def docs_outgoing(project_id: str, body: PathRequest) -> dict:
    """References written in one document and where each points now (path or id)."""
    scope, _, (path,) = _scoped(project_id, body.owner, body.path)
    scope.ensure_loaded()
    return {"links": scope.outgoing_status(path)}


@router.post("/projects/{project_id}/docs/resolve")
def docs_resolve(project_id: str, body: ResolveRequest) -> dict:
    """Resolve a link purely from existing caches / ``index.sqlite`` (never triggers a full scan)."""
    scope, _, (document,) = _scoped(project_id, body.owner, body.document)
    scope.ensure_loaded()
    return scope.resolve_link(body.path, body.id, body.label, document)


@router.post("/projects/{project_id}/docs/link")
def docs_link(project_id: str, body: MakeLinkRequest) -> dict:
    scope, roots, (source, target) = _scoped(project_id, body.owner, body.source, body.target)
    scope.ensure_loaded()
    target_id = scope.id_of(target)
    if target_id is None and target.is_file():
        try:  # a reference is an explicit request: give the target its id now instead of waiting for the next round
            target_id = ops.ensure_id(scope, target, refresh=False)
            if target_id:
                _notify_changed(roots, "修改", target)
        except DocStoreError:
            target_id = None  # README and the like carry no id; the link is then a plain one
    return {"markdown": links.make_link(body.label or target.name, source, target, target_id)}


@router.post("/projects/{project_id}/docs/children")
def docs_children(project_id: str, body: FolderRequest) -> dict:
    scope, _, (folder,) = _scoped(project_id, body.owner, body.folder, allow_root=True)
    return scope.children_page(
        folder,
        fresh=True,
        offset=body.offset,
        limit=body.limit,
        sort=body.sort,
        mix=body.mix,
        nest_doc_folders=body.nestDocFolders,
        known_signature=body.knownSignature,
    )


@router.post("/projects/{project_id}/docs/order")
def docs_order(project_id: str, body: OrderRequest) -> dict:
    scope, _, (folder,) = _scoped(project_id, body.owner, body.folder, allow_root=True)
    if not folder.is_dir():
        raise HTTPException(404, "找不到这个文件夹。")
    return {"changed": _guard(scope.set_order, folder, body.order, mix=body.mix, sort=body.sort)}


@router.post("/projects/{project_id}/docs/view-order")
def docs_view_order(project_id: str, body: ViewOrderRequest) -> dict:
    """The manual order of one database view, plus the ids of the records asked about."""
    scope, roots, (database,) = _scoped(project_id, body.owner, body.database)
    records = [_resolve(item, roots, "操作") for item in body.records]
    if records:
        scope.ensure_loaded()
    ids = _guard(ops.view_ids, scope, records) if records else {}
    return {"groups": _guard(ops.read_view_order, database, body.view), "ids": ids}


@router.post("/projects/{project_id}/docs/view-order/save")
def docs_view_order_save(project_id: str, body: ViewOrderSave) -> dict:
    scope, _, (database,) = _scoped(project_id, body.owner, body.database)
    scope.ensure_loaded()
    _guard(ops.write_view_order, scope, database, body.view, body.groups)
    return {"ok": True}


@router.post("/projects/{project_id}/docs/subfolder")
def docs_subfolder(project_id: str, body: DocumentRequest) -> dict:
    scope, roots, (document,) = _scoped(project_id, body.owner, body.document)
    folder = _guard(ops.ensure_children_folder, scope, document)
    _notify_changed(roots, "新建", folder)
    return {"folder": str(folder)}


@router.post("/projects/{project_id}/docs/unbind")
def docs_unbind(project_id: str, body: DocumentRequest) -> dict:
    scope, roots, (document,) = _scoped(project_id, body.owner, body.document)
    unbound = _guard(ops.unbind_children_folder, scope, document)
    if unbound:
        _notify_changed(roots, "修改", document)
    return {"unbound": unbound}


@router.post("/projects/{project_id}/docs/dbase/ensure")
def docs_dbase_ensure(project_id: str, body: DbaseRequest) -> dict:
    scope, roots, (database,) = _scoped(project_id, body.owner, body.database)
    result = _guard(dbase_config.ensure_config_dir, scope, database, refresh_after=False, scan_all=False)
    if result.get("action") != "ok":
        _notify_changed(roots, "修改", database)
    return result


@router.post("/projects/{project_id}/docs/dbase/templates")
def docs_dbase_templates(project_id: str, body: DbaseRequest) -> dict:
    _, _, (database,) = _scoped(project_id, body.owner, body.database)
    return _guard(dbase_config.list_templates, database)


@router.post("/projects/{project_id}/docs/dbase/templates/read")
def docs_dbase_template_read(project_id: str, body: DbaseTemplateRequest) -> dict:
    _, _, (database,) = _scoped(project_id, body.owner, body.database)
    return _guard(dbase_config.read_template, database, body.name)


@router.post("/projects/{project_id}/docs/dbase/templates/save")
def docs_dbase_template_save(project_id: str, body: DbaseTemplateSaveRequest) -> dict:
    scope, _, (database,) = _scoped(project_id, body.owner, body.database)
    scope.ensure_loaded()
    return _guard(dbase_config.write_template, scope, database, body.name, body.content, create_only=body.createOnly)


@router.post("/projects/{project_id}/docs/dbase/templates/copy")
def docs_dbase_template_copy(project_id: str, body: DbaseTemplateCopyRequest) -> dict:
    scope, _, (database, source) = _scoped(project_id, body.owner, body.database, body.source)
    if is_sensitive(source):
        raise HTTPException(403, "受保护的凭据文件不能复制。")
    scope.ensure_loaded()
    return _guard(dbase_config.copy_doc_to_template, scope, database, source, body.name, overwrite=body.overwrite)


@router.post("/projects/{project_id}/docs/dbase/templates/rename")
def docs_dbase_template_rename(project_id: str, body: DbaseTemplateRenameRequest) -> dict:
    scope, _, (database,) = _scoped(project_id, body.owner, body.database)
    scope.ensure_loaded()
    return _guard(dbase_config.rename_template, scope, database, body.name, body.newName)


@router.post("/projects/{project_id}/docs/dbase/templates/delete")
def docs_dbase_template_delete(project_id: str, body: DbaseTemplateRequest) -> dict:
    scope, _, (database,) = _scoped(project_id, body.owner, body.database)
    scope.ensure_loaded()
    return _guard(dbase_config.delete_template, scope, database, body.name)


@router.post("/projects/{project_id}/docs/dbase/templates/schedule")
def docs_dbase_template_schedule(project_id: str, body: DbaseTemplateScheduleRequest) -> dict:
    scope, _, (database,) = _scoped(project_id, body.owner, body.database)
    scope.ensure_loaded()
    return _guard(
        dbase_config.update_template_schedule,
        scope,
        database,
        body.name,
        repeat=body.repeat,
        last=body.last,
        clear_repeat=body.clearRepeat,
    )


@router.post("/projects/{project_id}/docs/dbase/templates/migrate")
def docs_dbase_template_migrate(project_id: str, body: DbaseTemplateMigrateRequest) -> dict:
    scope, _, (database,) = _scoped(project_id, body.owner, body.database)
    scope.ensure_loaded()
    return _guard(dbase_config.migrate_legacy_templates, scope, database, body.templates)


@router.post("/projects/{project_id}/docs/copy")
def docs_copy(project_id: str, body: CopyRequest) -> dict:
    scope, roots, (source, target) = _scoped(project_id, body.owner, body.source, body.target)
    if is_sensitive(source):
        raise HTTPException(403, "受保护的凭据文件不能复制。")
    scope.ensure_loaded()
    result = _guard(ops.copy_pair, scope, source, target)
    _notify_changed(roots, "新建", Path(result.get("target") or target))
    return result


@router.post("/projects/{project_id}/docs/duplicates/resolve")
def docs_resolve_duplicate(project_id: str, body: DuplicateRequest) -> dict:
    scope, roots, (keep,) = _scoped(project_id, body.owner, body.keep or "")
    result = _guard(ops.resolve_duplicate, scope, body.id, keep)
    _notify_changed(roots, "批量修改", roots[0])
    return result


@router.post("/projects/{project_id}/docs/links/stale")
def docs_stale_links(project_id: str, body: OwnerRequest) -> dict:
    scope, _ = _context(project_id, body.owner)
    scope.ensure_loaded()
    return scope.stale_links()


def _only(roots: list[Path], documents: Optional[list[str]]) -> Optional[list[Path]]:
    return None if documents is None else [_resolve(item, roots, "操作") for item in documents]


@router.post("/projects/{project_id}/docs/links/fix")
def docs_fix_links(project_id: str, body: LinksFixRequest) -> dict:
    scope, roots = _context(project_id, body.owner)
    result = _guard(ops.fix_stale_links, scope, _only(roots, body.documents))
    if result.get("updated"):
        _notify_changed(roots, "批量修改", roots[0])
    return result


@router.post("/projects/{project_id}/docs/links/seal")
def docs_seal_links(project_id: str, body: LinksFixRequest) -> dict:
    scope, roots = _context(project_id, body.owner)
    result = _guard(ops.seal_links, scope, _only(roots, body.documents))
    if result.get("updated"):
        _notify_changed(roots, "批量修改", roots[0])
    return result


@router.post("/projects/{project_id}/docs/trash")
def docs_trash(project_id: str, body: TrashPairRequest) -> dict:
    scope, roots, (path,) = _scoped(project_id, body.owner, body.path)
    if is_sensitive(path):
        raise HTTPException(403, "受保护的凭据文件不能删除。")
    result = _guard(ops.trash_pair, scope, path, None, body.force, body.onlyFolder)
    if not result.get("needsConfirm"):
        _notify_changed(roots, "删除", path)
    return result


class TrashListRequest(BaseModel):
    owner: str


class TrashFindRequest(BaseModel):
    owner: str
    path: str
    docId: Optional[str] = None


class TrashItemRequest(BaseModel):
    owner: str
    trashPath: str


class TrashDeleteRequest(BaseModel):
    owner: str
    trashPath: Optional[str] = None


def _trash_root_for(roots: list[Path], trash_path: Optional[str]) -> Path:
    if not trash_path or Path(trash_path).is_absolute():
        return roots[0]
    for root in roots:
        candidate = (root / trash_path).resolve()
        if paths.inside(candidate, [root]) and candidate.parent.name == ops.TRASH_DIR and os.path.lexists(candidate):
            return root
    return roots[0]


@router.post("/projects/{project_id}/docs/trash/list")
def docs_trash_list(project_id: str, body: TrashListRequest) -> dict:
    _, roots = _context(project_id, body.owner)
    return {"items": ops.list_trash(roots[0])}


@router.post("/projects/{project_id}/docs/trash/find")
def docs_trash_find(project_id: str, body: TrashFindRequest) -> dict:
    scope, _, (path,) = _scoped(project_id, body.owner, body.path)
    root = scope._root_of(path)
    return {"item": ops.find_in_trash(root, path, body.docId)}


@router.post("/projects/{project_id}/docs/trash/restore")
def docs_trash_restore(project_id: str, body: TrashItemRequest) -> dict:
    scope, roots = _context(project_id, body.owner)
    result = _guard(ops.restore_trash, scope, _trash_root_for(roots, body.trashPath), body.trashPath)
    if result.get("restored"):
        _notify_changed(roots, "新建", Path(result["restored"]))
    return result


@router.post("/projects/{project_id}/docs/trash/delete")
def docs_trash_delete(project_id: str, body: TrashDeleteRequest) -> dict:
    _, roots = _context(project_id, body.owner)
    return _guard(ops.delete_trash, _trash_root_for(roots, body.trashPath), body.trashPath)


@router.post("/projects/{project_id}/docs/journal")
def docs_journal(project_id: str, body: JournalRequest) -> dict:
    _, roots = _context(project_id, body.owner)
    return {"records": journal.read(roots[0], max(1, min(body.limit, 500)))}


@router.post("/projects/{project_id}/docs/content/read")
def docs_content_read(project_id: str, body: DocContentTargetRequest) -> dict:
    scope, _ = _context(project_id, body.owner)
    return _guard(store.content.read_doc, scope, path=body.path, doc_id=body.id)


@router.post("/projects/{project_id}/docs/content/patch")
def docs_content_patch(project_id: str, body: DocContentPatchRequest) -> dict:
    scope, roots = _context(project_id, body.owner)
    result = _guard(
        store.content.patch_doc,
        scope,
        path=body.path,
        doc_id=body.id,
        expected_version=body.expectedVersion,
        ops=body.ops,
        actor=body.actor,
    )
    if result.get("path"):
        _notify_changed(roots, "修改", Path(result["path"]), actor=body.actor)
    return result


@router.post("/projects/{project_id}/docs/content/set-prop")
def docs_content_set_prop(project_id: str, body: DocContentSetPropRequest) -> dict:
    scope, roots = _context(project_id, body.owner)
    result = _guard(
        store.content.set_prop,
        scope,
        path=body.path,
        doc_id=body.id,
        expected_version=body.expectedVersion,
        key=body.key,
        value=body.value,
        delete=body.delete,
        actor=body.actor,
    )
    if result.get("path"):
        _notify_changed(roots, "修改", Path(result["path"]), actor=body.actor)
    return result


# --- Editor asset upload ------------------------------------------------------

class AssetUploadRequest(BaseModel):
    owner: str
    document_path: str
    filename: str
    content_base64: str


def _document_birthtime_stamp(doc: Path) -> str:
    """Document creation timestamp formatted as ``YYYYMMDDHHmmss.SSS``."""
    stat = os.stat(doc)
    ns = getattr(stat, "st_birthtime_ns", None)
    if ns is None:
        birthtime = getattr(stat, "st_birthtime", None)
        ns = int(round(birthtime * 1_000_000_000)) if birthtime is not None else getattr(stat, "st_ctime_ns", int(round(stat.st_ctime * 1_000_000_000)))
    sec, rem_ns = divmod(int(ns), 1_000_000_000)
    ms = rem_ns // 1_000_000
    dt = datetime.fromtimestamp(sec)
    return f"{dt:%Y%m%d%H%M%S}.{ms:03d}"


def _sanitize_asset_filename(raw: str) -> str:
    cleaned = raw.replace("\\", "/").split("/")[-1].replace("\0", "").strip()
    if not cleaned or cleaned in {".", ".."}:
        return "attachment"
    return cleaned


def _decode_asset_payload(raw: str, is_image: bool) -> bytes:
    encoded = raw.strip()
    if encoded.startswith("data:") and "," in encoded:
        encoded = encoded.split(",", 1)[1]
    try:
        payload = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(400, "附件内容编码无效。") from exc
    if not payload:
        raise HTTPException(400, "不能上传空文件。")
    limit = MAX_IMAGE_BYTES if is_image else MAX_ASSET_BYTES
    if len(payload) > limit:
        raise HTTPException(413, f"文件超过大小限制（最大 {limit // (1024 * 1024)} MB）。")
    return payload


def _ensure_asset_dir(assets_root: Path, stamp: str) -> Path:
    if assets_root.is_symlink() or (assets_root.exists() and not assets_root.is_dir()):
        raise HTTPException(409, "资源目录 .assets 不可用。")
    assets_root.mkdir(exist_ok=True)
    candidate = assets_root / stamp
    if candidate.is_dir() and not candidate.is_symlink():
        return candidate
    if not os.path.lexists(candidate):
        try:
            candidate.mkdir(exist_ok=False)
            return candidate
        except FileExistsError:
            if candidate.is_dir() and not candidate.is_symlink():
                return candidate
    for index in range(1, 1000):
        numbered = assets_root / f"{stamp}-{index:02d}"
        if numbered.is_dir() and not numbered.is_symlink():
            return numbered
        try:
            numbered.mkdir(exist_ok=False)
            return numbered
        except FileExistsError:
            continue
    raise HTTPException(409, "无法创建不冲突的资源目录。")


def _write_unique_asset(directory: Path, filename: str, payload: bytes) -> Path:
    """Create a file atomically via O_CREAT|O_EXCL, appending ``-01`` on collision."""
    parsed = Path(filename)
    if filename.startswith(".") and filename.count(".") == 1:
        stem, suffix = filename, ""
    else:
        stem, suffix = parsed.stem or "attachment", parsed.suffix

    for index in range(0, 1000):
        name = filename if index == 0 else f"{stem}-{index:02d}{suffix}"
        target = directory / name
        try:
            with open(target, "xb") as handle:
                handle.write(payload)
            return target
        except FileExistsError:
            continue
    raise HTTPException(409, "同名附件过多，无法生成不冲突的文件名。")


def _save_asset(body: AssetUploadRequest, roots: list[Path]) -> dict:
    if not roots:
        raise HTTPException(404, "工作目录在这台机器上不存在。")
    if remote_files(body.owner, body.document_path):
        raise HTTPException(400, "这个 BOT 的文件在远程机器上，暂不支持上传附件。")
    doc = _resolve(body.document_path, roots)
    if not doc.is_file() or doc.is_symlink():
        raise HTTPException(404, "找不到当前文档，请先保存后再上传。")
    if is_sensitive(doc):
        raise HTTPException(403, "受保护的凭据文件不能关联附件。")

    filename = _sanitize_asset_filename(body.filename)
    is_image = Path(filename).suffix.lower() in IMAGE_SUFFIXES
    payload = _decode_asset_payload(body.content_base64, is_image)
    stamp = _document_birthtime_stamp(doc)
    asset_dir = _ensure_asset_dir(doc.parent / ".assets", stamp)
    saved = _write_unique_asset(asset_dir, filename, payload)
    rel = saved.relative_to(doc.parent).as_posix()
    return {
        "path": str(saved),
        "relativePath": rel,
        "filename": saved.name,
        "isImage": is_image,
        "timestamp": stamp,
    }


@router.post("/projects/{project_id}/assets/upload")
def upload_project_asset(project_id: str, body: AssetUploadRequest) -> dict:
    folders = project_folders(body.owner, project_id)
    return _save_asset(body, _roots(folders))


@router.post("/files/assets/upload")
def upload_workspace_asset(body: AssetUploadRequest) -> dict:
    from hermes_cli import profiles
    from hermes_cli.web_routers.files import _fs_default_cwd

    if not profiles.profile_exists(body.owner):
        raise HTTPException(404, "找不到这个 BOT。")
    cwd = _fs_default_cwd(body.owner)
    return _save_asset(body, _roots([str(cwd)]))


# --- Plugin health & aggregated bot metrics ----------------------------------

def _read_profile_cron_counts(profile_name: str) -> dict[str, int]:
    from hermes_cli.web_server_cron import _call_cron_for_profile

    jobs = _call_cron_for_profile(profile_name, "list_jobs", True)
    if not isinstance(jobs, list):
        raise ValueError("Invalid cron job list")
    total = 0
    running = 0
    for job in jobs:
        if not isinstance(job, dict):
            continue
        total += 1
        if job.get("enabled") is True and job.get("state") != "paused":
            running += 1
    return {"total": total, "running": running}


def _read_profile_project_count(profile_dir: Path) -> int:
    from hermes_cli import projects_db

    if callable(getattr(projects_db, "shared_projects_root", None)):
        _, profile_name = projects_db.shared_projects_root(profile_dir)
        database = projects_db.projects_db_path(profile_dir)
        if not database.is_file() and not (profile_dir / "projects.db").is_file():
            return 0
        with projects_db.connect_closing(database, profile=profile_name) as conn:
            return len(projects_db.list_projects(conn, profile=profile_name, include_archived=False))
    database = profile_dir / "projects.db"
    if not database.is_file():
        return 0
    with projects_db.connect_closing(database) as conn:
        return len(projects_db.list_projects(conn, include_archived=False))


def _read_profile_mcp_counts(profile_name: str) -> dict[str, int]:
    from hermes_cli.mcp_config import _get_mcp_servers
    from hermes_cli.web_server_mcp import _mcp_server_summary
    from hermes_cli.web_server_profiles import _config_profile_scope
    from tui_gateway.mcp_rpc_helpers import server_configs_with_sources

    with _config_profile_scope(profile_name):
        servers, plugins = server_configs_with_sources(_get_mcp_servers())
    installed = len(servers)
    enabled = sum(
        1 for name, cfg in servers.items()
        if _mcp_server_summary(name, cfg, plugins[name]).get("enabled", True)
    )
    return {"installed": installed, "enabled": enabled}


@router.get("/health")
def health() -> dict:
    return {"ok": True, "plugin": PLUGIN_NAME, "version": PLUGIN_VERSION}


class ProjectSessionsRequest(BaseModel):
    owner: str
    offset: int = 0
    limit: int = 5
    includeDirectory: bool = True
    minMessages: int = 1
    excludeSources: Optional[list[str]] = None
    search: Optional[str] = None


@router.get("/sessions")
def list_sessions(
    request: Request,
    profiles: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=0, le=500),
    offset: int = Query(default=0, ge=0),
    min_messages: int = Query(default=0, ge=0),
    archived: str = Query(default="exclude"),
    order: str = Query(default="recent"),
    source: Optional[str] = Query(default=None),
    exclude_sources: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    cwd_prefix: Optional[str] = Query(default=None),
):
    raw_profiles = (profiles or "all").strip()
    wanted = None if raw_profiles.lower() == "all" else {item.strip() for item in raw_profiles.split(",") if item.strip()}
    profile_homes = sessions_api.list_profile_homes(wanted)
    etag = sessions_api.compute_sessions_etag(
        profile_homes=profile_homes,
        limit=limit,
        offset=offset,
        min_messages=min_messages,
        archived=archived,
        order=order,
        source=source,
        exclude_sources=exclude_sources,
        search=search,
        cwd_prefix=cwd_prefix,
    )
    inm = request.headers.get("if-none-match")
    if archived in ("exclude", "only", "include") and order in ("created", "recent") and inm and (etag in inm or inm.strip() == "*"):
        return Response(status_code=304, headers={"ETag": etag, "Cache-Control": "no-cache"})
    payload = sessions_api.query_sessions(
        profile_homes=profile_homes,
        limit=limit,
        offset=offset,
        min_messages=min_messages,
        archived=archived,
        order=order,
        source=source,
        exclude_sources=exclude_sources,
        search=search,
        cwd_prefix=cwd_prefix,
    )
    return sessions_api.conditional_json(request, payload, etag=etag)


@router.post("/projects/{project_id}/sessions")
def project_sessions(project_id: str, body: ProjectSessionsRequest) -> dict:
    roots = project_folders(body.owner, project_id)
    return sessions_api.query_project_sessions(
        owner=body.owner,
        project_id=project_id,
        roots=roots,
        profile_homes=sessions_api.list_profile_homes(),
        offset=body.offset,
        limit=body.limit,
        include_directory=body.includeDirectory,
        min_messages=body.minMessages,
        exclude_sources=body.excludeSources,
        search=body.search,
    )


@router.get("/workspace/bootstrap")
def workspace_bootstrap() -> dict:
    return sessions_api.workspace_bootstrap(sessions_api.list_profile_homes())


@router.get("/bot-metrics")
def bot_metrics(profiles: Optional[str] = Query(default=None)) -> dict:
    from hermes_cli import profiles as profiles_mod

    wanted = {item.strip() for item in profiles.split(",") if item.strip()} if profiles else None
    rows = profiles_mod.list_profiles(lazy_skill_count=False)
    result: dict[str, dict] = {}
    for info in rows:
        name = str(getattr(info, "name", "") or "").strip()
        if not name or (wanted is not None and name not in wanted):
            continue
        model_name = getattr(info, "model", None)
        provider_name = getattr(info, "provider", None)
        entry: dict = {
            "model": {"model": model_name, "provider": provider_name} if model_name else None,
            "skills": int(getattr(info, "skill_count", 0) or 0),
        }
        try:
            entry["cron"] = _read_profile_cron_counts(name)
        except Exception as exc:
            entry["cron"] = None
            entry["cronError"] = str(exc) or "Failed to read cron jobs"
        try:
            entry["mcp"] = _read_profile_mcp_counts(name)
        except Exception as exc:
            entry["mcp"] = None
            entry["mcpError"] = str(exc) or "Failed to read MCP servers"
        try:
            entry["projects"] = _read_profile_project_count(Path(str(getattr(info, "path", ""))))
        except Exception as exc:
            entry["projects"] = None
            entry["projectsError"] = str(exc) or "Failed to read projects"
        result[name] = entry
    return {"profiles": result}


# --- DayDayOS Hub account, multi-Hub discovery & .daydayos-hub.yaml bindings ---

class HubLoginRequest(BaseModel):
    endpoint: str
    username: str
    password: str


class HubRegisterRequest(HubLoginRequest):
    email: Optional[str] = None


class HubLogoutRequest(BaseModel):
    endpoint: Optional[str] = None


class HubCreateRequest(BaseModel):
    slug: str
    display_name: str = ""
    description: str = ""
    visibility: str = "private"


class HubCreateProjectRequest(BaseModel):
    name: str
    description: str = ""
    visibility: str = "hub_internal"


class HubBindProjectRequest(BaseModel):
    owner: str
    endpoint: str
    hub_id: str
    project_id: str
    project_name: str = ""
    collab_enabled: bool = True
    sync_mode: str = "auto"


class HubSyncTicketRequest(BaseModel):
    owner: str
    doc_id: Optional[str] = None
    room_id: Optional[str] = None


class HubMemberAddRequest(BaseModel):
    username: str
    role: str = "contributor"


class HubKbSearchRequest(BaseModel):
    query: str
    top_k: int = 5


class HubAssetInstallRequest(BaseModel):
    target_profile: Optional[str] = None
    folder: Optional[str] = None
    target_dir: Optional[str] = None
    hub_name: Optional[str] = None
    version: Optional[str] = None


class HubSyncRequest(BaseModel):
    owner: str
    direction: str = "bidirectional"


class HubFileLockRequest(BaseModel):
    owner: str
    ttl_seconds: int = 900
    force: bool = False


class HubFileCommentCreateRequest(BaseModel):
    owner: str
    body: str
    anchor: dict[str, Any] = {}


class HubFileCommentUpdateRequest(BaseModel):
    owner: str
    resolved: Optional[bool] = None
    body: Optional[str] = None


@router.get("/hub/auth")
def hub_auth_status() -> dict:
    return hub_client.get_auth_status()


@router.post("/hub/auth/login")
def hub_auth_login(body: HubLoginRequest) -> dict:
    return _hub_guard(hub_client.login, body.endpoint, body.username, body.password)


@router.post("/hub/auth/register")
def hub_auth_register(body: HubRegisterRequest) -> dict:
    return _hub_guard(hub_client.register, body.endpoint, body.username, body.password, body.email)


@router.post("/hub/auth/logout")
def hub_auth_logout(body: HubLogoutRequest = HubLogoutRequest()) -> dict:
    return _hub_guard(hub_client.logout, body.endpoint)


@router.get("/hub/hubs")
def hub_list_route(q: str = Query(default="")) -> dict:
    return _hub_guard(hub_client.list_hubs, q)


@router.post("/hub/hubs")
def hub_create_route(body: HubCreateRequest) -> dict:
    return _hub_guard(hub_client.create_hub, body.slug, body.display_name, body.description, body.visibility)


@router.post("/hub/hubs/{hub_id}/subscribe")
def hub_subscribe_route(hub_id: str) -> dict:
    return _hub_guard(hub_client.subscribe_hub, hub_id)


@router.get("/hub/hubs/{hub_id}/overview")
def hub_overview_route(hub_id: str) -> dict:
    return _hub_guard(hub_client.hub_overview, hub_id)


@router.post("/hub/hubs/{hub_id}/projects")
def hub_create_project_route(hub_id: str, body: HubCreateProjectRequest) -> dict:
    return _hub_guard(hub_client.create_remote_project, hub_id, body.name, body.description, body.visibility)


@router.get("/projects/{project_id}/hub-binding")
def project_hub_binding_get(project_id: str, owner: str = Query(...)) -> dict:
    _, roots = _context(project_id, owner)
    return hub_client.project_hub_status(roots[0])


@router.post("/projects/{project_id}/hub-binding")
def project_hub_binding_set(project_id: str, body: HubBindProjectRequest) -> dict:
    _, roots = _context(project_id, body.owner)
    binding = _hub_guard(
        hub_client.write_project_binding,
        roots[0],
        endpoint=body.endpoint,
        hub_id=body.hub_id,
        project_id=body.project_id,
        project_name=body.project_name,
        collab_enabled=body.collab_enabled,
        sync_mode=body.sync_mode,
    )
    return {"bound": True, "binding": binding, "status": "ready", "session": hub_client.get_auth_status()}


@router.delete("/projects/{project_id}/hub-binding")
def project_hub_binding_delete(project_id: str, owner: str = Query(...)) -> dict:
    _, roots = _context(project_id, owner)
    removed = hub_client.remove_project_binding(roots[0])
    return {"removed": removed, "bound": False, "status": "local-only"}


@router.post("/projects/{project_id}/hub-sync-ticket")
def project_hub_sync_ticket(project_id: str, body: HubSyncTicketRequest) -> dict:
    _, roots = _context(project_id, body.owner)
    return _hub_guard(hub_client.mint_project_sync_ticket, roots[0], doc_id=body.doc_id, room_id=body.room_id)


@router.get("/hub/hubs/{hub_id}/members")
def hub_members_list(hub_id: str) -> list:
    return _hub_guard(hub_client.list_members, hub_id)


@router.post("/hub/hubs/{hub_id}/members")
def hub_members_add(hub_id: str, body: HubMemberAddRequest) -> dict:
    return _hub_guard(hub_client.add_member, hub_id, body.username, body.role)


@router.delete("/hub/hubs/{hub_id}/members/{user_id}")
def hub_members_remove(hub_id: str, user_id: str) -> dict:
    return _hub_guard(hub_client.remove_member, hub_id, user_id)


@router.get("/hub/hubs/{hub_id}/subscribers")
def hub_subscribers_list(hub_id: str) -> list:
    return _hub_guard(hub_client.list_subscribers, hub_id)


@router.post("/hub/hubs/{hub_id}/subscribers/{user_id}/approve")
def hub_subscribers_approve(hub_id: str, user_id: str) -> dict:
    return _hub_guard(hub_client.approve_subscriber, hub_id, user_id)


@router.post("/hub/hubs/{hub_id}/subscribers/{user_id}/reject")
def hub_subscribers_reject(hub_id: str, user_id: str) -> dict:
    return _hub_guard(hub_client.reject_subscriber, hub_id, user_id)


class HubPublishProfileRequest(BaseModel):
    hub_id: Optional[str] = None
    name: Optional[str] = None
    description: Optional[str] = None
    version: Optional[str] = None
    changelog: str = ""


class HubPublishSkillRequest(BaseModel):
    hub_id: Optional[str] = None
    folder: Optional[str] = None
    description: Optional[str] = None
    version: Optional[str] = None
    changelog: str = ""


@router.get("/hub/managed-status")
def hub_managed_status_route(
    check_remote: bool = Query(default=True),
    target_profile: Optional[str] = Query(default=None),
    refresh: bool = Query(default=False),
) -> dict:
    # Avoid naming the query param ``profile``: Hermes binds ``profile`` into
    # ``_plugin_route_secret_scope`` and forwards/rejects secondary profiles as 404.
    return _hub_guard(hub_client.get_managed_status, check_remote=check_remote, profile=target_profile, refresh=refresh)


@router.post("/hub/profiles/{target_profile}/publish")
def hub_profile_publish(target_profile: str, body: HubPublishProfileRequest) -> dict:
    # Must NOT name path param ``profile``: Hermes' ``_plugin_route_secret_scope``
    # treats it as a secondary profile scope and rejects user plugins with 404 "Plugin not found".
    return _hub_guard(
        hub_client.publish_profile_to_hub,
        target_profile,
        hub_id=body.hub_id,
        name=body.name,
        description=body.description,
        version=body.version,
        changelog=body.changelog,
    )


@router.post("/hub/profiles/{target_profile}/skills/{skill_name:path}/publish")
def hub_skill_publish(target_profile: str, skill_name: str, body: HubPublishSkillRequest) -> dict:
    # Same as above: avoid ``profile`` parameter name collision with Hermes secret scope.
    return _hub_guard(
        hub_client.publish_skill_to_hub,
        target_profile,
        skill_name,
        hub_id=body.hub_id,
        folder=body.folder,
        description=body.description,
        version=body.version,
        changelog=body.changelog,
    )


@router.get("/hub/assets/{asset_id}")
def hub_asset_detail(asset_id: str) -> dict:
    return _hub_guard(hub_client.get_asset, asset_id)


@router.post("/hub/assets/{asset_id}/kb/search")
def hub_asset_kb_search(asset_id: str, body: HubKbSearchRequest) -> dict:
    return _hub_guard(hub_client.search_kb, asset_id, body.query, body.top_k)


@router.post("/hub/assets/{asset_id}/install")
def hub_asset_install(asset_id: str, body: HubAssetInstallRequest) -> dict:
    return _hub_guard(
        hub_client.install_asset,
        asset_id,
        target_profile=body.target_profile,
        folder=body.folder,
        target_dir=body.target_dir,
        hub_name=body.hub_name,
        version=body.version,
    )


@router.get("/projects/{project_id}/hub-files")
def project_hub_files_list(project_id: str, owner: str = Query(...)) -> dict:
    _, roots = _context(project_id, owner)
    return _hub_guard(hub_client.list_project_files, roots[0])


@router.post("/projects/{project_id}/hub-sync")
def project_hub_sync(project_id: str, body: HubSyncRequest) -> dict:
    _, roots = _context(project_id, body.owner)
    return _hub_guard(hub_client.sync_project, roots[0], direction=body.direction)


@router.get("/projects/{project_id}/hub-files/{file_id}/lock")
def project_hub_file_lock_get(project_id: str, file_id: str, owner: str = Query(...)) -> dict:
    _, roots = _context(project_id, owner)
    return _hub_guard(hub_client.get_file_lock, roots[0], file_id)


@router.post("/projects/{project_id}/hub-files/{file_id}/lock")
def project_hub_file_lock_acquire(project_id: str, file_id: str, body: HubFileLockRequest) -> dict:
    _, roots = _context(project_id, body.owner)
    return _hub_guard(hub_client.acquire_file_lock, roots[0], file_id, ttl_seconds=body.ttl_seconds, force=body.force)


@router.delete("/projects/{project_id}/hub-files/{file_id}/lock")
def project_hub_file_lock_release(
    project_id: str,
    file_id: str,
    owner: str = Query(...),
    force: bool = Query(default=False),
) -> dict:
    _, roots = _context(project_id, owner)
    return _hub_guard(hub_client.release_file_lock, roots[0], file_id, force=force)


@router.get("/projects/{project_id}/hub-files/{file_id}/comments")
def project_hub_file_comments_list(project_id: str, file_id: str, owner: str = Query(...)) -> list:
    _, roots = _context(project_id, owner)
    return _hub_guard(hub_client.list_file_comments, roots[0], file_id)


@router.post("/projects/{project_id}/hub-files/{file_id}/comments")
def project_hub_file_comments_create(project_id: str, file_id: str, body: HubFileCommentCreateRequest) -> dict:
    _, roots = _context(project_id, body.owner)
    return _hub_guard(hub_client.create_file_comment, roots[0], file_id, body.body, anchor=body.anchor)


@router.patch("/projects/{project_id}/hub-files/{file_id}/comments/{comment_id}")
def project_hub_file_comments_update(
    project_id: str,
    file_id: str,
    comment_id: str,
    body: HubFileCommentUpdateRequest,
) -> dict:
    _, roots = _context(project_id, body.owner)
    return _hub_guard(
        hub_client.update_file_comment,
        roots[0],
        file_id,
        comment_id,
        resolved=body.resolved,
        body=body.body,
    )


def _normalize_workdir_path(value: Optional[str]) -> Optional[Path]:
    raw = str(value or "").strip()
    if not raw:
        return None
    return Path(os.path.realpath(os.path.expanduser(raw)))


def _matches_workdir(job_workdir: Optional[str], target: Path, match: str) -> bool:
    candidate = _normalize_workdir_path(job_workdir)
    if candidate is None:
        return False
    if match == "exact":
        return candidate == target
    return candidate.is_relative_to(target)


def _dedupe_cron_jobs(jobs: list[dict]) -> list[dict]:
    by_id: dict[str, dict] = {}
    unkeyed: list[dict] = []
    for job in jobs:
        if not isinstance(job, dict):
            continue
        jid = job.get("id") or job.get("job_id")
        if not jid or jid == "unknown":
            unkeyed.append(job)
            continue
        existing = by_id.get(jid)
        if existing is None or (
            job.get("is_default_profile") and not existing.get("is_default_profile")
        ):
            by_id[jid] = job
    return list(by_id.values()) + unkeyed


@router.get("/cron/jobs")
def list_cron_jobs(
    profiles: Optional[str] = Query(default=None),
    workdir: Optional[str] = Query(default=None),
    match: str = Query(default="exact"),
    include_disabled: bool = Query(default=True),
) -> list[dict]:
    """List cron jobs across one or more profiles, optionally filtered by ``workdir``.

    Uses ``profiles`` (comma-separated or ``all``) instead of ``?profile=`` because Hermes
    routes ``?profile=`` to that profile's plugin host before reaching this handler.
    """
    if match not in {"exact", "prefix"}:
        raise HTTPException(status_code=400, detail="match must be 'exact' or 'prefix'")
    target_workdir = _normalize_workdir_path(workdir)
    if workdir is not None and workdir.strip() and target_workdir is None:
        raise HTTPException(status_code=400, detail="Invalid workdir")

    from hermes_cli import profiles as profiles_mod
    from hermes_cli.web_server_cron import _call_cron_for_profile

    raw_profiles = (profiles or "all").strip()
    if raw_profiles.lower() == "all":
        profile_names = [
            str(getattr(info, "name", "") or "").strip()
            for info in profiles_mod.list_profiles(lazy_skill_count=True)
            if str(getattr(info, "name", "") or "").strip()
        ]
    else:
        profile_names = [item.strip() for item in raw_profiles.split(",") if item.strip()]

    collected: list[dict] = []
    for name in profile_names:
        jobs = _call_cron_for_profile(name, "list_jobs", include_disabled)
        if isinstance(jobs, list):
            collected.extend(job for job in jobs if isinstance(job, dict))

    deduped = _dedupe_cron_jobs(collected)
    if target_workdir is None:
        return deduped
    return [job for job in deduped if _matches_workdir(job.get("workdir"), target_workdir, match)]


# --- One-time per-profile DayDayOS plugin seeding ----------------------------


def _is_plugin_seeded_in_config(config_path: Path) -> bool:
    """Return True when ``plugins.entries.daydayos.settings.seeded`` is truthy in ``config.yaml``."""
    import yaml

    if not config_path.is_file():
        return False
    loaded = yaml.safe_load(config_path.read_text(encoding="utf-8"))
    if not isinstance(loaded, dict):
        return False
    plugins_cfg = loaded.get("plugins")
    if not isinstance(plugins_cfg, dict):
        return False
    entries = plugins_cfg.get("entries")
    if not isinstance(entries, dict):
        return False
    entry = entries.get(PLUGIN_NAME)
    if not isinstance(entry, dict):
        return False
    settings = entry.get("settings")
    return isinstance(settings, dict) and settings.get("seeded") is True


def _mark_plugin_seeded_in_config(config_path: Path, *, enable: bool) -> bool:
    """Record ``plugins.entries.daydayos.settings.seeded: true`` (and optionally enable) in ``config.yaml``."""
    import yaml

    data: dict = {}
    if config_path.is_file():
        loaded = yaml.safe_load(config_path.read_text(encoding="utf-8"))
        if isinstance(loaded, dict):
            data = loaded
    plugins_cfg = data.get("plugins")
    if not isinstance(plugins_cfg, dict):
        plugins_cfg = {}
        data["plugins"] = plugins_cfg

    enabled_now = False
    if enable:
        disabled = plugins_cfg.get("disabled")
        is_disabled = isinstance(disabled, list) and PLUGIN_NAME in disabled
        if not is_disabled:
            enabled = plugins_cfg.get("enabled")
            if not isinstance(enabled, list):
                enabled = []
                plugins_cfg["enabled"] = enabled
            if PLUGIN_NAME not in enabled:
                enabled.append(PLUGIN_NAME)
                enabled_now = True

    entries = plugins_cfg.get("entries")
    if not isinstance(entries, dict):
        entries = {}
        plugins_cfg["entries"] = entries
    entry = entries.get(PLUGIN_NAME)
    if not isinstance(entry, dict):
        entry = {}
        entries[PLUGIN_NAME] = entry
    settings = entry.get("settings")
    if not isinstance(settings, dict):
        settings = {}
        entry["settings"] = settings
    settings["seeded"] = True

    config_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = config_path.with_suffix(".yaml.tmp")
    tmp.write_text(yaml.safe_dump(data, allow_unicode=True, sort_keys=False), encoding="utf-8")
    tmp.replace(config_path)
    return enabled_now


def _skill_tree_digest(skill_dir: Path) -> list[tuple[str, bytes]]:
    files: list[tuple[str, bytes]] = []
    for path in sorted(skill_dir.rglob("*")):
        if path.is_file() and not path.name.startswith(".index."):
            files.append((path.relative_to(skill_dir).as_posix(), path.read_bytes()))
    return files


def _sync_profile_skills(source_root: Path, target_root: Path) -> list[str]:
    """Replace same-name skill directories under *target_root*/skills when content differs."""
    import shutil

    source_skills = source_root / "skills"
    if not source_skills.is_dir() or target_root.is_symlink():
        return []
    replaced: list[str] = []
    target_skills = target_root / "skills"
    for child in sorted(source_skills.iterdir()):
        if not child.is_dir() or not (child / "SKILL.md").is_file():
            continue
        dest = target_skills / child.name
        if dest.is_symlink():
            continue
        if dest.is_dir() and _skill_tree_digest(dest) == _skill_tree_digest(child):
            continue
        target_skills.mkdir(parents=True, exist_ok=True)
        if dest.exists():
            shutil.rmtree(dest)
        shutil.copytree(child, dest, ignore=shutil.ignore_patterns(".index.*"))
        replaced.append(child.name)
    return replaced


def seed_profile_daydayos(profile_name: str) -> dict:
    """Install and enable the DayDayOS plugin for *profile_name* at most once.

    For already-seeded profiles whose ``plugins/daydayos`` still exists, replace
    same-name skill directories when they drift from the launch-scope plugin copy.
    """
    import shutil
    from hermes_cli import profiles as profiles_mod

    if not profiles_mod.profile_exists(profile_name):
        raise HTTPException(404, "找不到这个 BOT。")
    profile_dir = profiles_mod.get_profile_dir(profiles_mod.normalize_profile_name(profile_name))
    config_path = profile_dir / "config.yaml"
    plugin_root = Path(__file__).resolve().parents[1]
    target = profile_dir / "plugins" / PLUGIN_NAME
    if _is_plugin_seeded_in_config(config_path):
        synced_skills: list[str] = []
        if target.is_dir() and target.resolve() != plugin_root.resolve():
            synced_skills = _sync_profile_skills(plugin_root, target)
        return {"profile": profile_name, "seeded": False, "skipped": True, "syncedSkills": synced_skills}

    plugins_dir = profile_dir / "plugins"
    plugins_dir.mkdir(parents=True, exist_ok=True)
    if (plugin_root / "plugin.yaml").is_file() and target.resolve() != plugin_root.resolve() and not target.exists():
        shutil.copytree(
            plugin_root,
            target,
            ignore=shutil.ignore_patterns("__pycache__", "*.pyc", "node_modules", "release"),
            dirs_exist_ok=True,
        )
    enabled_now = _mark_plugin_seeded_in_config(config_path, enable=True)
    return {"profile": profile_name, "seeded": True, "enabled": enabled_now}


def seed_all_unseeded_profiles() -> list[dict]:
    """One-time backfill for every existing profile that lacks ``.daydayos-seeded``."""
    from hermes_cli import profiles as profiles_mod

    results: list[dict] = []
    for info in profiles_mod.list_profiles(lazy_skill_count=True):
        name = str(getattr(info, "name", "") or "").strip()
        if not name:
            continue
        try:
            results.append(seed_profile_daydayos(name))
        except Exception:
            continue
    return results


@router.post("/profiles/{profile}/seed-plugin")
def seed_profile_plugin_route(profile: str) -> dict:
    return seed_profile_daydayos(profile)


class ReferenceCompleteRequest(BaseModel):
    owner: str
    cwd: str
    word: str
    limit: Optional[int] = 30


class ReferenceVerifyRequest(BaseModel):
    owner: str
    cwd: str
    path: str


@router.post("/references/complete")
def complete_references_route(body: ReferenceCompleteRequest) -> dict:
    """DayDayOS ``@`` context reference completion rooted at ``body.cwd`` without requiring a session."""
    if not body.owner.strip() or not body.cwd.strip():
        return {"items": []}
    if remote_files(body.owner, body.cwd):
        return {"items": []}
    items = references_api.complete_references(
        body.cwd,
        body.word,
        limit=body.limit or 30,
        deny=is_sensitive,
    )
    return {"items": items}


@router.post("/references/verify")
def verify_reference_route(body: ReferenceVerifyRequest) -> dict:
    """Verify a file path is readable, non-sensitive, and inside ``body.cwd`` for ``owner``."""
    if not body.owner.strip() or not body.cwd.strip() or not body.path.strip():
        return {"ok": False}
    if remote_files(body.owner, body.cwd) or remote_files(body.owner, body.path):
        return {"ok": False, "reason": "remote"}
    verified = references_api.verify_file_reference(body.cwd, body.path, deny=is_sensitive)
    if not verified:
        return {"ok": False, "reason": "unconfirmed"}
    return {"ok": True, **verified}


def _start_initial_profile_seed() -> threading.Thread:
    import threading

    t = threading.Thread(target=seed_all_unseeded_profiles, name="daydayos-seed-profiles", daemon=True)
    t.start()
    return t


_initial_seed_thread = _start_initial_profile_seed()
