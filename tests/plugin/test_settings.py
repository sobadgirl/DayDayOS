"""Tests for layered index/vector settings (defaults <- .daydayos/config.yaml <- ~/.daydayos/db/<id>/settings.json)."""

from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "plugin" / "dashboard"))

from doc_store import settings  # noqa: E402


class DocSettingsTest(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self._old_home = os.environ.get("DAYDAYOS_HOME")
        os.environ["DAYDAYOS_HOME"] = os.path.join(self._tmp.name, "home")
        self.root = Path(self._tmp.name) / "proj"
        self.root.mkdir()

    def tearDown(self) -> None:
        if self._old_home is None:
            os.environ.pop("DAYDAYOS_HOME", None)
        else:
            os.environ["DAYDAYOS_HOME"] = self._old_home
        self._tmp.cleanup()

    def test_defaults_have_unlimited_pdf_and_media_limits(self) -> None:
        data = settings.load_settings(self.root)
        self.assertNotIn("maxDocMB", data["effective"]["index"])
        vec = data["effective"]["vector"]
        self.assertTrue(vec["autoRun"])
        self.assertNotIn("video", vec["types"])
        self.assertIsNone(vec["maxPdfPages"])
        self.assertEqual(vec["maxVideoMinutes"], 30)
        self.assertEqual(vec["maxVideoMB"], 500)
        self.assertEqual(vec["maxAudioMinutes"], 60)
        self.assertEqual(vec["maxAudioMB"], 50)
        self.assertEqual(vec["minImagePx"], 128)
        self.assertFalse(data["hasLocalOverride"]["vector"])
        self.assertIn("node_modules", data["builtinExcludes"]["dirs"])
        self.assertIn("package-lock.json", data["builtinExcludes"]["files"])
        self.assertIn(".tmp", data["builtinExcludes"]["suffixes"])

    def test_builtin_exclusions(self) -> None:
        from doc_store import rules
        self.assertTrue(rules.skipped_dir("Pods"))
        self.assertTrue(rules.skipped_dir("DerivedData"))
        self.assertTrue(rules.skipped_dir("__MACOSX"))
        self.assertTrue(rules.skipped_dir("pytest_cache"))
        self.assertFalse(rules.skipped_dir("我的资料"))
        self.assertTrue(rules.skipped_file("Thumbs.db"))
        self.assertTrue(rules.skipped_file("package-lock.json"))
        self.assertTrue(rules.skipped_file("draft.swp"))
        self.assertTrue(rules.skipped_file("cache.pyc"))
        self.assertTrue(rules.skipped_file("app.js.map"))
        self.assertFalse(rules.skipped_file("方案.md"))
        self.assertTrue(rules.stamp_excluded("SOUL.md"))
        self.assertTrue(rules.stamp_excluded("AGENTS.md"))

    def test_project_init_writes_default_config_yaml(self) -> None:
        from doc_store import local_store
        local_store.project_for(self.root)
        cfg_file = self.root / ".daydayos" / "config.yaml"
        self.assertTrue(cfg_file.is_file())
        loaded = settings.load_settings(self.root)
        self.assertIn("autoRun", loaded["projectDefaults"]["vector"])
        self.assertTrue(loaded["projectDefaults"]["vector"]["autoRun"])
        self.assertNotIn("video", loaded["projectDefaults"]["vector"]["types"])
        self.assertEqual(loaded["projectDefaults"]["vector"]["maxAudioMB"], 50)

    def test_local_overrides_project_defaults_and_reset_restores_project(self) -> None:
        settings.save_settings(
            self.root,
            "vector",
            {"maxVideoMinutes": 45, "types": ["md", "pdf", "video"], "excludeDirs": ["会议录制/"]},
            target="project",
        )
        cfg_file = self.root / ".daydayos" / "config.yaml"
        self.assertTrue(cfg_file.is_file())
        text = cfg_file.read_text(encoding="utf-8")
        self.assertIn("id:", text)
        self.assertIn("maxVideoMinutes: 45", text)

        after_local = settings.save_settings(
            self.root,
            "vector",
            {"maxVideoMinutes": 10, "videoWindowSec": 60, "sortWithin": "size_asc"},
            target="local",
        )
        self.assertTrue(after_local["hasLocalOverride"]["vector"])
        self.assertEqual(after_local["effective"]["vector"]["maxVideoMinutes"], 10)
        self.assertEqual(after_local["effective"]["vector"]["videoWindowSec"], 60)
        self.assertEqual(after_local["effective"]["vector"]["sortWithin"], "size_asc")
        # Project config stays intact.
        self.assertIn("maxVideoMinutes: 45", cfg_file.read_text(encoding="utf-8"))

        after_reset = settings.reset_local(self.root, "vector")
        self.assertFalse(after_reset["hasLocalOverride"]["vector"])
        self.assertEqual(after_reset["effective"]["vector"]["maxVideoMinutes"], 45)
        self.assertEqual(after_reset["effective"]["vector"]["videoWindowSec"], 30)

    def test_exclusions_and_type_predicates(self) -> None:
        self.assertTrue(settings.is_excluded_rel("会议录制/2026/a.mp4", ["会议录制"]))
        self.assertFalse(settings.is_excluded_rel("会议录制备份/a.mp4", ["会议录制"]))
        vec_cfg = {"types": ["md", "pdf"]}
        self.assertTrue(settings.vector_type_enabled("notes/a.md", vec_cfg))
        self.assertTrue(settings.vector_type_enabled("doc.pdf", vec_cfg))
        self.assertFalse(settings.vector_type_enabled("clip.mp4", vec_cfg))


if __name__ == "__main__":
    unittest.main()
