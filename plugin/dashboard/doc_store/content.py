"""Structured content read/patch/property operations for Markdown documents.

AI agents and automation call these operations (via CLI or plugin API) instead of overwriting whole files,
so document ``_id``, YAML front matter, line endings, BOM, and concurrent edits stay safe. When a real-time
CRDT backend (e.g. Y.js) is attached later, the same operation contract maps straight to ``origin='agent:<id>'``
transactions without changing agent skills or CLI calls.
"""

from __future__ import annotations

import hashlib
import re
from pathlib import Path
from typing import Any, Optional

from . import frontmatter, journal
from .errors import DocStoreError
from .fsutil import atomic_write
from .paths import resolve
from .rules import is_database, is_markdown, looks_sensitive
from .scope import Scope

_FENCE_RE = re.compile(r"^[ \t]*(`{3,}|~{3,})")
_HEADING_RE = re.compile(r"^(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$")


def doc_version(text: str) -> str:
    """Stable short content hash used as an optimistic version token."""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def _read_utf8(path: Path) -> tuple[bytes, str]:
    try:
        raw = path.read_bytes()
    except OSError as exc:
        raise DocStoreError(f"无法读取文件：{exc}", 404) from exc
    try:
        return raw, raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise DocStoreError("这个文件不是 UTF-8 编码，不能安全修改。", 400) from exc


def _check_markdown_target(path: Path, scope: Scope) -> Path:
    if scope.deny(path) or looks_sensitive(path):
        raise DocStoreError("敏感文件不允许通过文档内容协议读取或修改。", 403)
    if not path.is_file():
        raise DocStoreError("文档不存在。", 404)
    if is_database(path.name) or not is_markdown(path.name):
        raise DocStoreError("目前只支持对 Markdown 文档执行结构化内容操作。", 400)
    return path


def resolve_doc_target(scope: Scope, *, path: Optional[str] = None, doc_id: Optional[str] = None) -> Path:
    """Locate a Markdown document by ``doc_id`` (preferred, survives renames) or ``path``."""
    scope.refresh(auto=False)
    if doc_id:
        matches = scope.find(doc_id=doc_id)
        if not matches:
            raise DocStoreError(f"找不到编号为 {doc_id} 的文档。", 404)
        if len(matches) > 1:
            raise DocStoreError(f"编号 {doc_id} 存在多份重复文档，请先处理重复编号或改用路径。", 409)
        target = matches[0]
        if path:
            requested = resolve(path, scope.roots, "文档操作")
            if requested != target:
                # 路径可能已过期但编号唯一；仍以编号为准，提示调用方可通过返回 path 刷新认知。
                pass
        return _check_markdown_target(target, scope)
    if path:
        return _check_markdown_target(resolve(path, scope.roots, "文档操作"), scope)
    raise DocStoreError("请至少提供文档编号（id）或路径（path）。", 400)


def _split_document(text: str) -> tuple[str, str, str, dict[str, Any], str]:
    """Return ``(bom, newline, raw_front_prefix, properties_dict, body)`` preserving exact body bytes."""
    front = frontmatter.split(text)
    if front is None:
        bom = "\ufeff" if text.startswith("\ufeff") else ""
        newline = "\r\n" if "\r\n" in text[:2000] else "\n"
        return bom, newline, "", {}, text[len(bom):]
    data = frontmatter._mapping(front.body)
    prefix = text[:front.end]
    rest = text[front.end:]
    if rest.startswith("\r\n"):
        prefix += "\r\n"
        rest = rest[2:]
    elif rest.startswith("\n"):
        prefix += "\n"
        rest = rest[1:]
    return front.bom, front.newline, prefix, data if isinstance(data, dict) else {}, rest


