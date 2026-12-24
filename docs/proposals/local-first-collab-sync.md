---
_id: 01MAEAE8WM72VK0A
---
# 本地优先 Markdown 多方编辑与 Y.js 协同架构方案

状态：方案定稿，阶段 3 / 阶段 2 / 阶段 1 契约桥接层按本方案推进（2026-12-22）。
关联文档：[文档存储与管理层](document-storage-layer.md)、[架构](../ARCHITECTURE.md)、[开发与契约检查](../../../tools/guides/development-and-contracts.md)。

## 1. 背景与两大核心难题

DayDayOS 面向的 Markdown 文档必须同时满足两个硬前提：

1. **本地文档优先（Local-first），支持离线使用，上线再同步。**
2. **多方编辑**：除了 DayDayOS 内的人类用户，还有**直接写整块/整篇的 AI Agent**，以及 **Obsidian、VS Code、Finder 等不受控外部软件**直接修改磁盘文件。

因此不能简单“套一层 Y.js”——CRDT 解决的是**同协议客户端之间的离线并发合并**，并不能直接吸收“无协议整份覆写磁盘”的外部改动。

## 2. 核心设计决策

1. **`.md` 永远是唯一落盘真源**：不把 `.yjs` 二进制状态混入用户项目目录让 Git 同步，避免产生“`.md` 和 `.yjs` 谁为准”的双真源撕裂。协同态与 `shadow` 基线只属于本机可重建的加速缓存。
2. **本地合并不用侵入式 `.git`，远程不搞双真源**：
   - 合并外部改动只借用 Git 背后的 **三方合并算法（`diff3`）** 与本机 **`shadow` 基线**，绝不偷偷在用户目录执行 `git commit / git merge`（不污染用户提交历史，也不要求项目是 Git 仓库）。
   - 追踪移动与改名依赖既有 `doc_store` 的文档 **`_id`**（`doc:<_id>` 作为稳定房间 ID），改名/移动不断房。
   - 若接入多人实时协同，**远程唯一真源 = Y.js 同步服务器**；Git 最多用作单向快照归档/发布，不做双向主主同步。
3. **写入者分级**：
   - **人（DayDayOS 内）**：字符级正文 op + 字段级属性 op（`origin: 'local'`）。
   - **AI Agent（自己体系内）**：不盲目整篇覆写磁盘，改走 `doc_store` 受控内容协议/CLI（`read` / `patch` / `set-prop`），带 `expectedVersion`（内容哈希）与 `origin: 'agent:<botId>'`。
   - **外部编辑器（Obsidian / VS Code / Finder）**：经过 **`EchoGuard` 防回声环 + `shadow` 基线 + 结构化 `diff3`**，无冲突时转成最小 `insert/delete` 与属性 op 注入；真冲突进入行内冲突块 UI 由用户拍板，绝不把外部覆写盲塞进 CRDT 拼出语义错乱的句子。
4. **严守 Hermes 源码红线**：不修改 `~/.hermes/hermes-agent`；新增能力只落在 `daydayos/plugin/`（官方插件机制）与 `daydayos/src/`；未来的 Y.js 实时同步服务器建议采用独立轻量 Node sidecar（如 `Hocuspocus` / `y-websocket`）。

```text
[人 · DayDayOS] ──(字段/字符 op)──┐
                                   ├──▶ [CollabRoomBridge / Y.Doc] ──(防抖单点导出)──▶ [磁盘 .md 真源]
[AI Agent] ──(doc_store patch)────┘                ▲
                                                   │ (EchoGuard + shadow + 结构化 diff3)
[Obsidian / VS Code / Finder] ──(直接写盘)──▶ [磁盘 .md]
```

## 3. 按 `3 → 2 → 1` 顺序实施

### 阶段 3：AI 文档内容操作协议与 CLI（先落地）

在既有 `doc_store`（查找、引用、移动、复制、排序、回收站）之上补齐内容读写层：

- **模块**：`daydayos/plugin/dashboard/doc_store/content.py`（并复用 `frontmatter.py` 新增 `set_frontmatter_key`）。
- **核心操作**（支持按 `--id <文档_id>` 或 `--path <路径>` 定位，强制 UTF-8 与敏感路径校验，写入前校验 `expectedVersion` = UTF-8 SHA-256 前 16 位）：
  - `read`：返回 `{ id, path, version, bom, newline, frontmatter, body, sections }`（标题章节跳过代码围栏）。
  - `patch`：原子应用结构化补丁列表（`replace_text`、`replace_section`、`append`、`set_prop`、`delete_prop`），拒绝修改/删除 `_id`，遇目标缺失、歧义或版本不匹配直接返回 HTTP `409`。
  - `set-prop`：仅修改或删除单个 YAML front matter 字段（不碰正文与其它字段）。
- **统一暴露**：
  - CLI：`python3 -m doc_store --root <dir> read|patch|set-prop ...`
  - 插件 API：`POST /projects/{project_id}/docs/content/read|patch|set-prop`
  - 日志：写入 `.daydayos/journal.jsonl`，记录操作者 `actor`、变更前后版本号与 op 摘要。
- **与阶段 1 解耦**：未来接入 Y.js 后，只需把 `patch`/`set-prop` 的落地端从“原子写盘”改为“提交 `origin: 'agent:<botId>'` 的协同事务”，AI 的 Skill 与 CLI 契约无需修改。

