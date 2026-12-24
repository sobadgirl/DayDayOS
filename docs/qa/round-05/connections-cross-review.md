---
_id: 01MA13XNC2XVZ4SB
---
# Round 05 — 定时任务与统一连接管理交叉审核

审核方法：结合 Product Manager、Software Architect、Code Reviewer、API Tester 角色，依据当前用户的“统一原生连接管理”要求审查；不建设任何服务品牌专用页。此轮只读检查另一 agent 的实现、运行测试，没有修改它的生产文件，也没有调用真实修改 API 或读取用户凭据。

## 已发现并由实现 agent 修复

| 级别 | 问题与触发路径 | 原生证据 | 修复与复核 |
| --- | --- | --- | --- |
| P2 | Header/API-key MCP 的卡片仍显示 OAuth，点击后只能得到原生拒绝 | `tui_gateway/methods_tools.py:1620` 在 headers 存在且 auth 不是 oauth 时明确拒绝 oauth.start | `McpPanel` 对 header auth 不呈现 OAuth 按钮；现有 API-key 更新入口保留 |
| P2 | OAuth 取消把正常 RPC 返回等同成功。flow 不存在或 owner 不匹配返回 `ok:false` 时，界面会清流程并宣称取消 | `tui_gateway/mcp_oauth_sessions.py:150` 的 `cancel_flow` 明确返回 `{ok:false,error_message}` | 现在核对 ok；失败保留流程并显示固定错误，不回显原始响应 |
| P2 | 默认卡片展示原始 MCP URL，编辑时将已有 args 直接填进 textarea；带 userinfo/query 或参数密钥的配置会自动回显 | `hermes_cli/web_server_mcp.py:84` 的 summary 原样返回 url/command/args，只对 env 做脱敏 | 卡片去除 URL userinfo/query/fragment；现有 URL/command/args 编辑输入为空，没填则保留原配置，替换/清除为明确操作；现有 headers/env 仍不回显 |

这些修复已逐项重新读过源码。敏感信息处理使用合成 fixture 验证，没有为了验证读取真实配置密钥。

## 契约与隔离结论

- Cron HTTP `jobs`、`delivery-targets`、`runs`、pause/resume/trigger/cancel/delete 路径与 `hermes_cli/web_routers/cron.py:735–806` 一致；所有请求都带明确 profile。创建默认 paused；暂停计划与停止本次执行分为两个动作。原生 script-only 的 `cron_output:` 记录不会误跳会话。
- Cron 创建 HTTP424 的 `job_saved` 是“已保存但注册异常”，实现给出可恢复提示并禁止直接重复创建；网络/成功状态无效正文按创建结果未确认处理。普通失败保留表单。
- MCP CRUD/test/enable 协议与 `hermes_cli/web_routers/mcp.py:94–204,372` 一致。配置更新先读取 raw config、核对目标 baseline、合并当前其他服务器，再调用原生 whole-map replace；没有把 GET summary 的脱敏 env 保存回去。
- MCP/API-key/OAuth 所有 RPC 都带 profile。组件 keyed by profile，旧读取和保存不会写入新 BOT 状态；OAuth 迟到返回会按原 owner 取消，不能切到另一个 BOT 后沿用该流程。
- `HostedConnectorsPanel` 是原生统一应用连接目录，不存在 Notion 特例。`connectors.list/connect/operation.*` 使用 `{owner:{type:'account'}}`，并携带 profile；named account reconnect 用 alias，无别名账号用 connection_id。与 `tui_gateway/contracts/connectors.py:69–98,177–243` 一致。
- Hosted policy 更改重取 member revision 后提交 `expected_revision`，拒绝组织/角色层限制；移除账号前明确提示影响共享该 Hermes 账号的 BOT。没有把 account owner 伪造成只归当前 BOT 私有。
- “停止等待”对应 `connection.respond` 的 `settled_by:'continue'`，并未误称撤销第三方账号授权。链接只允许 HTTP/HTTPS；原生失败映射为固定错误，避免把凭据错误正文显示出来。
- Cron/MCP 编辑与凭据表单上报 dirty；MCP wrapper 聚合 MCP 编辑和 hosted 别名草稿。面板内部的新建、编辑、删除互斥，避免切换表单覆盖草稿。App 的受控 tab/URL guard负责离开确认。

## 测试状态

交叉执行：

```
npm test -- tests/bot-automation-service.test.ts tests/bot-automation-ui.test.tsx tests/connections-mcp-service.test.ts tests/connections-mcp-ui.test.tsx tests/connections-hosted.test.tsx
```

本轮首次执行：5文件40项，39通过、1失败。失败是新增 MCP 隐私回归末尾对 wrapper dirty 聚合的同步断言（expected true / received false）。实现 agent 核对后将该断言改为等待 React effect，未改生产逻辑。最终5文件40项全部通过；已读取归档 [round-05-automation-connections.log](../evidence/round-05-automation-connections.log) 核验。覆盖 profile、原生协议、凭据遮罩、运行记录、OAuth、hosted授权/权限和失败保留路径。

## 剩余边界

- 本agent未操作真实数据。主agent另行实机验证了独立暂停cron任务创建/改名/删除，以及无凭据MCP创建/停用/删除，分别归档[cron](../evidence/round-05-cron-lifecycle.json)、[MCP](../evidence/round-05-mcp-deleted.json)，保留原有MCP条目。真实第三方OAuth、实际账号移除与定时执行不能由这些结果或fixture推断通过。
- MCP native whole-map replace 没有服务端 compare-and-swap，重读后到写入之间仍存在并发窗口，和官方协议边界一致；不能宣称多客户端原子合并。
- 后端未提供 hosted connectors、未有 Nous 身份或受组织策略限制时，页面必须保留真实限制，不伪造可连接状态。底下独立 MCP 管理仍可用。
- 本轮未确认新的 P0/P1 或跨 profile 误写；这仅代表已核对的源码路径与定向测试范围。
