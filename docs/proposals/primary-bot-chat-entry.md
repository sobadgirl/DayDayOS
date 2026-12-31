---
_id: 01MAY10PQYYPE2J9
---
# 主 Bot 统一沟通入口（类似 Grok Bot）方案与待办

> 状态：**阶段 1 已实现并完成单元测试 / 构建 / 插件同步 / DMG 打包（2026-12-30）；v3 Apple 弹簧 FLIP 过渡与设置弹窗分离待用户在桌面端实测确认；阶段 2 后台隐身多 session 调度暂缓**
> 登记日期：2026-12-25（2026-12-30 增补首页卡片叠层、Apple 弹簧 FLIP 过渡与配置方案）
> 关联背景：调研是否可用 `mira.pro` 替代 DayDayOS 后端后的决策结论

## 0. 2026-12-30 简化落地决策（已执行代码）

为先跑通核心体验、避免过早引入 `hidden` 多 session 调度复杂度，本轮明确只接入 Hermes 原生 `Bot Chat` 单线模式：

- **双模式配置存 `~/.daydayos/config.yaml`**（`DAYDAYOS_HOME` 可覆盖）：经 `daydayos/plugin/dashboard/plugin_api.py` 新增 `GET /api/plugins/daydayos/app-config` 与 `PUT /api/plugins/daydayos/app-config`，键名 `chat_mode`（`bot` / `session`，默认 `bot`），保留文件内其余未知键并原子写盘。
- **双模式切换入口**：放在侧栏底部「工作台已连接」上方的独立 **「设置」** 按钮（打开 `SystemSettingsDialog`，复用沉浸式「目录设置」同款弹窗与文字大小设置）；左下角绿点 `HermesStatusPopover` 仅用于后台连接状态、诊断日志与二次确认启动/重启 Gateway，不混放产品模式切换。**不删除**现有 `session` 模式及 `HomeView` 代码。
- **`bot` 模式 3 项前端改造**：
  1. 前端全面隐藏 `default` profile 及其名下所有旧普通会话（BOT 目录、名片、筛选器、建群、新建项目负责人、项目成员、对话列表、快速访问全部过滤），仅保留内部引用供首页常驻 `"Bot Chat"` 使用。
  2. **仅首页**移除 BOT 选择器与工作目录选择器（其他入口不变）。
  3. 首页替换为 `BotModeHomeView`：保留原首页下方「常用项目 / 最近对话」网格与 3 个快捷建议按钮；仅改造输入框区域，静置时将真实历史最后 3 条消息渲染为输入框背后叠层卡片；拖拽/滚轮采用 **Apple Fluid Interfaces** 物理引擎（[apple-spring.ts](../../src/features/bot-mode/apple-spring.ts)）：精确 `UIScrollView` 阻尼公式（`c = 0.55`）、速度投射与解析式阻尼谐振子（`expand`: `response 0.56 / ζ 0.68`，`collapse`: `response 0.64 / ζ 0.64`，未达阈值回弹 `snapBack`: `response 0.44 / ζ 0.54`），通过 **FLIP 连续位移**让对话框真实从首页中间滑到底部停靠、并立刻从底部飞回首页中间带过冲回弹落稳，支持中途打断续接实时速度与位置；直接发送消息原地展开并复用真实 `ChatComposer`、审批、排队与后台任务栈。
- **与未来桌面宠物（`default` `"Bot Chat"` 共享入口）的衔接**：
  - 定位与挂载逻辑抽离在 [primary-bot-chat.ts](../../src/features/bot-mode/primary-bot-chat.ts)（复用 `session.create { title: "Bot Chat" }` 与 `conversations.ensure` → `session.resume`）。
  - 秒级同步直接依赖 Hermes 原生 `SessionEvents.fanout`（`FanoutTransport`）：首页与未来独立桌面宠物进程挂载同一个 `profile: 'default'` + `"Bot Chat"` 的 `LiveSession`，由 `/api/ws` 毫秒级广播流式帧与消息事件（短时断线靠 256 KB replay ring，超限拉 `/messages?order=latest` 补齐；收起首页不触发销毁性 `detach`）。
- **暂缓项（阶段 2）**：基于 `hidden = true` 的后台多 session 并发工具（`open / chat / list / promote`）与交棒锁。

## 1. 背景与决策

### 调研结论：不替换为 `mira.pro`
- `https://mira.pro/`（原 Mirasim）是闭源商业的成品多人协作工作台，没有公开的第三方 Web 前端接入协议/SDK，也无法挂载 DayDayOS 在 `plugin/dashboard/` 中沉淀的 Python FastAPI/SQLite 扩展（约 90 条路由：`doc_store`、FTS5 全文检索、`.dbase` 与 ANTLR4 公式引擎、`sessions_api.py`、`hub_client.py`），且自托管仅限企业合同、云空间存在大中华区限制。
- 因此继续保留 **Hermes Agent** 作为 DayDayOS 后端（严禁改动 `~/.hermes/hermes-agent` 源码）。

### 目标效果
用户希望获得类似 **Grok Bot** 的单入口体验：**日常只需要和一个主 Bot（改造 `default` 或 `assistant`）沟通**，由主 Bot 自行判断直接回答、并行拉起子代理，还是派发给专业 Bot 后汇总回复。

## 2. 可复用的 Hermes 原生能力（零源码改动）

经只读核对 `~/.hermes/hermes-agent`，Hermes 原生已具备实现该体验所需的全部底座能力：