### 阶段 2：本地 `shadow` 基线、结构化 `diff3` 与防回声环

- **结构化三方合并**（`daydayos/src/features/live-file/structured-merge.ts`）：
  - 拆分 YAML front matter 与正文（保留 BOM、换行符与分隔线原文）。
  - YAML 属性按 **字段级** 三方合并：双方改相邻行上的不同属性自动无感合并；改同一属性才报冲突，且不拼出非法 YAML。
  - 正文沿用 `mergeThreeWay`（行级 `node-diff3`）。
  - 保护 `_id` 不被意外丢失。
- **最小增量 diff**（`daydayos/src/features/live-file/text-diff.ts`）：
  - 提供 `computeTextDiff(before, after)` 与 `applyTextOps(text, ops)`，优先裁切公共前后缀、对中间差异按行计算最小 `insert/delete`，便于保光标更新编辑器或转为 `Y.Text` 事务。
- **`shadow` 基线与防回声环**（`daydayos/src/features/live-file/shadow-store.ts`）：
  - `contentHash(text)`（跨端一致的确定性内容指纹）。
  - `EchoGuard`：记录近期本端写盘哈希（带 TTL），过滤自己写入触发的文件监听回声。
  - `ShadowBaselineStore`：记录上次与磁盘达成一致的 `shadow` 快照（可挂 `localStorage` 或内存存储，随重命名/移动 `move(oldKey, newKey)` 迁移）。
- **`LiveFileSync` 接线**：Markdown 文件自动升级为结构化三方合并，并支持可选 `shadow` / `echoGuard` 配置（默认兼容原有调用方）。

### 阶段 1：Y.js 协同契约、房间桥接与后续服务接入点

本轮在不引入未批准常驻服务与额外 npm 锁文件变更的前提下，先交付零依赖的可执行协议层与参考适配器（`daydayos/src/features/collab/collab-protocol.ts`）：

- **房间模型**：
  - `roomIdForDoc(docId, path)`：优先 `doc:<_id>`，无 `_id` 的标准文件退回 `path:<normalizedPath>`。
  - 状态拆分：`properties`（对应 `Y.Map`）与 `body`（对应 `Y.Text`）。
  - 来源标记 `CollabOrigin`：`local`、`agent:<botId>`、`external-disk`、`disk-flush`、`remote-peer`。
- **`CollabRoomBridge`**：
  - 打通 `applyLocalEdit`、`applyAgentPatch`（直接复用阶段 3 的 op 语义）、`ingestExternalDisk`（先过 `EchoGuard`，再经 `shadow` + `mergeStructuredMarkdown` 判冲突，干净合并后仅注入最小 `TextOp`/`PropOp`）、`flushToDisk`（序列化写盘并更新 `shadow` 与 `EchoGuard`）。
  - 提供 `InMemoryCollabDoc`（支持多端离线增量同步与按 `origin` 独立撤销的参考实现），用于验证完整闭环。
- **后续引入真实 Y.js 生态的精确接线点**（待明确部署实时协同服务时执行）：
  1. 前端安装 `yjs`、`y-codemirror.next`、`y-indexeddb`，编写 `YjsCollabDoc` 实现 `CollabDocAdapter`（`Y.Map('properties')` + `Y.Text('body')` + `Y.UndoManager` 跟踪 `local` origin）。
  2. 独立云端服务已整合为根目录兄弟项目 [daydayos-hub/](../../../daydayos-hub/README.md)（由原 `partnerhub/` 一次性更名演进，统一托管 `skill` / `profile` / `kb` / `template` / `project` 5 类资源）：FastAPI 主服务管账号、Hub 成员/订阅权限、文件清单、S3/MinIO 二进制对象存储与软锁/批注，并签发 `POST /api/v1/projects/{project_id}/sync-ticket`；`daydayos-hub/collab/` 已接入真实 `@hocuspocus/server` v4 + `yjs` + `@hocuspocus/extension-redis` + `pg`（追加式 `doc_updates` + 压缩单份 `doc_snapshots` 含 `rendered_markdown`，单容器 `Dockerfile` + `dev.docker-compose.yaml` 配套 PG/pgvector、Redis 与 MinIO）。
  3. 同步服务器可选定期/手动单向快照导出 commit 至远程 Git 作为只读历史备份。

## 4. 边界与已知限制

- DayDayOS 前端已安装 `yjs`、`y-indexeddb`、`@hocuspocus/provider` 并实现 [yjs-collab-doc.ts](../../src/features/collab/yjs-collab-doc.ts)（离线增量合并、来源独立撤销与 `CollabRoomBridge` 集成），`daydayos-hub/collab/` Hocuspocus v4 服务端与 FastAPI PG `ServerStore` 也已完成单测验证；但 `LiveCodeEditor` 实时多光标 UI 绑定（如 `y-codemirror.next`）与本机 OrbStack/Docker（PG/Redis/MinIO）多容器 `LIVE` 联调仍待执行。
- 文件系统的 `read → check → atomic_write` 仍非跨进程内核级原子 CAS；`expectedVersion` 大幅收窄并发窗口但不能宣称对任意外部进程 100% 原子互斥。
- `.dbase` 数据库文件不适合字符级 `Y.Text` 协同，后续若协同化应按记录/字段走 `Y.Map`。
- `doc-comments` 批注锚点在接入 `Y.Text` 时需迁至 Y.js `RelativePosition`。
