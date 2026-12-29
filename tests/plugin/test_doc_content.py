"""Tests for structured Markdown content operations (Phase 3): read / patch / set-prop / CLI / HTTP API."""

import importlib.util
import io
import json
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

ROOT_PLUGIN = Path(__file__).parents[2] / "plugin/dashboard"
if str(ROOT_PLUGIN) not in sys.path:
    sys.path.insert(0, str(ROOT_PLUGIN))

os.environ.setdefault("DAYDAYOS_BACKGROUND", "off")  # commands here must not start real background work
from doc_store import cli, content, frontmatter, index, journal  # noqa: E402
from doc_store.errors import DocStoreError  # noqa: E402
from doc_store.scope import Scope  # noqa: E402


class DocContentTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(os.path.realpath(self.temp.name))
        self.home_patch = patch.dict(os.environ, {"DAYDAYOS_HOME": str(self.root.parent / f"home-{self.root.name}")})
        self.home_patch.start()
        self.quiet = index.QUIET_SECONDS
        index.QUIET_SECONDS = 0
        self.scope = Scope([self.root], stamp=True)

    def tearDown(self):
        index.QUIET_SECONDS = self.quiet
        self.home_patch.stop()
        self.temp.cleanup()

    def write(self, rel: str, text: str) -> Path:
        target = self.root / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(text.encode("utf-8"))
        return target

    def test_read_returns_version_props_and_sections_skipping_code_fences(self):
        doc = self.write(
            "计划.md",
            "---\nstatus: 进行中\ntags:\n  - 核心\n---\n# 概览\n\n```markdown\n# 假标题\n```\n\n## 目标\n完成阶段三。\n\n## 风险\n无。\n",
        )
        self.scope.refresh()
        doc_id = frontmatter.get_id(doc.read_text(encoding="utf-8"))
        self.assertTrue(doc_id)

        data = content.read_doc(self.scope, doc_id=doc_id)
        self.assertEqual(data["id"], doc_id)
        self.assertEqual(data["frontmatter"]["status"], "进行中")
        self.assertEqual(data["frontmatter"]["tags"], ["核心"])
        self.assertEqual([s["heading"] for s in data["sections"]], ["概览", "目标", "风险"])
        self.assertEqual(len(data["version"]), 16)

    def test_patch_checks_version_replaces_section_and_logs_journal(self):
        doc = self.write("方案.md", "---\nstatus: 草稿\n---\n# 方案\n\n## 步骤\n旧步骤。\n\n## 结尾\n保留这里。\n")
        self.scope.refresh()
        doc_id = frontmatter.get_id(doc.read_text(encoding="utf-8"))
        initial = content.read_doc(self.scope, doc_id=doc_id)

        # 错误版本拒绝写入
        with self.assertRaises(DocStoreError) as ctx:
            content.patch_doc(self.scope, doc_id=doc_id, expected_version="deadbeef00000000", ops=[{"op": "append", "text": "x"}])
        self.assertEqual(ctx.exception.status, 409)

        # 按 _id 修改章节与属性，并追加一行；改名后仍可用 _id 定位
        renamed = self.root / "新方案.md"
        doc.rename(renamed)
        self.scope.refresh()

        res = content.patch_doc(
            self.scope,
            doc_id=doc_id,
            expected_version=initial["version"],
            ops=[
                {"op": "replace_section", "heading": "步骤", "replacement": "新步骤 A。\n新步骤 B。"},
                {"op": "set_prop", "key": "status", "value": "已确认"},
                {"op": "append", "text": "补充说明。"},
            ],
            actor="agent:assistant",
        )
        self.assertTrue(res["changed"])
        self.assertEqual(res["path"], str(renamed))
        updated = content.read_doc(self.scope, doc_id=doc_id)
        self.assertEqual(updated["frontmatter"]["status"], "已确认")
        self.assertIn("新步骤 A。\n新步骤 B。", updated["body"])
        self.assertIn("保留这里。", updated["body"])
        self.assertIn("补充说明。", updated["body"])
        self.assertEqual(updated["id"], doc_id)

        logs = journal.read(self.root, 5)
        self.assertEqual(logs[0]["操作"], "文档补丁")
        self.assertEqual(logs[0]["操作者"], "agent:assistant")

    def test_patch_refuses_ambiguous_target_and_id_mutation(self):
        doc = self.write("重复.md", "正文里有两个foo，还有foo。\n")
        self.scope.refresh()
        doc_id = frontmatter.get_id(doc.read_text(encoding="utf-8"))

        with self.assertRaises(DocStoreError) as ctx:
            content.patch_doc(self.scope, doc_id=doc_id, ops=[{"op": "replace_text", "target": "foo", "replacement": "bar"}])
        self.assertEqual(ctx.exception.status, 409)

        with self.assertRaises(DocStoreError) as id_ctx:
            content.set_prop(self.scope, doc_id=doc_id, key="_id", value="01NEWID000000000")
        self.assertEqual(id_ctx.exception.status, 403)

        # delete_prop 也拒绝删 _id
        with self.assertRaises(DocStoreError) as del_ctx:
            content.set_prop(self.scope, doc_id=doc_id, key="_id", delete=True)
        self.assertEqual(del_ctx.exception.status, 403)

        # 显式 all=True 允许全部替换
        res = content.patch_doc(self.scope, doc_id=doc_id, ops=[{"op": "replace_text", "target": "foo", "replacement": "bar", "all": True}])
        self.assertEqual(res["applied"][0]["matches"], 2)
        self.assertIn("bar，还有bar", doc.read_text(encoding="utf-8"))

    def test_preserves_crlf_and_bom_and_sets_or_deletes_props_without_touching_body(self):
        original = "\ufeff---\r\n# 保留注释\r\nowner: 陈斌\r\n---\r\n# 标题\r\n正文第一行\r\n"
        doc = self.write("换行.md", original)
        self.scope.refresh()
        doc_id = frontmatter.get_id(doc.read_text(encoding="utf-8"))

        content.set_prop(self.scope, doc_id=doc_id, key="priority", value="high")
        raw = doc.read_bytes().decode("utf-8")
        self.assertTrue(raw.startswith("\ufeff"))
        self.assertIn("\r\n", raw)
        self.assertIn("priority: high", raw)
        self.assertTrue(raw.endswith("# 标题\r\n正文第一行\r\n"))

        content.set_prop(self.scope, doc_id=doc_id, key="priority", delete=True)
        after_delete = doc.read_bytes().decode("utf-8")
        self.assertNotIn("priority:", after_delete)
        self.assertTrue(after_delete.endswith("# 标题\r\n正文第一行\r\n"))

    def test_cli_read_patch_and_set_prop_round_trip(self):
        doc = self.write("cli.md", "# CLI 文档\n\n## 小节\n内容一\n")
        self.scope.refresh()
        doc_id = frontmatter.get_id(doc.read_text(encoding="utf-8"))

        buf = io.StringIO()
        with redirect_stdout(buf):
            code = cli.run(["--root", str(self.root), "read", "--id", doc_id])
        self.assertEqual(code, 0)
        read_data = json.loads(buf.getvalue())

        buf = io.StringIO()
        with redirect_stdout(buf):
            code = cli.run([
                "--root", str(self.root), "patch", "--id", doc_id,
                "--expected-version", read_data["version"],
                "--section", "小节", "--replacement", "内容二",
            ])
        self.assertEqual(code, 0)
        patch_data = json.loads(buf.getvalue())
        self.assertTrue(patch_data["changed"])

        buf = io.StringIO()
        with redirect_stdout(buf):
            code = cli.run(["--root", str(self.root), "set-prop", "--id", doc_id, "reviewed", "true"])
        self.assertEqual(code, 0)
        self.assertEqual(content.read_doc(self.scope, doc_id=doc_id)["frontmatter"]["reviewed"], True)
        self.assertIn("内容二", doc.read_text(encoding="utf-8"))

    def test_plugin_api_content_routes(self):
        from fastapi import FastAPI
        from fastapi.testclient import TestClient

        home = os.environ.get("DAYDAYOS_TEST_HOME") or tempfile.mkdtemp(prefix="lite-content-home-")
        os.environ["DAYDAYOS_TEST_HOME"] = os.environ["HERMES_HOME"] = home
        from hermes_cli import projects_db

        spec = importlib.util.spec_from_file_location("lite_plugin_content_api", ROOT_PLUGIN / "plugin_api.py")
        api = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = api
        spec.loader.exec_module(api)
        prev_quiet = api.store.index.QUIET_SECONDS
        api.store.index.QUIET_SECONDS = 0
        try:
            with projects_db.connect_closing(Path(home) / "projects.db") as conn:
                project_id = projects_db.create_project(conn, name=f"c-{self.root.name}", folders=[str(self.root)], primary_path=str(self.root))

            app = FastAPI()
            app.include_router(api.router)
            client = TestClient(app)

            doc = self.write("接口.md", "# 接口\n\n原文\n")
            client.post(f"/projects/{project_id}/docs/status", json={"owner": "default"})
            self.assertIsNone(frontmatter.get_id(doc.read_text(encoding="utf-8")))
            api.store.tasks.run(self.root, stamp=True)
            api.service.scope_for([self.root], deny=api.is_sensitive).load_from_cache()
            doc_id = frontmatter.get_id(doc.read_text(encoding="utf-8"))
            self.assertTrue(doc_id)

            read_resp = client.post(f"/projects/{project_id}/docs/content/read", json={"owner": "default", "id": doc_id})
            self.assertEqual(read_resp.status_code, 200, read_resp.text)
            version = read_resp.json()["version"]

            patch_resp = client.post(
                f"/projects/{project_id}/docs/content/patch",
                json={
                    "owner": "default",
                    "id": doc_id,
                    "expectedVersion": version,
                    "ops": [{"op": "replace_text", "target": "原文", "replacement": "新文"}],
                    "actor": "agent:tester",
                },
            )
            self.assertEqual(patch_resp.status_code, 200, patch_resp.text)
            self.assertTrue(patch_resp.json()["changed"])

            prop_resp = client.post(
                f"/projects/{project_id}/docs/content/set-prop",
                json={"owner": "default", "id": doc_id, "key": "done", "value": True},
            )
            self.assertEqual(prop_resp.status_code, 200, prop_resp.text)
            self.assertIn("新文", doc.read_text(encoding="utf-8"))
            self.assertEqual(content.read_doc(self.scope, doc_id=doc_id)["frontmatter"]["done"], True)

            # 旧版本号必须返回 409
            conflict_resp = client.post(
                f"/projects/{project_id}/docs/content/patch",
                json={"owner": "default", "id": doc_id, "expectedVersion": version, "ops": [{"op": "append", "text": "x"}]},
            )
            self.assertEqual(conflict_resp.status_code, 409)
        finally:
            api.store.index.QUIET_SECONDS = prev_quiet
            api.service.stop_all()
