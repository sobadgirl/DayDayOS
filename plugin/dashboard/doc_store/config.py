"""``.config.yaml``: what one folder knows about itself (hidden folder-level config).

``属于`` is the ``_id`` of the document this folder belongs to (an empty value means "no document, do not
claim me"); ``顺序`` lists its contents in the order the user arranged them (documents by id, other files
by name); ``排除`` (project root only) adds file names that must never receive an ``_id``. Legacy
``_config.yaml`` is still read as a fallback and migrated to ``.config.yaml`` on reconcile / write.
This file is NOT for ``.dbase`` companion settings (those live in ``.<stem>_dbase_config/``).
"""

from __future__ import annotations

import copy
import json
import os
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .fsutil import atomic_write
from .rules import CONFIG_NAME, LEGACY_CONFIG_NAME

OWNER, ORDER, EXCLUDE, MIX, SORT = "属于", "顺序", "排除", "混排", "排序"
VALID_SORTS = ("name_asc", "name_desc", "mtime_desc", "mtime_asc", "type", "custom")


@dataclass
class FolderConfig:
    owner_id: str | None = None
    order: list[str] = field(default_factory=list)
    exclude: list[str] = field(default_factory=list)
    mix: bool = False
    sort: str | None = None
    extra: dict[str, Any] = field(default_factory=dict)
    declined: bool = False  # 属于 is written but empty: the user said this folder is nobody's

    def empty(self) -> bool:
        return not (self.owner_id or self.declined or self.order or self.exclude or self.mix or self.sort or self.extra)


def _scalar(raw: str) -> Any:
    raw = raw.strip()
    if raw[:1] == '"':
        try:
            return json.loads(raw)
        except ValueError:
            return raw.strip('"')
    if raw[:1] == "'" and raw[-1:] == "'" and len(raw) >= 2:
        return raw[1:-1]
    if raw == "true":
        return True
    if raw == "false":
        return False
    if raw in ("", "~", "null"):
        return None
    return raw


def _fallback_parse(text: str) -> dict:
    """The subset this module writes: ``key: value`` and ``key:`` followed by ``- item`` lines."""
    data: dict[str, Any] = {}
    key = None
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if stripped.startswith("- ") and key is not None:
            data.setdefault(key, [])
            if isinstance(data[key], list):
                data[key].append(_scalar(stripped[2:]))
        elif ":" in stripped and not line.startswith(" "):
            name, _, rest = stripped.partition(":")
            key = name.strip()
            data[key] = _scalar(rest) if rest.strip() else []
    return data


def _mapping(text: str) -> dict | None:
    """The file as a mapping (empty for a blank or comment-only file), or ``None`` when it cannot be read as one."""
    try:
        import yaml

        data = yaml.safe_load(text)
    except ImportError:
        data = _fallback_parse(text)
    except Exception:  # noqa: BLE001 - a broken hand edit must not stop the folder from working
        return None
    if data is None:
        return {}
    return data if isinstance(data, dict) else None


def parse(text: str) -> FolderConfig:
    data = _mapping(text)
    if data is None:
        return FolderConfig()
    declined = OWNER in data and data[OWNER] in (None, "", [])
    owner = data.pop(OWNER, None)
    order = data.pop(ORDER, None)
    exclude = data.pop(EXCLUDE, None)
    mix_raw = data.pop(MIX, None)
    sort_raw = data.pop(SORT, None)
    sort_value = str(sort_raw) if isinstance(sort_raw, str) and sort_raw in VALID_SORTS else None
    return FolderConfig(
        owner_id=str(owner) if owner not in (None, "", []) else None,
        order=[str(item) for item in order if item is not None] if isinstance(order, list) else [],
        exclude=[str(item) for item in exclude if item is not None] if isinstance(exclude, list) else [],
        mix=mix_raw is True or str(mix_raw).lower() == "true",
        sort=sort_value,
        extra=data,
        declined=declined,
    )


def dump(config: FolderConfig) -> str:
    lines: list[str] = []
    quote = lambda value: json.dumps(value, ensure_ascii=False)
    if config.owner_id or config.declined:
        lines.append(f"{OWNER}: {quote(config.owner_id or '')}")
    if config.mix:
        lines.append(f"{MIX}: true")
    if config.sort in VALID_SORTS:
        lines.append(f"{SORT}: {quote(config.sort)}")
    for key, items in ((ORDER, config.order), (EXCLUDE, config.exclude)):
        if items:
            lines.append(f"{key}:")
            lines.extend(f"  - {quote(item)}" for item in items)
    for key, value in config.extra.items():
        lines.append(f"{key}: {json.dumps(value, ensure_ascii=False)}")
    return "\n".join(lines) + "\n" if lines else ""


def _config_path(folder: Path) -> Path:
    current = folder / CONFIG_NAME
    if current.exists() or current.is_symlink():
        return current
    legacy = folder / LEGACY_CONFIG_NAME
    if legacy.exists() and not legacy.is_symlink():
        return legacy
    return current


_OWNER_CACHE_LIMIT = 4096
_READ_CACHE_LIMIT = 4096
_cache_lock = threading.Lock()
_owner_cache: dict[str, tuple[int, int, str | None]] = {}
_read_cache: dict[str, tuple[int, int, FolderConfig]] = {}