def parse_sections(body: str) -> list[dict[str, Any]]:
    """Parse Markdown ATX headings outside fenced code blocks into non-overlapping start/end spans."""
    lines = body.splitlines(keepends=True)
    headings: list[dict[str, Any]] = []
    fence_char: Optional[str] = None
    fence_len = 0
    offset = 0
    for idx, line in enumerate(lines, start=1):
        stripped = line.rstrip("\r\n")
        fence_match = _FENCE_RE.match(stripped)
        if fence_match:
            marker = fence_match.group(1)
            if fence_char is None:
                fence_char, fence_len = marker[0], len(marker)
            elif marker[0] == fence_char and len(marker) >= fence_len and stripped.strip() == marker:
                fence_char, fence_len = None, 0
            offset += len(line)
            continue
        if fence_char is None:
            match = _HEADING_RE.match(stripped)
            if match:
                headings.append({
                    "level": len(match.group(1)),
                    "heading": match.group(2).strip(),
                    "lineStart": idx,
                    "headingStart": offset,
                    "contentStart": offset + len(line),
                })
        offset += len(line)

    total_len = len(body)
    total_lines = len(lines)
    sections: list[dict[str, Any]] = []
    for i, item in enumerate(headings):
        end = total_len
        line_end = total_lines
        for nxt in headings[i + 1:]:
            if nxt["level"] <= item["level"]:
                end = nxt["headingStart"]
                line_end = nxt["lineStart"] - 1
                break
        sections.append({
            "level": item["level"],
            "heading": item["heading"],
            "lineStart": item["lineStart"],
            "lineEnd": max(item["lineStart"], line_end),
            "start": item["headingStart"],
            "contentStart": item["contentStart"],
            "end": end,
        })
    return sections


def _json_safe_props(raw: dict[str, Any]) -> dict[str, Any]:
    """Convert YAML date/datetime objects to ISO strings so JSON output never fails."""
    from datetime import date, datetime

    def conv(value: Any) -> Any:
        if isinstance(value, (date, datetime)):
            return value.isoformat()
        if isinstance(value, list):
            return [conv(item) for item in value]
        if isinstance(value, dict):
            return {str(k): conv(v) for k, v in value.items()}
        return value

    return {str(k): conv(v) for k, v in raw.items()}


def read_doc(scope: Scope, *, path: Optional[str] = None, doc_id: Optional[str] = None) -> dict[str, Any]:
    """Read a Markdown document together with its version token, front matter, body, and section outline."""
    target = resolve_doc_target(scope, path=path, doc_id=doc_id)
    _, text = _read_utf8(target)
    bom, newline, _, props, body = _split_document(text)
    actual_id = frontmatter.get_id(text)
    return {
        "id": actual_id,
        "path": str(target),
        "version": doc_version(text),
        "bom": bool(bom),
        "newline": "crlf" if newline == "\r\n" else "lf",
        "frontmatter": _json_safe_props(props),
        "body": body,
        "sections": [
            {k: s[k] for k in ("level", "heading", "lineStart", "lineEnd")}
            for s in parse_sections(body)
        ],
    }


