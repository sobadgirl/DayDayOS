"""Tests for ``files.last_accessed``, in-place move tracking, external rename carryover, and B-order ranking."""

from __future__ import annotations

import os
import sqlite3
import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parents[2] / "plugin/dashboard"))

from doc_store import file_index, index, migrations, search, service, task_store  # noqa: E402
from doc_store.moves import apply_moves, check_moves, plan_moves  # noqa: E402
from doc_store.scope import Scope  # noqa: E402
from doc_store.task_store import TaskStore  # noqa: E402


class FileAccessAndRankingTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        base = Path(os.path.realpath(self.temp.name))
        self.home_patch = patch.dict(os.environ, {"DAYDAYOS_HOME": str(base / "daydayos-home")})
        self.home_patch.start()
        self.root = base / "project"
        self.root.mkdir()
        self.quiet = index.QUIET_SECONDS
        index.QUIET_SECONDS = 0
        self.scope = Scope([self.root], deny=lambda p: p.name == ".env")

    def tearDown(self):
        index.QUIET_SECONDS = self.quiet
        service.stop_all()
        self.home_patch.stop()
        self.temp.cleanup()

    def write(self, rel: str, text: str) -> Path:
        path = self.root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return path

    def _row(self, rel: str):
        db = file_index.index_db_path(self.root)
        with closing(sqlite3.connect(str(db))) as conn:
            conn.row_factory = sqlite3.Row
            return conn.execute("SELECT rowid, path, name, folder, last_accessed, change_seq FROM files WHERE path = ?", (rel,)).fetchone()

    def _change_seq(self) -> int:
        db = file_index.index_db_path(self.root)
        with closing(sqlite3.connect(str(db))) as conn:
            return int(conn.execute("SELECT value FROM meta WHERE key = 'change_seq'").fetchone()[0])

    def test_in_place_migration_adds_last_accessed_without_wiping_rows(self):
        self.write("a.md", "# alpha\n")
        self.scope.refresh()
        file_index.sync_from_manifest(self.root)
        db = file_index.index_db_path(self.root)
        seq_before = self._change_seq()

        # Simulate a legacy v2 index.sqlite (meta.schema_version='2', user_version=0, no last_accessed column).
        with closing(sqlite3.connect(str(db))) as conn, conn:
            conn.execute("CREATE TABLE files_old AS SELECT path, sha256, size, mtime, kind, doc_id, name, folder, searchable, fts_sha256, shard_dir, change_seq FROM files")
            conn.execute("DROP TABLE files")
            conn.execute("ALTER TABLE files_old RENAME TO files")
            conn.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', '2')")
            conn.execute("PRAGMA user_version = 0")

        self.assertTrue(file_index.touch_file_access(self.root, "a.md", accessed_at=123456))
        row = self._row("a.md")
        self.assertEqual(int(row["last_accessed"]), 123456)
        self.assertEqual(self._change_seq(), seq_before)
        with closing(sqlite3.connect(str(db))) as conn:
            self.assertEqual(migrations.user_version(conn), file_index.SCHEMA_VERSION)

    def test_task_store_migrates_v1_to_v2_and_adds_vector_log(self):
        logs_dir = Path(self.temp.name) / "logs-mig"
        logs_dir.mkdir()
        logs_db = logs_dir / "logs.sqlite"
        with closing(sqlite3.connect(str(logs_db))) as conn, conn:
            conn.execute("CREATE TABLE tasks (task TEXT PRIMARY KEY, stopped INTEGER NOT NULL DEFAULT 0)")
            conn.execute("INSERT INTO tasks (task, stopped) VALUES ('index', 1)")
            conn.execute("PRAGMA user_version = 1")

        store = TaskStore(logs_dir)
        with closing(sqlite3.connect(str(store.path))) as conn:
            self.assertEqual(migrations.user_version(conn), task_store.SCHEMA_VERSION)
            tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
            self.assertIn("vector_log", tables)
            self.assertEqual(conn.execute("SELECT stopped FROM tasks WHERE task='index'").fetchone()[0], 1)

    def test_api_move_preserves_rowid_and_last_accessed_for_file_and_companion(self):
        doc = self.write("A/B/课件.md", "# 课件\n")
        self.write("A/B/课件/画板.excalidraw", "{}")
        self.scope.refresh()
        file_index.sync_from_manifest(self.root)

        self.assertTrue(file_index.touch_file_access(self.root, "A/B/课件.md", accessed_at=2000))
        self.assertTrue(file_index.touch_file_access(self.root, "A/B/课件/画板.excalidraw", accessed_at=3000))
        doc_rowid = self._row("A/B/课件.md")["rowid"]
        board_rowid = self._row("A/B/课件/画板.excalidraw")["rowid"]

        planned = check_moves(str(doc), str(self.root / "A/新课件.md"), [str(self.root)], self.scope, lambda _p: False)
        plan = plan_moves(self.scope, planned)
        apply_moves(self.scope, planned, plan["token"])

        moved_doc = self._row("A/新课件.md")
        moved_board = self._row("A/新课件/画板.excalidraw")
        self.assertIsNotNone(moved_doc)
        self.assertIsNotNone(moved_board)
        self.assertEqual(moved_doc["rowid"], doc_rowid)
        self.assertEqual(moved_board["rowid"], board_rowid)
        self.assertEqual(int(moved_doc["last_accessed"]), 2000)
        self.assertEqual(int(moved_board["last_accessed"]), 3000)

    def test_external_rename_carries_over_last_accessed_by_unique_doc_id(self):
        old = self.write("old.md", "---\n_id: DOCUNIQ001\n---\nhello\n")
        self.scope.refresh()
        file_index.sync_from_manifest(self.root)
        self.assertTrue(file_index.touch_file_access(self.root, "old.md", accessed_at=9999))

        os.rename(old, self.root / "new.md")
        self.scope.refresh()
        file_index.sync_from_manifest(self.root)

        self.assertIsNone(self._row("old.md"))
        self.assertEqual(int(self._row("new.md")["last_accessed"]), 9999)

    def test_b_order_ranks_match_then_recency_then_distance(self):
        self.assertEqual(search.directory_distance("A/B/C/D/课件.md", "A/B/C/D/同级.md"), 0)
        self.assertEqual(search.directory_distance("A/B/C/D/课件.md", "A/B/C/D/课件/画板.excalidraw"), 0)
        self.assertEqual(search.directory_distance("A/B/C/D/课件.md", "A/B/C/笔记.md"), 1)
        self.assertEqual(search.directory_distance("A/B/C/D/课件.md", "A/B/C/D/E/笔记.md"), 1)
        self.assertEqual(search.directory_distance("A/B/C/D/课件.md", "A/B/笔记.md"), 2)
        self.assertEqual(search.directory_distance("A/B/C/D/课件.md", "A/B/C/D/E/F/笔记.md"), 2)

        self.write("A/B/C/D/课件.md", "# 课件\n")
        self.write("A/B/C/D/同级画板.md", "1")
        self.write("A/B/C/D/课件/画板.excalidraw", "{}")
        self.write("A/B/C/近画板.md", "2")
        self.write("A/B/C/D/E/F/G/远画板.md", "3")
        self.write("A/B/C/D/E/F/G/H/I/J/最远最近访问画板.md", "4")
        self.scope.refresh()
        file_index.sync_from_manifest(self.root)

        # Far file visited most recently should outrank unvisited closer files within same match tier.
        self.assertTrue(file_index.touch_file_access(self.root, "A/B/C/D/E/F/G/H/I/J/最远最近访问画板.md", accessed_at=5000))
        self.assertTrue(file_index.touch_file_access(self.root, "A/B/C/近画板.md", accessed_at=2000))

        result = search.search_content(
            self.root,
            "画板",
            include_content=False,
            from_path="A/B/C/D/课件.md",
            limit=20,
        )
        paths = [item["path"] for item in result["items"]]
        # Prefix match (`画板.excalidraw` starts with `画板`) beats substring matches.
        self.assertEqual(paths[0], "A/B/C/D/课件/画板.excalidraw")
        # Within substring matches: recency desc -> distance asc.
        self.assertEqual(paths[1:], [
            "A/B/C/D/E/F/G/H/I/J/最远最近访问画板.md",
            "A/B/C/近画板.md",
            "A/B/C/D/同级画板.md",
            "A/B/C/D/E/F/G/远画板.md",
        ])


if __name__ == "__main__":
    unittest.main()
