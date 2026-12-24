"""Tests for ``doc_store.query_index``, ``doc_store.config`` cache, and ``/dbase/query``. Run via ``npm run test:plugin``."""

import importlib.util
import os
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

HOME = os.environ.get("DAYDAYOS_TEST_HOME") or tempfile.mkdtemp(prefix="lite-plugin-home-")
os.environ["DAYDAYOS_TEST_HOME"] = os.environ["HERMES_HOME"] = HOME

from hermes_cli import projects_db  # noqa: E402

SPEC = importlib.util.spec_from_file_location("lite_query_plugin_api", Path(__file__).parents[2] / "plugin/dashboard/plugin_api.py")
api = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = api
SPEC.loader.exec_module(api)
query_index = api.store.query_index
folder_config = api.store.config


class SafeFormulaTest(unittest.TestCase):
    def test_allowed_expressions_and_functions(self):
        env = {"单价": 12.5, "数量": 4, "标签": ["a", "b"], "状态": "已完成", "备注": ""}
        # Standardized `[字段名]` Feishu/Excel syntax + legacy `prop("...")` alias
        self.assertEqual(query_index.eval_formula("[单价] * [数量]", env), 50.0)
        self.assertEqual(query_index.eval_formula('prop("单价") * prop("数量")', env), 50.0)
        self.assertEqual(query_index.eval_formula('=IF([状态] = "已完成", 100, 0)', env), 100)
        self.assertEqual(query_index.eval_formula("IF(false, 1 / 0, 42)", env), 42)
        self.assertEqual(query_index.eval_formula("IFS([数量] > 10, '大', [数量] >= 4, '中', true, '小')", env), "中")
        self.assertEqual(query_index.eval_formula("SWITCH([状态], '待办', 1, '已完成', 2, 0)", env), 2)
        self.assertEqual(query_index.eval_formula("AND([单价] > 10, [数量] <> 0)", env), True)
        self.assertEqual(query_index.eval_formula("OR([数量] = 0, [状态] == '已完成')", env), True)
        self.assertEqual(query_index.eval_formula("NOT(false)", env), True)
        self.assertEqual(query_index.eval_formula("ISBLANK([备注])", env), True)
        self.assertEqual(query_index.eval_formula("LEN([标签]) + ROUND(AVG(2, 4, 6))", env), 6)
        self.assertEqual(query_index.eval_formula("length([标签])", env), 2)
        self.assertEqual(query_index.eval_formula('FORMAT([单价]) & "-" & FORMAT(null)', env), "12.5-")
        self.assertEqual(query_index.eval_formula('UPPER("ab") & "-" & COALESCE([备注], "空")', env), "AB-空")
        self.assertEqual(query_index.eval_formula("MIN(5, 2, null, 9) + MAX(1, 3) + ABS(-4) + SUM(1, 2)", env), 12)
        self.assertEqual(query_index.eval_formula('LOWER("ABC")', env), "abc")
        self.assertEqual(query_index.eval_formula('CONTAINS([标签], "b")', env), True)
        self.assertEqual(query_index.eval_formula("DATEDIFF('2026-12-01', '2026-12-10')", env), 9)
        self.assertIsNone(query_index.eval_formula("10 / 0", env))

    def test_rejects_bool_and_non_numeric_string_arithmetic(self):
        self.assertIsNone(query_index.eval_formula("true * 1", {}))
        self.assertIsNone(query_index.eval_formula("true + 2", {}))
        self.assertIsNone(query_index.eval_formula('"免费" * 2', {}))
        self.assertIsNone(query_index.eval_formula('"免费" + 2', {}))
        self.assertIsNone(query_index.eval_formula("ROUND(true, 2)", {}))
        self.assertIsNone(query_index.eval_formula('ABS("免费")', {}))
        self.assertIsNone(query_index.eval_formula("-true", {}))
        self.assertEqual(query_index.eval_formula('"a" & "b"', {}), "ab")
        self.assertEqual(query_index.eval_formula('IF(true, "ok", "no")', {}), "ok")
        self.assertEqual(query_index.eval_formula("true = 1", {}), False)

    def test_rejects_unsafe_and_disallowed_syntax_with_chinese_errors(self):
        for expr, expected in (
            ("2 ** 10", "幂运算"),
            ("{单价} * 2", "方括号"),
            ("IF([单价] > 0，1，0)", "中文标点"),
            ("[] + 1", "不能为空"),
            ("IF([单价] > 0, 1", "右括号"),
            ("UNKNOWN_FN(1)", "不支持的函数"),
            ("[客户].", "跨表引用"),
        ):
            with self.assertRaises(ValueError, msg=expr) as ctx:
                query_index.eval_formula(expr, {"单价": 10})
            self.assertIn(expected, str(ctx.exception), expr)


