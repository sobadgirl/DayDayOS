---
_id: 01MAH1PEM3BS5Z19
---
# 目录分片缓存与双 SQLite 派生索引设计（`refs.sqlite` / `dbase.sqlite`）

> **2026-12-25 更新：** `refs.sqlite` 已合并入本机派生库 `~/.daydayos/db/<项目编号>/index.sqlite`（Windows `%LOCALAPPDATA%\DayDayOS\db\<项目编号>\`），`.files.jsonl` / `.files.index.jsonl` 升至 `VERSION = 4` 并新增 SHA-256 `"指纹"` 字段；`dbase.sqlite` 保持原样不动。旧模块 `doc_store/refs_index.py` 保留为指向 `doc_store/file_index.py` 的兼容包装。详见 [项目检索：文字匹配与语义检索](project-search-and-semantic-retrieval.md)。

更新：2026-12-23。状态：**核心实现已落地**（`doc_store/dbase_refs.py`、`doc_store/refs_index.py`、`index.VERSION = 3`、`query_index.py` 改名 `dbase.sqlite`、`moves.py` `.dbase` 改名改写；插件单测 `139/139` 通过，详见末节验证状态）。本文沉淀设计动机、实测基线、规模估算、方案取舍与实现边界。

## 一、背景与要解决的两个问题

1. **`.dbase` 改名或移动目录后，过滤条件与路径引用不跟着变**
   - `index.py` 此前对 `.dbase` 直接早退（不提取任何引用）；`scope.py` 的 `link_targets` 只跟踪 Markdown `出链` 中的文件路径，没有“目录 → 引用它的 `.dbase`”或“`.dbase` → `.dbase`”反向索引。
   - `moves.py` 的 `plan_moves()` 只把 `is_markdown(source.name)` 放进自身候选，外部引用者也只查 `link_targets`；`rewrite_all()` 只认识 Markdown `[label](path)` 链接，`apply_moves()` 只调用 `dbase_config.sync_config_key`。
   - 于是顶层 `filters`、`views[].filters`（含 `file.inFolder("...")`、`file.folder == "..."`、`startsWith`、`contains`）、`schema.sources`（目录路径、`.dbase` 引用）与 `schema.properties[].folder`（如 `./项目`）在改名/移动后全部失效；且此前 `query_index.py` 也未识别 `views[].filters` 与 `file.inFolder("...")`。

2. **嵌套项目（`A ⊃ B`）下的缓存复用与职责不清**
   - 项目 `A` 的某个子目录本身可以是独立项目 `B`（有自己的 `B/.daydayos/`）。当 `B` 改动了文件并更新了索引，`A` 并不知道 `B` 内部的私有 SQLite 发生了什么变化；如果 `A` 回到项目时重新逐篇解析 `.md`/`.dbase` 源码提取引用，开销巨大。
   - 原先 `.daydayos/query.sqlite` 命名过于笼统：它服务于 `.dbase` 结构化查询（schema 强转、公式、聚合、分页、关联 JOIN），并不是项目级引用维护索引。

## 二、本仓库实测基线与规模估算

### 2.1 本机实测（macOS / Python 3.10.13 / 当前工作区）

工作区扫描规模：524 个目录、3,830 个文件、516 篇文档（`6,211.8 KB` 原始文本，平均约 `12 KB/篇`，`2,688` 条本地链接）；现有 `.files.index.jsonl` 共 465 个分片，其中 **380 个（81.7%）`docs: 0`**。

| 操作 | 实测耗时 | 单项均耗 | 说明 |
| --- | ---: | ---: | --- |
| 直接扫盘 + 解析全部 `.md`/`.dbase` 提取引用 | **1,688.3 ms** | **3.272 ms/篇** | `index.py` 现行解析路径（含 `view_fields`/`outgoing`/`tags`/`properties`） |
| 只读含文档的 85 个 `.files.jsonl` 分片（复用已提取引用） | **22.0 ms** | **0.043 ms/篇** | **比直接解析快约 76.7×** |
| 读全部 465 个 `.files.jsonl` 分片（含 380 个空文档分片） | 96.8 ms | 0.21 ms/分片 | 含大量纯代码/资源目录，慢于只读文档分片 **4.4×** |
| 纯 `os.walk` 目录扫描 | 29.0–67.5 ms | ~0.055 ms/目录 | 比逐个打开 465 个分片文件更快 |
| 对 516 篇文档只做 `stat()`（热缓存） | 1.52 ms | 0.0029 ms/篇 | 仅比对 `(mtime, size)` 成本极低 |

> 注：实测时磁盘分片为 `版本: 1`，本轮升级到 `VERSION = 3` 后下次对账会一次性重建干净。

### 2.2 几万～几十万量级估算（基于上述单价，热缓存本地 NVMe SSD、单线程 Python）

| 文档篇数（总文件数按约 15% 文档占比） | 直接解析源码提取引用 | 读含文档分片复用引用 | 仅 `stat()` 比对变化 | 全量驻留 Python 字典估算 |
| --- | ---: | ---: | ---: | ---: |
| 1 万篇（~6.7 万文件） | ~33 s | ~0.4 s | ~0.03 s | ~60–180 MB |
| 5 万篇（~33 万文件） | ~2.7 min | ~2.1 s | ~0.15 s | ~300–900 MB |
| 10 万篇（~67 万文件） | ~5.5 min | ~4.3 s | ~0.3 s | ~0.6–1.8 GB |

- **冷缓存 / Windows 杀软 / HDD** I/O 耗时可能放大 3–10×；**iCloud / OneDrive / SMB 网络盘**可能放大 10–100×。
- **POSIX/APFS 边界**：原地修改 `.md`/`.dbase` 正文**不会改变父目录的 `mtime`**，只有新建/删除/改名子项才会。因此外部编辑器（Finder / VS Code / Git）改了正文仍需 `stat` 比对或系统文件监听才能感知。

## 三、方案取舍：为什么用“分片缓存 + 双可丢弃 SQLite”

| 方案 | 优点 | 缺陷 |
| --- | --- | --- |
| 每次重扫并解析 `.md`/`.dbase` | 无缓存一致性问题 | 解析慢约 **77×**；10 万篇文档分钟级 |
| 仅靠目录分片 `.files.jsonl` 合并到内存 | 嵌套项目共享解析成品；移动子树不破坏相对名 | 查反链/改名影响需读全部分片且内存线性增长；无指纹清单时仍需打开全部小文件；抓不到外部 Finder 改动 |
| 仅建单项目 SQLite（取消分片） | 启动 $O(1)$、反查 $O(\log N)$、内存有界 | 嵌套项目 `A ⊃ B` 无法共享 `B` 已解析好的引用，`A` 仍要重解析 `B` 的源文件 |
| **本方案：分片缓存 + 指纹清单 + 双 SQLite（`refs.sqlite` / `dbase.sqlite`）** | 复用解析成品（~77×）、天然打通 `A ⊃ B`、按清单跳过未变分片与 `docs:0` 目录、反查毫秒级、两个 SQLite 职责清晰且均可随时删掉重建 | 外部改动仍靠 `scandir`/`stat` 对账（或后续 FSEvents/watchdog）兜底；多一份可丢弃派生文件 |

```mermaid
flowchart TD
    SRC["磁盘源文件 (.md / .dbase)\n唯一真源"]
    SHARD["目录分片 (.files.jsonl, v3)\n跨嵌套项目 A⊃B 共享已解析引用\n(.md 出链/嵌入 + .dbase 引用)"]
    MAN["项目根清单 (.files.index.jsonl, v3)\n每分片带 mtimeNs / size / rev\n头部带汇总 rootHash"]
    REFS[".daydayos/refs.sqlite\n项目级引用图与反向影响索引\n(shards / nodes / refs / meta)"]
    DBASE[".daydayos/dbase.sqlite\n.dbase 结构化查询读模型\n(原 query.sqlite)"]
    MOVE["moves.py / backlinks / 图谱"]
    QRY["POST /projects/{id}/dbase/query"]

    SRC -->|"仅对 mtime/size 变化文件解析"| SHARD
    SHARD -->|"记录分片指纹"| MAN
    MAN -->|"仅读取 rev 变化且 docs > 0 的分片"| REFS
    SHARD -->|"增量同步"| DBASE
    REFS --> MOVE
    DBASE --> QRY
