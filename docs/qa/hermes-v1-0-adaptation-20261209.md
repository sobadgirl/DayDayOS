---
_id: 01MA13XNA4VZZ9XF
---
# Hermes Agent v1.0.0 升级调研、源码红线与 DayDayOS 适配说明

日期：2026-12-09 · 目标 Hermes 版本：`v1.0.0`（commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`）

## 1. 上游纯源码恢复与工作区红线

1. **已将本机 `~/.hermes/hermes-agent` 恢复为官方纯源码**：当前位于标签 `v1.0.0`（commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`），`git status --short` 为空，零本地未提交改动或源码补丁。
2. **已将红线写入根 [AGENTS.md](../../../AGENTS.md)**：严禁以任何理由修改 `~/.hermes/hermes-agent` 或任何 Hermes 上游源码；后端扩展仅允许使用 Hermes 官方插件机制（`plugin.yaml`、`__init__.py` 的 `register(ctx)`、`dashboard/plugin_api.py` 等合法扩展点）或在 `daydayos/` 客户端侧实现兼容，无法通过官方插件实现的需明确说明边界与上游 PR 方案。

---

## 2. 此前的核心修改说明及“合法 API / 插件”替代可行性

### 2.1 此前修改了 Hermes 源码的什么

在 2026-11-20 的「可信发送时材料」增量（FEATURE:CHAT-22 / CW-01B）中，[native-context-references.patch](evidence/material-provenance-20261118/native-context-references.patch)（原基线 `2bd378ed1b8d6bf2192cb26e0a55ff3091e6bd19`）修改了 Hermes 核心 7 个文件：`agent/context_references.py`、`gateway/platforms/event.py`、`gateway/response_filters.py`、`gateway/run_inbound.py`、`gateway/run_turn.py`、`gateway/run_turn_persistence.py`、`gateway/session_context_refs.py`。

其机制为：在入站消息执行 `@` 引用（`@file:`、`@folder:`、`@diff`、`@git:`、`@url:`）展开时，记录每个 `ContextReferenceExpansion` 的解析状态（`attached` / `warning` / `not_expanded` / `blocked`）与最终展示字符串中的 UTF-16 起止偏移，再随 `MessageEvent` 在持久化用户消息行时校验并写入 `messages.display_metadata["context_references_v1"]`。前端据此可安全拆分「原问题」与「发送时材料 · N 项」，而不必根据用户可能手写的 `--- Attached Context ---` 文本猜测边界。

### 2.2 恢复官方纯净 `v1.0.0` 后的当前影响

上游 `v1.0.0` 核心并未包含 `ContextReferenceExpansion` 与 `context_references_v1`。DayDayOS 前端 `native-transcript.ts`（`projectContextReferences`）和 `UserMessageContent.tsx` 对该字段做严格的 `producer === 'hermes.context_references'`、版本与 UTF-16 越界校验，因此对未修改的 `v1.0.0`：

- 历史或新产生的带 `@file:` 消息将**自动且无异常地退回 `FEATURE:CHAT-21` 长用户消息折叠阅读与完整原文复制**，不会破坏聊天渲染，也不会猜测伪造附件摘要。

### 2.3 能否改为自建 API 或 Hermes 官方 Plugin 替代（源码核查结论）

对照 `~/.hermes/hermes-agent` `v1.0.0` 的 `hermes_cli/plugins.py`（`VALID_HOOKS`、`PluginManager`）、`agent/context_references.py`、`gateway/session_context_refs.py`、`gateway/run_inbound_hooks.py` 与 `hermes_cli/web_server_dashboard.py` 核查结果如下：

