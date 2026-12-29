"""Background tasks (``doc_store.tasks``): one at a time, to the end, stop and resume, nothing lost, nothing growing.

Uses real processes, real locks and a private ``DAYDAYOS_HOME``; the user's own ``~/.daydayos`` is never touched.
"""

import contextlib
import io
import json
import os
import shutil
import signal
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

DASHBOARD = Path(__file__).resolve().parents[2] / "plugin/dashboard"
sys.path.insert(0, str(DASHBOARD))

from doc_store import cli, index, local_store, runlog, task_store, tasks  # noqa: E402
from doc_store.run_lock import RunLock, held  # noqa: E402


class Case(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.base = Path(os.path.realpath(self.temp.name))
        self.root = self.base / "project"
        self.root.mkdir()
        for patcher in (patch.dict(os.environ, {"DAYDAYOS_HOME": str(self.base / "home"), "DAYDAYOS_BACKGROUND": "on"}),
                        patch.object(index, "QUIET_SECONDS", 0), patch.object(tasks, "QUIET_MS", 0),
                        patch.object(tasks, "PROGRESS_SECONDS", 0.0)):
            patcher.start()
            self.addCleanup(patcher.stop)
        self.addCleanup(self.temp.cleanup)
        self.addCleanup(self.end_children)

    def end_children(self):
        for child in tasks._children:
            if child.poll() is None:
                child.kill()
            child.wait()
        tasks._children.clear()

    def write(self, name, text="# x\n"):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return path

    def store(self):
        return task_store.TaskStore(local_store.project_for(self.root).folder)

    def wait_for(self, *states, seconds=20):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            now = tasks.status(self.root)
            if now["status"] in states:
                return now
            time.sleep(0.02)
        self.fail(f"等了 {seconds} 秒，仍是 {now}")

    def during_walk(self, action, at=2):
        """Run ``action`` once, when the walk reaches its ``at``-th folder."""
        original, seen = tasks._FilesPass._on_folder, []

        def hooked(work, folder, stamped):
            seen.append(folder)
            if len(seen) == at:
                action()
            original(work, folder, stamped)

        return patch.object(tasks._FilesPass, "_on_folder", hooked)


class ProjectIdentity(Case):
    def test_the_id_travels_with_the_folder_and_a_copy_gets_its_own(self):
        first = local_store.project_for(self.root)
        self.assertEqual(local_store.project_for(self.root), first)
        moved = self.base / "moved"
        self.root.rename(moved)
        self.assertEqual(local_store.project_for(moved).folder, first.folder)
        copy = self.base / "copy"
        shutil.copytree(moved, copy)
        self.assertNotEqual(local_store.project_for(copy).id, first.id)
        self.assertEqual(local_store.project_for(moved).id, first.id)

    def test_a_damaged_project_file_does_not_lose_the_databases(self):
        first = local_store.project_for(self.root)
        (self.root / ".daydayos/config.yaml").write_text("id: [half", encoding="utf-8")
        self.assertEqual(local_store.project_for(self.root).id, first.id)
        self.assertIn(f'id: "{first.id}"', (self.root / ".daydayos/config.yaml").read_text(encoding="utf-8"))

    def test_an_id_replaced_by_another_computer_keeps_the_databases(self):
        first = local_store.project_for(self.root)
        (first.folder / "vectors.sqlite").write_bytes(b"costly")
        (self.root / ".daydayos/config.yaml").write_text('id: "FROMOTHERPC"\n', encoding="utf-8")
        after = local_store.project_for(self.root)
        self.assertEqual(after.id, "FROMOTHERPC")
        self.assertEqual((after.folder / "vectors.sqlite").read_bytes(), b"costly")
        self.assertFalse(first.folder.exists())

    def test_legacy_project_json_migrates_into_config_yaml_and_preserves_comments(self):
        legacy_dir = self.root / ".daydayos"
        legacy_dir.mkdir(parents=True, exist_ok=True)
        (legacy_dir / "project.json").write_text('{"id": "LEGACY00001234AB"}\n', encoding="utf-8")
        (legacy_dir / "config.yaml").write_text("# 项目设置\nnote: keep\n", encoding="utf-8")
        project = local_store.project_for(self.root)
        self.assertEqual(project.id, "LEGACY00001234AB")
        text = (legacy_dir / "config.yaml").read_text(encoding="utf-8")
        self.assertIn("# 项目设置", text)
        self.assertIn("note: keep", text)
        self.assertIn('id: "LEGACY00001234AB"', text)
        self.assertFalse((legacy_dir / "project.json").exists())

    def test_a_project_that_cannot_be_written_to_still_has_a_stable_place(self):
        with patch.object(local_store, "_write_id", return_value=False):
            first = local_store.project_for(self.root)
            self.assertEqual(local_store.project_for(self.root), first)
        self.assertTrue(first.id.startswith("path-"))

    def test_windows_keeps_its_data_in_the_local_application_folder(self):
        with patch.dict(os.environ, {"LOCALAPPDATA": "/fake/Local"}), patch.object(local_store.sys, "platform", "win32"):
            del os.environ["DAYDAYOS_HOME"]
            self.assertEqual(local_store.db_home(), Path("/fake/Local/DayDayOS/db"))


class RealProcess(Case):
    def test_it_starts_reports_running_and_finishes_on_its_own(self):
        for number in range(300):
            self.write(f"d{number}/a.md")
        self.assertEqual(tasks.trigger(self.root)["status"], "started")
        self.assertEqual(tasks.trigger(self.root)["status"], "running")
        self.wait_for("idle")
        self.assertEqual(len(tasks._children), 1)
        self.assertTrue((self.root / ".files.index.jsonl").exists())
        runs = tasks.history(self.root)["runs"]  # files written just now get their id on a second look
        self.assertEqual({run["outcome"] for run in runs}, {"done"})
        self.assertEqual((sum(run["added"] for run in runs), sum(run["automatic"] for run in runs)), (300, 300))

    def test_a_killed_process_is_noticed_and_the_next_trigger_carries_on(self):
        for number in range(800):
            self.write(f"d{number}/a.md")
        tasks.trigger(self.root)
        end = time.monotonic() + 20
        while not tasks.status(self.root)["done"] and time.monotonic() < end:
            time.sleep(0.01)
        tasks._children[0].send_signal(signal.SIGKILL)
        tasks._children[0].wait()
        self.assertEqual(tasks.status(self.root)["status"], "interrupted")
        self.assertEqual(tasks.trigger(self.root)["status"], "started")
        self.wait_for("idle", seconds=40)
        self.assertEqual(sum(1 for item in self.root.rglob("a.md") if "_id" in item.read_text()), 800)

    def test_several_processes_meeting_a_new_project_do_not_overlap(self):
        for number in range(200):
            self.write(f"d{number}/a.md")
        command = [sys.executable, "-m", "doc_store", "--root", str(self.root), "index", "run"]
        children = [subprocess.Popen(command, cwd=DASHBOARD, stdout=subprocess.PIPE, stderr=subprocess.PIPE) for _ in range(6)]
        results = [(child.communicate(timeout=60), child.returncode) for child in children]
        self.assertEqual([code for _, code in results], [0] * 6, results)
        lines = runlog.path().read_text(encoding="utf-8").splitlines()
        inside = 0
        for line in lines:
            inside += ("开始" in line) - ("结束" in line)
            self.assertIn(inside, (0, 1), lines)
        self.assertEqual(sum(run["added"] for run in tasks.history(self.root)["runs"]), 200)


class StopAndResume(Case):
    def test_stop_is_remembered_until_resume(self):
        for number in range(20):
            self.write(f"d{number}/a.md")
        with self.during_walk(lambda: tasks.stop(self.root), at=8):
            self.assertEqual(tasks.run(self.root)["status"], "stopped")
        self.assertFalse((self.root / ".files.index.jsonl").exists())
        stopped = tasks.history(self.root)["runs"][0]
        self.assertEqual(stopped["outcome"], "stopped")
        with patch.object(tasks, "_spawn") as spawn:
            self.assertEqual(tasks.trigger(self.root, source="page")["status"], "stopped")
            spawn.assert_not_called()
            self.assertEqual(tasks.resume(self.root)["status"], "started")
            spawn.assert_called_once()
        self.assertEqual(tasks.run(self.root)["status"], "idle")
        finished = tasks.history(self.root)["runs"][0]
        self.assertEqual(stopped["added"] + finished["added"], 20)  # what was done before the stop is not done again
        self.assertEqual(stopped["automatic"] + finished["automatic"], 20)

    def test_resume_while_it_is_stopping_is_not_lost(self):
        self.write("a/a.md")
        self.write("b/b.md")
        original = task_store.TaskStore.finish_run

        def finish(store, task, **values):
            if values["outcome"] == "stopped":
                self.assertEqual(tasks.resume(self.root)["status"], "running")
            return original(store, task, **values)

        with patch.object(task_store.TaskStore, "finish_run", finish), self.during_walk(lambda: tasks.stop(self.root)):
            self.assertEqual(tasks.run(self.root)["status"], "idle")
        self.assertEqual([run["outcome"] for run in tasks.history(self.root)["runs"]], ["done", "stopped"])

    def test_stop_right_after_start_wins_and_resume_can_start_again(self):
        with patch.object(tasks, "_spawn") as spawn:
            tasks.trigger(self.root)
            self.assertEqual(tasks.stop(self.root)["status"], "stopped")
            self.assertEqual(tasks.run(self.root)["status"], "stopped")
            self.assertEqual(tasks.resume(self.root)["status"], "started")
            self.assertEqual(spawn.call_count, 2)


class Watermark(Case):
    def test_a_change_during_the_run_is_handled_before_it_ends(self):
        self.write("a/a.md")
        self.write("b/b.md")

        def edit():
            self.assertEqual(tasks.trigger(self.root)["status"], "running")
            tasks.emit(self.root, "新建", self.write("a/late.md"), source="app")

        with self.during_walk(edit, at=3):
            tasks.run(self.root)
        row = self.store().task("files")
        self.assertEqual(row["event_seq"], self.store().last_event()[0])
        self.assertEqual(len(tasks.history(self.root)["runs"]), 2)
        self.assertIn("late.md", index.read_index(self.root / "a"))

    def test_a_change_between_the_last_look_and_the_release_is_not_left_behind(self):
        self.write("a.md")
        original, told = RunLock.release, []

        def release(lock):
            if lock.path.name == "files.lock" and lock._handle is not None and not told and self.store().task("files").get("outcome"):
                told.append(tasks.emit(self.root, "新建", self.write("late.md"), source="app"))
            original(lock)

        with patch.object(tasks.RunLock, "release", release):
            tasks.run(self.root)
        self.assertEqual(self.store().task("files")["event_seq"], told[0])
        self.assertIn("late.md", index.read_index(self.root))

    def test_a_failed_pass_does_not_move_the_watermark_and_is_retried(self):
        path = self.write("a.md")
        seq = tasks.emit(self.root, "修改", path, source="app")
        with patch.object(tasks.Scope, "reconcile_index", side_effect=ValueError("正文里的秘密")):
            self.assertEqual(tasks.run(self.root)["status"], "error")
        self.assertEqual(self.store().task("files")["event_seq"], 0)
        self.assertNotIn("正文里的秘密", runlog.path().read_text(encoding="utf-8") + json.dumps(tasks.history(self.root), ensure_ascii=False))
        self.assertEqual(tasks.run(self.root)["status"], "idle")
        self.assertEqual(self.store().task("files")["event_seq"], seq)

    def test_a_burst_is_one_batch(self):
        with patch.object(tasks, "QUIET_MS", 300):
            for number in range(15):
                tasks.emit(self.root, "新建", self.write(f"n{number}.md"), source="app")
            tasks.run(self.root)
        (run,) = tasks.history(self.root)["runs"]
        self.assertEqual(run["added"], 15)


class Nested(Case):
    def test_an_inner_project_and_the_outer_one_never_scan_together(self):
        inner = self.root / "inner"
        self.write("inner/a.md")
        lock = RunLock(local_store.project_for(inner).folder / "tree.lock")
        self.assertTrue(lock.acquire())
        self.addCleanup(lock.release)
        with patch.object(tasks, "PROGRESS_SECONDS", 0.05):
            tasks.trigger(self.root)
            self.wait_for("running")
            time.sleep(0.5)
            self.assertEqual(self.store().history()["runs"], [])
            tasks.stop(self.root)  # waiting must not make it deaf
            self.wait_for("stopped")
            lock.release()
            tasks.resume(self.root)
            self.wait_for("idle")


class History(Case):
    def test_a_moved_folder_counts_as_removed_and_added(self):
        self.write("old/a.md")
        self.write("old/sub/b.md")
        self.write("old/sub/c.png")
        self.write("stay.md")
        tasks.run(self.root)
        (self.root / "old").rename(self.root / "new")
        tasks.run(self.root)
        run = tasks.history(self.root)["runs"][0]
        self.assertEqual((run["added"], run["modified"], run["removed"]), (3, 0, 3))
        self.assertIn(("消失", "old/sub/"), [(item["action"], item["path"]) for item in tasks.history(self.root)["changes"]])

    def test_quiet_runs_and_repeated_edits_do_not_add_rows(self):
        path = self.write("a.md")
        for _ in range(5):
            tasks.run(self.root)
        runs = tasks.history(self.root)["runs"]
        self.assertEqual([run["times"] for run in runs], [4, 1])
        numbers = [tasks.emit(self.root, "修改", path, source="app") for _ in range(50)]
        self.assertEqual(numbers, sorted(set(numbers)))  # every edit moves the number on
        (event,) = tasks.history(self.root)["events"]
        self.assertEqual((event["times"], event["path"]), (50, "a.md"))

    def test_every_table_has_a_ceiling_and_automatic_changes_outlive_the_rest(self):
        store = self.store()
        with patch.multiple(task_store, MAX_RUNS=10, MAX_CHANGES=30, MAX_AUTOMATIC=25, MAX_EVENTS=15, DETAILS_PER_RUN=5):
            for number in range(40):
                store.add_event("修改", f"{number}.md", None, "app", None)
                details = [(task_store.ADDED, f"{number}-{item}.md", None) for item in range(9)] + [("补编号", f"{number}.md", "id")]
                store.finish_run("files", source="app", outcome="done", started_at=1, counts={task_store.ADDED: 9}, details=details)
        with sqlite3.connect(store.path) as db:
            count = lambda sql: db.execute(sql).fetchone()[0]  # noqa: E731
            self.assertEqual(count("SELECT count(*) FROM runs"), 10)
            self.assertEqual(count("SELECT count(*) FROM events"), 15)
            self.assertEqual(count("SELECT count(*) FROM reconcile_log WHERE action = '新增'"), 30)
            self.assertEqual(count("SELECT count(*) FROM reconcile_log WHERE action = '补编号'"), 25)
            self.assertEqual(count("PRAGMA auto_vacuum"), 2)
            self.assertEqual(count("PRAGMA freelist_count"), 0)
        db.close()

    def test_no_absolute_path_is_stored(self):
        self.write("a/a.md")
        tasks.run(self.root)
        tasks.emit(self.root, "移动", self.root / "b.md", self.root / "a.md", source="app")
        self.assertNotIn(str(self.base), json.dumps(tasks.history(self.root), ensure_ascii=False))
        with self.assertRaises(Exception):
            tasks.emit(self.root, "修改", self.base / "outside.md", source="app")

    def test_the_plain_log_rotates_and_stays_bounded(self):
        with patch.object(runlog, "MAX_BYTES", 500):
            for number in range(200):
                runlog.write(f"第 {number} 行")
        files = sorted(item.name for item in runlog.path().parent.iterdir() if not item.name.endswith(".lock"))
        self.assertEqual(files, ["doc_store.log"] + [f"doc_store.log.{n}" for n in range(1, runlog.KEEP + 1)])


class CommandLine(Case):
    def run_cli(self, *args):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = cli.run(["--root", str(self.root), *args])
        return code, json.loads(out.getvalue())

    def test_a_write_command_records_the_change_and_starts_the_background_work(self):
        self.write("a.md", "# a\n")
        self.run_cli("set-prop", "--path", str(self.root / "a.md"), "状态", "完成")
        self.wait_for("idle")
        _, log = self.run_cli("index", "log")
        self.assertEqual([(item["action"], item["path"], item["source"]) for item in log["events"]], [("修改", "a.md", "cli")])
        self.assertEqual(log["runs"][0]["source"], "event")
        self.run_cli("set-prop", "--path", str(self.root / "a.md"), "状态", "完成")  # same value: nothing happened
        self.assertEqual(self.run_cli("index", "log")[1]["events"][0]["times"], 1)

    def test_start_stop_resume_and_status(self):
        self.assertEqual(self.run_cli("index", "start")[1][0]["status"], "started")
        self.wait_for("idle")
        self.assertEqual(self.run_cli("index", "stop")[1][0]["status"], "stopped")
        self.assertEqual(self.run_cli("index", "start")[1][0]["status"], "stopped")
        self.assertEqual(self.run_cli("index", "resume")[1][0]["status"], "started")
        self.wait_for("idle")
        self.assertEqual(self.run_cli("index", "status")[1][0]["status"], "idle")

    def test_a_background_failure_does_not_fail_the_command(self):
        path = self.write("a.md", "# a\n")
        with patch.object(tasks, "emit", side_effect=OSError(28, "磁盘满")):
            code, _ = self.run_cli("set-prop", "--path", str(path), "状态", "完成")
        self.assertEqual(code, 0)
        self.assertIn("磁盘满", runlog.path().read_text(encoding="utf-8"))


class Lock(Case):
    def test_it_is_exclusive_and_free_after_release(self):
        lock = RunLock(self.base / "x.lock")
        self.assertFalse(held(lock.path))
        self.assertTrue(lock.acquire())
        self.assertTrue(held(lock.path))
        self.assertFalse(RunLock(lock.path).acquire())
        lock.release()
        self.assertFalse(held(lock.path))


if __name__ == "__main__":
    unittest.main()
