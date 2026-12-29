"""Tests for multimodal vector chunking, ``vectors.sqlite`` sync/search, and Python 3.11 stats compatibility."""

from __future__ import annotations

import hashlib
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "plugin" / "dashboard"))

from doc_store import file_index, scope, vector_chunks, vector_runtime, vector_store  # noqa: E402
from doc_store.task_store import TaskStore  # noqa: E402

try:
    import numpy as _np
    import sqlite_vec as _sqlite_vec  # noqa: F401
    HAS_VEC = True
except ImportError:
    HAS_VEC = False


def _fake_vec(seed_text: str) -> bytes:
    """Deterministic unit-ish int8[768] vector from text keywords so similar topics score higher."""
    digest = hashlib.sha256(seed_text.encode("utf-8")).digest()
    arr = _np.zeros(768, dtype=_np.float32)
    # Semantic topic buckets for predictable similarity assertions.
    topics = {
        "chicken": ("鸡腿", "烤鸡", "红烧", "做菜", "chicken"),
        "finance": ("财报", "收入", "利润", "成本", "finance"),
        "coding": ("代码", "接口", "数据库", "python", "sqlite"),
    }
    matched = False
    lower = seed_text.lower()
    for idx, (_name, words) in enumerate(topics.items()):
        if any(w in lower for w in words):
            arr[idx * 16:(idx + 1) * 16] = 1.0
            matched = True
    if not matched:
        for i, b in enumerate(digest):
            arr[100 + i] = (b / 255.0) - 0.5
    norm = float(_np.linalg.norm(arr))
    if norm > 0:
        arr /= norm
    return _np.clip(_np.round(arr * 127.0), -127, 127).astype(_np.int8).tobytes()


class _FakeEmbedder:
    def __init__(self) -> None:
        self.calls: list[tuple[str, str]] = []

    def embed_query(self, query: str) -> bytes:
        self.calls.append(("query", query))
        return _fake_vec(query)

    def embed_text(self, text: str) -> bytes:
        self.calls.append(("text", text))
        return _fake_vec(text)

    def embed_image(self, path: Path) -> bytes:
        self.calls.append(("image", path.name))
        return _fake_vec(path.name)

    def embed_audio(self, wav_path: Path) -> bytes:
        self.calls.append(("audio", wav_path.name))
        return _fake_vec(wav_path.name)

    def embed_video_window(self, frames: list[Path], wav_path: Path | None) -> bytes:
        self.calls.append(("video", str(len(frames))))
        return _fake_vec(" ".join(p.name for p in frames))


