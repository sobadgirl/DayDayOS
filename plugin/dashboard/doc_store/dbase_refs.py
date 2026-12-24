"""Parse, extract, resolve, and surgically rewrite ``.dbase`` folder and database references.

Shared by:
- ``index.py``: extracts compact ``引用`` entries into per-folder ``.files.jsonl`` shards.
- ``refs_index.py``: aggregates shard references into ``<root>/.daydayos/refs.sqlite``.
- ``query_index.py``: resolves folders for ``/scan`` and ``/dbase/query`` (incl. ``file.inFolder``).
- ``moves.py``: previews and applies YAML-preserving rewrites when folders or ``.dbase`` files move/rename.

Dynamic expressions (``this.file.folder``, default same-stem ``DBASE_FOLDER_FILTER``) are never rewritten.
"""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any, Optional
from urllib.parse import unquote

from . import links, rules

_WIKI_REF_RE = re.compile(r"^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]$")
_MD_REF_RE = re.compile(
    r'^\[((?:\\[\s\S]|[^\\\]])*)\]\(\s*(?:<([^<>\n]*)>|((?:[^\s()]|\([^\s()]*\))+))'
    r'(?:\s+(?:"id:([^"\s]+)"|\'id:([^\'\s]+)\'|\(id:([^)\s]+)\)))?\s*\)$'
)
_DEFAULT_SAME_STEM_RE = re.compile(
    r'^file\.folder\s*==\s*\(?\s*if\s*\(\s*this\.file\.folder\s*==\s*["\']/["\']\s*,'
    r'\s*this\.file\.basename\s*,\s*this\.file\.folder\s*\+\s*["\']/["\']\s*\+\s*this\.file\.basename\s*\)\s*\)?$'
)
_THIS_FOLDER_RE = re.compile(r'^file\.folder\s*==\s*this\.file\.folder$')

# Match literal folder predicates inside standalone OR compound filter expressions (``&&`` / ``||`` / ``!``).
_FOLDER_PREDICATE_RE = re.compile(
    r"""(?P<prefix>(?P<neg>!\s*)?file\.(?:(?P<fn>inFolder|notInFolder)\(\s*|(?P<prop>folder)\s*(?:(?P<cmp>==|!=)\s*|\.(?P<method>startsWith|contains)\(\s*)))"""
    r"""(?:"(?P<dq>(?:\\.|[^"\\])*)"|'(?P<sq>(?:\\.|''|[^'\\])*)')"""
    r"""(?P<suffix>\s*\))?"""
)
_LITERAL_FOLDER_EQ_RE = re.compile(r'^file\.folder\s*==\s*(["\'])(.*?)\1$')
_IN_FOLDER_CALL_RE = re.compile(r'^file\.inFolder\(\s*(["\'])(.*?)\1\s*\)$')

_TOP_SECTION_KEYS = {"filters", "views", "schema"}


def clean_rel(value: str) -> str:
    return value.strip().replace("\\", "/").strip("/")


def is_inside(candidate: Path, root: Path) -> bool:
    try:
        resolved = Path(os.path.realpath(candidate))
    except OSError:
        return False
    return resolved == root or resolved.is_relative_to(root)


def is_dynamic_folder_expr(expr: str) -> bool:
    trimmed = expr.strip()
    return bool(_DEFAULT_SAME_STEM_RE.match(trimmed) or _THIS_FOLDER_RE.match(trimmed))


def parse_ref(value: Any) -> Optional[dict[str, Any]]:
    """Parse a Markdown link ``[label](path "id:xxx")`` or legacy ``[[target|label]]``."""
    if not isinstance(value, str):
        return None
    text = value.strip()
    wiki = _WIKI_REF_RE.match(text)
    if wiki:
        return {"kind": "wiki", "path": wiki.group(1).strip(), "label": wiki.group(2), "id": None}
    md = _MD_REF_RE.match(text)
    if not md:
        return None
    written = (md.group(2) if md.group(2) is not None else md.group(3)).split("#", 1)[0]
    if not written or written.startswith("//") or re.match(r"^[A-Za-z][A-Za-z0-9+.-]*:", written):
        return None
    try:
        decoded = unquote(written)
    except Exception:  # noqa: BLE001
        decoded = written
    label = re.sub(r"\\([\[\]\\])", r"\1", md.group(1))
    ref_id = md.group(4) or md.group(5) or md.group(6)
    return {"kind": "markdown", "path": decoded, "label": label, "id": ref_id}


