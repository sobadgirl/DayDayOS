"""Comprehensive tests for Hub sync engine, asset installs, locks, comments, and plugin routes."""

from __future__ import annotations

import hashlib
import importlib.util
import io
import json
import os
import tempfile
import threading
import time
import unittest
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

_MODULE_PATH = Path(__file__).resolve().parents[2] / "plugin" / "dashboard" / "hub_client.py"
_SPEC = importlib.util.spec_from_file_location("test_daydayos_hub_client_sync", _MODULE_PATH)
assert _SPEC and _SPEC.loader
hub_client = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(hub_client)


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _make_zip(files: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, data in files.items():
            zf.writestr(name, data)
    return buf.getvalue()


class _FakeHubState:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.tokens = {"tok_alice": ("u_alice", "alice", "write"), "tok_bob": ("u_bob", "bob", "write"), "tok_reader": ("u_reader", "reader", "read")}
        self.blobs: dict[str, bytes] = {}
        self.files: dict[str, dict] = {}
        self.seq = 0
        self.locks: dict[str, dict] = {}
        self.comments: dict[str, list[dict]] = {}
        self.members: list[dict] = [{"user_id": "u_alice", "username": "alice", "role": "owner"}]
        self.subscribers: list[dict] = [{"user_id": "u_sub", "username": "charlie", "status": "pending"}]
        self.assets: dict[str, tuple[dict, bytes]] = {}
        self.presigned_received_auth = False

    def now(self) -> int:
        return int(time.time())


def _make_handler(state: _FakeHubState):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args) -> None:  # noqa: A002
            return

        def _json(self, code: int, payload) -> None:
            raw = json.dumps(payload).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def _bytes(self, code: int, data: bytes) -> None:
            self.send_response(code)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _auth(self):
            auth = self.headers.get("Authorization", "")
            tok = auth[7:] if auth.startswith("Bearer ") else ""
            return state.tokens.get(tok)

        def _read_body(self) -> bytes:
            n = int(self.headers.get("Content-Length", "0"))
            return self.rfile.read(n) if n else b""

        def do_POST(self) -> None:  # noqa: N802
            raw_body = self._read_body()
            ctype = self.headers.get("Content-Type", "")
            if ctype.startswith("multipart/form-data"):
                user = self._auth()
                if not user:
                    self._json(401, {"detail": "unauth"})
                    return
                if self.path.startswith("/api/v1/assets/") and self.path.endswith("/versions"):
                    aid = self.path.split("/")[4]
                    boundary = ctype.split("boundary=", 1)[1].split(";", 1)[0].strip().encode("utf-8")
                    fields: dict[str, str] = {}
                    file_bytes = b""
                    for part in raw_body.split(b"--" + boundary):
                        if b"\r\n\r\n" not in part:
                            continue
                        head, data = part.split(b"\r\n\r\n", 1)
                        data = data.removesuffix(b"\r\n")
                        head_s = head.decode("utf-8", errors="ignore")
                        if 'name="version"' in head_s:
                            fields["version"] = data.decode("utf-8").strip()
                        elif 'name="changelog"' in head_s:
                            fields["changelog"] = data.decode("utf-8").strip()
                        elif 'name="file"' in head_s:
                            file_bytes = data
                    meta, _ = state.assets.get(aid, ({"asset_id": aid, "revision": 0, "versions": []}, b""))
                    rev = int(meta.get("revision") or 0) + 1
                    ver = fields.get("version") or "0.1.0"
                    chash = _sha(file_bytes)
                    versions = list(meta.get("versions") or [])
                    versions.insert(0, {"version": ver, "revision": rev, "changelog": fields.get("changelog", "")})
                    meta = {**meta, "current_version": ver, "revision": rev, "content_hash": chash, "versions": versions}
                    state.assets[aid] = (meta, file_bytes)
                    self._json(200, {"asset_id": aid, "version": ver, "revision": rev, "content_hash": chash})
                    return
                self._json(404, {"detail": "not found"})
                return
            body = json.loads(raw_body.decode("utf-8") or "{}")
            if self.path == "/api/v1/auth/login":
                u = body.get("username")
                tok = f"tok_{u}"
                if tok in state.tokens:
                    self._json(200, {"access_token": tok, "refresh_token": f"ref_{u}", "expires_in": 3600})
                    return
                self._json(401, {"detail": "bad creds"})
                return
            user = self._auth()
            if not user:
                self._json(401, {"detail": "unauth"})
                return
            uid, uname, mode = user
            if self.path == "/api/v1/projects/prj_1/files/upload-init":
                if mode != "write":
                    self._json(403, {"detail": "readonly"})
                    return
                sha = body["sha256"]
                exists = sha in state.blobs
                self._json(200, {
                    "path": body["path"],
                    "object_key": f"blobs/{sha[:2]}/{sha}",
                    "already_stored": exists,
                    "upload_url": None if exists else f"http://127.0.0.1:{self.server.server_address[1]}/presign-put/{sha}",
                    "fallback_upload_path": None,
                })
                return
            if self.path == "/api/v1/projects/prj_1/files/commit":
                if mode != "write":
                    self._json(403, {"detail": "readonly"})
                    return
                with state.lock:
                    path = body["path"]
                    sha = body["sha256"]
                    existing = next((f for f in state.files.values() if f["path"] == path and not f["deleted_at"]), None)
                    now = state.now()
                    if existing and body.get("expected_version") is not None and existing["version"] != body["expected_version"]:
                        state.seq += 1
                        fid = f"fil_{state.seq}"
                        stem, suf = os.path.splitext(path)
                        cpath = f"{stem} (冲突副本 - {uname}){suf}"
                        rec = {
                            "file_id": fid, "project_id": "prj_1", "doc_id": None, "path": cpath,
                            "kind": body["kind"], "mime": body["mime"], "byte_size": body["byte_size"],
                            "sha256": sha, "object_key": f"blobs/{sha[:2]}/{sha}", "version": 1,
                            "updated_by": uid, "updated_at": now, "deleted_at": None,
                        }
                        state.files[fid] = rec
                        self._json(200, {"status": "conflict_copy", "original_path": path, "file": rec})
                        return
                    if existing:
                        existing.update({
                            "sha256": sha, "byte_size": body["byte_size"],
                            "object_key": f"blobs/{sha[:2]}/{sha}", "version": existing["version"] + 1,
                            "updated_by": uid, "updated_at": now, "doc_id": body.get("doc_id") or existing.get("doc_id"),
                        })
                        self._json(200, {"status": "committed", "original_path": path, "file": existing})
                        return
                    state.seq += 1
                    fid = f"fil_{state.seq}"
                    rec = {
                        "file_id": fid, "project_id": "prj_1", "doc_id": body.get("doc_id"), "path": path,
                        "kind": body["kind"], "mime": body["mime"], "byte_size": body["byte_size"],
                        "sha256": sha, "object_key": f"blobs/{sha[:2]}/{sha}", "version": 1,
                        "updated_by": uid, "updated_at": now, "deleted_at": None,
                    }
                    state.files[fid] = rec
                    self._json(200, {"status": "committed", "original_path": path, "file": rec})
                    return
            if self.path.startswith("/api/v1/projects/prj_1/files/") and self.path.endswith("/lock"):
                fid = self.path.split("/")[-2]
                cur = state.locks.get(fid)
                if cur and cur["user_id"] != uid and not body.get("force"):
                    self._json(200, {"acquired": False, "lock": cur, "backend": "memory"})
                    return
                lease = {"file_id": fid, "user_id": uid, "username": uname, "expires_at": state.now() + 900}
                state.locks[fid] = lease
                self._json(200, {"acquired": True, "lock": lease, "backend": "memory"})
                return
            if self.path.startswith("/api/v1/projects/prj_1/files/") and self.path.endswith("/comments"):
                fid = self.path.split("/")[-2]
                c = {"comment_id": f"cmt_{len(state.comments.get(fid, [])) + 1}", "file_id": fid, "body": body["body"], "anchor": body.get("anchor", {}), "author_id": uid, "resolved": False}
                state.comments.setdefault(fid, []).append(c)
                self._json(200, c)
                return
            if self.path == "/api/v1/hubs/hub_1/members":
                m = {"user_id": f"u_{body['username']}", "username": body["username"], "role": body["role"]}
                state.members.append(m)
                self._json(200, m)
                return
            if self.path.endswith("/approve") or self.path.endswith("/reject"):
                target = self.path.split("/")[-2]
                for s in state.subscribers:
                    if s["user_id"] == target:
                        s["status"] = "active" if self.path.endswith("/approve") else "rejected"
                self._json(200, {"status": "ok"})
                return
            if self.path == "/api/v1/hubs/hub_1/assets":
                state.seq += 1
                prefix = "prf" if body.get("kind") == "profile" else "skl"
                aid = f"{prefix}_pub_{state.seq}"
                meta = {
                    "asset_id": aid,
                    "hub_id": "hub_1",
                    "hub": {"slug": "team"},
                    "kind": body.get("kind"),
                    "name": body.get("name"),
                    "folder": body.get("folder", ""),
                    "description": body.get("description", ""),
                    "current_version": "0.0.0",
                    "revision": 0,
                    "versions": [],
                }
                state.assets[aid] = (meta, b"")
                self._json(200, meta)
                return
            if self.path.endswith("/kb/search"):
                self._json(200, {"asset_id": "kbs_1", "query": body["query"], "note": "data only", "results": [{"score": 0.9, "path": "a.md", "chunk_index": 0, "content": "hello"}]})
                return
            self._json(404, {"detail": "not found"})

        def do_PUT(self) -> None:  # noqa: N802
            data = self._read_body()
            if self.path.startswith("/presign-put/"):
                if self.headers.get("Authorization"):
                    state.presigned_received_auth = True
                sha = self.path.split("/")[-1]
                if _sha(data) != sha:
                    self._json(400, {"detail": "sha mismatch"})
                    return
                state.blobs[sha] = data
                self._json(200, {"ok": True})
                return
            if self.path.startswith("/api/v1/projects/prj_1/blobs/"):
                sha = self.path.split("/")[-1]
                state.blobs[sha] = data
                self._json(200, {"sha256": sha})
                return
            self._json(404, {"detail": "not found"})

        def do_GET(self) -> None:  # noqa: N802
            if self.path.startswith("/presign-get/"):
                if self.headers.get("Authorization"):
                    state.presigned_received_auth = True
                sha = self.path.split("/")[-1]
                if sha not in state.blobs:
                    self._json(404, {"detail": "missing"})
                    return
                self._bytes(200, state.blobs[sha])
                return
            user = self._auth()
            if not user:
                self._json(401, {"detail": "unauth"})
                return
            uid, uname, mode = user
            if self.path == "/api/v1/me":
                self._json(200, {"user_id": uid, "username": uname, "is_platform_admin": False})
                return
            if self.path == "/api/v1/hubs/hub_1/projects":
                self._json(200, [{"project_id": "prj_1", "asset_id": "prj_1", "role": "owner" if mode == "write" else "subscriber", "access_mode": mode}])
                return
            if self.path == "/api/v1/projects/prj_1/files":
                rows = [{**f, "lock": state.locks.get(f["file_id"])} for f in state.files.values() if not f["deleted_at"]]
                self._json(200, rows)
                return
            if self.path.startswith("/api/v1/projects/prj_1/files/changes"):
                self._json(200, {"project_id": "prj_1", "server_time": state.now(), "changes": list(state.files.values())})
                return
            if self.path.startswith("/api/v1/projects/prj_1/files/") and self.path.endswith("/download"):
                fid = self.path.split("/")[-2]
                rec = state.files.get(fid)
                if not rec:
                    self._json(404, {"detail": "missing"})
                    return
                self._json(200, {"file_id": fid, "download_url": f"http://127.0.0.1:{self.server.server_address[1]}/presign-get/{rec['sha256']}"})
                return
            if self.path.startswith("/api/v1/projects/prj_1/files/") and self.path.endswith("/lock"):
                fid = self.path.split("/")[-2]
                self._json(200, {"lock": state.locks.get(fid), "backend": "memory"})
                return
            if self.path.startswith("/api/v1/projects/prj_1/files/") and self.path.endswith("/comments"):
                fid = self.path.split("/")[-2]
                self._json(200, state.comments.get(fid, []))
                return
            if self.path == "/api/v1/hubs/hub_1/members":
                self._json(200, state.members)
                return
            if self.path == "/api/v1/hubs/hub_1/subscribers":
                self._json(200, state.subscribers)
                return
            if self.path.startswith("/api/v1/assets/") and "/download" in self.path:
                aid = self.path.split("/")[4].split("?")[0]
                if aid not in state.assets:
                    self._json(404, {"detail": "missing"})
                    return
                self._bytes(200, state.assets[aid][1])
                return
            if self.path.startswith("/api/v1/assets/"):
                aid = self.path.split("/")[-1]
                if aid not in state.assets:
                    self._json(404, {"detail": "missing"})
                    return
                self._json(200, state.assets[aid][0])
                return
            self._json(404, {"detail": "not found"})

        def do_DELETE(self) -> None:  # noqa: N802
            user = self._auth()
            if not user:
                self._json(401, {"detail": "unauth"})
                return
            uid, _, mode = user
            if "/files/" in self.path and "/lock" in self.path:
                fid = self.path.split("/")[6]
                state.locks.pop(fid, None)
                self._json(200, {"released": True})
                return
            if self.path.startswith("/api/v1/projects/prj_1/files/"):
                if mode != "write":
                    self._json(403, {"detail": "readonly"})
                    return
                fid = self.path.split("/")[-1]
                if fid in state.files:
                    state.files[fid]["deleted_at"] = state.now()
                    state.files[fid]["version"] += 1
                self._json(200, {"deleted": True})
                return
            if self.path.startswith("/api/v1/hubs/hub_1/members/"):
                target = self.path.split("/")[-1]
                state.members = [m for m in state.members if m["user_id"] != target]
                self._json(200, {"removed": True})
                return
            self._json(404, {"detail": "not found"})

        def do_PATCH(self) -> None:  # noqa: N802
            body = json.loads(self._read_body().decode("utf-8") or "{}")
            if "/comments/" in self.path:
                parts = self.path.split("/")
                fid, cid = parts[6], parts[8]
                for c in state.comments.get(fid, []):
                    if c["comment_id"] == cid:
                        if "resolved" in body:
                            c["resolved"] = bool(body["resolved"])
                        if "body" in body:
                            c["body"] = body["body"]
                        self._json(200, c)
                        return
            self._json(404, {"detail": "not found"})

    return Handler


class HubSyncAndInstallTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.state = _FakeHubState()
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), _make_handler(self.state))
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.endpoint = f"http://127.0.0.1:{self.server.server_address[1]}"
        self.skills_dir = self.root / "agents-skills"
        self.hermes_home = self.root / "hermes-home"
        self.alice_hub = self.root / "hub-alice"
        self.bob_hub = self.root / "hub-bob"
        self.alice_proj = self.root / "proj-alice"
        self.bob_proj = self.root / "proj-bob"
        self.alice_proj.mkdir()
        self.bob_proj.mkdir()
        for p in (self.alice_proj, self.bob_proj):
            hub_client.write_project_binding(p, endpoint=self.endpoint, hub_id="hub_1", project_id="prj_1", project_name="Demo")

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.tmp.cleanup()

    def test_two_user_sync_conflict_delete_ignores_locks_and_comments(self) -> None:
        with mock.patch.dict(os.environ, {"DAYDAYOS_HUB_HOME": str(self.alice_hub)}):
            hub_client.login(self.endpoint, "alice", "pw")
            (self.alice_proj / "spec.md").write_text("---\n_id: 01DOCSPEC01\n---\n# v1\n", encoding="utf-8")
            (self.alice_proj / "deck.pptx").write_bytes(b"pptx-v1")
            (self.alice_proj / "~$deck.pptx").write_bytes(b"temp-lock")
            (self.alice_proj / ".env.local").write_text("SECRET=1\n", encoding="utf-8")
            r1 = hub_client.sync_project(self.alice_proj, direction="bidirectional")
            self.assertEqual(r1["status"], "ok")
            self.assertEqual(sorted(r1["uploaded"]), ["deck.pptx", "spec.md"])
            self.assertFalse(self.state.presigned_received_auth)

        # Bob pulls both files cleanly.
        with mock.patch.dict(os.environ, {"DAYDAYOS_HUB_HOME": str(self.bob_hub)}):
            hub_client.login(self.endpoint, "bob", "pw")
            r2 = hub_client.sync_project(self.bob_proj, direction="pull")
            self.assertEqual(sorted(r2["downloaded"]), ["deck.pptx", "spec.md"])
            self.assertEqual((self.bob_proj / "deck.pptx").read_bytes(), b"pptx-v1")

            # Both modify spec.md concurrently -> conflict copy preserves both versions!
            (self.bob_proj / "spec.md").write_text("---\n_id: 01DOCSPEC01\n---\n# bob edit\n", encoding="utf-8")
        with mock.patch.dict(os.environ, {"DAYDAYOS_HUB_HOME": str(self.alice_hub)}):
            (self.alice_proj / "spec.md").write_text("---\n_id: 01DOCSPEC01\n---\n# alice edit\n", encoding="utf-8")
            hub_client.sync_project(self.alice_proj, direction="bidirectional")

        with mock.patch.dict(os.environ, {"DAYDAYOS_HUB_HOME": str(self.bob_hub)}):
            rc = hub_client.sync_project(self.bob_proj, direction="bidirectional")
            self.assertEqual(len(rc["conflicts"]), 1)
            copy_path = rc["conflicts"][0]["copyPath"]
            self.assertIn("alice edit", (self.bob_proj / "spec.md").read_text(encoding="utf-8"))
            self.assertIn("bob edit", (self.bob_proj / copy_path).read_text(encoding="utf-8"))

            # Locks and review comments.
            files = hub_client.list_project_files(self.bob_proj)["files"]
            deck_id = next(f["file_id"] for f in files if f["path"] == "deck.pptx")
            lk = hub_client.acquire_file_lock(self.bob_proj, deck_id)
            self.assertTrue(lk["acquired"])
            cmt = hub_client.create_file_comment(self.bob_proj, deck_id, "Check slide 3", anchor={"slide": 3})
            done = hub_client.update_file_comment(self.bob_proj, deck_id, cmt["comment_id"], resolved=True)
            self.assertTrue(done["resolved"])
            hub_client.release_file_lock(self.bob_proj, deck_id)

        # Remote delete moves unchanged local file into .trash/hub-sync/.
        with mock.patch.dict(os.environ, {"DAYDAYOS_HUB_HOME": str(self.alice_hub)}):
            (self.alice_proj / "deck.pptx").unlink()
            rd = hub_client.sync_project(self.alice_proj, direction="bidirectional")
            self.assertEqual(rd["deletedRemote"], ["deck.pptx"])
        with mock.patch.dict(os.environ, {"DAYDAYOS_HUB_HOME": str(self.bob_hub)}):
            rdel = hub_client.sync_project(self.bob_proj, direction="pull")
            self.assertIn("deck.pptx", rdel["deletedLocal"])
            self.assertFalse((self.bob_proj / "deck.pptx").exists())
            trashed = list((self.bob_proj / ".trash" / "hub-sync").rglob("deck.pptx"))
            self.assertEqual(len(trashed), 1)

    def test_readonly_subscriber_and_member_management_and_kb_search(self) -> None:
        reader_hub = self.root / "hub-reader"
        reader_proj = self.root / "proj-reader"
        reader_proj.mkdir()
        hub_client.write_project_binding(reader_proj, endpoint=self.endpoint, hub_id="hub_1", project_id="prj_1")
        with mock.patch.dict(os.environ, {"DAYDAYOS_HUB_HOME": str(reader_hub)}):
            hub_client.login(self.endpoint, "reader", "pw")
            (reader_proj / "local-only.md").write_text("hi\n", encoding="utf-8")
            rs = hub_client.sync_project(reader_proj, direction="bidirectional")
            self.assertEqual(rs["status"], "readonly")
            self.assertIn("local-only.md", rs["skipped"])

            hub_client.add_member("hub_1", "dana", "contributor")
            self.assertTrue(any(m["username"] == "dana" for m in hub_client.list_members("hub_1")))
            hub_client.remove_member("hub_1", "u_dana")
            self.assertFalse(any(m["username"] == "dana" for m in hub_client.list_members("hub_1")))
            hub_client.reject_subscriber("hub_1", "u_sub")
            self.assertEqual(hub_client.list_subscribers("hub_1")[0]["status"], "rejected")
            kb_res = hub_client.search_kb("kbs_1", "hello")
            self.assertEqual(kb_res["results"][0]["content"], "hello")

    def test_asset_installs_skill_symlink_profile_config_template_and_zip_guard(self) -> None:
        skill_zip = _make_zip({
            "SKILL.md": b"---\nname: demo-skill\ndescription: demo\n---\n# body\n",
            "agents/openai.yaml": b"interface:\n  display_name: Demo\n",
        })
        prof_zip = _make_zip({"SOUL.md": b"# Soul\n", "config.yaml": b"model: gpt-5\n"})
        tpl_zip = _make_zip({"README.md": b"# Scaffold\n"})
        bad_zip = _make_zip({"../escape.txt": b"evil"})
        cred_zip = _make_zip({".env": b"API_KEY=bad"})

        self.state.assets["skl_1"] = ({"asset_id": "skl_1", "kind": "skill", "hub_id": "hub_1", "hub": {"slug": "team"}, "name": "demo-skill", "current_version": "1.0.0"}, skill_zip)
        self.state.assets["prf_1"] = ({"asset_id": "prf_1", "kind": "profile", "hub_id": "hub_1", "hub": {"slug": "team"}, "name": "ops-bot", "current_version": "0.2.0"}, prof_zip)
        self.state.assets["tpl_1"] = ({"asset_id": "tpl_1", "kind": "template", "hub_id": "hub_1", "hub": {"slug": "team"}, "name": "starter", "current_version": "0.1.0"}, tpl_zip)
        self.state.assets["skl_bad"] = ({"asset_id": "skl_bad", "kind": "skill", "hub_id": "hub_1", "name": "bad"}, bad_zip)
        self.state.assets["prf_cred"] = ({"asset_id": "prf_cred", "kind": "profile", "hub_id": "hub_1", "name": "badp"}, cred_zip)

        env = {
            "DAYDAYOS_HUB_HOME": str(self.alice_hub),
            "DAYDAYOS_HUB_SKILLS_DIR": str(self.skills_dir),
            "HERMES_HOME": str(self.hermes_home),
        }
        with mock.patch.dict(os.environ, env):
            hub_client.login(self.endpoint, "alice", "pw")
            # Install profile first -> writes config.yaml daydayos-hub.id while preserving other keys.
            p_res = hub_client.install_asset("prf_1", target_profile="ops")
            self.assertEqual(p_res["kind"], "profile")
            cfg_text = Path(p_res["config_path"]).read_text(encoding="utf-8")
            self.assertIn("daydayos-hub:", cfg_text)
            self.assertIn("id: prf_1", cfg_text)
            self.assertIn("model: gpt-5", cfg_text)

            # Install skill -> ./daydayos-hub.json + preserves agents/openai.yaml + symlink + updates profile skills manifest.
            s_res = hub_client.install_asset("skl_1", target_profile="ops", folder="writing")
            store_path = Path(s_res["store_path"])
            link_path = Path(s_res["symlink_path"])
            self.assertTrue((store_path / "daydayos-hub.json").is_file())
            self.assertTrue((store_path / "agents" / "openai.yaml").is_file())
            self.assertTrue(link_path.is_symlink())
            self.assertEqual(link_path.resolve(), store_path.resolve())
            self.assertTrue(s_res["manifest_updated"])
            self.assertIn("asset_id: skl_1", Path(p_res["config_path"]).read_text(encoding="utf-8"))

            # Template install extracts data only.
            tpl_dest = self.root / "new-tpl"
            t_res = hub_client.install_asset("tpl_1", target_dir=str(tpl_dest))
            self.assertEqual(t_res["files_count"], 1)
            self.assertTrue((tpl_dest / "README.md").is_file())

            # Managed status reports local vs remote versions, symlink state, and skill_update_count.
            self.state.assets["prf_1"] = (
                {**self.state.assets["prf_1"][0], "current_version": "0.3.0", "revision": 2, "versions": [{"changelog": "prompt tune"}]},
                prof_zip,
            )
            self.state.assets["skl_1"] = (
                {**self.state.assets["skl_1"][0], "current_version": "1.1.0", "revision": 2, "versions": [{"changelog": "new rule"}]},
                skill_zip,
            )
            status = hub_client.get_managed_status(check_remote=True, refresh=True)
            self.assertTrue(status["loggedIn"])
            self.assertFalse(status["offline"])
            ops_info = status["profiles"]["ops"]
            self.assertTrue(ops_info["managed"])
            self.assertEqual(ops_info["local_version"], "0.2.0")
            self.assertEqual(ops_info["remote_version"], "0.3.0")
            self.assertTrue(ops_info["has_update"])
            self.assertEqual(ops_info["skill_update_count"], 1)
            self.assertEqual(ops_info["skill_updates"], ["demo-skill"])
            sk_info = ops_info["skills"]["demo-skill"]
            self.assertTrue(sk_info["symlinked"])
            self.assertEqual(sk_info["local_version"], "1.0.0")
            self.assertEqual(sk_info["remote_version"], "1.1.0")
            self.assertEqual(sk_info["changelog"], "new rule")

            # Upgrading skill & profile clears update flags cleanly.
            hub_client.install_asset("skl_1", target_profile="ops", folder="writing", version="1.1.0")
            hub_client.install_asset("prf_1", target_profile="ops", version="0.3.0")
            after = hub_client.get_managed_status(check_remote=True, refresh=True)
            self.assertFalse(after["profiles"]["ops"]["has_update"])
            self.assertEqual(after["profiles"]["ops"]["skill_update_count"], 0)

            # Zip-slip and credential rejections.
            with self.assertRaises(hub_client.HubClientError):
                hub_client.install_asset("skl_bad")
            with self.assertRaises(hub_client.HubClientError):
                hub_client.install_asset("prf_cred", target_profile="ops2")

    def test_publish_profile_and_skill_to_hub(self) -> None:
        env = {
            "DAYDAYOS_HUB_HOME": str(self.alice_hub),
            "DAYDAYOS_HUB_SKILLS_DIR": str(self.skills_dir),
            "HERMES_HOME": str(self.hermes_home),
        }
        prof_dir = self.hermes_home / "profiles" / "writer"
        (prof_dir / "memories").mkdir(parents=True)
        (prof_dir / "sessions").mkdir(parents=True)
        (prof_dir / "memories" / "note.md").write_text("private memory", encoding="utf-8")
        (prof_dir / "sessions" / "s1.jsonl").write_text("{}", encoding="utf-8")
        (prof_dir / ".env").write_text("SECRET=should-not-upload\n", encoding="utf-8")
        (prof_dir / "SOUL.md").write_text("# Writer Soul\n", encoding="utf-8")
        (prof_dir / "config.yaml").write_text("model: gpt-5\n", encoding="utf-8")

        # Symlinked skill in central store with agents/openai.yaml
        central_skill = self.skills_dir / "team" / "writing" / "brief"
        (central_skill / "agents").mkdir(parents=True)
        (central_skill / "SKILL.md").write_text("---\nname: brief\ndescription: 简报技能\n---\n# Brief\n", encoding="utf-8")
        (central_skill / "agents" / "openai.yaml").write_text("interface:\n  display_name: Brief\n", encoding="utf-8")
        (prof_dir / "skills").mkdir(parents=True)
        os.symlink(central_skill, prof_dir / "skills" / "brief")

        with mock.patch.dict(os.environ, env):
            # Unauthenticated -> 401
            with self.assertRaises(hub_client.HubClientError) as ctx:
                hub_client.publish_profile_to_hub("writer", hub_id="hub_1")
            self.assertEqual(ctx.exception.status, 401)

            hub_client.login(self.endpoint, "alice", "pw")

            # Missing hub_id on unbound profile/skill -> 400 hub_required
            with self.assertRaises(hub_client.HubClientError) as ctx2:
                hub_client.publish_profile_to_hub("writer")
            self.assertEqual(ctx2.exception.code, "hub_required")
            with self.assertRaises(hub_client.HubClientError) as ctx3:
                hub_client.publish_skill_to_hub("writer", "brief")
            self.assertEqual(ctx3.exception.code, "hub_required")

            # First-time publish skill (symlinked -> resolves to central store, keeps agents/openai.yaml)
            sr1 = hub_client.publish_skill_to_hub("writer", "brief", hub_id="hub_1", folder="writing", changelog="init")
            self.assertTrue(sr1["created"])
            self.assertEqual(sr1["version"], "0.1.0")
            self.assertTrue((central_skill / "daydayos-hub.json").is_file())
            with zipfile.ZipFile(io.BytesIO(self.state.assets[sr1["asset_id"]][1])) as zf:
                names = set(zf.namelist())
            self.assertIn("SKILL.md", names)
            self.assertIn("agents/openai.yaml", names)
            self.assertIn("daydayos-hub.json", names)

            # Second publish bumps patch version automatically
            sr2 = hub_client.publish_skill_to_hub("writer", "brief", changelog="polish")
            self.assertFalse(sr2["created"])
            self.assertEqual(sr2["asset_id"], sr1["asset_id"])
            self.assertEqual(sr2["version"], "0.1.1")
            self.assertEqual(sr2["revision"], 2)

            # First-time publish profile excludes private dirs/files & external symlink skills, writes config.yaml
            pr1 = hub_client.publish_profile_to_hub("writer", hub_id="hub_1", name="Writer Bot", changelog="first")
            self.assertTrue(pr1["created"])
            self.assertEqual(pr1["version"], "0.1.0")
            cfg_text = (prof_dir / "config.yaml").read_text(encoding="utf-8")
            self.assertIn(f"id: {pr1['asset_id']}", cfg_text)
            self.assertIn("hub_id: hub_1", cfg_text)
            with zipfile.ZipFile(io.BytesIO(self.state.assets[pr1["asset_id"]][1])) as zf:
                pnames = set(zf.namelist())
                packed_cfg = zf.read("config.yaml").decode("utf-8")
            self.assertIn("SOUL.md", pnames)
            self.assertIn("config.yaml", pnames)
            self.assertFalse(any(n.startswith("memories/") for n in pnames))
            self.assertFalse(any(n.startswith("sessions/") for n in pnames))
            self.assertNotIn(".env", pnames)
            self.assertFalse(any(n.startswith("skills/") for n in pnames))
            self.assertIn(f"asset_id: {sr1['asset_id']}", packed_cfg)

            # Subsequent profile publish reuses asset_id and bumps patch version
            pr2 = hub_client.publish_profile_to_hub("writer", changelog="update")
            self.assertFalse(pr2["created"])
            self.assertEqual(pr2["asset_id"], pr1["asset_id"])
            self.assertEqual(pr2["version"], "0.1.1")
            self.assertEqual(pr2["revision"], 2)

            # Bind-before-upload: if upload fails on first publish, asset_id is already persisted locally
            fail_prof = self.hermes_home / "profiles" / "flaky"
            fail_prof.mkdir(parents=True)
            (fail_prof / "SOUL.md").write_text("# Flaky\n", encoding="utf-8")
            (fail_prof / "config.yaml").write_text("model: gpt-5\n", encoding="utf-8")
            real_raw = hub_client._authed_raw
            with mock.patch.object(hub_client, "_authed_raw", side_effect=hub_client.HubClientError(500, "upload boom")):
                with self.assertRaises(hub_client.HubClientError):
                    hub_client.publish_profile_to_hub("flaky", hub_id="hub_1", name="Flaky")
            flaky_cfg = (fail_prof / "config.yaml").read_text(encoding="utf-8")
            self.assertIn("daydayos-hub:", flaky_cfg)
            self.assertIn("hub_id: hub_1", flaky_cfg)
            bound_id = hub_client._extract_local_profile_hub_meta(fail_prof)["asset_id"]
            with mock.patch.object(hub_client, "_authed_raw", side_effect=real_raw):
                retry_res = hub_client.publish_profile_to_hub("flaky", changelog="retry ok")
            self.assertFalse(retry_res["created"])
            self.assertEqual(retry_res["asset_id"], bound_id)


if __name__ == "__main__":
    unittest.main()