1. **完整服务端等价物（对任意入站 `@file/@folder/@diff/@git/@url` 在持久化瞬间原子写入权威 `display_metadata.context_references_v1`）无法在不修改 Hermes 核心的情况下通过插件实现**，原因在于官方插件契约存在 3 处结构性边界：
   - **内置 `@` 前缀锁定**：`agent/context_references.py` 明确定义 `BUILTIN_PREFIXES = frozenset({"diff", "staged", "file", "folder", "git", "url"})`，并拒绝 `register_context_reference_provider` 注册或覆写内置前缀。
   - **`VALID_HOOKS` 缺少展开后与写库前扩展点**：官方钩子仅开放 `pre_gateway_dispatch`（运行于 `turn_references` 展开之前，既无 `row_id` 也无 `ContextReferenceResult.expansions`）、`post_gateway_admission`（仅消费/放行外部入站）、`pre_llm_call` / `post_llm_call` / `transform_llm_output` 及会话/工具生命周期钩子，无法截获核心 `turn_references` 产生的逐引用展开明细与 UTF-16 偏移。
   - **用户行持久化原子写入未暴露给插件**：`GatewayTurnPersistenceMixin` 在核心事务中将用户文本写入 SQLite `messages` 表的 `display_metadata`；插件只能通过 `dashboard/plugin_api.py` 暴露自有路由（`/api/plugins/daydayos/...`），若由插件独立重新展开 `@file:` 或另行旁路改写 Hermes 会话库，会造成冻结 `policy cwd` / hard-limit 裁剪的双套真源、TOCTOU 偏差以及 CLI / TUI / `steer` 不一致。
2. **合规路径选择**：
   - **当前生效方案（零侵入保底）**：严格遵循核心红线，不向 `~/.hermes/hermes-agent` 打补丁；无 `context_references_v1` 时统一退回 `CHAT-21`，前端继续保留对 `context_references_v1` 的严格校验与消费能力。
   - **长期彻底方案（向上游贡献）**：向 `NousResearch/hermes-agent` 提交 PR，或在核心开放通用的 `post_context_reference_expand` 钩子（按 `plugins/AGENTS.md` 原则扩展通用插件面），或直接由上游在核心中持久化 `context_references_v1`。

---

## 3. Hermes Agent `v1.0.0` 变更与破坏性更新调研

基于 `~/.hermes/hermes-agent` 上游标签 `v0.23.6`（`a6d60eda2a`）至 `v1.0.0`（`2e0157dd93`）源码与提交核对：

1. **破坏性更新 1 — 内置 MCP Catalog 移除（`hermes_cli/web_routers/mcp.py`、`e1590c9129`、`6b71856c3b`）**
   - `POST /api/mcp/catalog/install` 改为固定返回 **HTTP `410 Gone`**（提示改用 `hermes mcp add` 或 `POST /api/mcp/servers`）；
   - `GET /api/mcp/catalog` 变为兼容存根，固定返回 `{"entries": [], "diagnostics": []}`。
   - `hermes mcp` 相关内置目录与 CLI 子命令目录一并移除，统一收口为自定义 MCP Server 配置（`HTTP / OAuth / stdio`）与插件提供 MCP 工具。
2. **架构迁移 / 兼容性变更 2 — 核心能力拆出至官方插件目录（`hermes_cli/left_core_migration/rows.py`、`009e20cfc1`）**
   - `google` 模型提供商、`github-copilot`、`homeassistant`、`spotify`、`langfuse`、`google-meet`、`teams-pipeline`、`mcp-serve`、`camofox`、`singularity`、`agent-importers` 以及 `yuanbao` / `dingtalk` / `wecom` / `weixin` / `qqbot` / `feishu` 等平台陆续迁出核心，改由 `LEFT_CORE` 首次启动迁移安装，部分命令从 `hermes auth <name>` / `hermes mcp serve` 改为 `hermes <cli> login` / `hermes mcp-serve`。
3. **协议变更 3 — Slash 退役命令映射 `commands.catalog.retired`（`tui_gateway/command_discovery.py`、`methods_tools.py`、`apps/desktop/src/lib/desktop-slash-commands.ts`）**
   - `commands.catalog` 返回新增 `retired: Record<string, string>`（映射旧命令到迁移提示，如 `/set_home` → `/set-home`、`/hatch` 等），后端 `slash.exec` 与 `command.dispatch` 拒绝执行退役命令并直接返回本地化说明，不再当成技能或普通消息发出。
