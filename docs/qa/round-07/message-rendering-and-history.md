---
_id: 01MA13XNB818GXT2
---
# 第 7 轮：消息渲染与历史分页

本轮按 Engineering Frontend Developer、Product Manager、Reality Checker 的“核对原始接口、复现缺陷、区分自动化与实机证据”方法执行。角色来源：`tools/agency-agents/engineering/engineering-frontend-developer.md`、`product/product-manager.md`、`testing/testing-reality-checker.md`（相对仓库根目录）。本分支没有发送真实消息，也没有更改用户数据库。

## 确认的问题与原生依据

旧 `mapMessages` 仅保留 user/assistant 的 text，丢弃 tool 行以及 reasoning/display_content；空 assistant 仍生成气泡。旧 ChatView/GroupChatView 直接打印字符串，所以 Markdown 标记原样显示。旧 reducer 未消费 reasoning/tool 事件。

只读 SQLite 元数据核对截图对应会话最近 50 行：13 user、25 assistant、12 tool；连续空正文 assistant 行 22804、22806、22808、22810、22812、22814 都带 tool_calls 与 reasoning，另有 hidden 空行。本报告只记录字段存在性，没有复制私人对话正文。

原生依据（`~/.hermes/hermes-agent/`）：

- `apps/desktop/src/lib/chat-messages/hydration.ts:529`：display_reasoning/display_content 为权威投影；允许公开 reasoning；工具调用/结果配对；没有可显示内容的行不产生气泡。
- `apps/desktop/src/lib/chat-messages/parts.ts:14`：从 reasoning_details 提取可读段落，排除 signature/projection/data 等不透明载体。
- `apps/desktop/src/app/session/hooks/use-message-stream/gateway-event/message-stream.ts:311`：reasoning.delta 增量、reasoning.available 完整块；thinking.delta 是等待状态，不是思考正文。
- `tui_gateway/contracts/events.py:400`：tool.start/complete 的 tool_id/name/args/result 等真实字段。
- `hermes_cli/web_routers/sessions.py:744`：REST 支持 order=oldest/latest；limit 最大 500；返回 profile、pagination、公开投影。原生不存在 order=newest。
- `hermes_state_messages.py:1370`：latest 页已经按时间线正序返回；`1322` 的压缩历史按 display_order 选择代表行，其 row ID 不一定数值递增，因此前端不能自行按 ID 排序。

## 实现

- `src/features/chat-messages/native-transcript.ts:57`：统一公开投影，hidden 丢弃、显式空 display_content/display_reasoning 禁止回退；Codex sidecar 只取 assistant message 的 final/final_answer/空 phase 与 output_text。analysis/commentary、错误角色和不透明载体不用于公开正文。
- `MessageList.tsx`、`messages.css`：Markdown/GFM、链接、代码、表格；原生思考与工具输入/结果默认折叠、展开后才挂载/解析大段内容；工具结果按 tool_call_id 与调用合并，可跨页配对。没有可显示内容的历史行不会形成空泡。Markdown 禁用原始 HTML，图片通过用户显式点击打开链接。
- `ChatView.tsx:144` 与 `GroupChatView.tsx:75` 共用 renderer；群聊保留原生 author。项目与沉浸工作区继续使用同一个 ChatView。
- `useConversations.ts:325`：处理 reasoning.delta/available、tool.start/progress/complete；保留 profile/runtime、seq、generation 围栏。中断时不会伪造工具成功状态。缓冲的已提交终态只去重正文，仍结算 running 状态。
- `domain-api.ts:344/386`：resume 使用 omit_messages=true；随后只 GET 最新 50 个原生消息行，order=latest、include_compacted=true、profile 显式绑定。拒绝 owner 错配、不稳定 row ID 和错误分页；没有回退到无上限 RPC 全量历史。
- `useConversations.ts:398`：older 只在用户触发时读取；raw row 数推进 offset，独立于隐藏/折叠后的显示条数。最新页重叠计算新增行位移；整页无重叠则重启 cursor 并保留已载旧页，后续分页补中间区间。合并保留服务器页序与已知 anchor，不按 ID 重排压缩代表行。旧请求的成功、错误、完成状态均有版本围栏。
- `ChatView.tsx:58`：顶部继续加载保留阅读锚点；请求期间流式后缀变化不会提前消费锚点。初始最新页到底部，阅读旧消息时不会被新消息强拉到底。
- composer 接口衔接：send 的 displayText 仅用于本地 optimistic 正文，submit 原样发送 expanded text；create 可转交 native model/provider 并返回 runtimeSessionId。输入模块本身由另一工程分支负责。

## 验证与限制

定向 8 文件 **72 项通过**，TypeScript 通过：`ChatView`、`GroupChatView`、`chat-history-scroll`、`conversations`、`chat-message-projection`、`chat-history-pages`、`chat-message-renderer`、`domain-api`。

有意义的新增覆盖包括：公开/隐藏/sidecar 边界；工具跨页配对；Markdown 与 HTML 安全、折叠正文按需挂载；只读最新 50 行与原生顺序；完整 raw 页含隐藏行时继续分页；跨 BOT owner 拒绝；seq 去重；流式工具/思考；offset 位移与无重叠恢复；压缩代表行非单调 ID 顺序；旧请求状态围栏；流式同时加载旧页的 scroll 锚点；运行快照早于持久化终态时正确结算。

独立工程交叉审核未发现新 P1；其指出的旧 older 请求状态围栏已修并回归。实机浏览器由 root 执行，基线与后验位于 `docs/qa/evidence/round-07-chat-render-before.json`、`round-07-chat-render-after.json/.png`、`round-07-chat-disclosure.json`。本报告不把自动化 fixture 的流式事件验证冒充真实发送验收。

范围边界：普通 session 历史改为最新页按需加载；群聊仍使用 Hermes 原生 groups.log 事件日志及既有读取机制，本轮对群聊复用了显示组件，没有为它另造存储或消息分页协议。没有声称实现列表虚拟化，也没有展示后端未公开的思考内容。

## 实机复验追加：技能历史显示

root 实机发现 `/hermes-lite-round7-qa` 提交时 optimistic 显示正确，刷新后 REST 历史却显示完整模型用技能展开正文。核对后确认 Desktop 的 `apps/desktop/src/lib/chat-messages/hydration.ts:126` 会对 user 文本调用原生 `@hermes/shared.skillInvocationText`；该函数位于 `apps/shared/src/skill-scaffold.ts`，是旧后端仍返回展开正文时的官方显示回退。

本分支直接复用此导出，在 user 历史投影中还原单技能或组合技能调用；保留明确 display_content（包括空字符串）与 hidden 的优先级，不对 assistant 正文作技能折叠。没有自建原文/短命令映射存储。独立工程核对 Desktop submit.ts:1084 与 canonical 协议后确认提交仍应只发送 expanded text；displayText 是 optimistic 元数据，不应发明持久化参数。

新增投影回归覆盖单技能、组合技能、多行参数、普通文本、已投影内容、空 display、hidden 与 assistant 边界；API 恢复回归覆盖 fresh resume → 原生 REST 展开 user 行 → 短调用。新增 2 项；本次定向 4 文件 37 项通过，TypeScript 通过（20:01:58）。真实刷新验收由 root 完成。
