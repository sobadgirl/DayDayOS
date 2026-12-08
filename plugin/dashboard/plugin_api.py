"""Hermes Lite backend routes, mounted by Hermes at ``/api/plugins/daydayos/``.

Move or rename a file or folder inside one native project, and rewrite the relative Markdown links
the move affects; list a project's file metadata for ``.base`` views. The allowed area is read from the owning profile's native project record: the
client names a project, never a root directory.

``owner`` travels in the body, not ``?profile=``: Hermes only lets the launch profile's copy of a
user plugin answer, while a project may belong to any profile.
"""

from __future__ import annotations

import hashlib
import os
import re
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Iterator, Optional
from urllib.parse import quote, unquote

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

router = APIRouter()
PLUGIN_NAME = "daydayos"
PLUGIN_VERSION = "0.1.0"

MARKDOWN_SUFFIXES = (".md", ".markdown")
SKIP_DIRS = {"node_modules", "venv", "__pycache__", "dist", "build"}
MAX_DOCUMENTS = 5000
MAX_DOCUMENT_BYTES = 2 * 1024 * 1024


class MoveRequest(BaseModel):
    owner: str
    source: str
    target: str


class ApplyRequest(MoveRequest):
    token: str


# --- Native Hermes lookups ----------------------------------------------------

def project_folders(owner: str, project_id: str) -> list[str]:
    """The folders of one native project of profile ``owner``."""
    from hermes_cli import profiles, projects_db

    if not profiles.profile_exists(owner):
        raise HTTPException(404, "找不到这个 BOT。")
    database = profiles.get_profile_dir(profiles.normalize_profile_name(owner)) / "projects.db"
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

def _roots(folders: list[str]) -> list[Path]:
    roots = [Path(os.path.realpath(os.path.expanduser(folder))) for folder in folders]
    return [root for root in roots if root.is_dir() and root != Path(root.anchor)]


def _inside(path: Path, roots: list[Path]) -> Optional[Path]:
    return next((root for root in roots if path != root and path.is_relative_to(root)), None)


def _resolve(raw: str, roots: list[Path]) -> Path:
    """An absolute path with its parent's symlinks resolved, required to stay inside the project."""
    if not raw or "\0" in raw or not os.path.isabs(raw):
        raise HTTPException(400, "路径无效。")
    clean = Path(os.path.normpath(raw))
    path = Path(os.path.realpath(clean.parent)) / clean.name
    if not _inside(path, roots):
        raise HTTPException(403, "只能移动当前项目目录里的文件。")
    return path


def _walk(folder: Path) -> Iterator[Path]:
    for current, directories, files in os.walk(folder, followlinks=False):
        for name in (*directories, *files):
            yield Path(current) / name


def check_move(source_raw: str, target_raw: str, folders: list[str]) -> tuple[Path, Path, list[Path]]:
    roots = _roots(folders)
    if not roots:
        raise HTTPException(404, "项目目录在这台机器上不存在。")
    source, target = _resolve(source_raw, roots), _resolve(target_raw, roots)
    if source in roots:
        raise HTTPException(403, "不能移动项目目录本身。")
    if source.is_symlink():
        raise HTTPException(400, "不支持移动符号链接。")
    if not source.exists():
        raise HTTPException(404, "源文件不存在。")
    if source == target:
        raise HTTPException(400, "新位置和原来相同。")
    if target.is_relative_to(source):
        raise HTTPException(400, "不能把文件夹移进它自己里面。")
    # A case-only rename on a case-insensitive disk "exists" as the source itself.
    if os.path.lexists(target) and not (target.exists() and os.path.samefile(source, target)):
        raise HTTPException(409, "目标位置已经有同名的文件或文件夹。")
    contents = _walk(source) if source.is_dir() else ()
    if is_sensitive(source) or is_sensitive(target) or any(is_sensitive(entry) for entry in contents):
        raise HTTPException(403, "包含受保护的凭据文件，不能移动。")
    parent = target.parent
    while not parent.exists():
        parent = parent.parent
    if not parent.is_dir():
        raise HTTPException(400, "目标上级不是文件夹。")
    return source, target, roots


# --- Markdown links -------------------------------------------------------------

@dataclass
class Link:
    start: int  # destination span, without angle brackets
    end: int
    raw: str
    angled: bool


