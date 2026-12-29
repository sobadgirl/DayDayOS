"""Plugin move API. Run with the Hermes Python: ``npm run test:plugin``."""

import importlib.util
import os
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

SPEC = importlib.util.spec_from_file_location("lite_plugin_api", Path(__file__).parents[2] / "plugin/dashboard/plugin_api.py")
api = importlib.util.module_from_spec(SPEC)
import sys  # noqa: E402

sys.modules[SPEC.name] = api
SPEC.loader.exec_module(api)


class MoveApiTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.base = Path(os.path.realpath(self.temp.name))
        self.home_patch = patch.dict(os.environ, {"DAYDAYOS_HOME": str(self.base / "daydayos-home"), "DAYDAYOS_BACKGROUND": "off"})
        self.home_patch.start()
        self.root = self.base / "project"
        self.write("docs/会议 纪要.md", "返回 [首页](../README.md)\n![图](img/a.png)\n")
        self.write("docs/img/a.png", "png")
        self.write("README.md", "[纪要](docs/%E4%BC%9A%E8%AE%AE%20%E7%BA%AA%E8%A6%81.md#决议) 和 <https://example.com>\r\n"
                                "[另一处](<docs/会议 纪要.md> \"标题\")\r\n`[代码](docs/img/a.png)`\r\n```\r\n[块](docs/img/a.png)\r\n```\r\n"
                                "[ref]: docs/img/a.png\r\n[缺失](docs/none.md)\r\n")
        outside = self.base / "outside.txt"
        outside.write_text("x")
        with projects_db.connect_closing(Path(HOME) / "projects.db") as conn:
            self.project = projects_db.create_project(conn, name=f"p-{self.base.name}", folders=[str(self.root)], primary_path=str(self.root))
        app = FastAPI()
        app.include_router(api.router)
        self.client = TestClient(app)
        self.sync_index()

    def sync_index(self):
        api.service.scope_for([self.root], deny=api.is_sensitive).refresh(auto=False, stamp=False)

    def tearDown(self):
        api.service.stop_all()
        self.home_patch.stop()
        self.temp.cleanup()

    def write(self, name, text):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(text.encode())

    def read(self, name):
        return (self.root / name).read_bytes().decode()

    def post(self, source, target, token=None, project=None, owner="default"):
        body = {"owner": owner, "source": str(self.root / source), "target": str(self.root / target)}
        url = f"/projects/{project or self.project}/move"
        if token is None:
            return self.client.post(f"{url}/preview", json=body)
        return self.client.post(url, json={**body, "token": token})

    def move(self, source, target):
        preview = self.post(source, target)
        self.assertEqual(preview.status_code, 200, preview.text)
        result = self.post(source, target, preview.json()["token"])
        self.assertEqual(result.status_code, 200, result.text)
        return preview.json(), result.json()

    def test_preview_changes_nothing(self):
        before = self.read("README.md")
        preview = self.post("docs/会议 纪要.md", "归档/纪要.md").json()
        self.assertEqual([Path(item["path"]).name for item in preview["files"]], ["README.md", "会议 纪要.md"])
        self.assertEqual(self.read("README.md"), before)
        self.assertTrue((self.root / "docs/会议 纪要.md").exists())

    def test_moving_a_file_updates_links_to_and_inside_it(self):
        _, result = self.move("docs/会议 纪要.md", "归档/2026/纪要.md")
        self.assertEqual(result["failed"], [])
        self.assertEqual(self.read("归档/2026/纪要.md"), "返回 [首页](../../README.md)\n![图](../../docs/img/a.png)\n")
        readme = self.read("README.md")
        self.assertIn("[纪要](归档/2026/纪要.md#决议)", readme)
        self.assertIn('[另一处](<归档/2026/纪要.md> "标题")\r\n', readme)
        # Code, web links and broken links stay as written.
        self.assertIn("`[代码](docs/img/a.png)`", readme)
        self.assertIn("[块](docs/img/a.png)", readme)
        self.assertIn("[缺失](docs/none.md)", readme)

    def test_moving_a_folder_keeps_internal_links(self):
        self.move("docs", "资料")
        self.assertEqual(self.read("资料/会议 纪要.md"), "返回 [首页](../README.md)\n![图](img/a.png)\n")
        self.assertIn("[ref]: 资料/img/a.png", self.read("README.md"))

    def test_rename_encodes_spaces(self):
        self.write("a.md", "[b](b.md)")
        self.write("b.md", "")
        self.sync_index()
        self.move("b.md", "c (1).md")
        self.assertEqual(self.read("a.md"), "[c (1)](<c (1).md>)")

    def test_change_after_preview_is_refused(self):
        token = self.post("docs", "资料").json()["token"]
        self.write("README.md", self.read("README.md") + "又改了")
        self.assertEqual(self.post("docs", "资料", token).status_code, 409)
        self.assertTrue((self.root / "docs").exists())

    def test_only_project_files_can_move(self):
        self.assertEqual(self.post("../outside.txt", "in.txt").status_code, 403)
        self.assertEqual(self.post("README.md", "../README.md").status_code, 403)
        self.assertEqual(self.post(".", "x").status_code, 403)
        os.symlink(self.base, self.root / "escape")
        self.assertEqual(self.post("escape/outside.txt", "in.txt").status_code, 403)
        self.assertEqual(self.post("README.md", "escape/README.md").status_code, 403)
        self.assertEqual(self.post("escape", "other").status_code, 400)
        self.assertEqual(self.post("README.md", "b.md", project="nope").status_code, 404)
        self.assertEqual(self.post("README.md", "b.md", owner="nobody").status_code, 404)

    def test_never_overwrites_or_nests_into_itself(self):
        self.write("b.md", "keep")
        self.assertEqual(self.post("README.md", "b.md").status_code, 409)
        self.assertEqual(self.post("docs", "docs/inner").status_code, 400)
        self.assertEqual(self.post("missing.md", "c.md").status_code, 404)

    def test_credential_files_stay_put(self):
        self.write("conf/.env", "KEY=1")
        self.assertEqual(self.post("conf/.env", "conf/env.txt").status_code, 403)
        self.assertEqual(self.post("conf", "other").status_code, 403)
        self.assertEqual(self.post("README.md", ".env").status_code, 403)

    def test_upload_asset_creates_birthtime_dir_and_dedupes_collisions(self):
        import base64

        self.write("notes/guide.md", "# Guide\n")
        payload = base64.b64encode(b"fake-png-bytes").decode()
        first = self.client.post(
            f"/projects/{self.project}/assets/upload",
            json={
                "owner": "default",
                "document_path": str(self.root / "notes/guide.md"),
                "filename": "shot.png",
                "content_base64": payload,
            },
        )
        self.assertEqual(first.status_code, 200, first.text)
        data1 = first.json()
        self.assertRegex(data1["timestamp"], r"^\d{14}\.\d{3}$")
        self.assertEqual(data1["filename"], "shot.png")
        self.assertTrue(data1["isImage"])
        self.assertEqual(data1["relativePath"], f".assets/{data1['timestamp']}/shot.png")
        self.assertEqual((self.root / "notes" / data1["relativePath"]).read_bytes(), b"fake-png-bytes")

        second = self.client.post(
            f"/projects/{self.project}/assets/upload",
            json={
                "owner": "default",
                "document_path": str(self.root / "notes/guide.md"),
                "filename": "../evil/shot.png",
                "content_base64": payload,
            },
        )
        self.assertEqual(second.status_code, 200, second.text)
        data2 = second.json()
        self.assertEqual(data2["timestamp"], data1["timestamp"])
        self.assertEqual(data2["filename"], "shot-01.png")
        self.assertEqual(data2["relativePath"], f".assets/{data1['timestamp']}/shot-01.png")

    def test_upload_asset_handles_timestamp_dir_collision(self):
        import base64

        self.write("notes/doc.md", "# Doc\n")
        stamp = api._document_birthtime_stamp(self.root / "notes/doc.md")
        blocker = self.root / "notes/.assets" / stamp
        blocker.parent.mkdir(parents=True, exist_ok=True)
        blocker.write_text("file-blocking-dir")

        response = self.client.post(
            f"/projects/{self.project}/assets/upload",
            json={
                "owner": "default",
                "document_path": str(self.root / "notes/doc.md"),
                "filename": "report.pdf",
                "content_base64": base64.b64encode(b"%PDF-1.4").decode(),
            },
        )
        self.assertEqual(response.status_code, 200, response.text)
        data = response.json()
        self.assertFalse(data["isImage"])
        self.assertTrue(data["relativePath"].startswith(f".assets/{stamp}-01/report.pdf"))

    def test_upload_asset_rejects_outside_project(self):
        import base64

        outside_doc = self.base / "outside.md"
        outside_doc.write_text("hi")
        response = self.client.post(
            f"/projects/{self.project}/assets/upload",
            json={
                "owner": "default",
                "document_path": str(outside_doc),
                "filename": "a.png",
                "content_base64": base64.b64encode(b"123").decode(),
            },
        )
        self.assertEqual(response.status_code, 403)


