"""Hermes-compatible ``@`` context reference completion for DayDayOS.

Thin adapter over ``doc_store.search``: reads directly from the project's existing indexes
(``<DAYDAYOS_HOME>/db/<project_id>/index.sqlite`` with ``.files.index.jsonl`` shard fallback)
without walking the filesystem. Filename/path hits come first; 2+ char queries also match FTS5 body text.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Callable, Optional


def _get_search():
    existing = sys.modules.get("daydayos_doc_store")
    if existing is not None and hasattr(existing, "search"):
        return existing.search
    from doc_store import search  # type: ignore[import-not-found]
    return search


def complete_references(
    cwd: str,
    word: str,
    *,
    limit: int = 30,
    deny: Optional[Callable[[Path], bool]] = None,
    include_content: bool = True,
) -> list[dict[str, str]]:
    """Return Hermes-compatible ``@`` completion items from project indexes at *cwd*."""
    return _get_search().search_index(cwd, word, limit=limit, include_content=include_content, deny=deny)


def verify_file_reference(
    cwd: str,
    target_path: str,
    *,
    deny: Optional[Callable[[Path], bool]] = None,
) -> Optional[dict[str, str]]:
    """Verify *target_path* exists as a non-folder entry in the index inside *cwd*."""
    return _get_search().verify_in_index(cwd, target_path, deny=deny)