_SCHEME = re.compile(r"^[A-Za-z][A-Za-z0-9+.-]+:")
_FENCE = re.compile(r"^ {0,3}(?:>[ \t]?)*[ \t]*(`{3,}|~{3,})")
_REFERENCE = re.compile(r"^ {0,3}\[[^\]\n]+\]:[ \t]*(<[^<>\n]*>|\S+)", re.MULTILINE)


def _mask_code(text: str) -> str:
    """Blank out front matter, fenced blocks and inline code, keeping every offset."""
    blank = lambda value: re.sub(r"[^\r\n]", " ", value)
    front = re.match(r"---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?=\r?\n|$)", text)
    if front:
        text = blank(front.group(0)) + text[front.end():]
    lines, fence = [], ""
    for line in text.splitlines(keepends=True):
        mark = _FENCE.match(line)
        if fence:
            if mark and mark.group(1).startswith(fence) and not line[mark.end():].strip():
                fence = ""
            lines.append(blank(line))
        elif mark:
            fence = mark.group(1)
            lines.append(blank(line))
        else:
            lines.append(line)
    return re.sub(r"(?<![`\\])(`+)(?!`)((?:(?!\n[ \t]*\n)[\s\S])*?)(?<!`)\1(?!`)", lambda m: blank(m.group(0)), "".join(lines))


def _destination(text: str, at: int) -> Optional[Link]:
    """The link destination starting at ``at`` (just after ``](``)."""
    while at < len(text) and text[at] in " \t":
        at += 1
    if text[at:at + 1] == "<":
        end = text.find(">", at + 1)
        if end < 0 or "\n" in text[at:end]:
            return None
        return Link(at + 1, end, text[at + 1:end], True)
    end, depth = at, 0
    while end < len(text) and not text[end].isspace():
        if text[end] == "(":
            depth += 1
        elif text[end] == ")":
            if not depth:
                break
            depth -= 1
        end += 1
    return Link(at, end, text[at:end], False) if end > at else None


def find_links(text: str) -> list[Link]:
    masked = _mask_code(text)
    links = [link for match in re.finditer(r"\]\(", masked) if (link := _destination(masked, match.end()))]
    for match in _REFERENCE.finditer(masked):
        value = match.group(1)
        angled = value.startswith("<")
        start = match.start(1) + angled
        links.append(Link(start, match.end(1) - angled, value[1:-1] if angled else value, angled))
    # Masked text equals the original everywhere outside code, so offsets apply to both.
    return sorted((Link(link.start, link.end, text[link.start:link.end], link.angled) for link in links), key=lambda link: link.start)


def _split(raw: str) -> tuple[str, str]:
    path, mark, fragment = raw.partition("#")
    return path, mark + fragment


def link_target(raw: str, document: Path) -> Optional[tuple[Path, str, str]]:
    """``(absolute target, written path, fragment)`` for a link naming a local file."""
    path, fragment = _split(raw)
    if not path or path.startswith("//") or _SCHEME.match(path):
        return None
    decoded = unquote(path)
    return Path(os.path.normpath(os.path.join(document.parent, decoded))), path, fragment


def _written(target: Path, document: Path, original: str, angled: bool) -> str:
    """``target`` spelled from ``document`` in the style the link already used."""
    if os.path.isabs(unquote(original)):
        value = target.as_posix()
    else:
        value = Path(os.path.relpath(target, document.parent)).as_posix()
        if original.startswith("./") and not value.startswith("."):
            value = f"./{value}"
    if original.endswith("/"):
        value += "/"
    if angled:
        return value.replace("<", "%3C").replace(">", "%3E").replace("#", "%23")
    if re.search(r"%[89A-Fa-f][0-9A-Fa-f]", original):
        return quote(value, safe="/.-_~!$&'*+,;=:@")
    return re.sub(r"[ ()<>#%]", lambda m: f"%{ord(m.group(0)):02X}", value)


def _moved(path: Path, source: Path, target: Path) -> Path:
    return target / path.relative_to(source) if path == source or path.is_relative_to(source) else path