def is_dbase_source(raw: str) -> bool:
    if raw.startswith("re:"):
        return False
    ref = parse_ref(raw)
    if ref is not None:
        return ref["path"].lower().endswith(rules.DATABASE_SUFFIX)
    return raw.strip().lower().endswith(rules.DATABASE_SUFFIX) and not any(ch in raw for ch in "*?")


def compile_glob(pattern: str) -> re.Pattern[str]:
    """Compile a folder glob (``*`` single segment, ``**`` multi-segment, ``?`` single char)."""
    cleaned = clean_rel(pattern)
    if not cleaned:
        return re.compile(r"^$")
    out: list[str] = []
    i = 0
    length = len(cleaned)
    while i < length:
        if cleaned.startswith("/**/", i):
            out.append("(?:/|/.+/)")
            i += 4
        elif cleaned.startswith("/**", i) and i + 3 == length:
            out.append("(?:/.*)?")
            i += 3
        elif cleaned.startswith("**/", i) and i == 0:
            out.append("(?:.*/)?")
            i += 3
        elif cleaned.startswith("**", i):
            out.append(".*")
            i += 2
        else:
            ch = cleaned[i]
            if ch == "*":
                out.append("[^/]*")
            elif ch == "?":
                out.append("[^/]")
            elif ch in ".+^${}()|[]\\":
                out.append("\\" + ch)
            else:
                out.append(ch)
            i += 1
    return re.compile("^" + "".join(out) + "$")


def resolve_folder_token(raw: str, root: Path, current_db: Path) -> Optional[str]:
    """Normalize a folder token to a root-relative POSIX path (``""`` for project root)."""
    resolved = _resolve_folder_with_style(raw, root, current_db)
    if resolved is None:
        return None
    target, _style = resolved
    return "" if target == root else target.relative_to(root).as_posix()


def _resolve_folder_with_style(raw: str, root: Path, current_db: Path) -> Optional[tuple[Path, str]]:
    """Return ``(resolved_abs_path, style)`` where style remembers how ``raw`` was written."""
    text = raw.strip().replace("\\", "/")
    if text in ("", "/"):
        return root, "root"
    if os.path.isabs(text):
        cand = Path(os.path.normpath(text))
        if is_inside(cand, root):
            return Path(os.path.realpath(cand)) if cand.exists() else cand, "abs"
        return None
    if text.startswith("./") or text.startswith("../"):
        cand = Path(os.path.normpath(current_db.parent / text))
        if is_inside(cand, root):
            return cand, "rel_dot"
        return None
    cleaned = clean_rel(text)
    if not cleaned:
        return root, "root"
    if (root / cleaned).exists() or not (root.name and cleaned.startswith(root.name + "/")):
        cand = Path(os.path.normpath(root / cleaned))
        if is_inside(cand, root):
            if cand.exists() or not (current_db.parent / cleaned).exists():
                return cand, "root_rel"
    if root.name and (cleaned == root.name or cleaned.startswith(root.name + "/")):
        stripped = "" if cleaned == root.name else cleaned[len(root.name) + 1:]
        cand = root / stripped if stripped else root
        if is_inside(cand, root) and cand.exists():
            return cand, "root_name_prefix"
    rel_cand = Path(os.path.normpath(current_db.parent / cleaned))
    if is_inside(rel_cand, root) and rel_cand.exists():
        return rel_cand, "parent_rel"
    cand = Path(os.path.normpath(root / cleaned))
    if is_inside(cand, root):
        return cand, "root_rel"
    return None


def resolve_dbase_ref_path(raw: str, root: Path, current_db: Path) -> Optional[tuple[Path, str]]:
    """Resolve a bare or Markdown-link ``.dbase`` source reference to ``(abs_path, style)``."""
    ref = parse_ref(raw)
    ref_path = ref["path"] if ref else raw.strip()
    if not ref_path:
        return None
    if os.path.isabs(ref_path):
        cand = Path(os.path.normpath(ref_path))
        if is_inside(cand, root):
            return cand, "abs"
        return None
    if ref_path.startswith("./") or ref_path.startswith("../"):
        cand = Path(os.path.normpath(current_db.parent / ref_path))
        if is_inside(cand, root):
            return cand, "rel_dot"
        return None
    cleaned = ref_path.lstrip("/")
    root_cand = Path(os.path.normpath(root / cleaned))
    parent_cand = Path(os.path.normpath(current_db.parent / cleaned))
    if is_inside(root_cand, root) and root_cand.is_file():
        return root_cand, "root_rel"
    if is_inside(parent_cand, root) and parent_cand.is_file():
        return parent_cand, "parent_rel"
    if is_inside(root_cand, root):
        return root_cand, "root_rel"
    return None


