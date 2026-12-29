"""Backward-compatible wrapper delegating reference-graph calls to :mod:`doc_store.file_index`.

The reference index now lives inside ``<DAYDAYOS_HOME>/db/<project_id>/index.sqlite`` alongside the full file
list and FTS5 content search index (instead of ``<root>/.daydayos/refs.sqlite``).
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Optional

from . import file_index


def refs_db_path(root: Path) -> Path:
    return file_index.index_db_path(root)


def sync_from_manifest(root: Path) -> dict[str, Any]:
    return file_index.sync_from_manifest(root)


def ensure_synced(root: Path) -> bool:
    return file_index.ensure_synced(root)


def backlinks(root: Path, target_path: Path, target_id: Optional[str] = None) -> list[Path]:
    return file_index.backlinks(root, target_path, target_id)


def candidates_for_moves(root: Path, moves: list[tuple[Path, Path]]) -> set[Path]:
    return file_index.candidates_for_moves(root, moves)


def pattern_matches_for_moves(root: Path, moves: list[tuple[Path, Path]]) -> dict[Path, list[str]]:
    return file_index.pattern_matches_for_moves(root, moves)


def stats(root: Path) -> dict[str, Any]:
    return file_index.stats(root)


def graph_snapshot(root: Path) -> dict[str, Any]:
    return file_index.graph_snapshot(root)