def _apply_replace_text(body: str, op: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    target = op.get("target")
    replacement = op.get("replacement")
    replace_all = bool(op.get("all"))
    if not isinstance(target, str) or not target:
        raise DocStoreError("replace_text 操作必须提供非空的 target 字符串。", 400)
    if not isinstance(replacement, str):
        raise DocStoreError("replace_text 操作必须提供 replacement 字符串。", 400)
    count = body.count(target)
    if count == 0:
        raise DocStoreError("replace_text 未找到匹配文本，请先重新读取文档确认内容。", 409)
    if count > 1 and not replace_all:
        raise DocStoreError(f"replace_text 匹配到 {count} 处，请提供更长的上下文或显式指定 all=true。", 409)
    next_body = body.replace(target, replacement) if replace_all else body.replace(target, replacement, 1)
    return next_body, {"op": "replace_text", "matches": count if replace_all else 1}


def _apply_replace_section(body: str, op: dict[str, Any], newline: str) -> tuple[str, dict[str, Any]]:
    heading = op.get("heading")
    replacement = op.get("replacement")
    include_heading = bool(op.get("includeHeading"))
    if not isinstance(heading, str) or not heading.strip():
        raise DocStoreError("replace_section 操作必须提供非空的 heading。", 400)
    if not isinstance(replacement, str):
        raise DocStoreError("replace_section 操作必须提供 replacement 字符串。", 400)
    wanted = heading.strip()
    matches = [s for s in parse_sections(body) if s["heading"] == wanted]
    if not matches:
        raise DocStoreError(f"未找到标题为「{wanted}」的章节。", 409)
    if len(matches) > 1:
        raise DocStoreError(f"找到 {len(matches)} 个同名章节「{wanted}」，请改用 replace_text 精确定位。", 409)
    section = matches[0]
    start = section["start"] if include_heading else section["contentStart"]
    end = section["end"]
    normalized = replacement.replace("\r\n", "\n").replace("\n", newline)
    if normalized and end < len(body) and not normalized.endswith(newline):
        normalized += newline
    next_body = body[:start] + normalized + body[end:]
    return next_body, {"op": "replace_section", "heading": wanted, "includeHeading": include_heading}


def _apply_append(body: str, op: dict[str, Any], newline: str) -> tuple[str, dict[str, Any]]:
    chunk = op.get("text")
    if not isinstance(chunk, str):
        raise DocStoreError("append 操作必须提供 text 字符串。", 400)
    normalized = chunk.replace("\r\n", "\n").replace("\n", newline)
    sep = "" if (not body or body.endswith(("\n", "\r\n")) or not normalized or normalized.startswith(("\n", "\r\n"))) else newline
    return body + sep + normalized, {"op": "append", "chars": len(normalized)}


def _validate_prop_key(key: Any) -> str:
    if not isinstance(key, str) or not key.strip():
        raise DocStoreError("属性名必须是非空字符串。", 400)
    clean = key.strip()
    if clean == "_id":
        raise DocStoreError("文档编号 _id 由系统维护，不允许通过内容协议修改或删除。", 403)
    return clean


def patch_doc(
    scope: Scope,
    *,
    path: Optional[str] = None,
    doc_id: Optional[str] = None,
    expected_version: Optional[str] = None,
    ops: list[dict[str, Any]],
    actor: str = "agent",
) -> dict[str, Any]:
    """Apply structured patch operations atomically against a Markdown document."""
    if not isinstance(ops, list) or not ops:
        raise DocStoreError("请至少提供一条 patch 操作。", 400)
    target = resolve_doc_target(scope, path=path, doc_id=doc_id)
    with scope.lock:
        raw_before, text = _read_utf8(target)
        prev_version = doc_version(text)
        if expected_version and expected_version != prev_version:
            raise DocStoreError("文档版本已变化，请先重新读取最新内容再提交补丁。", 409)
        original_id = frontmatter.get_id(text)
        updated = text
        summaries: list[dict[str, Any]] = []

        for op in ops:
            if not isinstance(op, dict):
                raise DocStoreError("patch 操作必须是对象。", 400)
            kind = op.get("op")
            if kind in {"replace_text", "replace_section", "append"}:
                _, newline, prefix, _, body = _split_document(updated)
                if kind == "replace_text":
                    next_body, info = _apply_replace_text(body, op)
                elif kind == "replace_section":
                    next_body, info = _apply_replace_section(body, op, newline)
                else:
                    next_body, info = _apply_append(body, op, newline)
                updated = prefix + next_body
                summaries.append(info)
            elif kind == "set_prop":
                key = _validate_prop_key(op.get("key"))
                next_text = frontmatter.set_frontmatter_key(updated, key, op.get("value"))
                if next_text is None:
                    raise DocStoreError(f"无法安全写入属性「{key}」（front matter 可能无法解析）。", 409)
                updated = next_text
                summaries.append({"op": "set_prop", "key": key})
            elif kind == "delete_prop":
                key = _validate_prop_key(op.get("key"))
                updated = frontmatter.strip_frontmatter_key(updated, key)
                summaries.append({"op": "delete_prop", "key": key})
            else:
                raise DocStoreError(f"不支持的 patch 操作类型：{kind}", 400)

        if original_id and frontmatter.get_id(updated) != original_id:
            raise DocStoreError("补丁意外破坏了文档 _id，已拒绝写入。", 409)

        next_version = doc_version(updated)
        changed = updated != text
        if changed:
            try:
                raw_check = target.read_bytes()
            except OSError as exc:
                raise DocStoreError(f"写入前核对失败：{exc}", 409) from exc
            if raw_check != raw_before:
                raise DocStoreError("文档在补丁执行期间被外部修改，请重试。", 409)
            atomic_write(target, updated.encode("utf-8"))
            root = scope._root_of(target)
            journal.log(root, "文档补丁", {
                "路径": str(target),
                "id": original_id,
                "操作者": actor,
                "原版本": prev_version,
                "新版本": next_version,
                "补丁": summaries,
            })
            scope.refresh(auto=False)
        return {
            "id": frontmatter.get_id(updated),
            "path": str(target),
            "previousVersion": prev_version,
            "version": next_version,
            "changed": changed,
            "applied": summaries,
            "byteSize": len(updated.encode("utf-8")),
        }


def set_prop(
    scope: Scope,
    *,
    path: Optional[str] = None,
    doc_id: Optional[str] = None,
    expected_version: Optional[str] = None,
    key: str,
    value: Any = None,
    delete: bool = False,
    actor: str = "agent",
) -> dict[str, Any]:
    """Convenience wrapper to set or remove a single YAML front matter property."""
    op = {"op": "delete_prop", "key": key} if delete else {"op": "set_prop", "key": key, "value": value}
    return patch_doc(scope, path=path, doc_id=doc_id, expected_version=expected_version, ops=[op], actor=actor)
