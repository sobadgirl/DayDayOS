"""Standard Markdown links: finding them, resolving them, writing them, and re-pointing them on a move.

Obsidian ``[[...]]`` / ``![[...]]`` wiki links are explicitly not supported. A reference this layer writes
looks like ``[标题](路径 "id:编号")``: the label is for people, the path is the fast route, the id is what
still works after the file is renamed or moved. Links written by hand or by other tools may have no ``id:``;
they are rewritten by path alone, exactly as before.
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Optional
from urllib.parse import quote, unquote

from .rules import MEDIA_SUFFIXES

Moves = list[tuple[Path, Path]]

_SCHEME = re.compile(r"^[A-Za-z][A-Za-z0-9+.-]+:")
_FENCE = re.compile(r"^ {0,3}(?:>[ \t]?)*[ \t]*(`{3,}|~{3,})")
_REFERENCE = re.compile(r"^ {0,3}\[[^\]\n]+\]:[ \t]*(<[^<>\n]*>|\S+)", re.MULTILINE)
_FRONTMATTER = re.compile(r"\A﻿?---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?=\r?\n|\Z)")
_TAG = re.compile(r"(?<!\S)#([\w/-]+)")
# The quotes may be YAML-escaped (``\"id:…\"``) or doubled (``''id:…''``) when the link sits in front matter.
_ID_TITLE = re.compile(r"""\A>?[ \t]+(?:\\?"id:([^"\\\s]+)\\?"|'{1,2}id:([^'\s]+)'{1,2}|\(id:([^)\s]+)\))""")
MAX_OUTGOING = 200


@dataclass
class Link:
    start: int  # destination span, without angle brackets
    end: int
    raw: str
    angled: bool
    id: Optional[str] = None
    front: bool = False  # written in the front matter, i.e. a relation value


def moved(path: Path, moves: Moves) -> Path:
    for source, target in moves:
        if path == source or path.is_relative_to(source):
            return target / path.relative_to(source)
    return path


def mask_code(text: str) -> str:
    """Blank out front matter, fenced blocks and inline code, keeping every offset."""
    blank = lambda value: re.sub(r"[^\r\n]", " ", value)
    front = re.match(r"---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?=\r?\n|$)", text)
    if front:
        text = blank(front.group(0)) + text[front.end():]
    lines, fence = [], ""
    for line in text.splitlines(keepends=True):
        mark = _FENCE.match(line)
        if fence:
            if mark and mark.group(1).startswith(fence) and not line[mark.end():].strip():
                fence = ""
            lines.append(blank(line))
        elif mark:
            fence = mark.group(1)
            lines.append(blank(line))
        else:
            lines.append(line)
    return re.sub(r"(?<![`\\])(`+)(?!`)((?:(?!\n[ \t]*\n)[\s\S])*?)(?<!`)\1(?!`)", lambda m: blank(m.group(0)), "".join(lines))


def _destination(text: str, at: int) -> Optional[Link]:
    while at < len(text) and text[at] in " \t":
        at += 1
    if text[at:at + 1] == "<":
        end = text.find(">", at + 1)
        if end < 0 or "\n" in text[at:end]:
            return None
        return Link(at + 1, end, text[at + 1:end], True)
    end, depth = at, 0
    while end < len(text) and not text[end].isspace():
        if text[end] == "(":
            depth += 1
        elif text[end] == ")":
            if not depth:
                break
            depth -= 1
        end += 1
    return Link(at, end, text[at:end], False) if end > at else None


def _is_local_media_raw(raw: str) -> bool:
    path, _ = _split(raw)
    if not path or path.startswith("//") or _SCHEME.match(path):
        return False
    return Path(unquote(path)).suffix.lower() in MEDIA_SUFFIXES


def find_links(text: str, *, include_front_media: bool = False) -> list[Link]:
    masked = mask_code(text)
    front = _FRONTMATTER.match(text)
    body = front.end() if front else 0
    links = [link for match in re.finditer(r"\]\(", masked) if (link := _destination(masked, match.end()))]
    for match in _REFERENCE.finditer(masked):
        value = match.group(1)
        angled = value.startswith("<")
        start = match.start(1) + angled
        links.append(Link(start, match.end(1) - angled, value[1:-1] if angled else value, angled))
    links = [link for link in links if link.start >= body]
    # Front matter is data: only id-carrying links may be rewritten; read-only queries may also include local media links.
    for match in re.finditer(r"\]\(", text[:body]):
        link = _destination(text[:body], match.end())
        if not link:
            continue
        if _ID_TITLE.match(text[link.end:link.end + 200]) or (include_front_media and _is_local_media_raw(link.raw)):
            link.front = True
            links.append(link)
    result = []
    for link in sorted(links, key=lambda item: item.start):
        match = _ID_TITLE.match(text[link.end:link.end + 200])
        result.append(Link(link.start, link.end, text[link.start:link.end], link.angled,
                           next((group for group in match.groups() if group), None) if match else None, link.front))
    return result


def _split(raw: str) -> tuple[str, str]:
    path, mark, fragment = raw.partition("#")
    return path, mark + fragment