def rewrite_links(text: str, document: Path, source: Path, target: Path) -> tuple[str, list[dict]]:
    """``text`` of ``document`` as it must read after ``source`` becomes ``target``."""
    new_document = _moved(document, source, target)
    changes, pieces, position = [], [], 0
    for link in find_links(text):
        found = link_target(link.raw, document)
        if not found:
            continue
        old, written, fragment = found
        new = _moved(old, source, target)
        if new == old and new_document == document:
            continue
        # Only rewrite what names a real file: `[x](y)` is not necessarily a path.
        if not old.exists():
            continue
        if os.path.isabs(unquote(written)):
            if new == old:
                continue
        elif os.path.relpath(new, new_document.parent) == os.path.relpath(old, document.parent):
            continue
        value = _written(new, new_document, written, link.angled) + fragment
        if value == link.raw:
            continue
        pieces += [text[position:link.start], value]
        position = link.end
        changes.append({"before": link.raw, "after": value})
    return "".join(pieces) + text[position:], changes


# --- Wiki links -----------------------------------------------------------------

_WIKI_SPAN = re.compile(r"\[\[([^\[\]\n|#]+)((?:#[^\[\]\n|]*)?(?:\\?\|[^\[\]\n]*)?)\]\]")


def file_index(roots: list[Path]) -> dict[str, list[Path]]:
    """Every visible file in the project, by lower-cased name; shorter paths first."""
    index: dict[str, list[Path]] = {}
    count = 0
    for root in roots:
        for current, directories, files in os.walk(root, followlinks=False):
            directories[:] = [name for name in directories if not name.startswith(".") and name not in SKIP_DIRS]
            for name in files:
                index.setdefault(name.lower(), []).append(Path(current) / name)
                count += 1
        if count > 4 * MAX_DOCUMENTS:
            break
    for paths in index.values():
        paths.sort(key=lambda path: (len(path.parts), str(path)))
    return index


def resolve_wiki(link: str, document: Path, root: Path, index: dict[str, list[Path]]) -> Optional[Path]:
    """The file ``[[link]]`` points to, by the same rules as the client."""
    target = link.strip().lstrip("/")
    for candidate in (target, f"{target}.md"):
        if not candidate:
            continue
        named = index.get(candidate.rsplit("/", 1)[-1].lower(), [])
        for base in (root, document.parent):
            exact = Path(os.path.normpath(base / candidate))
            if exact in named:
                return exact
        matches = [path for path in named if f"/{path.as_posix().lower()}".endswith(f"/{candidate.lower()}")]
        same = next((path for path in matches if path.parent == document.parent), None)
        if same or matches:
            return same or matches[0]
    return None


def rewrite_wikilinks(text: str, document: Path, source: Path, target: Path, roots: list[Path],
                      index: dict[str, list[Path]]) -> tuple[str, list[dict]]:
    """``text`` with ``[[links]]`` to moved files updated; front matter included, code left alone."""
    root = _inside(document, roots)
    if root is None:
        return text, []
    front = _FRONTMATTER.match(text)
    masked = text[:front.end()] + _mask_code(text[front.end():]) if front else _mask_code(text)
    changes, pieces, position = [], [], 0
    for match in _WIKI_SPAN.finditer(masked):
        written = text[match.start(1):match.end(1)]
        link = written.rstrip("\\").strip()
        found = resolve_wiki(link, document, root, index)
        if found is None:
            continue
        moved = _moved(found, source, target)
        if moved == found:
            continue
        keep_extension = link.lower().endswith(found.suffix.lower()) or moved.suffix.lower() != ".md"
        name = moved.name if keep_extension else moved.stem
        # A bare name stays bare while it is unambiguous; otherwise write the path from the project folder.
        others = [path for path in index.get(moved.name.lower(), []) if _moved(path, source, target) != moved]
        if "/" in link or others:
            relative = moved.relative_to(root) if moved.is_relative_to(root) else Path(os.path.relpath(moved, document.parent))
            name = (relative if keep_extension else relative.with_suffix("")).as_posix()
        if name == link:
            continue
        value = name + written[len(written.rstrip("\\")):]
        pieces += [text[position:match.start(1)], value]
        position = match.end(1)
        changes.append({"before": f"[[{link}]]", "after": f"[[{name}]]"})
    return "".join(pieces) + text[position:], changes


def rewrite_all(text: str, document: Path, source: Path, target: Path, roots: list[Path],
                index: dict[str, list[Path]]) -> tuple[str, list[dict]]:
    text, markdown = rewrite_links(text, document, source, target)
    text, wiki = rewrite_wikilinks(text, document, source, target, roots, index)
    return text, markdown + wiki


# --- Plan and apply -------------------------------------------------------------