1. **规范 `Bot Chat` 会话与 `message_agent` 跨 Bot 通信**
   - `bots/roster_probe.py`：定义 `BOT_CHAT_TITLE = "Bot Chat"`。
   - 只要本机任意 profile 的 `profile.yaml` 带有 `ui_meta['hermes-bots']`（Bot Mode 托管状态，DayDayOS 分组已使用该字段），且会话标题**精确等于 `Bot Chat`**，Hermes 就会自动：
     - 在 system prompt 注入 `## Messaging other agents` 与本机存活 BOT 名单（`default` 对应 `@hermes`，其余如 `@dev-engineer`、`@content-ops` 等）；
     - 注入 `message_agent` 工具（`tools/message_agent_tool.py`），支持点对点及最多 8 个并行扇出（`FAN_OUT_MAX = 8`），异步投递并在完成后自动唤醒主 Bot 汇总。
   - **现状缺口**：`daydayos/src/` 目前尚无 `Bot Chat` / `message_agent` 相关入口或引用，普通新建对话不会触发该工具注入。

2. **会话内并行子代理（`delegate_task`）**
   - `tools/delegate_task_tool.py`：不限于 `Bot Chat` 标题，适合临时调研、阅读、重推理子任务；支持 `group` 控制汇总唤醒时机。缺点是不带专业 profile 自身的长期记忆、SOUL、专属技能/MCP。

3. **自动会话压缩（Context Compression）**
   - `agent/context_compressor*.py`、`agent/conversation_compression*.py`：接近上下文窗口时自动剪枝、摘要并保留对话尾部。
   - `bots/roster_probe.py` 按 `(process, home)` 缓存 BOT 名单段，保证压缩重建时提示词字节一致，不破坏 prefix cache。

4. **持续记忆（Persistent Memory）**
   - `tools/memory_tool.py`：维护当前 profile 的 `memories/MEMORY.md` 与 `memories/USER.md`。
   - 会话开始时以**冻结快照**注入 prompt（会话中途写入立刻落盘，但不中途改动 prompt，保护 prefix cache，下次启动或压缩重建时生效），另配原生 `session_search` 检索历史会话。

## 3. 落地待办清单

- [ ] **Phase 0：本机状态核查**
  - 检查 `~/.hermes` 下 `default` / `assistant` 的 `SOUL.md`、`profile.yaml` 与 `ui_meta['hermes-bots']` 状态；
  - 确认是否已有标题为 `Bot Chat` 的会话，实际验证 `message_agent` 工具是否被注入及端到端回流唤醒是否正常。
- [ ] **Phase 1：主 Bot 角色与路由表配置（零代码）**
  - 选定主 Bot（`default` 或专用 `assistant` / `chief`，避免污染全局默认兜底配置）；
  - 改造主 Bot 的 `SOUL.md` 为总控（Chief of Staff）角色：简单问题直接答、临时并行任务用 `delegate_task`、需专业记忆/技能/凭据的任务用 `message_agent`；
  - 建立**精简路由表**（只直接对接 6–10 个高频领域负责人 Bot，不一次塞入全部 ~48 个 profile，避免误派与上下文膨胀）；
  - 明确验收规则：涉及写盘、发布、外部变更时，子 Bot / 子代理必须返回可核对的路径、ID 或链接，由主 Bot 核验后再答复。
  - 明确记忆沉淀规则：关键决策、长期规则、项目背景引导主 Bot 写入 `MEMORY.md` / `USER.md` 或项目 `.md` 文档，避免单窗口长期压缩后细节损耗。
- [ ] **Phase 2：DayDayOS 前端「主 Bot 直通入口」**
  - 提供固定/一键打开主 Bot 规范 `Bot Chat` 会话的入口（新建时标题严格为 `Bot Chat`，已存在则直接恢复）；
  - 首页或侧栏提供可选的“只跟主 Bot 沟通”默认入口，无需用户在数十个 Bot 中手动切换。
- [ ] **Phase 3：派发过程可观测与折叠展示**
  - 在聊天流中折叠展示 `message_agent` / `delegate_task` 的派发目标、异步状态（排队/执行中/完成/失败）及子 Bot 回执摘要；
  - 明确区分主 Bot 对外答复与后台协作过程，避免噪音淹没正文。

## 4. 风险与边界

- **不改动 Hermes 源码**：全部能力均复用原生 `Bot Chat` 约定与工具机制。
- **异步唤醒特性**：`message_agent` 是 fire-and-forget 异步投递，主 Bot 派发后需结束当前回合，待子 Bot 完成后由系统唤醒汇总，不是同步阻塞等待。
- **长寿单窗口损耗**：即便有自动压缩，无限期在同一个 `Bot Chat` 窗口聊数千轮仍会损失早期细节；必须靠“重活外派隔离上下文 + 重要结论落盘到记忆/文档”共同缓解。
- **候选评估备忘**：若未来需要进一步降低对 Hermes 的耦合，优先考虑将 `daydayos/plugin/dashboard/` 中的 `doc_store` / `.dbase` / FTS5 / 公式引擎抽离为独立 Sidecar 服务，而非替换为闭源成品工作台。

## 5. 参考位置

- Hermes 只读核对源码：
  - `~/.hermes/hermes-agent/bots/roster_probe.py`（`BOT_CHAT_TITLE` 与名单注入缓存）
  - `~/.hermes/hermes-agent/tools/message_agent_tool.py`（`message_agent` 工具与门控）
  - `~/.hermes/hermes-agent/tools/delegate_task_tool.py`（`delegate_task` 子代理工具）
  - `~/.hermes/hermes-agent/tools/memory_tool.py`（`MEMORY.md` / `USER.md` 持久记忆）
- DayDayOS 相关：
  - [技术架构](../ARCHITECTURE.md)
  - [产品背景与意图](../PRODUCT.md)
  - [文档索引](../README.md)
