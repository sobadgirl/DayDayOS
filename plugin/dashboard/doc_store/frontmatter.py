"""Front matter handling that touches as little of the file as possible.

Only ``_id`` is ours. YAML is read with PyYAML. Writing inserts or replaces that single line, keeping
the rest of the file exactly as it was, then re-reads the result; styles where one line cannot be spliced
in are rewritten by ruamel.yaml (both ship with Hermes). If neither keeps every property, nothing is written.
"""

from __future__ import annotations

import io
import re
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any, Optional

from .ids import valid_id
from .rules import is_database

FRONT = re.compile(r"\A(﻿?)---[ \t]*(\r?\n)(?:([\s\S]*?)\r?\n)?(?:---|\.\.\.)[ \t]*(?=\r?\n|\Z)")
_ID_LINE = re.compile(r"^_id:[ \t]*([^\r\n]*)", re.MULTILINE)
MAX_SCALAR = 200
MAX_PROPS = 50


@dataclass
class Front:
    bom: str
    newline: str
    body: str
    start: int
    end: int


def split(text: str) -> Optional[Front]:
    match = FRONT.match(text)
    if not match:
        return None
    return Front(match.group(1), match.group(2), match.group(3) or "", match.start(), match.end())


def _unquote(value: str) -> str:
    value = value.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
        return value[1:-1]
    return value


def _mapping(block: str) -> Optional[dict]:
    """The block read as YAML: ``{}`` when empty, ``None`` when it is not a readable key / value block."""
    if not block.strip():
        return {}
    try:
        import yaml

        data = yaml.safe_load(block)
    except Exception:  # noqa: BLE001 - anything unreadable is "not a mapping"
        return None
    if data is None:
        return {}
    return data if isinstance(data, dict) else None


def get_id(text: str) -> Optional[str]:
    front = split(text)
    if front is None:
        return None
    value = (_mapping(front.body) or {}).get("_id")
    if not isinstance(value, str):  # unreadable YAML, or an id YAML took for a number
        match = _ID_LINE.search(front.body)
        value = _unquote(match.group(1)) if match else ""
    return value if valid_id(value) else None


_OPEN = re.compile(r"\A\ufeff?---[ \t]*\r?\n")
_DATABASE_ID = re.compile(r"^\ufeff?_id:[ \t]*([^\r\n]*)", re.MULTILINE)


def read_id(name: str, text: str) -> Optional[str]:
    """The ``_id`` of a document: front matter for Markdown, a top-level key for ``.dbase``."""
    if not is_database(name):
        return get_id(text)
    match = _DATABASE_ID.search(text)
    value = _unquote(match.group(1)) if match else ""
    return value if valid_id(value) else None


def _rewrite(block: str, doc_id: str, newline: str) -> Optional[str]:
    """The same mapping written back by ruamel.yaml, which keeps comments, key order and quoting."""
    try:
        from ruamel.yaml import YAML

        yaml = YAML()
        yaml.preserve_quotes = True
        yaml.width = 1 << 30
        data = yaml.load(block)
        data["_id"] = doc_id
        out = io.StringIO()
        yaml.dump(data, out)
    except Exception:  # noqa: BLE001 - cannot rewrite means do not write
        return None
    result = out.getvalue() if block.endswith("\n") else out.getvalue().rstrip("\n")
    return result.replace("\n", newline)


def _set_id(block: str, doc_id: str, newline: str) -> Optional[str]:
    """``block`` carrying ``_id``; ``None`` when that cannot be done without changing anything else."""
    present = _ID_LINE.search(block) is not None
    spliced = _ID_LINE.sub(f"_id: {doc_id}", block, count=1) if present else f"_id: {doc_id}{newline}{block}"
    data = _mapping(block)
    if data is None:  # unreadable already: only ever swap an id line that is there
        return spliced if present else None
    expected = {**data, "_id": doc_id}
    if _mapping(spliced) == expected:
        return spliced
    rewritten = _rewrite(block, doc_id, newline)
    return rewritten if rewritten is not None and _mapping(rewritten) == expected else None


