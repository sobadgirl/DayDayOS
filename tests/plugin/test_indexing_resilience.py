"""Regression tests for JSONL line splitting, index failure tracking, wildcard dbase resolution, and CPU throttling."""

from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

PLUGIN_DIR = Path(__file__).resolve().parents[2] / "plugin" / "dashboard"
if str(PLUGIN_DIR) not in sys.path:
    sys.path.insert(0, str(PLUGIN_DIR))

from doc_store import cpu_throttle, file_index, index, query_index, scope as scope_mod
from doc_store.task_store import MAX_INDEX_FAILURES, TaskStore


class JsonlLineSplittingTest(unittest.TestCase):
    def test_read_index_preserves_unicode_line_and_paragraph_separators(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            folder = Path(td)
            shard = folder / index.INDEX_NAME
            entries = [
                {"版本": index.VERSION},
                {
                    "类型": index.DOC,
                    "名": "line_sep.md",
                    "修改": 1000,
                    "大小": 12,
                    "指纹": "abc",
                    "头": "title: 'a\u2028b'",
                },
                {
                    "类型": index.DOC,
                    "名": "para_sep.md",
                    "修改": 1000,
                    "大小": 12,
                    "指纹": "def",
                    "头": "title: 'x\u2029y'",
                },
            ]
            shard.write_text(
                "\n".join(json.dumps(item, ensure_ascii=False, separators=(",", ":")) for item in entries) + "\n",
                encoding="utf-8",
            )
            parsed = index.read_index(folder)
            self.assertEqual(set(parsed.keys()), {"line_sep.md", "para_sep.md"})
            self.assertEqual(parsed["line_sep.md"]["头"], "title: 'a\u2028b'")
            self.assertEqual(parsed["para_sep.md"]["头"], "title: 'x\u2029y'")


class IndexFailureTrackingTest(unittest.TestCase):
    def test_ignores_after_three_failures_until_explicit_reset(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            old_home = os.environ.get("DAYDAYOS_HOME")
            os.environ["DAYDAYOS_HOME"] = str(Path(td) / "home")
            try:
                root = Path(td) / "project"
                root.mkdir()
                bad = root / "bad.md"
                bad.write_bytes(b"\xff\xfe\xfd")  # invalid UTF-8
                good = root / "good.md"
                good.write_text("hello world\n", encoding="utf-8")

                s = scope_mod.Scope([root], stamp=False)
                s.reconcile_index(log_journal=False)
                file_index.sync_from_manifest(root)

                local_dir = file_index.index_db_path(root).parent
                store = TaskStore(local_dir)

                # Fail 3 times -> automatically ignored.
                for expected_attempt in range(1, MAX_INDEX_FAILURES + 1):
                    ignored = store.ignored_index_paths("fts")
                    self.assertNotIn("bad.md", ignored)
                    file_index.index_content(
                        root,
                        ignored_paths=ignored,
                        on_file_failure=lambda p, r, sha: store.record_index_failure("fts", p, r, sha256=sha),
                        on_file_success=lambda p: store.clear_index_failure("fts", p),
                    )
                    counts = store.index_failure_counts()
                    self.assertEqual(counts["total"], 1)
                    self.assertEqual(counts["ignored"], 1 if expected_attempt >= MAX_INDEX_FAILURES else 0)

                ignored = store.ignored_index_paths("fts")
                self.assertIn("bad.md", ignored)

                # 4th pass skips bad.md without incrementing attempts.
                called_fail: list[str] = []
                file_index.index_content(
                    root,
                    ignored_paths=ignored,
                    on_file_failure=lambda p, r, sha: called_fail.append(p),
                    on_file_success=lambda p: store.clear_index_failure("fts", p),
                )
                self.assertEqual(called_fail, [])
                row = [r for r in store.list_index_failures() if r["path"] == "bad.md"][0]
                self.assertEqual(row["attempts"], MAX_INDEX_FAILURES)
                self.assertTrue(row["ignored"])

                # Repair file and explicitly reset failures -> re-processed and cleared.
                bad.write_text("fixed utf8 content\n", encoding="utf-8")
                s.reconcile_index(log_journal=False)
                file_index.sync_from_manifest(root)
                self.assertEqual(store.reset_index_failures(), 1)
                self.assertEqual(store.index_failure_counts(), {"total": 0, "ignored": 0})
                file_index.index_content(
                    root,
                    ignored_paths=store.ignored_index_paths("fts"),
                    on_file_failure=lambda p, r, sha: store.record_index_failure("fts", p, r, sha256=sha),
                    on_file_success=lambda p: store.clear_index_failure("fts", p),
                )
                self.assertEqual(store.index_failure_counts(), {"total": 0, "ignored": 0})
            finally:
                if old_home is None:
                    os.environ.pop("DAYDAYOS_HOME", None)
                else:
                    os.environ["DAYDAYOS_HOME"] = old_home


class WildcardDbaseResolutionTest(unittest.TestCase):
    def test_prefixed_glob_does_not_load_full_project_scope(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            (root / "docs" / "items").mkdir(parents=True)
            (root / "docs" / "assets" / "sub1").mkdir(parents=True)
            (root / "docs" / "assets" / "sub2").mkdir(parents=True)
            (root / "unrelated").mkdir(parents=True)
            db = root / "docs" / "items.dbase"
            db.write_text(
                "schema:\n"
                "  sources:\n"
                "    - docs/items\n"
                "    - docs/assets/*\n"
                "views:\n"
                "  - type: table\n"
                "    name: all\n",
                encoding="utf-8",
            )
            (root / "docs" / "items" / "a.md").write_text("---\ntitle: A\n---\nbody\n", encoding="utf-8")

            class ExplodingScope:
                folders: dict = {}

                def ensure_loaded(self) -> bool:
                    raise AssertionError("ensure_loaded() must not be called for prefixed glob sources")

            resolved = query_index.resolve_dbase_folders(root, db, scope=ExplodingScope())
            self.assertEqual(
                resolved["folders"],
                ["docs/assets/sub1", "docs/assets/sub2", "docs/items"],
            )
            result = query_index.query_dbase(root, ExplodingScope(), db, refresh=False)
            self.assertEqual(result["total"], 1)


class CpuThrottleTest(unittest.TestCase):
    def test_adaptive_thresholds_scale_by_cores(self) -> None:
        small = cpu_throttle.adaptive_thresholds(cores=4)
        mid = cpu_throttle.adaptive_thresholds(cores=8)
        big = cpu_throttle.adaptive_thresholds(cores=16)
        self.assertLess(small.pause_percent, mid.pause_percent)
        self.assertLess(mid.pause_percent, big.pause_percent)
        self.assertLess(small.resume_percent, small.pause_percent)

    def test_hysteresis_pause_and_resume(self) -> None:
        # Synthetic CPU tick stream: busy jumps to 90%, drops to 65% (stays paused), then drops to 40% (resumes).
        samples = iter([(0, 100), (90, 200), (155, 300), (195, 400)])
        clock_vals = iter([0.0, 1.0, 2.0, 3.0, 4.0, 5.0])
        events: list[tuple[bool, str]] = []
        sleeps: list[float] = []
        mon = cpu_throttle.SystemCpuMonitor(
            thresholds=cpu_throttle.adaptive_thresholds(cores=8),
            tick_reader=lambda: next(samples, (195, 400)),
            load_reader=lambda: 0.1,
            sleep_fn=sleeps.append,
            clock_fn=lambda: next(clock_vals, 10.0),
            poll_interval_s=0.1,
            min_sample_s=0.1,
        )
        # Prime baseline tick (0, 100)
        self.assertFalse(mon.should_pause()[0])
        ok = mon.wait_if_busy(
            lambda: False,
            on_pause=lambda lbl: events.append((True, lbl)),
            on_resume=lambda: events.append((False, "")),
        )
        self.assertTrue(ok)
        self.assertEqual(len(sleeps), 2)
        self.assertTrue(events[0][0])
        self.assertEqual(events[-1], (False, ""))

    def test_wait_if_busy_respects_stop(self) -> None:
        ticks = iter([(0, 100), (95, 200), (190, 300)])
        clock_vals = iter([0.0, 1.0, 2.0, 3.0])
        stop_after = [0]

        def should_stop() -> bool:
            stop_after[0] += 1
            return stop_after[0] >= 2

        mon = cpu_throttle.SystemCpuMonitor(
            thresholds=cpu_throttle.adaptive_thresholds(cores=8),
            tick_reader=lambda: next(ticks, (190, 300)),
            load_reader=lambda: 1.5,
            sleep_fn=lambda _s: None,
            clock_fn=lambda: next(clock_vals, 5.0),
            poll_interval_s=0.05,
            min_sample_s=0.1,
        )
        mon.should_pause()
        self.assertFalse(mon.wait_if_busy(should_stop))


if __name__ == "__main__":
    unittest.main()
