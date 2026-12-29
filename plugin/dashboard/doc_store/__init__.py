"""Document storage and management layer: ids, same-name sub-folders, indexes, links, reconcile.

Pure Python standard library (PyYAML is used when present). Importable from the Hermes plugin API and runnable
as ``python -m doc_store`` for command-line and AI use. Design: docs/proposals/document-storage-layer.md.
"""

from . import config, content, dbase_config, dbase_refs, file_index, formula_engine, frontmatter, journal, links, ops, query_index, refs_index, search, service, settings, tasks  # noqa: F401
from .errors import DocStoreError
from .ids import new_id, valid_id
from .index import read_index, scan_folder
from .moves import apply_moves, check_moves, pair_moves, plan_moves
from .paths import roots_of
from .scope import Scope

__all__ = ["DocStoreError", "Scope", "apply_moves", "check_moves", "content", "dbase_config", "dbase_refs", "file_index", "formula_engine", "new_id", "pair_moves", "plan_moves",
           "query_index", "read_index", "refs_index", "roots_of", "scan_folder", "search", "tasks", "valid_id"]