def _clone_config(cfg: FolderConfig) -> FolderConfig:
    return FolderConfig(
        owner_id=cfg.owner_id,
        order=list(cfg.order),
        exclude=list(cfg.exclude),
        mix=cfg.mix,
        sort=cfg.sort,
        extra=copy.deepcopy(cfg.extra),
        declined=cfg.declined,
    )


def _invalidate(folder: Path) -> None:
    keys = (str(folder / CONFIG_NAME), str(folder / LEGACY_CONFIG_NAME))
    with _cache_lock:
        for key in keys:
            _owner_cache.pop(key, None)
            _read_cache.pop(key, None)


def migrate_legacy(folder: Path) -> bool:
    """Rename legacy ``_config.yaml`` to hidden ``.config.yaml`` when no ``.config.yaml`` exists yet."""
    current = folder / CONFIG_NAME
    legacy = folder / LEGACY_CONFIG_NAME
    if current.exists() or current.is_symlink() or not legacy.exists() or legacy.is_symlink():
        return False
    try:
        os.rename(legacy, current)
        _invalidate(folder)
        return True
    except OSError:
        return False


def read_owner_id(folder: Path) -> str | None:
    """Fast cached read of a folder's ``属于`` owner id, avoiding repeated YAML parsing on large trees."""
    path = folder / CONFIG_NAME
    try:
        info = path.stat()
    except OSError:
        path = folder / LEGACY_CONFIG_NAME
        try:
            info = path.stat()
        except OSError:
            return None
    key = str(path)
    stamp = (info.st_mtime_ns, info.st_size)
    with _cache_lock:
        cached = _owner_cache.get(key)
        if cached is not None and cached[0] == stamp[0] and cached[1] == stamp[1]:
            return cached[2]
    try:
        owner = parse(path.read_text(encoding="utf-8")).owner_id
    except (OSError, UnicodeDecodeError):
        return None
    with _cache_lock:
        if len(_owner_cache) >= _OWNER_CACHE_LIMIT:
            _owner_cache.clear()
        _owner_cache[key] = (stamp[0], stamp[1], owner)
    return owner


def read(folder: Path) -> FolderConfig:
    path = _config_path(folder)
    try:
        info = path.stat()
    except OSError:
        return FolderConfig()
    key = str(path)
    stamp = (info.st_mtime_ns, info.st_size)
    with _cache_lock:
        cached = _read_cache.get(key)
        if cached is not None and cached[0] == stamp[0] and cached[1] == stamp[1]:
            return _clone_config(cached[2])
    try:
        cfg = parse(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError):
        return FolderConfig()
    with _cache_lock:
        if len(_read_cache) >= _READ_CACHE_LIMIT:
            _read_cache.clear()
        _read_cache[key] = (stamp[0], stamp[1], cfg)
    return _clone_config(cfg)


def claim(folder: Path, owner_id: str) -> bool:
    """Record that ``folder`` belongs to ``owner_id`` without disturbing anything already written there.

    Refuses when the file already says something about 属于 (also an empty value), or cannot be read as this
    module's kind of file, so a hand-written one is never overwritten.
    """
    path = folder / CONFIG_NAME
    legacy = folder / LEGACY_CONFIG_NAME
    source = _config_path(folder)
    if path.is_symlink() or (source == legacy and legacy.is_symlink()):
        return False
    try:
        raw = source.read_bytes() if source.exists() else b""
        text = raw.decode("utf-8").removeprefix("\ufeff")
    except (OSError, UnicodeDecodeError):
        return False
    existing = _mapping(text)
    if existing is None or OWNER in existing:
        return False
    newline = "\r\n" if b"\r\n" in raw else "\n"
    updated = f"{OWNER}: {json.dumps(owner_id, ensure_ascii=False)}{newline}{text}"
    if parse(updated).owner_id != owner_id:  # e.g. a leading ``---`` would make two documents of it
        return False
    atomic_write(path, updated.encode("utf-8"))
    if source == legacy and legacy.exists() and not legacy.is_symlink():
        legacy.unlink(missing_ok=True)
    _invalidate(folder)
    return True


def write(folder: Path, config: FolderConfig) -> bool:
    """Write ``.config.yaml``; returns whether the file changed. Removes legacy ``_config.yaml`` once migrated."""
    path = folder / CONFIG_NAME
    legacy = folder / LEGACY_CONFIG_NAME
    text = dump(config)
    try:
        current = path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        current = None
    removed_legacy = False
    if text == "":
        changed = False
        if current is not None:
            path.unlink()
            changed = True
        if legacy.exists() and not legacy.is_symlink():
            legacy.unlink()
            changed = True
        if changed:
            _invalidate(folder)
        return changed
    if current != text:
        atomic_write(path, text.encode("utf-8"))
        changed = True
    else:
        changed = False
    if legacy.exists() and not legacy.is_symlink():
        legacy.unlink()
        removed_legacy = True
    if changed or removed_legacy:
        _invalidate(folder)
    return changed or removed_legacy
