"""Native shared-project integration against the real version-specific projects service."""
import hashlib
import importlib.util
import os
from pathlib import Path
import tempfile
import unittest

from hermes_cli import projects_db as pdb

SPEC = importlib.util.spec_from_file_location("daydayos_native_project_migration", Path(__file__).parents[2] / "scripts/migrate-project-members.py")
migration = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(migration)

@unittest.skipUnless(callable(getattr(pdb, "set_project_agents", None)), "Hermes native sharing is not available on v1.0.0")
class NativeMigrationTest(unittest.TestCase):
    def test_plan_is_read_only_and_apply_uses_shared_project_service(self):
        with tempfile.TemporaryDirectory() as directory:
            home = Path(directory)
            worker = home / "profiles" / "worker"
            worker.mkdir(parents=True)
            project_root = home / "work"
            project_root.mkdir()
            with pdb.connect_closing(home / "projects.db", profile="default", migrate=False) as conn:
                pid = pdb.create_project(conn, name="project", folders=[str(project_root)], primary_path=str(project_root), profile="default")
            (home / "profile.yaml").write_text(f"ui_meta:\n  daydayos:\n    projectMembers:\n      {pid}:\n        - profileId: worker\n          addedAt: '2026-12-01T00:00:00Z'\n", encoding="utf-8")
            digest = hashlib.sha256((home / "projects.db").read_bytes()).hexdigest()
            plan = migration.make_plan(home, pdb)
            self.assertEqual(plan["blocked"], [])
            self.assertEqual([{k:v for k,v in row.items() if k != "rootSignature"} for row in plan["changes"]], [{"id": pid, "profile": "default", "before": ["default"], "after": ["default", "worker"]}])
            self.assertEqual(len(plan["changes"][0]["rootSignature"]), 64)
            self.assertEqual(digest, hashlib.sha256((home / "projects.db").read_bytes()).hexdigest())
            receipt = home / "receipt.json"
            migration.apply_plan(home, pdb, plan, receipt)
            with pdb.connect_closing(home / "projects.db", profile="worker", migrate=False) as conn:
                project = pdb.get_project(conn, pid, profile="worker")
                self.assertEqual(project.agents, ["default", "worker"])
                self.assertEqual(project.primary_path, str(project_root))
            self.assertTrue(receipt.exists())
            self.assertTrue((home / "receipt-backup/default/projects.db").exists())
            with self.assertRaises(ValueError):
                migration.apply_plan(home, pdb, plan, receipt)
