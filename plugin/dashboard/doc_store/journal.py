"""Audit trail of what the index layer changed on its own, kept at ``<root>/.daydayos/journal.jsonl``."""

from __future__ import annotations

import json
import time
from pathlib import Path

from .rules import STATE_DIR

MAX_LINES = 2000
KEEP_LINES = 1000


def _file(root: Path) -> Path:
    return root / STATE_DIR / "journal.jsonl"


def log(root: Path, op: str, detail: dict, result: str = "ok") -> None:
    """Append one record. A journal that cannot be written never blocks the change it describes."""
    record = {"时间": int(time.time() * 1000), "操作": op, "结果": result, **detail}
    try:
        path = _file(root)
        path.parent.mkdir(exist_ok=True)
        with path.open("a", encoding="utf-8") as stream:
            stream.write(json.dumps(record, ensure_ascii=False) + "\n")
        if path.stat().st_size > MAX_LINES * 200:
            lines = path.read_text(encoding="utf-8").splitlines()
            if len(lines) > MAX_LINES:
                path.write_text("\n".join(lines[-KEEP_LINES:]) + "\n", encoding="utf-8")
    except OSError:
        pass


def read(root: Path, limit: int = 50) -> list[dict]:
    try:
        lines = _file(root).read_text(encoding="utf-8").splitlines()
    except (OSError, UnicodeDecodeError):
        return []
    records = []
    for line in lines[-limit:]:
        try:
            records.append(json.loads(line))
        except ValueError:
            continue
    return list(reversed(records))
