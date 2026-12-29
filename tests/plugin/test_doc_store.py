"""Document storage layer (``plugin/dashboard/doc_store``): ids, indexes, pairs, links, copies, command line.

Run with the Hermes Python: ``npm run test:plugin``. Pure filesystem tests; no Hermes needed.
"""

import contextlib
import io
import json
import os
import shutil
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parents[2] / "plugin/dashboard"))

os.environ.setdefault("DAYDAYOS_BACKGROUND", "off")  # commands here must not start real background work
from doc_store import cli, config, frontmatter, index, journal, local_store, ops, service, tasks  # noqa: E402
from doc_store.run_lock import RunLock  # noqa: E402
from doc_store.errors import DocStoreError  # noqa: E402
from doc_store.ids import new_id, valid_id  # noqa: E402
from doc_store.moves import apply_moves, check_moves, plan_moves  # noqa: E402
from doc_store.scope import AMBIGUOUS, BROKEN, NORMAL, STALE, Scope  # noqa: E402


class Case(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(os.path.realpath(self.temp.name)) / "project"
        self.root.mkdir()
        self.home_patch = patch.dict(os.environ, {"DAYDAYOS_HOME": str(Path(os.path.realpath(self.temp.name)) / "home")})
        self.home_patch.start()
        self.quiet = index.QUIET_SECONDS
        index.QUIET_SECONDS = 0  # tests write and reconcile in the same instant
        self.scope = Scope([self.root], deny=lambda path: path.name == ".env")

    def tearDown(self):
        for child in list(tasks._children):
            if child.poll() is None:
                child.kill()
            child.wait()
        tasks._children.clear()
        index.QUIET_SECONDS = self.quiet
        service.stop_all()
        self.home_patch.stop()
        self.temp.cleanup()

    def write(self, name, text="x\n"):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(text.encode())
        return path

    def read(self, name):
        return (self.root / name).read_bytes().decode()

    def id_of(self, name):
        return frontmatter.get_id(self.read(name))

    def pair(self, doc, text="# 文档\n"):
        """A stamped document with its same-name folder, as the app creates them."""
        path = self.write(doc, text)
        self.scope.refresh()
        folder = ops.ensure_children_folder(self.scope, path)
        return path, folder


class IdsAndFrontMatter(Case):
    def test_new_ids_are_valid_short_and_distinct(self):
        ids = {new_id() for _ in range(200)}
        self.assertEqual(len(ids), 200)
        self.assertTrue(all(valid_id(item) and len(item) == 16 for item in ids))

    def test_inserting_an_id_touches_one_line_and_keeps_line_endings_and_bom(self):
        self.assertEqual(frontmatter.with_id("正文\n", "AAAAAA11"), "---\n_id: AAAAAA11\n---\n正文\n")
        self.assertEqual(frontmatter.with_id("---\r\nx: 1\r\n---\r\nb", "AAAAAA11"), "---\r\n_id: AAAAAA11\r\nx: 1\r\n---\r\nb")
        self.assertEqual(frontmatter.with_id("﻿# t", "AAAAAA11"), "﻿---\n_id: AAAAAA11\n---\n# t")
        self.assertEqual(frontmatter.with_id("---\n---\nb", "AAAAAA11"), "---\n_id: AAAAAA11\n---\nb")
        replaced = frontmatter.with_id("---\r\n_id: OLD123\r\nx: 1\r\n---\r\n", "AAAAAA11")
        self.assertEqual(replaced, "---\r\n_id: AAAAAA11\r\nx: 1\r\n---\r\n")
        self.assertEqual(frontmatter.get_id("---\n_id: 'ZZZ999'  \n---\n"), "ZZZ999")
        self.assertIsNone(frontmatter.get_id("没有属性区"))

    def test_properties_keep_plain_values_only(self):
        text = "---\n状态: 进行中\n_id: X12345\nn: 3\nd: 2026-12-01\ntags: [a, b]\nnested: {a: 1}\n---\n"
        self.assertEqual(frontmatter.properties(text), {"状态": "进行中", "n": 3, "d": "2026-12-01", "tags": ["a", "b"]})

    def test_folder_config_round_trips_and_quotes_everything(self):
        folder = self.root / "f"
        folder.mkdir()
        config.write(folder, config.FolderConfig(owner_id="01ABC", order=["01X", "图 1.png"], exclude=["NOTES"]))
        self.assertIn('属于: "01ABC"', (folder / ".config.yaml").read_text(encoding="utf-8"))
        loaded = config.read(folder)
        self.assertEqual((loaded.owner_id, loaded.order, loaded.exclude), ("01ABC", ["01X", "图 1.png"], ["NOTES"]))
        self.assertEqual(config._fallback_parse((folder / ".config.yaml").read_text(encoding="utf-8")),
                         {"属于": "01ABC", "顺序": ["01X", "图 1.png"], "排除": ["NOTES"]})
        config.write(folder, config.FolderConfig())
        self.assertFalse((folder / ".config.yaml").exists())

    def test_legacy_underscore_config_is_read_and_migrated_to_hidden_dot_config(self):
        folder = self.root / "legacy"
        folder.mkdir()
        (folder / "_config.yaml").write_text('属于: "01OLD"\n顺序:\n  - "a.md"\n', encoding="utf-8")
        loaded = config.read(folder)
        self.assertEqual((loaded.owner_id, loaded.order), ("01OLD", ["a.md"]))
        self.assertTrue(config.migrate_legacy(folder))
        self.assertFalse((folder / "_config.yaml").exists())
        self.assertTrue((folder / ".config.yaml").is_file())
        self.assertEqual(config.read(folder).owner_id, "01OLD")


class Stamping(Case):
    def test_missing_ids_are_written_once_and_the_rest_of_the_file_is_kept(self):
        self.write("a.md", "# a\n")
        self.write("b.md", "---\ntitle: 保留\n---\n正文\n")
        self.write("README.md", "# readme\n")
        self.write("AGENTS.md", "# agents\n")
        self.write("p.png", "png")
        report = self.scope.refresh()
        self.assertEqual({Path(item["路径"]).name for item in report["新补编号"]}, {"a.md", "b.md"})
        self.assertTrue(self.id_of("a.md") and self.id_of("b.md"))
        self.assertIn("title: 保留", self.read("b.md"))
        self.assertTrue(self.read("b.md").endswith("---\n正文\n"))
        self.assertEqual(self.read("README.md"), "# readme\n")
        self.assertEqual(self.read("AGENTS.md"), "# agents\n")
        before = {name: self.read(name) for name in ("a.md", "b.md")}
        self.assertEqual(self.scope.refresh()["新补编号"], [])
        self.assertEqual({name: self.read(name) for name in before}, before)

    def test_an_existing_id_is_never_changed_and_hidden_or_skipped_folders_are_left_alone(self):
        self.write("a.md", "---\n_id: KEEP1234\n---\n")
        self.write(".hidden/x.md", "h")
        self.write("node_modules/p/x.md", "n")
        self.write("plugin-dist/daydayos/skills/daydayos/references/a.md", "p")
        self.scope.refresh()
        self.assertEqual(self.id_of("a.md"), "KEEP1234")
        self.assertEqual(self.read(".hidden/x.md"), "h")
        self.assertEqual(self.read("node_modules/p/x.md"), "n")
        self.assertEqual(self.read("plugin-dist/daydayos/skills/daydayos/references/a.md"), "p")
        self.assertNotIn(self.root / "plugin-dist/daydayos/skills/daydayos/references/a.md", self.scope.docs)
        self.assertFalse((self.root / "plugin-dist/daydayos/skills/daydayos/references/.files.jsonl").exists())

    def test_a_note_being_written_is_left_for_the_next_round(self):
        index.QUIET_SECONDS = 60
        self.write("a.md", "# a\n")
        report = self.scope.refresh()
        self.assertEqual((report["新补编号"], report["待补编号"]), ([], 1))
        index.QUIET_SECONDS = 0
        self.assertEqual(len(self.scope.refresh()["新补编号"]), 1)

    def test_project_config_can_add_names_that_never_get_an_id(self):
        config.write(self.root, config.FolderConfig(exclude=["notes.md"]))
        self.write("notes.md", "n")
        self.write("other.md", "o")
        self.scope.refresh()
        self.assertEqual(self.read("notes.md"), "n")
        self.assertTrue(self.id_of("other.md"))

    def test_stamping_can_be_turned_off(self):
        self.write("a.md", "# a\n")
        Scope([self.root], stamp=False).refresh()
        self.assertEqual(self.read("a.md"), "# a\n")

    def test_a_note_changed_between_read_and_write_is_not_overwritten(self):
        path = self.write("a.md", "# a\n")
        data = path.read_bytes()
        info = path.stat()
        path.write_bytes(b"# someone else\n")
        self.assertIsNone(index._stamp(path, data, data.decode(), info))
        self.assertEqual(path.read_bytes(), b"# someone else\n")


class Indexes(Case):
    def test_an_index_names_only_its_own_children_and_survives_the_folder_moving(self):
        self.write("a/x.md", "x")
        self.write("a/img/p.png", "p")
        self.scope.refresh()
        entries = index.read_index(self.root / "a")
        self.assertEqual(sorted(entries), ["img", "x.md"])
        self.assertEqual(entries["img"]["类型"], "文件夹")
        os.rename(self.root / "a", self.root / "b")
        self.assertEqual(index.read_index(self.root / "b"), entries)
        self.assertFalse(Scope([self.root]).refresh()["新补编号"])

    def test_corrupt_lines_are_skipped_and_other_versions_are_rebuilt(self):
        self.write("a.md", "# a\n")
        self.scope.refresh()
        path = self.root / ".files.jsonl"
        path.write_text(path.read_text(encoding="utf-8") + "{not json\n", encoding="utf-8")
        self.assertEqual(sorted(index.read_index(self.root)), ["a.md"])
        path.write_text('{"版本": 99}\n{"类型":"文档","名":"ghost.md"}\n', encoding="utf-8")
        self.assertEqual(index.read_index(self.root), {})
        self.scope.refresh()
        self.assertEqual(sorted(index.read_index(self.root)), ["a.md"])

    def test_an_unchanged_note_is_not_read_again_and_the_file_is_not_rewritten(self):
        self.write("a.md", "# a\n")
        self.scope.refresh()
        stamp = (self.root / ".files.jsonl").stat().st_mtime_ns
        time.sleep(0.01)
        self.scope.refresh()
        self.assertEqual((self.root / ".files.jsonl").stat().st_mtime_ns, stamp)

    def test_entries_carry_properties_links_and_tags_but_not_the_body(self):
        self.write("a.md", "---\n状态: 进行中\n---\n正文 #标签 [b](b.md \"id:BBBB1234\") ![图](pic.png) [[wiki|别名]] ![[旧.png]]\n")
        self.scope.refresh()
        entry = index.read_index(self.root)["a.md"]
        self.assertEqual(entry["属性"], {"状态": "进行中"})
        self.assertEqual(entry["标签"], ["标签"])
        self.assertIn({"路径": "b.md", "id": "BBBB1234"}, entry["出链"])
        self.assertIn({"路径": "pic.png"}, entry["出链"])
        self.assertNotIn({"wiki": "wiki"}, entry["出链"])
        self.assertEqual(entry["链接"], [{"link": "b.md", "display": "b"}])
        self.assertEqual(entry["嵌入"], [{"link": "pic.png", "display": "图"}])
        self.assertNotIn("正文", json.dumps(entry, ensure_ascii=False))

    def test_empty_folders_get_no_index_while_files_and_root_index_merge_cleanly(self):
        self.write("assets/p.png", "p")
        self.write("docs/a.md", "# a\n")
        (self.root / "empty").mkdir()
        self.scope.refresh()
        self.assertTrue((self.root / "assets/.files.jsonl").is_file())
        self.assertTrue((self.root / "docs/.files.jsonl").is_file())
        self.assertFalse((self.root / "empty/.files.jsonl").exists())
        self.assertTrue((self.root / ".files.index.jsonl").is_file())
        merged = index.read_all_files(self.root)
        self.assertEqual(sorted(item["relativePath"] for item in merged), ["assets/p.png", "docs/a.md"])


class Pairs(Case):
    def test_renaming_the_document_renames_its_folder(self):
        doc, folder = self.pair("做官网.md")
        self.write("做官网/会议.md", "m")
        self.scope.refresh()
        os.rename(doc, self.root / "官网改版.md")
        report = self.scope.refresh()
        self.assertEqual(len(report["自动改名"]), 1)
        self.assertTrue((self.root / "官网改版/会议.md").exists())
        self.assertFalse(folder.exists())
        self.assertEqual(self.scope.pending, [])

    def test_renaming_the_folder_renames_its_document(self):
        doc, folder = self.pair("做官网.md")
        os.rename(folder, self.root / "官网改版")
        self.scope.refresh()
        self.assertTrue((self.root / "官网改版.md").exists())
        self.assertFalse(doc.exists())
        self.assertEqual(self.scope.pending, [])

    def test_moving_the_document_moves_its_folder_and_moving_the_folder_moves_the_document(self):
        doc, folder = self.pair("做官网.md")
        (self.root / "归档").mkdir()
        os.rename(doc, self.root / "归档/做官网.md")
        self.scope.refresh()
        self.assertTrue((self.root / "归档/做官网").is_dir())
        (self.root / "最终").mkdir()
        os.rename(self.root / "归档/做官网", self.root / "最终/做官网")
        self.scope.refresh()
        self.assertTrue((self.root / "最终/做官网.md").exists())
        self.assertEqual(self.scope.pending, [])

    def test_when_both_sides_changed_nothing_is_moved_and_it_is_reported(self):
        doc, folder = self.pair("做官网.md")
        os.rename(doc, self.root / "甲.md")
        os.rename(folder, self.root / "乙")
        report = self.scope.refresh()
        self.assertEqual(report["自动改名"], [])
        self.assertEqual([item["类型"] for item in self.scope.pending], ["名称不一致"])
        self.assertTrue((self.root / "甲.md").exists() and (self.root / "乙").exists())

    def test_a_name_collision_is_reported_not_overwritten(self):
        doc, folder = self.pair("做官网.md")
        (self.root / "官网改版").mkdir()
        os.rename(doc, self.root / "官网改版.md")
        self.scope.refresh()
        self.assertTrue(folder.exists())
        self.assertEqual([item["类型"] for item in self.scope.pending], ["名称不一致"])

    def test_a_same_name_folder_is_claimed_and_then_moves_with_its_document(self):
        self.write("会议清单.md", "# 清单\n")
        self.write("会议清单/一月.md", "m")
        report = self.scope.refresh()
        self.assertEqual([item["文件夹"] for item in report["自动认领"]], [str(self.root / "会议清单")])
        self.assertEqual(config.read(self.root / "会议清单").owner_id, self.id_of("会议清单.md"))
        self.assertEqual(report["版本"], 1)
        self.assertIn("认领同名文件夹", [record["操作"] for record in journal.read(self.root)])
        again = self.scope.refresh()
        self.assertEqual((again["自动认领"], again["版本"]), ([], 1))
        os.rename(self.root / "会议清单.md", self.root / "会议纪要.md")
        self.scope.refresh()
        self.assertTrue((self.root / "会议纪要/一月.md").exists())
        self.assertEqual(self.scope.pending, [])

    def test_claiming_keeps_what_the_folder_config_already_says(self):
        self.write("甲.md", "a")
        self.write("甲/.config.yaml", "# 手写的说明\r\n顺序:\r\n  - \"乙.md\"\r\n")
        self.scope.refresh()
        text = self.read("甲/.config.yaml")
        self.assertEqual(text, f'属于: "{self.id_of("甲.md")}"\r\n# 手写的说明\r\n顺序:\r\n  - "乙.md"\r\n')

    def test_an_empty_owner_means_leave_it_and_survives_a_rewrite(self):
        self.write("甲.md", "a")
        self.write("甲/.config.yaml", '属于: ""\n')
        self.assertEqual(self.scope.refresh()["自动认领"], [])
        saved = config.read(self.root / "甲")
        saved.order = ["乙.md"]
        config.write(self.root / "甲", saved)
        self.assertEqual(self.scope.refresh()["自动认领"], [])
        self.assertIn('属于: ""', self.read("甲/.config.yaml"))
        ops.ensure_children_folder(self.scope, self.root / "甲.md")  # asking for it explicitly still works
        self.assertEqual(config.read(self.root / "甲").owner_id, self.id_of("甲.md"))

    def test_unreadable_or_already_owned_configs_are_never_overwritten(self):
        for name, text in (("坏", "顺序: [\n"), ("列表", "- a\n"), ("多文档", "---\n顺序: []\n"), ("别人的", '属于: "01ZZZZZZZZZZZZZZ"\n')):
            self.write(f"{name}.md", "a")
            self.write(f"{name}/.config.yaml", text)
        self.assertEqual(self.scope.refresh()["自动认领"], [])
        self.assertEqual(self.read("坏/.config.yaml"), "顺序: [\n")
        self.assertEqual(self.read("别人的/.config.yaml"), '属于: "01ZZZZZZZZZZZZZZ"\n')

    def test_nothing_is_claimed_when_it_would_be_a_guess(self):
        self.write("两篇.md", "a")
        self.write("两篇.markdown", "b")
        self.write("两篇/x.md", "x")
        self.write("README.md", "r")  # never stamped, so it can own nothing
        self.write("README/x.md", "x")
        self.write("原.md", "---\n_id: SAMEID12\n---\n")
        self.write("抄.md", "---\n_id: SAMEID12\n---\n")
        self.write("抄/x.md", "x")
        doc, folder = self.pair("做官网.md")
        (self.root / "归档/做官网").mkdir(parents=True)
        shutil.copy(doc, self.root / "归档/做官网.md")
        report = self.scope.refresh()
        self.assertEqual(report["自动认领"], [])
        for name in ("两篇", "README", "抄", "归档/做官网"):
            self.assertFalse((self.root / name / ".config.yaml").exists(), name)

    def test_a_read_only_or_partial_look_claims_nothing(self):
        self.write("甲.md", "---\n_id: ONLYONE1\n---\n")
        self.write("甲/x.md", "x")
        self.scope.refresh(auto=False)
        self.scope.refresh(stamp=False)
        Scope([self.root], max_files=1).refresh()
        self.assertFalse((self.root / "甲/.config.yaml").exists())
        self.assertEqual(len(self.scope.refresh()["自动认领"]), 1)

    def test_a_folder_whose_document_is_gone_is_an_orphan(self):
        doc, folder = self.pair("做官网.md")
        doc.unlink()
        self.scope.refresh()
        self.assertEqual([item["类型"] for item in self.scope.pending], ["孤立文件夹"])

    def test_a_partial_scan_does_not_call_unseen_documents_missing(self):
        doc, folder = self.pair("甲.md")
        for index_ in range(5):
            self.write(f"其他/{index_}.md", "x")
        small = Scope([self.root], max_files=3)
        report = small.refresh()
        self.assertTrue(report["截断"])
        self.assertNotIn("孤立文件夹", [item["类型"] for item in small.pending])

    def test_sub_documents_nest_to_any_depth(self):
        doc, folder = self.pair("甲.md")
        inner = self.write("甲/乙.md", "# 乙\n")
        self.scope.refresh()
        sub = ops.ensure_children_folder(self.scope, inner)
        self.assertEqual(sub, self.root / "甲/乙")
        os.rename(doc, self.root / "丙.md")
        self.scope.refresh()
        self.assertTrue((self.root / "丙/乙.md").exists() and (self.root / "丙/乙").is_dir())
        self.assertEqual(self.scope.pending, [])

    def test_a_standard_file_cannot_get_sub_documents(self):
        readme = self.write("README.md", "r")
        with self.assertRaises(DocStoreError):
            ops.ensure_children_folder(self.scope, readme)


class Databases(Case):
    TEXT = "schema:\n  version: 1\nviews:\n  - type: table\n    name: 全部\n"

    def database(self, name="任务/任务.dbase"):
        path = self.write(name, self.TEXT)
        self.scope.refresh()
        return path

    def test_database_gets_a_top_level_id_and_nothing_else_changes(self):
        path = self.database()
        text = path.read_text(encoding="utf-8")
        ident = frontmatter.read_id(path.name, text)
        self.assertTrue(valid_id(ident))
        self.assertEqual(text, f"_id: {ident}\nconfig: .任务_dbase_config\n{self.TEXT}")
        self.assertEqual(self.scope.id_of(path), ident)
        self.assertTrue((path.parent / ".任务_dbase_config").is_dir())
        self.assertFalse((path.parent / ".任务_dbase_config/.config.yaml").exists())

    def test_dbase_claims_same_name_folder_and_moves_together_while_base_does_not(self):
        path = self.write("任务.dbase", self.TEXT)
        self.write("任务/买菜.md", "# 买菜\n")
        self.write("旧表.base", self.TEXT)
        self.write("旧表/条目.md", "# 条目\n")
        self.scope.refresh()
        self.scope.refresh()
        self.assertEqual(config.read(self.root / "任务").owner_id, self.scope.id_of(path))
        self.assertFalse((self.root / "旧表/.config.yaml").exists())
        # 改名 .dbase 时同名数据文件夹与伴生隐藏配置文件夹同步改名；在外部改文件夹名时 .dbase 也同步跟随。
        renamed = self.root / "清单.dbase"
        moves = self.scope_moves(path, renamed)
        apply_moves(self.scope, moves, plan_moves(self.scope, moves)["token"])
        self.assertTrue(renamed.is_file())
        self.assertTrue((self.root / "清单/买菜.md").is_file())
        self.assertTrue((self.root / ".清单_dbase_config").is_dir())
        self.assertFalse((self.root / ".清单_dbase_config/.config.yaml").exists())
        self.assertIn('config: .清单_dbase_config', renamed.read_text(encoding="utf-8"))
        self.assertFalse((self.root / "任务").exists())
        os.rename(self.root / "清单", self.root / "待办")
        self.scope.refresh()
        self.assertTrue((self.root / "待办.dbase").is_file())
        self.assertTrue((self.root / ".待办_dbase_config").is_dir())
        self.assertFalse(renamed.is_file())

    def test_unbinding_dbase_stops_sync_on_move_and_rename(self):
        path = self.write("任务.dbase", self.TEXT)
        ops.ensure_children_folder(self.scope, path)
        self.write("任务/买菜.md", "# 买菜\n")
        self.assertTrue(ops.unbind_children_folder(self.scope, path))
        self.scope.refresh()
        self.assertEqual((self.root / "任务/.config.yaml").read_text(encoding="utf-8"), '属于: ""\n')
        # 解绑后，改名 .dbase 不会动非隐藏数据文件夹，但仍会带走伴生隐藏配置目录 .任务_dbase_config。
        renamed = self.root / "新任务.dbase"
        moves = self.scope_moves(path, renamed)
        self.assertEqual(moves, [(path, renamed), (self.root / ".任务_dbase_config", self.root / ".新任务_dbase_config")])
        apply_moves(self.scope, moves, plan_moves(self.scope, moves)["token"])
        self.assertTrue(renamed.is_file())
        self.assertTrue((self.root / "任务/买菜.md").is_file())
        self.assertTrue((self.root / ".新任务_dbase_config").is_dir())
        os.rename(self.root / "任务", self.root / "旧记录")
        self.scope.refresh()
        self.assertTrue(renamed.is_file())
        self.assertTrue((self.root / "旧记录/买菜.md").is_file())

    def test_manual_order_lives_in_companion_config_dir_and_follows_renames(self):
        path = self.database()
        record = self.write("任务/买菜.md", "# 买菜\n")
        ids = ops.view_ids(self.scope, [record])
        ops.write_view_order(self.scope, path, "v1abc", [{"组": "", "顺序": [ids[str(record)]]}])
        cfg_dir = self.root / "任务/.任务_dbase_config"
        self.assertTrue((cfg_dir / "v1abc_order.jsonl").is_file())
        self.assertFalse((cfg_dir / ".config.yaml").exists())
        self.assertFalse((self.root / "任务/任务/v1abc_order.jsonl").exists())
        self.assertEqual(ops.read_view_order(path, "v1abc"), [{"组": "", "顺序": [ids[str(record)]]}])
        renamed = path.parent / "清单.dbase"
        moves = self.scope_moves(path, renamed)
        apply_moves(self.scope, moves, plan_moves(self.scope, moves)["token"])
        self.assertTrue((self.root / "任务/.清单_dbase_config/v1abc_order.jsonl").is_file())
        self.assertFalse(cfg_dir.exists())

    def scope_moves(self, source, target):
        from doc_store.moves import pair_moves
        self.scope.refresh()
        return pair_moves(self.scope, source, target)

    def test_unclaimed_data_folder_is_untouched_when_saving_view_order(self):
        path = self.database()
        self.write("任务/任务/子任务.md", "# 子任务\n")
        self.write("任务/任务/.config.yaml", '属于: ""\n')
        ops.write_view_order(self.scope, path, "v1abc", [{"组": "", "顺序": ["01AAA"]}])
        self.assertEqual((self.root / "任务/任务/.config.yaml").read_text(encoding="utf-8"), '属于: ""\n')
        self.assertTrue((self.root / "任务/.任务_dbase_config/v1abc_order.jsonl").is_file())
        with self.assertRaises(DocStoreError):
            ops.write_view_order(self.scope, path, "../x", [])

    def test_copying_a_database_folder_points_the_order_at_the_copies(self):
        path = self.database("任务/任务.dbase")
        record = self.write("任务/买菜.md", "# 买菜\n")
        ids = ops.view_ids(self.scope, [record])
        ops.write_view_order(self.scope, path, "v1", [{"组": "", "顺序": [ids[str(record)]]}])
        ops.copy_pair(self.scope, self.root / "任务", self.root / "任务副本")
        copied_record = frontmatter.get_id(self.read("任务副本/买菜.md"))
        copied_database = frontmatter.read_id("任务.dbase", self.read("任务副本/任务.dbase"))
        self.assertNotEqual(copied_record, ids[str(record)])
        self.assertNotEqual(copied_database, self.scope.id_of(path))
        self.assertEqual(ops.read_view_order(self.root / "任务副本/任务.dbase", "v1"), [{"组": "", "顺序": [copied_record]}])
        from doc_store import dbase_config
        self.assertEqual(dbase_config.read_meta_id(self.root / "任务副本/.任务_dbase_config"), copied_database)

    def test_config_dir_recovery_recreation_templates_and_legacy_migration(self):
        from doc_store import dbase_config
        path = self.database("任务/清单.dbase")
        self.write("任务/清单/vlegacy_order.jsonl", '{"组":"","顺序":["01OLD"]}\n')
        self.scope.refresh()
        cfg = self.root / "任务/.清单_dbase_config"
        self.assertTrue(cfg.is_dir())
        self.assertFalse((cfg / ".config.yaml").exists())
        self.assertTrue((cfg / "vlegacy_order.jsonl").is_file())
        self.assertFalse((self.root / "任务/清单/vlegacy_order.jsonl").exists())
        self.assertEqual(frontmatter.read_key(path.name, path.read_text(encoding="utf-8"), "config"), ".清单_dbase_config")
        # 模拟 Finder 把配置文件夹移到别处，再对账会自动找回并移回同目录。
        elsewhere = self.root / "其他/.清单_dbase_config"
        elsewhere.parent.mkdir(parents=True, exist_ok=True)
        os.rename(cfg, elsewhere)
        self.scope.refresh()
        self.assertTrue(cfg.is_dir())
        self.assertFalse(elsewhere.exists())
        # 模拟配置文件夹被误删，再对账会自动新建默认配置文件夹。
        shutil.rmtree(cfg)
        self.scope.refresh()
        self.assertTrue(cfg.is_dir())
        self.assertTrue((cfg / "templates").is_dir())
        # 模板：复制记录会剥离 _id，不改原文档；重复计划独立写在 templates.json。
        record = self.write("任务/周会.md", "---\n_id: 01REC1234567890A\n状态: 进行中\n---\n# 议程\n")
        copied = dbase_config.copy_doc_to_template(self.scope, path, record, "周会模板")
        self.assertNotIn("_id", copied["content"])
        self.assertIn("状态: 进行中", copied["content"])
        self.assertIn("_id: 01REC1234567890A", record.read_text(encoding="utf-8"))
        dbase_config.update_template_schedule(self.scope, path, "周会模板", repeat="weekly", last="2026-12-20")
        self.assertNotIn("repeat", (cfg / "templates/周会模板.md").read_text(encoding="utf-8"))
        self.assertEqual(dbase_config.list_templates(path)["templates"][0]["repeat"], "weekly")
        dbase_config.rename_template(self.scope, path, "周会模板", "例会")
        self.assertTrue((cfg / "templates/例会.md").is_file())
        self.assertEqual(dbase_config.list_templates(path)["templates"][0]["repeat"], "weekly")
        dbase_config.migrate_legacy_templates(self.scope, path, [{"name": "旧模板", "properties": {"状态": "未开始"}, "body": "内容\n", "repeat": "daily"}])
        self.assertIn("状态: 未开始", (cfg / "templates/旧模板.md").read_text(encoding="utf-8"))
        self.assertEqual(dbase_config.read_schedules(cfg)["旧模板"], {"repeat": "daily"})
        dbase_config.delete_template(self.scope, path, "例会")
        self.assertNotIn("例会", dbase_config.read_schedules(cfg))
        # 删除与恢复 `.dbase` 时，伴生隐藏配置文件夹一起走。
        trashed = ops.trash_pair(self.scope, path)
        self.assertFalse(path.exists())
        self.assertFalse(cfg.exists())
        restored = ops.restore_trash(self.scope, self.root, trashed["trashed"][0])
        self.assertTrue(path.exists())
        self.assertTrue(cfg.is_dir())
        self.assertTrue(restored["restored"])


class Links(Case):
    def setUp(self):
        super().setUp()
        self.target = self.write("资料/目标.md", "# 目标\n")
        self.scope.refresh()
        self.tid = self.id_of("资料/目标.md")
        self.source = self.write("笔记.md", f'见 [目标](资料/目标.md "id:{self.tid}") 和 [[目标]]\n')
        self.scope.refresh()

    def resolve(self, path="资料/目标.md", link_id=None, label=None):
        return self.scope.resolve_link(path, link_id or self.tid, label, self.source)

    def test_a_link_whose_path_and_id_agree_is_normal(self):
        self.assertEqual(self.resolve()["状态"], NORMAL)

    def test_after_a_rename_the_id_still_finds_the_document(self):
        os.rename(self.target, self.root / "资料/新名字.md")
        self.scope.refresh()
        state = self.resolve()
        self.assertEqual((state["状态"], state["路径"]), (STALE, str(self.root / "资料/新名字.md")))
        report = self.scope.stale_links()
        self.assertEqual([item["新路径"] for item in report["过期"]], [str(self.root / "资料/新名字.md")])

    def test_a_missing_target_is_broken_and_the_title_is_the_last_resort(self):
        self.target.unlink()
        self.scope.refresh()
        self.assertEqual(self.resolve()["状态"], BROKEN)
        self.write("别处/目标.md", "# 另一份\n")
        self.scope.refresh()
        self.assertEqual(self.resolve(label="目标")["状态"], STALE)
        self.write("又一处/目标.md", "# 还有一份\n")
        self.scope.refresh()
        self.assertEqual(self.resolve(label="目标")["状态"], AMBIGUOUS)

    def test_a_target_outside_the_project_is_unverified_not_broken(self):
        outside = self.root.parent / "外面.md"
        outside.write_text("x")
        state = self.scope.resolve_link("../外面.md", None, None, self.source)
        self.assertEqual(state["状态"], "未验证")

    def test_backlinks_come_from_the_index_by_path_and_id_only(self):
        self.write("另一篇.md", f'[x](../资料/目标.md "id:{self.tid}")')
        self.write("双链篇.md", "[[目标]] [[新名字]]")
        self.scope.refresh()
        os.rename(self.target, self.root / "资料/新名字.md")
        self.scope.refresh()
        names = {path.name for path in self.scope.backlinks(self.root / "资料/新名字.md")}
        self.assertEqual(names, {"笔记.md", "另一篇.md"})  # wiki syntax is ignored

    def test_make_link_writes_label_relative_path_and_id(self):
        from doc_store.links import make_link
        self.assertEqual(make_link("目标", self.source, self.target, self.tid), f'[目标](资料/目标.md "id:{self.tid}")')
        spaced = self.root / "我的 文档.md"
        self.assertEqual(make_link("a[b]", self.source, spaced, "X1"), '[a\\[b\\]](<我的 文档.md> "id:X1")')

    def test_a_document_lists_each_reference_with_its_current_state(self):
        os.rename(self.target, self.root / "资料/新名字.md")
        self.write("笔记.md", f'[目标](资料/目标.md "id:{self.tid}") [无](没有.md "id:ZZZZZZ99") [[新名字]] [[不存在]]\n')
        self.scope.refresh()
        states = {item["写法"]: item for item in self.scope.outgoing_status(self.source)}
        self.assertEqual(states["资料/目标.md"]["状态"], STALE)
        self.assertEqual(states["资料/目标.md"]["路径"], str(self.root / "资料/新名字.md"))
        self.assertEqual(states["没有.md"]["状态"], BROKEN)
        self.assertNotIn("[[新名字]]", states)
        self.assertNotIn("[[不存在]]", states)

    def test_stale_paths_are_fixed_only_when_asked_and_ids_are_added_to_plain_links(self):
        os.rename(self.target, self.root / "资料/新名字.md")
        self.scope.refresh()
        self.assertIn("资料/目标.md", self.read("笔记.md"))
        result = ops.fix_stale_links(self.scope)
        self.assertEqual(len(result["updated"]), 1)
        self.assertIn(f'[新名字](资料/新名字.md "id:{self.tid}")', self.read("笔记.md"))
        self.assertEqual(ops.fix_stale_links(self.scope)["updated"], [])
        self.write("普通.md", "[新](资料/新名字.md) [外](https://a.example) [缺](没有.md)\n")
        self.scope.refresh()
        sealed = ops.seal_links(self.scope, [self.root / "普通.md"])
        self.assertEqual(sealed["updated"][0]["added"], 1)
        self.assertIn(f'[新](资料/新名字.md "id:{self.tid}")', self.read("普通.md"))
        self.assertIn("[缺](没有.md)", self.read("普通.md"))


    def test_rename_syncs_matching_body_labels_and_keeps_custom_labels(self):
        from doc_store.links import decode_local_links, rewrite_links
        doc = self.write(
            "总览.md",
            f'[目标.md](资料/目标.md "id:{self.tid}") '
            f'[自定义](资料/目标.md "id:{self.tid}") '
            f'[目标](资料/%E7%9B%AE%E6%A0%87.md#节 "id:{self.tid}")\n'
            f'[外链](https://example.com/%E4%B8%AD%E6%96%87) `[目标.md](资料/目标.md)`\n',
        )
        new_target = self.root / "资料/新 纪要.md"
        rewritten, changes = rewrite_links(self.read("总览.md"), doc, [(self.target, new_target)])
        self.assertEqual(len(changes), 3)
        self.assertIn(f'[新 纪要.md](<资料/新 纪要.md> "id:{self.tid}")', rewritten)
        self.assertIn(f'[自定义](<资料/新 纪要.md> "id:{self.tid}")', rewritten)
        self.assertIn(f'[新 纪要](<资料/新 纪要.md#节> "id:{self.tid}")', rewritten)
        self.assertIn('[外链](https://example.com/%E4%B8%AD%E6%96%87)', rewritten)
        self.assertIn('`[目标.md](资料/目标.md)`', rewritten)

        # 外部改名后通过 fix_stale_links 修复时，与旧文件名一致的显示文字也同步。
        self.write("外修.md", f'[目标.md](资料/目标.md "id:{self.tid}")\n')
        os.rename(self.target, new_target)
        self.scope.refresh()
        ops.fix_stale_links(self.scope, [self.root / "外修.md"])
        self.assertIn(f'[新 纪要.md](<资料/新 纪要.md> "id:{self.tid}")\n', self.read("外修.md"))

        # decode_local_links / decode_encoded_links 把存量编码路径还原成原始中文，不动外链、代码和 id。
        encoded = (
            f'[课程](04%20%E8%AF%BE%E7%A8%8B%E8%AE%BE%E8%AE%A1/00%20%E6%80%BB%E8%A7%88.md#%E7%AC%AC%E4%B8%80%E8%8A%82 "id:{self.tid}")\n'
            f'[外链](https://example.com/%E4%B8%AD%E6%96%87)\n'
            f'`[代码](04%20%E8%AF%BE%E7%A8%8B.md)`\n'
        )
        decoded, dchanges = decode_local_links(encoded, doc)
        self.assertEqual(len(dchanges), 1)
        self.assertIn(f'[课程](<04 课程设计/00 总览.md#第一节> "id:{self.tid}")', decoded)
        self.assertIn('[外链](https://example.com/%E4%B8%AD%E6%96%87)', decoded)
        self.assertIn('`[代码](04%20%E8%AF%BE%E7%A8%8B.md)`', decoded)
        self.write("编码.md", encoded)
        self.scope.refresh()
        stamped = self.read("编码.md")
        preview = ops.decode_encoded_links(self.scope, [self.root / "编码.md"], dry_run=True)
        self.assertEqual(len(preview["updated"]), 1)
        self.assertEqual(self.read("编码.md"), stamped)
        applied = ops.decode_encoded_links(self.scope, [self.root / "编码.md"], dry_run=False)
        self.assertEqual(len(applied["updated"]), 1)
        self.assertIn(f'[课程](<04 课程设计/00 总览.md#第一节> "id:{self.tid}")', self.read("编码.md"))
        self.assertIn('[外链](https://example.com/%E4%B8%AD%E6%96%87)', self.read("编码.md"))
        self.assertIn('`[代码](04%20%E8%AF%BE%E7%A8%8B.md)`', self.read("编码.md"))


class RelationValues(Case):
    """A database relation is ``[显示内容](路径 "id:编号")`` inside the front matter."""

    def setUp(self):
        super().setUp()
        self.target = self.write("项目/网站改版.md", "# 网站改版\n")
        self.scope.refresh()
        self.tid = self.id_of("项目/网站改版.md")
        self.record = self.write("任务/甲.md", f'''---
项目:
  - '[网站改版](../项目/网站改版.md "id:{self.tid}")'
备注: "不带编号的 [链接](../项目/网站改版.md) 只是文字"
---
正文
''')
        self.scope.refresh()

    def move(self, to):
        moves = check_moves(str(self.target), str(self.root / to), [str(self.root)], self.scope, lambda p: False)
        plan = plan_moves(self.scope, moves)
        self.assertEqual(apply_moves(self.scope, moves, plan["token"])["failed"], [])

    def test_a_relation_is_indexed_so_the_target_knows_who_refers_to_it(self):
        self.assertIn(self.record, self.scope.backlinks(self.target))

    def test_a_rename_updates_path_and_label_and_leaves_plain_text_alone(self):
        self.move("项目/官网 二期.md")
        self.assertIn(f'''  - '[官网 二期](<../项目/官网 二期.md> "id:{self.tid}")\'\n''', self.read("任务/甲.md"))
        self.assertIn("[链接](../项目/网站改版.md) 只是文字", self.read("任务/甲.md"))

    def test_quotes_in_a_new_name_do_not_break_the_yaml(self):
        self.move("项目/O'Neil.md")
        self.assertIn(f'''  - '[O’Neil](../项目/O%27Neil.md "id:{self.tid}")\'\n''', self.read("任务/甲.md"))

    def test_a_label_the_user_wrote_is_kept(self):
        self.write("任务/甲.md", self.read("任务/甲.md").replace("[网站改版]", "[官网项目]"))
        self.scope.refresh()
        self.move("归档/网站改版.md")
        self.assertIn(f'[官网项目](../归档/网站改版.md "id:{self.tid}")', self.read("任务/甲.md"))

    def test_links_inside_a_double_quoted_yaml_string_are_understood(self):
        self.write("任务/乙.md", f'---\n项目: "[O\'Neil](../项目/网站改版.md \\"id:{self.tid}\\")"\n---\n')
        self.scope.refresh()
        self.assertIn(self.root / "任务/乙.md", self.scope.backlinks(self.target))
        self.move("归档/网站改版.md")
        self.assertIn(f'(../归档/网站改版.md \\"id:{self.tid}\\")', self.read("任务/乙.md"))

    def test_wiki_relation_is_not_rewritten_on_move(self):
        self.write("任务/丙.md", "---\n项目: '[[网站改版]]'\n---\n")
        self.scope.refresh()
        self.move("项目/O'Neil.md")
        self.assertIn("项目: '[[网站改版]]'", self.read("任务/丙.md"))


class MovesAndPairs(Case):
    def test_moving_a_document_moves_its_folder_and_rewrites_links_found_through_the_index(self):
        doc, folder = self.pair("做官网.md", "# 做官网\n[会议](做官网/会议.md)\n")
        self.write("做官网/会议.md", "[回](../做官网.md)\n")
        self.write("引用.md", "[做官网](做官网.md) 和 [会议](做官网/会议.md)\n")
        self.write("无关.md", "没有任何链接\n")
        self.scope.refresh()
        moves = check_moves(str(doc), str(self.root / "归档/做官网.md"), [str(self.root)], self.scope, lambda p: False)
        self.assertEqual([(a.name, b.parent.name) for a, b in moves], [("做官网.md", "归档"), ("做官网", "归档")])
        plan = plan_moves(self.scope, moves)
        # Links inside the pair keep their relative paths, so only the outside document needs rewriting.
        self.assertEqual(sorted(Path(item["path"]).name for item in plan["files"]), ["引用.md"])
        self.assertEqual(plan["companion"]["target"], str(self.root / "归档/做官网"))
        result = apply_moves(self.scope, moves, plan["token"])
        self.assertEqual(result["failed"], [])
        self.assertTrue((self.root / "归档/做官网.md").exists() and (self.root / "归档/做官网/会议.md").exists())
        self.assertFalse(doc.exists() or folder.exists())
        self.assertTrue(self.read("引用.md").endswith("[做官网](归档/做官网.md) 和 [会议](归档/做官网/会议.md)\n"))  # after its new _id block
        self.assertIn("[会议](做官网/会议.md)", self.read("归档/做官网.md"))  # relative inside the pair: unchanged
        self.assertEqual(self.scope.pending, [])

    def test_renaming_the_folder_side_moves_the_document_too(self):
        doc, folder = self.pair("做官网.md")
        moves = check_moves(str(folder), str(self.root / "官网改版"), [str(self.root)], self.scope, lambda p: False)
        apply_moves(self.scope, moves, plan_moves(self.scope, moves)["token"])
        self.assertTrue((self.root / "官网改版.md").exists() and (self.root / "官网改版").is_dir())

    def test_a_document_cannot_move_into_its_own_sub_folder_or_onto_an_occupied_pair(self):
        doc, folder = self.pair("做官网.md")
        with self.assertRaises(DocStoreError):
            check_moves(str(doc), str(folder / "x.md"), [str(self.root)], self.scope, lambda p: False)
        self.write("已有/目标", "占着")
        (self.root / "已有/目标").unlink()
        (self.root / "已有/目标").mkdir()
        with self.assertRaises(DocStoreError) as raised:
            check_moves(str(doc), str(self.root / "已有/目标.md"), [str(self.root)], self.scope, lambda p: False)
        self.assertEqual(raised.exception.status, 409)

    def test_credentials_stay_put(self):
        env = self.write(".env", "KEY=1")
        with self.assertRaises(DocStoreError) as raised:
            check_moves(str(env), str(self.root / "env.txt"), [str(self.root)], self.scope, lambda p: p.name == ".env")
        self.assertEqual(raised.exception.status, 403)


class Copies(Case):
    def build(self):
        self.write("外部.md", "# 外部\n")
        doc, folder = self.pair("任务/做官网.md", "# 做官网\n[会议](做官网/会议.md)\n[外](../外部.md)\n")
        meeting = self.write("任务/做官网/会议.md", "[回](../做官网.md)\n")
        self.write("任务/做官网/设计.png", "png")
        self.scope.refresh()
        did, mid = self.id_of("任务/做官网.md"), self.id_of("任务/做官网/会议.md")
        self.write("任务/做官网.md", self.read("任务/做官网.md").replace("(做官网/会议.md)", f'(做官网/会议.md "id:{mid}")'))
        self.write("任务/做官网/会议.md", self.read("任务/做官网/会议.md").replace("(../做官网.md)", f'(../做官网.md "id:{did}")'))
        self.scope.refresh()
        self.scope.set_order(folder, [mid, "设计.png"])
        return doc, folder, did, mid

    def test_a_copy_is_whole_and_has_its_own_identity(self):
        doc, folder, did, mid = self.build()
        original = {name: self.read(name) for name in ("任务/做官网.md", "任务/做官网/会议.md", "任务/做官网/.config.yaml")}
        result = ops.copy_pair(self.scope, doc, self.root / "任务/做官网2.md")
        self.assertEqual(result["换编号"], 2)
        new_doc, new_meeting = self.id_of("任务/做官网2.md"), self.id_of("任务/做官网2/会议.md")
        self.assertTrue(new_doc and new_meeting)
        self.assertNotIn(new_doc, (did, mid))
        self.assertNotEqual(new_meeting, mid)
        self.assertTrue((self.root / "任务/做官网2/设计.png").exists())
        self.assertIn(f'(做官网2/会议.md "id:{new_meeting}")', self.read("任务/做官网2.md"))
        self.assertIn("[外](../外部.md)", self.read("任务/做官网2.md"))
        self.assertIn(f'(../做官网2.md "id:{new_doc}")', self.read("任务/做官网2/会议.md"))
        copied = config.read(self.root / "任务/做官网2")
        self.assertEqual((copied.owner_id, copied.order), (new_doc, [new_meeting, "设计.png"]))
        for name, text in original.items():
            self.assertEqual(self.read(name), text)  # the original is untouched
        self.assertEqual(self.scope.refresh()["待处理"], 0)

    def test_copying_the_folder_side_copies_the_document_as_well(self):
        doc, folder, _, _ = self.build()
        ops.copy_pair(self.scope, folder, self.root / "任务/做官网3")
        self.assertTrue((self.root / "任务/做官网3.md").exists() and (self.root / "任务/做官网3/会议.md").exists())

    def test_a_copy_elsewhere_keeps_links_to_outside_files_pointing_at_them(self):
        doc, *_ = self.build()
        ops.copy_pair(self.scope, doc, self.root / "副本/做官网.md")
        self.assertIn("[外](../外部.md)", self.read("副本/做官网.md"))
        (self.root / "更深/一层").mkdir(parents=True)
        ops.copy_pair(self.scope, doc, self.root / "更深/一层/做官网.md")
        self.assertIn("[外](../../外部.md)", self.read("更深/一层/做官网.md"))

    def test_copy_refuses_to_overwrite_or_nest(self):
        doc, folder, *_ = self.build()
        with self.assertRaises(DocStoreError):
            ops.copy_pair(self.scope, doc, doc)
        with self.assertRaises(DocStoreError):
            ops.copy_pair(self.scope, folder, folder / "里面")

    def test_copying_the_document_alone_in_the_file_manager_is_found_and_completed(self):
        doc, folder, did, mid = self.build()
        shutil.copy2(doc, self.root / "任务/做官网 副本.md")
        report = self.scope.refresh()
        self.assertEqual([item["类型"] for item in self.scope.pending], ["重复编号"])
        item = self.scope.pending[0]
        self.assertEqual(item["原件"], str(doc))  # the one the index already knew
        self.assertEqual(self.read("任务/做官网 副本.md").count(did), 1)
        result = ops.resolve_duplicate(self.scope, did)
        self.assertEqual(len(result["处理"]), 1)
        self.assertTrue((self.root / "任务/做官网 副本/会议.md").exists())
        self.assertNotEqual(self.id_of("任务/做官网 副本.md"), did)
        self.assertEqual(self.id_of("任务/做官网.md"), did)
        self.assertEqual(self.scope.pending, [])
        self.assertEqual(report["待处理"], 1)

    def test_when_the_original_cannot_be_told_the_caller_must_choose(self):
        a = self.write("甲.md", "---\n_id: SAMEID001\n---\n")
        b = self.write("乙.md", "---\n_id: SAMEID001\n---\n")
        os.utime(a, (1_700_000_000, 1_700_000_000))
        os.utime(b, (1_700_000_000, 1_700_000_000))
        self.scope.refresh()
        self.assertEqual(self.scope.pending[0]["类型"], "重复编号")
        with self.assertRaises(DocStoreError) as raised:
            ops.resolve_duplicate(self.scope, "SAMEID001")
        self.assertEqual(raised.exception.status, 409)
        ops.resolve_duplicate(self.scope, "SAMEID001", keep=a)
        self.assertEqual(self.scope.pending, [])
        self.assertEqual(self.id_of("甲.md"), "SAMEID001")


class FolderView(Case):
    def test_children_follow_the_saved_order_and_fold_the_paired_folder_into_its_document(self):
        doc, folder = self.pair("甲.md")
        b = self.write("乙.md", "# 乙\n")
        c = self.write("丙.md", "# 丙\n")
        self.write("图.png", "p")
        self.scope.refresh()
        names = [item["名"] for item in self.scope.children(self.root)]
        self.assertEqual(names, ["丙.md", "乙.md", "图.png", "甲.md"])  # by name, in Unicode order
        self.assertTrue([item for item in self.scope.children(self.root) if item["名"] == "甲.md"][0]["子文档"])
        self.scope.set_order(self.root, [self.id_of("乙.md"), "图.png", self.id_of("甲.md")])
        names = [item["名"] for item in self.scope.children(self.root)]
        self.assertEqual(names, ["乙.md", "图.png", "甲.md", "丙.md"])
        self.assertFalse(self.scope.set_order(self.root, [self.id_of("乙.md"), "图.png", self.id_of("甲.md")]))

    def test_a_renamed_document_keeps_its_place_because_the_order_names_ids(self):
        a = self.write("甲.md", "# 甲\n")
        b = self.write("乙.md", "# 乙\n")
        self.scope.refresh()
        self.scope.set_order(self.root, [self.id_of("乙.md"), self.id_of("甲.md")])
        os.rename(b, self.root / "改过名.md")
        self.scope.refresh()
        self.assertEqual([item["名"] for item in self.scope.children(self.root)], ["改过名.md", "甲.md"])


class Trash(Case):
    def test_a_referenced_document_asks_first_then_goes_with_its_folder(self):
        doc, folder = self.pair("做官网.md")
        self.write("做官网/会议.md", "m")
        did = self.id_of("做官网.md")
        self.write("引用.md", f'[做官网](做官网.md "id:{did}")')
        self.scope.refresh()
        trash = self.root / ".trash"
        asked = ops.trash_pair(self.scope, doc, trash)
        self.assertTrue(asked["needsConfirm"])
        self.assertEqual([Path(item).name for item in asked["referrers"]], ["引用.md"])
        self.assertTrue(doc.exists())
        done = ops.trash_pair(self.scope, doc, trash, force=True)
        self.assertEqual(sorted(Path(item).name for item in done["trashed"]), ["做官网", "做官网.md"])
        self.assertFalse(doc.exists() or folder.exists())
        self.assertTrue((trash / "做官网/会议.md").exists())
        self.assertEqual(self.scope.pending, [])

    def test_trash_goes_to_parent_dir_writes_jsonl_index_and_restores_even_after_parent_rename(self):
        note = self.write("资料/笔记.md", "# 笔记\n")
        self.scope.refresh()
        ops.trash_pair(self.scope, note, force=True)
        self.assertTrue((self.root / "资料/.trash/笔记.md").is_file())
        self.assertTrue((self.root / "资料/.trash/.trash.jsonl").is_file())
        self.assertTrue((self.root / ".trash.index.jsonl").is_file())
        self.assertFalse((self.root / ".trash.jsonl").exists())
        listed = ops.list_trash(self.root)
        self.assertEqual(len(listed), 1)
        self.assertEqual(listed[0]["trashPath"], "资料/.trash/笔记.md")
        self.assertEqual(listed[0]["relativePath"], "资料/笔记.md")
        # 即使两级索引被删且父目录被外部改名，打开项目刷新仍能重建出新路径并准确恢复。
        (self.root / "资料/.trash/.trash.jsonl").unlink()
        (self.root / ".trash.index.jsonl").unlink()
        os.rename(self.root / "资料", self.root / "归档")
        self.scope.refresh()
        self.assertTrue((self.root / ".trash.index.jsonl").is_file())
        rebuilt = ops.list_trash(self.root)
        self.assertEqual(rebuilt[0]["trashPath"], "归档/.trash/笔记.md")
        self.assertEqual(rebuilt[0]["relativePath"], "归档/笔记.md")
        ops.restore_trash(self.scope, self.root, rebuilt[0]["trashPath"])
        self.assertTrue((self.root / "归档/笔记.md").is_file())
        self.assertFalse((self.root / "归档/.trash").exists())
        self.assertFalse((self.root / ".trash.index.jsonl").exists())
        self.assertEqual(ops.list_trash(self.root), [])
        # 再回收一次并彻底删除。
        ops.trash_pair(self.scope, self.root / "归档/笔记.md", force=True)
        ops.delete_trash(self.root, "归档/.trash/笔记.md")
        self.assertFalse((self.root / ".trash.index.jsonl").exists())
        self.assertEqual(ops.list_trash(self.root), [])

    def test_bound_document_and_folder_restore_and_delete_together(self):
        doc, folder = self.pair("做官网.md")
        self.write("做官网/会议.md", "# 会议\n")
        self.scope.refresh()
        doc_id = self.id_of("做官网.md")
        ops.trash_pair(self.scope, doc, force=True)
        listed = ops.list_trash(self.root)
        # 绑定的文档和同名文件夹在列表中合并成一条，并记录了 docId。
        self.assertEqual(len(listed), 1)
        self.assertEqual(listed[0]["name"], "做官网.md")
        self.assertTrue(listed[0].get("hasCompanion"))
        self.assertEqual(listed[0].get("docId"), doc_id)
        # 恢复时文档和同名文件夹一起恢复。
        ops.restore_trash(self.scope, self.root, listed[0]["trashPath"])
        self.assertTrue(doc.is_file())
        self.assertTrue((folder / "会议.md").is_file())
        self.assertEqual(ops.list_trash(self.root), [])
        # 彻底删除时也一起删除。
        ops.trash_pair(self.scope, doc, force=True)
        ops.delete_trash(self.root, ".trash/做官网.md")
        self.assertEqual(ops.list_trash(self.root), [])
        self.assertFalse((self.root / ".trash").exists())

    def test_trash_only_folder_keeps_document(self):
        doc, folder = self.pair("做官网.md")
        self.write("做官网/子文档.md", "# 子文档\n")
        self.scope.refresh()
        ops.trash_pair(self.scope, doc, force=True, only_folder=True)
        self.assertTrue(doc.is_file())
        self.assertFalse(folder.exists())
        self.assertTrue((self.root / ".trash/做官网/子文档.md").is_file())

    def test_find_in_trash_matches_local_manual_move_and_doc_id_and_picks_latest(self):
        doc, _ = self.pair("会议清单.md")
        doc_id = self.id_of("会议清单.md")
        self.assertIsNone(ops.find_in_trash(self.root, doc, doc_id))

        # 应用内回收（含同名文件夹）可立即按原路径找到。
        ops.trash_pair(self.scope, doc, force=True)
        found = ops.find_in_trash(self.root, doc, doc_id)
        self.assertIsNotNone(found)
        self.assertEqual(found["relativePath"], "会议清单.md")
        self.assertTrue(found.get("hasCompanion"))
        self.assertEqual(found.get("docId"), doc_id)

        # 外部手动移入同目录 .trash（即使没有根索引）也能 O(1) 发现。
        manual = self.write("资料/草稿.md", "# 草稿\n")
        manual_trash = self.root / "资料/.trash"
        manual_trash.mkdir()
        os.rename(manual, manual_trash / "草稿.md")
        if (self.root / ".trash.index.jsonl").exists():
            (self.root / ".trash.index.jsonl").unlink()
        manual_found = ops.find_in_trash(self.root, manual)
        self.assertIsNotNone(manual_found)
        self.assertEqual(manual_found["trashPath"], "资料/.trash/草稿.md")

        # 若文件进了其他目录的 .trash，仍可按 _id 找回。
        moved_id = "01MOVEDDOC00000A"
        other_trash = self.root / "归档/.trash"
        other_trash.mkdir(parents=True)
        other_note = other_trash / "改名后.md"
        other_note.write_text(f"---\n_id: {moved_id}\n---\n正文\n", encoding="utf-8")
        ops.record_trashed(self.root, other_note, "改名后.md", moved_id)
        by_id = ops.find_in_trash(self.root, self.root / "原目录/原名.md", moved_id)
        self.assertIsNotNone(by_id)
        self.assertEqual(by_id["trashPath"], "归档/.trash/改名后.md")

        # 同路径有多份时返回最近移入的一份。
        dup_path = self.root / "资料/重复.md"
        dup_first = manual_trash / "重复.md"
        dup_second = manual_trash / "重复 2.md"
        dup_first.write_text("old", encoding="utf-8")
        dup_second.write_text("new", encoding="utf-8")
        records = ops._read_trash_index(manual_trash)
        records["重复.md"] = ops._trash_entry(self.root, dup_first, "重复.md", 1000)
        records["重复 2.md"] = ops._trash_entry(self.root, dup_second, "重复.md", 2000)
        ops._write_trash_index(manual_trash, records)
        latest = ops.find_in_trash(self.root, dup_path)
        self.assertEqual(latest["trashName"], "重复 2.md")


class Journal(Case):
    def test_automatic_changes_leave_a_trace(self):
        doc, folder = self.pair("做官网.md")
        os.rename(doc, self.root / "官网改版.md")
        self.scope.refresh()
        operations = [record["操作"] for record in journal.read(self.root)]
        self.assertIn("同名跟随", operations)
        self.assertIn("补编号", operations)
        self.assertTrue((local_store.project_for(self.root).folder / "logs.sqlite").exists())
        self.assertFalse((self.root / ".daydayos/journal.jsonl").exists())


class Watching(Case):
    def setUp(self):
        super().setUp()
        self.bg_patch = patch.dict(os.environ, {"DAYDAYOS_BACKGROUND": "on"})
        self.bg_patch.start()
        self.addCleanup(self.bg_patch.stop)

    def test_reconcile_tasks_are_single_flight_and_client_triggered_without_timer(self):
        self.write("新.md", "# 新\n")
        started = service.trigger([self.root], "index")
        self.assertEqual(started["kind"], "index")
        self.assertIn(started["status"], ("started", "running", "done"))
        deadline = time.time() + 10
        while time.time() < deadline and service.reconcile_status([self.root])["running"]:
            time.sleep(0.02)
        self.assertTrue(frontmatter.get_id(self.read("新.md")))
        self.assertFalse(service.state([self.root])["watching"])
        self.assertEqual(service.state([self.root])["mode"], "client-driven")
        self.assertGreaterEqual(service.reconcile_status([self.root])["tasks"]["index"]["runs"], 1)

    def test_single_flight_deduplicates_concurrent_trigger(self):
        project = local_store.project_for(self.root)
        gate = RunLock(project.folder / "files.lock")
        self.assertTrue(gate.acquire())
        try:
            first = service.trigger([self.root], "index")
            second = service.trigger([self.root], "index")
            self.assertTrue(first["running"])
            self.assertTrue(first["deduplicated"])
            self.assertTrue(second["running"])
            self.assertTrue(second["deduplicated"])
            self.assertEqual(first["status"], "running")
        finally:
            gate.release()
        started = service.trigger([self.root], "index")
        self.assertEqual(started["status"], "started")
        deadline = time.time() + 10
        while time.time() < deadline and service.reconcile_status([self.root])["running"]:
            time.sleep(0.02)
        self.assertEqual(service.reconcile_status([self.root])["tasks"]["index"]["runs"], 1)

    def test_trash_reconcile_does_not_rewrite_unchanged_root_index(self):
        note = self.write("资料/笔记.md", "# 笔记\n")
        self.scope.refresh()
        ops.trash_pair(self.scope, note, force=True)
        index_file = self.root / ".trash.index.jsonl"
        first = self.scope.reconcile_trash()
        stamp = index_file.stat().st_mtime_ns
        time.sleep(0.02)
        second = self.scope.reconcile_trash()
        self.assertEqual(first["回收站"], 1)
        self.assertFalse(second["变更"])
        self.assertEqual(index_file.stat().st_mtime_ns, stamp)


    def test_sort_and_mix_persist_and_children_include_mtime(self):
        self.write("甲.md", "# 甲\n")
        self.write("乙.md", "# 乙\n")
        folder = self.root / "子目录"
        folder.mkdir()
        self.scope.refresh()
        self.scope.set_order(self.root, [self.id_of("乙.md"), self.id_of("甲.md")])
        self.assertEqual(config.read(self.root).sort, "custom")
        self.assertTrue(self.scope.set_order(self.root, None, mix=True, sort="mtime_desc"))
        cfg = config.read(self.root)
        self.assertEqual((cfg.mix, cfg.sort, cfg.order), (True, "mtime_desc", [self.id_of("乙.md"), self.id_of("甲.md")]))
        self.assertFalse(self.scope.set_order(self.root, None, mix=True, sort="mtime_desc"))
        with self.assertRaises(DocStoreError):
            self.scope.set_order(self.root, None, sort="invalid_mode")
        listed = {item["名"]: item for item in self.scope.children(self.root)}
        self.assertIn("修改", listed["子目录"])
        self.assertIn("修改", listed["甲.md"])


class CommandLine(Case):
    def run_cli(self, *args):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = cli.run(["--root", str(self.root), *args])
        return code, out.getvalue(), err.getvalue()

    def test_status_find_move_and_copy_work_from_the_command_line(self):
        self.write("a/x.md", "# x\n")
        # status is read-only; reconcile runs the index with the shared OS lock.
        code, out, _ = self.run_cli("status")
        self.assertEqual(code, 0)
        self.assertIsNone(self.id_of("a/x.md"))
        code, out, _ = self.run_cli("reconcile")
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(out)[0]["status"], "idle")
        doc_id = self.id_of("a/x.md")
        self.assertTrue(doc_id)
        _, out, _ = self.run_cli("find", "--id", doc_id)
        self.assertEqual(json.loads(out)[0]["路径"], str(self.root / "a/x.md"))
        _, out, _ = self.run_cli("move", str(self.root / "a/x.md"), str(self.root / "b/y.md"))
        self.assertTrue((self.root / "a/x.md").exists())  # without --yes only a preview
        self.assertIn("token", json.loads(out))
        self.run_cli("move", str(self.root / "a/x.md"), str(self.root / "b/y.md"), "--yes")
        self.assertEqual(self.id_of("b/y.md"), doc_id)
        self.run_cli("copy", str(self.root / "b/y.md"), str(self.root / "b/z.md"))
        self.assertNotEqual(self.id_of("b/z.md"), doc_id)

    def test_refusals_are_reported_with_a_status_and_a_failing_exit_code(self):
        code, _, err = self.run_cli("move", str(self.root / "没有.md"), str(self.root / "b.md"))
        self.assertEqual(code, 1)
        self.assertEqual(json.loads(err)["status"], 404)


if __name__ == "__main__":
    unittest.main()
