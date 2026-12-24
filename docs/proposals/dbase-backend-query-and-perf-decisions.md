---
_id: 01MAH1PEKDXRGA7F
---
# `.dbase` 后端查询引擎、性能重构与设计决策记录（2026-12-23）

本文沉淀 2026-12-23 针对「沉浸式工作目录/文件慢、对话列表 N+1、`.dbase` 647 请求瀑布流、公式引擎与跨表关联归属、每目录 `.files.jsonl` 与派生 SQLite 索引分工」的完整设计方案与讨论决策，便于后续回溯。

相关文档：[`.dbase` 数据库](dbase.md)、[文档存储与管理层](document-storage-layer.md)、[目录分片缓存与双 SQLite 派生索引设计](sharded-refs-and-sqlite-index.md)、[技术架构](../ARCHITECTURE.md)、[功能清单](../FEATURES.md)、[追踪索引](../TRACEABILITY.md)。

---

## 一、核心原则与红线

1. **严禁改动任何 Hermes 源码**：所有后端聚合与查询能力只通过 Hermes 官方插件机制（`daydayos/plugin/dashboard/`）提供。
2. **纯 HTTP + 无 Python 后台定时器**：取消插件内常驻轮询线程，由客户端按需/按独立节奏触发幂等、单飞（per project + kind）的对账接口；暂不引入 WS 推送与跨端系统级 FS Watcher，保证跨平台一致性与实现简单性。
3. **Markdown 与 `.dbase` 是唯一业务真源**：派生索引（`.files.jsonl`、`.daydayos/dbase.sqlite`、`.daydayos/refs.sqlite`）全部可丢弃、可重建，不是第二套业务数据库。
4. **单页正常请求预算控制**：消除 N+1 轮询、隐藏标签页预挂载与无范围全盘扫描；一个页面打开到稳定态只请求当前可见与已展开范围。

---

## 二、为什么保留每目录 `.files.jsonl` 分片索引

讨论明确：**不能为了引入 SQLite 而删掉每个目录下分散的 `.files.jsonl`**。原因如下：

1. **局部性（Locality）**：目录加载只需读取当前单层目录的 `.config.yaml` 与 `.files.jsonl`，与其他目录解耦；修改某目录内的单个文件只重写该目录的小分片。
2. **零级联改写**：分片内仅存相对文件名，父目录改名或移动时无需批量重写子目录索引内容。
3. **自包含与可移植**：拷贝或移出任意子文件夹，自带的 `.files.jsonl` 与 `.config.yaml` 仍保持可用。
4. **明文与 AI 友好**：纯文本 JSONL，AI Agent 与排查脚本可直接阅读，无二进制黑盒锁定。
5. **故障隔离与无全局写锁**：单个分片损坏只影响该目录，多目录并发写入不争抢同一份全局文件锁。

---

## 三、派生 SQLite 读模型与 `.files.jsonl` 的分层

`.daydayos/dbase.sqlite`（以及由并发重构拆出的项目级引用图 `.daydayos/refs.sqlite`，见 `rules.py`）是严格意义上的 **派生只读加速层（CQRS 读模型）**：

```
磁盘 .md / .dbase（唯一真源）
        ↓ reconcile_index（客户端触发、单飞、幂等）
每目录 .files.jsonl（自治分片缓存、局部读取与可移植边界）
        ↓ sync_from_scope（按分片增量同步，删除/损坏自动重建）
.daydayos/dbase.sqlite（docs / refs / meta，专服务 .dbase 查询、关联 JOIN、聚合与分页）
.daydayos/refs.sqlite （项目级反向/出链引用图）
```

- 任何时候删除 `.daydayos/dbase.sqlite` 甚至文件损坏，下次查询自动从 `.files.jsonl` 增量重建，绝不修改用户 `.md` 或 `.files.jsonl`。
- 与早期将 `query.sqlite` 混称不同，当前仓库代码已定名为 `.daydayos/dbase.sqlite`（见 [query_index.py](../../plugin/dashboard/doc_store/query_index.py) 与 [rules.py](../../plugin/dashboard/doc_store/rules.py)）。

---

## 四、公式的三类作用域与计算位置决策

讨论结论：**放弃 Notion 公式语法与前端全量计算，收敛为单一后端计算真源**（`POST /projects/{id}/dbase/query`）。