4. **消息投影与分页增强 4 — 转录展示契约与 Cursor 分页（`hermes_cli/web_routers/sessions.py`、`agent/turn_failure_copy.py`）**
   - Micro-compaction 合并载体带 `display_metadata.model_only: true`（前端禁止渲染）；
   - 新增/规范 `display_kind`: `content_refused`（安全策略拒答行灰化显示 `display_metadata.content_refused.notice`）、`failed_turn`（失败回合边界与旧数据文本识别 `untyped_failed_turn_display_kind`）、`model_switch`、`auto_continue`、`personality_switch`、`plugin_card`；
   - `GET /api/sessions/{id}/messages` 在 `pagination` 中明确返回 `has_more` 与 `next_cursor`，支持 `before_cursor` 游标与 `tool_preview_chars` 预截断参数（原有 `offset` 分页仍保留兼容）。
5. **Desktop 与共享协议增强 5 — `apps/shared/src/`、`apps/desktop/src/`、`tui_gateway/`**
   - `client.hello` 合并重连握手（`96a495f838`）；Electron 桌面端新增 `device="user"` 远程执行桥（`user-device.ts`、`gateway-contract.generated.ts`，契约注明仅 Electron Desktop 声明，Webapp 不声明）；插件 MCP 统一标注与 OAuth 作用域收紧；工作日志（`Worked for`）与 Markdown/Directive 解析修复。

---

## 4. DayDayOS 对齐 Desktop 与 `v1.0.0` 的具体改动

### 4.1 官方 Desktop 共享代码同步

- 运行 `npm run sync:hermes -- --check`：`Hermes source 2e0157dd93: 42 files, 0 differ.`
- 已同步 `src/vendor/hermes-desktop/` 与 `vendor/hermes-shared/` 共 42 个官方模块（含 `desktop-slash-commands.ts`、`desktop-slash-registry.json`、`transcript-directives.ts`、`parts.ts`、`gateway-contract.generated.ts`、`json-rpc-channel.ts`、`user-device.ts` 等）。

### 4.2 DayDayOS 客户端适配与缺陷修复

1. **MCP 目录移除（HTTP 410）适配**：
   - [catalog-service.ts](../../src/features/connections/catalog-service.ts)：使用鸭子类型 `isHttpStatus(error, 410)` 替代对 `NativeHttpError` 的脆弱 `instanceof` 判断，确保 `/api/mcp/catalog` 与 `/api/mcp/catalog/install` 遇到 410 时统一映射为 `uncertain=false` 的 `McpCatalogInstallError`，不冻结重试状态；
   - [McpPanel.tsx](../../src/features/connections/McpPanel.tsx)：「发现」Tab 展示 Hermes v1.0 移除内置目录提示与一键跳转添加自定义 MCP（HTTP / Bearer / OAuth / stdio）入口，并保留 `HostedConnectorsPanel` 官方应用连接面板。
2. **Slash 退役命令同步**：
   - [types.ts](../../src/features/chat-composer/types.ts) 与 [service.ts](../../src/features/chat-composer/service.ts)：为 `ComposerCatalog` 增加 `retired?: Record<string, string>`，并在 `HermesComposerApi.catalog()` 中将 `result.retired` 透传给官方同步的 `rememberDesktopCommandsCatalog()`，使退役命令在提交前即命中 `desktopRetiredSlashNotice`。
3. **v1.0 转录投影与气泡拆分修复**：
   - [native-transcript.ts](../../src/features/chat-messages/native-transcript.ts)：过滤 `hidden` 与 `display_metadata.model_only === true` 行，映射 `content_refused`、`failed_turn`（支持 `display_text` 与 `error`）、`model_switch`、`auto_continue`、`personality_switch`、`plugin_card`；
   - [MessageList.tsx](../../src/features/chat-messages/MessageList.tsx)：修复 `groupTurns()` 在相邻行同为 `role: 'assistant'` 时错误将 `failed_turn` 或 `plugin_card` 并入上一条助手气泡导致 `noticeLabel` 分支丢失的问题（当上一条或当前条为机器通知 `noticeLabel` 时强制独立成组渲染 `<SystemNotice>`）。
4. **消息分页 `has_more` 适配**：
   - [domain-api.ts](../../src/services/gateway/domain-api.ts)：`historyPage()` 优先读取 `pagination.has_more`，避免固定页长启发式误判。
