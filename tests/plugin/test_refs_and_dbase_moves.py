"""Tests for ``doc_store.dbase_refs``, ``doc_store.refs_index`` (``refs.sqlite``), manifest fingerprints,
nested-project shard reuse, and ``.dbase`` rename/move reference rewriting.

Run with: ``npm run test:plugin``.
"""

from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parents[2] / "plugin/dashboard"))

from doc_store import dbase_refs, index, query_index, refs_index, service  # noqa: E402
from doc_store.moves import apply_moves, check_moves, plan_moves  # noqa: E402
from doc_store.scope import Scope  # noqa: E402


class RefsAndDbaseMovesTest(unittest.TestCase):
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

    def read(self, rel: str) -> str:
        return (self.root / rel).read_text(encoding="utf-8")

    def test_extract_refs_and_manifest_fingerprints_detect_content_only_edits(self):
        self.write("任务/买菜.md", "# 买菜\n")
        self.write("项目/官网.md", "# 官网\n")
        self.write("assets/icon.png", "png")
        db_text = (
            "schema:\n"
            "  version: 1\n"
            "  properties:\n"
            "    - name: 项目\n"
            "      type: relation\n"
            "      folder: ./项目\n"
            "filters:\n"
            "  and:\n"
            '    - file.ext == "md"\n'
            '    - file.folder == "任务"\n'
            "views:\n"
            "  - type: table\n"
            "    name: 全部\n"
            "    id: vt1\n"
            "    filters:\n"
            "      and:\n"
            '        - file.inFolder("任务")\n'
        )
        db = self.write("总表.dbase", db_text)
        self.scope.refresh()

        shard = index.read_index(self.root)
        self.assertEqual(index.VERSION, 4)
        self.assertIn("指纹", shard["总表.dbase"])
        refs = shard["总表.dbase"]["引用"]
        kinds = {(r["kind"], r["targetKind"], r.get("path"), r.get("op")) for r in refs}
        self.assertIn(("property_folder", "folder", "./项目", None), kinds)
        self.assertIn(("filter", "folder", "任务", "eq"), kinds)
        self.assertIn(("view_filter", "folder", "任务", "inFolder"), kinds)

        # index.sqlite syncs all shards (including `assets` so @/filename search finds it) while `nodes` counts docs only.
        info = refs_index.stats(self.root)
        self.assertTrue(info["exists"])
        self.assertEqual(info["shards"], 4)  # root, 任务, 项目, assets
        self.assertEqual(info["nodes"], 3)  # md + dbase docs only
        self.assertGreaterEqual(info["files"], 4)  # includes assets/icon.png
        self.assertFalse((self.root / ".daydayos/query.sqlite").exists())

        manifest_before = (self.root / ".files.index.jsonl").read_text(encoding="utf-8")
        header_before = json.loads(manifest_before.splitlines()[0])
        self.assertIn("rootHash", header_before)

        # Edit filter content inside 总表.dbase (same file count, same doc count) -> rev & rootHash MUST update.
        self.write("总表.dbase", db_text.replace('file.folder == "任务"', 'file.folder == "项目"'))
        self.scope.refresh()
        manifest_after = (self.root / ".files.index.jsonl").read_text(encoding="utf-8")
        header_after = json.loads(manifest_after.splitlines()[0])
        self.assertNotEqual(header_before["rootHash"], header_after["rootHash"])

        # Incremental sync on unchanged manifest reads ZERO shards.
        with patch.object(index, "read_index", side_effect=AssertionError("should skip unchanged shards")):
            res = refs_index.sync_from_manifest(self.root)
        self.assertEqual(res["updatedShards"], 0)

        # Deleting refs.sqlite rebuilds cleanly from shards without reading source .md/.dbase files.
        refs_index.refs_db_path(self.root).unlink()
        self.assertTrue(refs_index.ensure_synced(self.root))
        self.assertEqual(refs_index.stats(self.root)["nodes"], 3)

    def test_rename_folder_rewrites_dbase_filters_in_folder_sources_and_property_folder(self):
        self.write("文件类型样例/25-关联数据库/项目/官网.md", "# 官网\n")
        self.write("文件类型样例/25-关联数据库/任务.md", "# 任务\n")
        rel_db = self.write(
            "文件类型样例/25-关联数据库/关联数据库.dbase",
            "# 保留注释\n"
            "schema:\n"
            "  version: 1\n"
            "  properties:\n"
            "    - name: 项目\n"
            "      type: relation\n"
            "      folder: ./项目  # 行内注释\n"
            "filters:\n"
            "  and:\n"
            '    - file.ext == "md"\n'
            '    - file.folder == "文件类型样例/25-关联数据库"\n'
            "views:\n"
            "  - type: table\n"
            "    name: 全部\n"
            "    id: v1\n"
            "    filters:\n"
            "      and:\n"
            '        - file.inFolder("文件类型样例/25-关联数据库")\n',
        )
        task_db = self.write(
            "外部汇总.dbase",
            "schema:\n"
            "  version: 1\n"
            "  sources:\n"
            "    - 文件类型样例/25-关联数据库\n"
            '    - \'[关联库](文件类型样例/25-关联数据库/关联数据库.dbase "id:01TESTID00000001")\'\n'
            '    - "文件类型样例/**"\n'
            "filters:\n"
            "  and:\n"
            '    - file.folder.startsWith("文件类型样例/25-关联数据库")\n'
            '    - file.folder == (if(this.file.folder == "/", this.file.basename, this.file.folder + "/" + this.file.basename))\n'
            "views:\n"
            "  - type: table\n"
            "    name: 视图\n"
            "    filters:\n"
            "      and:\n"
            '        - file.ext == "md" && file.inFolder("文件类型样例")\n',
        )
        # Stamp matching id on 关联数据库.dbase
        rel_db.write_text("_id: 01TESTID00000001\n" + rel_db.read_text(encoding="utf-8"), encoding="utf-8")
        self.scope.refresh()

        # Verify backlinks on folder returns both referencing .dbase files via refs.sqlite.
        backs = self.scope.backlinks(self.root / "文件类型样例/25-关联数据库")
        self.assertIn(rel_db, backs)
        self.assertIn(task_db, backs)

        # Rename top-level folder `文件类型样例` -> `样例集合`.
        moves = check_moves(
            str(self.root / "文件类型样例"),
            str(self.root / "样例集合"),
            [str(self.root)],
            self.scope,
            lambda _: False,
        )
        plan = plan_moves(self.scope, moves)
        planned_paths = {Path(item["path"]).name for item in plan["files"]}
        self.assertIn("关联数据库.dbase", planned_paths)
        self.assertIn("外部汇总.dbase", planned_paths)
        # Glob pattern hit is reported as skipped instead of silently mangled.
        self.assertTrue(any("外部汇总.dbase" in s["path"] and "通配符" in s["reason"] for s in plan["skipped"]))

        apply_moves(self.scope, moves, plan["token"])

        updated_rel = self.read("样例集合/25-关联数据库/关联数据库.dbase")
        self.assertIn("# 保留注释", updated_rel)
        self.assertIn("folder: ./项目  # 行内注释", updated_rel)
        self.assertIn('file.folder == "样例集合/25-关联数据库"', updated_rel)
        self.assertIn('file.inFolder("样例集合/25-关联数据库")', updated_rel)

        updated_ext = self.read("外部汇总.dbase")
        self.assertIn("    - 样例集合/25-关联数据库\n", updated_ext)
        self.assertIn('[关联库](样例集合/25-关联数据库/关联数据库.dbase "id:01TESTID00000001")', updated_ext)
        self.assertIn('    - "文件类型样例/**"\n', updated_ext)  # glob kept untouched
        self.assertIn('file.folder.startsWith("样例集合/25-关联数据库")', updated_ext)
        self.assertIn('file.ext == "md" && file.inFolder("样例集合")', updated_ext)
        # Dynamic expression stays untouched.
        self.assertIn('if(this.file.folder == "/", this.file.basename, this.file.folder + "/" + this.file.basename)', updated_ext)

    def test_moving_dbase_itself_rewrites_relative_property_folder(self):
        self.write("目录/项目/官网.md", "# 官网\n")
        db = self.write(
            "目录/清单.dbase",
            "schema:\n"
            "  version: 1\n"
            "  properties:\n"
            "    - name: 项目\n"
            "      type: relation\n"
            "      folder: ./项目\n"
            "filters:\n"
            "  and:\n"
            "    - file.folder == this.file.folder\n",
        )
        self.scope.refresh()

        moves = check_moves(
            str(db),
            str(self.root / "归档/清单.dbase"),
            [str(self.root)],
            self.scope,
            lambda _: False,
        )
        plan = plan_moves(self.scope, moves)
        self.assertEqual([Path(item["path"]) for item in plan["files"]], [db])
        apply_moves(self.scope, moves, plan["token"])

        updated = self.read("归档/清单.dbase")
        self.assertIn("folder: ../目录/项目", updated)
        self.assertIn("file.folder == this.file.folder", updated)

    def test_nested_project_shard_reuse_skips_reparsing_unchanged_docs(self):
        # Nested project B sits inside project A.
        nested_root = self.root / "subproj"
        nested_root.mkdir()
        note = self.write("subproj/notes/doc.md", "# Doc\n[ref](other.md)\n")
        self.write("subproj/notes/other.md", "# Other\n")
        self.write("subproj/db.dbase", 'filters:\n  and:\n    - file.inFolder("subproj/notes")\n')

        scope_b = Scope([nested_root])
        scope_b.refresh()
        self.assertTrue((nested_root / ".files.index.jsonl").is_file())
        self.assertTrue(refs_index.refs_db_path(nested_root).is_file())

        # Now project A reconciles: it must reuse B's .files.jsonl shards without re-parsing doc.md or db.dbase!
        with patch.object(dbase_refs, "extract_refs", side_effect=AssertionError("should reuse B shard")), \
             patch("doc_store.links.outgoing", side_effect=AssertionError("should reuse B shard")):
            self.scope.refresh()

        self.assertTrue(refs_index.refs_db_path(self.root).is_file())
        backs = self.scope.backlinks(note.parent)
        self.assertIn(self.root / "subproj/db.dbase", backs)

        # B modifies only db.dbase; B updates its shard; A re-syncs without re-parsing untouched doc.md.
        self.write("subproj/notes/alt.md", "# Alt\n")
        self.write("subproj/db.dbase", 'filters:\n  and:\n    - file.inFolder("subproj/notes/alt")\n')
        scope_b.refresh()
        with patch("doc_store.links.outgoing", side_effect=AssertionError("untouched doc.md should not be re-parsed")):
            self.scope.refresh()
        self.assertEqual(refs_index.stats(self.root)["nodes"], 4)

    def test_query_index_resolves_view_infolder_and_uses_dbase_sqlite(self):
        self.write("样例/a.md", "---\n状态: 进行中\n---\n# a\n")
        self.write("样例/b.md", "---\n状态: 已完成\n---\n# b\n")
        db = self.write(
            "样例/任务库.dbase",
            "views:\n"
            "  - type: table\n"
            "    name: 全部\n"
            "    id: v1\n"
            "    filters:\n"
            "      and:\n"
            '        - file.ext == "md"\n'
            '        - file.inFolder("样例")\n',
        )
        self.scope.refresh()
        resolved = query_index.resolve_dbase_folders(self.root, db, scope=self.scope)
        self.assertIn("样例", resolved["sourceFolders"])
        result = query_index.query_dbase(self.root, self.scope, db, view="v1")
        self.assertEqual(result["total"], 2)
        self.assertTrue((self.root / ".daydayos/dbase.sqlite").is_file())
        self.assertFalse((self.root / ".daydayos/query.sqlite").exists())

    def test_relation_property_database_extract_rewrite_and_resolve(self):
        self.write("客户/甲公司.md", "# 甲公司\n")
        target_db = self.write(
            "客户/客户档案.dbase",
            "_id: 01MAGZYW1MKJ9E77\n"
            "schema:\n"
            "  version: 1\n"
            "  properties: []\n"
            "views:\n"
            "  - type: table\n"
            "    name: 活跃客户\n"
            "    id: v_active\n",
        )
        order_db = self.write(
            "订单/订单表.dbase",
            "schema:\n"
            "  version: 1\n"
            "  properties:\n"
            "    - name: 客户\n"
            "      type: relation\n"
            '      database: \'[客户档案](../客户/客户档案.dbase "id:01MAGZYW1MKJ9E77")\'  # 行内注释\n'
            "      view: v_active\n"
            "      folder: ./旧客户\n"
            "    - name: 负责人\n"
            "      type: relation\n"
            "      database: ./相对目标.dbase\n"
            "    - name: 越界\n"
            "      type: relation\n"
            "      database: ../../outside.dbase\n"
            "    - name: 缺失\n"
            "      type: relation\n"
            "      database: ./不存在.dbase\n"
            "    - name: 自引用\n"
            "      type: relation\n"
            "      database: ./订单表.dbase\n"
            "    - name: 兼容目录\n"
            "      type: relation\n"
            "      folder: ../客户\n",
        )
        plain_db = self.write("订单/相对目标.dbase", "schema:\n  version: 1\n  properties: []\n")
        self.scope.refresh()

        # 1. extract_refs emits property_database with optional view & id.
        extracted = dbase_refs.extract_refs(order_db.read_text(encoding="utf-8"), order_db)
        prop_dbs = {r["field"]: r for r in extracted if r["kind"] == "property_database"}
        self.assertEqual(prop_dbs["客户"]["targetKind"], "dbase")
        self.assertEqual(prop_dbs["客户"]["path"], "../客户/客户档案.dbase")
        self.assertEqual(prop_dbs["客户"]["id"], "01MAGZYW1MKJ9E77")
        self.assertEqual(prop_dbs["客户"]["view"], "v_active")
        self.assertEqual(prop_dbs["负责人"]["path"], "./相对目标.dbase")
        self.assertNotIn("view", prop_dbs["负责人"])

        shard = index.read_index(order_db.parent)
        shard_refs = shard["订单表.dbase"]["引用"]
        self.assertTrue(any(r["kind"] == "property_database" and r.get("field") == "客户" and r.get("view") == "v_active" for r in shard_refs))

        # 2. resolve_relation_targets handles markdown link, plain path, escape, missing, self-cycle, legacy folder.
        parsed_order, err = dbase_refs.parse_dbase_yaml_text(order_db.read_text(encoding="utf-8"))
        self.assertIsNone(err)
        resolved = dbase_refs.resolve_relation_targets(order_db, parsed_order, self.root, scope=self.scope)
        self.assertEqual(resolved["客户"]["databasePath"], Path(os.path.realpath(target_db)))
        self.assertEqual(resolved["客户"]["view"], "v_active")
        self.assertEqual(resolved["客户"]["folderRaw"], "./旧客户")
        self.assertIsNone(resolved["客户"]["error"])
        self.assertEqual(resolved["负责人"]["databasePath"], Path(os.path.realpath(plain_db)))
        self.assertIsNone(resolved["负责人"]["error"])
        self.assertIsNone(resolved["越界"]["databasePath"])
        self.assertIn("escapes", resolved["越界"]["error"])
        self.assertIsNone(resolved["缺失"]["databasePath"])
        self.assertIn("not found", resolved["缺失"]["error"])
        self.assertIsNone(resolved["自引用"]["databasePath"])
        self.assertIn("cycle", resolved["自引用"]["error"])
        self.assertIsNone(resolved["兼容目录"]["databasePath"])
        self.assertEqual(resolved["兼容目录"]["folderRaw"], "../客户")
        self.assertIsNone(resolved["兼容目录"]["error"])

        # Also verifies moved target resolution by id via scope when path is stale.
        stale_parsed = {
            "schema": {
                "properties": [
                    {
                        "name": "客户",
                        "type": "relation",
                        "database": '[客户档案](../已搬走/客户档案.dbase "id:01MAGZYW1MKJ9E77")',
                        "view": "v_active",
                    }
                ]
            }
        }
        moved_res = dbase_refs.resolve_relation_targets(order_db, stale_parsed, self.root, scope=self.scope)
        self.assertEqual(moved_res["客户"]["databasePath"], Path(os.path.realpath(target_db)))
        self.assertIsNone(moved_res["客户"]["error"])

        # 3. Moving/renaming referenced .dbase rewrites database: preserving quotes, comment, id, and view.
        moves = check_moves(
            str(target_db),
            str(self.root / "CRM/核心客户.dbase"),
            [str(self.root)],
            self.scope,
            lambda _: False,
        )
        plan = plan_moves(self.scope, moves)
        self.assertIn(order_db, [Path(item["path"]) for item in plan["files"]])
        apply_moves(self.scope, moves, plan["token"])

        updated = self.read("订单/订单表.dbase")
        self.assertIn(
            '      database: \'[核心客户](../CRM/核心客户.dbase "id:01MAGZYW1MKJ9E77")\'  # 行内注释\n',
            updated,
        )
        self.assertIn("      view: v_active\n", updated)
        self.assertIn("      folder: ./旧客户\n", updated)

        # Plain relative path rewrite preserves ./ style.
        moves_plain = check_moves(
            str(plain_db),
            str(self.root / "订单/新目标.dbase"),
            [str(self.root)],
            self.scope,
            lambda _: False,
        )
        plan_plain = plan_moves(self.scope, moves_plain)
        apply_moves(self.scope, moves_plain, plan_plain["token"])
        self.assertIn("      database: ./新目标.dbase\n", self.read("订单/订单表.dbase"))