def link_target(raw: str, document: Path) -> Optional[tuple[Path, str, str]]:
    """``(absolute target, written path, fragment)`` for a link naming a local file."""
    path, fragment = _split(raw)
    if not path or path.startswith("//") or _SCHEME.match(path):
        return None
    decoded = unquote(path)
    return Path(os.path.normpath(os.path.join(document.parent, decoded))), path, fragment


def _escape_path(value: str) -> str:
    """Keep UTF-8 Chinese and spaces readable; escape only link syntax delimiters and hex-like ``%XX``."""
    value = value.replace("<", "%3C").replace(">", "%3E").replace("#", "%23")
    return re.sub(r"%(?=[0-9A-Fa-f]{2})", "%25", value)


def _wrap_destination(value: str, angled: bool) -> str:
    """Wrap destinations containing whitespace or parens in ``<...>`` unless already inside angle brackets."""
    return f"<{value}>" if not angled and re.search(r"[\s()]", value) else value


def written(target: Path, document: Path, original: str, angled: bool) -> str:
    """``target`` spelled from ``document`` in readable UTF-8 (never percent-encoding Chinese)."""
    if os.path.isabs(unquote(original)):
        value = target.as_posix()
    else:
        value = Path(os.path.relpath(target, document.parent)).as_posix()
        if original.startswith("./") and not value.startswith("."):
            value = f"./{value}"
    if original.endswith("/"):
        value += "/"
    return _escape_path(value)


def destination(target: Path, document: Path, original: str, link: Link, fragment: str = "") -> str:
    """:func:`written` plus optional fragment, wrapping whitespace/parens in ``<...>`` (and YAML-safe in front matter)."""
    value = written(target, document, original, link.angled)
    if link.front:
        value = value.replace("'", "%27").replace('"', "%22").replace("\\", "%5C")
    decoded_fragment = unquote(fragment).replace("<", "%3C").replace(">", "%3E") if fragment else ""
    return _wrap_destination(value + decoded_fragment, link.angled)


def _renamed_label(text: str, link: Link, old: Path, new: Path) -> Optional[tuple[int, int, str]]:
    """Keep a link's label current when it matched the old filename (with or without extension) or record folder."""
    opening = text.rfind("\n", 0, link.start) + 1
    match = re.search(r"\[((?:\\.|[^\[\]\\])*)\]\(<?$", text[opening:link.start])
    if not match:
        return None
    label = re.sub(r"\\+([\\\[\]])", r"\1", match.group(1))
    if label == old.name and new.name != old.name:
        name = new.name
    elif label == old.stem and new.stem != old.stem:
        name = new.stem
    elif link.front and label == old.parent.name and new.parent.name != old.parent.name and new.parent.parent == old.parent.parent:
        name = new.parent.name
    else:
        return None
    if link.front:
        # No quotes or backslashes: they would need escaping that depends on how the YAML string is quoted.
        name = name.replace("'", "’").replace('"', "”").replace("\\", "＼").replace("[", "［").replace("]", "］")
    else:
        name = re.sub(r"([\\\[\]])", r"\\\1", name)
    return opening + match.start(1), opening + match.end(1), name


def make_link(label: str, document: Path, target: Path, target_id: Optional[str]) -> str:
    """A new reference from ``document`` to ``target``: label, readable relative path, and the id as link title."""
    value = _wrap_destination(_escape_path(Path(os.path.relpath(target, document.parent)).as_posix()), angled=False)
    safe_label = re.sub(r"([\\\[\]])", r"\\\1", label)
    suffix = f' "id:{target_id}"' if target_id else ""
    return f"[{safe_label}]({value}{suffix})"


def decode_local_links(text: str, document: Path) -> tuple[str, list[dict]]:
    """Rewrite percent-encoded local file links to readable UTF-8 (wrapping spaces/parens in ``<...>``).

    External URLs, code blocks and link titles (including ``id:``) stay untouched.
    """
    changes, pieces, position = [], [], 0
    for link in find_links(text):
        found = link_target(link.raw, document)
        if not found:
            continue
        raw_path, fragment = _split(link.raw)
        if not re.search(r"%[0-9A-Fa-f]{2}", link.raw):
            continue
        decoded_path = _escape_path("/".join(unquote(part) for part in raw_path.split("/")))
        if link.front:
            decoded_path = decoded_path.replace("'", "%27").replace('"', "%22").replace("\\", "%5C")
        decoded_fragment = unquote(fragment).replace("<", "%3C").replace(">", "%3E") if fragment else ""
        value = _wrap_destination(decoded_path + decoded_fragment, link.angled)
        if value == link.raw:
            continue
        pieces += [text[position:link.start], value]
        position = link.end
        changes.append({"before": link.raw, "after": value})
    return "".join(pieces) + text[position:], changes