def _unescape_js_quote(value: str, quote: str) -> str:
    if quote == "'":
        value = value.replace("''", "'")
    return value.replace(f"\\{quote}", quote).replace("\\\\", "\\")


def _escape_js_quote(value: str, quote: str) -> str:
    return value.replace("\\", "\\\\").replace(quote, f"\\{quote}")


def parse_dbase_yaml_text(text: str) -> tuple[dict[str, Any], Optional[str]]:
    if not text.strip():
        return {}, None
    try:
        import yaml

        data = yaml.safe_load(text)
    except Exception as exc:  # noqa: BLE001
        return {}, str(exc)
    if data is None:
        return {}, None
    if not isinstance(data, dict):
        return {}, "YAML root must be a mapping"
    return data, None


def _iter_filter_matches(expr: str) -> list[dict[str, str]]:
    """Extract all static folder predicates from a filter expression string."""
    if is_dynamic_folder_expr(expr):
        return []
    found: list[dict[str, str]] = []
    for match in _FOLDER_PREDICATE_RE.finditer(expr):
        fn = match.group("fn")
        cmp_op = match.group("cmp")
        method = match.group("method")
        # Require closing ')' for function/method calls.
        if (fn or method) and not match.group("suffix"):
            continue
        if not fn and not cmp_op and not method:
            continue
        neg = bool(match.group("neg"))
        if fn == "inFolder":
            op = "notInFolder" if neg else "inFolder"
        elif fn == "notInFolder":
            op = "inFolder" if neg else "notInFolder"
        elif cmp_op == "==":
            op = "neq" if neg else "eq"
        elif cmp_op == "!=":
            op = "eq" if neg else "neq"
        elif method == "startsWith":
            op = "startsWith"
        elif method == "contains":
            op = "contains"
        else:
            continue
        if match.group("dq") is not None:
            quote, raw_value = '"', match.group("dq")
        else:
            quote, raw_value = "'", match.group("sq")
        value = _unescape_js_quote(raw_value, quote)
        found.append({"op": op, "value": value})
    return found


def extract_filter_folders(filters: Any, root: Path, current_db: Path) -> tuple[list[str], bool]:
    """Extract positive inclusion folder targets for ``/scan`` & ``/dbase/query`` (``==``, ``inFolder``, ``this.file.folder``, default same-stem)."""
    folders: list[str] = []
    saw_folder_filter = False

    def visit(node: Any, top_level: bool) -> None:
        nonlocal saw_folder_filter
        if isinstance(node, str):
            trimmed = node.strip()
            if _DEFAULT_SAME_STEM_RE.match(trimmed):
                saw_folder_filter = True
                stem_dir = current_db.parent / current_db.stem
                if is_inside(stem_dir, root):
                    folders.append("" if stem_dir == root else stem_dir.relative_to(root).as_posix())
                return
            if _THIS_FOLDER_RE.match(trimmed):
                saw_folder_filter = True
                parent = current_db.parent
                if is_inside(parent, root):
                    folders.append("" if parent == root else parent.relative_to(root).as_posix())
                return
            if top_level:
                eq_match = _LITERAL_FOLDER_EQ_RE.match(trimmed)
                in_match = _IN_FOLDER_CALL_RE.match(trimmed)
                raw_val = eq_match.group(2) if eq_match else (in_match.group(2) if in_match else None)
                if raw_val is not None:
                    saw_folder_filter = True
                    resolved = resolve_folder_token(raw_val, root, current_db)
                    if resolved is not None:
                        folders.append(resolved)
        elif isinstance(node, dict):
            for key in ("and", "or"):
                items = node.get(key)
                if isinstance(items, list):
                    for item in items:
                        visit(item, top_level)

    visit(filters, True)
    return folders, saw_folder_filter


