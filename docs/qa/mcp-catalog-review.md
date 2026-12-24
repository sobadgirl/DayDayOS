---
_id: 01MA13XNA8CY7Q9D
---
# MCP 可连接目录独立审核

日期：2026-11-16。范围：BOT 资料的连接管理目录、添加流程、原生协议与异步隔离；不重开第 8 轮全站审核。此角色只读生产代码、补充测试，未操作真实浏览器、安装原生服务或提交外部授权。

最新交互按用户补充调整为左右并排的两个页签：**已连接 / 连接器市场**，默认显示已连接。目录与当前配置分别显示，内部组件保持挂载，切页签不会清除配置草稿或重启授权。页签改造后定向 **5 文件 67 项通过**；浏览器视觉与真实授权没有新增通过结论。

## 根因与原生依据

此前 Lite 的 MCP 适配器只读取已配置的 `/api/mcp/servers`，没有读取原生可安装目录。账号托管连接的 `connectors.catalog` 是另一套能力，`connectors.list.available=false` 不能解释为“没有可安装的 MCP”或“用户一定未登录”。

原生 Desktop 同时合并托管连接、已配置 MCP 和可安装 MCP：

- `apps/desktop/src/app/capabilities/connectors/connectors-tab.tsx`：`useHostedConnectors` 与 `useMcpServers` 独立读取，`joinBundledEntries(mcp.availableCatalog)` 加入目录。
- `apps/desktop/src/api/mcp.ts:85`：`GET /api/mcp/catalog`；安装为 `POST /api/mcp/catalog/install`，正文 `{name, env, enable: true}`，显式 profile。
- `apps/desktop/src/types/hermes.ts:1897`：目录返回 `{entries, diagnostics}`，每项有 `required_env`、`installed`、`enabled`、安装来源和认证方式；不能套用 RPC `mcp.catalog` 的精简形状。
- `apps/desktop/src/app/capabilities/mcp/install-catalog-entry.ts`：后台安装需等待原生 action 结束；`apps/desktop/src/api/system.ts:174` 定义动作状态路径 `/api/actions/{action}/status?lines=1`。
- `hermes_cli/web_routers/mcp.py:439`：HTTP 目录按 profile 标注配置状态；安装可能先保存声明的环境变量，再执行安装，因此失败不等于毫无副作用。
- `apps/desktop/src/app/capabilities/connectors/data/join.ts`：重新授权使用 `connection_id` 精确定位账号，避免别名变更后操作其他账号。

以上路径均相对于本机原生 Hermes checkout `/Users/bin.chen/.hermes/hermes-agent`。

## 用户任务验收

| 任务与可观察结果 | 当前证据 |
| --- | --- |
| 默认只看到当前连接，点击右侧市场查看可连接目录 | 实际 `McpPanel` 页签测试通过；66 条目录为测试 fixture，用于验证计数、初显 6 条及继续展示，不是本报告的实机目录数量 |
| 切页签保留未提交凭据和原生授权流程，切 BOT 清空旧输入 | UI 测试通过；MCP OAuth 与托管授权均不因切页签重复启动，profile 切换仍隔离 |
| 添加后“管理配置”回到已连接并定位新配置，之后刷新不抢走用户焦点 | 组件集成测试通过；方向键/Home 移动页签焦点，激活与选中状态分离，tabpanel 关联正确 |
| 托管应用连接不可用时，仍能看到未配置的原生 MCP | 目录与托管状态独立；实际 `McpPanel` 组件测试通过 |
| 搜索名称、描述或 connector slug，已配置项不可再次添加 | 目录 UI 测试通过；配置状态不标成连接健康 |
| 打开表单只展示安装内容，不立即写入；仅显式提交才安装 | 服务/UI 测试通过；声明字段使用密码输入，取消后清空 |
| 已安装或用户/插件同名配置不能被目录添加覆盖 | 安装前重新读取目录和服务器清单；三类冲突测试通过 |
| 新读目录已改变字段时，不使用旧表单绕过声明限制 | 缺少必填值、额外键、声明改变均在 POST 前拒绝 |
| 后台安装未结束时不能报成功 | 等待原生 action；非零退出码失败；无退出码、超时或不完整回执记为结果未确认 |
| 结果未确认时不能因刷新仍显示未安装而连续重发 | 当前 profile 的面板内存锁定该条目；刷新、再次 submit、取消后重选均不能重复写入 |
| 原生 action 成功后，核对当前 BOT 确实已有配置 | 同步与后台路径均重读相同 profile 的目录和服务器；缺任一投影不报成功 |
| 安装后刷新配置，再按需要授权/测试 | 成功清凭据、刷新目录并通知已配置列表；OAuth 显示“还需授权”，不宣称外部服务已连通 |
| 空目录、搜索无匹配、加载失败、目录诊断可区分 | UI 测试通过；诊断仅提示条数，错误不回显原生日志或凭据 |
| 切 BOT 或卸载页面时，旧请求不能覆盖新状态 | profile key、AbortSignal 与回调围栏测试通过；旧凭据清除，迟到安装完成不触发新页面成功回调 |
| 托管目录读取与连接状态读取独立，状态未知时禁止依赖状态的修改 | list 失败但 catalog 成功仍可浏览；明确 unavailable 尊重原生 gate；无账号列表不读取账号 policy |