```

### 两个 SQLite 的职责与命名边界

| 文件（均位于 `<项目根>/.daydayos/`） | 负责什么 | 模块 | 是否可删 |
| --- | --- | --- | --- |
| **`refs.sqlite`**（新增） | 项目级引用关系、`.md`/`.dbase` 反向链接、改名/移动受影响候选查找、知识图谱底座 | `doc_store/refs_index.py` | 是（从 `.files.index.jsonl` + `.files.jsonl` 增量重建） |
| **`dbase.sqlite`**（由 `query.sqlite` 改名） | `.dbase` 结构化查询读模型（schema 强转投影、`fieldErrors`、关联 JOIN、公式、分组、聚合、分页） | `doc_store/query_index.py` | 是（从分片增量重建） |

两者均为**可随时删除或损坏自动重建的派生缓存**，不是新的业务真源（符合根 `AGENTS.md` 边界）。`scripts/plugin.mjs` 在打包时同时跳过 `dbase.sqlite*`、`refs.sqlite*` 与旧 `query.sqlite*`。

## 四、关键设计细节

### 4.1 分片与清单升级（`index.py`, `VERSION = 3`）

- `.dbase` 条目提取 `"引用"` 数组（保持 `"出链"` 专属于 Markdown 链接）：
  - `schema.sources`（列表或旧 `{primary, others}` 形态）：文件夹路径、`glob`（`*`/`?`）、`re:...` 正则、`.dbase` 活引用（裸路径或带 `id:` 的标准 Markdown 链接）。
  - `schema.properties[].folder`：关联/附件字段目录（记录 `field`）。
  - 顶层 `filters` 与 `views[].filters`（递归遍历 `and`/`or`/`not` 及复合表达式 `&&`/`||`/`!`）：`file.inFolder`、`file.notInFolder`、`file.folder == / !=`、`file.folder.startsWith`、`file.folder.contains`。
  - **动态表达式不作静态引用、永不改写**：`file.folder == this.file.folder`、默认同名 `DBASE_FOLDER_FILTER`。
- `.files.index.jsonl` 每行新增 `mtimeNs`、`size`、`rev`（分片字节短 SHA-1；仅在 `mtimeNs`/`size` 变化时重算），文件头新增汇总 `rootHash`。
  - 修复了此前 `write_files_index` 只比较 `(dir, indexPath, count, docs)` 导致“文件内容/引用变了但文件数没变时清单不更新”的盲区。
- **保留非空非文档目录的 `.files.jsonl`**（兼容 `read_all_files` 与既有契约测试），但 **`refs.sqlite` 严格跳过 `docs == 0` 的分片**。
- **`scope.py` 一致性修复**：`reconcile_dbase_configs` 若为 `.dbase` 补写/更新了顶层 `config:` 键，会改变 `.dbase` 的 `mtime` 和 `size`。本轮新增 `_refresh_touched_folders()`，在 `_refresh()` 与 `reconcile_dbase()` 结束后立即刷新被改写 `.dbase` 所在目录的分片、清单与 `refs.sqlite`，确保嵌套项目 `A` 随后对账可直接命中 `B` 的分片缓存而无需重解析。

### 4.2 `refs.sqlite` 表结构（`SCHEMA_VERSION = "1"`）

- `shards(dir, mtime_ns, size, rev, docs_count, updated_at)`：记录已同步的文档分片指纹；`rootHash` 与行数一致时零分片读取直接返回。
- `nodes(path, doc_id, folder, name, kind, mtime, size)`：`kind ∈ {'md', 'dbase'}`，建 `doc_id` 与 `folder` 索引。
- `refs(src_path, src_id, src_kind, ref_kind, target_kind, target, target_id, raw, field)`：
  - `ref_kind`：`link` | `embed` | `source` | `dbase_source` | `property_folder` | `filter` | `view_filter`
  - `target_kind`：`file` | `folder` | `dbase` | `glob` | `regex`
  - `target`：统一归一化为相对项目根的 POSIX 路径（根为 `""`；`glob`/`regex` 存原始模式）
  - 索引：`idx_refs_src_path`、`idx_refs_target`、`idx_refs_target_id`、`idx_refs_target_kind`
- `meta(key, value)`：`schema_version`、`root_hash`、`synced_at`

### 4.3 改名/移动同步（`dbase_refs.py` + `moves.py`）

1. `plan_moves()` 调用 `scope.refresh(auto=False, stamp=False)` 并确保 `refs.sqlite` 已同步；`scope.candidates_for_moves(moves)` 优先查 `refs.sqlite`（覆盖被移动路径本身、其子树、指向路径/子路径的引用、按 `doc_id` 的 `target_id` 引用以及匹配被移动目录的 `glob`/`regex` 源）。
2. `plan_moves()` 自身候选从 `is_markdown` 扩为 `is_document`，因此移动/改名 `.dbase` 本身时也会检查其相对路径（如 `folder: ./项目`）与字面过滤条件。
3. `rewrite_dbase()` 按 YAML 缩进分区（`filters`、`views[].filters`、`schema.sources`、`schema.properties[].folder`）做**保留注释、缩进、引号风格、换行与行内注释的局部替换**，绝不用 `yaml.dump()` 整文件重写。
4. 保留原有路径写法风格（`./`、`../`、相对项目根、绝对路径、项目目录名前缀）；Markdown 链接形式的 `.dbase` 数据源复用 `links.py` 的路径换算、显示名同步与 `id:` 保留逻辑。
5. 命中被移动目录的 `glob` / `re:...` 数据源**不自动改写**，而是在 `plan["skipped"]` 中明确提示（即使同一 `.dbase` 内其他字面条件已被改写也仍会提示）。
6. `query_index.py::resolve_dbase_folders()` 复用 `dbase_refs.extract_filter_folders()`，补齐 `file.inFolder("...")` 与无顶层 `filters` 时回退扫描 `views[].filters` 的能力。

## 五、外部改动与嵌套项目的同步路径

- **嵌套项目 `B` 改动文件**：`B` 更新自身 `.files.jsonl` 分片并刷新 `B/.files.index.jsonl`；`A` 对账时命中 `B` 的分片缓存（`mtime/size` 匹配），无需重解析 `.md`/`.dbase` 正文；`A/.files.index.jsonl` 更新变化分片的 `rev` 与 `rootHash`，`A/.daydayos/refs.sqlite` 仅重吃变化的那几个分片。
- **Finder / VS Code / Git 等外部改动**：外部工具不会更新 `.files.jsonl`，仍由 `reconcile/index` 的 `scandir`/`stat`（以及改名预览前的刷新）发现差异、重解析变化文件并流入分片与 `refs.sqlite`。

## 六、已知限制与后续演进

1. **未移除 `docs: 0` 分片文件本身**：目前为兼容 `read_all_files` 与既有契约测试，非空非文档目录仍会写 `.files.jsonl`；若后续非文档目录不依赖 `read_all_files`，可进一步瘦身为仅 `docs > 0` 目录写分片。
2. **外部正文编辑感知依赖对账/监听**：尚未接入 FSEvents/inotify/`watchdog`；未来接上系统文件监听后可把外部改动的发现降到毫秒级。
3. **`links.py` 单篇多遍扫描**：`index.py` 对 `.md` 依次调用 `view_fields`/`outgoing`/`tags`，重复跑 `mask_code`；冷启动全量解析可通过单遍合并进一步提速。
4. **遗留 `query.sqlite` 文件**：改名后新代码只读写 `dbase.sqlite`，旧目录中遗留的 `.daydayos/query.sqlite` 不会再被读取或写入，可安全手动删除。
5. **非原子多文件写入**：仍沿用写前 hash 校验 + 原子单文件写，不宣称跨多文件事务。
6. **待推进**：知识图谱 API / 前端展示可直接消费 `refs_index.graph_snapshot(root)`；真实 Hermes Gateway 重装插件后的端到端浏览器验收尚未执行。

## 七、验证状态

- **PLUGIN（AUTO）**：已新增 [test_refs_and_dbase_moves.py](../../tests/plugin/test_refs_and_dbase_moves.py) 并更新 [test_query_index.py](../../tests/plugin/test_query_index.py)，覆盖分片 `引用` 提取、清单 `rootHash`/`rev` 内容改动检测、`refs.sqlite` 跳过 `docs:0` 分片与删库重建、改目录名同步改写 `filters`/`views[].filters`/`file.inFolder`/`startsWith`/`schema.sources`/`properties[].folder` 与保留注释/动态表达式、`glob` 提示不误改、移动 `.dbase` 自身改写相对 `./项目`、嵌套项目 `A ⊃ B` 复用分片零重解析，以及 `query_index` 使用 `dbase.sqlite` 并支持 `views[].filters` `file.inFolder`。
- **实际运行结果**：见本轮交付说明与 [TRACEABILITY.md](../TRACEABILITY.md)。
- **未执行 / 边界**：需执行 `npm run plugin -- --install` 并重启 Hermes Gateway 后才在运行态生效；浏览器改名弹窗预览与真实大仓库（10 万级）压测尚未执行。