def extract_refs(text: str, db_path: Path) -> list[dict[str, Any]]:
    """Extract compact, portable reference records from a ``.dbase`` file (for ``.files.jsonl``)."""
    data, err = parse_dbase_yaml_text(text)
    if err or not data:
        return []
    refs: list[dict[str, Any]] = []
    seen: set[tuple] = set()

    def push(item: dict[str, Any]) -> None:
        key = (item["kind"], item["targetKind"], item["raw"], item.get("op"), item.get("field"), item.get("view"))
        if key not in seen:
            seen.add(key)
            refs.append(item)

    schema = data.get("schema") if isinstance(data.get("schema"), dict) else {}
    raw_sources = schema.get("sources")
    sources_list: list[str] = []
    if isinstance(raw_sources, list):
        sources_list = [item.strip() for item in raw_sources if isinstance(item, str)]
    elif isinstance(raw_sources, dict) and isinstance(raw_sources.get("primary"), str):
        sources_list = [raw_sources["primary"].strip()]
        others = raw_sources.get("others")
        if isinstance(others, list):
            sources_list.extend(item.strip() for item in others if isinstance(item, str))

    for raw in sources_list:
        if raw.startswith("re:"):
            push({"kind": "source", "targetKind": "regex", "raw": raw})
        elif is_dbase_source(raw):
            parsed = parse_ref(raw)
            rec: dict[str, Any] = {
                "kind": "dbase_source",
                "targetKind": "dbase",
                "raw": raw,
                "path": parsed["path"] if parsed else raw,
            }
            if parsed and parsed.get("id"):
                rec["id"] = parsed["id"]
            push(rec)
        elif any(ch in raw for ch in "*?"):
            push({"kind": "source", "targetKind": "glob", "raw": raw})
        else:
            push({"kind": "source", "targetKind": "folder", "raw": raw, "path": raw})

    props = schema.get("properties")
    if isinstance(props, list):
        for prop in props:
            if not isinstance(prop, dict):
                continue
            name = prop.get("name")
            field_name = name.strip() if isinstance(name, str) and name.strip() else None
            folder = prop.get("folder")
            if isinstance(folder, str) and folder.strip():
                rec = {"kind": "property_folder", "targetKind": "folder", "raw": folder.strip(), "path": folder.strip()}
                if field_name:
                    rec["field"] = field_name
                push(rec)
            database = prop.get("database")
            if isinstance(database, str) and database.strip():
                raw_db = database.strip()
                parsed = parse_ref(raw_db)
                rec = {
                    "kind": "property_database",
                    "targetKind": "dbase",
                    "raw": raw_db,
                    "path": parsed["path"] if parsed else raw_db,
                }
                if parsed and parsed.get("id"):
                    rec["id"] = parsed["id"]
                if field_name:
                    rec["field"] = field_name
                view = prop.get("view")
                if isinstance(view, str) and view.strip():
                    rec["view"] = view.strip()
                push(rec)

    def walk_filters(node: Any, kind: str, field: Optional[str] = None) -> None:
        if isinstance(node, str):
            for pred in _iter_filter_matches(node):
                rec = {
                    "kind": kind,
                    "targetKind": "folder",
                    "raw": pred["value"],
                    "path": pred["value"],
                    "op": pred["op"],
                }
                if field:
                    rec["field"] = field
                push(rec)
        elif isinstance(node, list):
            for item in node:
                walk_filters(item, kind, field)
        elif isinstance(node, dict):
            for item in node.values():
                walk_filters(item, kind, field)

    if "filters" in data:
        walk_filters(data.get("filters"), "filter")

    views = data.get("views")
    if isinstance(views, list):
        for view in views:
            if not isinstance(view, dict) or "filters" not in view:
                continue
            view_id = view.get("id") if isinstance(view.get("id"), str) and view.get("id") else None
            view_name = view.get("name") if isinstance(view.get("name"), str) and view.get("name") else None
            walk_filters(view.get("filters"), "view_filter", field=view_id or view_name)

    return refs


def pattern_matches_moves(kind: str, raw: str, moves: links.Moves, root: Path, candidate_folders: list[str]) -> bool:
    """Whether a ``glob`` or ``re:...`` source pattern matches any folder involved in ``moves``."""
    moved_rels: list[str] = []
    for source, _ in moves:
        if not is_inside(source, root):
            continue
        rel = "" if source == root else source.relative_to(root).as_posix()
        moved_rels.append(rel)
    if not moved_rels:
        return False

    def touches_moved(folder_rel: str) -> bool:
        return any(folder_rel == moved_rel or folder_rel.startswith(f"{moved_rel}/") for moved_rel in moved_rels)

    pool = list(dict.fromkeys([*candidate_folders, *moved_rels]))
    if kind == "regex":
        try:
            matcher = re.compile(raw[3:])
        except re.error:
            return False
        return any(touches_moved(folder_rel) and matcher.search(folder_rel) for folder_rel in pool)
    if kind == "glob":
        matcher = compile_glob(raw)
        return any(touches_moved(folder_rel) and matcher.match(folder_rel) for folder_rel in pool)
    return False


# ------------------------------------------------------------------ surgical YAML-preserving rewriter