def _documents(roots: list[Path]) -> tuple[list[Path], bool]:
    found: dict[Path, None] = {}
    for root in roots:
        for current, directories, files in os.walk(root, followlinks=False):
            directories[:] = sorted(name for name in directories if not name.startswith(".") and name not in SKIP_DIRS)
            for name in sorted(files):
                path = Path(current) / name
                if path.suffix.lower() not in MARKDOWN_SUFFIXES or path.is_symlink() or is_sensitive(path):
                    continue
                if len(found) >= MAX_DOCUMENTS:
                    return list(found), True
                found[path] = None
    return list(found), False


def _digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def plan_move(source: Path, target: Path, roots: list[Path]) -> dict:
    documents, truncated = _documents(roots)
    # The moved Markdown itself needs rewriting even inside a skipped directory.
    if source.is_file() and source.suffix.lower() in MARKDOWN_SUFFIXES and source not in documents:
        documents.append(source)
    files, skipped, digest = [], [], hashlib.sha256(f"{source}\0{target}".encode())
    index = file_index(roots)
    for document in documents:
        try:
            if document.stat().st_size > MAX_DOCUMENT_BYTES:
                skipped.append({"path": str(document), "reason": "文件太大"})
                continue
            data = document.read_bytes()
            text = data.decode("utf-8")
        except UnicodeDecodeError:
            skipped.append({"path": str(document), "reason": "不是 UTF-8 文本"})
            continue
        except OSError:
            skipped.append({"path": str(document), "reason": "无法读取"})
            continue
        _, changes = rewrite_all(text, document, source, target, roots, index)
        if changes:
            files.append({"path": str(document), "newPath": str(_moved(document, source, target)), "changes": changes, "hash": _digest(data)})
            digest.update(f"\0{document}\0{_digest(data)}".encode())
    return {"source": str(source), "target": str(target), "isFolder": source.is_dir(), "files": files,
            "skipped": skipped, "truncated": truncated, "token": digest.hexdigest()}


def _replace_file(path: Path, data: bytes) -> None:
    mode = path.stat().st_mode & 0o7777
    handle, temporary = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(handle, "wb") as stream:
            stream.write(data)
        os.chmod(temporary, mode)
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def apply_move(source: Path, target: Path, roots: list[Path], token: str) -> dict:
    plan = plan_move(source, target, roots)
    if plan["token"] != token:
        raise HTTPException(409, "预览之后文件有变化，请重新预览。")
    # Compute the new texts while every link target is still where the document says.
    rewrites = []
    index = file_index(roots)
    for entry in plan["files"]:
        document = Path(entry["path"])
        text = document.read_bytes().decode("utf-8")
        rewrites.append((entry, rewrite_all(text, document, source, target, roots, index)[0].encode("utf-8")))
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        os.rename(source, target)
    except OSError as exc:
        raise HTTPException(500, f"移动失败：{exc.strerror or exc}") from exc
    updated, failed = [], []
    for entry, data in rewrites:
        path = Path(entry["newPath"])
        try:
            if _digest(path.read_bytes()) != entry["hash"]:
                failed.append({"path": str(path), "reason": "内容刚被修改，链接未更新"})
                continue
            _replace_file(path, data)
            updated.append(str(path))
        except OSError as exc:
            failed.append({"path": str(path), "reason": exc.strerror or str(exc)})
    return {"source": str(source), "target": str(target), "updated": updated, "failed": failed}


def _checked(project_id: str, body: MoveRequest) -> tuple[Path, Path, list[Path]]:
    folders = project_folders(body.owner, project_id)
    if remote_files(body.owner, body.source):
        raise HTTPException(400, "这个 BOT 的文件在远程机器上，暂不支持移动。")
    return check_move(body.source, body.target, folders)


# Plain ``def``: FastAPI runs these in its thread pool, so a large scan never blocks Hermes.
@router.post("/projects/{project_id}/move/preview")
def preview_move(project_id: str, body: MoveRequest) -> dict:
    return plan_move(*_checked(project_id, body))


@router.post("/projects/{project_id}/move")
def move(project_id: str, body: ApplyRequest) -> dict:
    return apply_move(*_checked(project_id, body), token=body.token)


# --- Vault scan for .base views -------------------------------------------------
# Returns every file's metadata; filtering, formulas and sorting happen in the client.