| 作用域 | 定义 | 归属 | 原因 |
| --- | --- | --- | --- |
| 行内公式 | 纯函数 `f(row)`（如 `单价 * 数量`、条件分级、字符串拼接） | 后端（未来可按需做前端编辑实时预览，但真源在后端） | 统一类型强转、空值/除零语义与报错口径，避免前后端结果不一致 |
| 跨表关联与引用 | `relation` / `rollup` | **必须后端** | 需要跨文件夹 `JOIN refs` 与 `GROUP BY`；前端不具备全库分页数据 |
| 全表聚合 / 分组 / 分页 | `count` / `sum` / `avg` / `min` / `max`、分组计数、排序、分页 | **必须后端** | 一旦开启后端分页，前端手上只有当页行，不可能算出准确全表汇总 |

---

## 五、本地优先查询与公式引擎选型对照

### 5.1 存储与分析引擎

| 方案 | 优势 | 劣势 | 本项目取舍 |
| --- | --- | --- | --- |
| **SQLite（Python 标准库）** | 零外部依赖、跨平台开箱即用、单文件可丢弃重建、事务与索引成熟、JSON1 支持 | 无原生 JSONLogic、极大规模 OLAP 弱于 DuckDB | **采纳**：个人/团队本地目录规模（百～数万行）完全够用，零安装负担 |
| **DuckDB** | 列式聚合与窗口函数极强 | 额外二进制依赖较大、小库冷启动与内存占用高于 SQLite、并发写模型偏批处理 | 暂不采纳；若未来出现十万级以上分析报表再评估 |

### 5.2 规则 / 公式表达式引擎

| 方案 | 优势 | 劣势 | 本项目取舍 |
| --- | --- | --- | --- |
| **JSONLogic** | 结构化 JSON、天生适合序列化与跨语言校验、无代码注入风险 | 不适合人手写复杂财务/字符串公式 | **采纳（筛选条件）**：与结构化筛选树并存 |
| **ANTLR4（单 `.g4` 语法 → Python + TS）** | 前后端共享同一套语法（类似 Baserow / Undb），标准化为飞书/Excel **`[字段名]` & `[关联].[目标字段]`**（兼容旧 `prop("...")`、`=`/`==`、`!=`/`<>`、`AND`/`&&`、`OR`/`||`、`NOT`/`!`、`&` 拼接、可选前导 `=`、`IF`/`IFS`/`SWITCH`/`COALESCE`/`ISBLANK` 等 50 个函数），编辑框实时校验与后端执行 100% 一致 | 构建期需要 Java + `antlr` 4.13.2 生成代码；运行时随插件打包纯 Python `antlr4-python3-runtime==4.13.2`（`doc_store/_vendor/antlr4/`，零 C 扩展、跨平台）和 npm `antlr4@4.13.2` | **已全面落地（2026-12-23）**：[DbaseFormula.g4](../../scripts/formula/DbaseFormula.g4) → [formula_engine.py](../../plugin/dashboard/doc_store/formula_engine.py) & [formula-antlr/index.ts](../../src/features/bases/formula-antlr/index.ts) |
| **Restricted Python AST 白名单** | 零新依赖 | 与飞书/Notion 原语法不一致 | **已替换**：已被 ANTLR4 `formula_engine.py` 取代 |
| **CEL（Common Expression Language）** | 强类型、非图灵完备、Google 开源规范 | 偏程序员语法，Python 生态不如 Go/Java 成熟 | 不采纳 |
| **JSONata** | 适合 JSON 树查询与变换 | 语法学习成本高、Python 实现非官方主流 | 不采纳 |
| **HyperFormula / Formula.js** | 贴近 Excel 语法与单元格依赖图 | 偏前端 JS 运行时，面向表格坐标而非文档 frontmatter，引入重依赖 | 不采纳（不符合后端统一计算目标） |

### 5.3 关于「SQLite 是否原生支持 JSONLogic」

**不支持。** SQLite 只内置 JSON1（如 `json_extract`），没有原生 JSONLogic 算子。

