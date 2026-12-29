"""Unit tests for index-only ``doc_store.search``, CLI ``search``, and ``references_api``."""

from __future__ import annotations

import io
import json
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

DASHBOARD_DIR = Path(__file__).resolve().parents[2] / "plugin" / "dashboard"
if str(DASHBOARD_DIR) not in sys.path:
    sys.path.insert(0, str(DASHBOARD_DIR))

import references_api as refs  # noqa: E402
from doc_store import Scope, cli, refs_index, search  # noqa: E402


class IndexSearchTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name).resolve()
        self.home_patch = patch.dict(os.environ, {"DAYDAYOS_HOME": str(self.root.parent / f"home-{self.root.name}")})
        self.home_patch.start()
        (self.root / "src").mkdir()
        (self.root / "src" / "app.ts").write_text("export {}\n", encoding="utf-8")
        (self.root / "src" / "utils").mkdir()
        (self.root / "src" / "utils" / "helper.ts").write_text("export {}\n", encoding="utf-8")
        (self.root / "资料").mkdir()
        (self.root / "资料" / "设计 稿.md").write_text("# 稿\n", encoding="utf-8")
        (self.root / "README.md").write_text("# hi\n", encoding="utf-8")
        (self.root / ".env").write_text("SECRET=1\n", encoding="utf-8")
        (self.root / "node_modules").mkdir()
        (self.root / "node_modules" / "ignored.js").write_text("", encoding="utf-8")

        # Build the real shard manifest (.files.index.jsonl / .files.jsonl) and refs.sqlite.
        scope = Scope([self.root], deny=lambda p: p.name == ".env", stamp=False)
        scope.refresh(auto=False, stamp=False)
        refs_index.sync_from_manifest(self.root)

        # Add an unindexed file AFTER building the index to prove zero os.scandir fallback.
        (self.root / "unindexed.txt").write_text("not in index\n", encoding="utf-8")

    def tearDown(self) -> None:
        self.home_patch.stop()
        self.tmp.cleanup()

    def test_bare_at_reads_only_index_and_returns_directives(self) -> None:
        items = refs.complete_references(str(self.root), "@")
        texts = [item["text"] for item in items]
        self.assertIn("@diff", texts)
        self.assertIn("@staged", texts)
        self.assertIn("@file:", texts)
        self.assertIn("@folder:", texts)
        self.assertIn("@file:README.md", texts)
        self.assertIn("@folder:src/", texts)
        self.assertNotIn("@file:unindexed.txt", texts)
        self.assertNotIn("@file:.env", texts)
        self.assertNotIn("@folder:node_modules/", texts)

    def test_file_and_folder_prefixes_filter_kind(self) -> None:
        files = [item["text"] for item in refs.complete_references(str(self.root), "@file:")]
        folders = [item["text"] for item in refs.complete_references(str(self.root), "@folder:")]
        self.assertIn("@file:README.md", files)
        self.assertNotIn("@folder:src/", files)
        self.assertIn("@folder:src/", folders)
        self.assertNotIn("@file:README.md", folders)

    def test_search_ranking_and_directory_listing(self) -> None:
        items = refs.complete_references(str(self.root), "@helper")
        self.assertEqual(items[0]["text"], "@file:src/utils/helper.ts")
        chinese = refs.complete_references(str(self.root), "@file:设计")
        self.assertEqual(chinese[0]["text"], "@file:资料/设计 稿.md")
        listed = [item["text"] for item in refs.complete_references(str(self.root), "@src/")]
        self.assertEqual(listed, ["@folder:src/utils/", "@file:src/app.ts"])

    def test_sqlite_source_queries_refs_db_directly(self) -> None:
        items = search.search_index(self.root, "设计", source="sqlite", include_meta_fields=True)
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["path"], "资料/设计 稿.md")
        self.assertEqual(items[0]["text"], "@file:资料/设计 稿.md")
        # index.sqlite holds all files, while kind="doc" restricts to Markdown/.dbase docs.
        self.assertEqual(search.search_index(self.root, "helper.ts", source="sqlite")[0]["text"], "@file:src/utils/helper.ts")
        self.assertEqual(search.search_index(self.root, "helper.ts", source="sqlite", kind="doc"), [])

    def test_missing_index_returns_no_disk_files(self) -> None:
        with tempfile.TemporaryDirectory() as empty_dir:
            (Path(empty_dir) / "loose.txt").write_text("x", encoding="utf-8")
            bare_texts = [item["text"] for item in refs.complete_references(empty_dir, "@")]
            self.assertIn("@file:", bare_texts)
            self.assertNotIn("@file:loose.txt", bare_texts)
            self.assertEqual(refs.complete_references(empty_dir, "@loose"), [])

    def test_blocks_traversal_and_sensitive_files(self) -> None:
        self.assertEqual(refs.complete_references(str(self.root), "@file:../etc/passwd"), [])
        self.assertEqual(
            refs.complete_references(
                str(self.root),
                "@file:README.md",
                deny=lambda p: p.name == "README.md",
            ),
            [],
        )

    def test_verify_in_index(self) -> None:
        ok = refs.verify_file_reference(str(self.root), str(self.root / "资料" / "设计 稿.md"))
        self.assertIsNotNone(ok)
        self.assertEqual(ok["token"], "@file:`资料/设计 稿.md`")
        self.assertIsNone(refs.verify_file_reference(str(self.root), str(self.root / "unindexed.txt")))
        self.assertIsNone(refs.verify_file_reference(str(self.root), str(self.root / "src")))
        self.assertIsNone(refs.verify_file_reference(str(self.root), "/etc/passwd"))

    def test_cli_search_outputs_json(self) -> None:
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = cli.run(["--root", str(self.root), "--no-stamp", "search", "@helper"])
        self.assertEqual(code, 0)
        payload = json.loads(buf.getvalue())
        self.assertEqual(payload["items"][0]["path"], "src/utils/helper.ts")
        self.assertEqual(payload["items"][0]["text"], "@file:src/utils/helper.ts")


if __name__ == "__main__":
    unittest.main()