def rewrite_links(text: str, document: Path, moves: Moves) -> tuple[str, list[dict]]:
    """``text`` of ``document`` as it must read after ``moves`` happen. Titles, ids and code stay as written."""
    new_document = moved(document, moves)
    changes, pieces, position = [], [], 0
    for link in find_links(text):
        found = link_target(link.raw, document)
        if not found:
            continue
        old, spelled, fragment = found
        new = moved(old, moves)
        if new == old and new_document == document:
            continue
        # Only rewrite what names a real file: `[x](y)` is not necessarily a path.
        if not old.exists():
            continue
        if os.path.isabs(unquote(spelled)):
            if new == old:
                continue
        elif os.path.relpath(new, new_document.parent) == os.path.relpath(old, document.parent):
            continue
        value = destination(new, new_document, spelled, link, fragment)
        if value == link.raw:
            continue
        label = _renamed_label(text, link, old, new)
        if label and label[0] >= position:
            pieces += [text[position:label[0]], label[2]]
            position = label[1]
        pieces += [text[position:link.start], value]
        position = link.end
        changes.append({"before": link.raw, "after": value})
    return "".join(pieces) + text[position:], changes


NameIndex = dict[str, list[Path]]


def rewrite_all(text: str, document: Path, moves: Moves, root: Optional[Path] = None, names: Optional[NameIndex] = None) -> tuple[str, list[dict]]:
    """Rewrite standard Markdown links after moves (wiki links are not supported)."""
    return rewrite_links(text, document, moves)


# --- What a document says, for the index ---------------------------------------

def outgoing(text: str, document: Path) -> list[dict]:
    """Local standard Markdown links of ``text`` as stored in the index (path relative to the document)."""
    seen: dict[tuple, dict] = {}
    for link in find_links(text, include_front_media=True):
        found = link_target(link.raw, document)
        if not found:
            continue
        entry = {"路径": unquote(found[1])}
        if link.id:
            entry["id"] = link.id
        seen.setdefault(("p", entry["路径"], link.id), entry)
    return list(seen.values())[:MAX_OUTGOING]


def view_fields(text: str, document: Path) -> dict:
    """What a database view needs from a note besides its tags: raw front matter, links and embeds."""
    front = _FRONTMATTER.match(text)
    found_links, embeds = [], []
    for link in find_links(text, include_front_media=True):
        found = link_target(link.raw, document)
        if not found:
            continue
        written = unquote(found[1])
        opening = text.rfind("\n", 0, link.start) + 1
        match = re.search(r"(!?)\[((?:\\.|[^\[\]\\])*)\]\(<?$", text[opening:link.start])
        display = re.sub(r"\\+([\\\[\]])", r"\1", match.group(2)) if match and match.group(2) else written
        (embeds if match and match.group(1) else found_links).append({"link": written, "display": display})
    fields: dict = {"头": front.group(1) if front else None}  # always present: marks the entry as complete
    if found_links:
        fields["链接"] = found_links
    if embeds:
        fields["嵌入"] = embeds
    return fields


def tags(text: str) -> list[str]:
    masked = mask_code(text)
    return sorted({match.group(1) for match in _TAG.finditer(masked) if not match.group(1).isdigit()})[:MAX_OUTGOING]


def rewrite_ids(text: str, mapping: dict[str, str]) -> tuple[str, int]:
    """Replace ``id:`` link titles using ``mapping`` (old id -> new id); returns the text and the count."""
    count = 0
    pieces, position = [], 0
    for link in find_links(text):
        if link.id and link.id in mapping:
            match = _ID_TITLE.match(text[link.end:link.end + 200])
            at = link.end + match.start(next(i for i, g in enumerate(match.groups(), 1) if g))
            pieces += [text[position:at], mapping[link.id]]
            position = at + len(link.id)
            count += 1
    return "".join(pieces) + text[position:], count


def retarget(text: str, resolve_from: Path, write_from: Path,
             chooser: Callable[[Link, Path], Optional[tuple[Path, Optional[str]]]]) -> tuple[str, list[dict]]:
    """Rewrite link paths (and ids) where ``chooser(link, resolved_path)`` returns a new ``(path, id)``.

    Links are read as if written in ``resolve_from`` and spelled as seen from ``write_from``; they differ when
    a copy of a document is rewritten. The chooser decides what changes, this function only edits the text.
    """
    changes, pieces, position = [], [], 0
    for link in find_links(text):
        found = link_target(link.raw, resolve_from)
        if not found:
            continue
        old, spelled, fragment = found
        decision = chooser(link, old)
        if decision is None:
            continue
        new_path, new_id = decision
        edits = [(link.start, link.end, destination(new_path, write_from, spelled, link, fragment))]
        if new_id and link.id and new_id != link.id:
            match = _ID_TITLE.match(text[link.end:link.end + 200])
            at = link.end + match.start(next(i for i, g in enumerate(match.groups(), 1) if g))
            edits.append((at, at + len(link.id), new_id))
        label = _renamed_label(text, link, old, new_path) if old.name != new_path.name else None
        if label and label[0] >= position:
            edits.insert(0, label)
        if all(text[a:b] == v for a, b, v in edits):
            continue
        for a, b, v in edits:
            pieces += [text[position:a], v]
            position = b
        changes.append({"before": link.raw, "after": destination(new_path, write_from, spelled, link, fragment)})
    return "".join(pieces) + text[position:], changes
