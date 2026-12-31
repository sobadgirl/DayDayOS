"""Plugin entry registration tests. Run with the Hermes Python: ``npm run test:plugin``."""

import importlib.util
import os
import sys
import tempfile
import unittest
from pathlib import Path

HOME = os.environ.get("DAYDAYOS_TEST_HOME") or tempfile.mkdtemp(prefix="lite-plugin-home-")
os.environ["DAYDAYOS_TEST_HOME"] = os.environ["HERMES_HOME"] = HOME

from hermes_cli.plugins import PluginContext, PluginManager, PluginManifest  # noqa: E402

PLUGIN_DIR = Path(__file__).parents[2] / "plugin"
SPEC = importlib.util.spec_from_file_location("daydayos_plugin_entry", PLUGIN_DIR / "__init__.py")
plugin_entry = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = plugin_entry
SPEC.loader.exec_module(plugin_entry)


class PluginEntryTest(unittest.TestCase):
    def test_webapp_opens_daydayos_without_guessing_browser_login_methods(self):
        from contextlib import redirect_stdout
        from io import StringIO
        from types import SimpleNamespace
        from unittest.mock import patch

        settings = SimpleNamespace(enabled=True, bind=("127.0.0.1", 49191), public_url=None)
        output = StringIO()
        with patch("gateway.webapp_listener.webapp_settings", return_value=settings), \
                patch.object(plugin_entry, "_status", return_value=200), \
                patch.object(plugin_entry.urllib.request, "urlopen") as probe, \
                patch.object(plugin_entry.webbrowser, "open") as launch, redirect_stdout(output):
            plugin_entry._webapp(SimpleNamespace(no_open=False))
        launch.assert_called_once_with("http://127.0.0.1:49191" + plugin_entry.WEB_PATH)
        probe.assert_not_called()
        self.assertNotIn("密码", output.getvalue())

    def test_register_exposes_cli_skills_and_prompt_section(self):
        manager = PluginManager()
        manifest = PluginManifest(
            name="daydayos",
            version="0.3.3",
            description="DayDayOS plugin",
            author="DayDayOS",
            path=str(PLUGIN_DIR),
        )
        ctx = PluginContext(manifest, manager)
        plugin_entry.register(ctx)

        self.assertIn("daydayos", manager._cli_commands)

        self.assertEqual(manager.list_plugin_skills("daydayos"), ["daydayos"])

        metadata = {item["name"]: item for item in manager.list_plugin_skill_metadata()}
        self.assertIn("daydayos:daydayos", metadata)
        self.assertTrue(metadata["daydayos:daydayos"]["description"].strip())

        skill_path = manager.find_plugin_skill("daydayos:daydayos")
        self.assertIsNotNone(skill_path)
        self.assertTrue(skill_path.is_file())

        expected_refs = [
            "user-guide.md",
            "doc-store.md",
            "dbase.md",
            "editors.md",
            "profile-tags.md",
            "project-meta.md",
        ]
        for ref in expected_refs:
            self.assertTrue((skill_path.parent / "references" / ref).is_file(), f"missing reference: {ref}")

        section = manager._system_prompt_sections.get("daydayos-context")
        self.assertIsNotNone(section)
        self.assertIn("daydayos:daydayos", section.content)

    def test_app_path_supports_mac_win_linux(self):
        from unittest.mock import patch

        work = Path("/tmp/daydayos-work")
        with patch.object(plugin_entry.platform, "machine", return_value="arm64"):
            with patch.object(plugin_entry.sys, "platform", "darwin"):
                self.assertEqual(plugin_entry._app_path(work), work / "desktop/release/mac-arm64/DayDayOS.app")
            with patch.object(plugin_entry.sys, "platform", "win32"):
                self.assertEqual(plugin_entry._app_path(work), work / "desktop/release/win-arm64-unpacked/DayDayOS.exe")
            with patch.object(plugin_entry.sys, "platform", "linux"):
                self.assertEqual(plugin_entry._app_path(work), work / "desktop/release/linux-arm64-unpacked/daydayos")

    def test_seed_profile_daydayos_is_one_time(self):
        import shutil
        import yaml

        api_spec = importlib.util.spec_from_file_location("daydayos_plugin_api_seed_test", PLUGIN_DIR / "dashboard/plugin_api.py")
        api_mod = importlib.util.module_from_spec(api_spec)
        sys.modules[api_spec.name] = api_mod
        api_spec.loader.exec_module(api_mod)

        # `default` is never seeded by per-profile seeding.
        default_result = api_mod.seed_profile_daydayos("default")
        self.assertFalse(default_result["seeded"])
        self.assertTrue(default_result["skipped"])

        # Seed a brand-new named profile once.
        profile_name = "seed-test-bot"
        profile_dir = Path(HOME) / "profiles" / profile_name
        profile_dir.mkdir(parents=True, exist_ok=True)
        target = profile_dir / "plugins" / "daydayos"
        shutil.rmtree(target, ignore_errors=True)
        (profile_dir / "config.yaml").write_text("{}\n", encoding="utf-8")

        first = api_mod.seed_profile_daydayos(profile_name)
        self.assertTrue(first["seeded"])
        self.assertTrue((target / "plugin.yaml").is_file())
        cfg = yaml.safe_load((profile_dir / "config.yaml").read_text(encoding="utf-8"))
        self.assertIn("daydayos", cfg["plugins"]["enabled"])
        self.assertTrue(cfg["plugins"]["entries"]["daydayos"]["settings"]["seeded"])

        # Simulate user intentionally removing plugin + disabling it in config.yaml, while keeping seeded=true
        shutil.rmtree(target)
        (profile_dir / "config.yaml").write_text(
            "plugins:\n  enabled: []\n  entries:\n    daydayos:\n      settings:\n        seeded: true\n",
            encoding="utf-8",
        )

        second = api_mod.seed_profile_daydayos(profile_name)
        self.assertFalse(second["seeded"])
        self.assertTrue(second["skipped"])
        self.assertFalse(target.exists())
        cfg2 = yaml.safe_load((profile_dir / "config.yaml").read_text(encoding="utf-8"))
        self.assertEqual(cfg2["plugins"]["enabled"], [])

    def test_seed_profile_never_overwrites_existing_plugin_or_disabled_config(self):
        api_spec = importlib.util.spec_from_file_location("daydayos_plugin_api_sync_test", PLUGIN_DIR / "dashboard/plugin_api.py")
        api_mod = importlib.util.module_from_spec(api_spec)
        sys.modules[api_spec.name] = api_mod
        api_spec.loader.exec_module(api_mod)

        existing_dir = Path(HOME) / "profiles" / "existing-bot"
        plugin_dir = existing_dir / "plugins" / "daydayos"
        plugin_dir.mkdir(parents=True, exist_ok=True)
        marker = plugin_dir / "marker.txt"
        marker.write_text("keep-me", encoding="utf-8")
        (existing_dir / "config.yaml").write_text("", encoding="utf-8")

        res_existing = api_mod.seed_profile_daydayos("existing-bot")
        self.assertFalse(res_existing["seeded"])
        self.assertTrue(res_existing["skipped"])
        self.assertEqual(marker.read_text(encoding="utf-8"), "keep-me")

        disabled_dir = Path(HOME) / "profiles" / "disabled-bot"
        disabled_dir.mkdir(parents=True, exist_ok=True)
        (disabled_dir / "config.yaml").write_text("plugins:\n  disabled:\n    - daydayos\n", encoding="utf-8")
        res_disabled = api_mod.seed_profile_daydayos("disabled-bot")
        self.assertFalse(res_disabled["seeded"])
        self.assertTrue(res_disabled["skipped"])
        self.assertFalse((disabled_dir / "plugins" / "daydayos").exists())
