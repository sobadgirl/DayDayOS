"""Companion config folders for ``.dbase`` files: ``.<stem>_dbase_config/``.

Each ``<stem>.dbase`` has a mandatory hidden sibling folder ``.<stem>_dbase_config/`` (separate from the
optional non-hidden data folder ``<stem>/`` and separate from the folder-level ``.config.yaml``).
Inside ``.<stem>_dbase_config/`` (never containing a ``.config.yaml``):
  - ``meta.json``: ``{"id": "<dbase._id>"}`` so the folder can be recovered after external moves.
  - ``<view_id>_order.jsonl``: manual row order per view.
  - ``templates/<name>.md``: clean record templates (one file per template, no ``_id`` / repeat metadata).
  - ``templates.json``: repeat schedules and last-run dates (``{"<name>": {"repeat": ..., "last": ...}}``).
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
from pathlib import Path
from typing import TYPE_CHECKING, Any, Optional

from . import frontmatter, journal
from .errors import DocStoreError
from .fsutil import atomic_write
from .ids import valid_id
from .rules import (
    DBASE_META_NAME,
    DBASE_TEMPLATES_DIR,
    DBASE_TEMPLATES_META,
    ORDER_SUFFIX,
    SKIP_DIRS,
    TRASH_DIR,
    dbase_config_dir,
    dbase_config_name,
    is_database,
    is_dbase_config_dir,
    is_markdown,
)

if TYPE_CHECKING:
    from .scope import Scope

CONFIG_KEY = "config"
MAX_ORDER_IDS = 20_000
VIEW_ID = re.compile(r"[0-9A-Za-z][0-9A-Za-z_-]{0,63}")
VALID_REPEATS = ("daily", "weekly", "monthly")
_DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")


# ------------------------------------------------------------------ metadata & discovery

def read_meta_id(cfg_dir: Path) -> Optional[str]:
    """Read ``{"id": "<dbase_id>"}`` from ``cfg_dir/meta.json``."""
    meta_path = cfg_dir / DBASE_META_NAME
    if meta_path.is_symlink():
        return None
    try:
        data = json.loads(meta_path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, ValueError):
        return None
    value = data.get("id") if isinstance(data, dict) else None
    return value if isinstance(value, str) and valid_id(value) else None


def write_meta_id(cfg_dir: Path, doc_id: str) -> bool:
    meta_path = cfg_dir / DBASE_META_NAME
    payload = json.dumps({"id": doc_id}, ensure_ascii=False) + "\n"
    try:
        current = meta_path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        current = None
    if current == payload:
        return False
    atomic_write(meta_path, payload.encode("utf-8"))
    return True


def find_config_dirs(roots: list[Path], deny=lambda path: False) -> dict[Path, Optional[str]]:
    """Discover every ``.<stem>_dbase_config`` directory under ``roots`` (without descending into them)."""
    found: dict[Path, Optional[str]] = {}
    for root in roots:
        if not root.is_dir():
            continue
        for current, dirs, _files in os.walk(root, followlinks=False):
            parent = Path(current)
            kept: list[str] = []
            for name in sorted(dirs):
                child = parent / name
                if child.is_symlink() or deny(child):
                    continue
                if name == TRASH_DIR or name in SKIP_DIRS:
                    continue
                if is_dbase_config_dir(name):
                    found[child] = read_meta_id(child)
                    continue  # never recurse inside companion config folders
                if name.startswith("."):
                    continue
                kept.append(name)
            dirs[:] = kept
    return found


def _recorded_config_path(database: Path, text: str, roots: list[Path]) -> Optional[Path]:
    raw = frontmatter.read_key(database.name, text, CONFIG_KEY)
    if not raw or "\0" in raw:
        return None
    candidate = Path(os.path.normpath(raw)) if os.path.isabs(raw) else Path(os.path.normpath(database.parent / raw))
    if not any(candidate.is_relative_to(root) for root in roots):
        return None
    if candidate.is_dir() and not candidate.is_symlink() and is_dbase_config_dir(candidate.name):
        return candidate
    return None


def _ensure_config_key(database: Path, expected_rel: str) -> bool:
    try:
        raw = database.read_bytes()
        text = raw.decode("utf-8")
    except (OSError, UnicodeDecodeError):
        return False
    if frontmatter.read_key(database.name, text, CONFIG_KEY) == expected_rel:
        return False
    updated = frontmatter.write_key(database.name, text, CONFIG_KEY, expected_rel)
    if updated == text:
        return False
    if hashlib.sha256(database.read_bytes()).digest() != hashlib.sha256(raw).digest():
        return False
    atomic_write(database, updated.encode("utf-8"))
    return True


def migrate_legacy_order_files(database: Path, cfg_dir: Path) -> list[str]:
    """Move legacy ``*_order.jsonl`` files from sibling ``<stem>/`` into ``cfg_dir`` when missing there."""
    legacy_dir = database.parent / database.stem
    if not legacy_dir.is_dir() or legacy_dir.is_symlink():
        return []
    moved: list[str] = []
    for item in sorted(legacy_dir.iterdir()):
        if not item.is_file() or item.is_symlink() or not item.name.endswith(ORDER_SUFFIX):
            continue
        target = cfg_dir / item.name
        if os.path.lexists(target):
            continue
        try:
            os.rename(item, target)
            moved.append(item.name)
        except OSError:
            continue
    return moved


def find_config_for_db(
    database: Path,
    roots: list[Path],
    doc_id: Optional[str],
    cfg_dirs: Optional[dict[Path, Optional[str]]] = None,
    deny=lambda path: False,
) -> Optional[Path]:
    """Locate the existing companion config dir for ``database`` (same dir first, then by id or recorded path)."""
    expected = dbase_config_dir(database)
    if expected.is_dir() and not expected.is_symlink():
        owner = read_meta_id(expected)
        if owner is None or owner == doc_id:
            return expected
    pool = cfg_dirs if cfg_dirs is not None else find_config_dirs(roots, deny)
    if doc_id:
        matches = [path for path, owner in pool.items() if owner == doc_id and path.exists()]
        if len(matches) == 1:
            return matches[0]
        if len(matches) > 1:
            same_parent = [path for path in matches if path.parent == database.parent]
            return same_parent[0] if len(same_parent) == 1 else None
    try:
        text = database.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return None
    recorded = _recorded_config_path(database, text, roots)
    if recorded is not None:
        owner = read_meta_id(recorded)
        if owner is None or owner == doc_id:
            return recorded
    return None


def ensure_config_dir(
    scope: "Scope",
    database: Path,
    *,
    cfg_dirs: Optional[dict[Path, Optional[str]]] = None,
    doc_id: Optional[str] = None,
    refresh_after: bool = False,
    scan_all: bool = False,
) -> dict[str, Any]:
    """Ensure ``.<stem>_dbase_config/`` sits next to ``database``.

    By default (``cfg_dirs is None`` and ``scan_all=False``), this is strictly O(1) for the target database:
    it checks the sibling ``.<stem>_dbase_config/meta.json`` and the database's own ``config`` key without
    walking the project tree. Duplicate detection and orphaned-folder recovery across the whole project run
    inside ``reconcile_dbase_configs`` (which supplies ``cfg_dirs``).
    """
    from . import ops  # local import avoids cycle

    if not database.is_file() or not is_database(database.name):
        raise DocStoreError("找不到这个数据库。", 404)
    if doc_id is None:
        doc_id = ops.ensure_id(scope, database, refresh=False)
    expected = dbase_config_dir(database)
    expected_rel = dbase_config_name(database.stem)
    pool = cfg_dirs if cfg_dirs is not None else (find_config_dirs(scope.roots, scope.deny) if scan_all else None)
    action = "ok"
    warning: Optional[str] = None
    root = scope._root_of(database)

    if os.path.lexists(expected):
        if expected.is_symlink() or not expected.is_dir():
            raise DocStoreError("同名的配置路径已存在且不是文件夹。", 409)
        existing_id = read_meta_id(expected)
        if existing_id and existing_id != doc_id:
            # Another live database owns this directory name; refuse to overwrite.
            other_live = any(p != database for p in scope.by_id.get(existing_id, []))
            if other_live or existing_id in scope.by_id:
                raise DocStoreError("同名配置文件夹已经属于另一个数据库。", 409)
            write_meta_id(expected, doc_id)
            action = "claimed"
        elif existing_id is None:
            write_meta_id(expected, doc_id)
            action = "claimed"
        if pool is not None:
            others = [path for path, owner in pool.items() if owner == doc_id and path != expected and path.exists()]
            if others:
                warning = f"发现多个同编号的配置目录：{', '.join(str(item) for item in others)}"
    else:
        found: Optional[Path] = None
        if pool is not None:
            found = find_config_for_db(database, scope.roots, doc_id, cfg_dirs=pool, deny=scope.deny)
        else:
            # Fast O(1) recovery: check only the database's own recorded ``config`` path.
            try:
                text = database.read_text(encoding="utf-8")
            except (OSError, UnicodeDecodeError):
                text = ""
            recorded = _recorded_config_path(database, text, scope.roots) if text else None
            if recorded is not None:
                owner = read_meta_id(recorded)
                if owner is None or owner == doc_id:
                    found = recorded
        if found is not None and found != expected:
            try:
                expected.parent.mkdir(parents=True, exist_ok=True)
                os.rename(found, expected)
            except OSError:
                try:
                    shutil.move(str(found), str(expected))
                except OSError as exc:
                    raise DocStoreError(f"无法将配置文件夹移回数据库同目录：{exc.strerror or exc}", 500) from exc
            write_meta_id(expected, doc_id)
            if pool is not None:
                pool.pop(found, None)
                pool[expected] = doc_id
            action = "moved"
            journal.log(root, "配置目录跟随", {"数据库": str(database), "从": str(found), "到": str(expected), "id": doc_id})
        else:
            expected.mkdir(parents=True, exist_ok=True)
            write_meta_id(expected, doc_id)
            if pool is not None:
                pool[expected] = doc_id
            action = "created"
            journal.log(root, "补建配置目录", {"数据库": str(database), "配置目录": str(expected), "id": doc_id})

    templates_dir = expected / DBASE_TEMPLATES_DIR
    if not templates_dir.is_dir():
        templates_dir.mkdir(exist_ok=True)
    migrated_orders = migrate_legacy_order_files(database, expected)
    config_updated = _ensure_config_key(database, expected_rel)
    if migrated_orders:
        journal.log(root, "迁移视图排序", {"数据库": str(database), "文件": migrated_orders})
    if refresh_after and (action != "ok" or config_updated):
        scope.refresh(auto=False)
    result: dict[str, Any] = {
        "configDir": str(expected),
        "configRel": expected_rel,
        "id": doc_id,
        "action": action,
        "migratedOrders": migrated_orders,
        "configKeyUpdated": config_updated,
    }
    if warning:
        result["warning"] = warning
    return result


def reconcile_dbase_configs(scope: "Scope") -> tuple[list[dict], list[dict]]:
    """Keep every ``.dbase`` paired with its same-directory ``.<stem>_dbase_config/``."""
    dbases = sorted(path for path in scope.docs if is_database(path.name))
    if not dbases:
        return [], []
    pool = find_config_dirs(scope.roots, scope.deny)
    actions: list[dict] = []
    mismatches: list[dict] = []
    for database in dbases:
        doc_id = scope.id_of(database)
        if not doc_id or len(scope.by_id.get(doc_id, [])) > 1:
            continue  # wait for stamping / duplicate resolution
        try:
            outcome = ensure_config_dir(scope, database, cfg_dirs=pool, doc_id=doc_id, refresh_after=False)
            if outcome["action"] in ("moved", "created"):
                actions.append({"原因": f"数据库配置目录{outcome['action']}", "id": doc_id, "数据库": str(database), "配置目录": outcome["configDir"]})
            elif outcome.get("configKeyUpdated"):
                actions.append({"原因": "数据库配置键更新", "id": doc_id, "数据库": str(database), "配置目录": outcome["configDir"]})
            if outcome.get("warning"):
                mismatches.append({"类型": "配置目录重复", "id": doc_id, "数据库": str(database), "原因": outcome["warning"]})
        except (DocStoreError, OSError) as error:
            mismatches.append({
                "类型": "配置目录异常",
                "id": doc_id,
                "数据库": str(database),
                "原因": error.message if isinstance(error, DocStoreError) else (error.strerror or str(error)),
            })
    return actions, mismatches


# ------------------------------------------------------------------ view manual order

def _order_name(view: str) -> str:
    if not VIEW_ID.fullmatch(view):
        raise DocStoreError("视图编号无效。", 400)
    return f"{view}{ORDER_SUFFIX}"


def read_view_order(database: Path, view: str) -> list[dict]:
    """``[{"组": 名称, "顺序": [id, …]}]`` from ``.<stem>_dbase_config`` (falls back to legacy ``<stem>/``)."""
    name = _order_name(view)
    candidates = [dbase_config_dir(database) / name, database.parent / database.stem / name]
    lines: list[str] = []
    for candidate in candidates:
        try:
            lines = candidate.read_text(encoding="utf-8").splitlines()
            break
        except (OSError, UnicodeDecodeError):
            continue
    groups = []
    for line in lines:
        try:
            record = json.loads(line)
        except ValueError:
            continue
        if isinstance(record, dict) and isinstance(record.get("组"), str) and isinstance(record.get("顺序"), list):
            groups.append({"组": record["组"], "顺序": [item for item in record["顺序"] if isinstance(item, str)]})
    return groups


def write_view_order(scope: "Scope", database: Path, view: str, groups: list[dict]) -> None:
    """Save the manual order of one view into ``.<stem>_dbase_config/<view>_order.jsonl``."""
    name = _order_name(view)
    if not database.is_file() or not is_database(database.name):
        raise DocStoreError("找不到这个数据库。", 404)
    if sum(len(group.get("顺序", [])) for group in groups) > MAX_ORDER_IDS:
        raise DocStoreError("记录太多，无法保存手动顺序。", 413)
    cfg_dir = Path(ensure_config_dir(scope, database)["configDir"])
    lines = [
        json.dumps({"组": str(group.get("组", "")), "顺序": [str(item) for item in group.get("顺序", [])]},
                   ensure_ascii=False, separators=(",", ":"))
        for group in groups
    ]
    atomic_write(cfg_dir / name, ("\n".join(lines) + "\n").encode("utf-8"))


def remap_view_order(folder: Path, mapping: dict[str, str]) -> None:
    """Replace old record ids with copied record ids inside ``*_order.jsonl`` files."""
    if not folder.is_dir():
        return
    for path in folder.glob(f"*{ORDER_SUFFIX}"):
        if path.is_symlink():
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        updated = text
        for old, new in mapping.items():
            updated = updated.replace(f'"{old}"', f'"{new}"')
        if updated != text:
            atomic_write(path, updated.encode("utf-8"))


def sync_config_key(database: Path) -> bool:
    """Update top-level ``config`` key inside ``database`` to match its current stem."""
    return _ensure_config_key(database, dbase_config_name(database.stem))


# ------------------------------------------------------------------ templates & schedule

def normalize_template_name(raw: str) -> str:
    name = (raw or "").strip()
    if name.lower().endswith(".md"):
        name = name[:-3].strip()
    if not name or name in (".", "..") or name.startswith(".") or any(ch in name for ch in "/\\\0:"):
        raise DocStoreError("模板名称无效（不能包含路径分隔符、冒号或以点开头）。", 400)
    return name


def _templates_dir(cfg_dir: Path) -> Path:
    return cfg_dir / DBASE_TEMPLATES_DIR


def _template_path(cfg_dir: Path, name: str) -> Path:
    return _templates_dir(cfg_dir) / f"{name}.md"


def read_schedules(cfg_dir: Path) -> dict[str, dict[str, str]]:
    meta_path = cfg_dir / DBASE_TEMPLATES_META
    if meta_path.is_symlink():
        return {}
    try:
        data = json.loads(meta_path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, ValueError):
        return {}
    if not isinstance(data, dict):
        return {}
    out: dict[str, dict[str, str]] = {}
    for key, value in data.items():
        if not isinstance(key, str) or not isinstance(value, dict):
            continue
        entry: dict[str, str] = {}
        repeat = value.get("repeat")
        last = value.get("last")
        if isinstance(repeat, str) and repeat in VALID_REPEATS:
            entry["repeat"] = repeat
        if isinstance(last, str) and _DAY.fullmatch(last):
            entry["last"] = last
        if entry:
            out[key] = entry
    return out


def write_schedules(cfg_dir: Path, schedules: dict[str, dict[str, str]]) -> None:
    meta_path = cfg_dir / DBASE_TEMPLATES_META
    cleaned = {key: value for key, value in sorted(schedules.items()) if value}
    if not cleaned:
        if meta_path.exists() and not meta_path.is_symlink():
            meta_path.unlink()
        return
    content = json.dumps(cleaned, ensure_ascii=False, indent=2) + "\n"
    try:
        if meta_path.read_text(encoding="utf-8") == content:
            return
    except (OSError, UnicodeDecodeError):
        pass
    atomic_write(meta_path, content.encode("utf-8"))


def list_templates(database: Path) -> dict[str, Any]:
    cfg_dir = dbase_config_dir(database)
    tdir = _templates_dir(cfg_dir)
    schedules = read_schedules(cfg_dir)
    items: list[dict[str, Any]] = []
    if tdir.is_dir() and not tdir.is_symlink():
        for entry in sorted(tdir.iterdir(), key=lambda p: p.name.lower()):
            if not entry.is_file() or entry.is_symlink() or not is_markdown(entry.name) or entry.name.startswith("."):
                continue
            name = entry.stem
            sched = schedules.get(name, {})
            item: dict[str, Any] = {"name": name, "path": str(entry)}
            if "repeat" in sched:
                item["repeat"] = sched["repeat"]
            if "last" in sched:
                item["last"] = sched["last"]
            items.append(item)
    return {"configDir": str(cfg_dir), "templates": items}


def read_template(database: Path, raw_name: str) -> dict[str, Any]:
    name = normalize_template_name(raw_name)
    cfg_dir = dbase_config_dir(database)
    path = _template_path(cfg_dir, name)
    if not path.is_file() or path.is_symlink():
        raise DocStoreError(f"找不到模板“{name}”。", 404)
    try:
        content = path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        raise DocStoreError(f"无法读取模板“{name}”。", 500) from exc
    sched = read_schedules(cfg_dir).get(name, {})
    result: dict[str, Any] = {"name": name, "path": str(path), "content": content}
    if "repeat" in sched:
        result["repeat"] = sched["repeat"]
    if "last" in sched:
        result["last"] = sched["last"]
    return result


def write_template(scope: "Scope", database: Path, raw_name: str, content: str, *, create_only: bool = False) -> dict[str, Any]:
    name = normalize_template_name(raw_name)
    cfg_dir = Path(ensure_config_dir(scope, database)["configDir"])
    tdir = _templates_dir(cfg_dir)
    tdir.mkdir(exist_ok=True)
    path = _template_path(cfg_dir, name)
    if create_only and os.path.lexists(path):
        raise DocStoreError(f"模板“{name}”已存在，请换一个名称。", 409)
    cleaned = frontmatter.strip_frontmatter_key(content, "_id")
    atomic_write(path, cleaned.encode("utf-8"))
    sched = read_schedules(cfg_dir).get(name, {})
    result: dict[str, Any] = {"name": name, "path": str(path), "content": cleaned}
    if "repeat" in sched:
        result["repeat"] = sched["repeat"]
    if "last" in sched:
        result["last"] = sched["last"]
    return result


def copy_doc_to_template(
    scope: "Scope",
    database: Path,
    source: Path,
    raw_name: str,
    *,
    overwrite: bool = True,
) -> dict[str, Any]:
    """Copy a Markdown record into ``templates/<name>.md``, stripping its document ``_id``."""
    if not source.is_file() or source.is_symlink() or not is_markdown(source.name):
        raise DocStoreError("只能把 Markdown 文档存为模板。", 400)
    try:
        content = source.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        raise DocStoreError("无法读取要复制的文档。", 500) from exc
    return write_template(scope, database, raw_name, content, create_only=not overwrite)


def rename_template(scope: "Scope", database: Path, raw_name: str, raw_new_name: str) -> dict[str, Any]:
    old_name = normalize_template_name(raw_name)
    new_name = normalize_template_name(raw_new_name)
    cfg_dir = Path(ensure_config_dir(scope, database)["configDir"])
    source = _template_path(cfg_dir, old_name)
    if not source.is_file() or source.is_symlink():
        raise DocStoreError(f"找不到模板“{old_name}”。", 404)
    target = _template_path(cfg_dir, new_name)
    if old_name != new_name:
        if os.path.lexists(target) and not (target.exists() and os.path.samefile(source, target)):
            raise DocStoreError(f"模板“{new_name}”已存在，请换一个名称。", 409)
        os.rename(source, target)
        schedules = read_schedules(cfg_dir)
        if old_name in schedules:
            schedules[new_name] = schedules.pop(old_name)
            write_schedules(cfg_dir, schedules)
    sched = read_schedules(cfg_dir).get(new_name, {})
    return {"name": new_name, "path": str(target), **sched}


def delete_template(scope: "Scope", database: Path, raw_name: str) -> dict[str, Any]:
    name = normalize_template_name(raw_name)
    cfg_dir = Path(ensure_config_dir(scope, database)["configDir"])
    target = _template_path(cfg_dir, name)
    if target.is_file() and not target.is_symlink():
        target.unlink()
    schedules = read_schedules(cfg_dir)
    if name in schedules:
        schedules.pop(name, None)
        write_schedules(cfg_dir, schedules)
    return {"deleted": name}


def update_template_schedule(
    scope: "Scope",
    database: Path,
    raw_name: str,
    *,
    repeat: Optional[str] = None,
    last: Optional[str] = None,
    clear_repeat: bool = False,
) -> dict[str, Any]:
    name = normalize_template_name(raw_name)
    cfg_dir = Path(ensure_config_dir(scope, database)["configDir"])
    if not _template_path(cfg_dir, name).is_file():
        raise DocStoreError(f"找不到模板“{name}”。", 404)
    schedules = read_schedules(cfg_dir)
    entry = dict(schedules.get(name, {}))
    if clear_repeat:
        entry.pop("repeat", None)
        entry.pop("last", None)
    elif repeat is not None:
        if repeat not in VALID_REPEATS:
            raise DocStoreError("不支持的重复周期。", 400)
        entry["repeat"] = repeat
        if last is None:
            entry.pop("last", None)
    if last is not None:
        if not _DAY.fullmatch(last):
            raise DocStoreError("日期格式无效。", 400)
        entry["last"] = last
    if entry:
        schedules[name] = entry
    else:
        schedules.pop(name, None)
    write_schedules(cfg_dir, schedules)
    return {"name": name, **entry}


def build_template_markdown(properties: dict[str, Any], body: str) -> str:
    clean_props = {k: v for k, v in (properties or {}).items() if isinstance(k, str) and k != "_id" and v is not None}
    if not clean_props:
        return body or ""
    try:
        import yaml

        front = yaml.safe_dump(clean_props, allow_unicode=True, sort_keys=False).rstrip("\n")
    except ImportError:
        front = "\n".join(f"{k}: {json.dumps(v, ensure_ascii=False)}" for k, v in clean_props.items())
    return f"---\n{front}\n---\n{body or ''}"


def migrate_legacy_templates(scope: "Scope", database: Path, entries: list[dict[str, Any]]) -> dict[str, Any]:
    """Migrate legacy ``schema.templates`` items into clean ``templates/<name>.md`` + ``templates.json``."""
    cfg_dir = Path(ensure_config_dir(scope, database)["configDir"])
    tdir = _templates_dir(cfg_dir)
    tdir.mkdir(exist_ok=True)
    schedules = read_schedules(cfg_dir)
    migrated: list[str] = []
    skipped: list[str] = []
    schedules_changed = False
    for item in entries:
        if not isinstance(item, dict) or not isinstance(item.get("name"), str):
            continue
        try:
            name = normalize_template_name(item["name"])
        except DocStoreError:
            skipped.append(str(item.get("name")))
            continue
        target = _template_path(cfg_dir, name)
        if not os.path.lexists(target):
            props = item.get("properties") if isinstance(item.get("properties"), dict) else {}
            body = item.get("body") if isinstance(item.get("body"), str) else ""
            atomic_write(target, build_template_markdown(props, body).encode("utf-8"))
            migrated.append(name)
        else:
            skipped.append(name)
        repeat = item.get("repeat")
        last = item.get("last")
        if name not in schedules and isinstance(repeat, str) and repeat in VALID_REPEATS:
            sched: dict[str, str] = {"repeat": repeat}
            if isinstance(last, str) and _DAY.fullmatch(last):
                sched["last"] = last
            schedules[name] = sched
            schedules_changed = True
    if schedules_changed:
        write_schedules(cfg_dir, schedules)
    return {"configDir": str(cfg_dir), "migrated": migrated, "skipped": skipped}
