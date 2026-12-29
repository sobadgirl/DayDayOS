"""Audit trail of what the index layer changed on its own, stored in local ``logs.sqlite``.

New writes never touch ``<root>/.daydayos/journal.jsonl`` and store relative POSIX paths only. Reading merges
records from ``logs.sqlite`` with any legacy ``<root>/.daydayos/journal.jsonl`` file that may still exist.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

from . import local_store
from .rules import STATE_DIR
from .task_store import TaskStore


def _legacy_file(root: Path) -> Path:
    return root / STATE_DIR / "journal.jsonl"


def _relativize(value: Any, root_real: Path) -> Any:
    if isinstance(value, Path):
        value = str(value)
    if isinstance(value, str):
        if os.path.isabs(value):
            try:
                norm = Path(os.path.normpath(value))
                if norm == root_real:
                    return "."
                if norm.is_relative_to(root_real):
                    return norm.relative_to(root_real).as_posix()
                real = Path(os.path.realpath(value))
                if real == root_real:
                    return "."
                if real.is_relative_to(root_real):
                    return real.relative_to(root_real).as_posix()
            except OSError:
                return value
        return value
    if isinstance(value, list):
        return [_relativize(item, root_real) for item in value]
    if isinstance(value, tuple):
        return [_relativize(item, root_real) for item in value]
    if isinstance(value, dict):
        return {k: _relativize(v, root_real) for k, v in value.items()}
    return value


def _pick_path(detail: dict) -> str:
    for key in ("路径", "到", "文档", "文件夹", "数据库", "目标", "项目", "从"):
        val = detail.get(key)
        if isinstance(val, str) and val:
            return val
        if isinstance(val, list) and val and isinstance(val[0], str):
            return val[0]
    return ""


def _existing_project_folder(root: Path) -> Path | None:
    root_real = Path(os.path.realpath(root))
    project_id = local_store._read_id(root_real)
    if project_id is not None:
        folder = local_store.db_home() / project_id
        if local_store.location_of(folder) == root_real:
            return folder
    for folder in local_store._folders():
        if local_store.location_of(folder) == root_real:
            return folder
    return None


def log(root: Path, op: str, detail: dict, result: str = "ok") -> None:
    """Append one automatic record to ``logs.sqlite``. Failures never block the change it describes."""
    try:
        root_real = Path(os.path.realpath(root))
        rel_detail = _relativize(detail or {}, root_real)
        path = _pick_path(rel_detail)
        payload = dict(rel_detail)
        if result != "ok":
            payload["结果"] = result
        note = json.dumps(payload, ensure_ascii=False, separators=(",", ":")) if payload else None
        TaskStore(local_store.project_for(root_real).folder).record_journal(op, path, note)
    except Exception:  # noqa: BLE001 - journaling must never break file operations
        pass


def read(root: Path, limit: int = 50) -> list[dict]:
    cap = max(1, int(limit or 50))
    records: list[dict] = []
    folder = _existing_project_folder(root)
    if folder is not None and (folder / "logs.sqlite").is_file():
        try:
            for item in TaskStore(folder).automatic_records(cap):
                note = item.get("说明")
                if isinstance(note, str) and note.startswith("{"):
                    try:
                        extra = json.loads(note)
                    except ValueError:
                        extra = None
                    if isinstance(extra, dict):
                        merged = {**extra, "时间": item["时间"], "操作": item["操作"], "结果": extra.get("结果", item["结果"])}
                        if item.get("路径") and "路径" not in merged:
                            merged["路径"] = item["路径"]
                        records.append(merged)
                        continue
                records.append(item)
        except Exception:  # noqa: BLE001
            pass

    legacy = _legacy_file(root)
    if legacy.is_file():
        try:
            lines = legacy.read_text(encoding="utf-8").splitlines()
            for line in lines[-cap:]:
                try:
                    entry = json.loads(line)
                except ValueError:
                    continue
                if isinstance(entry, dict):
                    records.append(entry)
        except (OSError, UnicodeDecodeError):
            pass

    records.sort(key=lambda item: int(item.get("时间") or 0), reverse=True)
    return records[:cap]
