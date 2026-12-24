"""Path rules shared by the plugin API and the command line: everything stays inside the project folders."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Callable, Iterator, Optional

from .errors import DocStoreError

Deny = Callable[[Path], bool]


def roots_of(folders: list[str]) -> list[Path]:
    roots = [Path(os.path.realpath(os.path.expanduser(folder))) for folder in folders]
    return [root for root in roots if root.is_dir() and root != Path(root.anchor)]


def inside(path: Path, roots: list[Path], allow_root: bool = False) -> Optional[Path]:
    """The project root ``path`` is within; the root folder itself only counts when ``allow_root`` (listing, ordering)."""
    return next((root for root in roots if (allow_root or path != root) and path.is_relative_to(root)), None)


def resolve(raw: str, roots: list[Path], action: str = "移动", allow_root: bool = False) -> Path:
    """An absolute path with its parent's symlinks resolved, required to stay inside the project.

    The project's top folder is refused unless ``allow_root``: it may be listed and ordered, never moved,
    copied or trashed.
    """
    if not raw or "\0" in raw or not os.path.isabs(raw):
        raise DocStoreError("路径无效。", 400)
    clean = Path(os.path.normpath(raw))
    path = Path(os.path.realpath(clean.parent)) / clean.name
    if os.path.realpath(clean) in {os.path.realpath(root) for root in roots}:
        path = Path(os.path.realpath(clean))  # the root itself: its parent is outside the project
    if not inside(path, roots, allow_root):
        raise DocStoreError(f"只能{action}当前项目目录里的文件。", 403)
    return path


def walk(folder: Path) -> Iterator[Path]:
    for current, directories, files in os.walk(folder, followlinks=False):
        for name in (*directories, *files):
            yield Path(current) / name


def check_target_parent(target: Path) -> None:
    parent = target.parent
    while not parent.exists():
        parent = parent.parent
    if not parent.is_dir():
        raise DocStoreError("目标上级不是文件夹。", 400)


def free(target: Path, source: Path) -> bool:
    """Whether ``target`` is unused; a case-only rename on a case-insensitive disk "exists" as the source itself."""
    return not os.path.lexists(target) or (target.exists() and source.exists() and os.path.samefile(source, target))
