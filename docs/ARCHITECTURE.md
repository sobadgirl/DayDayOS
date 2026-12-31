---
_id: 01MA13XN7ZBNBZCS
---
# DayDayOS 架构

## 2026-12-31 · 单个助手的服务与 Windows 数据库路径

`BotSettingsPanel` 使用与安装引导共用的 `ProviderSetup`。安装固定指向默认助手，资料页将目录、授权、密钥、模型提交和回读绑定到目标助手。`BotProviderImport` 只传助手 ID 和所选项的短期标识。DayDayOS 插件的 `dashboard/provider_import.py` 注册 `POST /api/plugins/daydayos/providers/import-options` 和 `POST /api/plugins/daydayos/providers/import`。由本机私有工作台校验当前登录、直连、两个助手的归属、文件版本和目标冲突。授权信息留在 Hermes，通过原生接口保存。导入不改默认模型，需要另外提交并回读 `profiles.configure` 的结果。旧版插件没有这两个入口。

Hermes 1.1.2 的网关会先按请求里的 `profile` 选择助手并验证归属，`setup.runtime_check` 的响应不一定重复返回助手名。[模型检查](../src/features/setup/provider.ts)始终发送目标助手名。若响应带名字，必须一致。若命名助手的响应省略名字，还要在同一助手的 `model.options` 中确认该服务为当前服务。两种情况都核对运行模型、服务、授权及读回的保存值，拒绝备用服务和跨助手结果。

本机服务导入还要核对 Hermes 安装向导可能写出的 `custom_providers` 列表。仅接受能定位到唯一原始条目的服务，逐项核对地址、凭据和当前模型配置，继续限制为不带密钥和自定义请求头的本机地址。只借助原生接口给接收方增加连接，保留来源的原配置格式。

`src/features/bases/data/paths.ts` 在客户端按工作区根路径计算相对路径，Windows 扫描清单保留真实大小写，供查询、记录、模板与新建文件定位。库外绝对路径不回退到同名文件。路径处理不放宽 Electron 的文件访问权限。[契约及边界](qa/windows-desktop-base-bots.md)

Windows 的系统窗口按钮覆盖在网页区域上方。应用外框、沉浸工作区与固定定位的全屏阅读器共用 `--desktop-titlebar-height`，取窗口覆盖区高度，无系统值时使用 32 像素。其他平台不增加这个偏移。

聊天输入以当前 BOT 和运行时隔离目录、动作和回执。选择器和显示操作由客户端处理，原生表声明专用调用时按该方法执行。后台结果按任务所属会话回流，普通命令遵循原生执行和派发协议。命令表、各方法与限制见 [逐项对照与验证](qa/desktop-slash-results.md)。


## Bot 模式常驻主线与 `~/.daydayos/config.yaml`（2026-12-30）

- 全局客户端偏好文件 `<DAYDAYOS_HOME>/config.yaml`（默认 `~/.daydayos/config.yaml`，Windows `%LOCALAPPDATA%\DayDayOS\config.yaml`）保存 `chat_mode: bot | session`（默认 `bot`）。插件路由 `GET /api/plugins/daydayos/app-config` 与 `PUT /api/plugins/daydayos/app-config`（[plugin_api.py](../plugin/dashboard/plugin_api.py)）复用 `doc_store.settings` 读写并原子写盘，保留其余未知键（供未来桌面宠物等共享配置）。
- [primary-bot-chat.ts](../src/features/bot-mode/primary-bot-chat.ts) 统一封装 Hermes 规范 `"Bot Chat"` 会话（`profile = 'default'`，`title = 'Bot Chat'`）的定位与挂载（优先复用已有未归档行，否则走 `session.create { title: "Bot Chat" }` 由 Hermes 服务端原子去重并挂载 `conversations.ensure` → `session.resume`）。
- 首页与未来独立桌面宠物通过挂载同一 `LiveSession` 复用 Hermes 原生 `SessionEvents.fanout`（`FanoutTransport`）实现毫秒级双向推送同步（断线重连依赖 256 KB replay ring 及 `/messages?order=latest` 补齐；收起首页不发送销毁性 `detach`）。
- `bot` 模式下前端通过 `visibleBots` 与 `isHiddenInChatMode` 全局隐藏 `default` profile 及其全部普通会话，同时保留内部 `primaryBot` 供首页 `BotModeHomeView` 静默使用；`session` 模式完整保留原 `HomeView` 与全部现有行为，切换入口位于侧栏底部独立「设置」弹窗 `SystemSettingsDialog`（`HermesStatusPopover` 仅保留连接状态、诊断与二次确认启动/重启本机 Gateway）。

## 聊天输入框与原生会话

`HermesComposerApi` 从当前连接的 `profiles.list` 结果生成 BOT 候选，与 `complete.path` 或草稿的插件文件候选合并。补全与解析共用 [bot-mentions.ts](../src/features/chat-composer/bot-mentions.ts)。普通发送和排队走原来的 `prompt.submit`，`text` 保留可见正文，`api_text` 在展开后的模型输入中附上用户明确提及的账号。只有旧服务明确拒收这个字段才沿用原提交 ID 改用内联说明。超时和未知回执不重发。实时引导和群聊沿用各自的原生协议。

`AddMenu` 优先调用桌面目录选择器，后备走当前 profile 的目录浏览。新会话首条后端命令经 HomeView 或 ChatView 进入 App 创建流程，用创建结果中的运行时 ID 调用 `runCommand`。结果、提示和后续消息按 profile 与存储 ID 归属，只有后端要求发送时才提交返回的正文。

## 消息编辑与复制

[MessageList](../src/features/chat-messages/MessageList.tsx) 从公开消息提取提问，有结构化材料时按问题区间截取，旧记录沿用已有的附加上下文识别。复制回复只合并同气泡的正文，排除推理与工具步骤，流式生成期间隐藏复制入口。剪贴板写入成功后显示反馈，失败时提示手动选择。

[ChatView](../src/components/ChatView.tsx) 将提问写入当前会话草稿并聚焦，发送沿用原提交路径。草稿、附件、提交中或命令待确认等状态阻止回填。群聊只接入复制。历史记录由 Hermes 保管。

## 在新对话中分支

[MessageList](../src/features/chat-messages/MessageList.tsx) 用所选助手气泡最后一条有正文的已保存消息定位分支。分页和工具步骤合并会改变显示位置，因此只使用 Hermes 持久行号。缺少行号时停止，防止误复制整段会话。

聚合会话列表从各 profile 的原生库只读投影。在有 `model_config` 的版本，[列表查询](../plugin/dashboard/sessions_api.py)同时列出根会话和 `_branched_from` 指向本行父 ID 的分支，之后再统计、排序和分页。缺少该列时沿用根会话规则。隐藏行、普通子代理、压缩续段和损坏的子会话标记不会因这次放宽而出现。

[branchSession](../src/services/gateway/domain-api.ts) 核对原会话的 profile、revision 和 generation，调用 `session.mutate`，传入 `operation: branch` 和 `payload.through_message_id`。并发点击共用一次请求。同一连接中，回执不明时在同一位置重试会复用原请求 ID 和版本。核对原会话、操作和新会话 ID（`branched_session_id`）后，由 [App](../src/app/App.tsx) 更新列表，历史由 Hermes 提供。

普通对话沿原 BOT 打开子会话。项目与目录工作区保留当前路径并切换聊天栏。只有原页面仍在前台且允许离开时才自动切换；离开受阻时，原回复下方按钮改为打开已有分支，避免重复创建。

## Windows 图标与文件请求

[构建配置](../desktop/package.json)把同一份 ICO 用于 Windows 可执行文件和资源目录，开发模式从 build 读取。[窗口认证](../desktop/webapp-auth.mjs)仅对已认证本机窗口的 GET /api/fs/stat 在 401 时复核本机免登录条件和身份。并发请求共用一次认证，换到新会话后各自重新申请单次凭据。403、连接切换及保存请求均停止重放。[读取提示](../desktop/file-read-error.mjs)随桌面和插件一起分发，Web 也复用。

## 安装前的独立助手

[Doctor](../skills/daydayos-doctor/SKILL.md) 在能操作目标电脑的 AI 助手中运行。启动只需系统的 [sh](../skills/daydayos-doctor/scripts/preflight.sh) 或 [PowerShell](../skills/daydayos-doctor/scripts/preflight.ps1)。预检不执行发现的程序。助手按[安装要求](../skills/daydayos-doctor/references/hermes.md)补齐环境，实际运行 `hermes doctor` 及命令检查。原生 Windows 另在用户常用的 PowerShell 中运行[命令检查](../skills/daydayos-doctor/scripts/check-hermes.ps1)，核对首个解析结果与目标安装目录，区分进程、用户、系统 PATH。脚本只读，实际命令和诊断由助手在新窗口验证。

Hermes 通过后，[Node 检查脚本](../skills/daydayos-doctor/scripts/check.mjs)仅在 `--local` 时统计本地覆盖范围。`--origin` 单独匿名检查指定服务。助手按[安装顺序](../skills/daydayos-doctor/references/daydayos.md)调用[插件入口](../scripts/plugin.mjs)，验证服务器已经加载后再使用[桌面脚本](../scripts/desktop.mjs)或[插件命令](../plugin/__init__.py)。这是 Doctor 执行任务时的顺序，应用自身的构建脚本保持原样。

## 2026-12-28 Hermes v1.1.2 原生适配增量

- 同步上游标签 `v1.1.2`（`d8778557d325`）中的所用共享/选段代码；运行后端仍为 v1.0.0，缺少新版 capability 时保留旧逻辑。
- 共享项目 `ProjectInfo.agents` 及 `projects.set_agents` 负责成员真源，`projects.get` 回读；`native-projects.ts` 兼容域模型、原生成员更新和 project id 去重；本地与后端 UI preference 只保存展示/快速访问状态。新版项目 ID 的稳定键 `@shared:<id>` 不依赖当前入口 BOT；旧键按已知关联映射，保留旧 UI 状态以便回退。
- `sessions_api.py` 项目 bootstrap 调用官方项目 service；`plugin_api.py` 的文件路径核验/项目计数按新共享 DB profile scope 读取，不能从旧 profile DB 读出已解除的共享。新版本群目录优先 `groups.list_all`，项目会话优先按 native agents 调用 `projects.project_sessions`/原生目录会话读取，旧版保持兼容。
- 新版 legacy member 迁移使用 `scripts/migrate-project-members.py` 只读快照生成计划，确认后在停机维护窗口通过官方 project service 添加，不自动从旧元数据重复恢复成员；仅隔离测试，未应用生产。无原子 CAS 的 `set_agents` 采用最新读取、并发检查和写后回读，不宣称原子并发安全。
- 用户要求本轮不重启 Gateway、不构建/打包 Desktop、不切换后端；完整说明与最新验证见[适配迁移方案](proposals/hermes-v112-native-adaptation.md)。