def _scalar_line(key: str) -> re.Pattern[str]:
    return re.compile(rf"^{re.escape(key)}:[ \t]*([^\r\n]*)", re.MULTILINE)


def read_key(name: str, text: str, key: str) -> Optional[str]:
    """Read a top-level string scalar key from a ``.dbase`` YAML file."""
    if not is_database(name):
        return None
    data = _mapping(text)
    if data is not None and isinstance(data.get(key), str):
        return data[key]
    match = _scalar_line(key).search(text)
    return _unquote(match.group(1)) if match else None


def _yaml_scalar(value: str) -> str:
    import json

    return json.dumps(value, ensure_ascii=False) if any(ch in value for ch in ':#[]{},&*!|>\'"%@` ') or value != value.strip() or not value else value


def _rewrite_key(block: str, key: str, value: Optional[str], newline: str) -> Optional[str]:
    try:
        from ruamel.yaml import YAML

        yaml = YAML()
        yaml.preserve_quotes = True
        yaml.width = 1 << 30
        data = yaml.load(block)
        if not isinstance(data, dict):
            return None
        if value is None:
            data.pop(key, None)
        else:
            data[key] = value
        out = io.StringIO()
        yaml.dump(data, out)
    except Exception:  # noqa: BLE001
        return None
    result = out.getvalue() if block.endswith("\n") else out.getvalue().rstrip("\n")
    return result.replace("\n", newline)


def write_key(name: str, text: str, key: str, value: Optional[str]) -> str:
    """Safely set or remove a top-level string key in a ``.dbase`` file (keeps every other key unchanged)."""
    if not is_database(name):
        return text
    bom = "\ufeff" if text.startswith("\ufeff") else ""
    body = text[len(bom):]
    newline = "\r\n" if "\r\n" in body[:2000] else "\n"
    data = _mapping(body)
    pattern = _scalar_line(key)
    present = pattern.search(body) is not None
    if value is None:
        if not present:
            return text
        rewritten = _rewrite_key(body, key, None, newline)
        if data is not None:
            expected = {k: v for k, v in data.items() if k != key}
            return bom + rewritten if rewritten is not None and _mapping(rewritten) == expected else text
        return text
    rendered = f"{key}: {_yaml_scalar(value)}"
    if present:
        spliced = pattern.sub(rendered, body, count=1)
    elif key != "_id" and _ID_LINE.search(body):
        spliced = _ID_LINE.sub(lambda m: f"{m.group(0)}{newline}{rendered}", body, count=1)
    else:
        spliced = f"{rendered}{newline}{body}"
    if data is None:
        return bom + spliced if present else text
    expected = {**data, key: value}
    if _mapping(spliced) == expected:
        return bom + spliced
    rewritten = _rewrite_key(body, key, value, newline)
    return bom + rewritten if rewritten is not None and _mapping(rewritten) == expected else text


def set_frontmatter_key(text: str, key: str, value: Any) -> Optional[str]:
    """Safely set a single top-level key in Markdown YAML front matter without touching body bytes.

    Returns ``None`` if existing front matter cannot be safely parsed or rewritten without altering other keys.
    """
    front = split(text)
    if front is None:
        bom = "\ufeff" if text.startswith("\ufeff") else ""
        newline = "\r\n" if "\r\n" in text[:2000] else "\n"
        try:
            import yaml

            dumped = yaml.safe_dump({key: value}, allow_unicode=True, sort_keys=False).rstrip("\n").replace("\n", newline)
        except Exception:  # noqa: BLE001
            return None
        return f"{bom}---{newline}{dumped}{newline}---{newline}{text[len(bom):]}"
    data = _mapping(front.body)
    if data is None:
        return None
    body_start = len(_OPEN.match(text).group(0))
    body_end = body_start + len(front.body)
    raw_block = text[body_start:body_end]
    expected = {**data, key: value}
    rewritten = _rewrite_key(raw_block, key, value, front.newline)
    if rewritten is not None and _mapping(rewritten) == expected:
        return text[:body_start] + rewritten + text[body_end:]
    try:
        import yaml

        dumped = yaml.safe_dump(expected, allow_unicode=True, sort_keys=False).rstrip("\n").replace("\n", front.newline)
        candidate = text[:body_start] + dumped + text[body_end:]
        if _mapping(dumped) == expected:
            return candidate
    except Exception:  # noqa: BLE001
        return None
    return None