def _format_folder_like(new_abs: Path, style: str, root: Path, new_db_path: Path, original: str) -> str:
    if style == "root":
        return original
    if style == "abs":
        value = new_abs.as_posix()
    elif style == "rel_dot":
        rel = Path(os.path.relpath(new_abs, new_db_path.parent)).as_posix()
        value = rel if rel.startswith(".") else f"./{rel}"
    elif style == "root_name_prefix":
        rel = "" if new_abs == root else new_abs.relative_to(root).as_posix()
        value = f"{root.name}/{rel}" if rel else root.name
    elif style == "parent_rel":
        value = Path(os.path.relpath(new_abs, new_db_path.parent)).as_posix()
    else:
        value = "" if new_abs == root else new_abs.relative_to(root).as_posix()
    if original.endswith("/") and value and not value.endswith("/"):
        value += "/"
    return value


def _remap_folder_value(raw: str, db_path: Path, new_db_path: Path, moves: links.Moves, root: Path, *, allow_existing_only: bool = True) -> Optional[str]:
    stripped = raw.strip()
    if not stripped or stripped == "/":
        return None
    resolved = _resolve_folder_with_style(stripped, root, db_path)
    if resolved is None:
        return None
    old_abs, style = resolved
    if allow_existing_only and not old_abs.exists():
        return None
    new_abs = links.moved(old_abs, moves)
    if new_abs == old_abs and new_db_path == db_path:
        return None
    # Root-relative paths stay valid when only the .dbase itself moves.
    if new_abs == old_abs and style in ("root", "abs", "root_rel", "root_name_prefix"):
        return None
    updated = _format_folder_like(new_abs, style, root, new_db_path, stripped)
    return updated if updated != stripped else None


def _remap_dbase_source_value(raw: str, db_path: Path, new_db_path: Path, moves: links.Moves, root: Path) -> Optional[str]:
    stripped = raw.strip()
    if not stripped or stripped.startswith("re:") or (not is_dbase_source(stripped) and any(ch in stripped for ch in "*?")):
        return None
    if is_dbase_source(stripped):
        parsed = parse_ref(stripped)
        if parsed and parsed["kind"] == "markdown":
            found = links.find_links(stripped)
            if not found:
                return None
            link = found[0]
            target_info = links.link_target(link.raw, db_path)
            if not target_info:
                return None
            old_abs, spelled, fragment = target_info
            if not old_abs.exists():
                return None
            new_abs = links.moved(old_abs, moves)
            if new_abs == old_abs and new_db_path == db_path:
                return None
            if os.path.isabs(unquote(spelled)):
                if new_abs == old_abs:
                    return None
            elif os.path.relpath(new_abs, new_db_path.parent) == os.path.relpath(old_abs, db_path.parent):
                return None
            dest = links.destination(new_abs, new_db_path, spelled, link, fragment)
            if dest == link.raw:
                return None
            pieces, pos = [], 0
            label = links._renamed_label(stripped, link, old_abs, new_abs)
            if label and label[0] >= pos:
                pieces += [stripped[pos:label[0]], label[2]]
                pos = label[1]
            pieces += [stripped[pos:link.start], dest]
            pos = link.end
            updated = "".join(pieces) + stripped[pos:]
            return updated if updated != stripped else None
        resolved = resolve_dbase_ref_path(stripped, root, db_path)
        if resolved is None:
            return None
        old_abs, style = resolved
        if not old_abs.exists():
            return None
        new_abs = links.moved(old_abs, moves)
        if new_abs == old_abs and (new_db_path == db_path or style in ("abs", "root_rel")):
            return None
        updated = _format_folder_like(new_abs, style, root, new_db_path, stripped)
        return updated if updated != stripped else None
    return _remap_folder_value(stripped, db_path, new_db_path, moves, root)


def _split_yaml_comment(content: str) -> tuple[str, str]:
    """Split a YAML line content (without EOL) into ``(value_part, comment_part)`` respecting quotes."""
    in_quote: Optional[str] = None
    i = 0
    while i < len(content):
        ch = content[i]
        if in_quote == "'":
            if ch == "'":
                if i + 1 < len(content) and content[i + 1] == "'":
                    i += 2
                    continue
                in_quote = None
        elif in_quote == '"':
            if ch == "\\":
                i += 2
                continue
            if ch == '"':
                in_quote = None
        else:
            if ch in ("'", '"'):
                in_quote = ch
            elif ch == "#" and (i == 0 or content[i - 1] in " \t"):
                return content[:i], content[i:]
        i += 1
    return content, ""


def _decode_yaml_scalar(raw_scalar: str) -> tuple[str, str]:
    """Decode a single-line YAML scalar into ``(decoded_text, quote_style)`` where quote_style is ``"" | "'" | '"'``."""
    trimmed = raw_scalar.strip()
    if len(trimmed) >= 2 and trimmed[0] == "'" and trimmed[-1] == "'":
        return trimmed[1:-1].replace("''", "'"), "'"
    if len(trimmed) >= 2 and trimmed[0] == '"' and trimmed[-1] == '"':
        inner = trimmed[1:-1]
        out: list[str] = []
        i = 0
        while i < len(inner):
            ch = inner[i]
            if ch == "\\" and i + 1 < len(inner):
                nxt = inner[i + 1]
                out.append({"n": "\n", "t": "\t", "r": "\r", "\\": "\\", '"': '"'}.get(nxt, nxt))
                i += 2
            else:
                out.append(ch)
                i += 1
        return "".join(out), '"'
    return trimmed, ""