class ScanLimitTest(unittest.TestCase):
    def test_a_large_project_still_returns_the_database_folder_and_the_notes(self):
        from unittest.mock import patch

        with tempfile.TemporaryDirectory() as temp:
            root = Path(os.path.realpath(temp))
            for name in ["a-build/1.js", "a-build/2.js", "a-build/3.js", "b/other.md", "z/db/data.dbase",
                         "z/db/record.md", "z/db/cover.png"]:
                (root / name).parent.mkdir(parents=True, exist_ok=True)
                (root / name).write_text("x", encoding="utf-8")
            with patch.object(api, "MAX_SCAN_FILES", 4):
                result = api.scan_vault(root, root / "z/db")
            # Notes first, then the database folder's other files; walk order is kept.
            self.assertEqual([file["path"] for file in result["files"]],
                             ["b/other.md", "z/db/cover.png", "z/db/data.dbase", "z/db/record.md"])
            self.assertTrue(result["truncated"])


class ScanFromIndexTest(unittest.TestCase):
    def test_unchanged_notes_come_from_the_index_and_a_query_writes_nothing(self):
        from unittest.mock import patch

        with tempfile.TemporaryDirectory() as temp:
            root = Path(os.path.realpath(temp))
            note = root / "a.md"
            note.write_bytes("---\n状态: 进行中\n---\n看 [b](b.md) ![c.png](c.png) [[忽略]] ![[旧.png]] #标签\n".encode())
            before = api.scan_vault(root)["files"][0]
            self.assertEqual((before["frontmatter"], before["tags"]), ("状态: 进行中", ["#标签"]))
            self.assertEqual(before["links"], [{"link": "b.md", "display": "b"}])
            self.assertEqual(before["embeds"], [{"link": "c.png", "display": "c.png"}])
            self.assertFalse((root / ".files.jsonl").exists())
            self.assertNotIn("_id", note.read_text(encoding="utf-8"))

            api.store.index.scan_folder(root, stamp=False)  # what the watcher saves
            with patch.object(api.links, "view_fields", side_effect=AssertionError("read again")):
                self.assertEqual(api.scan_vault(root)["files"][0], before)
            note.write_bytes("---\n状态: 已完成\n---\n".encode())
            self.assertEqual(api.scan_vault(root)["files"][0]["frontmatter"], "状态: 已完成")

    def test_scan_returns_empty_folders_and_dbase_ids(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(os.path.realpath(temp))
            (root / "empty_dir" / "nested").mkdir(parents=True)
            db = root / "tasks.dbase"
            db.write_text("_id: 01MA13XP06S9EC5N\nschema:\n  version: 1\n  properties: []\nviews: []\n", encoding="utf-8")
            result = api.scan_vault(root)
            self.assertIn("empty_dir", result["folders"])
            self.assertIn("empty_dir/nested", result["folders"])
            db_item = next(item for item in result["files"] if item["path"] == "tasks.dbase")
            self.assertEqual(db_item["id"], "01MA13XP06S9EC5N")

    def test_scan_reuses_stat_results_from_scan_folder(self):
        from unittest.mock import patch

        with tempfile.TemporaryDirectory() as temp:
            root = Path(os.path.realpath(temp))
            (root / "a.md").write_text("---\n标题: 测试\n---\n正文\n", encoding="utf-8")
            (root / "b.bin").write_bytes(b"12345")
            with patch.object(Path, "stat", side_effect=AssertionError("duplicate Path.stat()")):
                result = api.scan_vault(root)
            self.assertEqual(sorted(item["path"] for item in result["files"]), ["a.md", "b.bin"])
            self.assertEqual(next(item["size"] for item in result["files"] if item["path"] == "b.bin"), 5)


class ScopedScanTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.base = Path(os.path.realpath(self.temp.name))
        self.root = self.base / "project"
        self.root.mkdir()
        with projects_db.connect_closing(Path(HOME) / "projects.db") as conn:
            self.project = projects_db.create_project(
                conn,
                name=f"sc-{self.base.name}",
                folders=[str(self.root)],
                primary_path=str(self.root),
            )
        app = FastAPI()
        app.include_router(api.router)
        self.client = TestClient(app)

    def tearDown(self):
        api.service.stop_all()
        self.temp.cleanup()

    def write(self, rel, text="x\n"):
        path = self.root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return path

    def test_vault_root_ignores_obsidian_directory(self):
        self.write("nested/.obsidian/app.json", "{}")
        db = self.write("nested/sub/a.dbase", "schema:\n  version: 1\n  properties: []\n")
        self.assertEqual(api.vault_root(db, [self.root]), self.root)

    def test_scoped_scan_includes_relation_folder_regex_glob_and_known_signature(self):
        self.write("unrelated/huge.md", "---\n标题: 忽略\n---\n")
        self.write("05 班级管理/一班/课程表/周一.md", "---\n课程: 数学\n---\n")
        self.write("06 学生管理/小明/课程表/周二.md", "---\n课程: 英语\n---\n")
        self.write("06 学生管理/小明/其它/skip.md", "skip\n")
        self.write("07 老师/王老师.md", "---\n姓名: 王老师\n---\n")
        db = self.write(
            "00 总课表.dbase",
            """_id: 01DBTOTAL0000001
schema:
  version: 1
  sources:
    - "re:(^|/)(05 班级管理|06 学生管理)/[^/]+/课程表"
  properties:
    - name: 老师
      type: relation
      folder: 07 老师
""",
        )
        # Pre-populate scope cache via reconcile_index so regex resolves from scope.folders.
        scope = api.service.scope_for([self.root], deny=api.is_sensitive)
        scope.reconcile_index(auto=False, stamp=False)

        resp = self.client.post(
            f"/projects/{self.project}/scan",
            json={"owner": "default", "path": str(db)},
        )
        self.assertEqual(resp.status_code, 200, resp.text)
        data = resp.json()
        self.assertEqual(data["mode"], "scoped")
        paths = {item["path"] for item in data["files"]}
        self.assertIn("00 总课表.dbase", paths)
        self.assertIn("05 班级管理/一班/课程表/周一.md", paths)
        self.assertIn("06 学生管理/小明/课程表/周二.md", paths)
        self.assertIn("07 老师/王老师.md", paths)
        self.assertNotIn("unrelated/huge.md", paths)
        self.assertNotIn("06 学生管理/小明/其它/skip.md", paths)

        unchanged = self.client.post(
            f"/projects/{self.project}/scan",
            json={"owner": "default", "path": str(db), "knownSignature": data["signature"]},
        )
        self.assertEqual(unchanged.status_code, 200, unchanged.text)
        self.assertEqual(
            unchanged.json(),
            {"unchanged": True, "signature": data["signature"], "root": str(self.root), "mode": "scoped"},
        )

    def test_scoped_scan_handles_live_refs_cycles_default_folder_and_malformed_yaml(self):
        self.write("库A/r1.md", "---\n标题: A\n---\n")
        self.write("库B/r2.md", "---\n标题: B\n---\n")
        db_a = self.write(
            "库A.dbase",
            "_id: 01DBA00000000001\nschema:\n  sources:\n    - ./库B.dbase\n    - ./库A\n",
        )
        self.write(
            "库B.dbase",
            "_id: 01DBB00000000001\nschema:\n  sources:\n    - ./库A.dbase\n    - ./库B\n",
        )
        res = api.scan_dbase_scoped(self.root, db_a)
        paths = {item["path"] for item in res["files"]}
        self.assertTrue({"库A.dbase", "库B.dbase", "库A/r1.md", "库B/r2.md"}.issubset(paths))

        # Default same-stem folder on malformed YAML never crashes.
        self.write("坏库/note.md", "---\n标题: OK\n---\n")
        bad_db = self.write("坏库.dbase", "schema: [unclosed\n")
        bad_res = api.scan_dbase_scoped(self.root, bad_db)
        bad_paths = {item["path"] for item in bad_res["files"]}
        self.assertIn("坏库.dbase", bad_paths)
        self.assertIn("坏库/note.md", bad_paths)

        # Default folder filter expression maps to <parent>/<stem>.
        self.write("课程/c1.md", "---\n名: C1\n---\n")
        expr_db = self.write(
            "课程.dbase",
            'filters:\n  and:\n    - \'file.folder == (if(this.file.folder == "/", this.file.basename, this.file.folder + "/" + this.file.basename))\'\n',
        )
        expr_res = api.scan_dbase_scoped(self.root, expr_db)
        self.assertIn("课程/c1.md", {item["path"] for item in expr_res["files"]})


class BotMetricsAndHealthTest(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(api.router)
        self.client = TestClient(app)

    def test_health_reports_plugin_identity(self):
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"ok": True, "plugin": "daydayos", "version": "0.4.0"})

    def test_bot_metrics_aggregates_profiles_and_isolates_metric_errors(self):
        from types import SimpleNamespace
        from unittest.mock import patch

        fake_profiles = [
            SimpleNamespace(name="default", path="/tmp/default", model="m1", provider="p1", skill_count=12),
            SimpleNamespace(name="designer", path="/tmp/designer", model="m2", provider="p2", skill_count=0),
        ]
        with patch("hermes_cli.profiles.list_profiles", return_value=fake_profiles), \
             patch.object(api, "_read_profile_cron_counts", side_effect=[{"total": 4, "running": 2}, RuntimeError("cron down")]), \
             patch.object(api, "_read_profile_mcp_counts", side_effect=[{"installed": 3, "enabled": 2}, {"installed": 0, "enabled": 0}]), \
             patch.object(api, "_read_profile_project_count", side_effect=[3, 0]):
            response = self.client.get("/bot-metrics?profiles=default,designer")

        self.assertEqual(response.status_code, 200)
        data = response.json()["profiles"]
        self.assertEqual(data["default"], {
            "model": {"model": "m1", "provider": "p1"},
            "skills": 12,
            "cron": {"total": 4, "running": 2},
            "mcp": {"installed": 3, "enabled": 2},
            "projects": 3,
        })
        self.assertEqual(data["designer"]["skills"], 0)
        self.assertIsNone(data["designer"]["cron"])
        self.assertIn("cron down", data["designer"]["cronError"])
        self.assertEqual(data["designer"]["mcp"], {"installed": 0, "enabled": 0})
        self.assertEqual(data["designer"]["projects"], 0)

    def test_cron_jobs_filters_by_exact_and_prefix_workdir_and_deduplicates(self):
        from types import SimpleNamespace
        from unittest.mock import patch

        with tempfile.TemporaryDirectory() as tmp:
            project_root = Path(tmp) / "alpha"
            sub_dir = project_root / "docs"
            other_root = Path(tmp) / "alpha-other"
            project_root.mkdir()
            sub_dir.mkdir()
            other_root.mkdir()

            default_jobs = [
                {"id": "j1", "name": "root", "workdir": str(project_root) + "/", "is_default_profile": True},
                {"id": "j2", "name": "sub", "workdir": str(sub_dir)},
                {"id": "j3", "name": "sibling", "workdir": str(other_root)},
                {"id": "j4", "name": "none", "workdir": None},
            ]
            designer_jobs = [
                {"id": "j1", "name": "dup", "workdir": str(project_root), "is_default_profile": False},
                {"id": "j5", "name": "designer-sub", "workdir": str(sub_dir)},
            ]
            fake_profiles = [
                SimpleNamespace(name="default"),
                SimpleNamespace(name="designer"),
            ]

            def fake_call(profile_name, fn_name, include_disabled):
                self.assertEqual(fn_name, "list_jobs")
                return default_jobs if profile_name == "default" else designer_jobs

            with patch("hermes_cli.profiles.list_profiles", return_value=fake_profiles), \
                 patch("hermes_cli.web_server_cron._call_cron_for_profile", side_effect=fake_call):
                exact = self.client.get(f"/cron/jobs?workdir={project_root}")
                self.assertEqual(exact.status_code, 200)
                self.assertEqual([j["id"] for j in exact.json()], ["j1"])
                self.assertEqual(exact.json()[0]["name"], "root")

                prefix = self.client.get(f"/cron/jobs?workdir={project_root}&match=prefix")
                self.assertEqual(prefix.status_code, 200)
                self.assertEqual([j["id"] for j in prefix.json()], ["j1", "j2", "j5"])

                scoped = self.client.get(f"/cron/jobs?profiles=designer&workdir={sub_dir}")
                self.assertEqual(scoped.status_code, 200)
                self.assertEqual([j["id"] for j in scoped.json()], ["j5"])

                bad = self.client.get(f"/cron/jobs?workdir={project_root}&match=invalid")
                self.assertEqual(bad.status_code, 400)


if __name__ == "__main__":
    unittest.main()