## 自动化证据

执行命令：

```sh
npx vitest run tests/connections-catalog-service.test.ts tests/connections-catalog-ui.test.tsx tests/connections-hosted.test.tsx tests/connections-mcp-ui.test.tsx tests/connections-mcp-service.test.ts --maxWorkers=2
```

2026-11-16 22:42:55 的页签改造后定向运行：**5 个文件、67 项全部通过**，见[页签测试日志](evidence/connections-catalog-tabs-targeted.log)。分别为：

- [目录服务测试](../../tests/connections-catalog-service.test.ts)：19 项，覆盖精确 profile、安装前后核对、后台结果、取消、超时和不自动重试。
- [目录 UI 测试](../../tests/connections-catalog-ui.test.tsx)：16 项，覆盖浏览、搜索、表单、秘密值、OAuth 后续入口、错误与迟到结果，以及实际宿主页签、焦点和跨页签状态保留。
- [托管连接测试](../../tests/connections-hosted.test.tsx)：14 项，含独立目录读取、精确账号重授权、已连接/市场两种展示与同一授权 operation 保留。
- [既有 MCP UI](../../tests/connections-mcp-ui.test.tsx) 11 项与[既有 MCP 服务](../../tests/connections-mcp-service.test.ts) 7 项回归通过。

测试过程发现取消结果被 `instanceof Error` 排除的跨 realm `DOMException` 包装成普通错误；生产服务已改为依据控制器信号保留 `AbortError`，最终取消回归通过。第一次定向失败未被解释为用户安装失败。

目录初版在 22:36:22 的 **5 文件 61 项通过**结果保留为[页签改造前历史日志](evidence/connections-catalog-before-tabs.log)，不能用于证明后续页签交互。键盘自动化检查方向键焦点与手动激活状态，jsdom 不生成原生按钮的 Enter/Space click，因此测试补发原生按钮点击事件；不以此宣称完整真实浏览器或读屏体验通过。

## 交付边界

这份审核确认实现与定向自动化，**不代替真实浏览器、原生安装、第三方 OAuth 或所有服务的连通验收**；这些由主代理另行记录。这里没有全量测试或正式发布通过的结论。

原生后台 action 名称与状态存储不按 profile 隔离。安装后读取当前 BOT 的配置可防止仅凭其他 BOT 的 action 回执报成功，但不是原生跨窗口事务或互斥锁。安装前两次读取也不是原子 CAS。结果未知的前端锁仅存在当前面板内存，刷新整个应用或卸载后不提供跨窗口幂等保证；应用不会自动重发安装。

离开页面/取消观察仅终止本客户端等待，不撤销已发生的原生安装和凭据写入。已配置、已启用、授权完成、连接测试成功是不同状态，界面与测试保持区分。
