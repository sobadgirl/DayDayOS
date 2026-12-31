"""Document routes of the plugin API (``/projects/{id}/docs/*``). Run with the Hermes Python: ``npm run test:plugin``."""

import importlib.util
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

# One throw-away Hermes home per test run, shared by every module here: Hermes reads it once per process.
HOME = os.environ.get("DAYDAYOS_TEST_HOME") or tempfile.mkdtemp(prefix="lite-plugin-home-")
os.environ["DAYDAYOS_TEST_HOME"] = os.environ["HERMES_HOME"] = HOME

from hermes_cli import projects_db  # noqa: E402

SPEC = importlib.util.spec_from_file_location("lite_plugin_docs_api", Path(__file__).parents[2] / "plugin/dashboard/plugin_api.py")
api = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = api
SPEC.loader.exec_module(api)


class DocsApiTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.base = Path(os.path.realpath(self.temp.name))
        self.root = self.base / "project"
        self.root.mkdir()
        self.home_patch = patch.dict(os.environ, {"DAYDAYOS_HOME": str(self.base / "daydayos-home")})
        self.home_patch.start()
        self.quiet = api.store.index.QUIET_SECONDS
        api.store.index.QUIET_SECONDS = 0
        with projects_db.connect_closing(Path(HOME) / "projects.db") as conn:
            self.project = projects_db.create_project(conn, name=f"d-{self.base.name}", folders=[str(self.root)], primary_path=str(self.root))
        app = FastAPI()
        app.include_router(api.router)
        self.client = TestClient(app)

    def tearDown(self):
        for child in list(api.store.tasks._children):
            if child.poll() is None:
                child.kill()
            child.wait()
        api.store.tasks._children.clear()
        api.store.index.QUIET_SECONDS = self.quiet
        api.service.stop_all()
        self.home_patch.stop()
        self.temp.cleanup()

    def sync(self):
        api.store.tasks.run(self.root, stamp=True)
        scope = api.service.scope_for([self.root], deny=api.is_sensitive)
        scope.load_from_cache()

    def write(self, name, text="x\n"):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(text.encode())
        return path

    def post(self, route, **body):
        return self.client.post(f"/projects/{self.project}/docs/{route}", json={"owner": "default", **body})

    def ok(self, route, **body):
        response = self.post(route, **body)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_status_reconciles_and_reports(self):
        self.write("a.md", "# a\n")
        # /docs/status is read-only: it never scans disk or stamps ids on its own.
        cold = self.ok("status")
        self.assertIsNone(self.id_of("a.md"))
        self.assertIn("index", cold)
        self.sync()
        data = self.ok("status")
        self.assertEqual(data["pending"], [])
        self.assertTrue((self.root / "a.md").read_text().startswith("---\n_id: "))
        self.assertGreaterEqual(data["refs"][0]["files"], 1)
        self.assertNotIn("dbPath", data["refs"][0])

    def test_find_resolve_backlinks_and_make_link(self):
        self.write("资料/目标.md", "# 目标\n")
        self.sync()
        target_id = api.store.frontmatter.get_id((self.root / "资料/目标.md").read_text())
        found = self.ok("find", id=target_id)["documents"]
        self.assertEqual([item["path"] for item in found], [str(self.root / "资料/目标.md")])
        self.write("README.md", "# 说明\n")
        plain = self.ok("link", source=str(self.root / "笔记.md"), target=str(self.root / "README.md"))["markdown"]
        self.assertEqual(plain, "[README.md](README.md)")  # standard files carry no id, so the link is a plain one
        link = self.ok("link", source=str(self.root / "笔记.md"), target=str(self.root / "资料/目标.md"))["markdown"]
        self.assertEqual(link, f'[目标.md](资料/目标.md "id:{target_id}")')
        self.write("笔记.md", link + "\n")
        self.sync()
        back = self.ok("backlinks", path=str(self.root / "资料/目标.md"))["documents"]
        self.assertEqual(back, [str(self.root / "笔记.md")])
        (self.root / "资料/目标.md").rename(self.root / "资料/新.md")
        self.sync()
        state = self.ok("resolve", document=str(self.root / "笔记.md"), path="资料/目标.md", id=target_id)
        self.assertEqual((state["状态"], state["路径"]), ("路径过期", str(self.root / "资料/新.md")))
        listed = self.ok("outgoing", path=str(self.root / "笔记.md"))["links"]
        self.assertEqual([(item["状态"], item["路径"]) for item in listed], [("路径过期", str(self.root / "资料/新.md"))])
        stale = self.ok("links/stale")
        self.assertEqual(len(stale["过期"]), 1)
        fixed = self.ok("links/fix")
        self.assertEqual(len(fixed["updated"]), 1)
        self.assertIn("资料/新.md", (self.root / "笔记.md").read_text())

    def test_a_link_to_a_note_without_an_id_gives_it_one(self):
        self.write("新.md", "# 新\n")
        link = self.ok("link", source=str(self.root / "旧.md"), target=str(self.root / "新.md"))["markdown"]
        new_id = api.store.frontmatter.get_id((self.root / "新.md").read_text())
        self.assertEqual(link, f'[新.md](新.md "id:{new_id}")')

    def test_sub_documents_follow_the_document_through_the_move_routes(self):
        doc = self.write("做官网.md", "# 做官网\n")
        folder = self.ok("subfolder", document=str(doc))["folder"]
        self.assertEqual(folder, str(self.root / "做官网"))
        self.write("做官网/会议.md", "m")
        body = {"owner": "default", "source": str(doc), "target": str(self.root / "归档/做官网.md")}
        preview = self.client.post(f"/projects/{self.project}/move/preview", json=body).json()
        self.assertEqual(preview["companion"]["target"], str(self.root / "归档/做官网"))
        done = self.client.post(f"/projects/{self.project}/move", json={**body, "token": preview["token"]})
        self.assertEqual(done.status_code, 200, done.text)
        self.assertTrue((self.root / "归档/做官网/会议.md").exists())
        self.assertEqual(self.ok("status")["pending"], [])
        listed = self.ok("children", folder=str(self.root / "归档"))
        self.assertEqual([item["名"] for item in listed["children"]], ["做官网.md"])
        self.assertTrue(listed["children"][0]["子文档"])
        self.assertEqual(listed["order"], [])
        self.ok("order", folder=str(self.root / "归档"), order=[listed["children"][0]["_id"]])
        self.assertEqual(self.ok("children", folder=str(self.root / "归档"))["order"], [listed["children"][0]["_id"]])

    def test_copy_duplicates_and_trash(self):
        doc = self.write("甲.md", "# 甲\n")
        self.ok("subfolder", document=str(doc))
        self.write("甲/子.md", "s")
        self.sync()  # every note has its id before the copy
        copied = self.ok("copy", source=str(doc), target=str(self.root / "乙.md"))
        self.assertEqual(copied["换编号"], 2)
        self.assertTrue((self.root / "乙/子.md").exists())
        self.write("引用.md", f'[甲](甲.md "id:{api.store.frontmatter.get_id(doc.read_text())}")\n')
        self.sync()
        asked = self.ok("trash", path=str(doc))
        self.assertTrue(asked["needsConfirm"])
        self.assertTrue(doc.exists())
        gone = self.ok("trash", path=str(doc), force=True)
        self.assertEqual(len(gone["trashed"]), 2)
        self.assertFalse(doc.exists())
        self.assertTrue(self.ok("journal", limit=20)["records"])

    def test_the_project_top_folder_can_be_listed_and_ordered_but_nothing_else(self):
        """Found by the first real run: a project's documents usually sit in its top folder itself."""
        self.write("a.md", "# a\n")
        self.write("b.md", "# b\n")
        self.sync()
        top = str(self.root)
        listed = self.ok("children", folder=top)
        self.assertEqual([item["名"] for item in listed["children"]], ["a.md", "b.md"])
        ids = {item["名"]: item["_id"] for item in listed["children"]}
        self.assertTrue(self.ok("order", folder=top, order=[ids["b.md"], ids["a.md"]])["changed"])
        self.assertEqual([item["名"] for item in self.ok("children", folder=top)["children"]], ["b.md", "a.md"])
        self.assertEqual(self.ok("subfolder", document=str(self.root / "a.md"))["folder"], str(self.root / "a"))
        for route, body in (("trash", {"path": top}), ("copy", {"source": top, "target": str(self.base / "copy")})):
            self.assertEqual(self.post(route, **body).status_code, 403, route)
        self.assertEqual(self.post("subfolder", document=top).status_code, 403)
        outside = str(self.base)
        self.assertEqual(self.post("children", folder=outside).status_code, 403)
        self.assertEqual(self.post("order", folder=outside, order=[]).status_code, 403)

    def test_only_project_paths_are_accepted_and_unknown_projects_are_404(self):
        for route, body in (("backlinks", {"path": "/etc/hosts"}), ("subfolder", {"document": "/etc/hosts"}),
                            ("copy", {"source": "/etc/hosts", "target": str(self.root / "x")}), ("trash", {"path": "/etc/hosts"}),
                            ("children", {"folder": "../.."})):
            self.assertIn(self.post(route, **body).status_code, (400, 403), route)
        self.assertEqual(self.client.post("/projects/nope/docs/status", json={"owner": "default"}).status_code, 404)
        self.assertEqual(self.client.post(f"/projects/{self.project}/docs/status", json={"owner": "nobody"}).status_code, 404)

    def test_watch_triggers_single_flight_index_without_python_timer(self):
        import time

        self.write("a.md", "# a\n")
        data = self.ok("watch")
        self.assertFalse(data["watching"])
        self.assertEqual(data["mode"], "client-driven")
        deadline = time.time() + 5
        while time.time() < deadline:
            st = self.ok("reconcile/status")
            if not st["running"] and st["tasks"]["index"]["runs"] >= 1:
                break
            time.sleep(0.05)
        self.assertTrue(self.id_of("a.md"))
        self.assertFalse(self.ok("status")["watch"]["watching"])

    def id_of(self, rel):
        return api.store.frontmatter.get_id((self.root / rel).read_text(encoding="utf-8"))

    def test_independent_reconcile_endpoints_and_o1_ensure(self):
        import time
        from unittest.mock import patch

        db = self.write("任务/清单.dbase", "views:\n  - type: table\n    name: 表格\n    id: vt1\n")
        self.write("笔记.md", "# 笔记\n")
        ensured = self.ok("dbase/ensure", database=str(db))
        self.assertEqual(ensured["action"], "created")
        # Subsequent ensure must be O(1): no find_config_dirs walk and no scope.refresh.
        scope = api.service.scope_for([self.root], deny=api.is_sensitive)
        with patch.object(api.dbase_config, "find_config_dirs", side_effect=AssertionError("unexpected full scan")), \
             patch.object(scope, "refresh", side_effect=AssertionError("unexpected full refresh")):
            again = self.ok("dbase/ensure", database=str(db))
            self.assertEqual(again["action"], "ok")
            # Cold children read must not walk the whole tree either.
            self.write("任务/a.md", "---\n_id: 01AAA00000000001\n---\n")
            self.write("任务/b.md", "---\n_id: 01BBB00000000001\n---\n")
            page1 = self.ok("children", folder=str(self.root / "任务"), offset=0, limit=1, sort="name_asc")
            self.assertEqual(page1["total"], 3)
            self.assertTrue(page1["hasMore"])
            self.assertEqual(page1["nextOffset"], 1)
            self.assertEqual(len(page1["children"]), 1)
            page2 = self.ok("children", folder=str(self.root / "任务"), offset=1, limit=2, sort="name_asc")
            self.assertFalse(page2["hasMore"])
            self.assertEqual(len(page2["children"]), 2)
            full = self.ok("children", folder=str(self.root / "任务"))
            unchanged = self.ok("children", folder=str(self.root / "任务"), knownSignature=full["signature"])
            self.assertTrue(unchanged["unchanged"])
            # Cold single-doc outgoing link check works without a full walk.
            self.write("链接.md", "[目标](任务/a.md)\n")
            out = self.ok("outgoing", path=str(self.root / "链接.md"))["links"]
            self.assertEqual(len(out), 1)
            self.assertEqual(out[0]["状态"], "正常")

        # Duplicate config dir detection runs in reconcile/dbase, not ensure.
        dup_dir = self.root / "其他/.旧副本_dbase_config"
        dup_dir.mkdir(parents=True)
        api.dbase_config.write_meta_id(dup_dir, ensured["id"])
        self.ok("reconcile/dbase")
        deadline = time.time() + 5
        while time.time() < deadline:
            st = self.ok("reconcile/status")
            if not st["tasks"]["dbase"]["running"] and st["tasks"]["dbase"]["runs"] >= 1:
                break
            time.sleep(0.05)
        dbase_task = self.ok("reconcile/status")["tasks"]["dbase"]
        self.assertEqual(dbase_task["status"], "done")
        self.assertGreaterEqual(dbase_task["last"]["待处理"], 1)

        # Trash reconcile is idempotent and does not rewrite .trash.index.jsonl when unchanged.
        note = self.write("删除.md", "# 删除\n")
        self.ok("trash", path=str(note), force=True)
        self.ok("reconcile/trash")
        deadline = time.time() + 5
        while time.time() < deadline:
            st = self.ok("reconcile/status")
            if not st["tasks"]["trash"]["running"] and st["tasks"]["trash"]["runs"] >= 1:
                break
            time.sleep(0.05)
        idx_path = self.root / ".trash.index.jsonl"
        mtime1 = idx_path.stat().st_mtime_ns
        time.sleep(0.02)
        self.ok("reconcile/trash")
        deadline = time.time() + 5
        while time.time() < deadline:
            st = self.ok("reconcile/status")
            if not st["tasks"]["trash"]["running"] and st["tasks"]["trash"]["runs"] >= 2:
                break
            time.sleep(0.05)
        self.assertEqual(idx_path.stat().st_mtime_ns, mtime1)
        self.assertFalse(self.ok("reconcile/status")["tasks"]["trash"]["last"]["变更"])

        # Index reconcile stamps new notes independently.
        self.ok("reconcile/index")
        deadline = time.time() + 5
        while time.time() < deadline:
            st = self.ok("reconcile/status")
            if not st["tasks"]["index"]["running"] and st["tasks"]["index"]["runs"] >= 1:
                break
            time.sleep(0.05)
        self.assertTrue(self.id_of("笔记.md"))

    def test_dbase_config_and_template_routes(self):
        db = self.write("任务/清单.dbase", "views:\n  - type: table\n    name: 表格\n    id: vt1\n")
        rec = self.write("任务/周会.md", "---\n_id: 01REC9999999999A\n状态: 进行中\n---\n# 议程\n")
        ensured = self.ok("dbase/ensure", database=str(db))
        self.assertEqual(ensured["configRel"], ".清单_dbase_config")
        self.assertTrue((self.root / "任务/.清单_dbase_config").is_dir())
        self.assertFalse((self.root / "任务/.清单_dbase_config/.config.yaml").exists())
        self.ok("view-order/save", database=str(db), view="vt1", groups=[{"组": "", "顺序": ["01REC9999999999A"]}])
        self.assertTrue((self.root / "任务/.清单_dbase_config/vt1_order.jsonl").is_file())
        self.assertEqual(self.ok("view-order", database=str(db), view="vt1")["groups"], [{"组": "", "顺序": ["01REC9999999999A"]}])
        copied = self.ok("dbase/templates/copy", database=str(db), source=str(rec), name="周会模板")
        self.assertNotIn("_id", copied["content"])
        saved = self.ok("dbase/templates/save", database=str(db), name="日报", content="---\n状态: 未开始\n---\n## 今日\n", createOnly=True)
        self.assertEqual(saved["name"], "日报")
        self.assertEqual(self.post("dbase/templates/save", database=str(db), name="日报", content="x", createOnly=True).status_code, 409)
        self.ok("dbase/templates/schedule", database=str(db), name="日报", repeat="daily")
        listed = self.ok("dbase/templates", database=str(db))["templates"]
        self.assertEqual([item["name"] for item in listed], ["周会模板", "日报"])
        self.assertEqual(listed[1]["repeat"], "daily")
        self.ok("dbase/templates/rename", database=str(db), name="日报", newName="每日汇报")
        self.assertEqual(self.ok("dbase/templates/read", database=str(db), name="每日汇报")["repeat"], "daily")
        self.ok("dbase/templates/migrate", database=str(db), templates=[{"name": "旧模板", "properties": {"状态": "已完成"}, "body": "旧正文", "repeat": "monthly"}])
        self.assertEqual(self.ok("dbase/templates/read", database=str(db), name="旧模板")["repeat"], "monthly")
        self.ok("dbase/templates/delete", database=str(db), name="每日汇报")
        self.assertEqual([item["name"] for item in self.ok("dbase/templates", database=str(db))["templates"]], ["周会模板", "旧模板"])

    def test_warm_children_templates_and_empty_view_order_skip_full_refresh(self):
        from unittest.mock import patch

        db = self.write("任务/清单.dbase", "views:\n  - type: table\n    name: 表格\n    id: vt1\n")
        self.write("任务/旧.md", "---\n_id: 01OLD00000000001\n---\n")
        self.sync()  # warm scope
        scope = api.service.scope_for([self.root], deny=api.is_sensitive)
        with patch.object(scope, "refresh", side_effect=AssertionError("unexpected full refresh")):
            # Single-folder children read sees newly added files without refreshing the whole project.
            self.write("任务/新.md", "---\n_id: 01NEW00000000001\n---\n")
            listed = self.ok("children", folder=str(self.root / "任务"))
            self.assertIn("新.md", [item["名"] for item in listed["children"]])
            self.assertEqual(self.ok("view-order", database=str(db), view="vt1")["groups"], [])
            self.assertEqual(self.ok("dbase/templates", database=str(db))["templates"], [])

    def test_trash_find_restore_and_delete_routes(self):
        note = self.write("会议/清单.md", "# 会议清单\n")
        self.sync()
        note_id = api.store.frontmatter.get_id(note.read_text(encoding="utf-8"))
        self.assertIsNone(self.ok("trash/find", path=str(note), docId=note_id)["item"])
        self.assertEqual(self.post("trash/find", path="/etc/hosts").status_code, 403)

        self.ok("trash", path=str(note), force=True)
        found = self.ok("trash/find", path=str(note), docId=note_id)["item"]
        self.assertIsNotNone(found)
        self.assertEqual(found["trashPath"], "会议/.trash/清单.md")
        self.assertEqual(found["relativePath"], "会议/清单.md")

        restored = self.ok("trash/restore", trashPath=found["trashPath"])
        self.assertEqual(restored["restored"], str(note))
        self.assertTrue(note.is_file())
        self.assertIsNone(self.ok("trash/find", path=str(note), docId=note_id)["item"])

        self.ok("trash", path=str(note), force=True)
        found_again = self.ok("trash/find", path=str(note), docId=note_id)["item"]
        self.ok("trash/delete", trashPath=found_again["trashPath"])
        self.assertIsNone(self.ok("trash/find", path=str(note), docId=note_id)["item"])

    def test_search_stop_resume_and_history_routes(self):
        self.write("笔记/策略文档.md", "# 增长策略\n\n获客转化漏斗拆解方案。\n")
        self.sync()
        found = self.ok("search", query="转化漏斗", content=True)
        self.assertTrue(found["indexReady"])
        self.assertTrue(found["contentSearched"])
        self.assertTrue(any(item["path"] == "笔记/策略文档.md" and item["kind"] == "content" for item in found["items"]))

        stopped = self.ok("reconcile/stop")
        self.assertEqual(stopped["status"], "stopped")
        blocked = self.ok("reconcile/index")
        self.assertEqual(blocked["status"], "stopped")
        resumed = self.ok("reconcile/resume")
        self.assertIn(resumed["status"], ("started", "running", "idle"))
        history = self.ok("reconcile/history", limit=20)
        self.assertGreaterEqual(len(history["runs"]), 1)

    def test_unified_ranked_search_and_cjk_segmentation(self):
        self.write("如何从不会写到用AI跑出结果.md", "---\n_id: 01ABCDE12345\n---\n普通记录内容，不包含查询词。\n")
        self.write("笔记/协作心得.md", "---\n_id: 01ABCDE12346\n---\n如果我们要把一个团队带起来，先统一目标。\n")
        self.write("笔记/如果与团队.md", "---\n_id: 01ABCDE12347\n---\n如果团队成员都能主动协作，推进会更快。\n")
        self.write("笔记/纯如果.md", "---\n_id: 01ABCDE12348\n---\n如果明天下雨就不出门了。\n")
        self.sync()

        found = self.ok("search", query="如果团队", content=True)
        paths = [item["path"] for item in found["items"]]
        # 标题 + 正文综合排序：标题和正文都命中的「如果与团队.md」排第一；不含「果团」的「协作心得.md」也能被召回。
        self.assertEqual(paths[0], "笔记/如果与团队.md")
        self.assertIn("笔记/协作心得.md", paths)
        self.assertNotIn("笔记/纯如果.md", paths)
        # 不再出现重复条目，且返回分词高亮词。
        self.assertEqual(len(paths), len(set(paths)))
        self.assertIn("如果", found.get("queryTerms", []))
        self.assertIn("团队", found.get("queryTerms", []))
        # 摘要剥离 YAML frontmatter，不出现 _id。
        collab = next(item for item in found["items"] if item["path"] == "笔记/协作心得.md")
        self.assertNotIn("_id:", collab.get("snippet", ""))
        self.assertIn("如果", collab.get("snippet", ""))
        self.assertIn("团队", collab.get("snippet", ""))
        # 分类计数与召回一致（只计两篇真命中，而非仅含「果团」的 0 篇）。
        self.assertEqual(found["typeCounts"].get("md"), 2)

        # 中文不做无意义的子序列模糊匹配（「如果」不得命中「如何...结果」）。
        ruguo = self.ok("search", query="如果", content=True)
        self.assertNotIn("如何从不会写到用AI跑出结果.md", [item["path"] for item in ruguo["items"]])

    def test_vendored_jieba_odd_cjk_title_and_bm25_ranking(self):
        file_index = api.store.file_index
        doc_search = api.store.search

        self.assertEqual(file_index.tokenizer_name(), "jieba")
        self.assertGreater(doc_search._bm25_bonus(-17.0, 40.0), doc_search._bm25_bonus(-12.0, 40.0))
        self.assertGreater(doc_search._bm25_bonus(-12.0, 40.0), doc_search._bm25_bonus(-5.0, 40.0))
        self.assertGreater(doc_search._bm25_bonus(-17.0, 20.0), doc_search._bm25_bonus(-12.0, 20.0))

        self.write("06 学生管理/初三 沈知远.md", "---\n_id: 01SZY0000001\n---\n初三男生，家长反馈数学进步明显。\n")
        self.write("05 班级管理/第四期 初三秋季班/班级学生名单/沈知远.md", "---\n_id: 01SZY0000002\n---\n在班情况：在读。\n")
        self.write("06 学生管理/初三 沈知远/01 学习档案/考试成绩.md", "---\n_id: 01SZY0000003\n---\n期中 91 分。\n")
        self.write("笔记/纯正文命中.md", "---\n_id: 01SZY0000004\n---\n本周初三例会提到沈知远需要补画图步骤。\n")
        self.write("笔记/仅初三.md", "---\n_id: 01SZY0000005\n---\n初三秋季班开课通知。\n")
        img = self.root / "截图/2026-12-25_目录_初三沈知远_整理前扁平旧结构.png"
        img.parent.mkdir(parents=True, exist_ok=True)
        img.write_bytes(b"\x89PNG\r\n\x1a\n")
        self.sync()

        found = self.ok("search", query="沈知远初三", content=True)
        paths = [item["path"] for item in found["items"]]
        self.assertEqual(paths[0], "06 学生管理/初三 沈知远.md")
        self.assertIn("截图/2026-12-25_目录_初三沈知远_整理前扁平旧结构.png", paths)
        self.assertIn("05 班级管理/第四期 初三秋季班/班级学生名单/沈知远.md", paths)
        self.assertIn("06 学生管理/初三 沈知远/01 学习档案/考试成绩.md", paths)
        self.assertIn("笔记/纯正文命中.md", paths)
        self.assertNotIn("笔记/仅初三.md", paths)
        # 标题多词命中（初三 沈知远.md）高于路径+文件名命中，路径命中高于纯正文命中。
        self.assertLess(
            paths.index("06 学生管理/初三 沈知远.md"),
            paths.index("05 班级管理/第四期 初三秋季班/班级学生名单/沈知远.md"),
        )
        self.assertLess(
            paths.index("05 班级管理/第四期 初三秋季班/班级学生名单/沈知远.md"),
            paths.index("笔记/纯正文命中.md"),
        )
        self.assertEqual(found["typeCounts"].get("md"), 4)
        self.assertEqual(found["typeCounts"].get("image"), 1)
        terms = set(found.get("queryTerms", []))
        self.assertTrue({"沈知", "远", "初三"}.issubset(terms))

    def test_search_pagination_offset_and_has_more(self):
        for idx in range(5):
            self.write(f"笔记/分页文档{idx}.md", f"# 分页测试\n\n第 {idx} 篇内容。\n")
        self.sync()

        page1 = self.ok("search", query="", limit=2, offset=0)
        self.assertEqual(len(page1["items"]), 2)
        self.assertTrue(page1["hasMore"])
        page2 = self.ok("search", query="", limit=2, offset=2)
        self.assertEqual(len(page2["items"]), 2)
        self.assertTrue(page2["hasMore"])
        page3 = self.ok("search", query="", limit=2, offset=4)
        self.assertEqual(len(page3["items"]), 1)
        self.assertFalse(page3["hasMore"])
        all_paths = [it["path"] for p in (page1, page2, page3) for it in p["items"]]
        self.assertEqual(len(all_paths), len(set(all_paths)))

        q1 = self.ok("search", query="分页测试", limit=2, offset=0, content=True)
        self.assertEqual(len(q1["items"]), 2)
        self.assertTrue(q1["hasMore"])
        q2 = self.ok("search", query="分页测试", limit=10, offset=2, content=True)
        self.assertEqual(len(q2["items"]), 3)
        self.assertFalse(q2["hasMore"])

        q_over = self.ok("search", query="分页测试", limit=10, offset=500, content=True)
        self.assertEqual(q_over["items"], [])
        self.assertFalse(q_over["hasMore"])


if __name__ == "__main__":
    unittest.main()
