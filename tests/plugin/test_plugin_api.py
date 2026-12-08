"""Plugin move API. Run with the Hermes Python: ``npm run test:plugin``."""

import importlib.util
import os
import tempfile
import unittest
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

HOME = tempfile.mkdtemp(prefix="lite-plugin-home-")
os.environ["HERMES_HOME"] = HOME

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

    def tearDown(self):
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
        self.assertIn("[纪要](%E5%BD%92%E6%A1%A3/2026/%E7%BA%AA%E8%A6%81.md#决议)", readme)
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
        self.move("b.md", "c (1).md")
        self.assertEqual(self.read("a.md"), "[b](c%20%281%29.md)")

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


class BotMetricsAndHealthTest(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(api.router)
        self.client = TestClient(app)

    def test_health_reports_plugin_identity(self):
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"ok": True, "plugin": "daydayos", "version": "0.1.0"})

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


if __name__ == "__main__":
    unittest.main()