当前实现策略：
- 先用 SQL 按 `target_folders`、`ext` 与 `refs` JOIN 精准裁剪候选行；
- 再在 Python 侧对候选行执行结构化筛选树 / 基础 JSONLogic 过滤、公式求值、排序、分组、汇总与分页；
- **后续演进路径**：若单表达到数万行成为瓶颈，再增加「JSONLogic / 结构化筛选 → 参数化 SQL `WHERE json_extract(...)`」下推层。

---

## 六、YAML Frontmatter 类型强转与脏数据策略（含 2026-12-23 Bug 修复）

基于 Markdown frontmatter 存储属性的核心难题是「无强约束写入与各种隐式类型猜测」。已确认策略为 **Schema-on-Index（索引期按当前 `.dbase` schema 强校验投影，不篡改用户 `.md`）**：

1. **禁止破坏性隐式猜测**：`_SafeFrontmatterLoader` 保留安全原始值，日期/数字/布尔按当前 `.dbase` 字段定义显式转换（如 `"2500.5"` → `2500.5`、`"true"` → `true`）。
2. **显式上报但不崩溃**：所有类型错误、非法日期（如 `2026-13-45`）、布尔伪造数字（`true`）、未定义选项都写入 `fieldErrors[]`（含 `path` / `field` / `raw` / `reason`），不暗改原文、不中断整表查询。
3. **类型不兼容失败值必须降级为 `null`（2026-12-23 修复）**：
   - **修复前 Bug 1**：`单价: true`（`number` 字段）报 `expected number, got boolean` 却仍把 `True` 放进计算环境，导致 Python 算出 `True * 1 == 1`，污染 `原价小计`、`实付总额` 与汇总 `sum`/`count`。
   - **修复前 Bug 2**：`单价: "免费"`（`number` 字段）报 `invalid number: '免费'` 却仍把 `"免费"` 放进计算环境，导致 `"免费" * 2 == "免费免费"` 并触发 `round("免费免费", 2)` 的次生报错 `type str doesn't define __round__ method`。
   - **修复方案**：
     - `_coerce_value` 中，`number`/`checkbox`/`date`/`datetime`/`text` 校验失败，以及 `select`/`status`/`multi_select`/`relation` 发生结构类型错误（如非字符串、非列表）时，返回值统一改为 `None`（原始脏值仍完整保留在 `fieldErrors[].raw`；`select`/`status`/`multi_select` 中合法字符串但不在 `options` 内的值保留原字符串用于显示和分组）。
     - `eval_formula` 新增 `_is_real_number` 守卫（显式排除 `bool`、`NaN`、`Inf`）：`+ - * / %`、一元 `+/-`、`round()`、`abs()` 遇到布尔或非数值输入返回 `None`（`+` 仍允许纯字符串拼接与纯列表拼接），确保布尔与文字绝不会静默参与数值运算。

---

## 七、去 `.obsidian` 全库扫描、N+1 消除与客户端对账体系

### 7.1 三类独立对账任务（无 Python 后台定时器）

- `POST /projects/{id}/docs/reconcile/index`（客户端 60s）：目录/文档 `.files.jsonl` 分片索引、补 `_id`、同名跟随；
- `POST /projects/{id}/docs/reconcile/trash`（客户端 5m）：`.trash` 索引维护（无变化不写盘、不刷 `updatedAt`）；
- `POST /projects/{id}/docs/reconcile/dbase`（客户端 10m）：全局 `.<stem>_dbase_config/` 重复检测、移走找回、旧排序迁移。
- `POST /projects/{id}/docs/dbase/ensure` 严格退化为 O(1) 单库检查（不扫树、不查重）；前端 `DocSync.tsx` 错峰串行启动 `index → trash → dbase`，隐藏页暂停。

### 7.2 范围化 `/scan` 与去 `.obsidian`

- 移除 `plugin_api.py` 向上查找 `.obsidian` 目录并回退整项目根的旧逻辑；
- `POST /projects/{id}/scan` 改走 `scan_dbase_scoped(...)`，仅扫描 `.dbase` 自身声明的 `schema.sources`、`schema.properties[].folder`、字面 `file.folder` / `file.inFolder(...)`、`views[].filters` 与默认同名目录，支持 `knownSignature` 未变化短路。

### 7.3 聚合会话接口与按需加载