MAX_SCAN_FILES = 5000
_FRONTMATTER = re.compile(r"\A\ufeff?---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?=\r?\n|\Z)")
_WIKI = re.compile(r"(!?)\[\[([^\[\]\n|]+)(?:\|([^\[\]\n]*))?\]\]")
_TAG = re.compile(r"(?<!\S)#([\w/-]+)")
# path -> ((mtime_ns, size), parsed note); unchanged notes are not read again.
_note_cache: dict[str, tuple[tuple[int, int], dict]] = {}


class ScanRequest(BaseModel):
    owner: str
    path: str  # the .base file


def parse_note(text: str, document: Path) -> dict:
    front = _FRONTMATTER.match(text)
    masked = _mask_code(text)
    links, embeds = [], []
    for match in _WIKI.finditer(masked):
        target = match.group(2).rstrip("\\").strip()
        if target:
            (embeds if match.group(1) else links).append({"link": target, "display": (match.group(3) or target).strip()})
    for link in find_links(text):
        found = link_target(link.raw, document)
        if found:
            written = unquote(found[1])
            links.append({"link": written, "display": written})
    tags = [f"#{match.group(1)}" for match in _TAG.finditer(masked) if not match.group(1).isdigit()]
    return {"frontmatter": front.group(1) if front else None, "tags": tags, "links": links, "embeds": embeds}


def read_note(path: Path, info: os.stat_result) -> dict:
    key = (info.st_mtime_ns, info.st_size)
    cached = _note_cache.get(str(path))
    if cached and cached[0] == key:
        return cached[1]
    try:
        note = parse_note(path.read_bytes().decode("utf-8"), path)
    except (OSError, UnicodeDecodeError):
        return {}
    if len(_note_cache) >= 4 * MAX_SCAN_FILES:
        _note_cache.clear()
    _note_cache[str(path)] = (key, note)
    return note


def vault_root(base: Path, roots: list[Path]) -> Path:
    """The nearest folder holding ``.obsidian`` inside the project, else the project folder."""
    root = _inside(base, roots)
    if root is None:
        raise HTTPException(403, "只能查询当前项目目录里的文件。")
    return next((folder for folder in base.parents
                 if folder.is_relative_to(root) and (folder / ".obsidian").is_dir()), root)


def scan_vault(root: Path) -> dict:
    files, truncated, unread = [], False, 0
    for current, directories, names in os.walk(root, followlinks=False):
        directories[:] = sorted(name for name in directories if not name.startswith(".") and name not in SKIP_DIRS)
        for name in sorted(names):
            path = Path(current) / name
            if name.startswith(".") or path.is_symlink() or is_sensitive(path):
                continue
            if len(files) >= MAX_SCAN_FILES:
                return {"root": str(root), "files": files, "truncated": True, "unread": unread}
            try:
                info = path.stat()
            except OSError:
                continue
            entry = {"path": path.relative_to(root).as_posix(), "size": info.st_size,
                     "ctime": int(getattr(info, "st_birthtime", info.st_ctime) * 1000),
                     "mtime": int(info.st_mtime * 1000)}
            if path.suffix.lower() in MARKDOWN_SUFFIXES:
                note = read_note(path, info) if info.st_size <= MAX_DOCUMENT_BYTES else {}
                unread += not note
                entry.update(note)
            files.append(entry)
    return {"root": str(root), "files": files, "truncated": truncated, "unread": unread}


@router.post("/projects/{project_id}/scan")
def scan(project_id: str, body: ScanRequest) -> dict:
    folders = project_folders(body.owner, project_id)
    if remote_files(body.owner, body.path):
        raise HTTPException(400, "这个 BOT 的文件在远程机器上，暂不支持数据库视图。")
    if not body.path or "\0" in body.path or not os.path.isabs(body.path):
        raise HTTPException(400, "路径无效。")
    base = Path(os.path.realpath(body.path))
    return scan_vault(vault_root(base, _roots(folders)))


class TrashRequest(BaseModel):
    owner: str
    path: str


def trash_target(path: Path, roots: list[Path]) -> Path:
    """Where ``path`` goes: ``.trash`` under the vault root, never over an existing file."""
    if not path.is_file() or path.is_symlink():
        raise HTTPException(404, "找不到这个文件。")
    if is_sensitive(path):
        raise HTTPException(403, "受保护的凭据文件不能删除。")
    trash = vault_root(path, roots) / ".trash"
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
    except OSError as exc:
        raise HTTPException(500, f"删除失败：{exc.strerror or exc}") from exc
    return {"trashed": str(target)}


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
