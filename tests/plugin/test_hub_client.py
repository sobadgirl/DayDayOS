"""Unit tests for plugin/dashboard/hub_client.py (zero Hermes source modification)."""

from __future__ import annotations

import importlib.util
import json
import os
import stat
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

_MODULE_PATH = Path(__file__).resolve().parents[2] / "plugin" / "dashboard" / "hub_client.py"
_SPEC = importlib.util.spec_from_file_location("test_daydayos_hub_client", _MODULE_PATH)
assert _SPEC and _SPEC.loader
hub_client = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(hub_client)


class _MockHubHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args) -> None:  # noqa: A002
        return

    def _send(self, status: int, payload: dict | list) -> None:
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_POST(self) -> None:  # noqa: N802
        length = int(self.headers.get("Content-Length", "0"))
        body = json.loads(self.rfile.read(length).decode("utf-8")) if length else {}
        if self.path == "/api/v1/auth/login":
            self._send(200, {"access_token": "tok_secret_abc", "refresh_token": "ref_secret_xyz", "expires_in": 3600})
            return
        if self.path == "/api/v1/projects/prj_demo/sync-ticket":
            assert self.headers.get("Authorization") == "Bearer tok_secret_abc"
            self._send(200, {
                "ticket": "short.room.ticket",
                "ws_url": "ws://127.0.0.1:8761/ws",
                "hub_id": "hub_1",
                "project_id": "prj_demo",
                "room_id": f"prj_demo:doc:{body.get('doc_id', 'root')}",
                "mode": "write",
                "role": "owner",
                "expires_at": 1999999999,
            })
            return
        self._send(404, {"detail": "not found"})

    def do_GET(self) -> None:  # noqa: N802
        if self.path == "/api/v1/me":
            assert self.headers.get("Authorization") == "Bearer tok_secret_abc"
            self._send(200, {"user_id": "usr_1", "username": "alice", "is_platform_admin": False})
            return
        if self.path == "/api/v1/hubs/mine":
            self._send(200, [{"hub_id": "hub_1", "slug": "team", "display_name": "Team Hub", "coordinate": "@alice/team", "visibility": "private"}])
            return
        if self.path.startswith("/api/v1/hubs/discover"):
            self._send(200, [])
            return
        if self.path == "/api/v1/hubs/hub_1/overview":
            self._send(200, {
                "hub": {"hub_id": "hub_1", "slug": "team", "display_name": "Team Hub", "coordinate": "@alice/team"},
                "identity": {"user_id": "usr_1", "username": "alice"},
                "role": "owner",
                "access_mode": "write",
                "projects": [{"asset_id": "prj_demo", "project_id": "prj_demo", "name": "Spec"}],
                "profiles": [],
                "skills": [],
                "kbs": [],
                "templates": [],
            })
            return
        self._send(404, {"detail": "not found"})


class HubClientTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.hub_home = self.root / "hub-home"
        self.project_root = self.root / "project"
        self.project_root.mkdir()
        (self.project_root / "note.md").write_text("# local data\n", encoding="utf-8")
        self.env_patch = mock.patch.dict(os.environ, {"DAYDAYOS_HUB_HOME": str(self.hub_home)})
        self.env_patch.start()

    def tearDown(self) -> None:
        self.env_patch.stop()
        self.tmp.cleanup()

    def test_binding_yaml_has_zero_secrets_and_roundtrips(self) -> None:
        written = hub_client.write_project_binding(
            self.project_root,
            endpoint="https://hub.example.com/",
            hub_id="hub_1",
            project_id="prj_demo",
            project_name="Shared Spec",
            sync_mode="manual",
        )
        yaml_path = self.project_root / ".daydayos-hub.yaml"
        self.assertTrue(yaml_path.is_file())
        raw = yaml_path.read_text(encoding="utf-8")
        self.assertNotIn("token", raw.lower())
        self.assertNotIn("secret", raw.lower())
        parsed = hub_client.read_project_binding(self.project_root)
        self.assertEqual(parsed, written)
        self.assertEqual(parsed["endpoint"], "https://hub.example.com")
        self.assertEqual(parsed["sync_mode"], "manual")

    def test_login_overview_ticket_logout_and_offline_degradation(self) -> None:
        server = ThreadingHTTPServer(("127.0.0.1", 0), _MockHubHandler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        endpoint = f"http://127.0.0.1:{server.server_address[1]}"
        try:
            session = hub_client.login(endpoint, "alice", "password123")
            self.assertTrue(session["loggedIn"])
            self.assertEqual(session["user"]["username"], "alice")
            # Raw tokens must never appear in the public session response.
            self.assertNotIn("tok_secret_abc", json.dumps(session))
            self.assertNotIn("ref_secret_xyz", json.dumps(session))

            # Credential file is locked down to 0600 on POSIX.
            creds_file = hub_client.providers_path()
            self.assertEqual(stat.S_IMODE(creds_file.stat().st_mode), 0o600)

            hubs = hub_client.list_hubs()
            self.assertFalse(hubs["offline"])
            self.assertEqual(hubs["mine"][0]["hub_id"], "hub_1")

            ov = hub_client.hub_overview("hub_1")
            self.assertEqual(ov["role"], "owner")
            self.assertEqual(ov["projects"][0]["project_id"], "prj_demo")

            hub_client.write_project_binding(
                self.project_root,
                endpoint=endpoint,
                hub_id="hub_1",
                project_id="prj_demo",
                project_name="Spec",
            )
            status = hub_client.project_hub_status(self.project_root)
            self.assertTrue(status["bound"])
            self.assertEqual(status["status"], "ready")

            ticket = hub_client.mint_project_sync_ticket(self.project_root, doc_id="01DOC")
            self.assertEqual(ticket["ticket"], "short.room.ticket")
            self.assertEqual(ticket["mode"], "write")
        finally:
            server.shutdown()
            server.server_close()

        # After server shuts down, listing Hubs degrades cleanly to offline=True.
        offline_hubs = hub_client.list_hubs()
        self.assertTrue(offline_hubs["offline"])

        # Logging out clears stored credentials but NEVER deletes local files or .daydayos-hub.yaml.
        after_logout = hub_client.logout(endpoint)
        self.assertFalse(after_logout["loggedIn"])
        self.assertTrue((self.project_root / "note.md").is_file())
        self.assertTrue((self.project_root / ".daydayos-hub.yaml").is_file())
        self.assertEqual(hub_client.project_hub_status(self.project_root)["status"], "unauthenticated")


if __name__ == "__main__":
    unittest.main()