def strip_frontmatter_key(text: str, key: str) -> str:
    """Remove a single top-level key from Markdown YAML front matter, preserving the rest of the note."""
    front = split(text)
    if front is None:
        return text
    data = _mapping(front.body)
    if data is None or key not in data:
        return text
    body_start = len(_OPEN.match(text).group(0))
    body_end = body_start + len(front.body)
    expected = {k: v for k, v in data.items() if k != key}
    if not expected:
        # Remove empty front matter block cleanly along with one trailing newline.
        after = text[front.end:]
        if after.startswith("\r\n"):
            after = after[2:]
        elif after.startswith("\n"):
            after = after[1:]
        return front.bom + after
    raw_block = text[body_start:body_end]
    rewritten = _rewrite_key(raw_block, key, None, front.newline)
    if rewritten is not None and _mapping(rewritten) == expected:
        return text[:body_start] + rewritten + text[body_end:]
    # Fallback without ruamel: rebuild front matter using PyYAML.
    try:
        import yaml

        dumped = yaml.safe_dump(expected, allow_unicode=True, sort_keys=False).rstrip("\n").replace("\n", front.newline)
        return text[:body_start] + dumped + text[body_end:]
    except Exception:  # noqa: BLE001
        return text


def write_id(name: str, text: str, doc_id: str) -> str:
    """``text`` carrying ``doc_id``, or ``text`` itself when it cannot be added safely."""
    if not is_database(name):
        return with_id(text, doc_id)
    bom = "\ufeff" if text.startswith("\ufeff") else ""
    body = text[len(bom):]
    updated = _set_id(body, doc_id, "\r\n" if "\r\n" in body[:2000] else "\n")
    return text if updated is None else bom + updated


def with_id(text: str, doc_id: str) -> str:
    """Markdown ``text`` carrying ``_id: doc_id``. An existing ``_id`` is replaced, never duplicated."""
    front = split(text)
    if front is None:
        bom = "\ufeff" if text.startswith("\ufeff") else ""
        newline = "\r\n" if "\r\n" in text[:2000] else "\n"
        return f"{bom}---{newline}_id: {doc_id}{newline}---{newline}{text[len(bom):]}"
    body_start = len(_OPEN.match(text).group(0))
    body_end = body_start + len(front.body)
    updated = _set_id(text[body_start:body_end], doc_id, front.newline)
    if updated is None:
        return text
    return text[:body_start] + updated + text[body_end:]


def _simple(value: Any) -> Any:
    if isinstance(value, bool) or value is None or isinstance(value, (int, float)):
        return value
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    if isinstance(value, str):
        return value if len(value) <= MAX_SCALAR else value[:MAX_SCALAR]
    return _MISSING


_MISSING = object()


def properties(text: str) -> dict:
    """Plain-valued properties for the index: text, numbers, dates and flat lists of them.

    Nested maps, long text and the system ``_`` keys are left out; a note with unreadable front matter
    simply has none.
    """
    front = split(text)
    if front is None:
        return {}
    data = _mapping(front.body) or {}
    result: dict = {}
    for key, value in data.items():
        if not isinstance(key, str) or key.startswith("_") or len(result) >= MAX_PROPS:
            continue
        if isinstance(value, list):
            items = [_simple(item) for item in value]
            if all(item is not _MISSING and not isinstance(item, (dict, list)) for item in items):
                result[key] = items[:MAX_PROPS]
            continue
        simple = _simple(value)
        if simple is not _MISSING:
            result[key] = simple
    return result
