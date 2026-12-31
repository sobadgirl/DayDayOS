"""Tests for ``sessions_api.py`` and mounted session/bootstrap routes. Run via ``npm run test:plugin``."""

import importlib.util
import json
import os
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

HOME = os.environ.get("DAYDAYOS_TEST_HOME") or tempfile.mkdtemp(prefix="lite-plugin-home-")
os.environ["DAYDAYOS_TEST_HOME"] = os.environ["HERMES_HOME"] = HOME

from hermes_cli import projects_db  # noqa: E402

SPEC = importlib.util.spec_from_file_location("lite_sessions_plugin_api", Path(__file__).parents[2] / "plugin/dashboard/plugin_api.py")
api = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = api
SPEC.loader.exec_module(api)
sessions_api = api.sessions_api


def _create_state_db(path: Path, *, legacy_schema: bool = False, with_messages: bool = True, with_hosted_rooms: bool = False):
    conn = sqlite3.connect(str(path))
    if legacy_schema:
        conn.execute(
            """CREATE TABLE sessions (
                id TEXT PRIMARY KEY,
                source TEXT,
                title TEXT,
                cwd TEXT,
                started_at REAL,
                ended_at REAL,
                last_activity_at REAL,
                message_count INTEGER,
                archived INTEGER,
                pinned INTEGER,
                git_branch TEXT
            )"""
        )
    else:
        conn.execute(
            """CREATE TABLE sessions (
                id TEXT PRIMARY KEY,
                source TEXT,
                title TEXT,
                cwd TEXT,
                started_at REAL,
                ended_at REAL,
                last_activity_at REAL,
                message_count INTEGER,
                archived INTEGER,
                pinned INTEGER,
                git_branch TEXT,
                hidden INTEGER DEFAULT 0,
                parent_session_id TEXT,
                project_id TEXT,
                last_read_at REAL
            )"""
        )
        conn.execute("CREATE INDEX IF NOT EXISTS idx_sessions_source ON sessions(source)")
    if with_messages:
        conn.execute(
            """CREATE TABLE messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT,
                role TEXT,
                content TEXT
            )"""
        )
    if with_hosted_rooms:
        conn.execute(
            """CREATE TABLE hosted_rooms (
                room_id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                members_json TEXT NOT NULL,
                updated_at REAL,
                disbanded_at REAL
            )"""
        )
    conn.commit()
    return conn


def _create_projects_db(path: Path, *, project_id: str, name: str, folder: str, active: bool = False):
    conn = sqlite3.connect(str(path))
    conn.execute(
        """CREATE TABLE projects (
            id TEXT PRIMARY KEY,
            name TEXT,
            slug TEXT,
            description TEXT,
            icon TEXT,
            color TEXT,
            board_slug TEXT,
            primary_path TEXT,
            archived INTEGER DEFAULT 0,
            created_at REAL
        )"""
    )
    conn.execute(
        """CREATE TABLE project_folders (
            project_id TEXT,
            path TEXT,
            label TEXT,
            is_primary INTEGER DEFAULT 0,
            added_at REAL
        )"""
    )
    conn.execute("CREATE TABLE project_meta (key TEXT PRIMARY KEY, value TEXT)")
    conn.execute(
        "INSERT INTO projects (id, name, slug, primary_path, archived, created_at) VALUES (?, ?, ?, ?, 0, 100.0)",
        (project_id, name, project_id, folder),
    )
    conn.execute(
        "INSERT INTO project_folders (project_id, path, is_primary, added_at) VALUES (?, ?, 1, 100.0)",
        (project_id, folder),
    )
    if active:
        conn.execute("INSERT INTO project_meta (key, value) VALUES ('active_id', ?)", (project_id,))
    conn.commit()
    conn.close()


