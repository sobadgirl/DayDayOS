---
_id: 01MA13XNCQ75G61Y
---
# 第 3 轮：测试证据与跨模块风险复核

日期：2026-11-16。开始时只读审计；复现缺陷后，按根代理后续授权仅修复请求卡片的 generation key 与新会话草稿捕获模块。群聊发送状态、App 生命周期修复由根代理完成。没有进行真实浏览器操作。

## 归档证据核对

| 归档 | 文件数 / 用例 | 结果 | 证据解释 |
| --- | ---: | --- | --- |
| 第 2 轮 Vitest JSON | 20 / 198 | 198 passed，0 failed，0 pending | `testResults` 长度 20，各文件 assertionResults 总和 198，与文本日志一致 |
| 第 2 轮生产构建 | — | 通过 | TypeScript + Vite 完成；不是生产部署或真实 API 通过 |
| 第 3 轮定向回归 | 5 / 38 | 全部通过 | 请求卡片、草稿、群聊 App 接线与生命周期等变化 |
| 第 3 轮最终 JSON | 21 / 205 | 205 passed，0 failed，0 pending | 本报告收尾时独立读取 JSON，确认新回归包含在最终运行中 |
| 第 3 轮生产构建 | — | 通过 | `round-03-build.log` 记录 TypeScript + Vite 成功 |

证据文件：[第 2 轮 JSON](../evidence/round-02-vitest.json)、[第 2 轮日志](../evidence/round-02-tests.log)、[第 3 轮定向日志](../evidence/round-03-targeted.log)、[第 3 轮 JSON](../evidence/round-03-vitest.json)、[第 3 轮构建](../evidence/round-03-build.log)。JSON 中 `numTotalTestSuites=44` 是 Vitest 的 suite 统计，不是 44 个测试文件；不能与 `testResults.length=20` 混用。

第 2 轮 JSON SHA-256：`8e14565267a3297afdd07d2559b25c7a0d6f95c1d3811ad2c10b94fdf57ada11`。这一历史快照没有被第三轮的结果替换。

### 第 2 轮覆盖清单

| 测试文件 | 用例数 | 测试文件 | 用例数 |
| --- | ---: | --- | ---: |
| App.navigation | 10 | BotsView | 1 |
| ChatView | 5 | GroupChatView | 2 |
| HomeView | 2 | LoginView | 5 |
| PendingRequestsPanel | 3 | SessionsView | 12 |
| Sidebar | 1 | auth | 4 |
| conversation-drafts | 16 | conversations | 20 |
| domain-api | 22 | file-workspace-state | 6 |
| file-workspace | 11 | gateway-client | 10 |
| pending-requests | 15 | project-members | 4 |
| routes | 36 | useHashRoute | 13 |

第三轮变化：App.navigation 10→12，PendingRequestsPanel 3→4，conversation-drafts 16→18，新增 App.lifecycle 2；合计增加 7，得到 205。不是通过增加无意义断言凑数，而是围绕已经复现的状态边界补回归。

## 本轮复现的代码缺陷与修复

| ID / 严重度 | 复现证据 | 原因 | 修复与复测 |
| --- | --- | --- | --- |
| R3-QA-01 / P1 | canonical 澄清 generation 3 勾选“生产”；同 profile/session/prompt ID 的 generation 4 到达后，旧勾选仍在且提交可用。新增组件用例实际失败：expected checked=false，实际 true | Controller 的逻辑 key 保持不变；UI RequestCard key 没有 generation，React 复用了旧表单 state | RequestCard key 改 JSON 元组 `[item.key, item.generation]`。同代重放仍保留输入，新代重建表单。新增用例转绿；最终 JSON 包含 |
| R3-QA-02 / P1 | 群聊发送未完成→切另一群→切回，发送按钮恢复可用；新增 App 用例实际失败：expected disabled=true，实际 false | sending 只存 GroupChatView，本地组件卸载即消失；原生调用尚未完成，草稿仍在 | 根代理按 owner+room 外置发送锁/状态并传 sending；跨群切换不会释放同群锁。最终 App 12 项全通过 |
| R3-QA-03 / P2 | 群消息发送失败后，右侧报错而左侧群行仍“可继续”；新增 App 用例实际失败 | App runtimeStates 只包含单聊 thread，未填充 `group:` 键；单独 SessionsView 测试提供该键并不能证明接线正确 | 根代理将群发送/读取错误和 sending 接入精确的 group 行；另一 owner 同 room ID 不被污染。新增用例转绿 |
| R3-QA-04 / P1（产品角色发现，本角色修复） | 创建 session 等待期间，在同 BOT 的 new 页面写入 B；旧发送 A 完成后可能迁移/清除 B | 创建完成才读取 new 草稿，未捕获最初提交的版本 | `captureNewConversationDraft(profile, submittedText)` 在任何 await 前保存 revision/generation；created 后只移除未变 source，并将原提交 A 暂存到目标。新增 A/B 与退出间隔用例转绿；App 已接入 |

