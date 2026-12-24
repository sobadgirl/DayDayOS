---
_id: 01MA13XNBG9KTC33
---
# 第 5 轮：BOT 定时任务与通用连接管理

本轮交付是 Hermes 原生数据的管理界面。定时任务、官方应用账号连接和 MCP 均不新增本地持久化业务存储，不使用生产 mock，也不引入 Dashboard 页面、前端模块或授权令牌。WebApp 与 Desktop 共用的 HTTP 服务有部分内部文件以 dashboard 命名；本实现采用 Desktop 实际调用的同一接口。

## 角色与方法来源

- [Product Manager](../../../../tools/agency-agents/product/product-manager.md)：按最新用户要求划定范围，原生连接统一管理；Notion 仅是连接示例，不做专用入口、数据模型或特殊授权逻辑。
- [Frontend Developer](../../../../tools/agency-agents/engineering/engineering-frontend-developer.md)：组件、适配、类型分离；明确加载/错误/操作结果；表单向 App 上报未保存状态；删除和断开需确认。
- [API Tester](../../../../tools/agency-agents/testing/testing-api-tester.md)：以本地官方源码为契约，验证 owner/profile、方法/路径、失败结果、迟到响应与敏感值边界；不把隔离测试当真实 OAuth/模型执行验证。
- [Reality Checker](../../../../tools/agency-agents/testing/testing-reality-checker.md)：区分源码接线、自动化与实际服务/浏览器结果，未运行的真实路径不记通过。

## 模块和集成

| 模块 | 责任 |
| --- | --- |
| `src/features/bot-automation/BotAutomationPanel.tsx` | 指定 BOT 的原生任务列表、创建/编辑、暂停/启用、立即运行/停止、记录、删除确认 |
| `src/features/bot-automation/service.ts` / `types.ts` | Cron HTTP 适配；显式 profile；创建部分失败/结果未知处理 |
| `src/features/connections/McpPanel.tsx` | 通用连接页面组合，以及所有 MCP 的同一套配置/启停/测试/凭据/OAuth/删除界面 |
| `src/features/connections/HostedConnectorsPanel.tsx` | 官方动态连接目录、账号状态、连接/重新授权、等待状态、账号别名、断开确认及应用启停 |
| `src/features/connections/mcp-service.ts` | 原生 MCP HTTP、配置重读与目标冲突检查 |
| `src/features/connections/hosted-service.ts` | 官方 `connectors.*` 与 `connection.respond` RPC，固定 profile 和 account owner |
| `src/services/native-http.ts` | 同源 cookie 请求、显式 profile、错误归一化与凭据端点错误隐藏 |

集成签名：

```tsx
<BotAutomationPanel profile={bot.id} profileName={bot.name}
  onDirtyChange={setFileDirty}
  onOpenRun={(profile, sessionId) => openNativeSession(profile, sessionId)} />
<McpPanel profile={bot.id} profileName={bot.name}
  request={nativeRequest} onDirtyChange={setFileDirty} />
```

`McpPanel` 保留现有导出名方便接线，实际组合“官方应用连接”和“MCP 服务器”。`nativeRequest` 为已认证 Gateway 的绑定 request，不另建连接。运行记录中的 `cron_output:*` 是原生脚本输出记录，不能伪装成可恢复的 session。

## 官方源码契约

基准根路径：`~/.hermes/hermes-agent`。

| 功能 | 官方前端 / 后端证据 | 本轮行为 |
| --- | --- | --- |
| BOT 定时任务 | `apps/desktop/src/api/cron.ts`；`hermes_cli/web_routers/cron.py:734`；`hermes_cli/web_models.py:325` | `/api/cron/jobs`、单任务及 runs、pause/resume/trigger/cancel；全部明确 `?profile=`，不使用跨 profile 默认 all |
| 新任务部分成功 | `cron/scheduler.py:3968`；`hermes_cli/web_server_cron.py` | HTTP 424 的 `job_saved=true` 单独提示已保存，刷新原任务，禁止以“未创建”引导重复提交；丢响应也先检查清单 |
| MCP 列表/增删/启停/测试 | `apps/desktop/src/api/mcp.ts`；`hermes_cli/web_routers/mcp.py:94` | 原生 HTTP，同源已认证且显式 profile；插件提供的条目只读配置，仅可测试 |
| MCP 配置编辑 | `apps/desktop/src/app/capabilities/mcp/use-mcp-servers.ts`；`hermes_cli/web_routers/config_env.py:81`；`mcp.py:160` | 编辑前读原生已保存配置；保存前再次读取，保留其他服务器，目标变化则拒写。使用官方 whole-map PUT，不把已脱敏摘要当原始配置反写 |
| MCP OAuth/密钥 | `tui_gateway/contracts/tools_mcp_plugins.py:460`；`apps/desktop/src/api/mcp.ts` | `mcp.servers.set_api_key`、oauth.start/poll/cancel；固定 profile/name；检查结果，不把 RPC resolved 当授权成功；已有 header 认证不显示 OAuth 入口 |
| 通用官方连接目录与账号 | `apps/desktop/src/app/capabilities/connectors/data/rpc.ts`；`tui_gateway/contracts/connectors.py` | list/catalog/accounts/connect、accounts.rename/remove、policy.get/set；后端返回哪些应用才呈现哪些应用，不硬编码供应商 |
| 官方连接授权流程 | `tui_gateway/contracts/connectors_operation.py`；`tui_gateway/methods_connectors.py:280` | 原生 op_id、seq、targets 和授权链接；轮询状态与显式 wake/停止等待；仅允许 HTTP(S) 链接 |