class SessionsApiTest(unittest.TestCase):
    def setUp(self):
        sessions_api._clear_cache()
        self.temp = tempfile.TemporaryDirectory()
        self.base = Path(os.path.realpath(self.temp.name))
        self.default_home = self.base / "default"
        self.worker_home = self.base / "worker"
        self.default_home.mkdir()
        self.worker_home.mkdir()
        self.project_root = self.base / "proj-a"
        self.project_root.mkdir()
        self.profile_homes = [("default", self.default_home), ("worker", self.worker_home)]

        # Default DB with cron rows, hidden/child rows, project session, unread session.
        c1 = _create_state_db(self.default_home / "state.db", with_hosted_rooms=True)
        c1.executemany(
            "INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [
                ("s-cli-1", "cli", "Main Alpha", str(self.project_root), 10.0, None, 200.0, 3, 0, 1, "main", 0, None, "p1", 150.0),
                ("s-dir-2", "web", "Subfolder Chat", str(self.project_root / "docs"), 20.0, 100.0, 180.0, 2, 0, 0, None, 0, None, None, None),
                ("s-arch", "cli", "Old Archived", str(self.project_root), 5.0, 50.0, 50.0, 4, 1, 0, None, 0, None, "p1", None),
                ("s-hidden", "cli", "Hidden", str(self.project_root), 5.0, None, 300.0, 5, 0, 0, None, 1, None, None, None),
                ("s-child", "cli", "Subagent", str(self.project_root), 5.0, None, 300.0, 5, 0, 0, None, 0, "s-cli-1", None, None),
                ("s-kanban", "kanban", "Kanban Job", str(self.project_root), 5.0, None, 190.0, 2, 0, 0, None, 0, None, "p1", None),
                ("s-cron-1", "cron", "Nightly Cron", str(self.project_root), 5.0, None, 400.0, 1, 0, 0, None, 0, None, None, None),
                ("s-null-src", None, "Null Source", "/other", 30.0, None, 120.0, 1, 0, 0, None, 0, None, None, None),
            ],
        )
        c1.executemany(
            "INSERT INTO messages (session_id, role, content) VALUES (?, ?, ?)",
            [
                ("s-cli-1", "assistant", "skip assistant"),
                ("s-cli-1", "user", "First   user   question   here"),
                ("s-dir-2", "user", "Docs question"),
                ("s-cron-1", "user", "Cron prompt"),
            ],
        )
        c1.execute(
            "INSERT INTO hosted_rooms VALUES (?, ?, ?, ?, ?)",
            ("r-gw", "Gateway Room", json.dumps([{"profile": "default", "display_name": "Default", "member_id": "m1"}]), 500.0, None),
        )
        c1.execute(
            "INSERT INTO hosted_rooms VALUES (?, ?, ?, ?, ?)",
            ("r-disbanded", "Dead Room", "[]", 100.0, 200.0),
        )
        c1.commit()
        c1.close()

        # Worker DB with legacy schema (missing hidden/parent_session_id/project_id/last_read_at).
        c2 = _create_state_db(self.worker_home / "state.db", legacy_schema=True, with_messages=False)
        c2.execute(
            "INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            ("w-1", "cli", "Worker Task", str(self.project_root / "sub"), 15.0, None, 250.0, 5, 0, 0, "dev"),
        )
        c2.commit()
        c2.close()

        # shared-state.db overrides gateway room with newer metadata and adds a standalone room.
        cs = sqlite3.connect(str(self.default_home / "shared-state.db"))
        cs.execute(
            """CREATE TABLE hosted_rooms (
                room_id TEXT PRIMARY KEY, name TEXT NOT NULL, members_json TEXT NOT NULL, updated_at REAL, disbanded_at REAL
            )"""
        )
        cs.execute("CREATE TABLE hosted_room_retired_ids (room_id TEXT PRIMARY KEY, retired_at REAL)")
        cs.execute(
            "INSERT INTO hosted_rooms VALUES (?, ?, ?, ?, ?)",
            ("r-gw", "Gateway Room Updated", json.dumps([{"profile": "worker", "displayName": "Worker", "memberId": "m2"}]), 600.0, None),
        )
        cs.execute("INSERT INTO hosted_room_retired_ids VALUES (?, ?)", ("r-old", 10.0))
        cs.commit()
        cs.close()

        _create_projects_db(self.default_home / "projects.db", project_id="p1", name="Alpha", folder=str(self.project_root), active=True)

        app = FastAPI()
        app.include_router(api.router)
        self.client = TestClient(app)

    def tearDown(self):
        sessions_api._clear_cache()
        self.temp.cleanup()

    def test_query_sessions_excludes_cron_hidden_children_and_attaches_previews_only_for_page(self):
        result = sessions_api.query_sessions(
            profile_homes=self.profile_homes,
            exclude_sources="cron",
            limit=2,
            offset=0,
            now=260.0,
        )
        self.assertEqual([s["id"] for s in result["sessions"]], ["w-1", "s-cli-1"])
        self.assertEqual(result["total"], 5)  # w-1, s-cli-1, s-kanban, s-dir-2, s-null-src
        self.assertEqual(result["profileTotals"], {"default": 4, "worker": 1})
        self.assertTrue(result["hasMore"])
        self.assertEqual(result["nextOffset"], 2)
        # Previews attached cleanly and unread / is_active flags computed.
        cli_row = result["sessions"][1]
        self.assertEqual(cli_row["preview"], "First user question here")
        self.assertTrue(cli_row["unread"])
        self.assertTrue(cli_row["is_active"])
        self.assertEqual(cli_row["project"], {"id": "p1"})
        # Worker legacy schema has no preview table and still returns cleanly.
        self.assertEqual(result["sessions"][0]["preview"], "")
        self.assertFalse(result["sessions"][0]["unread"])

    def test_message_branches_are_independent_list_entries_and_worker_rows_stay_hidden(self):
        with sqlite3.connect(self.default_home / "state.db") as db:
            db.execute("ALTER TABLE sessions ADD COLUMN model_config TEXT")
            db.executemany(
                "INSERT INTO sessions (id, source, parent_session_id, model_config, last_activity_at, hidden) "
                "VALUES (?, 'local', ?, ?, 900, ?)",
                [
                    ("fork", "s-cli-1", '{"_branched_from":"s-cli-1"}', 0),
                    ("nested", "fork", '{"_branched_from":"fork"}', 0),
                    ("delegate", "s-cli-1", '{"_delegate_from":"s-cli-1"}', 0),
                    ("compact", "s-cli-1", '{}', 0),
                    ("malformed", "s-cli-1", '{', 0),
                    ("wrong-parent", "s-cli-1", '{"_branched_from":"other"}', 0),
                    ("hidden-fork", "s-cli-1", '{"_branched_from":"s-cli-1"}', 1),
                ],
            )
        page = sessions_api.query_sessions(profile_homes=self.profile_homes, exclude_sources="cron", limit=2)
        self.assertEqual({row["id"] for row in page["sessions"]}, {"fork", "nested"})
        self.assertEqual(page["profileTotals"], {"default": 6, "worker": 1})
        self.assertEqual(page["total"], 7)
        self.assertTrue(page["hasMore"])

    def test_query_sessions_source_cron_and_non_cron_exclude_edge_cases(self):
        cron_only = sessions_api.query_sessions(
            profile_homes=self.profile_homes,
            source="cron",
            exclude_sources="cron",
        )
        self.assertEqual([s["id"] for s in cron_only["sessions"]], ["s-cron-1"])

        exclude_kanban_only = sessions_api.query_sessions(
            profile_homes=self.profile_homes,
            exclude_sources="kanban",
        )
        ids = {s["id"] for s in exclude_kanban_only["sessions"]}
        self.assertIn("s-cron-1", ids)
        self.assertNotIn("s-kanban", ids)

        cli_only = sessions_api.query_sessions(
            profile_homes=self.profile_homes,
            source="cli",
        )
        self.assertEqual({s["id"] for s in cli_only["sessions"]}, {"w-1", "s-cli-1"})

        # Archived / cwd_prefix / search / order / validation.
        arch = sessions_api.query_sessions(profile_homes=self.profile_homes, archived="only")
        self.assertEqual([s["id"] for s in arch["sessions"]], ["s-arch"])

        prefixed = sessions_api.query_sessions(
            profile_homes=self.profile_homes,
            exclude_sources="cron",
            cwd_prefix=str(self.project_root),
            search="worker",
        )
        self.assertEqual([s["id"] for s in prefixed["sessions"]], ["w-1"])

    def test_query_sessions_cache_invalidates_on_db_update(self):
        r1 = sessions_api.query_sessions(profile_homes=self.profile_homes, exclude_sources="cron")
        self.assertEqual(r1["total"], 5)
        with patch.object(sessions_api, "_open_ro", side_effect=AssertionError("should hit cache")):
            # Query with messages disabled so _attach_previews does not open DB.
            r_cached = sessions_api.query_sessions(
                profile_homes=self.profile_homes,
                exclude_sources="cron",
                limit=0,
            )
            self.assertEqual(r_cached["total"], 5)

        conn = sqlite3.connect(str(self.worker_home / "state.db"))
        conn.execute(
            "INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            ("w-2", "cli", "New Worker", str(self.project_root), 99.0, None, 999.0, 1, 0, 0, "dev"),
        )
        conn.commit()
        conn.close()
        r2 = sessions_api.query_sessions(profile_homes=self.profile_homes, exclude_sources="cron")
        self.assertEqual(r2["total"], 6)

    def test_query_project_sessions_merges_native_and_directory_and_respects_empty_exclude(self):
        merged = sessions_api.query_project_sessions(
            owner="default",
            project_id="p1",
            roots=[str(self.project_root)],
            profile_homes=self.profile_homes,
            limit=5,
        )
        # Default excludes cron, kanban, oneshot.
        self.assertEqual([s["id"] for s in merged["sessions"]], ["w-1", "s-cli-1", "s-dir-2"])

        with_all = sessions_api.query_project_sessions(
            owner="default",
            project_id="p1",
            roots=[str(self.project_root)],
            profile_homes=self.profile_homes,
            exclude_sources=[],
            limit=10,
        )
        ids = {s["id"] for s in with_all["sessions"]}
        self.assertIn("s-cron-1", ids)
        self.assertIn("s-kanban", ids)

    def test_routes_sessions_etag_project_sessions_and_bootstrap(self):
        with patch.object(sessions_api, "list_profile_homes", return_value=self.profile_homes):
            resp = self.client.get("/sessions?exclude_sources=cron&limit=2")
            self.assertEqual(resp.status_code, 200, resp.text)
            etag = resp.headers.get("etag")
            self.assertTrue(etag)
            self.assertEqual(len(resp.json()["sessions"]), 2)

            not_mod = self.client.get("/sessions?exclude_sources=cron&limit=2", headers={"If-None-Match": etag})
            self.assertEqual(not_mod.status_code, 304)

            with patch.object(sessions_api, "query_sessions", side_effect=AssertionError("304 should short-circuit before query_sessions")):
                fast_not_mod = self.client.get("/sessions?exclude_sources=cron&limit=2", headers={"If-None-Match": etag})
                self.assertEqual(fast_not_mod.status_code, 304)
                self.assertEqual(fast_not_mod.headers.get("etag"), etag)

            bad = self.client.get("/sessions?archived=bogus")
            self.assertEqual(bad.status_code, 400)

            boot = self.client.get("/workspace/bootstrap")
            self.assertEqual(boot.status_code, 200, boot.text)
            data = boot.json()
            self.assertEqual(len(data["projects"]), 1)
            self.assertEqual(data["projects"][0]["id"], "p1")
            self.assertEqual(data["projects"][0]["ownerProfile"], "default")
            self.assertTrue(data["projects"][0]["active"])
            self.assertEqual(len(data["groups"]), 1)
            self.assertEqual(data["groups"][0]["roomId"], "r-gw")
            self.assertEqual(data["groups"][0]["name"], "Gateway Room Updated")
            self.assertEqual(data["projectErrors"], {})
            self.assertEqual(data["groupErrors"], {})

            # Mount /projects/{id}/sessions with a real Hermes project record.
            with projects_db.connect_closing(Path(HOME) / "projects.db") as conn:
                pid = projects_db.create_project(
                    conn,
                    name=f"sess-{self.base.name}",
                    folders=[str(self.project_root)],
                    primary_path=str(self.project_root),
                )
            proj_resp = self.client.post(
                f"/projects/{pid}/sessions",
                json={"owner": "default", "limit": 2, "offset": 0},
            )
            self.assertEqual(proj_resp.status_code, 200, proj_resp.text)
            proj_data = proj_resp.json()
            self.assertEqual([s["id"] for s in proj_data["sessions"]], ["w-1", "s-cli-1"])
            self.assertTrue(proj_data["hasMore"])
            self.assertEqual(proj_data["total"], 3)  # w-1, s-cli-1, s-dir-2 (matched by directory)

            native_only = self.client.post(
                f"/projects/{pid}/sessions",
                json={"owner": "default", "limit": 5, "offset": 0, "includeDirectory": False},
            )
            self.assertEqual(native_only.status_code, 200, native_only.text)
            self.assertEqual(native_only.json()["sessions"], [])