- 新增 [sessions_api.py](../../plugin/dashboard/sessions_api.py)（短连接 `mode=ro` 读取，不占 Hermes 全局 24 连接读池）：
  - `GET /sessions`：单次跨 profile 聚合分页/过滤/搜索/ETag 304，`source IN (...)` 命中索引大幅压降 `diet-supervisor`（24,921 行、24,914 cron）类巨库耗时，按 `(db_mtime_ns, db_size, wal_mtime_ns, wal_size)` 缓存 + 单飞锁，仅对当页取 `messages` 预览；
  - `POST /projects/{id}/sessions`：单项目合并原生与目录会话分页；
  - `GET /workspace/bootstrap`：一次启动拉取所有 profile 的 `projects.db` 与活跃群聊。
- 前端：
  - `对话` Tab 与 `快速访问` 改走 `useAggregatedSessions`（取消 10s × 49 轮询，插件缺失 404/405 回退 `useSessionIndex`）；
  - 快速访问固定项目默认收起（状态存 `localStorage`），仅对展开的项目发 1 次 `POST /projects/{id}/sessions`；
  - `ResidentTabEditors` 改为按激活懒挂载，`useVault` 新增模块级单飞缓存、修复 `lastLoadedAt === 0` 焦点掐断重发风暴并接入 `knownSignature`；`BaseView` 冻结后台非激活标签的一切副作用。

---

## 八、实测基准与永久示例夹具

### 8.1 2026-12-23 本机真实数据实测（`01:42` 插件安装版，修改前 → 后）

| 场景 | 改造前 | 改造后 |
| --- | --- | --- |
| `scan_dbase_scoped(06 学生管理.dbase)` | `1.91 MB / 3,731 files / 615ms` | `92.1 KB / 51 files / 142.0ms`（未变：`126 B / 11.1ms`） |
| `query_sessions`（46 profiles） | 49×2 RPC 阻塞读池 | 冷查 `1032.2ms` / 热查 `29.9ms`（`total=472`, `errors=0`） |
| `query_project_sessions(personal-assistant)` | 5×49 `cwd_prefix` 并发 | `2.8ms`（`total=27`, `page=5`） |
| `workspace_bootstrap`（46 profiles） | 49×2 WS RPC | `111.6ms`（`projects=11`, `groups=3`, `errors=0`） |
| `children_page(独立教师工作台(演示版))` | `43.58ms` | 冷 `3.69ms` / 热 `0.57ms` |
| Gateway 读池告警（`PID 91212`） | 持续 `read pool at capacity` | 0 条（`01:43` 挂载后），CPU `4.7%` / MEM `1.2%` |

### 8.2 永久保留的示例与回归夹具

已从临时目录迁回仓库统一样例目录：[文件类型样例/26-公式数据库/](../../../文件类型样例/26-公式数据库/)（长期保留，请勿删除），包含：
- `客户档案.dbase` + `客户档案/{张伟.md, 李娜.md}`
- `订单公式测试.dbase`（`folder: ./客户档案`）+ `订单公式测试/{01..07}.md`（覆盖链式公式、除零保护、缺省 `coalesce`、非法数字/布尔/日期/选项、布尔伪造数字、退货负数与 `**` AST 沙箱拦截）
- 2026-12-23 修复后复测通过：`ROW 04` 与 `ROW 06` 的 `单价`/`原价小计`/`折后金额` 均为 `null`、零次生 `round()` 错误、`原价小计.count == 5`、`原价小计.sum == 15600.5`、`实付总额.sum == 12135.1`、`JSONLOGIC_PAID_GE_1000` 命中 `01` 与 `03`；`npm run test:plugin` **139/139 通过**。

---

## 九、落地进度与后续演进（2026-12-23 已完成 ANTLR4 + `.dbase` 关联视图 + 编辑器升级）

