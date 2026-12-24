---
_id: 01MA13XNC6HF1ZAS
---
# 第 5 轮 App 集成独立终审

结论：本次只读检查未发现阻断问题。App 的 BOT 详情接线、URL 栏目状态、未保存离开保护、分 profile 会话索引，以及 canonical 请求身份修复，在所检查路径上符合原生协议。此结论不替代正在进行的真实服务和浏览器验收。

## 方法与范围

沿用本轮已读取的 [Product Manager](../../../../tools/agency-agents/product/product-manager.md)、[Frontend Developer](../../../../tools/agency-agents/engineering/engineering-frontend-developer.md)、[API Tester](../../../../tools/agency-agents/testing/testing-api-tester.md)、[Reality Checker](../../../../tools/agency-agents/testing/testing-reality-checker.md) 方法：按用户要求核对实际入口，以官方源码和可重复测试支持结论，区分静态检查、隔离测试、真实体验。本次没有改动被审生产源码及原有测试，仅追加独立 App 回归文件；没有操作真实用户数据。

## 检查结果

| 检查项 | 证据与结论 |
| --- | --- |
| BOT 栏目与刷新 | `src/app/routing/routes.ts` 将 files/workspace/skills/automation/mcp 写入并解析 BOT URL；`App.tsx:376` 用 `route.botTab` 控制当前栏目，概览省略 tab。刷新和直接链接不依赖临时选中状态。 |
| Cron/MCP 身份 | `App.tsx:377–378` 将当前详情 BOT 的 id 同时传入 Cron 和 MCP；已认证 Gateway 的绑定 `request` 在模块级稳定。`BotProfileView.tsx` 的会话 key 是 bot.id，只挂载当前 extraTab；各功能内部再以 profile 为 key。旧 BOT 异步回写由 mounted/generation 检查阻止。 |
| 未保存离开 | `App.tsx:48–54` 的 editorContext 包含 botId 和 botTab，切 BOT、切栏目及全局离开进入同一个 URL guard；刷新走 beforeunload，退出登录也确认。Cron 编辑、MCP 配置/凭据表单、官方账号别名修改均上报 dirty；MCP 两部分使用 OR 聚合。受控栏目将离开决定交给 App，不提前卸载编辑器。 |
| 原生账号作用域 | 官方应用账号 owner 仍是原生 account，不能把界面所在 BOT 误称为 SaaS 账号的独占 owner。MCP 配置和 Cron 请求则明确携带 profile。现有断开提示说明共享账号影响。 |
| 会话索引 | `useSessionIndex.ts` 每个 profile 独立请求首个 100 条页面，显式加载后续页；请求取消、epoch、允许 profile 集合共同隔离旧身份与已移除 BOT 的返回。新身份在 effect 执行前也隐藏旧列表。轮询仅读首屏，保留已加载旧页和游标；兼容接口的容量限制明确展示。 |
| App 索引接线 | `App.tsx:73` 将认证、ready、Gateway 状态与 bootEpoch 作为启用/身份边界；退出登录重置索引。原生事件与对话控制器按 profile 刷新。页面聚合当前筛选 profile 的分页状态，不将跨 BOT 相同 session id 合并。 |
| 新会话 identity | `domain-api.ts:349` 每次明确新建意图生成 `request_id`，不再发送共享默认 title。官方 `gateway/session_controls.py:475–499` 对显式 title 会先解析已有会话；`tui_gateway/contracts/canonical_sessions.py:21` 接受 request_id/source/gui/cwd_explicit，当前修改吻合。 |
| 单聊与群聊 identity | `prompt.submit` 发送独立 submission_id，符合 `gateway/session_controls.py:819–839` 必须存在非空提交身份的准入要求。群聊为新消息生成 event_id，并默认用相同值作为 payload.thread_id，与官方 `apps/desktop/src/plugins/hermes-bots/canonical-group-send.ts:96–105` 一致。 |

## 已执行验证

独立执行 11 个测试文件，共 **161 项通过**，日志见 [round-05-integration-audit.log](../evidence/round-05-integration-audit.log)。覆盖 App 导航与认证生命周期、URL 与历史回退保护、会话索引身份隔离及分页、canonical 请求参数、BOT 管理组件、Cron/MCP/官方连接的失败与迟到响应。

终审追加独立 [App.bot-management.test.tsx](../../../tests/App.bot-management.test.tsx)，在真实 App、URL guard、管理组件和 HTTP 适配层上执行 **3 项通过**，日志见 [round-05-app-bot-management.log](../evidence/round-05-app-bot-management.log)。Workspace、Cron 和 MCP 分别验证：已修改草稿时拒绝切栏目、拒绝换 BOT，原 URL、同一个输入节点及草稿值保留；显式取消后可以离开，下一 BOT 按自己的 profile 读取且不会继承草稿。用真实派发的 beforeunload 检查 dirty 已到达 App，并确认没有发出任何写请求；MCP 还核对原生连接 RPC 的 account owner 与两个 BOT 的 profile。

这些属于隔离传输的 App 集成回归，不等于真实浏览器或外部授权。OAuth 与外部服务授权没有在本审计中实际执行；真实浏览器结论由主验收记录单独归档。被审生产源码未由审计者修改。

原非阻断文案建议已由主工程修复：App 通用未保存确认使用“有未保存的修改”，适用于文件、Cron 与 MCP。