def _encode_yaml_scalar(value: str, quote_style: str) -> str:
    if quote_style == "'":
        return "'" + value.replace("'", "''") + "'"
    if quote_style == '"':
        escaped = value.replace("\\", "\\\\").replace('"', '\\"')
        return '"' + escaped + '"'
    return value


def _rewrite_filter_expr(expr: str, db_path: Path, new_db_path: Path, moves: links.Moves, root: Path, changes: list[dict]) -> str:
    if is_dynamic_folder_expr(expr):
        return expr
    pieces: list[str] = []
    pos = 0
    for match in _FOLDER_PREDICATE_RE.finditer(expr):
        fn = match.group("fn")
        cmp_op = match.group("cmp")
        method = match.group("method")
        if (fn or method) and not match.group("suffix"):
            continue
        if not fn and not cmp_op and not method:
            continue
        if match.group("dq") is not None:
            quote, val_group, raw_group_val = '"', "dq", match.group("dq")
        else:
            quote, val_group, raw_group_val = "'", "sq", match.group("sq")
        raw_val = _unescape_js_quote(raw_group_val, quote)
        new_val = _remap_folder_value(raw_val, db_path, new_db_path, moves, root)
        if new_val is None or new_val == raw_val:
            continue
        pieces.append(expr[pos:match.start(val_group)])
        pieces.append(_escape_js_quote(new_val, quote))
        pos = match.end(val_group)
        changes.append({"before": raw_val, "after": new_val})
    return "".join(pieces) + expr[pos:] if pos else expr


def _replace_scalar_value(
    line_body: str,
    prefix_end: int,
    transform,
) -> tuple[str, bool]:
    value_part, comment_part = _split_yaml_comment(line_body[prefix_end:])
    leading_ws_len = len(value_part) - len(value_part.lstrip(" \t"))
    trailing_ws_len = len(value_part) - len(value_part.rstrip(" \t"))
    core = value_part[leading_ws_len:len(value_part) - trailing_ws_len if trailing_ws_len else len(value_part)]
    if not core:
        return line_body, False
    decoded, quote_style = _decode_yaml_scalar(core)
    updated = transform(decoded)
    if updated == decoded:
        return line_body, False
    rebuilt = _encode_yaml_scalar(updated, quote_style)
    ws_lead = value_part[:leading_ws_len]
    ws_trail = value_part[len(value_part) - trailing_ws_len:] if trailing_ws_len else ""
    return line_body[:prefix_end] + ws_lead + rebuilt + ws_trail + comment_part, True