1. **后端 ANTLR4 公式引擎 + `.dbase` 跨表关联 schema**：
   - 统一语法真源：[DbaseFormula.g4](../../scripts/formula/DbaseFormula.g4)（标准化 `[字段名]` 与 `[关联].[目标字段]`，不混用 `{字段名}`；兼容旧 `prop("...")`、可选前导 `=`、`=`/`==`、`!=`/`<>`、`AND`/`&&`、`OR`/`||`、`NOT`/`!`、`&` 文本拼接、`+` 严格纯数字相加），通过 [gen-formula-parser.mjs](../../scripts/gen-formula-parser.mjs) 生成 Python/TS 双端解析器（ANTLR 4.13.2）。
   - 纯 Python 运行时 `antlr4-python3-runtime==4.13.2`（144 KB，零 C 扩展、跨平台）已随插件打包至 `plugin/dashboard/doc_store/_vendor/antlr4/`，不受宿主 Hermes `pm` 状态影响。
   - [formula_engine.py](../../plugin/dashboard/doc_store/formula_engine.py) 替换旧 Python AST，支持 50 个大小写不敏感函数（惰性 `IF`/`IFS`/`SWITCH`/`COALESCE`/`AND`/`OR`）、严格 `_is_real_number` 数值守卫、中文标点/括号/`**` 友好报错；[query_index.py](../../plugin/dashboard/doc_store/query_index.py) 支持 `[关联].[字段]`（最多 2 跳）批量查询并按目标 `.dbase` schema 强转。
   - [plugin_api.py](../../plugin/dashboard/plugin_api.py) 新增 `POST /projects/{id}/dbase/formula/preview` 供编辑器实时预览。
   - **`.dbase` → `.dbase` / `view` 关联**：`schema.properties[]`（`type: relation`）新增 `database`（Markdown 链接或相对路径）和可选 `view`（保留 `folder` 兼容回退）；[dbase_refs.py](../../plugin/dashboard/doc_store/dbase_refs.py) 提取 `property_database` 并在目标 `.dbase` 重命名/移动时自动改写；前端 [FieldEditor.tsx](../../src/features/bases/fields/FieldEditor.tsx)、[relations.ts](../../src/features/bases/model/relations.ts)、[PropertyCell.tsx](../../src/features/bases/components/PropertyCell.tsx) 支持选择目标 `.dbase`/视图并按目标筛选条件过滤候选项。
2. **前端公式编辑器体验升级**：
   - [formula-antlr/index.ts](../../src/features/bases/formula-antlr/index.ts) + [FormulaField.tsx](../../src/features/bases/fields/FormulaField.tsx) 接入 ANTLR4 TS 实时校验、中文标点/缺失括号提示、`[` 当前字段补全、`[关联].` 跨表 schema 字段补全、分类函数面板（搜索 + 光标定位插入）、快捷运算符、示例记录选择与防抖后端预览。
3. **验证与示例**：
   - [26-公式数据库/订单公式测试.dbase](../../../文件类型样例/26-公式数据库/订单公式测试.dbase) 已升级为 `[字段名]` 风格、绑定 `客户` 到 `[客户档案](./客户档案.dbase "id:01MAGZYW1MKJ9E77")`（`view: 全部客户`），新增 `[客户].[客户等级]`、`[客户].[城市]` 跨表公式与 `IFS`/`&` 示例。
   - 验证：`npm run typecheck` 通过、`vitest` 8 文件 **126/126 通过**、`npm run build` 通过、`test:plugin` **140/140 通过**（修复 `[客户].` 末尾报错文案后重跑）。
3. **单列增量公式求值与编辑补全修复（2026-12-23 第二轮）**：
   - **修复新增公式列不刷新/竞态读旧盘**：此前 `BaseView.tsx` 的 `schemaQuerySig` 包含 `item.formula`，在 `LiveFileSession` 防抖落盘前就触发整表 `POST /dbase/query`，导致读到旧 `.dbase` 并缓存；同时 `baseDataVersion` 包含 `vault?.paths.length ?? 0` 会导致初次 `/scan` 返回时多发一次 `/dbase/query`。
   - 现改为 `nonFormulaSchemaSig` 排除公式列、`baseDataVersion` 移除 `vault?.paths.length`；`query_dbase` 返回 `formulaExprs` 供前端 diff；[query_index.py](../../plugin/dashboard/doc_store/query_index.py) 新增 `eval_formula_column` 并挂载 `POST /projects/{id}/dbase/formula/eval-column`（直接读 `dbase.sqlite` 已索引行与内存表达式，不重扫、不重算其他列）；[BaseView.tsx](../../src/features/bases/BaseView.tsx) 以 `baseDataVersionRef` 防过期响应覆盖，增量合入 `formulaPatches`。
   - **修复编辑器补全体验**：[FormulaField.tsx](../../src/features/bases/fields/FormulaField.tsx) 补齐输入字母触发函数名自动补全（`函数补全` listbox）及光标位于 `FUNC(...)` 内时的实时参数签名提示栏（`函数参数提示`）；[notion.css](../../src/features/bases/styles/notion.css) 将 `.base-formula-ac` 从 `position: absolute` 改为文档流内联展开，避免被 `.base-popover`（`overflow: auto; max-height: 420px`）裁切遮挡。
   - 验证：`npm run typecheck` 通过、`test:plugin` **141/141 通过**、`vitest` 8 文件 **128/128 通过**、`npm run build` 通过；插件已重装至 `~/.hermes/plugins/daydayos` 并同步 45 个 profile（待用户确认是否中断活跃会话后重启 Gateway）。
