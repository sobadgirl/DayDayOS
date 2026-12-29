"""Per-project and per-computer settings for file indexing (``index``) and semantic vectors (``vector``).

Storage split (explicitly requested by user):
- Project defaults live in ``<root>/.daydayos/config.yaml`` under ``index:`` and ``vector:`` keys (synced).
- Personal per-computer overrides live in ``<DAYDAYOS_HOME>/db/<project_id>/settings.json`` (never synced).

Merge precedence: ``DEFAULT_SETTINGS`` <- ``.daydayos/config.yaml`` <- ``~/.daydayos/db/<id>/settings.json``.
"""

from __future__ import annotations

import copy
import json
import os
from pathlib import Path
from typing import Any, Optional

from . import local_store
from .fsutil import atomic_write
from .rules import STATE_DIR, builtin_excludes

LOCAL_SETTINGS_NAME = "settings.json"
PROJECT_CONFIG_NAME = "config.yaml"

SUPPORTED_FTS_TYPES: tuple[str, ...] = ("md", "txt", "word", "ppt", "pdf")
SUPPORTED_VECTOR_TYPES: tuple[str, ...] = ("md", "txt", "word", "ppt", "pdf", "image", "audio", "video")
VALID_OVER_LIMIT = ("skip", "truncate", "unlimited")
VALID_SORT_WITHIN = ("mtime_desc", "size_asc", "path_asc")
VALID_TYPE_ORDERS = ("text", "image", "pdf", "audio", "video")
DEFAULT_TYPE_ORDER: list[str] = ["text", "image", "pdf", "audio", "video"]

DEFAULT_SETTINGS: dict[str, dict[str, Any]] = {
    "index": {
        "autoRun": True,
        "autoStamp": True,
        "ftsTypes": list(SUPPORTED_FTS_TYPES),
        "excludeDirs": [],
        "extraStampExcludes": [],
    },
    "vector": {
        "autoRun": True,
        "types": ["md", "txt", "word", "ppt", "pdf", "image", "audio"],
        "typeOrder": list(DEFAULT_TYPE_ORDER),
        "sortWithin": "mtime_desc",
        "maxVideoMinutes": 30,
        "videoOverLimit": "skip",
        "maxVideoMB": 500,
        "videoWindowSec": 30,
        "maxAudioMinutes": 60,
        "audioOverLimit": "skip",
        "maxAudioMB": 50,
        "maxPdfPages": None,
        "minImagePx": 128,
        "excludeDirs": [],
    },
}

_EXT_TO_TYPE = {
    ".md": "md",
    ".markdown": "md",
    ".txt": "txt",
    ".docx": "word",
    ".pptx": "ppt",
    ".pdf": "pdf",
    ".png": "image",
    ".jpg": "image",
    ".jpeg": "image",
    ".webp": "image",
    ".bmp": "image",
    ".mp3": "audio",
    ".wav": "audio",
    ".m4a": "audio",
    ".aac": "audio",
    ".flac": "audio",
    ".ogg": "audio",
    ".mp4": "video",
    ".mov": "video",
    ".webm": "video",
    ".mkv": "video",
    ".avi": "video",
    ".m4v": "video",
}


def _clean_dirs(raw: Any) -> list[str]:
    if not isinstance(raw, list):
        return []
    out: list[str] = []
    seen: set[str] = set()
    for item in raw:
        if not isinstance(item, str):
            continue
        norm = item.replace("\\", "/").strip().strip("/")
        if norm and norm not in seen:
            seen.add(norm)
            out.append(norm)
    return out[:200]


def _clean_names(raw: Any) -> list[str]:
    if not isinstance(raw, list):
        return []
    out: list[str] = []
    seen: set[str] = set()
    for item in raw:
        if not isinstance(item, str):
            continue
        val = item.strip().lower()
        if val and val not in seen:
            seen.add(val)
            out.append(val)
    return out[:200]


def _opt_pos_number(raw: Any, *, max_val: int) -> Optional[int]:
    if raw is None or raw == "" or raw is False:
        return None
    try:
        num = int(float(raw))
    except (TypeError, ValueError):
        return None
    if num <= 0:
        return None
    return min(num, max_val)


