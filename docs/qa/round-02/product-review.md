---
_id: 01MA13XNDHKR8SDK
---
# 第 2 轮独立产品复核

角色方法：延续 Agency Agents 的 Product Manager、UX Researcher、Persona Walkthrough 与 Technical Writer，采用用户任务链、状态转换和失败恢复走查。此次为只读源码复核；没有启动真实浏览器、没有发送真实消息或编辑真实文件。

证据范围：最新 `App.tsx`、路由、conversation/file/project hooks、相关界面，以及根流程归档的 20 测试文件/198 用例和构建通过结果。自动化通过只说明已覆盖用例；本次另发现两个尚需回归的边界，不能用总通过数否定它们。

## 核心任务链复核

| 任务 | 当前接线判断 | 证据边界 |
| --- | --- | --- |
| 登录→读取BOT | 原生认证与Gateway连接分开，401/403和503区分；混合provider和重试入口存在 | 真实账号/外部provider/过期跳转待浏览器验证 |
| BOT→资料→去聊天 | 先资料，再进入已筛选清单；不自动创建/恢复会话 | App集成测试支持；未实际观察用户理解 |
| 新建→首次发送失败→重试 | 创建后草稿迁到stored session；失败留文、后续发送沿用已创建session | 常规路径有新集成测试；创建期间再次编辑另一URL下同一新草稿有R2-P02 |
| 切换会话与继续工作 | profile+session隔离，列表常驻，内存草稿按身份区分 | 测试支持；视觉宽度/读屏未验收 |
| 项目→原生会话→owner/member→资料 | 原生project_sessions作为归属真源；owner/member入口与App路由已接 | hook/App覆盖原生lanes与worktree；真实大项目和服务上限待验证 |
| 项目/全局文件→编辑→切文件/目录/导航 | 共享编辑器、快照保存、冲突比较、dirty路由保护已连通 | hook/组件/App 3文件25项通过；认证失效卸载另见R2-P01 |
| 项目→关联看板→切板/刷新 | boardSlug指向原生唯一看板；详情loading/error/empty已区分，失败仍可切其他板 | 源码核对完成，最终看板回归见根流程结果；真实绑定待验证 |

## 新发现

### R2-P01 / P1：重连遇认证失效会绕过文件离开保护

- **触发条件**：在项目或全局文件中编辑未保存内容；Gateway断开；用户点击“重新连接”；获取ticket或连接过程明确返回401/403。
- **源码证据**：`App.tsx` 的 `loadGatewayData` 认证错误分支直接 `setAuthenticated(false)`、`setReady(false)`；页面顶部 `if (!authenticated...) return <LoginView...>` 随即替换工作区。`FileEditorSession` 的draft只在组件state中，卸载会丢失。这个转换既不是 `navigate`，也不是 `handleLogout`，因此不会执行已有的dirty确认。
- **用户影响**：用户只是尝试恢复连接，未决定放弃文件修改，草稿却静默消失。现有浏览器beforeunload也不会拦截React内部卸载。
- **修复要求**：在认证失效导致编辑器卸载前保留可恢复的临时文件草稿，或先提供保留/放弃的明确处理入口。仍应阻止未认证的后端操作，不把旧UI的存在当成仍然登录。实现方式由根层选择，不要求新增业务持久化。
- **回归**：编辑A→断线→重连401，原草稿保持可复制/恢复；取消放弃不会丢；明确放弃才退出；重新登录相同上下文可继续；503不触发误退出。验证必须包含真实App挂载，不能只测auth函数返回值。
- **状态**：已报告根代理，修复/回归结果待后续补记。

### R2-P02 / P1：创建期间再次编辑的新草稿可能被旧发送清除

- **具体路径**：从“全部BOT”新建default会话（URL不带profile筛选），写A并发送；延迟 `session.create`。经default BOT资料→去聊天→新建，进入同一profile的新会话但URL带 `?profile=default`；输入新草稿B。创建A返回后，旧请求仍发送A，但B被迁走并可能在A发送成功后清除。
- **源码证据**：App的 `creating` 使用完整URL作为加载锁；两个URL不同，所以后来页面可以编辑。`sendMessage` 在 `await conversations.create(...)` 之后调用 `moveNewConversationDraft(profile, created.id)`；该函数此时读取共享entries中的当前source，而不是发送前捕获的entry/revision。因此会把新B当成原A迁移；`confirmFirstSend()` 随旧A发送成功清掉它。
- **用户影响**：未提交的新文字B被旧请求清除。按profile/session隔离并不能避免“同一个新会话草稿先后版本”的竞态。
- **修复要求**：create前捕获原提交草稿及版本；create返回后只有source仍是该版本才迁移。若source已更新，就将原提交A放入新stored session用于失败恢复，同时保留source B。不要用完整URL等价代替草稿身份与版本校验。
- **回归**：用可控promise延迟create，重现上述URL切换并改成B；无论A发送成功或失败，新draft B均保留；stored session里的失败草稿为A；不能把B发送到A，也不能清除后续登录的新草稿。
- **状态**：已报告根代理，修复/回归结果待后续补记。

## 未新增为阻塞的事项

没有把缺少会话删除、BOT配置编辑、项目创建、群成员管理或看板任务编辑升级为新需求。它们已在功能清单明确为未提供。未提出“再造项目后端”“本地群聊存储”或多对多project-board关系。

文件保存前重读并非原子CAS，真实并发写窗口仍需如实记录；原生项目请求上限与长群性能也需要真实环境测量。这些不等于本次已经观察到新的数据损坏或性能故障。

## 结论与下一步

在本次读取的源码检查点发现 **2个新的P1草稿丢失路径**，未发现新的P0。其他指定正常入口的身份和导航接线有源码与现有自动化支持。应修复并增加对应App级回归后，再更新 [可追踪问题表](../ISSUES.md)。真实浏览器、真实后端、双端群聊与文件写入仍未因此获得通过结论。


## 第3轮修复复核补记

保留上面的发现时状态，最终跟踪以本节及ISSUES为准。R2-P01已修：App使用当前dirty ref，在认证过期时保留编辑器和草稿；提示用户复制保留后显式取消编辑，再重连进入登录。`App.lifecycle.test.tsx`确认401后原文字仍在、无写请求，取消后才进入登录页。不是自动持久化或跨登录恢复文件草稿。

R2-P02已修：`captureNewConversationDraft(profile, submittedText)`在默认cwd/创建等待前捕获源revision与提交文本。create返回后只有原revision仍在才移除源；后改B保留，stored session暂存原A。草稿回归覆盖延迟create后新B不被旧A成功清除。

第3轮定向5文件38项通过；全量21文件205项通过，TypeScript + Vite构建通过。证据见[定向日志](../evidence/round-03-targeted.log)、[全量日志](../evidence/round-03-tests.log)。上述两个发现已具备源码修复与自动回归证据；真实浏览器和Hermes端到端仍未执行。