5. **回归暴露的前端真实缺陷修复与测试对齐**：
   - [UserRefText.tsx](../../src/features/chat-messages/UserRefText.tsx)：修复外层四反引号围栏包裹时 `@file:` 行内解析正则失效问题；
   - [LiveCodeEditor.tsx](../../src/components/LiveCodeEditor.tsx)：新增 `labelSlot` CodeMirror `Compartment`，在阅读/编辑模式切换时动态更新 `aria-label`；
   - [DraftBotAvatarPicker.tsx](../../src/components/DraftBotAvatarPicker.tsx)：调整为先聚焦原触发控件再执行 `onSelect(item)`，确保切换草稿 BOT 重建 `<ChatView>` 时焦点连续性不丢失；
   - 修复/更新 [tests/chat-message-projection.test.tsx](../../tests/chat-message-projection.test.tsx)、[tests/connections-catalog-service.test.ts](../../tests/connections-catalog-service.test.ts)、[tests/chat-composer-service.test.ts](../../tests/chat-composer-service.test.ts)、[tests/chat-history-pages.test.ts](../../tests/chat-history-pages.test.ts)、[tests/selection-menu.test.ts](../../tests/selection-menu.test.ts) 及 24 份旧界面快照/组件集成测试以匹配当前 UI 与协议契约。

### 4.3 与官方 Desktop 的保留边界（未盲目移植项）

- **远程桌面 `device="user"` 工具执行桥**：上游契约明确限定仅 Electron Desktop 宿主声明、Webapp 不启用；DayDayOS Web/插件版本未声明或接入本机设备执行桥。
- **`before_cursor` 与 `tool_preview_chars` 分页优化**：Hermes `v1.0.0` 的 `GET /api/sessions/{id}/messages` 仍保留并兼容 `offset` 分页参数；`HermesDomainApi.historyPage()` 当前继续使用 `offset` 并采信 `pagination.has_more`，暂未切换到 `before_cursor` / 按需展开工具预览。

---

## 5. 分层验证结果（2026-12-09 最终源码）

| 层级 | 命令 / 目标 | 实际结果 | 边界与说明 |
| --- | --- | --- | --- |
| VENDOR SYNC | `npm run sync:hermes -- --check` | **PASS**（42 files, 0 differ） | 对比基准：`~/.hermes/hermes-agent` `2e0157dd93`（`v1.0.0`，`git status --short` 为空） |
| TYPECHECK | `npm run typecheck` | **PASS**（exit 0） | 全仓 `tsc -b --pretty false` |
| AUTO | `npm test` | **PASS**（111 files passed, 1 skipped；1311 tests passed, 14 skipped，0 unhandled errors） | 跳过文件为历史已标 `describe.skip` 的 [tests/DepartmentManager.test.tsx](../../tests/DepartmentManager.test.tsx)（14 项，因分组编辑器未在当前目录卡片接线）；jsdom + mock 隔离测试 |
| UPSTREAM TESTS | `npm run test:comments-upstream` | **PASS**（21 files, 536 tests passed） | `document-comments` 上游测试集 |
| PLUGIN | `npm run test:plugin` | **PASS**（10 tests passed） | 使用 `~/.hermes/hermes-agent/venv/bin/python` 验证插件 API（健康检查、bot-metrics、项目移动/scan/trash） |
| BUILD | `npm run build` & `npm run plugin` | **PASS** | 生成 `dist/` 与 `plugin-dist/daydayos/`；`desktop/*.{mjs,cjs,js}` 通过 `node --check` |
| LIVE（只读探测） | `http://127.0.0.1:9120/api/health` 与 `/api/plugins/daydayos/health` | **连通通过（只读）** | `/api/health` 返回 `version: "1.0.0"`, `commit: "2e0157dd930767521e3f9ed1a7f61a7b59a0576d"`, `auth_required: true`；`/api/plugins/daydayos/health` 返回 `HTTP 401 Unauthorized`（路由已注册并受鉴权保护）。完整登录后真实会话/聊天/浏览器走查本轮未重跑 |