def rewrite_dbase(text: str, db_path: Path, moves: links.Moves, root: Path, _names: Optional[links.NameIndex] = None) -> tuple[str, list[dict]]:
    """Surgically rewrite folder and ``.dbase`` references inside a ``.dbase`` file while keeping formatting intact."""
    data, err = parse_dbase_yaml_text(text)
    if err or not data:
        return text, []
    new_db_path = links.moved(db_path, moves)
    changes: list[dict] = []
    out_lines: list[str] = []

    top_section: Optional[str] = None
    # Active sub-context stack: (kind, indent)
    filter_indent: Optional[int] = None
    sources_indent: Optional[int] = None
    sources_others_indent: Optional[int] = None
    props_indent: Optional[int] = None

    for raw_line in text.splitlines(keepends=True):
        if raw_line.endswith("\r\n"):
            body, eol = raw_line[:-2], "\r\n"
        elif raw_line.endswith("\n"):
            body, eol = raw_line[:-1], "\n"
        else:
            body, eol = raw_line, ""

        stripped = body.lstrip(" \t")
        if not stripped or stripped.startswith("#"):
            out_lines.append(raw_line)
            continue

        indent = len(body) - len(stripped)
        content_no_comment, _ = _split_yaml_comment(stripped)
        is_list_item = bool(re.match(r"^-(?:\s|$)", content_no_comment))
        list_key_match = re.match(r"^-\s+([A-Za-z_][\w-]*):(?:\s|$)", content_no_comment)
        key_match = re.match(r"^([A-Za-z_][\w-]*):(?:\s|$)", content_no_comment)

        # Pop nested contexts when indentation returns to or above their header line.
        if filter_indent is not None and (indent < filter_indent or (indent == filter_indent and not is_list_item)):
            filter_indent = None
        if sources_others_indent is not None and (indent < sources_others_indent or (indent == sources_others_indent and not is_list_item)):
            sources_others_indent = None
        if sources_indent is not None and (indent < sources_indent or (indent == sources_indent and not is_list_item)):
            sources_indent = None
            sources_others_indent = None
        if props_indent is not None and (indent < props_indent or (indent == props_indent and not is_list_item)):
            props_indent = None

        if indent == 0 and key_match:
            key = key_match.group(1)
            top_section = key if key in _TOP_SECTION_KEYS else None
            filter_indent = 0 if key == "filters" else None
            sources_indent = None
            sources_others_indent = None
            props_indent = None
            if key == "filters":
                after_colon = body.index(":") + 1
                if body[after_colon:].strip() and not body[after_colon:].strip().startswith("#"):
                    body, _ = _replace_scalar_value(
                        body, after_colon,
                        lambda v: _rewrite_filter_expr(v, db_path, new_db_path, moves, root, changes),
                    )
            out_lines.append(body + eol)
            continue

        # Detect sub-sections inside views / schema.
        eff_key = list_key_match.group(1) if list_key_match else (key_match.group(1) if key_match else None)
        eff_indent = (indent + content_no_comment.index(eff_key)) if eff_key else indent

        if top_section == "views" and eff_key == "filters":
            filter_indent = eff_indent
            colon_pos = body.index(":", eff_indent) + 1
            if body[colon_pos:].strip() and not body[colon_pos:].strip().startswith("#"):
                body, _ = _replace_scalar_value(
                    body, colon_pos,
                    lambda v: _rewrite_filter_expr(v, db_path, new_db_path, moves, root, changes),
                )
            out_lines.append(body + eol)
            continue

        if top_section == "schema":
            if eff_key == "sources":
                sources_indent = eff_indent
                out_lines.append(body + eol)
                continue
            if eff_key == "properties":
                props_indent = eff_indent
                out_lines.append(body + eol)
                continue
            if sources_indent is not None:
                if eff_key == "primary":
                    colon_pos = body.index(":", eff_indent) + 1
                    def _tx_primary(v: str) -> str:
                        upd = _remap_dbase_source_value(v, db_path, new_db_path, moves, root)
                        if upd is not None and upd != v:
                            changes.append({"before": v, "after": upd})
                            return upd
                        return v
                    body, _ = _replace_scalar_value(body, colon_pos, _tx_primary)
                    out_lines.append(body + eol)
                    continue
                if eff_key == "others":
                    sources_others_indent = eff_indent
                    out_lines.append(body + eol)
                    continue
                if is_list_item and (sources_others_indent is not None or indent >= sources_indent):
                    dash_pos = body.index("-", indent) + 1
                    def _tx_source(v: str) -> str:
                        upd = _remap_dbase_source_value(v, db_path, new_db_path, moves, root)
                        if upd is not None and upd != v:
                            changes.append({"before": v, "after": upd})
                            return upd
                        return v
                    body, _ = _replace_scalar_value(body, dash_pos, _tx_source)
                    out_lines.append(body + eol)
                    continue
            if props_indent is not None and eff_key == "folder":
                colon_pos = body.index(":", eff_indent) + 1
                def _tx_folder(v: str) -> str:
                    upd = _remap_folder_value(v, db_path, new_db_path, moves, root)
                    if upd is not None and upd != v:
                        changes.append({"before": v, "after": upd})
                        return upd
                    return v
                body, _ = _replace_scalar_value(body, colon_pos, _tx_folder)
                out_lines.append(body + eol)
                continue
            if props_indent is not None and eff_key == "database":
                colon_pos = body.index(":", eff_indent) + 1
                def _tx_database(v: str) -> str:
                    upd = _remap_dbase_source_value(v, db_path, new_db_path, moves, root)
                    if upd is not None and upd != v:
                        changes.append({"before": v, "after": upd})
                        return upd
                    return v
                body, _ = _replace_scalar_value(body, colon_pos, _tx_database)
                out_lines.append(body + eol)
                continue

        if filter_indent is not None and is_list_item and indent > filter_indent:
            # Skip nested conjunction keys like `- and:` / `- or:` / `- not:`
            if not list_key_match:
                dash_pos = body.index("-", indent) + 1
                body, _ = _replace_scalar_value(
                    body, dash_pos,
                    lambda v: _rewrite_filter_expr(v, db_path, new_db_path, moves, root, changes),
                )
            out_lines.append(body + eol)
            continue

        out_lines.append(raw_line)

    return "".join(out_lines), changes