if __name__ == "__main__":
    unittest.main()

@unittest.skipUnless(callable(getattr(projects_db, "set_project_agents", None)), "requires native sharing")
class SharedProjectRegistryTest(unittest.TestCase):
    def test_actual_shared_project_is_visible_only_to_attached_profiles(self):
        with tempfile.TemporaryDirectory() as directory:
            home = Path(directory)
            worker, outsider = home / "profiles/worker", home / "profiles/outsider"
            worker.mkdir(parents=True); outsider.mkdir(parents=True)
            root = home / "work"
            root.mkdir()
            with projects_db.connect_closing(home / "projects.db", profile="default", migrate=False) as conn:
                pid = projects_db.create_project(conn, name="shared", folders=[str(root)], primary_path=str(root), profile="default")
                projects_db.set_project_agents(conn, pid, ["default", "worker"], profile="default")
            defaults = sessions_api._read_profile_projects("default", home)
            workers = sessions_api._read_profile_projects("worker", worker)
            self.assertEqual(defaults[0]["id"], workers[0]["id"])
            self.assertEqual(defaults[0]["nativeAgents"], ["default", "worker"])
            self.assertEqual(workers[0]["folderPaths"], [str(root)])
            self.assertEqual(sessions_api._read_profile_projects("outsider", outsider), [])
            from hermes_cli import profiles
            with patch.object(profiles, "profile_exists", return_value=True), patch.object(profiles, "get_profile_dir", side_effect=lambda name: {"default": home, "worker": worker, "outsider": outsider}[name]):
                self.assertEqual(api.project_folders("worker", pid), [str(root)])
                with self.assertRaises(api.HTTPException) as caught:
                    api.project_folders("outsider", pid)
                self.assertEqual(caught.exception.status_code, 404)
