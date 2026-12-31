"""Tests for global DayDayOS ``~/.daydayos/config.yaml`` endpoints."""

import importlib.util
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

HOME = os.environ.get("DAYDAYOS_TEST_HOME") or tempfile.mkdtemp(prefix="lite-plugin-home-")
os.environ["DAYDAYOS_TEST_HOME"] = os.environ["HERMES_HOME"] = HOME

SPEC = importlib.util.spec_from_file_location("lite_plugin_api_cfg", Path(__file__).parents[2] / "plugin/dashboard/plugin_api.py")
api = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = api
SPEC.loader.exec_module(api)


class AppConfigApiTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.daydayos_home = Path(self.temp.name) / "daydayos-home"
        self.home_patch = patch.dict(os.environ, {"DAYDAYOS_HOME": str(self.daydayos_home), "DAYDAYOS_BACKGROUND": "off"})
        self.home_patch.start()
        app = FastAPI()
        app.include_router(api.router)
        self.client = TestClient(app)

    def tearDown(self):
        self.home_patch.stop()
        self.temp.cleanup()

    def test_defaults_to_bot_when_config_missing(self):
        res = self.client.get("/app-config")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {"chatMode": "bot"})
        self.assertFalse((self.daydayos_home / "config.yaml").exists())

    def test_put_persists_chat_mode_and_preserves_other_keys(self):
        self.daydayos_home.mkdir(parents=True, exist_ok=True)
        cfg_path = self.daydayos_home / "config.yaml"
        cfg_path.write_text("desktop_pet:\n  enabled: true\n", encoding="utf-8")

        res = self.client.put("/app-config", json={"chatMode": "session"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {"chatMode": "session"})

        saved_text = cfg_path.read_text(encoding="utf-8")
        self.assertIn("chat_mode: session", saved_text)
        self.assertIn("desktop_pet:", saved_text)

        self.assertEqual(self.client.get("/app-config").json(), {"chatMode": "session"})

        res2 = self.client.put("/app-config", json={"chatMode": "bot"})
        self.assertEqual(res2.status_code, 200)
        self.assertEqual(self.client.get("/app-config").json(), {"chatMode": "bot"})

    def test_put_rejects_invalid_chat_mode(self):
        res = self.client.put("/app-config", json={"chatMode": "invalid"})
        self.assertEqual(res.status_code, 400)

    def test_find_primary_bot_chat_returns_hidden_row(self):
        import sqlite3
        profile_dir = Path(self.temp.name) / "hermes-profile"
        profile_dir.mkdir(parents=True, exist_ok=True)
        db_path = profile_dir / "state.db"
        with sqlite3.connect(db_path) as conn:
            conn.execute(
                "CREATE TABLE sessions (id TEXT PRIMARY KEY, title TEXT, cwd TEXT, started_at REAL, ended_at REAL, "
                "last_activity_at REAL, message_count INTEGER, hidden INTEGER, archived INTEGER)"
            )
            conn.execute(
                "INSERT INTO sessions VALUES ('old-1', 'Bot Chat', '/tmp', 10, NULL, 20, 5, 1, 0)"
            )
            conn.execute(
                "INSERT INTO sessions VALUES ('new-hidden', 'Bot Chat', '/tmp', 30, NULL, 100, 274, 1, 0)"
            )
            conn.execute(
                "INSERT INTO sessions VALUES ('arch-1', 'Bot Chat', '/tmp', 40, NULL, 200, 999, 1, 1)"
            )
        with patch.object(api.sessions_api, "_list_profile_homes", return_value=[("default", profile_dir)]):
            res = self.client.get("/primary-bot-chat?profile=default")
        self.assertEqual(res.status_code, 200)
        payload = res.json()
        self.assertEqual(payload["profile"], "default")
        self.assertEqual(payload["session"]["id"], "new-hidden")
        self.assertEqual(payload["session"]["messageCount"], 274)
        self.assertTrue(payload["session"]["hidden"])


if __name__ == "__main__":
    unittest.main()