def _candidate_escapes_root(raw: str, root: Path, current_db: Path) -> bool:
    ref = parse_ref(raw)
    ref_path = ref["path"] if ref else raw.strip()
    if not ref_path:
        return False
    if os.path.isabs(ref_path):
        cand = Path(os.path.normpath(ref_path))
        return not is_inside(cand, root)
    if ref_path.startswith("./") or ref_path.startswith("../"):
        cand = Path(os.path.normpath(current_db.parent / ref_path))
        return not is_inside(cand, root)
    cleaned = ref_path.lstrip("/")
    root_cand = Path(os.path.normpath(root / cleaned))
    return not is_inside(root_cand, root)


def resolve_relation_targets(
    db_path: Path,
    parsed_db: dict[str, Any],
    root: Path,
    scope: Any = None,
) -> dict[str, dict[str, Any]]:
    """Resolve ``schema.properties[]`` relation targets (``database`` + optional ``view`` + legacy ``folder``).

    Returns ``field_name -> {"databasePath": Path | None, "databaseRaw": str | None,
    "view": str | None, "folderRaw": str | None, "error": str | None}``.
    Safe against direct self-cycles, path/symlink escape outside ``root``, and missing ``.dbase`` files.
    """
    out: dict[str, dict[str, Any]] = {}
    if not isinstance(parsed_db, dict):
        return out
    schema = parsed_db.get("schema")
    if not isinstance(schema, dict):
        return out
    props = schema.get("properties")
    if not isinstance(props, list):
        return out

    root_real = Path(os.path.realpath(root))
    db_real = Path(os.path.realpath(db_path))

    for prop in props:
        if not isinstance(prop, dict) or prop.get("type") != "relation":
            continue
        raw_name = prop.get("name")
        if not isinstance(raw_name, str) or not raw_name.strip():
            continue
        field_name = raw_name.strip()
        folder_raw = prop.get("folder").strip() if isinstance(prop.get("folder"), str) and prop.get("folder").strip() else None
        db_raw = prop.get("database").strip() if isinstance(prop.get("database"), str) and prop.get("database").strip() else None
        view_raw = prop.get("view").strip() if isinstance(prop.get("view"), str) and prop.get("view").strip() else None

        if db_raw is None:
            out[field_name] = {
                "databasePath": None,
                "databaseRaw": None,
                "view": view_raw,
                "folderRaw": folder_raw,
                "error": None,
            }
            continue

        ref = parse_ref(db_raw)
        ref_path = ref["path"] if ref else db_raw
        ref_id = ref["id"] if ref else None
        if not ref_path.lower().endswith(rules.DATABASE_SUFFIX):
            out[field_name] = {
                "databasePath": None,
                "databaseRaw": db_raw,
                "view": view_raw,
                "folderRaw": folder_raw,
                "error": f"relation database must end with {rules.DATABASE_SUFFIX}: {db_raw}",
            }
            continue

        target_path: Optional[Path] = None
        escaped = False
        resolved = resolve_dbase_ref_path(db_raw, root_real, db_real)
        if resolved is not None:
            cand, _style = resolved
            if cand.is_file() and is_inside(cand, root_real):
                target_path = Path(os.path.realpath(cand))
        elif _candidate_escapes_root(db_raw, root_real, db_real):
            escaped = True

        if target_path is None and not escaped and ref_id and scope is not None:
            try:
                scope.ensure_loaded()
                matches = (getattr(scope, "by_id", None) or {}).get(ref_id, [])
                if len(matches) == 1:
                    cand = Path(os.path.realpath(matches[0]))
                    if cand.is_file() and is_inside(cand, root_real) and cand.name.lower().endswith(rules.DATABASE_SUFFIX):
                        target_path = cand
            except Exception:  # noqa: BLE001
                pass

        if target_path is None:
            out[field_name] = {
                "databasePath": None,
                "databaseRaw": db_raw,
                "view": view_raw,
                "folderRaw": folder_raw,
                "error": (
                    f"relation database escapes project root: {db_raw}"
                    if escaped
                    else f"relation database not found: {db_raw}"
                ),
            }
            continue

        if target_path == db_real:
            out[field_name] = {
                "databasePath": None,
                "databaseRaw": db_raw,
                "view": view_raw,
                "folderRaw": folder_raw,
                "error": f"cycle detected: relation database references itself ({db_raw})",
            }
            continue

        out[field_name] = {
            "databasePath": target_path,
            "databaseRaw": db_raw,
            "view": view_raw,
            "folderRaw": folder_raw,
            "error": None,
        }

    return out