官方应用连接的 owner 是 `{type:'account'}`。profile 固定请求所用的 Hermes 身份与后端作用域，不能据此创造“每个 BOT 各自独占一个 SaaS 账号”的关系。同一个 Hermes 账号下的 BOT 可能共享连接；界面在断开前说明影响。MCP 则保存到对应 profile 的原生配置。

## 保护与验证

- 打开 Cron/MCP 编辑或凭据表单时上报 dirty，取消/成功关闭时清理；父页面的路由、后退、刷新和退出保护复用现有 App 接线。官方连接的别名修改也汇入同一状态。
- 切换 BOT 通过 profile key 重建子工作区，迟到响应不能发布到另一个 BOT；OAuth 清理始终携带原 profile。
- MCP 摘要不显示 URL userinfo、具体 path/query，已有 command/args/env 不直接填入编辑 DOM。留空保留原值，显式输入才替换；原始凭据不写日志或浏览器存储。
- 凭据相关 HTTP/RPC 失败使用固定消息，不回显服务端可能包含的提交值。已有 MCP 环境变量保留原始配置，不将 `***` 当真实凭据写回。
- 删除定时任务、删除 MCP、断开官方应用账号均先展示确认；取消确认不会调用原生删除。
- 官方应用权限写入带最新 member revision，尊重组织层限制；不可用、未登录和读取失败均明确提示。

工程交叉复核曾发现 header MCP 错误显示 OAuth、原生 cancel `ok:false` 被当成功、已有 URL/args 可能暴露凭据，均已修复并加入回归。

定向结果：[5 个测试文件、40 项全部通过](../evidence/round-05-automation-connections.log)。另已执行 TypeScript 检查通过。测试覆盖原生路径/方法/身份、创建部分失败、配置保留/冲突、凭据隐藏、删除确认、表单 dirty、跨 profile 迟到响应、通用目录/账号授权与策略写入。测试 fixture 只在测试目录，运行时没有假连接模式。

本报告没有执行真实后端修改、实际 OAuth 或浏览器操作；实际 Cron 执行/停止、第三方账号授权与撤销、MCP握手及 App 导航体验由根代理单独验收。MCP whole-map PUT 与官方相同，没有原子 CAS；重读和目标比较缩小覆盖风险，但重读后到写入之间仍存在竞态窗口。已有连接的完整工具权限编辑和 MCP 原始 JSON 高级编辑不是本轮入口，未声称完整复刻官方全部设置。

## 实机反馈后的 Cron 语义修正

主验收发现暂停的脚本任务在原生 trigger 后重新启用。经源码确认，`hermes_cli/web_routers/cron.py:686–694` 对 `enabled=false` 或 `state=paused` 的任务明确使用 force，原子恢复任务并领取执行。因此暂停任务现在显示“启用并运行”，并说明会解除暂停、恢复原有定时计划，需要继续暂停时应再次操作“暂停任务”。已启用任务仍显示“立即运行”；前端不额外发送隐藏的 pause/resume 请求，保留原生行为。

脚本输入增加与输入关联的帮助文字：文件必须已存在于该 BOT 的 Hermes 配置目录下 `scripts` 文件夹，可填写相对路径，绝对路径也必须位于其内。对应 `hermes_cli/web_server_cron.py:40–57` 的 profile_home/scripts 路径与文件校验，不将 session cwd 或任意 `/tmp` 路径误当脚本根目录。

追加回归覆盖两种暂停标志、执行前的明确提示、唯一原生 trigger 请求、执行后列表状态，以及脚本字段关联说明。Cron UI/service 与 App BOT 集成定向 **3 文件、19 项通过**，见 [round-05-cron-trigger-label.log](../evidence/round-05-cron-trigger-label.log)。真实测试任务的执行和清理由主验收负责，本模块修复没有读取或修改用户任务。