2026-12-25 本机派生索引库、`index.sqlite` FTS5 全文检索、全局文件锁与网页端接入（Step 1 收尾 + Step 2）：
- **本机目录与防膨胀日志**：`doc_store/local_store.py` 维护 `~/.daydayos/db/<项目编号>/`（Windows `%LOCALAPPDATA%\DayDayOS\db\<项目编号>\`，`DAYDAYOS_HOME` 可覆盖），内含 `index.sqlite`、`vectors.sqlite`（规划中）、`logs.sqlite`（取代 `.daydayos/journal.jsonl`，无绝对路径）与 `location.json`；系统运行日志写 `~/.daydayos/logs/doc_store.log`（轮转约 25 MB）。`projects.lock` 串行化首次注册项目编号，`logs.lock` 串行化首次建库（超时显式报 503），`files.lock` / `tree.lock` 由 `tasks.py` 与 `Scope.reconcile_dbase()` 共用，实现网页与 CLI 跨进程互斥。
- **分片 v4 与 `index.sqlite`（并入原 `refs.sqlite`）**：`doc_store/index.py` 升至 `VERSION = 4`，流式计算文件与补 `_id` 后文档的 SHA-256 `"指纹"`，`.files.index.jsonl` 统一 POSIX `/` 相对路径；`doc_store/file_index.py` 维护本机 `index.sqlite`（`files`/`refs`/`fts`/`shards`/`meta`，FTS5 `content=''` + `contentless_delete=1` 仅存分词不存原文，优先使用仓库内置的精简纯 Python `jieba==0.42.1`（`doc_store/_vendor/jieba/`，6.1 MB，无 C 扩展/pickle，仅保留 `dict.txt` 与 `finalseg` 并修复 Python 3.12+ 正则转义；加载失败时回退 `cjk-bi`）；后台支持 `.md`/`.markdown`/`.txt`/`.docx`/`.pptx` 及可选 `pypdf`/`fitz` `.pdf` 正文建索引并读前复核 SHA-256）；`refs_index.py` 保留为兼容包装；`dbase.sqlite` 保持原样不动。
- **移除 10 万硬上限与接口/对账解耦**：`scope.py` `MAX_FILES` 默认改为 `None`（无硬上限；显式传参仍可用于截断测试）；`links.find_links(..., include_front_media=True)` 只读索引属性中的本地媒体标准链接；`rules.default_deny()` 统一 Hermes `_is_sensitive_path` 与独立运行时的扩展名单；`moves.check_moves`/`plan_moves`、`POST /docs/status`、`docs/resolve`、`docs/copy` 及 CLI 读命令均改为只读现有缓存与 `index.sqlite`，不再同步扫盘；写入接口统一经 `_notify_changed()` 异步记事件并触发独立后台进程（不阻塞或拖垮写入）。
- **检索与网页控制**：`doc_store/search.py` 与 `references_api.py` 优先查 `index.sqlite`（无库时回退 `.files.index.jsonl`），文件名优先、满 2 字同时追加 FTS5 正文摘录匹配。新增插件路由 `POST /docs/reconcile/stop`、`/reconcile/resume`、`/reconcile/history`、`/docs/search`；前端 `DocSync.tsx` 展示静默单行索引状态栏（悬停明细浮窗）、进度、停止/继续/重试与 `logs.sqlite` 历史，`DocSearch.tsx` 提供 Notion 风格双栏全文搜索弹窗（支持 `typeCounts`、`category` 平铺筛选、`recentFiles.ts` 分组最近打开与右侧预览）。
- **多模态语义向量检索（2026-12-25，Step 4）**：新增 `doc_store/vector_runtime.py`（固定在 `~/.daydayos/models/embeddinggemma-2-lite/model.litertlm` 与 `~/.daydayos/venv/bin/python` 查找，可用 `DAYDAYOS_VECTOR_*` / `~/.daydayos/config.yaml` 覆盖，不再依赖 `~/daydayos-vector-test`；子进程经 `clean_env()` 剥离 Hermes Python 3.11 的 `PYTHONPATH`/`VIRTUAL_ENV` 等变量避免 `numpy` ABI 冲突）、`doc_store/settings.py`（分层配置：内置默认 ← `.daydayos/config.yaml` 项目默认 ← `~/.daydayos/db/<id>/settings.json` 本机覆盖，新增 `POST /docs/settings/{get,save,reset}` 与 `DocSettingsDialog.tsx`）、`doc_store/vector_chunks.py`（简介卡 + 300 字正文、图片、PDF 逐页 `pdftoppm`、音视频 30 秒 `ffmpeg` 帧与音轨切片）、`doc_store/vector_store.py`（本机 `vectors.sqlite`，`int8[768]` `vec0` 余弦分区，按 `index.sqlite` `(db_id, change_seq)` 水位线增量同步、指纹去重、7 天未使用回收、`failures` 3 次上限；内置资源点预取流水线 `RESOURCE_BUDGET=400`〔文档 1 / 图片 10 / PDF 20 / 音频 30 / 视频 100〕、GPU 默认双 `EmbeddingEngine` 并发池与每 32 片/每文件批量提交；`stats()` 仅用标准库 SQLite，Hermes 3.11 可直读）、`doc_store/vector_daemon.py`（常驻本地 Unix Socket `<DAYDAYOS_HOME>/vector.sock` `0600`，空闲 10 分钟自退）。`logs.sqlite` 增量升级 `vector_log`；`tasks.py` 增加整机互斥 `vectors.lock` 与 `VECTORS` 独立进程任务（项目已启用向量库后随 `files` 变动自动跟进）；新增插件路由 `POST /docs/vector/{status,start,stop,resume,retry-failed}` 与 CLI `doc_store vector`；`/docs/search` 支持 `semantic: true` 返回独立的 `semantic` 分栏结果（不与精准结果混排）。
- **索引稳健性、失败重试与低优先级节流（2026-12-31）**：`doc_store/index.py` 新增 `split_jsonl()` 仅按 LF 切分 JSONL（`scope.py`/`file_index.py`/`search.py`/`tasks.py`/`ops.py`/`journal.py`/`dbase_config.py` 同步替换 `.splitlines()`），避免正文中合法的 `U+2028`/`U+2029` 把分片行切碎导致重复「新增」全量重扫。`logs.sqlite`（`task_store.py` 升至 v3）新增 `index_failures` 表（按 `(scope, path)` 记录失败次数、原因与时间；累计失败 3 次自动忽略，仅在用户显式点击「重试失败」调用 `POST /docs/reconcile/retry-failed` 后重置并续跑），`file_index.index_content()` 与 `DocSync.tsx` 已接入。`query_index.py` 对带字面量前缀的 glob 数据源改为仅枚举前缀目录并按 `scoped_only` 增量同步（避免为 `图文配图/*` 等通配符冷加载全项目分片）。新增跨平台纯标准库 `doc_store/cpu_throttle.py`（macOS Mach `host_statistics` / Linux `/proc/stat` / Windows `GetSystemTimes` / `loadavg` 回退，按核心数自适应停启阈值与迟滞区间，并下调子进程调度优先级 `os.nice(10)` / `BELOW_NORMAL_PRIORITY_CLASS`），向量构建在高负载时自动暂停并显示 `高负载暂停（CPU XX%）`。

2026-12-23 第三批引用索引与 `.dbase` 改名同步改造（`refs.sqlite` / `dbase.sqlite` 分离）：
- 新增 `doc_store/dbase_refs.py`：统一解析、提取与保留格式局部改写 `.dbase` 的 `filters`、`views[].filters`（含 `file.inFolder`/`notInFolder`/`file.folder` 复合表达式）、`schema.sources`（目录、glob、`re:`、`.dbase` 活引用）与 `schema.properties[].folder`；动态表达式（`this.file.folder`、默认同名 `DBASE_FOLDER_FILTER`）永不改写。
- 升级 `doc_store/index.py`（`VERSION = 3`）：`.dbase` 条目写入 `"引用"`（保持 `"出链"` 仅存 Markdown 链接）；`.files.index.jsonl` 每行增加 `mtimeNs`/`size`/`rev`，头部增加汇总 `rootHash`，修复“内容/引用变化但文件数未变时清单不更新”的盲区；`scope.py::_refresh_touched_folders()` 在 `reconcile_dbase_configs` 补写 `config:` 键后立即刷新受影响目录分片与清单，保障嵌套项目 `A ⊃ B` 复用分片零重解析。
- **`query.sqlite` 改名为 `dbase.sqlite`**（`doc_store/query_index.py`）：专用于 `/dbase/query` 结构化查询读模型；`resolve_dbase_folders` 复用 `dbase_refs` 并支持 `file.inFolder` 与 `views[].filters` 回退。
- 新增 `doc_store/refs_index.py`（`<root>/.daydayos/refs.sqlite`，`SCHEMA_VERSION = "1"`）：从 `docs > 0` 的分片按 `(mtimeNs, size, rev)` 增量汇总 `shards`/`nodes`/`refs`/`meta`，供 `scope.backlinks()`、`scope.candidates_for_moves()`（含 `target_id`、子路径与 `glob`/`regex` 检测）与知识图谱读取；`docs/status` 附加只读 `refs` 统计；`moves.py` 自身候选扩至 `is_document`，支持 `.dbase` 局部改写并将命中的 `glob`/`re:` 数据源报告在 `skipped`。
- 设计动机、实测基线与规模估算见 [目录分片缓存与双 SQLite 派生索引设计](proposals/sharded-refs-and-sqlite-index.md)。

2026-12-23 第二批性能与聚合架构改造（去 N+1、去 `.obsidian` 全库扫描、派生 SQLite 查询底座）：
- **后端插件（`daydayos/plugin/dashboard/`）**：
  - 新增 `sessions_api.py` 并挂载 3 个聚合接口：`GET /sessions`（单次跨 profile 聚合分页/过滤/搜索/ETag 304，`source IN (...)` 走 `idx_sessions_source` 优化、`diet-supervisor` 类 cron 巨库冷查大幅提速，按 `(db_mtime_ns, db_size, wal_mtime_ns, wal_size)` 缓存 + 单飞锁，仅对当页取 `messages` preview）、`POST /projects/{id}/sessions`（单项目合并原生 `project_id` 与目录 `cwd_prefix` 会话并分页）、`GET /workspace/bootstrap`（一次汇总所有 profile 的 `projects.db` 与 `state.db`/`shared-state.db` 活跃群聊，过滤 `hosted_room_retired_ids`，替代启动时 49×2 个 WS RPC）。均使用短连接 `mode=ro` 读取，不争抢 Hermes 全局 24 连接读池上限。
  - `plugin_api.py` `/scan` **移除 `.obsidian` 向上查找逻辑**，`vault_root` 直接收敛为项目根目录；`POST /projects/{id}/scan` 改走 `scan_dbase_scoped(...)`（仅扫 `.dbase` 自身声明的 `schema.sources`、`schema.properties[].folder`、字面 `file.folder` 筛选与同名默认目录，glob/`re:` 优先复用 `scope.folders` 缓存，支持 `knownSignature` 未变返回 `unchanged: true`）。保留 `scan_vault` 函数以兼容旧调用/测试。
  - 新增 `doc_store/query_index.py` 并挂载 `POST /projects/{id}/dbase/query`：**保留每目录 `.files.jsonl` 分片自治索引不变**，在其上增量派生可丢弃的 `.daydayos/dbase.sqlite`（原 `query.sqlite`，`docs`、`refs`、`meta` 表；删除或损坏自动重建），支持 YAML 原始值读取、按 `.dbase` `schema` 强转投影与 `fieldErrors`（2026-12-23 修复：类型不兼容的强转失败值统一降级为 `null`，避免 `"免费" * 2` 或 `true * 1 == 1` 污染公式与汇总；原始脏值保留在 `fieldErrors[].raw`）、跨表 `refs` JOIN、分组统计、数值聚合、分页、结构化/基础 JSONLogic 筛选、零 `eval` 的安全 Python AST 行内公式求值（拒绝 `bool`/非数值算术，补齐 `length`/`format` 别名），以及 `refresh: true` 作用域目录只读刷新。完整决策见[`.dbase` 后端查询引擎、性能重构与设计决策](proposals/dbase-backend-query-and-perf-decisions.md)。
  - `doc_store/config.py::read()` 新增线程安全 `(path, mtime_ns, size)` 缓存并返回深拷贝，写入/认领/迁移时失效。
  - 插件测试：强转修复、函数别名、作用域刷新及第三批引用索引重构合入后，`npm run test:plugin` 139/139 通过。
- **前端（`daydayos/src/`）**：
  - `ResidentTabEditors.tsx` 改为按激活懒挂载（保留最近 4 个文件及仍有未完成编辑的文件、未点开的历史标签不挂载也不发请求），并向 `FileEditor` → `LiveFileSession` → `BaseView` 透传 `active`。
  - `useVault.ts` 新增模块级共享缓存与单飞去重（兼容 StrictMode 双挂载不误取消），`!active` 时冻结初始扫描与焦点刷新，修复 `lastLoadedAt === 0` 时 `window.focus` 掐断在途请求重发的缺陷（节流 30s），接入 `knownSignature` 未变短路并移除 2 MB `JSON.stringify` 比较，并新增 `syncSeq` 驱动外部 frontmatter 同步后重新查询后端；`BaseView.tsx` 在 `!active` 时冻结 `ensureDbConfig`、`listDbTemplates`、`readViewOrder`、`docChildren` 及引用 `.dbase` 读取，且同一路径不重复触发 `ensure`/`templates`。
  - **2026-12-23 ANTLR4 公式引擎与 `.dbase` → `.dbase`/`view` 关联升级**：统一语法真源 `scripts/formula/DbaseFormula.g4`（飞书/Excel `[字段名]` 与 `[关联].[目标字段]`，兼容旧 `prop("...")`、可选前导 `=`、`=`/`==`、`!=`/`<>`、`AND`/`&&`、`OR`/`||`、`NOT`/`!`、`&` 拼接、`+` 严格纯数字相加）经 `scripts/gen-formula-parser.mjs` 生成 Python/TS 双端解析器（ANTLR 4.13.2）；纯 Python `antlr4-python3-runtime==4.13.2` 随插件打包至 `doc_store/_vendor/antlr4/`（零 C 扩展、不依赖宿主 `pm`）。`doc_store/formula_engine.py` 取代旧 Python AST，新增 50 个大小写不敏感函数（惰性 `IF`/`IFS`/`SWITCH`/`COALESCE`/`AND`/`OR`）、严格数值守卫与中文标点/括号/`**` 友好报错。`dbase_refs.py` 新增 `property_database` 引用追踪与 `resolve_relation_targets()`，支持 `relation` 字段绑定 `database` 与可选 `view`（重命名/移动目标 `.dbase` 自动改写），`query_index.py` 按目标 `.dbase` schema 强转 `[关联].[字段]` 并新增 `POST /projects/{id}/dbase/formula/preview`。前端 `formula-antlr/index.ts` + `FormulaField.tsx` 接入实时 ANTLR4 校验、`[` / `[关联].` 自动补全、分类函数面板与防抖后端预览；`FieldEditor.tsx` / `relations.ts` / `PropertyCell.tsx` 支持选择目标 `.dbase`/视图并过滤关联候选项。
  - **2026-12-23 单列增量公式计算与编辑器补全修复**：`query_index.py` 新增 `eval_formula_column`（`query_dbase` 返回 `formulaExprs`），`plugin_api.py` 挂载 `POST /projects/{id}/dbase/formula/eval-column`，供前端对内存中新增/修改的公式列按单列增量求值而不触发整表 `/dbase/query` 或 `/scan` 竞态。`BaseView.tsx` 将 `schemaQuerySig` 改为 `nonFormulaSchemaSig` 并从 `baseDataVersion` 移除 `vault?.paths.length`（消除初始 `/scan` 完成时的重复 `/dbase/query`），叠加 `baseDataVersionRef` 防过期响应覆盖；`FormulaField.tsx` 补齐函数名自动补全与光标内 `FUNC(...)` 参数签名提示栏，`notion.css` 将 `.base-formula-ac` 改为文档流展开避免被 `.base-popover` 裁切。
  - **2026-12-23 弃用 Obsidian 顶层 `formulas:` + 补齐集合函数与 `LET` 变量**：`DbaseFormula.g4`、`formula_engine.py` 与 `formula-antlr/index.ts` 新增 `JOIN`、`UNIQUE`、`COMPACT`、惰性高阶函数 `MAP`/`FILTER`/`REDUCE`（内绑 `current`/`index`/`acc`，500 项/2000 步限额）与 `LET` 局部中英文变量（`IDENT` 扩展支持 `\u4e00-\u9fff`，含前后端顺序作用域校验与未绑定提示；函数共 57 个）；删除 `FormulaRow.tsx` 并移除前端全部 `base.formulas` / `formula.<name>` 分支；`rollup.ts` 改为直接向 `schema.properties`（`type: formula`）输出 ANTLR4 `[关联].[目标]` 公式（保留 `formulaPatches` 与 `eval-column`）；8 个 `05 班级管理/*/班级学生名单.dbase` 已迁为 `JOIN([学生].[...], "、")`（跳过 `.trash/`）。
  - `DocSync.tsx` 启动时三类对账改为 `index → trash → dbase` 错峰串行触发（保留各自独立 60s/5m/10m 客户端频率与隐藏暂停）；`useFileWorkspace.ts` 可见轮询放宽为 15s。
  - 新增 `useAggregatedSessions.ts`：`对话` Tab 与 `快速访问` 改走单次 `GET /sessions`（支持筛选、分页、ETag 304 与 250ms 防抖事件刷新，取消 10s×49 轮询；插件缺失 404/405 时自动回退 `useSessionIndex`）；`useRecentConversations` 支持跳过 `getRecentSessionWindow`/`getRecentSessionProjects` N+1 补查；`Sidebar.tsx` + `usePinnedProjectSessions.ts` 将固定项目折叠状态上提至 `App.tsx`（持久化在 `localStorage`，默认收起），仅对展开的项目发 1 次 `POST /projects/{id}/sessions`；`loadGatewayData()` 优先走 `GET /workspace/bootstrap`；`rosterProfiles` 收窄至当前会话相关 profile（移除全 49 BOT 轮询）。

2026-12-23 沉浸式目录/文件加载与对账架构重构（纯 HTTP + 无 Python 定时器）：
- **后端插件（`daydayos/plugin/dashboard/`）**：移除 `doc_store/service.py` 的 `daydayos-docs-watch` Python 后台定时轮询线程，改为 **3 个独立、幂等、单飞（per project + kind）且由客户端触发**的对账任务：`POST /projects/{id}/docs/reconcile/index`（文档与目录索引、补 `_id`、同名跟随）、`/reconcile/dbase`（全局 `.<stem>_dbase_config/` 重复检测、移走找回、旧排序迁移）、`/reconcile/trash`（`.trash` 索引维护），以及只读 `POST /reconcile/status`；`docs/watch` 保留兼容入口，仅触发一次单飞 `index` 对账而不启动后台定时器。`dbase_config.ensure_config_dir` 默认改为 strictly O(1)（只检查当前 `.dbase` 旁的 `.<stem>_dbase_config/meta.json` 与自身 `config` 字段，不再调用 `find_config_dirs` 全树扫描或 `scope.refresh()`）；`ops.py` 的 `_write_trash_index` / `_write_root_trash_index` / `sync_trash_index` / `reconcile_trash_root` 在内容无变化时保留 `updatedAt` 且不写盘；`scope.children_page`（`docs/children`）移除冷启动 `refresh_if_cold()` 全树锁等，新增可选服务端分页（`offset`/`limit`/`sort`/`mix`/`nestDocFolders`）与 `knownSignature` 未变化短路；`docs/find`/`backlinks`/`outgoing`/`resolve`/`links/stale` 改为 `ensure_loaded()`（优先读内存或 `.files.index.jsonl` 磁盘缓存；`outgoing` 冷态仅解析单篇文件；`resolve` 仅在缓存路径失效/缺失时回退刷新一次）。未修改任何 Hermes 源码；**需执行 `npm run plugin -- --install` 并重启 Hermes Gateway 生效**。
- **前端（`daydayos/src/`）**：`DocSync.tsx` 改为客户端独立节奏触发三类对账（`index` 60s、`trash` 5m、`dbase` 10m；页面隐藏时暂停，仅 `running` 期间每 1.5s 轮询 `reconcile/status`）；`LiveFileSession.tsx` 稳定传给 `BaseView` 的 `onChange` 且 `BaseView.tsx` 把 `ensureDbConfig` 依赖收敛为 `[projectId, owner, path, editable]`，避免父组件重渲染或后台常驻标签重复触发 `ensure`；`FileTree.tsx` 解耦 `loadFolder` 与 `readInfo`（原生列表返回即展示，不阻塞等待 `docs/children`），接入服务端分页与 `knownSignature` 短路，并在超过 80 行且视口可测量时启用虚拟滚动；`useFileWorkspace.ts` 将定时检查改为 5s（可见）/30s（隐藏）且仅在根目录变化或显式事件时递增 `treeRefreshSignal`；`useLiveFile` / `sync-engine.ts` / `services/file-text.ts` 接入原生 `/api/fs/stat` 元信息短路（未变时不重读正文）。

2026-12-22 大目录与 `.dbase` 性能增量：前端 `FileTree`/`arrange.ts`/`SidebarMenu.tsx` 消除每行重排 `O(N² log N)`、复用 `Intl.Collator`、单目录按 200 项分批（自动展开至 `selectedPath`）、跳过未变化 `docs/children` 重渲染并按需构建菜单；`BaseView.tsx` 用 `React.memo` 隔离 `BaseChrome`/`BaseMainView` 与 `record`/`editingTemplate`/`loading`/`notice` 状态，打开/关闭 `RecordPanel` 不再连带重渲染整个表格视图；`PropertyCell.tsx` 改为激活后才挂载 Radix `Popover` 与关联候选；`useVault.ts` 对 `window.focus` 重扫加 15 秒节流，并新增 `syncFile` 让 `RecordPanel` 通过 `bodyChannel` 读回完整 `.md` 原文后同步最新 frontmatter（仅在内容变化且无并发写入时更新内存记录，重渲染全部属性/公式/额外属性/评论/正文而不重扫全库）。后端插件 `plugin_api.py` 与 `doc_store/`（`index.py`、`config.py`、`scope.py`、`service.py`）复用 `FolderScan.stats` 消除 `scan_vault` 重复 `stat()`、跳过未使用的目录归属读取并为 `read_owner_id` 加 `(mtime_ns, size)` 缓存；热态 `docs/children` 改为单目录只读扫描、`docs/view-order`（空 `records`）及模板读取跳过全库 `refresh()`，`docs/dbase/*` 写入与 `ensure` 改为冷启动才全库初始化，后台 `daydayos-docs-watch` 对慢项目按 `min(30s, max(INTERVAL, 25×耗时))` 退避。未修改任何 Hermes 源码；已通过 `npm run plugin -- --install` 安装并重启 Hermes Gateway 生效。

2026-11-21 当前界面增量把BOT工作台拆为默认SOUL与独立的记忆、日记、文件栏目，并把全局文件、BOT文档、技能文件、项目、会话和沉浸六个入口统一到受控`FileWorkspacePanel`。业务页不再直接渲染`FileTree`或`FileEditor`；二者成为共享组合内部primitive。技能栏目继续使用专用文档外壳，只在文件Tab挂载`FileWorkspacePanel`。当前测试源码已同步但统一测试未执行，见[BOT文档栏目](qa/customer-acceptance/bot-document-tabs-20261121.md)与[技能记录](qa/customer-acceptance/skill-file-workspace-20261121.md)。

同日 BOT 入口改为两层：`BotsView` 只负责打开受控预览弹窗，`BotPreviewDialog` 通过 portal 渲染真实 BOT 名片并读取目录层已有统计；统一“查看详情”再进入 `BotProfileView` 全屏工作台。工作台默认SOUL，Tab继续包含记忆、日记、文件、工作空间、技能、项目、基本设置、定时任务和连接；不再保留概述封面路由或滚动吸顶状态。预览弹窗只增加界面状态，不新增持久化业务关系或后端请求。

2026-11-18 此前增量为[跨尺寸任务连续性](qa/customer-acceptance/task-continuity-20261118.md)，同上下文面板选择与位置保持已接线并按顺序旅程限定验收，当轮MR-02原失败保留，后续discussion-focus轮已知compact交叠窗口限定关闭；不新增业务真源。此前[长消息阅读](qa/customer-acceptance/message-reading-20261118.md)和[材料旅程](qa/customer-acceptance/continue-work-20261118.md)保持原生身份/发送/文件边界。代码接线与实际验收分开记录。

本文描述 `daydayos` 0.1.0 当前源码，包含 BOT 创建/分组/基本设置、会话管理、定时任务、统一连接与渐进会话分页。Lite 是独立的 React + TypeScript Web 界面，复用 Hermes Desktop/WebApp 使用的 Gateway 与 WebApp HTTP 接口。当前仓库提供 Vite Web 应用，没有独立 Desktop 安装包或 Tauri/Electron 宿主；也不依赖 Dashboard 页面或其前端组件。代码接入和实机验收状态分别记录，不能将本页当作全部端到端通过证明。

### 项目目录会话发现（已接线，工程通过）

新增发现按profile/root独立游标，使用原生`/api/sessions`的cwd_prefix、recent、offset/limit及cron/归档过滤，分页前过滤及total沿用原生契约。返回pin可重复、超页长并带出归档项，保其archived标识，offset按请求limit推进；纯根前缀不可可靠匹配时显式不可查、不扫全库。刷新成功替换各查询第一页、失败保值，retry仅失败页；跨根与原生关联来源按profile+stored ID去重，不合计唯一total。局部失败保已读结果并能重试，跨身份/项目迟到不回填新上下文；不退回RPC200条充当完整检索。

原生tree mergeKey是folder聚合展示，不是统一owner/project身份，也没有完整分页能力，本轮不拿它造业务关联。新BOT选择与draft迁移只影响当前页面临时草稿，现有session身份不变。`listDirectorySessionsPage`负责原生请求与响应身份/分页校验，`useProjectDirectoryConversations`按认证、owner/project、BOT和root集合隔离查询；`ProjectConversationPicker`承载按需两来源和临时当前项，App只以profile+stored ID接入资料fallback。普通/沉浸共用`chatIntegration`与`projectHistory`，导航拒绝回执传回弹层；`prepareNewDraftRecipientChange`在导航接受后按两端revision及登录generation提交。App另为接受的显式BOT/历史选择记录一次性焦点意图，按认证及完整目标route门控；新ChatView只在原控件已卸载、目标可用且无更新外部焦点时preventScroll回同类入口，消费后不重放。最终工程结果见[独立核验](qa/evidence/project-bot-continuation-20261118/verification-focus-final.md)，限定LIVE/BROWSER及清理见[最终记录](qa/evidence/project-bot-continuation-20261118/browser-final.md)；Escape的DF-06与重试焦点DF-05仍开放。

### 上下文读取与展示

`useSessionContext`的phase/projectPhase为idle、pending、ready、error、offline、disabled；同identity/profile/stored ID保摘要，同identity/profile/effectiveCwd保项目，pending及失败不抹同key旧值。断线、禁用、标题/归档更新会结束被取消的读取，旧回执不能回填新身份。首次项目失败是undefined与error，不伪造成功null；已知null的刷新/失败保留其上次语义。

`deriveSessionContextPresentation`只从App现有effectiveCwd派生主路径，摘要/runtime/listed信息说明来源冲突，不改变操作目录。`displayedProject`承载既有workspace/index项目，目录归属查询单列；跨owner聊天查询不擦掉现有项目/owner。普通草稿default、固定草稿fixed、尚无路径的workspace-pending/unavailable分开，不创建会话或额外fetch。ChatView消费统一结果；文件按钮仍用原cwd/callback。目录和项目note在独立可换行区域，不藏在被截断的摘要中。

### 上下文用量

`ComposerSettings` 的用量入口并行读取原生 `session.context_breakdown`（分类与窗口，对应官方 `useContextBreakdown` / `ContextUsagePanel`）和 `session.stats`（总量与压缩次数）。明细带窗口值时以它为准，否则用 stats。按 profile + runtime session 隔离，进入、回合结束、打开弹层和压缩后重读；回复中丢弃明细，读取失败不保留旧数字。未复刻官方的退避重试和 `context_files` 清单。分类颜色变量名由后端返回，取值在 `tokens.css`；数字格式使用复制的 `@hermes/shared` `compactNumber`。

## 模块与调用方向

```mermaid
flowchart TD
  User[浏览器与 Hash URL] --> App[App 页面编排]
  App --> UI[components 页面与共享组件]
  App --> Route[routing URL 与导航保护]
  App --> Conversation[useConversations 会话内存状态]
  App --> Index[useSessionIndex 按需会话分页]
  Index --> API
  App --> Management[features BOT管理与连接]
  Management --> HTTP
  Management --> Gateway
  App --> Prompts[usePendingRequests 待确认请求]
  App --> BgWork[useBackgroundWork 后台进程与子代理名册]
  App --> API[HermesDomainApi 领域适配]
  Conversation --> API
  BgWork --> API
  BgWork --> Gateway
  Prompts --> Gateway[HermesLiteGateway]
  API --> Gateway
  Gateway --> Shared[官方 @hermes/shared JSON-RPC 客户端]
  Shared --> WS[Hermes WebApp Gateway WebSocket]
  API --> HTTP[Hermes WebApp HTTP API]
  App --> Auth[auth / hermes-health / plugin-health]
  Auth --> HTTP
  API --> Members[ProjectMemberStore]
  Members --> Local[owner profile 的原生 ui_meta]
```

| 位置 | 责任 | 不承担的责任 |
| --- | --- | --- |
| `src/main.tsx` | 挂载 React 应用 | 业务初始化与后端协议 |
| `src/app/App.tsx` | 桌面首次设置与首页交接、Hermes 六态连接状态与重启自动重连、数据装载、路由与跨模块错误反馈 | 自建 Hermes 业务数据库或开机登录墙 |
| `src/app/routing/routes.ts` | Hash 路由编解码，选中实体与筛选条件 | 根据迟到数据改变页面 |
| `src/app/routing/useHashRoute.ts` | 前进、后退、直接 Hash 变化、导航保护 | 持久化原生会话内容 |
| `src/app/hooks/useConversations.ts` | profile/session 隔离、恢复历史、流式合并、提交/停止、并发隔离 | 渲染聊天气泡或另建历史存储 |
| `src/app/hooks/useSessionIndex.ts` | 每个profile首批100条、加载更多、首屏刷新、失败重试与身份切换中止（经共享后台队列按活跃 BOT 优先限并发） | 启动时遍历全部历史、把局部搜索当全文搜索 |
| `src/services/gateway/background-session-queue.ts` | 全局 2 并发共享后台会话队列（优先级、AbortSignal 延迟 microtask pump 防批量取消连环误发）与 60 秒目录会话缓存/在途合并及失效控制 | 持久化会话或替代 Hermes 原生归属 |
| `src/app/hooks/useFileWorkspace.ts` | 目录/文件读取、加载/失败恢复、按scope/profile/file隔离、保存前检查 | 自建文件副本或原子版本锁 |
| `src/app/hooks/useProjectSessions.ts` | 读取原生项目会话投影、去重、定期刷新 | 用另一套路径规则替代原生归属 |
| `src/app/hooks/useRecentConversations.ts` | 合并普通单聊与群聊活动、取最近八项，按已确认的项目归属分组 | 遍历每个项目的历史或存储另一套会话关系 |
| `src/app/hooks/useConversationDraft.ts` | 按profile/session或owner/room暂存未发送文字，保护迟到提交与退出清理 | 持久化聊天历史或永久保存草稿 |
| `src/app/hooks/usePendingRequests.ts` | 原生 approval/clarify 请求、显式回答、取消与重连恢复 | 自动批准工具操作 |
| `src/app/hooks/useBackgroundWork.ts` | 原生 `process.list` / `process.kill` / `subagent.roster`、`agent.terminal.output` / `terminal.close` / `subagent.*` 同步、序号围栏、5s/10s 可见轮询与跨 profile 隔离 | 替代后端维护任务记录或使用全局 `process.stop` |
| `src/services/gateway/client.ts` | 官方共享 JSON-RPC 客户端包装、ticket、连接与事件/请求 | 解释项目和成员业务关系 |
| `src/services/gateway/domain-api.ts` | 原生响应归一化、分页、领域类型、文件与看板 HTTP 调用 | 用假数据替代后端失败 |
| `src/services/auth.ts`、`src/services/hermes-health.ts`、`src/services/plugin-health.ts` | 原生 `/api/health` 探测（`auth_required`、版本）、`/api/plugins/daydayos/health` 分类（401 鉴权 / 502 瞬态重启 / 404 插件缺失）、Webapp 认证 provider / 身份 / 密码登录 / 退出、`connectHermesApi` 目标切换 | 保存密码、另造 DayDayOS 账号、把插件缺失或重启误判为登录失败 |
| `src/components/HermesStatusPopover.tsx`、`src/components/BackendSwitchDialog.tsx`、`src/components/HermesAuthDialog.tsx` | 左下角常驻 Hermes 状态入口与浮层详情、切换后台地址弹窗（独立 `connect.html` 已移除）、按需 Webapp 认证弹窗（无独立登录页或 `#/login` 路由） | 强行拦截首页、在 loopback 模式下展示退出登录 |
| `src/features/bot-directory` | BOT 创建、真实统计、行内分组编辑与基本设置，共用原生协议适配器 | 本地分组数据库、Desktop 空组/排序同步、BOT 删除/克隆 |
| `src/features/session-management` | 手动标题、归档/恢复、删除及同次操作核对；由 App 更新会话清单和当前路由 | 复制会话历史、把未知回执当失败后另发写入 |
| `src/services/bot-profile-api.ts`、`src/features/bot-profile` | BOT Markdown、默认工作目录、已安装技能，原生HTTP适配与独立tab | 复制profile配置库、显示原始凭据、技能市场 |
| `src/features/bot-automation` | profile范围的cron CRUD、启停、立即运行/取消与运行记录 | 在浏览器自行调度任务 |
| `src/features/connections` | profile范围MCP和原生账号范围连接目录、权限与授权 | 为某个服务创建专页、自建OAuth或凭据存储 |
| `src/services/native-http.ts` | 任务/连接共用的同源HTTP、profile参数、状态分类与敏感错误处理 | 保存业务状态 |
| `src/services/state/project-members.ts` | 唯一新增的持久化业务关系：项目成员 | 改写 owner、授予文件权限、启动调度 |
| `src/components/FileTree.tsx` | `FileWorkspacePanel`内部的标准嵌套树：原生目录回调懒展开/收起，按owner/root隔离临时缓存与分支错误 | 被业务页面直接装配为独立文件工作区 |
| `src/components/FileWorkspacePanel.tsx` | 唯一高层文件浏览/编辑组合：标准或自定义树、搜索、选择、编辑器、宽窄面板、dirty handoff、受控query/panel state、`autoShowFile`与`forceCompact` | 识别项目/技能协议、复制业务记录、绕过 owner/root |
| `src/features/file-reference`、`src/components/FileReferenceButton.tsx` | 路径/身份/完整性校验，原生候选核对，捕获草稿生命周期后追加引用并聚焦目标 | 读取待发送文件正文、自动发送、创建session或附件关系 |
| `src/components/ConversationDetail.tsx` | 独立详情外壳与返回完整浏览入口，共用原ChatView/GroupChatView | 另一套会话身份、完整搜索列表 |
| `src/components/FileEditor.tsx`、`FileViewer.tsx`、`LiveCodeEditor.tsx` | CodeMirror 查看与编辑，阅读为只读状态；按当前文件共享内存显示方式；`FileEditor`由`FileWorkspacePanel`组合 | 业务页面绕过组合直接装配编辑器、所见即所得、抓取远程图片或执行HTML |
| `src/components/markdown-media-row.ts` | 图片分栏：按语法树识别只含图片的行，拖动结果算成一次 CodeMirror 文本改动 | 引入分栏专用语法、另存版面数据 |
| `src/components/markdown-lightbox.ts` | 图片大图层：只读，接收图片读取函数列表 | 写盘、另建图片索引 |
| `src/components/WorkspacePanels.tsx` | ResizeObserver测量容器、媒体默认收起与用户手动选择、隐藏面板保持挂载 | 持久化业务状态或根据窗口改变cwd |
| `src/components` | BOT 资料、会话清单、聊天、项目、文件、看板、登录等界面 | 直接拼装 Gateway 业务协议 |
| `src/domain/types.ts` | 页面使用的归一化数据类型 | 复制整个 Hermes 领域模型 |

`ProjectsView`、`ConversationHome` 等遗留组件不等于当前已接入页面；判断入口以 `App.tsx` 的渲染路径为准。

### 共享后台会话队列与 60 秒目录缓存（2026-12-23）

为避免首屏进入页面时数十个 BOT × 多个固定项目的 `/api/sessions` 请求瞬间占满浏览器同域 6 条连接、阻塞文件/数据库读取与动态模块加载，`src/services/gateway/background-session-queue.ts` 提供统一限流与短时缓存：

- **全局 2 并发共享队列（`sharedBackgroundSessionQueue`）**：`useSessionIndex`、`usePinnedProjectSessions` 与 `useProjectDirectoryConversations` 三处后台会话查询共用上限 2 条并发连接，确保首屏文件/数据库请求随时有空闲连接。当前正在查看的 BOT/项目与显式操作（加载更多、刷新、失效重读）排在普通后台任务前面。
- **取消、名额租期与防连环误发**：支持 `AbortSignal`；排队中尚未启动的任务取消后立即移出队列不再发出；运行中任务取消后立即释放并发名额，但将后续 `pump()` 合并推迟到单次 `queueMicrotask`，避免切换项目或批量刷新时同步逐个 `abort()` 导致未取消的排队任务被连环误发。单个运行中任务若超过 15 秒租期仍未返回，仅释放其并发名额让后续请求推进（原请求不被中止，返回后仍正常交付），防止网关偶发挂起拖死全部会话列表。
- **分阶段展示与 60 秒目录缓存**：`usePinnedProjectSessions` 先用原生 `getProjectSessionsPage` 立即呈现结果，再经共享队列增量合并跨 BOT 目录会话；窗口 `focus` 在上一批未完成或距上次完成不足 30 秒时不重发。目录查询经 `readDirectorySessionsCached` 按 `(api, identity, profile, root, offset)` 做 60 秒 TTL 缓存与在途合并（含优先级提升与全员取消才中止底层请求），切换账号 `identity` 完全隔离。
- **缓存失效规则**：`invalidateDirectorySessionCache(api, { identity?, profile? })` 直接删除旧缓存项，使变更前已在途的旧请求回包后也无法写回过期数据。`usePinnedProjectSessions` 在 `revision` 变化或 `retry()` 时失效并绕过缓存（`focus` 仍可复用缓存）；`useProjectDirectoryConversations` 在 `updateTitle()` / `removeSessions()` 时、以及 `App.tsx` 在 `applySessionChange()` / `onTitleChanged()`、登录/退出登录与组件卸载时主动失效缓存，保证删除、改名或跨身份切换后不会读回过期会话。

### 讨论头部与核对层

`DiscussionHeader`供单聊/群聊共享标题、身份、操作、地点摘要与详情结构；局部容器查询在至少640px宽时合并排布，不新增专注模式。详情保持挂载，以`hidden`切换，Escape/收起将焦点返回可见触发按钮。展开作用域为profile+stored ID或新草稿scope；runtime迟到补齐不关闭同一对话的详情，不新增路由或持久化。

`ChatView`把完整cwd呈现为可选择静态文本，直接文件导航单独保留；真实开始时间/原生计数及标题生成进入详情。`SessionActions`仍常驻并沿用原生管理身份、dirty与未知结果核对。`SessionTitleAction`仅新增UI状态回调，生成中/错误在详情外可见；反馈按profile+stored+runtime隔离，打开详情不重发生成请求。原生请求/重试attempt的所有权仍在原组件/service。

App按当前原生项目或文件工作区传入`workspaceOwner`，详情分列对话BOT与材料所属BOT；异主或未知独立显示，不从聊天BOT推断，不新增权限/成员关系。群`ownerLabel`只按已有ownerProfile匹配BOT显示名；群详情展示原生成员与秒单位更新时间，不添加单聊cwd或管理协议。具体契约和验证边界见[本轮记录](qa/customer-acceptance/discussion-focus-20261118.md)。

MR-02配套在`WorkspacePanels`处理实际容器已小于compact阈值而旧多栏尚未提交的wheel：更新队列中的合法任务优先于异栏尾事件。显式pointer/key/touch/show、身份变化及宽屏正常wheel仍生效；没有固定等待、全局手势锁或默认滚动拦截。原重叠BROWSER确实捕获旧多栏chat尾帧且保留editor，已限定关闭该窗口；不承诺所有重排/设备行为或尾帧绝不改变旧栏内部scrollTop。

## 视觉 token 与受阻信号（2026-11-25）

- `src/app/tokens.css` 是唯一的颜色、字体、圆角来源，`App.tsx` 最先导入；其余样式文件只引用 `var(--…)`，旧变量名（`--muted`、`--purple` 等）暂作别名保留。BOT 配色表与项目色在数据层以 `oklch()` / `var()` 给出。
- `src/app/hooks/useBlockedTasks.ts`：对前 6 个有任务的看板调用原生 `getBoard`，收集状态为 `blocked` 的任务，供首页提醒与项目页概览使用。只读；失败时静默为空，不伪造；不新增持久化。

## BOT 头像渲染（2026-12-27）

[BotAvatar](../src/components/BotAvatar.tsx) 沿用原有种子推导造型、动作周期和相位。背层、前层、眼睛分别使用静态 SVG，由 [CSS](../src/components/bot-avatar.css) 对外层 HTML 元素应用 `transform` 动画。头像离屏时暂停，并遵循 `prefers-reduced-motion`。该变化仅涉及客户端渲染，不新增后端接口或持久化数据。见[头像动效验证](qa/avatar-motion-20261227.md)。

## BOT 标签（2026-11-27）

标签只用于 BOT 页的筛选和备注，没有业务逻辑。真源是各 profile 的 `profile.yaml`：`ui_meta['daydayos'].tags = ['xxx', ...]`；页面标签列表由全部 BOT 的标签合并而来，没有任何 BOT 带的标签即不存在，不另存标签名单。读取经 `profiles.list`，写入经 `profiles.configure` 逐个 profile 提交，带 `ui_meta_expected_revisions` 版本校验，只写 `daydayos` 命名空间，不触碰 `hermes-bots`。版本冲突时重读重试；回执丢失时先核对、不自动重发。跨多个 BOT 的改名或删除不是原子操作，部分失败会列出。实现见 `src/features/bot-directory/bot-tags.ts`。

此前的浏览器存储（`daydayos.bot-tags.v1` 等）不再读取，也不自动导入或删除；原生 sectionName 预填一并取消。BOT 页不提供原生分组的新建、改名、解散与移动入口（`useGroupEditing` / `BotGroupPicker` 代码保留未删）。

## 项目元数据（2026-11-26 核对）

Hermes 原生项目（`hermes_cli/projects_db.py` 的 `Project`，经 `projects.list` / `projects.get`）字段：`id`、`slug`、`name`、`created_at`、`description`、`icon`、`color`、`board_slug`、`primary_path`、`archived`、`folders[]`（`path`、`label`、`is_primary`、`added_at`）。`projects.tree` / `projects.project_sessions` 的项目节点另有 `sessionCount`、`lastActive`、`totalTokens`、`totalCostUsd`、`repos[]`（Git 仓库与分支/工作树 lanes）、`previewSessions`。原生没有任务进度与文件数：任务进度取自关联看板快照（`useBoardDigest`），文件数取主目录第一层列表。Lite 的 `getProjectBoard` 现保留 `lastActive`、`totalTokens`、`totalCostUsd`，`useProjectSessions` 以 `summary` 返回；`listProjects` 保留 `created_at` 为 `createdAt`（尚未展示）。

## 数据真源

### 首页上下文与输入建议

`HomeView` 将工作位置建模为内存中的 `default | project | directory` 互斥状态，项目选择和自定义路径各自保留。默认模式不提交启动时缓存的 `defaultCwd`；App 的 `startHomeChat` 在创建前读当前 profile 默认目录。项目模式只使用所选项目主目录并传入该原生项目，自定义模式只传 cwd。摘要不产生业务关系；真实项目归属仍由 Hermes 判定。

`ChatComposer` 将“建议菜单打开”与“候选条数”分开处理。Enter 在菜单打开时只补全可用项，加载/空/错误状态保稿；Shift+Tab 放行浏览器焦点移动。显式发送仍沿用原生命令/技能校验与 create / submit，不因候选为空伪造支持。当前原生 `gateway/session_complete_path.py` 无 session ID 时返回空候选；这是本机契约静态限制，未据此宣称所有无会话路径都已在线穷举。

| 对象 | 唯一业务真源 | Lite 的处理 |
| --- | --- | --- |
| BOT/profile | Hermes `profiles.list` | 显示资料、模型、会话入口 |
| BOT Markdown、默认工作目录、技能 | 原生profile home文件、`terminal.cwd`、skills API | 精确profile读写，仅提交用户修改的字段 |
| 定时任务与执行记录 | Hermes cron API | 创建/编辑/启停/运行/取消；不另建任务库 |
| MCP服务器与凭据 | Hermes profile MCP配置及`mcp.servers.*` | 保留未修改的配置；已有敏感值不回显 |
| 官方应用连接与策略 | Hermes `connectors.*`，`owner:{type:'account'}` | 同账号共享语义；组织/成员权限及revision由原生判定 |
| BOT 分组 | Hermes `ui_meta['hermes-bots']` | 按原生 section ID 分组，保留同名不同 ID |
| session、消息、执行状态 | Hermes session 协议与 WebApp 会话投影 | 内存缓存与页面呈现，按 profile + session ID 隔离 |
| Bot Group、群日志 | Hermes `groups.*` | 原生日志读取与发送；不建本地群聊历史 |
| project、owner、目录、项目会话 | Hermes `projects.*` | owner 沿用原生 profile-project 关系；不强制迁到 default |
| board、task、project-board 绑定 | Hermes Kanban 插件 API | 读取原生绑定和任务；不自建一对多绑定 |
| 文件内容与目录 | Hermes WebApp filesystem API 对应的真实文件系统 | 读取、完整文本编辑、真实写回 |
| project member | owner profile `ui_meta['daydayos']` | `projectMembers[projectId]`，owner 天然区分同 ID 项目 |

成员记录存于 owner profile 的 `ui_meta['daydayos'].projectMembers[projectId]`（`profiles.list` / `profiles.configure`，按键版本比较后写入，冲突时重读重试；原生单次写入上限 64KB）。每条只存 `profileId`、`addedAt`，`id` 读取时按项目键派生，profile 以新名称导入后仍成立。没有“管理者”第三种角色。旧键 `daydayos.project-members.v1` 只在载入项目时对当前后端存在的项目做并集迁入，写入成功后删除对应项。该记录不是 Hermes 权限或自动调度配置。未保存文本、运行中的消息缓存及导航状态属于临时界面状态，不是第二份业务真源。

## 原生协议边界

### 认证与连接

[启动与重连](../src/app/App.tsx)读取 `/api/health` 和实际目标，通过 `GET /api/auth/me` 验证身份。Desktop 向主进程查询当前目标，插件网页采用页面来源，开发预览优先查 `/__hermes/target`。符合条件的本机服务走 [Desktop 本机静默认证](#desktop-本机静默认证)。私有服务的未授权本机网页只给固定的 `daydayos://open` 唤起入口。应用只激活窗口，不从链接导入地址、路径或凭据。

需要登录时读取 `GET /api/auth/providers`。优先使用已声明密码支持的内置账号，其次为唯一密码来源或唯一外部方式。无法唯一确定时不猜测。密码通过 `POST /auth/password-login` 提交，成功或回执不明时重新检查会话，不自动重放密码。外部方式只在用户点击后走指定的 `/auth/login`。读取失败、权限拒绝和插件缺失由[统一提示组件](../src/components/HermesConnectionNotice.tsx)分别处理，不再回退至 `/login`。退出用 `POST /auth/logout`，非成功响应不当作已退出。

认证后检查 DayDayOS 插件，通过 `POST /api/webapp/socket-ticket?socket=gateway` 获取单次票据连接 `/api/ws`，复核插件并读取 BOT。只有工作台数据初始化成功才显示已连接。首次打开时主区只给当前一步，保留目标路由。使用中断线时保留原视图及草稿。见[完整决策](proposals/daydayos-connection.md)。

开发与本地预览通过 Vite 将 `/api`、`/auth`、`/login` 代理至 Hermes WebApp listener。默认上游是 `http://127.0.0.1:9120`。`vite.config.ts` 用 `loadEnv` 读取环境文件，shell 中的 `VITE_HERMES_API_ORIGIN` 优先。当前代理删除浏览器 Origin 和 Fetch Metadata 头，以适配本机 listener；这是只监听 loopback 的开发配置，不是经过认证的公网部署方案。正式宿主需自行实现可信的同源 HTTPS、WebSocket 和认证转发边界。

### 操作映射

| 功能 | 当前调用 |
| --- | --- |
| BOT 清单 | Gateway `profiles.list` |
| BOT 创建、基本设置与分组 | `profiles.create`、`profiles.configure`；分组及显示名使用 `hermes-bots` namespace 和原生版本校验 |
| 会话清单 | HTTP `/api/sessions` 按profile逐批读取；补读 Gateway `session.list` live 状态 |
| 新建/恢复/发送/停止 | `session.create`、`session.resume`、`prompt.submit`、`session.interrupt` |
| 会话手动标题、归档/恢复与删除 | `session.mutate`；操作前通过 `/api/sessions/{sessionId}` 及其 `/mutation-snapshot` 读取持久化身份、版本和代次 |
| 用户审批/澄清 | 原生 server request/response，或带 prompt ID、profile、session、execution generation 的 `approval.respond` / `clarify.respond` |
| 群清单/日志/发送 | `groups.list`、`groups.log`、`groups.send` |
| 项目 | `projects.list`、`projects.get`、`projects.project_sessions` |
| 默认目录、目录列表和文件读写 | `/api/fs/default-cwd`、`/api/fs/list`、`/api/fs/stat`、`/api/fs/read-text`、`/api/plugins/daydayos/files/write-text`、`/api/fs/write-text`。Desktop 读取策略与 PPTX 上传见[文件读写](#本机文件读写) |
| BOT文件与默认目录设置 | `/api/profiles`确认home；`/api/profiles/{name}/soul`；`PUT /api/config`仅提交`terminal.cwd` |
| 技能 | `/api/skills`、`/api/skills/content`、`/api/skills/toggle`、`/api/skills/lock` |
| 定时任务 | `/api/cron/jobs`及job的`pause`、`resume`、`trigger`、`cancel`、`runs`，`/api/cron/delivery-targets` |
| MCP | `/api/mcp/servers`及启停/测试；`mcp.servers.set_api_key`、`mcp.servers.oauth.*`；`/api/mcp/catalog` 已于 Hermes `v1.0.0` 移除（GET 返回空存根、install POST 返回 410，仅保留 `catalog-service` 410 降级） |
| 官方应用连接 | `connectors.list/catalog/accounts/connect`、`connectors.operation.*`、`connectors.policy.*`、`connectors.accounts.*`、`connection.respond` |
| 看板/任务 | `/api/plugins/kanban/boards`、`/api/plugins/kanban/board` |

Kanban 是 Hermes 的原生插件 API；使用该 API 不等于依赖 Dashboard。看板范围以当前已认证插件端点实际返回值为准，Lite 不推断不存在的跨 profile 看板集合。

### 分页与兼容

登录启动不再等待所有历史遍历：`useSessionIndex`在基础资料就绪后读取每个profile的首个100条窗口，用户点击“加载更多会话”才读下一页。筛选特定BOT时加载它的下一页，全部BOT视图则继续有下一页的profile；搜索仅覆盖已加载记录，界面明确提示此范围。选定会话直接resume，不要求先在清单分页中出现。

REST按请求的100条窗口推进，去重原生置顶回填，不把返回行数当offset。会话页每10秒及聚焦刷新首批，保留已加载旧页；其它页面不定时刷新这个索引。每profile串行合并请求；身份epoch变化会中止旧读取并丢弃旧结果。加载更多失败保留已有记录并可重试。仅首个REST端点返回404/405时尝试stored RPC兼容路径；认证失败或服务错误不会静默降级。兼容接口最多200条且无offset，触及上限会保留可读记录并显示notice，不宣称完整。adapter中旧的全量读取辅助函数仍保留，但App使用渐进索引。

当前项目的 `useProjectSessions` 读取 `projects.project_sessions`，展开 lanes 和 previewSessions，按 profile 与持久化 session ID 去重，并按最近活动时间排序。普通项目和沉浸布局共用这份列表，每 10 秒及窗口聚焦时刷新，请求上限为 `max(5000, 已加载的 profile 会话数 + 1)`。已选深链会话在当前历史窗口外时仍保留其标题与身份。

侧栏「快速访问」分为两部分：1）已固定项目由 `usePinnedProjectSessions` 按项目独立调用聚合端点 `/api/plugins/daydayos/projects/{id}/sessions`（含跨 BOT 目录前缀匹配，不可用时回退原生 `projects.project_sessions`，默认 `limit = 5`，点击「加载更多」每次递增 5），不受全局 8 条限制，过滤归档/空会话/`cron`/`kanban`/`oneshot` 后展示并合并本地索引的 `pinned`/`unread` 标记；2）「已置顶」与「其他对话」仍由 `useRecentConversations` 合并普通会话索引与 Hermes 群列表按原生活动时间取全局八项分组，并由 `quickAccessGroups` 按与后端 `_cwd_matches_prefix` 一致的已登记目录路径前缀（最长前缀优先、不覆盖已有原生 `projectId` 绑定）将无原生 `project_id` 的跨 BOT 会话归入对应已固定项目，避免已固定项目收起或超过首屏 5 条分页时漏到「其他对话」。窗口重新获得焦点时刷新。折叠和展开只改变界面状态。已固定的项目顺序保存在 Hermes `/api/ui-preferences` 的 `hermes.desktop.daydayos.pinnedProjectOrder` 键中，由 `useProjectPins` 读取与乐观更新，失败时回读远端偏好并提示错误。

快速访问的行菜单（`SidebarMenu.tsx`，`radix-ui` DropdownMenu/ContextMenu）不持有业务状态。会话写入沿用 `features/session-management`：先读版本，再发 `session.mutate`；置顶与已读是 `sidebar` 操作的 `pinned` / `unread` 字段，与官方 Desktop 相同。顶部栏与侧栏共用 `applySessionChange`，只有目标正是当前对话时才改变路由。项目重命名、删除使用原生 `projects.update` / `projects.delete`；回执丢失时回读 `projects.list` 判断是否已生效，删除后清除 owner profile 下保存的该成员名单、快速访问固定项/排序与本地文件标签/上次打开文件。项目 owner 沿用 Hermes 原生 profile 归属，不提供跨 profile 迁移负责 BOT。

普通项目目录把同一层的文件和文件夹投影到一个 `FileItem[]` 混合列表。名称排序使用 `Intl.Collator` 自然比较，同名时文件优先，`path` 作为最后稳定兜底；类型排序先按界面类型，再按名称与同一路径兜底。类型标签是展示层分类，不回写 Hermes。搜索仅过滤当前已加载目录；排序不改 `path`、owner 或文件身份。

群列表遍历 `next_offset`；群日志遍历 `since_seq/cursor/has_more`，处理短页、去重、停滞游标，以首次快照的 `latest_seq` 为读取边界。界面定期重新读取原生日志，不用本地群消息数据库。长群日志的真实性能与双端同步仍需实际验收。

### 会话并发与请求安全

长消息阅读与可信材料分层仅作用于授权公开展示文本，设计约束见[原生研究](proposals/context-message-reading.md)。`native-transcript.ts`已有的hidden、显式`display_content`（含空字符串）及技能等公开投影仍是源边界，阅读/复制不得旁路读取`content`、`api_content`或provider sidecar。没有普通文件引用可信分界时，保留整条文本；不按`Attached Context`或`Context Warnings`字符串推断附件、切割或过滤。

`MessageList`对`role=user`的公开正文使用`UserMessageContent`；`MarkdownContent`继续负责完整Markdown渲染。当前长消息判定为`text.length > 600`或超过12个源文行；折叠态截取开头并以纯文本显示最多6个视觉行，避免截断Markdown生成误导链接或结构。展开态显示完整Markdown，顶部和末尾可收起；完整复制直接使用公开`text`，复制不可用/拒绝时显示只读完整源文及选择全部/关闭动作。异步复制请求按当前文本和挂载生命周期隔离。这些阈值是初始阅读参数，不是提问/附件分界或成效结论。

`useMessageReadingScroll`在布局变化前捕获稳定顶部控件的容器内偏移并暂停自动跟随，变化后恢复可见锚点；从末尾收起时将已离屏的顶部控件带回容器可见区。程序性scroll不触发旧页读取或恢复跟随，用户通过「回到最新」恢复跟随。ChatView原生旧页prepend与阅读变化需要共用提交后的几何基线；GroupChatView轮询同样尊重阅读意图。

单聊阅读scope为profile+持久化session（新草稿再含draftScope）；群聊为owner+room。`MessageList`按scope重建，再按原生消息ID管理各行，不跨身份复用展开和复制反馈。展开状态只是当前挂载内存，不新增业务持久化，也不承诺普通/沉浸往返或刷新后记住展开。助手流式输出、工具/技能/图片及群聊原语义不被推断为文件材料。

Hermes 原生用户行在包含可信来源时，通过 `display_metadata.context_references_v1` 保存材料结构；前端校验 `producer=hermes.context_references`、`version=1`、正文长度、问题与材料 UTF-16 区间、逐项状态和警告，缺少或未通过校验时退回 `CHAT-21` 全文原文。**注意**：2026-12-09 起按工作区红线禁止改动 `~/.hermes/hermes-agent`，原在旧版本应用的 [native-context-references.patch](qa/evidence/material-provenance-20261118/native-context-references.patch)（基线 `2bd378ed1b8d6bf2192cb26e0a55ff3091e6bd19`）已在升级并还原纯正上游 `v1.0.0` 时移除；官方插件机制限制（`BUILTIN_PREFIXES` 锁定与 `VALID_HOOKS` 缺少展开后写库钩子）及历史证据边界见 [v1.0.0 适配说明](qa/hermes-v1-0-adaptation-20261209.md) 与 [历史材料报告](qa/customer-acceptance/material-provenance-20261118.md)。

Lite收到结构后，`UserMessageContent`把已验问题作为主层，材料作为可逆次层；材料正文仅从同一条公开`text`的已验区间截取，不另读文件当前版本。错误/未知/越界结构回退CHAT-21完整原文。`useConversations.send`把回执`userRowId`绑定到乐观行，并在成功、错误等终态执行reconciliation，防止重复用户行和错误后仍显示无结构文本。阅读scope、复制请求和迟到隔离规则不变。最终集成与执行证据见[可信材料报告](qa/customer-acceptance/material-provenance-20261118.md)与[CW-01A历史记录](qa/customer-acceptance/message-reading-20261118.md)。

URL 决定选中对象，异步响应只更新自己的 profile/session 或 owner/room 状态。会话层区分持久化 ID 与运行时 ID，处理历史恢复期间到达的流、断线失效、旧执行代次和迟到回执。停止使用原生代次边界，ACK 不直接等于停止完成。待审批请求只有用户明确回答才提交；不能用自动批准来绕过交互缺口。prompt状态按owner/session/prompt/generation隔离，重复hydrate不重开正在提交的操作；新generation重建澄清输入，避免沿用旧答案。原生unknown admission停止本地无限等待并提示到官方客户端处理，不自动重发；当前未提供 `prompt.resolve_unknown` 的Discard入口。

首次发送和首页发送在入口捕获认证/连接epoch，在等待默认目录和创建完成后再次核对，旧登录操作不能在新登录中继续发消息。新会话草稿在create之前用 `captureNewConversationDraft(profile, submittedText)` 捕获源revision；create迟到时只迁移当时提交的文字，用户后改的新草稿留在原位置。群聊的sending/error与发送锁提升到App，组件切走再回来不会重置锁。

### 项目与普通目录工作区

Sidebar 的最近条目统一打开独立聊天详情，通过单聊的 profile/session 或群聊的 owner/room 读取同一段历史。在项目右侧通过标题选择器切换对话时，路由只更新 `chatProfile` 和 `chatSession`，保留 `path` 与 `file`。详情直接渲染该聊天，不挂载 SessionsView 的模式切换、筛选与清单。点击主导航「对话」回到完整 SessionsView。从全局单聊打开关联项目时，当前 profile 和持久化 session ID 优先于该项目上次选中的会话。通用项目入口使用界面记录的上次项目位置。

ProjectWorkspaceView 在同一中央区域显示目录、文件正文或详情，未选项目时显示项目索引。普通项目和沉浸项目聊天共用 ChatView、useConversations 与项目对话选择器。选择操作同时传递 BOT 和 session，新建操作先打开内存草稿，发送时使用项目主目录创建原生会话。

普通文件页也可进入沉浸模式。files URL 记录文件owner `profile`、进入时固定的 `cwd`、当前浏览 `path` / `file`，以及独立的 `chatProfile` / `chatSession`。文件读取继续使用文件owner；新会话通过原生create使用固定cwd，已有会话沿用原生会话上下文。没有project的目录会话下拉按当前profile及cwd路径边界筛选；这只是界面过滤，不改变原生项目归属，也不创建project或新的持久化关系。退出仅移除immersive，保留其余上下文。

普通项目中的文件夹通过路由更新浏览 path，文件使用 file 选中。普通文件页、BOT文档、技能文件、会话文件区、项目与两种沉浸工作区最终都组合 `FileWorkspacePanel`；展开调用对应文件 owner 的 `api.listFiles`，不更新当前 path 或 file。子目录缓存、展开状态、加载和重试由组合内部树维护，owner/root改变后丢弃；旧上下文的异步响应不会写入新树。普通文件页同时保留上一级、根目录及目录导航。各入口共享选择、编辑、保存和未保存保护。

### 文件编辑

Markdown扩展名 `.md` / `.markdown` 默认 CodeMirror 实时预览，可切只读阅读或源码，三者是同一个编辑器；内嵌 HTML 不执行，网络图片不自动加载。

各文件入口由 `FileWorkspacePanel` 组合唯一的目录树 `FileTree` 与唯一的查看编辑组件 `FileEditor`。`FileEditor` 对文本一律使用 `LiveFileSession`（CodeMirror 6；Markdown 的“阅读”是同一渲染的只读状态），图片和 PDF 走预览。悬停预览、数据库记录正文和定时任务输出用同一渲染的嵌入组件 `FileViewer`。公式由 `markdown-live-math.ts`（KaTeX）渲染。业务页只提供内容和可选的读写通道 `live`：提供则自动写盘，不提供则只读（`LiveCodeEditor` 只读时用 `changeFilter` 拦下菜单、批注卡片等程序化改动）。通道在打开文件时绑定对象：文件页与沉浸区来自 `useFileWorkspace`，BOT 文档走 `readDocument/saveDocument`，技能文件限定在技能目录内。离开保护经 `onDirtyChange` 交给 App；原生 write-text 无原子版本检查，不能宣称等同 CAS。普通项目与其沉浸编辑器共享内存里的显示方式。具体跨层验证状态见 [问题清单](qa/ISSUES.md)。

#### 文件类型查看器（2026-11-30）

`src/features/viewers/kinds.ts` 是类型登记表。HTML/SVG 经 `FileVisualPreview.tsx` 渲染：SVG 以 `data:image/svg+xml` 静态图片显示（不执行脚本），HTML（`.html` / `.htm`）委托给 `src/features/viewers/HtmlPreview.tsx`，复用 `DeliveryBlocks.tsx` 的 `previewDocument`（严格 `sandbox="allow-scripts"`、不含 `allow-same-origin`、保留 CSP `connect-src https:; form-action 'none'`），并新增可选 `forwardEscape` 仅在文件预览里将未拦截的 `Escape` 按随机 `token` 经 `postMessage` 转发以退出全屏。全屏状态统一由 Hash URL 参数 `fullscreen=1`（`AppRoute.previewFullscreen`，仅在带 `file` 时生效）驱动，经 `FileWorkspacePanel` / `ResidentTabEditors`（仅透传给当前激活标签）/ `FileEditor` / `LiveFileSession` 受控同步；`.dbase`、`.excalidraw`、`.canvas`、`.mmd`/`.mermaid`、`.csv`/`.tsv`、`.svg`、`.pdf`、`.ppt`、`.pptx` 与图片复用 `src/features/viewers/ViewerFullscreen.tsx`（`useViewerFullscreen` + `ViewerFullscreenBar`）原地固定全屏并保持稳定 `key="body"` 子树，避免切换全屏时卸载重建画板、画布或 PDF 实例。沉浸式工作区阅读激光笔位于 `src/features/laser-pointer/`：`ImmersiveLaserProvider` 仅在 `ImmersiveWorkspaceView` 内挂载（退出沉浸即卸载复位），并在开启时渲染单一全屏覆盖层 `LaserPointerOverlay`（`position: fixed; inset: 0; z-index: 1100`），覆盖左侧目录树、中间文件查看区、右侧 AI 对话及全屏视图；`shortcut.ts` 以单一常量 `LASER_POINTER_SHORTCUT` 同时驱动 `usePointerScopedShortcut`（未开启时限定悬停中间文件查看区/全屏层且非可编辑焦点、无阻挡弹层时响应 `Space`）和 `LaserPointerButton`（Radix `Tooltip` 悬停展示 `<kbd>Space</kbd>`）；`LaserPointerOverlay` 复用 `@excalidraw/laser-pointer` 与二次贝塞尔曲线 `getSvgPathFromStroke` 在透明 SVG 层绘出渐隐红线、单击 `.laser-pointer-btn` 直接关闭、透传滚轮并在左键双击时临时穿透调用 `elementFromPoint` 派发单击（跳过跨源沙箱 `iframe`）；开启态下 `ImmersiveLaserProvider` 在 `window` 捕获阶段响应 `Esc` 与 `Space` 关闭激光笔，全屏下 `Esc` 先关激光笔再退出全屏。文本类可视化组件统一接口 `VisualProps`（编辑器格式文本进、文本出），写回经 `engine.replace`，沿用同一实时同步、合并与冲突处理；组件按需加载。CSV 用自带解析器保留原引号；画布按 JSON Canvas 1.0 写回；Excalidraw 字体由构建时复制到 `public/excalidraw-assets`，不请求外部站点；Mermaid 用 `securityLevel: strict`。二进制类型不经 `read-text`。Web 和远程连接读取图片使用 `/api/fs/read-data-url`（当前 Hermes 上限 16 MiB），PDF 通过 `/api/fs/download` 取字节（100 MiB），音视频使用 `/api/files/stream`（Range、Cookie 鉴权），Word、Excel 和 ZIP 通过 `/api/fs/download` 读字节（30 MiB）。本机 Desktop 使用下文的直接读取通道。PDF 由 `PdfViewer.tsx`（pdfjs-dist 6.5.438）渲染，字符映射、字体、解码器构建时复制到 `public/pdfjs-assets`，不整份引入会影响全页主题的 `pdf_viewer.css`。xlsx 用自带只读解析器 `xlsx.ts`（fflate + DOMParser）。画板字体首次复制后开发服务器需重启一次。docx 渲染进禁脚本 iframe 并关闭 altChunk。

##### 本机文件读写

当前源码将读取和保存分开。Desktop 可直接读取授权的本机文件，Web 和远程连接通过 Hermes 读取。各端的保存请求都提交给 Hermes。已安装录屏版仅对本机 HTML 放开直接读写限制，并由 Desktop 直接写回本机 PPTX，属于中间版本。见[本轮验证](qa/html-full-20261229.md)。

- **本机读取**　[文件服务](../src/services/file-text.ts)与[本机文件适配](../src/services/local-file.ts)请求 Desktop [主进程](../desktop/local-file-ipc.mjs)读取。主进程校验应用窗口、当前本机连接，按当前 profile 和认证会话请求 Hermes `/api/fs/stat`。[本机文件模块](../desktop/local-file.mjs)核对普通文件的实际路径、大小和修改时间，只直接读取授权的同一原件。文本、图片、PDF、Word、Excel、ZIP、PPT 和 PPTX 均可使用本机通道，音视频按 Range 请求分段读取。没有应用层文件总大小上限。可用内存、运行时和各解析器的资源保护仍适用。主进程分段向窗口传送大文件。[音视频播放](../src/features/viewers/useMediaSource.ts)按当前会话再次核对授权，读取结束、取消或失败后关闭文件句柄。
- **授权边界**　Web、远程 Desktop 或不支持本机核对的环境按原权限使用 Hermes。若明确拒绝访问、连接失效、路径或文件身份冲突，停止本次操作。保留敏感路径和链接保护，不允许将远程路径当作同名本机文件。旧响应不能切换到新的文件或 BOT。
- **文本预览**　经 Hermes 的 `GET /api/fs/read-text` 读取普通文本时，默认上限为 8 MiB。HTTP 413 或 `truncated: true` 均提示文件过大不可预览，建议在文件所在电脑的 Desktop 打开。即便 HTTP 请求成功，也不显示、执行或写回截断的内容。
- **文本保存**　[写入服务](../src/services/write-text.ts)统一通过 `POST /api/plugins/daydayos/files/write-text` 提交普通文本，仅在插件返回 404、405 或 501 时回退至 `POST /api/fs/write-text`。本机直读不授予直接写盘权限。各端按 UTF-8 字节数执行 8 MiB 上限，超过时提示只读。若编辑过程中内容超限则停止提交。保存前重读和冲突处理仍有效，回执未知时先核对原件。
- **适用范围**　文件、项目、沉浸工作区、引用文件弹窗和技能文件保留各自的权限和目录范围。仅支持查看的二进制格式不增加编辑功能。PPTX 走下述专用保存流程。项目与目录管理、文档存储、数据库操作及协同系统沿用各自的协议。

##### HTML 文件读写

[HTML 类型判断](../src/domain/html-file.ts)识别 `.html`、`.htm`，不区分大小写。Desktop 可直接读取经核对的本机网页。通过 Hermes 读取时，仅这两种扩展名请求 `full_html=true`，读取上限为 64 MiB。各端的[文本写入上限](../src/domain/file-limits.ts)仍为 8 MiB。旧响应缺少 `byteSize` 时按 UTF-8 字节数判断。

[对话网页卡片](../src/features/chat-messages/DeliveryBlocks.tsx)在用户展开后读取，只提供预览。旧后端可能忽略完整读取参数。返回截断内容时，文件区和对话都提示无法预览，不将片段传入网页沙箱或展示为源码。二进制响应不作为网页运行。

##### PowerPoint 预览、放映与编辑（2026-12-29）

[类型登记](../src/features/viewers/kinds.ts)将 `.ppt` 与 `.pptx` 分派给同一个查看器。[二进制入口](../src/features/viewers/BinaryViewers.tsx)按 `profile` 和 `path` 区分文件。Desktop 直接读取授权的本机文稿。Web 和远程 Desktop 的[下载模块](../src/features/viewers/ppt-download.ts)先用 `HEAD /api/fs/download` 探测大小。100 MiB 以内直接加载，超过 100 MiB 至 500 MiB（含）先提示内存开销，取消后可重新检查。超过 500 MiB 时提示改用本机 Desktop。后端不提供长度时检查 GET 响应头和流字节数，此时可能已开始传输。

Web 和 Desktop 复用 [PptViewer](../src/features/viewers/PptViewer.tsx)。宿主取得文稿字节后，按文件创建独立 `MessageChannel`，将内容和文件名交给[演示组件](../src/features/viewers/ppt-frame.tsx)。该组件在 `sandbox="allow-scripts"` 的 `iframe` 内使用 [`pptx-react-viewer`](https://christophervr.github.io/ooxml/pptx/react/) 5.27.0 预览、放映和编辑。沙箱不具备宿主同源权限。CSP 仅允许带随机 nonce 的应用脚本，禁止表单提交和外部网络资源。关闭外部内容、Google Fonts 和自动保存。Web 和远程连接的输入及解压上限均为 500 MiB。本机不预设输入上限，解压上限取 500 MiB 与原件大小加 128 MiB 中的较大值。解析器仍保留 ZIP 条目保护，成功读取不保证所有文稿都能完整渲染。

演示组件通过专用通道向宿主报告放映和修改状态。Web、远程连接、旧版 `.ppt` 和无法确认本机原件的文稿仅供预览和放映。编辑仅对核对通过且不超过 100 MiB 的本机可写 `.pptx` 开放。点“保存”或在文稿内按 `⌘S` / `Ctrl+S` 才提交修改。编辑稿不走下载流程。[通用文件菜单](../src/components/FileActionsMenu.tsx)的下载操作仍针对已落盘原件。

本机编辑通过 [Desktop 进程间通信](../desktop/ppt-ipc.mjs)授权。主进程核对应用窗口、本机后端和当前 profile 对应的 `/api/fs/stat`，确认实际路径、大小、修改时间及原件的 SHA-256。文稿沙箱不能自行指定写入路径。保存前按授权时的文件身份和版本复核，冲突时停止且不自动重试。

若引擎的 `getSaveSnapshot()` 报告 `keepOriginal`，中止保存。[客户端保存检查](../src/features/viewers/ppt-save.ts)核对 PPTX 类型、关系、主部件及宏和签名标记。原件或导出字节超过 100 MiB 时提示超限，不提交。核对通过后，主进程沿用当前登录会话向 Hermes 原生 `POST /api/files/upload-stream` 提交 `multipart/form-data`，包含 `file`、原 `path` 和 `overwrite=true`。由 Hermes 执行写入。[文件校验](../desktop/ppt-file.mjs)按原路径和提交内容的 SHA-256 复核写后结果。若网络中断或服务端返回 5xx，先重读核对，无法确认时保留修改并提示用户核实，不自动重传。保存成功只确认提交时的修订。写前检查与 Hermes 接收文件之间仍有并发修改窗口。见[本轮验证](qa/html-full-20261229.md)。

[Vite 插件](../scripts/ppt-frame.ts)调用 esbuild 把查看器、样式和中文词典打成独立脚本，供沙箱加载。开发时首次请求才编译，生产构建通过 `virtual:ppt-frame-url` 引用随应用发布的脚本。[构建配置](../vite.config.ts)将查看器与 OOXML 依赖包附带的许可和声明复制到构建目录的 `licenses/`。

#### 本地优先协同与多方编辑基础层（2026-12-22）

设计方案见[本地优先 Markdown 多方编辑与 Y.js 协同架构方案](proposals/local-first-collab-sync.md)。按 `3 → 2 → 1` 拆分为三层可独立演进的模块：

1. **内容操作协议层（阶段 3）**：`plugin/dashboard/doc_store/content.py` 提供 `read_doc`、`patch_doc`、`set_prop`（复用 `frontmatter.set_frontmatter_key` / `strip_frontmatter_key`），按 `_id` 或路径定位并校验 UTF-8 SHA-256 `expectedVersion`，暴露于 `doc_store` CLI 与 `/projects/{project_id}/docs/content/*`。
2. **本地合并与防回声层（阶段 2）**：`src/features/live-file/shadow-store.ts`（`contentHash`、`EchoGuard`、`ShadowBaselineStore`）、`text-diff.ts`（`computeTextDiff`/`applyTextOps`）和 `structured-merge.ts`（`mergeStructuredMarkdown`：YAML 顶层字段级三方合并 + 保护 `_id` + 正文 `mergeThreeWay`），已接入 `LiveFileSync` 与 `LiveFileSession`（`.md` 自动开启结构化合并）。
3. **协同协议、真实 Y.js 与编辑器接线层（阶段 1，2026-12-23 完成接线）**：`src/features/collab/collab-protocol.ts` 定义 `doc:<_id>` 房间、`CollabDocAdapter`、`CollabRoomBridge` 与 `InMemoryCollabDoc`；`src/features/collab/yjs-collab-doc.ts` 基于真实 `yjs` + `y-indexeddb` + `@hocuspocus/provider` 提供 Awareness 远程光标、`observeYjsChanges` 与同步后幂等 `seedIfEmpty`；`cm-yjs-sync.ts` 桥接 CodeMirror 6 `ybody` 双向增量与相对位置光标装饰；`useProjectCollab.ts` 仅对绑定 `.daydayos-hub.yaml` 且 `collab_enabled` 的 Markdown 文档自动建连、只读锁定、离线降级并防回声环刷回磁盘；`LiveFileSession` 显示轻量协同状态胶囊与在线协作者徽章。不改动 `~/.hermes/hermes-agent`。
4. **DayDayOS Hub 接入、双向云同步与托管版本管理层（2026-12-23 补齐）**：采用“单登录账号 + 多 Hub 区分组织/权限”模型（见[简化版方案](proposals/hub-permission-and-access-link.md)）。`plugin/dashboard/hub_client.py` 管理本机 `~/.daydayos-hub/providers.json`（`0600` 权限，仅插件读写，浏览器不存 token），并代理成员/审批、5 类资产浏览、KB 检索、资产安装（`profile` 写 `config.yaml` 嵌套 `daydayos-hub.id`；`skill` 保持 `./daydayos-hub.json` 与默认软链到 `~/.agents/skills/` 并保留 `agents/openai.yaml`）、`GET /hub/managed-status` 版本对比、Profile/Skill 打包发布（`POST /hub/profiles/{profile}/publish`、`POST /hub/profiles/{profile}/skills/{skill_name:path}/publish`，Profile 自动剥离记忆/会话/密钥及外部软链技能并同步 `daydayos-hub.skills` 清单，Skill 解析软链至中心库并保留 `agents/openai.yaml`）、项目双向/推送/拉取同步（基线存 `.daydayos/hub-sync-state.json`、远端删除迁入 `.trash/hub-sync/`、冲突副本保留双份）、二进制软锁与评审批注；前端由 `HubsView.tsx`、`ProjectHubBadge.tsx`、`ProjectHubSyncDrawer.tsx`、`HubVersionBadge.tsx` 及 `HubPublishDialog.tsx`（嵌入 `BotCard` / `BotsView` / `BotProfileView` / `BotSkillsPanel`，非托管对象零干扰；未登录时“同步到 Hub”置灰，未绑定时弹窗选择或新建 Hub）承载。

#### 沉浸工作区文件标签栏（2026-12-22）

`src/features/file-tabs/file-tabs.ts` 提供纯状态函数与本机偏好存储（`daydayos.immersiveFileTabs.v1`，按 `project:<owner>:<projectId>` 或 `files:<profile>:<root>` 隔离；不改变 `AppRoute.file` 单文件 URL 权威，也不构成业务记录库）。`src/components/FileTabBar.tsx` 与 `src/components/ResidentTabEditors.tsx` 经 `FileWorkspacePanel` 的可选 `editorTop` / `editorContent` 插槽挂载在编辑区顶部；沉浸模式下 `useFileWorkspace` 通过 `skipFile: true` 不再随 `route.file` 重置单文件预览，改为由 `ResidentTabEditors` 按唯一文件路径管理最近访问的编辑器，且 `App.tsx` 的路由离开保护对同一沉浸工作区内切换标签放行、对关闭脏标签/退出沉浸/跨项目/关网页汇总全部常驻标签的 `dirty` 状态。`ImmersiveWorkspaceView` 将目录树、AI 对话（`onOpenDelivery`）和正文链接（`onOpenLink`）分别标为 `tree`、`chat`、`link` 三类入口，并在 `App.tsx` 的 `finishMove` 中经 `updateStoredFileTabsForMove`、`movedFileEvent` 同步重命名/移动后的标签与常驻实例路径及读写目标。非沉浸页面不启用 `editorTop` / `editorContent` / `canOpenInNewTab`，保持既有简洁行为。

#### 文件标签的内存与恢复

`ResidentTabEditors` 按工作区、文件所属身份和登录代次隔离。只有访问文件才更新使用顺序。最近 4 个路径保留 `FileEditor`，后台通过 `active: false` 暂停实时文件的轮询和监听，重新激活时核对外部改动。较早的普通路径卸载编辑器，同时清理正文、回退缓存、回调和读取标识。每次装载拥有独立的 I/O 对象，旧读写结束时只更新原实例。移动文件时迁移位置快照，未完成的读取在新路径重新发起。

`tab-view-state.ts` 只保留显示模式、主选区和滚动坐标。快照不含文档、编辑器、DOM 或撤销栈，关闭文件的最后一个标签或离开工作区即清除。再次选中时沿用原文件读取入口。内容缩短时收窄选区，Markdown 正文与源码偏移分开处理，异步加载后恢复可用的滚动容器。预览窗口内部的缩放、页码和 iframe 页面状态不保证恢复。

`tab-retention.ts` 在每个文件内分别计数待处理操作。`LiveFileSync.needsRetention()` 覆盖输入防抖、临时草稿恢复、写入与回执核对、冲突及失败后仍有的本地修改。附件上传、标题和属性草稿、批注输入、数据库编辑及独立写入也会保留宿主标签。最后一个操作完成后重新检查，普通保存不额外触发离开确认。标签栏新增时的 30 项上限独立计算，固定和受保护的标签不参与自动淘汰。若全部受保护可暂时超额，下一次新增时再检查。见[验证与边界](qa/file-tabs-memory-20261230.md)。

#### 沉浸工作区实时编辑（2026-11-27）

文件页、BOT 页、技能文件与两种沉浸工作区传入 `live`；项目详情与会话文件区不传，只读显示。

- **编辑器**：`LiveCodeEditor` 使用 CodeMirror 6，与官方 Desktop `code-editor.tsx` 同库、同版本（state/view/commands/language/language-data），语言按 `LanguageDescription.matchFilename` 按需加载；整块组件懒加载，不进首屏包。`@codemirror/merge`（冲突时的行内对比）、`@codemirror/search` 与 `node-diff3`（三方合并）是在官方基础上的增补。Desktop 自身的编辑器仍是编辑后保存，没有自动保存与外部修改合并，这部分是 Lite 的有意差异。
- **同步引擎**：`src/features/live-file/sync-engine.ts` 与界面无关，维护 base（上次与磁盘一致的内容）、local（编辑器内容）和磁盘最新内容，所有读写串行排队。自动保存：打字 `edit()` 停止输入 800ms、连续输入最多 5s；一次性修改 `replace()`（数据库视图设置、属性面板、勾选等）立即触发保存且连续多次合并、写入期间的新修改写完后紧接保存（输入法组字期间仍不保存，组字结束后立即写入）。写前重读磁盘，不等于 base 时先合并。外部修改：local 未变则载入；可三方合并则合并后写回；冲突则暂停自动保存，冲突状态保存“冲突处取本地/取磁盘”的两份全文供逐块选择，解决后以发现冲突时的磁盘内容为新 base 再写。写入错误带 HTTP 状态表示服务端明确拒绝（403/413 等需手动重试，5xx/408/429 自动退避重试）；无状态（断网）视为回执未知，先读磁盘核对，相同即成功，不同则记录为“未确认写入”并退避重试，之后在磁盘上看到它时当作自己的写入，避免误判冲突。输入法组字期间不保存、不载入。
- **未完成写入的临时恢复草稿（2026-12-23）**：`src/features/live-file/draft-store.ts` 仅在存在未落盘内容期间把 `{ base, local, savedAt }` 同步写入 `sessionStorage`（键含 `profile`（嵌入正文另加 `:embedded` 区分）与绝对路径，不同 BOT 同名文件不串；`replace()`、`pagehide`、`beforeunload` 及写入失败时写入，覆盖活跃与常驻后台标签页）。重新打开同一文件时先读磁盘再经现有三方合并恢复：磁盘等于 `base` 直接保存 `local`；磁盘已等于 `local` 仅清草稿；磁盘另有改动则自动合并或进入现有冲突界面，绝不盲目覆盖外部修改；恢复读盘失败时保留草稿并沿用 `retryDelaysMs` 自动重试（401/403 保留草稿待手动重试），恢复完成前任何路径均不清掉或覆盖草稿，恢复期间用户的新输入或 `replace()` 以草稿 `base` 为共同祖先合并（冲突进冲突界面，再次刷新也不丢任一方）；文件已移动/删除（磁盘读得 `null`）时走 `missing` 并清草稿，不重建旧路径文件。保存成功、放弃修改、冲突解决、退出登录/切换登录或超过 24 小时立即清除；`sessionStorage` 写满或不可用时静默退回原行为。**边界：该草稿只是未完成写入的临时恢复通道，不是另一套业务记录库，也不写入 `localStorage`。**
- **文本格式**：`text-format.ts` 在磁盘与编辑器之间换算。纯 CRLF 在编辑器内为 LF、写回还原 CRLF；混合换行按 `\n` 分行、`\r` 作为字符保留；BOM 不显示、写回补上。含 U+FFFD 的文本（Hermes 按 UTF-8 解码丢失字节）不进入实时编辑，普通编辑也禁止保存。
- **数据通道**：`useFileWorkspace().live` 固定打开时的 profile 与路径，按[上述规则](#本机文件读写)直接读取本机原件或经 `/api/fs/read-text` 读取（404 视为文件不存在）。[写入服务](../src/services/write-text.ts)优先使用 DayDayOS 插件，在接口不支持时回退到 `/api/fs/write-text`。登录身份变化后拒绝写入。写成功后更新该文件的预览内容；会话结束且有写入或载入时重读一次，供只读预览使用。`refreshDirectory` 静默重读当前目录，`FileTree` 的 `refreshSignal` 静默重读已展开子目录。
- **变化来源**：`useLiveFile` 定时检查（页面可见 2s、隐藏 15s）先调用原生 `/api/fs/stat` 对比元信息指纹（`stamp`），未变时跳过正文读取，变化或接口不支持时再按文件类型读取；窗口切回立即检查；沉浸视图把对话中“已结束工具数 + 是否在回复”作为信号，变化即检查文件并刷新目录。`LiveFileSource.watch` 预留给未来可选的系统文件监听，定时检查继续兜底。
- **离开保护**：只有冲突、写入失败、文件缺失、只读且仍有未写内容时才报告 dirty；仍在等待自动保存的内容在卸载时写完（`dispose`），关闭页面时尝试立即写并触发浏览器确认。

边界：Hermes `write-text` 没有“磁盘未变才写入”的条件写，重读与写入之间仍有极短窗口；纯 HTTP 方案无服务端推送，外部修改最多约 2 秒后发现（正常稳态仅发轻量 `stat`，变更时再按文件类型读取正文）。相邻行的两边修改按 diff3 规则视为冲突。

#### Markdown 实时预览（2026-11-27）

所见即所得不换编辑器：仍是同一个 CodeMirror 文档，`markdown-live-preview.ts` 按语法树加装饰，文本不变，所以同步引擎、三方合并、冲突对比与写盘全部沿用。没有采用 ProseMirror 类富文本编辑器：它们把文档转成结构再序列化回 Markdown，会改写列表符号、空行和表格对齐，第一次自动保存就产生整文件改动，并加大与 Agent 修改的冲突；官方 Desktop 也没有这类依赖。

- **语言**：`.md`/`.markdown` 直接用 `@codemirror/lang-markdown`（GFM 基础 `markdownLanguage`，代码块按 `language-data` 高亮），源码与实时预览共用；其他文件仍按 `language-data` 按需加载。`lang-markdown` 原本就是 `language-data` 的依赖，现按同一版本 6.5.2 显式声明。Markdown 键位（回车续列表、退格删标记）随之启用。解析配置集中在 `markdown-syntax.ts`：在 GFM 与公式之上用 `@lezer/markdown` 的 `remove` 去掉 `SetextHeading`（段落下方单独一行 `-`/`===` 不再把上一段变成标题）、`IndentedCode`（行首缩进不变成代码块）、`HTMLBlock` 与 `LinkReference`（明确不注册 Obsidian `[[...]]`/`![[...]]` 语法，仅支持标准 Markdown 超链接与图片）；同时补齐中文紧邻标点的加粗/斜体兼容、算式单星号乘号保护，以及对齐 Notion 的块边界（紧贴段落输入 `- ` / `2. ` 立即成为列表，列表与引用/Callout 下一行去掉前缀后不再被懒续行吸回原块）。
- **装饰**：行内部分由 ViewPlugin 只处理可视区域，在文档、视口或语法树变化时重建；表格需要跨行整块替换，由 StateField 提供。标记始终隐藏，被替换的区间同时作为 `atomicRanges`。
- **隐藏后的编辑**：`markdown-live-editing.ts` 用 keymap、`transactionFilter`、`inputHandler`、`showTooltip` 处理删除、回车（含空引用行退出、标题与列表首字前插行保留原块）、行首与围栏光标保护、中文/空行无选区暂存格式快捷键和浮动工具条。
- **表格**：`markdown-table.ts` 解析并按单元格改写源码，`markdown-live-table.ts` 是可编辑小部件；改一格只替换该格区间。2026-12-23 修复 `.cm-content { min-width: 0 }` 避免宽表格在 `overflow: visible` 下把正文撑出窄面板，`.cm-md-table` 改为仅横向滚动（`overflow-y: hidden`）并留足手柄与行列加号边距；`.live-file-editor-slot` 声明命名容器 `md-editor`（`container-type: inline-size`），面板宽度 `<=640px` 时按面板自身宽度收窄 `--md-gutter` 与标题/属性留白，同时保持 `.embedded-viewer`、`.is-embedded` 与单元格内编辑器的 `--md-gutter` 覆盖不变。front matter 在开头单独识别，避免被解析成分隔线与二级标题。
- **交互**：复选框点击按语法位置把 `[ ]`/`[x]` 改一个字符，作为普通编辑交给同步引擎；Callout 默认标题在编辑态点击即可直接改名；本地文件引用芯片单击直接打开，普通网页/锚点链接在只读态单击打开、在编辑态单击落光标编辑（⌘/Ctrl+单击或悬停卡片入口打开），经 `markdown-link-target.ts`（与阅读模式共用的 `linkedFile`，沿用官方 `isPreviewFileHref` 判定）区分网页和文件。
- **标准链接、图片与 `.dbase` 嵌入（2026-12-22 调整）**：已移除 `wikiSyntax`、`WikiLink`/`WikiEmbed` 节点、`wikiParts`、`WikiImageWidget`、`wikiOpener` 及 `@flowershow/remark-wiki-link` 依赖；`markdown-live-preview.ts` 在 `Image` 节点要求存在 `URL` 子节点（确保 `![[...]]` 和无地址 `![文字]` 按纯文本保留），本地标准图片经 `markdownLinkTarget` + `insideRoot` 读取 `/api/fs/read-data-url`，本地 `.dbase` 嵌入 `![名称](相对路径.dbase)` / `![名称](相对路径.dbase#视图名)` 通过 `BaseEmbedWidget`（`markdown-live-wiki.ts`）和 `features/bases/embed.tsx` 按相对路径直读 `/api/fs/read-text`（不走按文件名模糊查找，远端 URL 按图片占位处理）。`doc_store`（`links.py`、`scope.py`，`index.VERSION = 2`）与 `nativeScan.ts` 同步只解析、索引、分类 `链接`/`嵌入` 并重写标准 Markdown 超链接与图片。`features/wiki-links/wiki-links.tsx` 仅保留工作区搜索上下文 `WikiScope` / `WikiScopeValue`。
- **显示方式**：`ProjectFileEditorState.markdownView`（`reading | live | source`，缺省 `live`）只在沉浸工作区使用；文件页的 `readingMode` 不受影响。冲突期间强制源码，避免隐藏装饰与 `unifiedMergeView` 叠加。

#### 文件引用与项目内移动（2026-11-29）

- **引用**：`markdown-file-links.ts` 用官方 `@codemirror/autocomplete`（6.20.4）提供 `@` 补全；文件查找由 `listing-search.ts` 遍历原生 `/api/fs/list`（跳过隐藏项和依赖目录，最多 600 个目录，结果缓存 5 秒），`@` 和断链找回共用。不用 `complete.path`：网关只在带会话时应答且根目录取会话 cwd，文件编辑器会一直得到空结果。`features/file-links` 生成相对链接，用 `HEAD /api/fs/download` 判断断链，用 `/api/fs/read-data-url` 读工作目录内图片。
- **插件接口**：`plugin/dashboard/plugin_api.py` 经清单的 `api` 字段挂载到 `/api/plugins/daydayos/`，由 Hermes 进程托管。提供 `GET health`（前端启动门禁，未检测到插件时拒绝进入工作台）、`GET bot-metrics`（单次请求汇总全部或指定 profile 的默认模型、技能数、定时任务与 MCP 连接数）、`POST projects/{id}/move/preview`、`POST projects/{id}/move`（带预览 token；2026-12-16 起文档与同名文件夹成对移动、引用由索引找出，响应带 `companion`）、`POST projects/{id}/docs/*`（编号、配对、引用、复制、对账，十七个接口，见[文档存储与管理层](#文档存储与管理层2026-12-16)），以及编辑器资源上传 `POST projects/{id}/assets/upload` 和 `POST files/assets/upload`（读取当前文档磁盘创建时间 `YYYYMMDDHHmmss.SSS` 并原子写入同目录 `.assets/[timestamp]/`）。归属 profile 放请求体：Hermes 只允许启动 profile 的用户插件副本应答 `?profile=`。允许范围从该 profile 的原生 `projects.db` 或默认工作目录读取，客户端不能指定根目录。
- **安全与一致性**：解析父目录符号链接后仍须在项目内；拒绝移动项目根、符号链接、凭据文件及覆盖已有目标；SSH 远程文件拒绝。预览后内容变化返回 409。移动用 `os.rename`，链接文件逐个原子替换并复核哈希；整体不是事务，目标检查与改名之间有极短窗口。

### 当前文件到对话草稿

`FileReferenceButton`在App取得文件owner/path/完整性/dirty及目标profile、持久化ID、runtime、cwd、draftScope。旧会话须恢复runtime后，使用`completeReferences`/原生`complete.path`得到精确文件候选；显示标签、前缀或目录不作为文件确认。新草稿没有runtime时不调用空候选接口，只在同owner、固定cwd且路径在cwd内时准备语法。两者都拒绝dirty、二进制、截断、路径不完整/越界及命令/技能输入。

引用token选择可用引号包住完整绝对路径，避免空格、冒号等被误解；无法安全表示时明确拒绝。异步操作按完整文件/聊天身份和草稿生命周期核对，追加时读取当前草稿，不覆盖核对期间新增文字，目标变化则作废。`useConversationDraft`提供指定草稿插入准备；App把成功动作接到显示目标面板与ChatView输入焦点，不调用create或send。

项目新草稿按owner+project ID隔离；普通目录沉浸按文件owner+进入时固定的`directoryChatRoot`隔离，与普通新聊及其他目录分开。兼容缺cwd的旧文件沉浸深链时，先把可确定的根目录固定到路由，浏览子目录不改变新会话目的地；首次发送迁移相同scope草稿，不带走别处输入。

候选校验不是权限或文件内容承诺；新草稿语法准备更不等于原生已读。明确发送后Hermes在其冻结的policy cwd解析、解析符号链接、检查allowed root并读取当时已保存内容。[原生契约证据](qa/evidence/continue-work-20261118/file-reference-contract.json)仅验证抽取parser的6种语法与静态边界，不能替代LIVE。

### BOT管理、任务与统一连接

`BotsView`保存目录级预览对象，点击卡片只打开`BotPreviewDialog`；弹窗复用目录层已有的原生模型、技能和普通会话统计，只负责身份识别与“开始聊天 / 查看详情”分流，不另建持久化状态。`BotProfileView`按BOT身份重建全屏工作台，内置SOUL/记忆/日记/文件/工作空间/技能/项目，基本设置、定时任务与连接通过`extraTabs`组合。BOT URL缺省进入SOUL。所有栏目使用同一工作台标题和内容区滚动，切换时归零滚动位置，不保留概述封面或吸顶耦合。tab由Hash路由控制，受控切换只交给App导航保护，不双重确认或提前清dirty。文件/技能内部切换自行保护，基本设置/任务/MCP/账号别名表单把dirty交给父层；失败保留输入，迟到请求不更新另一个BOT页面。

`bot-directory`通过原生profile协议创建BOT和更新基本设置；显示名与分组归属保存在`ui_meta['hermes-bots']`，写入带namespace版本检查，保留其它字段。创建分组至少选择一个 BOT。移动前核对目标，写入按 profile 校验版本。涉及多个 BOT 的改名或解散逐个报告结果，跨 profile 写入没有原子事务。目录和资料页收到回执后重新读取 BOT 清单。简介和默认模型以窄字段更新并读回，原生接口没有与namespace相同的原子CAS保证。`session-management`先确认profile及持久化session身份，再提交改名、归档/恢复或删除；结果不明时核对同次操作。App负责刷新普通/归档索引、同步项目标题，并清理删除对象的草稿与导航目标。

profile home来自`GET /api/profiles`按name精确选path，不能使用会返回启动home的旧`config.get key=profile`。文档分栏严格按来源：

- `soul`只返回roster home的`SOUL.md`；通过`GET/PUT /api/profiles/{name}/soul`读写，读取结果保留原生`exists`，缺失文件显示为尚未创建而不是空文件。
- `memories`只浏览`memories/`下的可见Markdown，最多三层普通目录；跳过隐藏项、`.lock`/`.bak`，并排除原生列表明确标记为符号链接的目录或文件。若响应未提供链接元数据，前端不能另行承诺通用符号链接识别。`MEMORY.md`固定优先，其次`USER.md`，其余按相对路径自然排序。Hermes核心记忆仅指这两个根记忆文件；嵌套`user/*.md`是profile本地组织约定。
- `journal`只收`journal/`直接子文件中合法日历日期命名的`YYYY-MM-DD.md`，不递归、不根据内容猜日记；按文件名校验日期并从新到旧排序。
- `files`只返回profile home根层其它可见Markdown，排除`SOUL.md`，不重复记忆或日记。

核心记忆、日记与其它根文件使用带当前profile的filesystem读写；保存前比较内容、完整性和canonical path，但重读后至写入前不是原子事务。`MEMORY.md`/`USER.md`绕过memory tool的结构、配额、威胁扫描与审批链，且修改已冻结会话的提示快照不会自动生效。工作目录保存先验证目录，并以最小patch更新`terminal.cwd`，现有session.cwd不改变。

技能启停与Agent编辑保护分离。技能详情先调用原生content接口取得`SKILL.md`内容和真实路径，再以该文件父目录作为技能根目录；根目录与子目录通过当前profile的`/api/fs/list`读取并由`FileWorkspacePanel`组织的`FileTree`懒展开，普通文本通过统一文件服务读取并由 Hermes 保存。前端拒绝技能根目录之外的路径，读取返回的canonical path也必须留在根目录内。`SKILL.md`保存继续使用原生skills content接口，保留frontmatter校验和技能缓存刷新；其它支持文件沿用文件服务，按[本机读取和 Hermes 保存规则](#本机文件读写)处理。写前重读基线，冲突时保稿拒写。

实机发现：原生列表扫描支持分类目录符号链接，content/edit/lock的`_find_skill`使用`Path.rglob`却无法遍历它。Lite仅在content404且名称为安全分类相对路径时，通过选中profile的home解析`skills/<完整名称>/SKILL.md`，再以真实路径继续浏览文件树，不猜basename，不改Hermes源码。该fallback的`SKILL.md`是直接文本编辑，不经过skill manager的frontmatter校验；截断/二进制仍不能保存。toggle仍提交完整load_name；lock404明确失败，不自建保护状态或修改usage sidecar。尚无技能市场安装/卸载入口。

文件浏览与编辑最终由唯一受控`FileWorkspacePanel`高层组合承载。六个业务入口是`FilesView`、`BotFilesPanel`、`SkillFileWorkspace`、`ProjectWorkspaceView`、`ConversationWorkspace`和`ImmersiveWorkspaceView`；业务页不再直接装配`FileTree`或`FileEditor`。通用组合统一目录搜索、文件选择、当前项高亮、加载/失败、关闭、dirty handoff和按容器宽度切换“目录/文件”。

共享契约支持`treeLead`在目录主体中加入项目身份/说明，controlled `query/onQueryChange`与`panelState/onPanelStateChange`承接路由级搜索和面板状态，`autoShowFile`允许外层聊天/详情活跃时保留休眠文件目标，`forceCompact`让已受约束的宿主内部固定使用单工作面。会话和沉浸在外层“聊天/文件”分栏内再组合共享目录/编辑器。业务页仍分别拥有真实owner、root、路由、读取和保存协议，通用组件不识别技能、项目或BOT业务。

技能详情因为需要“卡片列表→竖排清单→README/SKILL文档→文件Tab”的业务层级，用只读的`FileEditor`显示文档，并在文件Tab挂载`FileWorkspacePanel`。技能context包含profile、完整技能名称与真实根目录，防止不同BOT、同名技能和链接目录串状态。

任务默认以暂停状态新建，暂停计划与取消正在执行是两个独立动作。仅有真实session ID的运行记录可进入对应profile会话。原生HTTP424且`job_saved`表示任务已保存但注册失败，界面刷新并提示不要重复创建；网络中断造成创建结果不明也明确提示先核实。未提供独立模型/provider/skills/repeat高级字段，更新保留未编辑字段。

所有服务都在同一连接管理tab内。MCP属于当前profile；插件提供条目仅查看/测试，原生插件设置负责修改。修改MCP前重读当前配置，比较目标条目并合并最新其它entry，再提交原生要求的完整MCP map。既有URL、命令、参数、环境变量默认留空表示保留；替换或清除必须显式输入/选择。卡片隐藏URL认证信息和参数值，凭据经原生API更新且不回显。此重读检查同样不是原子CAS。

官方应用目录、账号和授权使用`connectors.*`，连接操作带`owner:{type:'account'}`及当前profile；同一Hermes账号的BOT可能共享连接。账号移除确认说明影响范围，权限开关带当前member revision并遵守组织限制。授权等待使用原生operation，停止等待不等于撤销账号授权。未启用连接能力、缺少支持身份或被组织策略限制时显示真实状态，MCP区域独立可用；不为Notion等单一品牌建立特例页面。

## 路由与状态

| 地址形式 | 意义 |
| --- | --- |
| `#/home` | 首页 |
| `#/bots` / `#/bots/{profile}` | BOT 清单 / 个人资料 |
| BOT URL 的 `tab=soul/memories/journal/files/workspace/skills/projects/settings/automation/mcp` | SOUL、记忆、日记、根目录其它文件、工作目录、技能、拥有/参与项目、基本设置、定时任务、统一连接；BOT URL 缺省为SOUL |
| `#/sessions?profile={profile}&q={text}` | 已筛选会话清单，不自动打开会话 |
| 会话 URL 的 `archived=1` | 已归档单聊清单或会话；群聊和新会话不使用此参数 |
| `#/sessions/{profile}/{sessionId}` | 单聊；筛选与会话列表仍在 |
| `#/sessions/{profile}/new` | 新会话输入，发送时才创建 |
| `#/groups/{ownerProfile}/{roomId}` | 完整对话浏览中的原生群聊 |
| `#/sessions/{profile}/{sessionId}?layout=detail` | 独立单聊详情，保留原身份和文件入口，不挂完整列表 |
| `#/sessions/{profile}/new?layout=detail` | 独立新草稿，明确发送才创建 |
| `#/groups/{ownerProfile}/{roomId}?layout=detail` | 独立群聊详情，沿用原owner/room |
| `#/projects/{ownerProfile}/{projectId}` | 项目工作区 |
| 项目 URL 的 `path`、`file`、`immersive=1`、`chatProfile`、`chatSession` | 目录、文件、沉浸与对话上下文 |
| `#/boards/{boardId}` | 看板 |
| `#/files?profile=...&path=...&file=...` | 文件工作区 |
| 文件 URL 的 `immersive=1`、`cwd`、`chatProfile`、`chatSession` | 普通目录沉浸、固定新会话目录与聊天身份；退出只移除immersive |

`layout`仅用于实际单聊、单聊新草稿或群聊详情；未带参数的旧深链保留完整浏览布局。`useHashRoute`将各模块已接受的位置存入当前history.state；详情不覆盖sessions浏览记忆，主导航「对话」与「全部对话」恢复原筛选/搜索/归档/选中项，无记忆则回该类型清单。App把layout纳入编辑/操作离开上下文，取消时不改URL或记忆。身份变化清理导航与草稿边界。

普通项目、会话文件工作区和沉浸通过`ResizeObserver`测量实际可用宽度，小于900时切换面板；初次没有有效测量时使用媒体查询兜底。沉浸目录、以及已打开文件的会话目录在视口≤1440默认收起，显式true/false选择覆盖自动值。隐藏面板保持挂载；这些是临时界面状态，不新增业务记录。完整对话浏览位置恢复限于路由级筛选/选中项，不等于跨板块消息滚动位置持久化。

本轮MR-01接线使用`WorkspacePanels`的临时互动候选，仅在compact布局选择当前面板，不让宽屏详情被被动互动替换。`WorkspacePane`正文捕获主键pointerdown、非Ctrl缩放wheel、touchstart及键盘动作；正文外的目录会话选择器也接同一互动入口。Tab由keyup的新目标记录，程序focus/scroll不记录。`continuityKey`按工作区身份及显式目录/文件目标隔离，变化时清除旧候选；同工作区切聊天不另造workspace，选聊被接受后明确`show('chat')`，聊天内容/草稿/阅读独立按原生身份隔离。`show()`目标优先于来源捕获，显式collapsed=true不被resize打开。没有手动收放选择时，明确使用过的自动折叠目录可临时保持展开。父会话工作区与内层文件/聊天分别维护自身候选，不写URL或持久业务记录。App传路由的`selectedFilePath`和`routePath`作为已请求目标，避免把迟到文件content/目录结果误当导航意图；目录接受来源只在true回执后记录，取消不残留。

`reading-layout-anchor.ts`保存可见最内层DOM块及视口偏移；同文长块可恢复相对进度，块文字变化不用旧比例。`useMessageReadingScroll`和`FileEditor`在有效尺寸变化后恢复，隐藏/零尺寸不覆盖旧锚点。程序布局滚动不解除阅读暂停、不触发加载旧页；原本跟随最新才继续贴底。文件源码按行包装且保留原textContent；编辑只调整当前焦点textarea的内部滚动以使活动选区端可达，不改文字、焦点或选区，不触发保存。位置是同挂载界面状态，不是字级精确定位或跨刷新恢复。定向证据和真实几何验证边界见[本轮报告](qa/customer-acceptance/task-continuity-20261118.md)，代表浏览器结果限操作结束后的尺寸变化；重叠滚轮MR-02的原失败与后续静止条件证据分别保留，本轮已知compact交叠窗口的实际复验另见当前报告。

参数通过 URL 编码处理。搜索替换当前历史记录；选实体正常进入历史，刷新和前进后退按 URL 恢复。非法路由显示返回入口，不靠数据装载顺序猜测选中页面。

## 桌面应用连接

### 桌面首次设置

Windows 的[本机连接](../desktop/hermes.mjs)按每次 CLI 调用设等待上限。检查版本、读取配置、检查工作台和申请登录链接各最多 120 秒，已有安装和内置运行包采用相同规则。启动沿用内置版的 `gateway ensure --no-replace --timeout 360` 和就绪检查。收到 503 时等待本机服务就绪，仍需核对服务归属。用户可中途停止，超时不会自动重做写入或申请第二张登录票据。见[Windows 冷启动记录](qa/windows-desktop-base-bots.md#parallels-复测2026-12-31)。

[桌面主进程](../desktop/main.mjs)始终加载同一个本地应用。旧的独立 `connect.html` 已移除，原版 DayDayOS Setup 的双栏步骤、进度与日志移入 [SetupFrame](../src/features/setup/SetupFrame.tsx)。仅受信任的桌面桥才进入[首次设置](../src/features/setup/useDesktopSetup.ts)。浏览器、明确的 WebSocket 或 `HERMES_API_ORIGIN` 和已有远程选择沿用原路径。

1. [setup.mjs](../desktop/setup.mjs) 将检查、安装、进度和完成 IPC 绑定到主框架和当前目标。已有 `onboardingCompletedVersion >= 1` 时不枚举 AI 服务或运行安装器，仍执行工作台正常身份、插件与连接检查。`desktop:setup-required` 仅读取进入条件。需要设置时先显示欢迎页，点击「立即安装」后才查本机状态。检查失败、同名冲突、已停用或用户移除的组件均不自动覆盖。
2. [hermes.mjs](../desktop/hermes.mjs) 在检查 CLI 时关闭惰性安装。完整桌面包在新机使用[固定版本运行包](desktop-runtime.md)，从安装目录读取启动程序、解释器与预编译 Webapp。仅在点击后且数据目录空白时才写入 `.daydayos-managed.json`，记录随机安装标识和回环端口，供中断后继续。该文件不标记向导成功。新安装先调用随包官方安装脚本的 `config` 阶段写入版本化原版模板，之后仅通过 Hermes CLI 配置本机访问、启用随包插件和启动服务。已配置用户沿用自己的 CLI，无法确认的目录不初始化。仅旧版主插件存在启动时批量改技能的逻辑且服务已停止时，在第 3 步显示「备份并更新」。用户确认后再次核实后台未运行，再备份并更新主插件。停止安装不会终止独立后台。
3. [DesktopSetup](../src/features/setup/DesktopSetup.tsx) 复用本机启动和会话核对。已配置公网回调的服务仅在真实监听与已保存的回环端口匹配、服务要求登录、插件已启用时复用。允许官方状态行尾随的纯 HTTP 提醒，不以公网地址为目标，不为这种配置启用或启动服务。用户名和密码直接在第 4 步提交。App 验证身份、插件、Gateway 和 `default` 后挂载 [ProviderSetup](../src/features/setup/ProviderSetup.tsx)。第 5 步先读取 `profiles.list` 中唯一的 `default` 和该助手的 `model.options(explicit_only=true, include_unconfigured=false)`，不带会话。已有服务按原生标识去重，依据明确保存的默认项预选，支持原生别名，忽略匿名试用。底部同步所选服务和模型。点「下一步」沿用只核对，不写模型。切换已有服务前复核默认值，用户确认模型后才提交。远程入口复用地址对话框，切换成功后重载并按远端要求登录，不为远端配置助手。
4. 首次接入、添加或重连时，[服务目录](../src/features/setup/provider-catalog.ts)合并原生 `model.options(include_unconfigured=true)`、`/api/providers/oauth` 与 `/api/env` 的服务元数据。首三项按 ChatGPT、MiniMax、Gemini 排序，缺项说明限制，其余全量展示。[服务流程](../src/features/setup/provider.ts)按 `default` 发起、轮询及取消授权，或验证并保存内置密钥。原生探针未验证密钥时提示限制。用户可换掉推荐模型。通过 `profiles.configure` 写入，原生要求确认时等用户确认。自定义地址仅支持 HTTPS 或本机 HTTP，通过 `/api/providers/validate` 发现模型，用 `/api/model/set` 的 `main` 范围保存并核对地址。
5. 回读 `profiles.list`，按已保存服务发起 `setup.runtime_check`，核对服务身份和模型，再次核对默认配置。拒绝匿名路由、替代服务和不同模型。目标、身份变化后丢弃迟到回执，写入状态不明时只核对。此检查通过仅进入[示例对话](../src/features/setup/SetupConversation.tsx)。
6. 用户点击「发送」后，[对话请求](../src/features/setup/provider-chat.ts)在同一连接核对默认项和原生能力，通过 `session.create` 创建独立隐藏的 `oneshot` 会话，指定服务和模型、空工具集、单轮和运行时限。仅提交一次固定问候。按会话、所属身份和本次受理编号读取 `prompt.receipt(include_result=true)`。只有请求完成、实际调用模型、成功返回非空正文且服务及模型匹配才继续。仅显示纯文本。等待超时或停止时尽力取消本次请求并解除订阅。该会话由 Hermes 保存，向导不复制聊天记录。
7. 回复后重新核对默认项。第 7 步在应用数据目录的 `config.json` 中合并保存 `mode`、`lastApi`、`onboardingCompletedVersion: 1`。保存失败只能重试保存，不重新发送。成功后第 8 步显示回复，自动进入工作台，复用原连接。凭据不写入桌面偏好、前端存储或安装日志。

本机完成时，桌面仅为受管地址同时保存 `localRuntimeId`。重开只在完成标记、本机地址、端口与安装标识均相符时尝试恢复原后台。使用官方 `gateway ensure --no-replace`，核实实际监听和用户身份。显式目标、远程连接及独立安装不享有自动启动资格。

自定义模型使用默认助手保存的端点和原生目录中唯一、已认证的服务匹配，支持带括号的自动名称。裸 `custom` 占位条目本身不提供成功证据。对话回执明确指向别的服务、模型、地址或备用路由时不写完成标记。受管后台不获取 Nous 注册的 Google 登录凭据，首次向导保留 Gemini API 密钥和已连接服务。

后续切换通过左下角连接设置或菜单打开 `BackendSwitchDialog`。主进程持有后端地址，[本地代理](../desktop/server.mjs)转发并拒绝目标不匹配的请求。切换时清理 Cookie。远程地址作为 `remoteUrl` 和 `lastApi` 保存。详见[验收结果](qa/desktop-setup-20261230.md)。

### Desktop 本机静默认证

设置中只在当前进程中记住核实的本机端口，完成后才保存首次选择。已有任务不会因首次设置而被中断。

[本机检查与启动](../desktop/hermes.mjs)只对当前窗口和已核实的本机目标开放。先确认默认根配置启用了 Webapp，回环地址及端口匹配，未设公网地址或独立监听。仅在健康探测明确拒绝连接、官方状态为停机、控制面也确认无进程所有者时提供「启动并连接」。点击后重新校验并执行 `gateway ensure --no-replace --json`，合并并发启动。即使回执丢失也按真实状态复核。后台切换使旧检查失效。此操作不调用安装器或旧的自动配置流程。

[认证服务](../src/services/auth.ts)先确认当前窗口在 Hermes 的身份。只有 Desktop 连接当前本机后端、`GET /api/auth/me` 返回 401，且 `GET /api/health` 明确返回 `ok: true` 和 `auth_required: false` 时，才允许尝试本机静默认证。已有会话直接复用。Web、远程地址、强制登录、健康状态不明或身份检查出现其他错误时均不调用本机 CLI。

[Desktop 主进程](../desktop/webapp-auth.mjs)对现有服务使用 Hermes 官方 `hermes webapp --no-open --skip-build` 获取私有一次性启动链接，只向当前同源后端 `POST /webapp/window-session` 兑换窗口会话。会话凭据只保留在主进程内存，不交给渲染进程，不写入配置、日志或前端存储。此流程不需要密码，也不修改 Hermes 的登录或外网访问设置。

主进程先复核健康状态、身份和 CLI 报告的服务地址。兑换后，主进程和当前窗口分别检查 `/api/auth/me` 的 `loopback` 身份。[本机代理](../desktop/server.mjs)仅给当前窗口及其文件 IPC 的匹配请求附加会话凭据。一次性标记绑定请求方法、路径和查询，30 秒后失效。其他进程直接访问代理不会继承此权限。WebSocket 仍使用原生短期票据。切换目标、重新加载或销毁窗口会清理会话、待处理的标记和旧连接。

本机授权失败时可重连，切换地址收在连接设置中。在 Desktop 连接本机 Hermes（含账号登录模式）时，`HermesStatusPopover` 会在进入 `restarting`/`error`、每次重连尝试及打开弹窗时主动调用只读 `desktop:local-diagnostics`（`gateway_state.json`、`gateway.pid` 存活检测 `pidAlive`、非 Windows 平台端口 `lsof` 检测与 `portChecked`、macOS `launchctl` 与日志尾部），直接把「正在重启 / 进程在线无响应 / 已停止或未监听」展示在 `Hermes` 状态行与顶部摘要；确认本机已停止时解除 `restarting` 下行内「启动」按钮的禁用态。此只读检查不放宽 `privateWebapp()` 的自动拉起边界。静默认证见 [A05](qa/customer-acceptance/test-matrix.md#a05) 和[原轮次记录](qa/local-webapp-auth-20261229.md)。本次打开、启动和恢复见 [A06](qa/customer-acceptance/test-matrix.md#a06) 和[执行边界](proposals/daydayos-connection.md#证据与限制)。

## 选择项目目录（2026-11-28）

与官方 Desktop 的 `selectDesktopPaths` 同样分两路：Electron 壳经 `preload.cjs` 暴露 `pickFolder`（仅应用自身页面的顶层框架），本机连接时用 `dialog.showOpenDialog`；浏览器或远程连接用 `DirectoryPicker` 弹窗读 `/api/fs/list`。弹窗为本项目实现，未复制官方 `remote-picker.tsx`（它依赖官方组件库与 i18n）。

## Hermes 插件（2026-11-28）

`plugin/` 为插件源，`scripts/plugin.mjs` 组装 `plugin-dist/daydayos`：`plugin.yaml`、`__init__.py`（`register_cli_command('desktop-lite')`）、`dashboard/manifest.json`（隐藏页签，仅为让 Hermes 提供静态文件）、`dashboard/app`（以 `--base=./` 构建的网页）、`desktop/`（壳源码）。2026-12-22 起组装 `skills/` 与 `dashboard/doc_store/` 时跳过 `__pycache__`、`*.pyc` 与 doc_store 缓存文件（`.files.jsonl`、`.files.index.jsonl`、`.index.jsonl`、`.trash.jsonl`、`.trash.index.jsonl`、`.DS_Store`），并自动剥离 `skills/` 下 `.md`/`.markdown` 开头 frontmatter 中的 `_id`（仅剩 `_id` 时连同空 frontmatter 块一并移除，不动正文里的 `_id:`），避免把本地工作区编号打进发布产物；`doc_store/rules.py` 的 `SKIP_DIRS` 同时跳过 `plugin-dist` 目录，防止构建产物被再次扫描补号或报重复编号。`npm run plugin -- --install` 使用[主插件更新器](../desktop/plugin-install.mjs)先在本机准备新版本，保留已有技能和其他顶层资料，原主插件移至 `backups/daydayos-plugin-*/original`。发布失败尝试恢复。仅补充 `~/.agents/skills` 下缺少的技能，不批量更新其他 profile。加载插件不遍历和改写其他助手，仅显式新建助手才请求首次添加插件。网页版不经本项目任何代理或进程：gateway 的 `/dashboard-plugins/<name>/` 路由与 `/api` 同源。这与官方 webapp 不同，官方由 gateway 核心代码按 `webapp.enabled` 挂载单一网页目录。该路由与 `webapp_settings` 属 Hermes 内部接口，升级 Hermes 后需复核。

## 扩展与验证原则

新增功能先核对 Hermes 原生契约，适配放在 service 层，交互放在组件/状态层。新的持久化关系必须单独说明真源；临时缓存不应该成为另一套业务后端。测试 fixture 仅存在于 `tests`，运行时没有 mock 连接模式。

[功能清单](FEATURES.md) 描述实际范围，[系统测试计划](qa/TEST-PLAN.md) 定义验收，[问题清单](qa/ISSUES.md) 区分自动测试、真实主流程和浏览器证据。2026-11-17增量结论保留为历史；当前测试、构建和实机结果见[交付结果](qa/customer-acceptance/completion.md)，需求组与历史证据的适用范围见[最终门槛](qa/customer-acceptance/final-gates.md)，历次记录见[RESULTS](qa/RESULTS.md)。fixture回归不等于全部OAuth、调度和写盘通过；当前文档不代表已取得生产部署、安全或可访问性认证。

## 新建项目（2026-11-27）
`ProjectCreateDialog` → `App.submitNewProject` → `HermesDomainApi.assertDirectory`（`/api/fs/list` 的 `error` 字段）→ `projects.create`（profile、name、folders、primary_path、description、`use:false`）→ `projects.list` 回读。重复主目录由原生拒绝。回执丢失按写入前后的项目 ID 差集认领，不重试写入。

## 项目固定快速访问（2026-11-27）
`features/project-pins`（`useProjectPins`、`quickAccessGroups`）→ `HermesDomainApi.listPinnedProjects / setProjectPinned` → `/api/ui-preferences`。键 `hermes.desktop.lite.pinnedProject.<profile>.<projectId>`，按键合并写入。浏览器不另存副本。侧栏分组在归属投影之后过滤，聊天的项目归属仍用未过滤结果。

聊天输入框（2026-11-28）：`RichInput` 用 Desktop 复制来的 `rich-editor`（contenteditable 标签、光标与删除）替代 textarea，对外仍提供 `value` 与选区偏移；引用语法表、斜杠识别经 `npm run sync:hermes` 跟进。本地差异：标签保留原始引用文本，不按官方重新加引号；文本末尾尚在输入的引用暂不成标签。

## 数据库视图（2026-11-29，2026-12-16 增补 `.dbase`，2026-12-20 放弃 `.base`）

数据真源仍是项目目录里的文件：记录为 Markdown 笔记，字段值在 frontmatter，字段定义、视图、模板和自动化在 `.dbase` 数据库文件（YAML 结构，含顶层 `_id` 和每个视图的 `id`）。2026-12-20 起不再支持 `.base` 文件。插件 `scan` 从文档索引（`.files.jsonl`）取目录内文件与笔记属性，只重读索引之后改过或新增的笔记，查询过程不写任何文件；超过 20000 个文件时先保笔记和数据库所在文件夹，笔记超过 2 MB 不读属性。查询在浏览器由 `@type32/obsidian-bases-parser` 完成。

保存文本文件走插件 `POST /files/write-text`：写盘仍调用 Hermes 的 `fs_write_text`（权限检查不变），插件只在写后补回原文件的创建时间和扩展属性；插件没有这个接口时客户端退回 `/api/fs/write-text`。

查询前有一层派生（`model/derive.ts`）：公式（自带解析器 `formula/`，Notion 语法）、创建/编辑时间、日期分组键算好后注入查询数据，相对日期筛选换成具体日期；这些值不写盘。写入用原生 `/api/fs/*`，统一丢弃计算属性和 `_id`；改名用插件 move（含双链改写），删除用插件 `trash`。2026-12-21 起，每个 `.dbase` 拥有必有的伴生隐藏配置目录 `.<stem>_dbase_config/`（不含 `.config.yaml`，靠 `meta.json` 的 `id` 与 `.dbase` 顶层 `config` 字段保持同目录，缺失补齐、移走找回，并随移动/复制/回收/恢复同步）：手动排序经 `docs/view-order` 与 `docs/view-order/save` 写入 `.<stem>_dbase_config/<视图id>_order.jsonl`（自动迁移旧目录里的排序文件）；模板经 `docs/dbase/templates/*` 以 `templates/<名称>.md` 一文件一模板存放，重复计划与 `last` 单独存在 `templates.json`（旧 `schema.templates` 自动迁出）。CSV 导出在浏览器生成。非项目目录不经插件，用原生接口逐个读取，没有伴生目录模板与手动排序。数据库文件经实时保存引擎落盘（`LiveFileSync.replace`）。2026-12-22 补充四项前端视图能力：`components/fieldIcons.ts` 统一 19 种字段类型与 `file.*` 属性图标；`components/AttachmentPreview.tsx` 配合 `data/vault.ts` 的同名伴生目录（`<doc_stem>/<附件>`）优先解析规则，在画廊/看板/动态视图按 `view.image` / `view.preview` 渲染图片（`/api/fs/read-data-url`）、视频（`/api/files/stream` 分段流）或不支持扩展名提示；`LiveFileSession.tsx` 复用 `previewFullscreen` 契约以同位 CSS `position: fixed; z-index: 1050`（`.is-base-fullscreen`）切换 `.dbase` 全屏而不卸载 `BaseView`，并把 `.peek-layer`（`1070`）、`.link-preview-float`（`1075`）、`.base-popover`/`.dc-popover`（`1080`）、`.base-ghost`/`.dc-menu`/`.md-menu`（`1090`）叠在全屏层之上；独立阅读区与全屏模式下 `.file-reading-surface:has(> .base-view)` 与 `.base-view` 改为纵向弹性布局，工具栏固定在渲染区顶部，未分组 `TableView` 的 `.base-table-wrap` 作为唯一滚动容器使 `thead th`（`border-collapse: separate` + `z-index: 3/4`）在渲染区内吸顶。2026-12-22 增补表格列交互：`<colgroup>` + `table-layout: fixed` 精确渲染并持久化 `view.columnSize`（最小 `48px`、移除 `120px`/`360px` CSS 强限制），表头文字经 `ResizeObserver` 判定溢出后仅在超宽时应用 `mask-image` 渐变遮罩；单元格行数上限由 `model/config.ts` 的 `maxLinesOf`/`setColumnMaxLines` 读写视图键 `maxLinesDefault`（默认 `2`）与 `maxLines`（按列覆盖，`0` 表示不限制），经 `td[data-lines]` + `--cell-lines` 控制 `-webkit-line-clamp`。模块分层与协议见[模块说明](../src/features/bases/README.md)。

## 文内批注（2026-11-29）

整仓依赖 `document-comments`（固定提交的压缩包地址），`src/features/doc-comments/` 适配；`vite.config.ts` 与 `tsconfig.json` 把 `obsidian` 指到适配器。批注存在笔记的 HTML 注释里，经实时编辑引擎写盘。该依赖以 TypeScript 源码发布，因此排除预打包并在测试里一起转译。

## Hermes v1.0.0 适配与插件边界（2026-12-09）

- **纯上游边界**：本机 `~/.hermes/hermes-agent` 保持纯净 `v1.0.0`（`2e0157dd93`），所有对官方 Desktop/Shared 代码的引用继续经 `npm run sync:hermes` 单向复制到 `src/vendor/hermes-desktop/` 与 `vendor/hermes-shared/`（42 文件，0 差异）。
- **协议与客户端适配**：`src/features/chat-composer/` 透传 `commands.catalog.retired`；`src/features/chat-messages/native-transcript.ts` 与 `MessageList.tsx` 适配 `model_only` 隐藏行、`content_refused`、`failed_turn` 及 `groupTurns` 机器通知边界隔离；`domain-api.ts` `historyPage()` 优先采信 `pagination.has_more`；`catalog-service.ts` 对 HTTP `410` 返回非不确定错误，`McpPanel`「发现」引导至自定义 MCP；保留未开启 Electron 独占 `device="user"` 桥与继续沿用 `offset` 分页的明确差异，详见 [Hermes v1.0.0 适配说明](qa/hermes-v1-0-adaptation-20261209.md)。

## 文档存储与管理层（2026-12-16）

第一层：与数据库无关，管所有文档与文件夹的身份、同名配对、引用、顺序、索引与同步。`.dbase` 建立在它之上（见下面“数据库视图”与 [`.dbase` 数据库](proposals/dbase.md)）。规则的来历与取舍见[设计与状态](proposals/document-storage-layer.md)，结果与未验证项见[实现结果](qa/customer-acceptance/document-storage-layer-results.md)。**红线：** 全部在 `daydayos/plugin/` 内实现，经 Hermes 官方插件机制（`dashboard/plugin_api.py`）暴露，不修改任何 Hermes 源码。

### 磁盘上的东西（项目目录内，真源是文件本身）

| 文件 | 内容 | 谁写 | 丢了怎么办 |
| --- | --- | --- | --- |
| 每篇 `.md` 的 `_id`（属性区一行） | 16 位编号：10 位时间（Crockford base32）+ 6 位随机 | 对账补写、复制时换新 | 文档按“旧的没了、来了新的”处理，需用户确认；这是文档身份本身，不是缓存 |
| `<文件夹>/.config.yaml` | 第一层通用文件夹隐藏配置（非 `.dbase` 专属，与 `.xxxx_dbase_config/` 独立共存；旧 `_config.yaml` 自动迁入）：`属于`（文档 `_id`）、`排序`、`混排`、`顺序`（文档记编号、其他文件记文件名）、`排除`（仅项目根） | 创建子文档文件夹、排序、复制时写；配置为空时删除文件 | 配对靠名字和位置兜底，成为“孤立文件夹”待处理 |
| `<文件夹>/.files.jsonl` | 第一行 `{"版本":3}`，之后每个直接子项一行（`类型/名/修改/大小/_id/属性/出链/引用/标签/排除`；`.dbase` 的过滤/数据源/字段目录写入 `引用`）；为所有非空文件夹写；整文件重写 | 对账 | 可随时删除，重建即可（但同时丢掉“上一次的位置”记忆，影响判断谁动了） |
| `<项目根>/.files.index.jsonl` | 第一行 `{"版本":3,"rootHash":"..."}`，之后每个拥有 `.files.jsonl` 的目录一行（`dir/indexPath/count/docs/mtimeNs/size/rev/updatedAt`） | 对账 | 通过 `read_all_files` 合并全项目 `.files.jsonl`；供 `refs.sqlite` 按 `rev`/`rootHash` 跳过未变分片与 `docs:0` 目录 |
| `<项目>/.daydayos/refs.sqlite` | 项目级可丢弃引用图与反向影响索引（`shards`/`nodes`/`refs`/`meta`，含 `.md` 出链/嵌入与 `.dbase` 过滤/数据源/字段目录/通配源） | 对账 / `moves.py` 预览前 | 可随时删除或损坏后从分片增量重建 |
| `<项目>/.daydayos/dbase.sqlite` | `.dbase` 结构化查询派生读模型（原 `query.sqlite`；`docs`/`refs`/`meta`） | `/dbase/query` | 可随时删除或损坏后从分片增量重建 |
| `<文件夹>/.trash/.trash.jsonl` | 每个非空 `.trash/` 一份，记录回收明细（`trashPath/trashName/name/relativePath/kind/trashedAt`） | 回收/恢复 | 位置即原路径真源，目录改名或删掉索引都可扫描重建 |
| `<项目根>/.trash.index.jsonl` | 全项目所有非空 `.trash/` 目录索引（`trashDir/indexPath/count/updatedAt`） | 打开项目/回收 | 打开回收站时直接定位各 `.trash/.trash.jsonl` 合并清单，避免全盘扫描 |
| `<项目>/.daydayos/journal.jsonl` | 自动改动记录（补编号、同名跟随、移动、复制、链接更新、回收），超过 2000 行截断 | 各写操作 | 仅丢失记录 |
| `<项目>/.daydayos/config.yaml` | 项目编号 `id`（兼容自动迁入旧 `project.json`），用来找到本机的库 | 后台任务首次运行 | 按项目位置找回原编号 |
| 本机 `~/.daydayos/db/<项目编号>/`（Windows `%LOCALAPPDATA%\DayDayOS\db\`） | `logs.sqlite`（任务状态、文件事件、运行记录、对账明细）、锁文件、`location.json`；不随项目同步，表的防膨胀规则见[方案第八节](proposals/project-search-and-semantic-retrieval.md) | 后台任务、命令行 | 丢历史记录和“已停止”状态，下次全量核对 |
| 本机 `~/.daydayos/logs/doc_store.log` | 系统运行日志，5 MB × 5 | 后台任务 | 无影响 |

属性区之外不写任何东西。以点开头的文件/文件夹（含 `.config.yaml` 与 `.*_dbase_config/`）、`node_modules`、`venv`、`__pycache__`、`dist`、`build` 与遗留 `_config.yaml` 本身不进入常规索引；大于 2 MB 或不是 UTF-8 的文档不读正文、不补编号。

### 核心库 `plugin/dashboard/doc_store/`

纯 Python 标准库（有 PyYAML 就用，没有则内置解析 `_config.yaml`），Hermes 的 3.11 与系统 3.10 都能跑。

| 模块 | 职责 |
| --- | --- |
| `ids`、`frontmatter`、`rules`、`fsutil`、`errors` | 编号生成与校验；只改 `_id` 一行（保留 CRLF/BOM/原有属性）与属性读取；排除清单与跳过规则；原子写；带状态码的错误 |
| `config`、`journal` | `_config.yaml` 读写；自动改动日志 |
| `links`、`dbase_refs` | Markdown 链接抽取（跳过代码）、路径换算、`make_link`、成对移动重写；`dbase_refs` 统一解析、提取与保留格式局部改写 `.dbase` 过滤/数据源/字段目录引用 |
| `index` | 单个文件夹的扫描：对比 `.files.jsonl` 只重读变化的文件；提取 `.md` 出链与 `.dbase` 引用；补编号（静止 1.5 秒、写前核对时间与摘要）；写 `VERSION = 3` 目录册与带 `mtimeNs`/`size`/`rev`/`rootHash` 的项目根 `.files.index.jsonl` |
| `refs_index`、`query_index` | 两个职责分离的可丢弃项目级 SQLite：`refs_index` 维护 `.daydayos/refs.sqlite`（项目级引用图、反向链接、改名候选）；`query_index` 维护 `.daydayos/dbase.sqlite`（原 `query.sqlite`，`.dbase` 查询读模型） |
| `scope` | **一个项目一个内存范围**：`refresh()` 最多三轮“扫描→建立内存表（编号、名字、反向链接）→按上次索引对齐配对→列出待处理”；`resolve_link`、`backlinks`、`stale_links`、`children`、`set_order` 等查询；超过 10 万项时标记截断 |
| `paths`、`moves` | 项目边界检查与目标校验；成对移动的预览（含改动清单与 token）与执行（成对改名失败回滚、重写前核对摘要、写日志、重新对账） |
| `ops` | 补编号、创建同名文件夹、整体复制、处理重复编号、更新/补全链接、连子文档回收 |
| `service` | 按项目目录共享的 `Scope` 注册表和后台线程：被“心跳”的项目每约 3 秒对账一次，180 秒无心跳停止，慢项目自动放慢 |
| `tasks`、`task_store`、`run_lock`、`local_store`、`runlog` | 后台任务底座（2026-12-25，目前只接命令行）：`tasks` 触发/停止/继续/状态与独立进程里的运行循环；`task_store` 是 `logs.sqlite`；`run_lock` 是跨进程文件锁，是否在运行只看它；`local_store` 管本机目录与项目编号；`runlog` 是文本日志。`service` 仍供网页使用，待切换 |
| `cli`、`__main__` | `python3 -m doc_store`，见[工具指南](../../tools/guides/development-and-contracts.md#文档存储命令行) |

**自动认领（`scope.py::_claim`）：** 没人说过归属的同名文件夹由后台自动认领：同一目录里有且只有一篇同名文档、该文档已有编号且编号没有重复、它还没有别的配对文件夹时，往文件夹的 `_config.yaml` 写入 `属于`（保留原有内容与注释）。只在 `auto` 且允许写入、扫描完整（未截断）且成对改名已经稳定后执行；移动预览（`stamp=False`）和只读查询不认领。`属于` 键存在但为空表示用户拒绝认领，重写配置时保留；读不成键值表的 `_config.yaml` 一律不改。报告新增 `自动认领` 与单调递增的 `版本`（改名与认领次数），前端心跳发现版本变化就让文件树重读；打开项目 5 秒后多看一次，避免等到下一分钟。

**对账是底线，监听只是加速： 任何一次 `refresh()` 都只比较“磁盘实际样子”和“上次索引”，结果与执行多少次无关（幂等）；当前只有轮询，没有系统文件事件。**谁动了谁**靠上次索引里记住的位置判断：只有文档变了，文件夹跟随；只有文件夹变了，文档跟随；两边都变或没有历史就不动，记为“名称不一致”。重复编号里谁是原件，靠上次索引记住的路径加创建时间启发，分不清则让用户选。

### 插件接口（`/api/plugins/daydayos/projects/{id}/docs/*`，POST，`owner` 在请求体里）

| 路径 | 作用 |
| --- | --- |
| `status` | 立刻对账并返回概况、待处理项、过期链接数、后台线程状态 |
| `watch` | 心跳：启动或保持后台对账，返回 `last`（含 `待处理` 数与 `版本`） |
| `find`、`backlinks`、`outgoing`、`resolve`、`link` | 按编号/名字找；反向链接；一篇文档里每条引用现在的状态与目标（`outgoing`，来自索引，不读正文）；一条引用现在指向哪里；生成带编号的链接（目标无编号时当场补，标准文件返回普通链接） |
| `children`、`order`、`subfolder` | 按顺序列内容（同名文件夹并入文档，响应另带保存的 `order`）；设置顺序；创建同名子文档文件夹 |
| `copy`、`duplicates/resolve` | 整体复制；处理重复编号（`keep` 可选） |
| `links/stale`、`links/fix`、`links/seal` | 列出过期链接；更新路径；给普通链接补编号 |
| `trash`、`trash/list`、`trash/find`、`trash/restore`、`trash/delete`、`journal` | 连子文档移入所在目录 `.trash/`（被引用时返回引用者，`force` 才执行）；列回收站；按原路径或文档 `_id` 定位已回收文件（优先直查同目录 `.trash/`，再查 `.trash.index.jsonl`；兼容多根目录，前端在旧插件 404/405 时自动回退 `trash/list`）；成对恢复；成对彻底删除/清空；读日志 |
| `move/preview`、`move`（原有） | 改为成对移动：响应多了 `companion`；引用由索引找出，不再逐文件扫描 |

每个接口都由插件按原生项目记录重新校验路径在项目目录内（项目顶层文件夹本身只允许 `children`、`order` 这两个读列表/改顺序的接口，移动、复制、回收、建子文件夹仍拒绝；这是真实验收发现“文档直接放在项目顶层的项目整个失效”之后加的）；被 Hermes 判为凭据的文件不能移动、复制、删除。`scan`、`mkdir`、`trash`、资源上传保持不变。插件版本 0.2.0。

### 前端

| 位置 | 作用 |
| --- | --- |
| `src/features/doc-store/service.ts` | 接口客户端（含 `docChildren`、`saveOrder`、`ensureSubfolder`、`copyDoc`、`trashDoc`、`docBacklinks`、`docOutgoing`、`docJournal`）；插件缺失/过旧时翻译成能看懂的提示 |
| `src/features/doc-store/arrange.ts` | 纯函数：把 Hermes 的目录列表按保存的顺序排好、把成对的同名文件夹并入文档、隐藏 `_config.yaml`；上移/下移/拖放换算成要保存的完整顺序（文档用编号、其他用文件名） |
| `src/components/FileTree.tsx` | 在 `EditorAssetContext` 有项目编号时，读每个已显示文件夹的 `docs/children` 作为**叠加层**：Hermes 的列表仍是内容真源，插件只给顺序与配对；失败时静默回到原列表。行菜单的上移/下移、添加子文档、复制、回收，以及同文件夹拖放换序 |
| `src/features/doc-store/DocActions.tsx` | 复制、回收、回收站管理与永久删除二次确认对话框（`ConfirmPermanentDeleteDialog`）；完成后经 `FileMoveContext.changed` 让目录与文件树重读 |
| `src/features/doc-store/DocLinks.tsx` | 编辑器工具栏“引用”：反向链接、本文链接状态、只更新本文的过期路径、与本文有关的最近自动改动（只读） |
| `src/features/doc-store/DocSync.tsx` | `useDocWatch`（打开项目期间每分钟心跳，打开 5 秒后加看一次；版本变化时让文件树重读）；左下角“有 N 处需要你决定”提示；“文档整理”对话框处理重复编号、说明名称不一致/孤立文件夹（不替用户猜）、批量更新过期链接 |
| `src/components/markdown-file-links.ts` | `@` 引用：先写普通链接，再异步换成带编号的写法 |
| `src/components/markdown-live-preview.ts`、`LiveCodeEditor.tsx`、`features/file-links/BrokenLink.tsx` | 链接标题里的 `id:` 随点击传出；路径失效时先按编号找回 |
| `src/features/file-move/` | 移动对话框说明同名文件夹一起移动；`movedPathAfter` 让打开的文件在文档或文件夹任何一边移动后都换到新位置 |
| `src/components/markdown-live-frontmatter.ts` | 以 `_` 开头的属性（`_id`）不显示；只有它时整块隐藏 |

### 已知边界

- 轮询而非系统事件；没有独立进程、MCP 或 Hermes 工具注册；没有“续做/回退”日志，批量改动不是事务。
- 没有向上逐级加载祖先索引：整个项目一次读入（上限 10 万项，超过则只对账一部分并报告截断）。
- 旧 `[[双链]]` 在移动/改名时仍会被重写，但不转换为 `id:` 链接。
- 数据库关联值：属性区里**带编号**的 Markdown 链接由插件当作引用处理（反向链接、改名、复制换编号）；不带编号的链接视为普通文字。前端读写在 `features/bases/model/refs.ts`，`data/vault.ts` 把链接换成查询引擎认识的形式（磁盘原样保留），写入统一经 `BaseView` 的 `writeOne` 与新建记录两处。
- 已验证插件能被本机 Hermes（launchd 托管的 gateway 进程）加载并运行后台线程；是否会被多个进程重复加载、长时间稳定性、性能、同步盘、Windows 路径、Obsidian 对链接标题的处理均未验证。
- 文档被回收或移走后，原文件夹 `_config.yaml` 的 `顺序` 里仍留着它的编号（读取时忽略，不自动清理）。
- 界面没有：正文里的链接状态标记、编辑页内单独的子文档区、自动改动的回退。拖放换序用的是 HTML5 拖放事件，真实指针拖放只在 Chromium 里验证过。