def sanitize_section(section: str, raw: Any) -> dict[str, Any]:
    """Validate and normalize only the recognized keys for ``index`` or ``vector``."""
    if not isinstance(raw, dict):
        return {}
    out: dict[str, Any] = {}
    if section == "index":
        if "autoRun" in raw:
            out["autoRun"] = bool(raw["autoRun"])
        if "autoStamp" in raw:
            out["autoStamp"] = bool(raw["autoStamp"])
        if "ftsTypes" in raw and isinstance(raw["ftsTypes"], list):
            out["ftsTypes"] = [t for t in SUPPORTED_FTS_TYPES if t in raw["ftsTypes"]]
        if "excludeDirs" in raw:
            out["excludeDirs"] = _clean_dirs(raw["excludeDirs"])
        if "extraStampExcludes" in raw:
            out["extraStampExcludes"] = _clean_names(raw["extraStampExcludes"])
        return out

    if section == "vector":
        if "autoRun" in raw:
            out["autoRun"] = bool(raw["autoRun"])
        if "types" in raw and isinstance(raw["types"], list):
            out["types"] = [t for t in SUPPORTED_VECTOR_TYPES if t in raw["types"]]
        if "typeOrder" in raw and isinstance(raw["typeOrder"], list):
            ordered = [str(t) for t in raw["typeOrder"] if str(t) in VALID_TYPE_ORDERS]
            seen = set(ordered)
            ordered.extend(t for t in DEFAULT_TYPE_ORDER if t not in seen)
            out["typeOrder"] = ordered
        if "sortWithin" in raw and str(raw["sortWithin"]) in VALID_SORT_WITHIN:
            out["sortWithin"] = str(raw["sortWithin"])
        if "maxVideoMinutes" in raw:
            out["maxVideoMinutes"] = _opt_pos_number(raw["maxVideoMinutes"], max_val=1440)
        if "videoOverLimit" in raw and str(raw["videoOverLimit"]) in VALID_OVER_LIMIT:
            out["videoOverLimit"] = str(raw["videoOverLimit"])
        if "maxVideoMB" in raw:
            out["maxVideoMB"] = _opt_pos_number(raw["maxVideoMB"], max_val=100_000)
        if "videoWindowSec" in raw:
            out["videoWindowSec"] = 60 if str(raw["videoWindowSec"]) == "60" else 30
        if "maxAudioMinutes" in raw:
            out["maxAudioMinutes"] = _opt_pos_number(raw["maxAudioMinutes"], max_val=1440)
        if "audioOverLimit" in raw and str(raw["audioOverLimit"]) in VALID_OVER_LIMIT:
            out["audioOverLimit"] = str(raw["audioOverLimit"])
        if "maxAudioMB" in raw:
            out["maxAudioMB"] = _opt_pos_number(raw["maxAudioMB"], max_val=100_000)
        if "maxPdfPages" in raw:
            out["maxPdfPages"] = _opt_pos_number(raw["maxPdfPages"], max_val=10_000)
        if "minImagePx" in raw:
            val = _opt_pos_number(raw["minImagePx"], max_val=4096)
            out["minImagePx"] = val if val is not None else 0
        if "excludeDirs" in raw:
            out["excludeDirs"] = _clean_dirs(raw["excludeDirs"])
        return out
    return {}


def _read_yaml_file(path: Path) -> dict[str, Any]:
    if not path.is_file():
        return {}
    try:
        text = path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return {}
    try:
        import yaml  # type: ignore[import-not-found]
        data = yaml.safe_load(text)
        return data if isinstance(data, dict) else {}
    except Exception:  # noqa: BLE001
        return {}


def default_config_yaml(project_id: str) -> str:
    """Render default ``.daydayos/config.yaml`` (vector autoRun on, video & large files off)."""
    id_line = f"id: {json.dumps(project_id)}\n"
    payload: dict[str, Any] = {
        "index": copy.deepcopy(DEFAULT_SETTINGS["index"]),
        "vector": copy.deepcopy(DEFAULT_SETTINGS["vector"]),
    }
    try:
        import yaml  # type: ignore[import-not-found]
        return id_line + yaml.safe_dump(payload, allow_unicode=True, sort_keys=False)
    except Exception:  # noqa: BLE001 - fallback when PyYAML is unavailable in minimal test envs
        return id_line


def _write_yaml_file(path: Path, data: dict[str, Any]) -> None:
    import yaml  # type: ignore[import-not-found]
    path.parent.mkdir(parents=True, exist_ok=True)
    dumped = yaml.safe_dump(data, allow_unicode=True, sort_keys=False)
    atomic_write(path, dumped.encode("utf-8"))


def _local_path(root: Path) -> Path:
    return local_store.project_for(root).folder / LOCAL_SETTINGS_NAME