class VectorChunksTest(unittest.TestCase):
    def test_runtime_clean_env_strips_hermes_pythonpath(self) -> None:
        old = os.environ.get("PYTHONPATH")
        old_venv = os.environ.get("VIRTUAL_ENV")
        os.environ["PYTHONPATH"] = "/fake/py311/site-packages"
        os.environ["VIRTUAL_ENV"] = "/fake/py311/venv"
        try:
            env = vector_runtime.clean_env(pythonpath="/plugin/dashboard")
            self.assertEqual(env["PYTHONPATH"], "/plugin/dashboard")
            self.assertNotIn("VIRTUAL_ENV", env)
            self.assertEqual(env["PYTHONNOUSERSITE"], "1")
            bare = vector_runtime.clean_env()
            self.assertNotIn("PYTHONPATH", bare)
        finally:
            if old is None:
                os.environ.pop("PYTHONPATH", None)
            else:
                os.environ["PYTHONPATH"] = old
            if old_venv is None:
                os.environ.pop("VIRTUAL_ENV", None)
            else:
                os.environ["VIRTUAL_ENV"] = old_venv

    def test_markdown_card_skips_numeric_and_url_keys_and_splits_headings(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            doc = Path(td) / "菜谱.md"
            doc.write_text(
                "---\n"
                "_id: 01ABC0000000000000000001\n"
                "点赞: 1234\n"
                "url: https://example.com/v\n"
                "讲什么: 脆皮烤鸡腿的做法和腌制比例\n"
                "---\n"
                "# 准备\n" + ("鸡腿去骨腌制二十分钟。" * 25) + "\n\n"
                "# 烤制\n上下火二百度烤十八分钟，表皮酥脆多汁。\n",
                encoding="utf-8",
            )
            chunks = vector_chunks.chunk_text_file(doc, doc.stat().st_size)
            locs = [c.loc for c in chunks]
            self.assertEqual(locs[0], "card")
            self.assertNotIn("1234", chunks[0].text or "")
            self.assertNotIn("https://example.com", chunks[0].text or "")
            self.assertIn("脆皮烤鸡腿", chunks[0].text or "")
            self.assertTrue(any(loc.startswith("p") for loc in locs))
            self.assertGreaterEqual(len(chunks), 3)

    def test_resource_budget_limits_concurrent_cost(self) -> None:
        budget = vector_store._ResourceBudget(limit=100)
        self.assertTrue(budget.acquire(100))
        self.assertEqual(budget._used, 100)
        budget.release(100)
        self.assertEqual(budget._used, 0)

    def test_media_windows_cover_30s_slices(self) -> None:
        self.assertEqual(list(vector_chunks.iter_media_windows(75.0)), [(0.0, 30.0), (30.0, 60.0), (60.0, 75.0)])
        self.assertEqual(list(vector_chunks.iter_media_windows(0.0)), [])

    def test_long_section_uses_600_chars_with_15_percent_overlap(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            doc = Path(td) / "长文.md"
            long_para = "".join(f"句{i:03d}测试内容。" for i in range(120))  # ~1080 chars
            doc.write_text(f"# 第一节\n{long_para}\n\n# 第二节\n独立结尾。\n", encoding="utf-8")
            chunks = vector_chunks.chunk_text_file(doc, doc.stat().st_size)
            body_chunks = [c for c in chunks if c.loc != "card"]
            self.assertGreaterEqual(len(body_chunks), 3)
            # Adjacent chunks within section 1 overlap by 90 chars.
            p1 = (body_chunks[0].text or "").split(" | text: ", 1)[1]
            p2 = (body_chunks[1].text or "").split(" | text: ", 1)[1]
            self.assertEqual(len(p1), 600)
            self.assertTrue(p2.startswith(p1[-90:]))
            # Section 2 does NOT bleed section 1's overlap across heading boundary.
            p_last = (body_chunks[-1].text or "").split(" | text: ", 1)[1]
            self.assertTrue(p_last.startswith("# 第二节"))


@unittest.skipUnless(HAS_VEC, "sqlite_vec + numpy required")
class VectorStoreTest(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self._old_home = os.environ.get("DAYDAYOS_HOME")
        os.environ["DAYDAYOS_HOME"] = os.path.join(self._tmp.name, "home")
        self.root = Path(self._tmp.name) / "proj"
        self.root.mkdir()
        self.rt = vector_runtime.VectorRuntime(
            available=True,
            python=sys.executable,
            model="fake",
            backend="cpu",
            cache_dir=os.path.join(self._tmp.name, "cache"),
        )

    def tearDown(self) -> None:
        if self._old_home is None:
            os.environ.pop("DAYDAYOS_HOME", None)
        else:
            os.environ["DAYDAYOS_HOME"] = self._old_home
        self._tmp.cleanup()

    def _sync_index(self) -> None:
        scope.Scope([self.root]).reconcile_index()
        file_index.sync_from_manifest(self.root)

    def test_dedup_waterline_search_verify_and_unused_purge(self) -> None:
        (self.root / "鸡腿.md").write_text("---\n_id: 01VEC0000000000000000001\n---\n# 烤鸡腿\n脆皮鸡腿的做法。\n", encoding="utf-8")
        (self.root / "鸡腿副本.md").write_text("---\n_id: 01VEC0000000000000000001\n---\n# 烤鸡腿\n脆皮鸡腿的做法。\n", encoding="utf-8")
        (self.root / "财报.md").write_text("---\n_id: 01VEC0000000000000000002\n---\n# 季度财报\n收入与利润分析。\n", encoding="utf-8")
        self._sync_index()

        emb = _FakeEmbedder()
        res1 = vector_store.sync_project(self.root, runtime=self.rt, embedder=emb, include_video=False)
        self.assertEqual(res1["processed"], 2)  # duplicate sha256 embedded only once
        calls_first = len(emb.calls)

        # Second sync hits waterline with zero new embed calls.
        res2 = vector_store.sync_project(self.root, runtime=self.rt, embedder=emb, include_video=False)
        self.assertEqual(res2["processed"], 0)
        self.assertEqual(len(emb.calls), calls_first)

        # Semantic search verifies against index.sqlite and ranks chicken above finance.
        found = vector_store.search_vectors(self.root, emb.embed_query("烤鸡"), category="md", limit=5)
        self.assertGreaterEqual(len(found["items"]), 2)
        self.assertIn("鸡腿", found["items"][0]["path"])
        self.assertGreater(found["items"][0]["score"], 0.9)

        # Stats work with plain stdlib sqlite3 (Python 3.11 compatible).
        st = vector_store.stats(self.root)
        self.assertTrue(st["exists"])
        self.assertEqual(st["totalFiles"], 3)
        self.assertEqual(st["doneFiles"], 3)
        self.assertGreater(st["chunks"], 0)

        # Removing one unique file marks its sha256 unused and hides it from search immediately.
        (self.root / "财报.md").unlink()
        self._sync_index()
        vector_store.sync_project(self.root, runtime=self.rt, embedder=emb, include_video=False)
        after_rm = vector_store.stats(self.root)
        self.assertEqual(after_rm["unusedSha"], 1)
        found_fin = vector_store.search_vectors(self.root, emb.embed_query("财报"), category="md", limit=5)
        self.assertFalse(any("财报" in item["path"] for item in found_fin["items"]))

        # Aging unused past 7 days purges chunks and vectors cleanly.
        import sqlite3
        dbp = vector_store.db_path_for(self.root)
        conn = sqlite3.connect(str(dbp))
        conn.execute("UPDATE unused SET since_ms = 0")
        conn.commit()
        conn.close()
        res_purge = vector_store.sync_project(self.root, runtime=self.rt, embedder=emb, include_video=False)
        self.assertEqual(res_purge["purged"], 1)
        self.assertEqual(vector_store.stats(self.root)["unusedSha"], 0)

    def test_vector_log_table_upgrades_existing_logs_sqlite(self) -> None:
        folder = vector_store.db_path_for(self.root).parent
        store = TaskStore(folder)
        store.record_vector_log("a.md", "abc", 3, 45, "ok", None)
        hist = store.history(10)
        self.assertEqual(len(hist["vector_logs"]), 1)
        self.assertEqual(hist["vector_logs"][0]["path"], "a.md")
        store.delete_vector_log("a.md")
        self.assertEqual(store.history(10)["vector_logs"], [])

    def test_failures_cap_and_retry_reset(self) -> None:
        (self.root / "broken.png").write_bytes(b"not-a-real-image")
        self._sync_index()
        emb = _FakeEmbedder()
        for _ in range(3):
            vector_store.sync_project(self.root, runtime=self.rt, embedder=emb, include_video=False)
        st = vector_store.stats(self.root)
        self.assertEqual(st["failedChunks"], 1)
        cleared = vector_store.retry_failed(self.root)
        self.assertEqual(cleared, 1)
        self.assertEqual(vector_store.stats(self.root)["failedChunks"], 0)

    def test_wxgf_image_is_skipped_without_failure(self) -> None:
        (self.root / "wechat_fake.jpg").write_bytes(b"wxgf\x13\x00\x02\x05\x00\x17\x1b\x00\x00\x00\x00\x00" + b"\x00" * 64)
        self._sync_index()
        emb = _FakeEmbedder()
        vector_store.sync_project(self.root, runtime=self.rt, embedder=emb, include_video=False)
        st = vector_store.stats(self.root)
        self.assertEqual(st["failedChunks"], 0)
        self.assertEqual(st["doneFiles"], 1)

    def test_search_vectors_pagination_and_cap(self) -> None:
        for idx in range(5):
            (self.root / f"note_{idx}.md").write_text(f"# 主题 {idx}\n\n这是第 {idx} 篇用于向量分页测试的文档。\n", encoding="utf-8")
        self._sync_index()
        emb = _FakeEmbedder()
        vector_store.sync_project(self.root, runtime=self.rt, embedder=emb, include_video=False)
        q_blob = emb.embed_query("向量分页测试")
        p1 = vector_store.search_vectors(self.root, q_blob, limit=2, offset=0)
        self.assertEqual(len(p1["items"]), 2)
        self.assertTrue(p1["hasMore"])
        p2 = vector_store.search_vectors(self.root, q_blob, limit=2, offset=2)
        self.assertEqual(len(p2["items"]), 2)
        self.assertTrue(p2["hasMore"])
        p3 = vector_store.search_vectors(self.root, q_blob, limit=2, offset=4)
        self.assertEqual(len(p3["items"]), 1)
        self.assertFalse(p3["hasMore"])
        paths = [it["path"] for p in (p1, p2, p3) for it in p["items"]]
        self.assertEqual(len(paths), len(set(paths)))
        p_over = vector_store.search_vectors(self.root, q_blob, limit=10, offset=500)
        self.assertEqual(p_over["items"], [])
        self.assertFalse(p_over["hasMore"])


if __name__ == "__main__":
    unittest.main()
