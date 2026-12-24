---
_id: 01MA13XNAATDW130
---
# MCP 原生目录与连接管理 Tab 增量验收

日期：2026-11-16。范围为本次连接器补充，不替代第 8 轮历史验收。

## 实现与原生依据

- BOT → 连接管理采用并排的 **已连接 / 连接器市场** Tab，默认已连接。两个原生 MCP 子面板保留挂载；托管应用由同一实例按 Tab 投影，切换不取消授权或丢弃输入。市场中的管理入口返回已连接并定位目标。
- 目录来自 Hermes WebApp/Desktop 共用的 `GET /api/mcp/catalog?profile=…`，无需账号托管连接功能可用。搜索和逐批显示由前端处理，没有伪造服务条目。
- 添加使用 `POST /api/mcp/catalog/install`，字段仅来自原生 `required_env`，密钥不进入浏览器持久化。提交前重新检查目录和现有 MCP；已配置或同名插件条目不覆盖。
- 原生后台安装按 `action` 查询 `/api/actions/{action}/status?lines=1`。只有成功退出并确认当前 BOT 的目录和配置均存在目标，才宣告已配置。安装结果未知时锁住本次面板中的对应条目，不自动或直接再次提交。
- 原生安装不提供原子 CAS/幂等键，action 名称还可能跨 profile 共用；前端检查不构成跨客户端事务保证。原生安装可能先写凭据再失败，停止等待不撤销已经发生的写入。
- 托管应用目录与账号状态分开读取；明确的不可用 gate 仍遵从原生结果。重新授权按 `connection_id` 指向具体账号，不使用可能变化的别名。

## 真实接口与浏览器验收

1. 当前 default BOT 原生目录 HTTP 200，返回 **66 个 MCP**，原有配置仅 `notion`。目录页面可浏览未配置条目、搜索并打开原生配置表单。
2. 搜索 `microsoft`，选择无需账号的 `microsoft-learn`，点击 **添加到 BOT**；通过真实原生接口写入，并出现在已配置列表。
3. 点击该条目的 **测试连接**，真实返回成功及 **3 个工具**。没有执行这些工具，没有登录第三方账号；[结果记录](evidence/mcp-catalog/installed-and-tested.json)无页面警报。
4. 浏览器随后交还用户，用户明确选择“先完成代码，我自行处理浏览器”。停止自动化，没有绕过控制权限制。**临时 `microsoft-learn` 仍需用户在已连接中删除**；没有宣称清理完成。原有 `notion` 未被修改；[测试前清单摘要](evidence/mcp-catalog/baseline.json)仅存名称和哈希，不存凭据。
5. 用户要求 Tab 布局发生在上述实机流程之后。**最终 Tab 布局未做浏览器验收**，以组件交互测试和构建验证为准。[旧目录截图](evidence/mcp-catalog/catalog-desktop.png)只记录原生目录曾成功渲染，不能作为最终 Tab 或最终网格布局的视觉证据。

真实 OAuth、依赖安装型 MCP、后台超时和跨 profile 切换未做在线安装测试；对应协议及交互有自动化覆盖，不将测试替身结果称为真实授权通过。

## 自动测试

冻结本次代码后，`npm test -- --maxWorkers=1` 全量 **55 文件、612 项全部通过**。逐项解析 [最终 JSON](evidence/mcp-catalog/vitest-final.json)：success=true、failed=0、所有 testResults 均 passed，见 [完整日志](evidence/mcp-catalog/tests-final.log)。页签独立回归为 5 文件 67 项，见 [审核报告](mcp-catalog-review.md)。

`npm run build` 的 TypeScript 与 Vite 生产构建通过，见 [构建日志](evidence/mcp-catalog/build-final.log)。预览服务 5181 的 HTML、JS、CSS 与最新 dist 按 SHA-256 比较一致，见 [产物验证](evidence/mcp-catalog/preview-build.json)。这是静态产物一致性检查，没有恢复用户已接管的浏览器。单包体积警告仍存在，未将构建通过作为性能结论。

首次全量同时有构建和浏览器任务，55 文件 606 项中 16 项失败，主要为超时与异步节点未出现；保留 [原始日志](evidence/mcp-catalog/tests-before-tabs.log)和 [原始 JSON](evidence/mcp-catalog/vitest-before-tabs.json)。4 个受影响文件按单 worker 运行后，原有断言 **65 项全部通过**，未调整超时或降低断言，见 [定向复核](evidence/mcp-catalog/recheck.log)。后续增加了 Tab 实现和 6 项测试；最终 612 项通过才是本次交付的全量结果，不把两次运行差异全归因于资源争用。