class FolderConfigCacheTest(unittest.TestCase):
    def test_read_cache_clones_and_invalidates_on_write_and_claim(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            cfg = folder_config.FolderConfig(order=["a", "b"], mix=True, sort="custom", extra={"nested": [1, 2]})
            self.assertTrue(folder_config.write(folder, cfg))
            c1 = folder_config.read(folder)
            c1.order.append("mutated")
            c1.extra["nested"].append(999)
            c2 = folder_config.read(folder)
            self.assertEqual(c2.order, ["a", "b"])
            self.assertEqual(c2.extra["nested"], [1, 2])

            self.assertTrue(folder_config.claim(folder, "01TESTCLAIM12345"))
            c3 = folder_config.read(folder)
            self.assertEqual(c3.owner_id, "01TESTCLAIM12345")
            self.assertEqual(folder_config.read_owner_id(folder), "01TESTCLAIM12345")

            folder_config.write(folder, folder_config.FolderConfig(order=["z"]))
            c4 = folder_config.read(folder)
            self.assertEqual(c4.order, ["z"])
            self.assertIsNone(c4.owner_id)


class QueryIndexTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.base = Path(os.path.realpath(self.temp.name))
        self.root = self.base / "project"
        self.root.mkdir()
        self.quiet = api.store.index.QUIET_SECONDS
        api.store.index.QUIET_SECONDS = 0

        self.write(
            "项目/官网.md",
            '---\n_id: 01PROJ0000000001\n标题: 官网改版\n预算: "8800"\n---\n项目说明\n',
        )
        self.write(
            "项目.dbase",
            """_id: 01PROJDB00000001
schema:
  version: 1
  properties:
    - name: 标题
      type: text
    - name: 预算
      type: number
filters:
  and:
    - file.ext == "md"
    - file.folder == "项目"
views:
  - id: vp1
    name: 全部项目
    type: table
""",
        )
        self.write(
            "任务/甲.md",
            '---\n_id: 01TASK0000000001\n状态: 进行中\n金额: 100\n单价: 25\n数量: 4\n完成: true\n截止: 2026-12-25\n'
            '标签列表:\n  - 重要\n  - 紧急\n项目: \'[官网](../项目/官网.md "id:01PROJ0000000001")\'\n---\n#前端\n',
        )
        self.write(
            "任务/乙.md",
            '---\n_id: 01TASK0000000002\n状态: 已完成\n金额: 50.5\n单价: 10\n数量: 5\n完成: false\n截止: 2026-12-20\n'
            '项目: \'[官网](../项目/官网.md "id:01PROJ0000000001")\'\n---\n#后端\n',
        )
        self.write(
            "任务/异常.md",
            '---\n_id: 01TASK0000000003\n状态: 未知状态\n金额: "100元"\n完成: maybe\n截止: 2026-13-45\n'
            '标签列表: 不是列表\n---\n',
        )
        self.write(
            "任务.dbase",
            """_id: 01DB000000000001
schema:
  version: 1
  properties:
    - name: 状态
      type: status
      options:
        - name: 未开始
          color: gray
          group: todo
        - name: 进行中
          color: blue
          group: doing
        - name: 已完成
          color: green
          group: done
    - name: 金额
      type: number
    - name: 单价
      type: number
    - name: 数量
      type: number
    - name: 完成
      type: checkbox
    - name: 截止
      type: date
    - name: 标签列表
      type: multi_select
      options:
        - name: 重要
          color: red
        - name: 紧急
          color: orange
    - name: 项目
      type: relation
      database: '[项目](./项目.dbase "id:01PROJDB00000001")'
      view: 全部项目
      folder: 项目
    - name: 小计
      type: formula
      formula: '[单价] * [数量]'
    - name: 项目预算
      type: formula
      formula: '[项目].[预算]'
    - name: 旧公式
      type: formula
      formula: 'formatDate([截止], "YYYY")'
filters:
  and:
    - file.ext == "md"
    - file.folder == "任务"
views:
  - id: v1
    name: 表格
    type: table
    sort:
      - property: 金额
        direction: DESC
    groupBy:
      property: 状态
""",
        )

        self.scope = api.store.Scope([self.root], deny=api.is_sensitive)
        self.scope.reconcile_index(auto=True, stamp=False)

        with projects_db.connect_closing(Path(HOME) / "projects.db") as conn:
            self.project = projects_db.create_project(
                conn,
                name=f"qi-{self.base.name}",
                folders=[str(self.root)],
                primary_path=str(self.root),
            )
        app = FastAPI()
        app.include_router(api.router)
        self.client = TestClient(app)

    def tearDown(self):
        api.store.index.QUIET_SECONDS = self.quiet
        api.service.stop_all()
        self.temp.cleanup()

    def write(self, rel: str, text: str) -> Path:
        path = self.root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return path

    def test_sync_from_scope_is_incremental_and_disposable(self):
        info1 = query_index.sync_from_scope(self.root, self.scope)
        self.assertTrue((self.root / ".daydayos/dbase.sqlite").is_file())
        self.assertFalse((self.root / ".daydayos/query.sqlite").exists())
        self.assertGreaterEqual(info1["total"], 5)
        self.assertEqual(info1["updated"], info1["total"])

        # Re-syncing unchanged shards updates 0 rows.
        info2 = query_index.sync_from_scope(self.root, self.scope)
        self.assertEqual(info2["updated"], 0)
        self.assertEqual(info2["deleted"], 0)
        self.assertEqual(info2["signature"], info1["signature"])

        # Deleting a file and re-reconciling removes its SQLite row.
        (self.root / "任务/乙.md").unlink()
        self.scope.reconcile_index(auto=False, stamp=False)
        info3 = query_index.sync_from_scope(self.root, self.scope)
        self.assertEqual(info3["deleted"], 1)

        # Deleting dbase.sqlite is completely safe and rebuilds from .files.jsonl.
        (self.root / ".daydayos/dbase.sqlite").unlink()
        info4 = query_index.sync_from_scope(self.root, self.scope)
        self.assertEqual(info4["total"], info3["total"])
        self.assertTrue((self.root / "任务/.files.jsonl").is_file())

    def test_query_dbase_coercion_relations_formulas_filters_aggregates_and_endpoint(self):
        # Also verify stale dbase.sqlite corruption recovers cleanly.
        corrupt = self.root / ".daydayos/dbase.sqlite"
        corrupt.parent.mkdir(parents=True, exist_ok=True)
        corrupt.write_bytes(b"not a sqlite db")

        result = query_index.query_dbase(
            self.root,
            self.scope,
            self.root / "任务.dbase",
            view="v1",
            limit=2,
            offset=0,
        )
        self.assertEqual(result["mode"], "sqlite-derived")
        self.assertEqual(result["total"], 3)
        self.assertTrue(result["hasMore"])
        self.assertEqual(result["nextOffset"], 2)
        # Sorted DESC by 金额 with invalid string "100元" placed after numeric or compared carefully:
        # Check numeric coercion preserved raw strings and logged fieldErrors.
        err_fields = {(e["path"], e["field"]) for e in result["fieldErrors"]}
        self.assertIn(("任务/异常.md", "状态"), err_fields)
        self.assertIn(("任务/异常.md", "金额"), err_fields)
        self.assertIn(("任务/异常.md", "完成"), err_fields)
        self.assertIn(("任务/异常.md", "截止"), err_fields)
        self.assertIn(("任务/异常.md", "标签列表"), err_fields)
        self.assertIn(("任务/甲.md", "旧公式"), err_fields)

        # Formula evaluation, cross-table relation schema coercion, and relation JOIN resolution.
        first = next(row for row in result["rows"] if row["path"] == "任务/甲.md")
        self.assertEqual(first["computed"]["小计"], 100)
        # 项目预算 `"8800"` was coerced to numeric 8800 using the target `项目.dbase` schema!
        self.assertEqual(first["computed"]["项目预算"], 8800)
        self.assertIsNone(first["computed"]["旧公式"])
        self.assertEqual(first["relations"]["项目"][0]["id"], "01PROJ0000000001")
        self.assertEqual(first["relations"]["项目"][0]["path"], "项目/官网.md")
        self.assertEqual(first["relations"]["项目"][0]["title"], "官网")
        self.assertEqual(result["relationTargets"]["项目"]["database"], "项目.dbase")
        self.assertEqual(result["relationTargets"]["项目"]["view"], "全部项目")
        self.assertIsNone(result["relationTargets"]["项目"]["error"])

        # Preview endpoint `/projects/{id}/dbase/formula/preview`.
        prev_resp = self.client.post(
            f"/projects/{self.project}/dbase/formula/preview",
            json={"owner": "default", "path": str(self.root / "任务.dbase"), "formula": '=[项目].[标题] & " ¥" & [项目].[预算]', "samplePath": "任务/甲.md"},
        )
        self.assertEqual(prev_resp.status_code, 200, prev_resp.text)
        prev_data = prev_resp.json()
        self.assertTrue(prev_data["ok"])
        self.assertEqual(prev_data["value"], "官网改版 ¥8800")

        bad_prev = self.client.post(
            f"/projects/{self.project}/dbase/formula/preview",
            json={"owner": "default", "path": str(self.root / "任务.dbase"), "formula": "IF([单价] > 0，1，0)"},
        )
        self.assertEqual(bad_prev.status_code, 200)
        self.assertFalse(bad_prev.json()["ok"])
        self.assertIn("中文标点", bad_prev.json()["error"])

        # Invalid coerced number/checkbox/date/list fields become None in row properties (raw stays in fieldErrors).
        bad_page = query_index.query_dbase(
            self.root,
            self.scope,
            self.root / "任务.dbase",
            view="v1",
            limit=10,
            offset=0,
        )
        bad = next(row for row in bad_page["rows"] if row["path"] == "任务/异常.md")
        self.assertIsNone(bad["properties"]["金额"])
        self.assertIsNone(bad["properties"]["完成"])
        self.assertIsNone(bad["properties"]["截止"])
        self.assertIsNone(bad["properties"]["标签列表"])
        self.assertEqual(bad["properties"]["状态"], "未知状态")
        raw_by_field = {e["field"]: e["raw"] for e in bad_page["fieldErrors"] if e["path"] == "任务/异常.md"}
        self.assertEqual(raw_by_field["金额"], "100元")
        self.assertEqual(raw_by_field["完成"], "maybe")
        self.assertEqual(raw_by_field["截止"], "2026-13-45")
        self.assertEqual(raw_by_field["标签列表"], "不是列表")

        # Aggregates count numeric rows only (ignoring invalid "100元").
        self.assertEqual(result["aggregates"]["fields"]["金额"]["sum"], 150.5)
        self.assertEqual(result["aggregates"]["fields"]["金额"]["count"], 2)
        self.assertEqual(result["aggregates"]["fields"]["小计"]["sum"], 150)

        # Group counts inherited from view v1.
        self.assertEqual({g["key"]: g["count"] for g in result["groups"]}, {"进行中": 1, "已完成": 1, "未知状态": 1})

        # Structured filter tree.
        filtered = query_index.query_dbase(
            self.root,
            self.scope,
            self.root / "任务.dbase",
            filters={
                "op": "and",
                "filters": [
                    {"op": "eq", "field": "完成", "value": True},
                    {"op": "gte", "field": "金额", "value": 80},
                ],
            },
        )
        self.assertEqual([r["path"] for r in filtered["rows"]], ["任务/甲.md"])

        # JSONLogic filter.
        jl = query_index.query_dbase(
            self.root,
            self.scope,
            self.root / "任务.dbase",
            filters={"and": [{"==": [{"var": "状态"}, "已完成"]}, {"<": [{"var": "金额"}, 100]}]},
        )
        self.assertEqual([r["path"] for r in jl["rows"]], ["任务/乙.md"])

        # Verify FastAPI endpoint /projects/{id}/dbase/query.
        resp = self.client.post(
            f"/projects/{self.project}/dbase/query",
            json={"owner": "default", "path": str(self.root / "任务.dbase"), "search": "前端"},
        )
        self.assertEqual(resp.status_code, 200, resp.text)
        data = resp.json()
        self.assertEqual([r["path"] for r in data["rows"]], ["任务/甲.md"])

        # Verify disposable SQLite has docs, refs, meta tables populated.
        conn = sqlite3.connect(str(corrupt))
        tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
        self.assertTrue({"docs", "refs", "meta"}.issubset(tables))
        conn.close()

    def test_invalid_number_and_bool_do_not_pollute_formulas_or_aggregates(self):
        self.write(
            "任务/布尔伪造.md",
            "---\n_id: 01TASK0000000004\n状态: 进行中\n单价: true\n数量: 1\n---\n",
        )
        self.write(
            "任务/文字单价.md",
            '---\n_id: 01TASK0000000005\n状态: 进行中\n单价: "免费"\n数量: 2\n---\n',
        )
        self.write(
            "任务.dbase",
            """_id: 01DB000000000001
schema:
  version: 1
  properties:
    - name: 状态
      type: status
      options:
        - name: 进行中
          color: blue
          group: doing
        - name: 已完成
          color: green
          group: done
    - name: 单价
      type: number
    - name: 数量
      type: number
    - name: 小计
      type: formula
      formula: 'round(prop("单价") * prop("数量"), 2)'
filters:
  and:
    - file.ext == "md"
    - file.folder == "任务"
views:
  - id: v1
    name: 表格
    type: table
""",
        )
        self.scope.reconcile_index(auto=True, stamp=False)
        res = query_index.query_dbase(self.root, self.scope, self.root / "任务.dbase", limit=10)
        by_path = {row["path"]: row for row in res["rows"]}

        bool_row = by_path["任务/布尔伪造.md"]
        str_row = by_path["任务/文字单价.md"]
        self.assertIsNone(bool_row["properties"]["单价"])
        self.assertIsNone(bool_row["computed"]["小计"])
        self.assertIsNone(str_row["properties"]["单价"])
        self.assertIsNone(str_row["computed"]["小计"])

        # No spurious round() error on formula fields; only coercion errors on 单价.
        formula_errs = [e for e in res["fieldErrors"] if e["field"] == "小计"]
        self.assertEqual(formula_errs, [])
        err_map = {(e["path"], e["field"]): e["raw"] for e in res["fieldErrors"]}
        self.assertIs(err_map[("任务/布尔伪造.md", "单价")], True)
        self.assertEqual(err_map[("任务/文字单价.md", "单价")], "免费")

        # Aggregates exclude both bad rows (only 甲: 25*4=100 and 乙: 10*5=50 count).
        self.assertEqual(res["aggregates"]["fields"]["小计"]["count"], 2)
        self.assertEqual(res["aggregates"]["fields"]["小计"]["sum"], 150)

    def test_eval_formula_column_and_formula_exprs(self):
        # `query_dbase` must expose disk-persisted formula expressions so frontend can diff unsaved edits.
        res = query_index.query_dbase(self.root, self.scope, self.root / "任务.dbase", limit=10)
        self.assertEqual(
            res["formulaExprs"],
            {
                "小计": "[单价] * [数量]",
                "项目预算": "[项目].[预算]",
                "旧公式": 'formatDate([截止], "YYYY")',
            },
        )

        # Unsaved in-memory formula combining cross-table lookup `[项目].[预算]` and chained `extraComputed`.
        resp = self.client.post(
            f"/projects/{self.project}/dbase/formula/eval-column",
            json={
                "owner": "default",
                "path": str(self.root / "任务.dbase"),
                "field": "预算加小计",
                "formula": "=[项目].[预算] + [小计]",
                "paths": ["任务/甲.md", "任务/乙.md", "任务/异常.md"],
                "extraComputed": {
                    "任务/甲.md": {"小计": 100},
                    "任务/乙.md": {"小计": 50},
                    "任务/异常.md": {"小计": None},
                },
            },
        )
        self.assertEqual(resp.status_code, 200, resp.text)
        data = resp.json()
        self.assertIsNone(data["syntaxError"])
        self.assertEqual(data["field"], "预算加小计")
        self.assertEqual(data["values"]["任务/甲.md"], 8900)
        self.assertEqual(data["values"]["任务/乙.md"], 8850)
        self.assertIsNone(data["values"]["任务/异常.md"])
        self.assertEqual(data["errors"], {})

        # Chinese punctuation and disallowed `**` operator return explicit `syntaxError`.
        bad_cn = self.client.post(
            f"/projects/{self.project}/dbase/formula/eval-column",
            json={
                "owner": "default",
                "path": str(self.root / "任务.dbase"),
                "field": "坏公式",
                "formula": "IF([单价] > 0，1，0)",
            },
        )
        self.assertEqual(bad_cn.status_code, 200)
        self.assertIn("中文标点", bad_cn.json()["syntaxError"])

        bad_pow = self.client.post(
            f"/projects/{self.project}/dbase/formula/eval-column",
            json={
                "owner": "default",
                "path": str(self.root / "任务.dbase"),
                "field": "坏幂运算",
                "formula": "[单价] ** 2",
            },
        )
        self.assertEqual(bad_pow.status_code, 200)
        self.assertIn("幂运算", bad_pow.json()["syntaxError"])

    def test_collection_functions_join_unique_compact(self):
        eval_formula = query_index.eval_formula

        env = {
            "状态列表": ["在读", "", "  ", None, "已结课", "在读"],
            "混合": [1, True, 1.0, "1", None, {"k": "v"}, {"k": "v"}],
            "单值": "VIP",
            "空值": None,
        }
        self.assertEqual(eval_formula('JOIN([状态列表], "、")', env), "在读、已结课、在读")
        self.assertEqual(eval_formula('JOIN([状态列表])', env), "在读, 已结课, 在读")
        self.assertEqual(eval_formula('JOIN(UNIQUE([状态列表]), "、")', env), "在读、已结课")
        self.assertEqual(eval_formula('COMPACT([状态列表])', env), ["在读", "已结课", "在读"])
        self.assertEqual(eval_formula('LEN(UNIQUE([混合]))', env), 4)
        self.assertEqual(eval_formula('JOIN([单值], "、")', env), "VIP")
        self.assertEqual(eval_formula('JOIN([空值], "、")', env), "")

        # Verify `JOIN` also works with cross-table `[项目].[标题]` via `eval-column`.
        query_index.sync_from_scope(self.root, self.scope)
        resp = self.client.post(
            f"/projects/{self.project}/dbase/formula/eval-column",
            json={
                "owner": "default",
                "path": str(self.root / "任务.dbase"),
                "field": "项目汇总",
                "formula": 'JOIN(UNIQUE([项目].[标题]), "、")',
                "paths": ["任务/甲.md", "任务/异常.md"],
            },
        )
        self.assertEqual(resp.status_code, 200, resp.text)
        data = resp.json()
        self.assertEqual(data["values"]["任务/甲.md"], "官网改版")
        self.assertEqual(data["values"]["任务/异常.md"], "")

    def test_higher_order_map_filter_reduce(self):
        eval_formula = query_index.eval_formula
        env = {
            "单价": [10, 20.5, 30],
            "标签": ["a", "b"],
            "分数": [45, 60, 88, 59, 95],
            "单值": 42,
            "空值": None,
            "嵌套": [[1, 2], [3]],
            "超长": list(range(501)),
        }
        self.assertEqual(eval_formula("MAP([单价], ROUND(current * 1.1, 2))", env), [11.0, 22.55, 33.0])
        self.assertEqual(eval_formula('MAP([标签], index & ":" & UPPER(current))', env), ["0:A", "1:B"])
        self.assertEqual(eval_formula("FILTER([分数], current >= 60)", env), [60, 88, 95])
        self.assertEqual(eval_formula("REDUCE([单价], 0, acc + current)", env), 60.5)
        self.assertEqual(
            eval_formula('REDUCE([单价], "", IF(acc = "", FORMAT(current), acc & "+" & FORMAT(current)))', env),
            "10+20.5+30",
        )
        self.assertEqual(
            eval_formula('JOIN(MAP(FILTER([分数], current >= 60), current & "分"), "、")', env),
            "60分、88分、95分",
        )
        # Single scalar and None inputs behave uniformly as 1-item / empty lists.
        self.assertEqual(eval_formula("FILTER([单值], current >= 10)", env), [42])
        self.assertEqual(eval_formula("REDUCE([单值], 10, acc + current)", env), 52)
        self.assertEqual(eval_formula("MAP([空值], current * 2)", env), [])
        self.assertEqual(eval_formula("REDUCE([空值], 99, acc + current)", env), 99)
        # Nested scoping shadows and restores outer `current`.
        self.assertEqual(
            eval_formula("MAP([嵌套], REDUCE(current, 0, acc + current) + LEN(current))", env),
            [5, 4],
        )
        # Scoping & safety guards.
        for bad, expected in [
            ("current + 1", "仅在 MAP / FILTER / REDUCE"),
            ("MAP([单价], acc + current)", "仅在 REDUCE"),
            ("price * 2", "方括号 [price]"),
        ]:
            with self.assertRaises(api.store.formula_engine.FormulaSyntaxError) as ctx:
                eval_formula(bad, env)
            self.assertIn(expected, str(ctx.exception))
        with self.assertRaises(ValueError):
            eval_formula("MAP([超长], current + 1)", env)

    def test_let_variable_bindings(self):
        eval_formula = query_index.eval_formula
        env = {"单价": 30, "数量": 4, "折扣": 0.9, "价格列表": [10, 20, 30]}
        # Chinese variable names + sequential referencing
        self.assertEqual(
            eval_formula(
                'LET(小计, [单价] * [数量], 折后, 小计 * [折扣], IF(折后 >= 100, "大单¥" & ROUND(折后, 2), "普通¥" & ROUND(折后, 2)))',
                env,
            ),
            "大单¥108",
        )
        # ASCII variable names (case-insensitive)
        self.assertEqual(eval_formula("LET(sub, [单价] * [数量], SUB * 2)", env), 240)
        # Combine with MAP / FILTER / REDUCE in both directions
        self.assertEqual(eval_formula("LET(倍率, 1.1, MAP([价格列表], ROUND(current * 倍率, 2)))", env), [11.0, 22.0, 33.0])
        self.assertEqual(eval_formula("MAP([价格列表], LET(双倍, current * 2, IF(双倍 > 30, 双倍, 0)))", env), [0, 40, 60])
        # Lexical shadowing restores outer variable
        self.assertEqual(eval_formula("LET(x, 10, LET(x, 2, x) + x)", env), 12)
        # Validation errors
        for bad, expected in [
            ("LET(x, 1)", "奇数个"),
            ("LET([单价], 1, 2)", "必须是变量名"),
            ('LET("x", 1, 2)', "必须是变量名"),
            ("LET(x, x + 1, x)", "未知标识符"),
            ("单价 * 2", "方括号 [单价]"),
            ("LET(x, 1, x) + x", "未知标识符"),
        ]:
            with self.assertRaises(api.store.formula_engine.FormulaSyntaxError) as ctx:
                eval_formula(bad, env)
            self.assertIn(expected, str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