def _project_config_path(root: Path) -> Path:
    return Path(os.path.realpath(root)) / STATE_DIR / PROJECT_CONFIG_NAME


def _read_local(root: Path) -> dict[str, Any]:
    path = _local_path(root)
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def load_settings(root: Path) -> dict[str, Any]:
    """Return ``effective``, ``projectDefaults``, ``localOverrides``, and ``hasLocalOverride``."""
    root = Path(os.path.realpath(root))
    proj_raw = _read_yaml_file(_project_config_path(root))
    local_raw = _read_local(root)

    proj_defaults: dict[str, dict[str, Any]] = {}
    local_overrides: dict[str, dict[str, Any]] = {}
    effective: dict[str, dict[str, Any]] = {}

    for section in ("index", "vector"):
        p_sec = sanitize_section(section, proj_raw.get(section))
        l_sec = sanitize_section(section, local_raw.get(section))
        merged = copy.deepcopy(DEFAULT_SETTINGS[section])
        merged.update(p_sec)
        merged.update(l_sec)
        proj_defaults[section] = p_sec
        local_overrides[section] = l_sec
        effective[section] = merged

    return {
        "effective": effective,
        "projectDefaults": proj_defaults,
        "localOverrides": local_overrides,
        "hasLocalOverride": {
            "index": bool(local_overrides["index"]),
            "vector": bool(local_overrides["vector"]),
        },
        "supported": {
            "ftsTypes": list(SUPPORTED_FTS_TYPES),
            "vectorTypes": list(SUPPORTED_VECTOR_TYPES),
            "typeOrder": list(DEFAULT_TYPE_ORDER),
        },
        "builtinExcludes": builtin_excludes(),
    }


def save_settings(root: Path, section: str, patch: dict[str, Any], *, target: str = "local") -> dict[str, Any]:
    """Save validated settings either to ``~/.daydayos/db/<id>/settings.json`` (local) or ``.daydayos/config.yaml`` (project)."""
    if section not in ("index", "vector"):
        raise ValueError(f"Unknown settings section: {section}")
    clean = sanitize_section(section, patch)
    root = Path(os.path.realpath(root))
    if target == "project":
        cfg_path = _project_config_path(root)
        # Ensure project id exists first via project_for(root).
        proj_id = local_store.project_for(root).id
        existing = _read_yaml_file(cfg_path)
        existing.setdefault("id", proj_id)
        existing[section] = clean
        _write_yaml_file(cfg_path, existing)
    else:
        local_path = _local_path(root)
        existing = _read_local(root)
        existing[section] = clean
        local_path.parent.mkdir(parents=True, exist_ok=True)
        atomic_write(local_path, (json.dumps(existing, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))
    return load_settings(root)


def reset_local(root: Path, section: str) -> dict[str, Any]:
    """Remove per-computer override for ``section`` so the project default / built-in default applies."""
    if section not in ("index", "vector"):
        raise ValueError(f"Unknown settings section: {section}")
    local_path = _local_path(root)
    existing = _read_local(root)
    if section in existing:
        existing.pop(section, None)
        if existing:
            atomic_write(local_path, (json.dumps(existing, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))
        elif local_path.is_file():
            try:
                local_path.unlink()
            except OSError:
                pass
    return load_settings(root)


def is_excluded_rel(rel_path: str, exclude_dirs: list[str]) -> bool:
    if not exclude_dirs:
        return False
    norm = rel_path.replace("\\", "/").lstrip("/")
    for raw in exclude_dirs:
        prefix = raw.replace("\\", "/").strip().strip("/")
        if not prefix:
            continue
        if norm == prefix or norm.startswith(f"{prefix}/"):
            return True
    return False


def type_key_for(path_or_name: str) -> Optional[str]:
    return _EXT_TO_TYPE.get(Path(path_or_name).suffix.lower())


def fts_type_enabled(path_or_name: str, idx_cfg: dict[str, Any]) -> bool:
    tkey = type_key_for(path_or_name)
    if tkey is None:
        return False
    return tkey in (idx_cfg.get("ftsTypes") or SUPPORTED_FTS_TYPES)


def vector_type_enabled(path_or_name: str, vec_cfg: dict[str, Any]) -> bool:
    tkey = type_key_for(path_or_name)
    if tkey is None:
        return False
    return tkey in (vec_cfg.get("types") or SUPPORTED_VECTOR_TYPES)
