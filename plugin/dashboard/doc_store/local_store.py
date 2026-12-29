"""Where this computer keeps its own databases and log files for a project. Nothing here is synced.

``<home>/db/<project id>/`` holds one project's databases, ``<home>/logs/`` the plain log files. The project id
lives in ``<root>/.daydayos/config.yaml`` (migrated from legacy ``project.json``) and travels with the folder,
so a moved project finds its databases again.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

from . import config as folder_config
from .errors import DocStoreError
from .fsutil import atomic_write
from .ids import new_id, valid_id
from .rules import STATE_DIR
from .run_lock import RunLock

PROJECT_NAME = "config.yaml"
LEGACY_PROJECT_NAME = "project.json"
LOCATION_NAME = "location.json"  # the only absolute path kept anywhere; it never leaves this computer
_ID_LINE_RE = re.compile(r"^id[ \t]*:.*$", re.MULTILINE)


@dataclass(frozen=True)
class Project:
    id: str
    root: Path
    folder: Path


def home() -> Path:
    """``DAYDAYOS_HOME``, else ``%LOCALAPPDATA%\\DayDayOS`` on Windows and ``~/.daydayos`` everywhere else."""
    override = os.environ.get("DAYDAYOS_HOME")
    if override:
        return Path(override).expanduser()
    if sys.platform == "win32":
        base = os.environ.get("LOCALAPPDATA")
        return (Path(base) if base else Path.home() / "AppData" / "Local") / "DayDayOS"
    return Path.home() / ".daydayos"


def db_home() -> Path:
    return home() / "db"


def log_home() -> Path:
    return home() / "logs"


def _read(path: Path, key: str) -> Optional[str]:
    try:
        value = json.loads(path.read_text(encoding="utf-8")).get(key)
    except (OSError, ValueError, AttributeError):
        return None
    return value if isinstance(value, str) and value else None


def _read_yaml_id(path: Path) -> Optional[str]:
    try:
        data = folder_config._mapping(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError):
        return None
    if not isinstance(data, dict):
        return None
    value = data.get("id")
    return value if isinstance(value, str) and valid_id(value) else None


def _read_id(root: Path, *, allow_legacy: bool = True) -> Optional[str]:
    value = _read_yaml_id(root / STATE_DIR / PROJECT_NAME)
    if value is not None or not allow_legacy:
        return value
    legacy = _read(root / STATE_DIR / LEGACY_PROJECT_NAME, "id")
    return legacy if valid_id(legacy) else None


def _write_id(root: Path, project_id: str) -> bool:
    path = root / STATE_DIR / PROJECT_NAME
    id_line = f"id: {json.dumps(project_id)}"
    try:
        path.parent.mkdir(exist_ok=True)
        existing = path.read_text(encoding="utf-8") if path.is_file() else ""
        if existing and folder_config._mapping(existing) is not None:
            if _ID_LINE_RE.search(existing):
                text = _ID_LINE_RE.sub(id_line, existing, count=1)
            else:
                sep = "" if existing.endswith(("\n", "\r")) else "\n"
                text = f"{existing}{sep}{id_line}\n"
        else:
            from .settings import default_config_yaml
            text = default_config_yaml(project_id)
        atomic_write(path, text.encode("utf-8"))
        legacy = root / STATE_DIR / LEGACY_PROJECT_NAME
        if legacy.is_file() and valid_id(_read(legacy, "id")):
            try:
                legacy.unlink()
            except OSError:
                pass
    except (OSError, UnicodeDecodeError):
        return False
    return True


def location_of(folder: Path) -> Optional[Path]:
    value = _read(folder / LOCATION_NAME, "path")
    return Path(value) if value else None


def _folders() -> list[Path]:
    try:
        return sorted(item for item in db_home().iterdir() if item.is_dir())
    except OSError:
        return []


def _same(left: Path, right: Path) -> bool:
    try:
        return left == right or os.path.samefile(left, right)
    except OSError:
        return False


def project_for(root: Path) -> Project:
    """The project at ``root``, giving it an id the first time and a new one when it is a copy of another."""
    root = Path(os.path.realpath(root))
    project_id = _read_id(root, allow_legacy=False)
    if project_id is None or location_of(db_home() / project_id) != root:
        db_home().mkdir(parents=True, exist_ok=True)
        lock = RunLock(db_home() / "projects.lock")  # processes meeting a new project together must agree on its id
        if not lock.acquire(wait=10):
            raise DocStoreError("本机项目登记正忙，请稍后再试。", 503)
        try:
            project_id = _register(root)
        finally:
            lock.release()
    return Project(project_id, root, db_home() / project_id)


def _register(root: Path) -> str:
    yaml_id = _read_id(root, allow_legacy=False)
    project_id = yaml_id if yaml_id is not None else _read_id(root, allow_legacy=True)
    known = next((folder for folder in _folders() if location_of(folder) == root), None)
    if project_id is not None:
        previous = location_of(db_home() / project_id)
        if previous is not None and not _same(previous, root) and _read_id(previous) == project_id:
            project_id = _assign(root, new_id())  # the other folder is still there with this id, so this one is a copy
        elif yaml_id is None:
            project_id = _assign(root, project_id)  # migrate legacy project.json into config.yaml
    elif known is not None:
        project_id = _assign(root, known.name)  # a lost or half-synced config.yaml must not cost the databases
    else:
        project_id = _assign(root, new_id())
    folder = db_home() / project_id
    if known is not None and known != folder and not folder.exists():
        try:
            known.rename(folder)  # another computer's id for this folder won the sync: the databases here follow it
        except OSError:
            pass  # in use on Windows; a new set is started instead
    folder.mkdir(exist_ok=True)
    if location_of(folder) != root:
        atomic_write(folder / LOCATION_NAME, (json.dumps({"path": str(root)}, ensure_ascii=False) + "\n").encode())
    return project_id


def _assign(root: Path, project_id: str) -> str:
    """Write the id into the project; a folder that cannot be written to is known by its place instead."""
    return project_id if _write_id(root, project_id) else "path-" + hashlib.sha256(str(root).encode()).hexdigest()[:16]


def overlapping(project: Project) -> list[Path]:
    """Database folders of this project and of every known project inside or around it, in one fixed order.

    They share ``.files.jsonl``, so only one of them may scan at a time.
    """
    found = {project.folder}
    for folder in _folders():
        place = location_of(folder)
        if place is not None and (place.is_relative_to(project.root) or project.root.is_relative_to(place)):
            found.add(folder)
    return sorted(found)