没有把曾失败的断言改成“预期失败”来维持绿灯；缺陷修复后这些普通回归用例实际通过。最初 198 项通过无法发现上述问题，说明该数字是已有断言通过的证据，不是全部用户路径无缺陷的证明。

## 待确认请求与会话状态复核

- Controller 已覆盖原生 request、canonical prompt、取消、settled 早于旧恢复、live prompt 晚于快照、相同 session ID 不同 profile、旧 generation 事件、发送中重复快照和旧响应晚到。UI 原来缺少“同 key 新 generation 重建表单”的对应边界，现已补齐。
- 澄清多选使用原生 JSON 数组字符串；自由输入与选择分离；其它原生客户端锁定的答案保持不可编辑。已有 Panel 测试证明这些组件行为；真实工具请求与官方客户端并发仍待 LIVE。
- App “待确认”优先于 queued/running，符合提示需要用户行动的意图。单独 badge 测试不能覆盖所有真实 pending→settled→运行转换；这部分留在 PROMPT-10，而不是假定完整通过。
- 群聊现在展示正在发送及失败。没有原生群回复运行状态的可靠来源时，不应推断“机器人正在回复”。本轮修复没有制造该状态。
- 原生请求过期、连接失效、另一个客户端操作和浏览器可访问性仍需要真实流程；全部保持待验证。

## 文件取消/保存与 App 脏保护复核

本轮检查了 FileEditor、useFileWorkspace、App guard、useHashRoute 及对应测试，未在现有范围内复现新的文件写错目标缺陷。

- 编辑基线独立于后来读取的 file.text；保存快照使用 baseline，后台更新后仍比较真正的编辑起点。取消编辑采用最新 file.text。这修复了上一轮发现的旧预览/错误比较基线问题。
- 截断/二进制在组件与保存 hook 两层拒绝；保存按钮和同步 ref 防重复；错误保留草稿；迟到写结果不应用到另一 profile/文件。
- App 对关闭文件、目录切换、全局导航的拒绝保护已有集成测试；useHashRoute 对 Back/直接 hash 的拒绝有用例。实际浏览器 beforeunload 对话框、确认离开、沉浸进入退出和软键盘行为尚未验证。
- App.lifecycle 新增身份过期期间保留脏文件、旧工作目录请求在退出/新登录后不能继续创建或发送。最终 JSON 包含 2 项通过。
- 原生 write-text 没有原子 compare-and-swap，前置重读与写入间仍有并发窗口；文档已明确这一限制，不能用测试声称彻底消除并发覆盖。
- 取消编辑采纳最新文件内容目前主要有源码证据，独立断言仍可在未来出现相关改动时补充；没有为了统计数量新增与实现镜像的测试。

## 文档一致性核对与修正建议

1. **整体证据边界正确。** FEATURES 的“已实现”定义为代码接入，另列 LIVE/BROWSER 空白；ISSUES 的“已修且已测”也明确不等于真实端到端。没有发现用 198 项测试宣称视觉、真实群聊双向同步或正式部署已通过。
2. **ISSUES 的“最新文件主流程”小计已过时。** 审计时仍写 App.navigation 8、三文件共 25；第 2 轮 JSON 实际为 App.navigation 10、合计 27；第 3 轮该文件为 12。建议改为明确日期/轮次的历史结果或链接统一 RESULTS，避免称为“最新”。
3. **测试 ID 与功能 ID 存在同号不同义。** 例如 FEATURES 的 CHAT-07 表示滚动，TEST-PLAN 的 CHAT-07 表示草稿；两个文档各自一致，但跨文档追踪容易误读。本轮在 TEST-PLAN 明确采用 `TEST:CHAT-07` / `FEATURE:CHAT-07` 区分；建议 FEATURES 也注明编号命名空间。
4. **TEST-PLAN 已更新到当前产品形态。** 原 A11Y-02“文件模态焦点陷阱”改为页内编辑区的名称、Tab、关闭后可达性与无隐藏焦点；保留 79 项历史基线，并新增 198/205 的归档引用。
5. **补入 10 项 PROMPT 用例。** 覆盖显式响应、精确 profile/generation、澄清编码、取消、发送中重放、过时快照、未知 owner、跨代 UI、锁定回答和退出生命周期。未验证的真实路径不被 AUTO 结果覆盖。
6. **I-07/I-16/I-22 仍可保留“待主流程验证”。** 自动化证据已经增加，仍没有真实 Hermes 请求/队列/官方客户端体验；应更新实现证据，不应直接将主流程验收改为完成。

本角色未修改统一 RESULTS 文件。最终全量结果、环境与人工待验矩阵由根代理统一维护。

## 当前验收结论

本轮识别并修复了可复现的实际状态问题，21 文件 205 项与构建通过已有独立可读证据。代码冻结后没有再扩大功能范围。

真实浏览器、视觉、键盘/读屏、原生模型发送、官方客户端同步和专用真实文件写入全部保持 pending。用户已明确稍后接入浏览器，因此不重复询问、不绕过，也不以静态检查代替实际体验。
