---
_id: 01MA13XNK8PYM5D0
---
# 会话上下文读取与展示派生：模块交接

状态：本模块源码与定向检查已完成；整轮 App/ChatView 接线、全量、构建与 BROWSER 由根 Agent 集中确认。这里不提前宣布整轮验收通过。

## 文件责任与接口

- `src/app/hooks/useSessionContext.ts`：保留原 session/cwd/project/error/重试/标题与归档更新接口，增加 `phase`、`projectPhase`。
- `src/features/session-context/presentation.ts`：导出 `ContextReadPhase`、`SessionContextPresentationInput`、`SessionContextPresentation` 与纯函数 `deriveSessionContextPresentation`。
- `tests/session-context.test.tsx`：原 9 项加 7 项读取生命周期行为；保留原断言。
- `tests/session-context-presentation.test.ts`：26 项纯展示行为。

读取阶段为 idle/pending/ready/error/offline/disabled。pending 只描述当前读取；同 key 已有值时保留值，旧 `loading`/`projectLoading` 只在 pending 且没有已有值时为 true。失败保留同身份的 session/project（包括已确认 null）；首次项目失败没有成功值，返回 undefined 与 error，而不是伪装成成功 null。

断线和禁用取消当前读取，晚回执不能更新新身份。标题保存或归档会取消摘要读取，pending 结束为 idle；已提交字段和原 cwd 保留，不把保存标题冒称目录重新核实成功。原请求次数与触发依赖保持，不新增 fetch、轮询或持久化。

## 纯展示规则

`directory.path` 只来自已有 `effectiveCwd`，从不选新目录。摘要、runtime、列表仅作为既有上下文证据；新摘要与实际路径不一致时保留实际路径并提示待核实。明确 null、缺字段、首次读取、失败、缓存和断线分别呈现。runtime 有可用路径、仅摘要失败时不暗示 runtime 路径已经失效。

普通新草稿使用发送时默认策略；固定草稿显示固定操作路径。项目/目录工作区路径尚未读到或不可用时，使用 `workspace-pending`/`workspace-unavailable`，不回退成“使用 BOT 默认目录”。`canOpenFiles` 只表示存在可展示的既有路径，不授权访问、不替代连接状态。

项目展示分开接收现有 `displayedProject`（workspace/index）与原生目录归属 lookup。已有项目/owner 不会因另一聊天 BOT 的 lookup pending、失败或 null 被擦掉；必要时说明目录关联与当前项目不同。纯函数不改变 App 的 chatProject、send/files/reference cwd 选择。

## 原始失败与修正

1. [hook 修前日志](context-hook-first.log) / [JSON](context-hook-first.json)：16 项中原 9 通过、新 7 失败。新行为包括真实阶段、缓存项目保值、断线/禁用终态、标题/归档取消、首次读取取消和身份迟到隔离。
2. [hook 修后定向](context-hook-targeted.log) / [JSON](context-hook-targeted.json)：16/16。
3. [展示初轮日志](context-presentation-first.log) / [JSON](context-presentation-first.json)：3 文件 46/47。唯一失败是测试使用对象部分匹配要求显式存在 `note:undefined`，而没有备注时输出省略 note。改成检查可观察的 `.note` 为 undefined；没有为此修改生产逻辑。
4. [组合初轮日志](context-integration-first.log) / [JSON](context-integration-first.json)：4 文件 85/86。原项目重试测试等 error 被清空就认定完成；新增真实 pending 会在请求开始清错。改等 `projectPhase==='ready'`，仍检查 error 清除、project 为 null、loading 为 false；没有延长 timeout、重复点击或删除业务断言。

## 当前验证

[最终定向日志](context-targeted.log) / [逐断言 JSON](context-targeted.json)：4 文件 **86/86**，分别为 presentation 26、hook 16、原生上下文适配 10、会话控制器 34。[类型检查](context-typecheck.log)：`npm run typecheck` exit 0。

只运行上述相关检查，没有运行全量或浏览器。源码不含 mock、请求替代或第二套业务记录；测试替身仅用于隔离时序。真实初载/错误/恢复的可读性、整轮集成与最终版本一致性仍由后续集中验收决定。