4. **弃用 Obsidian 顶层 `formulas:` 与补齐 `JOIN` / `UNIQUE` / `COMPACT`（2026-12-23 第三轮）**：
   - [formula_engine.py](../../plugin/dashboard/doc_store/formula_engine.py) 与 [formula-antlr/index.ts](../../src/features/bases/formula-antlr/index.ts) 新增 `JOIN(list, sep?)`、`UNIQUE(list, ...)`、`COMPACT(list, ...)`（自动跳过空值/空白，兼容 `bool`/数字与不可哈希对象去重），函数总数由 50 增至 53。
   - **移除旧顶层 `formulas:` 支持**：删除 `src/features/bases/fields/FormulaRow.tsx`，清理 `FieldsMenu.tsx`、`FormulaField.tsx`、`NewField.tsx`、`RecordPanel.tsx`、`fieldIcons.ts`、`derive.ts`、`schema.ts`、`CsvTools.tsx`、`FilterMenu.tsx`、`SortMenu.tsx` 中全部 `base.formulas` 与 `formula.<name>` 分支；[rollup.ts](../../src/features/bases/model/rollup.ts) 改为生成 ANTLR4 `[关联].[目标]` + `JOIN`/`UNIQUE`/`COMPACT`/`SUM`/`AVG`/`MIN`/`MAX`/`LEN` 表达式并直接写入 `schema.properties`（`type: formula`）。保留 `formulaPatches` 与单列 `eval-column`。
   - **迁移现有 `.dbase`**：`~/workspace/personal-assistant` 下 8 个 `05 班级管理/*/班级学生名单.dbase` 全部迁为 `schema.properties`（`type: formula`，`JOIN([学生].[...], "、")`），移除顶层 `formulas:` 与 `formula.<name>` 视图键，逐一实测 0 公式错误（跳过 `.trash/课时日历.dbase`）。
   - **补齐高阶集合函数 `MAP` / `FILTER` / `REDUCE`（53 → 56）**：[DbaseFormula.g4](../../scripts/formula/DbaseFormula.g4) 在 `atom` 中加入 `IDENT # VarExpr` 并重新生成 Python/TS 双端解析器；[formula_engine.py](../../plugin/dashboard/doc_store/formula_engine.py) 以惰性求值实现 `MAP(列表, 表达式)`、`FILTER(列表, 条件)`、`REDUCE(列表, 初始值, 表达式)`（内绑 `current`、`index`，`REDUCE` 另绑 `acc`；单值视作单元素列表、`null` 视作空列表；限单次 500 项、累计 2000 步）；前后端均做作用域校验，禁止在循环外使用 `current`/`index`/`acc` 并提示未加方括号的裸标识符。
   - **补齐局部变量 `LET`（56 → 57，放弃引入完整 JS 运行时）**：扩展 `DbaseFormula.g4` 的 `IDENT` 支持中文字符（`\u4e00-\u9fff`，与全角标点区间完全隔离），重新生成双端解析器；前后端实现 `LET(变量名, 值, ..., 返回表达式)`（奇数参数 ≥ 3、支持顺序引用前置变量、词法作用域覆盖与恢复、拦截自引用与方括号/引号变量名），裸未绑定中文词（如 `单价 * 2`）直接提示改用 `[单价]`。
5. **后续可选收口项**：
   - JSONLogic → 参数化 SQL `WHERE` 下推（单表达数万行时再引入）。
   - 视图筛选/排序宿主仍借用 `@type32/obsidian-bases-parser`，后续按需彻底收口。
