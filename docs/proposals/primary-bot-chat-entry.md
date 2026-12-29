---
_id: 01MAY10PQYYPE2J9
---
# 主 Bot 统一沟通入口（类似 Grok Bot）方案与待办

> 状态：**待办（规划中，暂未实施）**
> 登记日期：2026-12-25
> 关联背景：调研是否可用 `mira.pro` 替代 DayDayOS 后端后的决策结论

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
