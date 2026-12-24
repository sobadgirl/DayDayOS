---
_id: 01MA13XNDV26Z0AR
---
# 第 1 轮工程与原生 API 审核

审核角色：Agency Agents 的 Code Reviewer、Software Architect、API Tester。角色来源位于 `tools/agency-agents/engineering/engineering-code-reviewer.md`、`engineering/engineering-software-architect.md`、`testing/testing-api-tester.md`。采用契约对照、状态边界检查、失败路径分析和可执行局部复现；不将角色文件里的通用性能数字当作本项目已经达成的指标。

审核范围：`hermes-lite/src`，对照本机 `~/.hermes/hermes-agent` 的 Desktop/WebApp 与 Gateway 原生源码。基线 79 项测试和构建通过由主审核流程执行；本报告不是登录后真实浏览器验收。未读取凭据，未改用户真实项目文件或真实群聊。

## 结论

当前代码分离了 URL 导航、会话内存状态和 Hermes 协议适配，并保持 project member 为唯一新增持久化关系；这两项边界正确。但首轮发现文件内容丢失风险、原生分页丢失和待交互请求缺口，不能仅凭现有测试宣布成品可用。

## 缺陷与修复要求

### ENG-01 / P0：截断文件预览可直接保存，导致真实文件尾部丢失

- 触发：打开超过 512 KiB、但未超过原生读取上限的文本文件，点击编辑，再保存。
- Lite 证据：`src/components/ProjectWorkspaceView.tsx:30`、`:40` 和 `ImmersiveWorkspaceView.tsx:35`、`:58` 只检查 `binary`；`truncated` 只是提示或被忽略。`src/app/App.tsx:265` 直接把预览草稿交给 `writeFile`。
- 原生证据：`hermes_cli/web_routers/files.py:126` 将预览限制为 `512 * 1024`；`:1068–1078` 返回前缀及 `truncated=true`；`:1082–1092` 的 write-text 明确是整体替换。Desktop `apps/desktop/src/app/chat/right-rail/preview-file.tsx:947` 要求 `!state.truncated` 才允许编辑。
- 修复：共享编辑器层同时禁止二进制和截断文本编辑；保存服务再次校验，避免 UI 漏网；提供明确只读说明。
- 验证：512 KiB+ 文件只能预览，点击/程序调用保存不会发写请求；普通完整文本正常保存。真实文件验证必须用专门测试文件。

### ENG-02 / P1：保存没有原生客户端的外部修改冲突检测

- 触发：Lite 打开文件后，Agent 或官方客户端修改同一文件；Lite 仍用旧草稿保存。
- Lite 证据：`src/app/App.tsx:265–269` 无重新读取/基线比较；`domain-api.ts:378` 直接 POST 全文。
- 原生证据：`hermes_cli/web_routers/files.py:1090` 明确“stale-on-disk detection is the client's job”；Desktop `preview-file.tsx:1059` 比较当前文本与编辑基线。
- 修复：保留读入基线，保存前重新读取并核对；发生冲突保留草稿，让用户选择重新载入或明确覆盖。不能悄悄覆盖外部更新。
- 验证：读取A→外部B→保存C时必须检测冲突；请求失败保留C；正常无冲突保存后重新读取确认。

### ENG-03 / P1：群聊只读取最早 200 个事件，长群聊永远看不到新消息

- 触发：原生群聊超过 200 个事件（成员/控制事件也占序号），继续在官方客户端或 Lite 发言。
- Lite 证据：`domain-api.ts:502–510` 每次请求 `groups.log {limit:200}`，不传 `since_seq`，丢弃 `cursor/has_more`。App 的三秒轮询仍然重读相同第一页。
- 原生证据：`gateway/hosted_rooms.py:1174–1209` 默认 `since_seq=0`，按 `seq ASC` 读取；`contracts/groups_bot_relay.py:329–346` 明确返回 `cursor/latest_seq/has_more`。
- 可执行复现：对真实 adapter 注入遵循上述契约的 201 条测试事件，实际只请求 1 页，返回 200 条，最后一条 `message 200`，遗漏 `message 201`。这属于契约复现，不是线上群聊体验。
- 修复：遍历游标、去重并检测非法/不前进游标；可进一步按 room 内存维护增量游标。不得复制成独立业务存储。
- 验证：多页、页字节限额（不足200但has_more=true）、空页/停滞游标、重复事件、跨owner房间隔离、最新消息可见。

### ENG-04 / P1：会话和群聊清单固定第一页，违背跨 profile 全部清单/搜索预期

- Lite 证据：`domain-api.ts:219–226` 固定 `/api/sessions limit=100 offset=0`；`listGroups:489–499` 固定100间房；UI 搜索只过滤这批内存数据。
- 原生证据：`hermes_cli/web_routers/sessions.py:182–241` 提供 `total/offset/limit`；Desktop `canonical-groups.ts:90–110` 遍历 `next_offset`。
- 影响：旧会话或第101个群聊无法通过列表和搜索找到；项目会话也受前100条过滤影响。
- 修复：消费原生分页，或提供真实后端加载更多/搜索。任何上限都应明确可见，不得显示为全部。
- 验证：每profile 101+ 会话、100+ 群聊、多profile同ID、固定/普通会话混合、后端分页失败的可恢复提示。

### ENG-05 / P1：原生审批/澄清没有可用入口

- Lite 证据：Gateway wrapper 只暴露 request/onEvent/onState；`useConversations.ts` 的 relevant 集合不处理审批/澄清，resume adapter 也未保留 `prompts/open_requests`。
- 原生证据：canonical snapshot 的 `contracts/canonical_sessions.py:155–163` 包含待交互 prompts/open_requests；`apps/shared/src/gateway-events.ts:23–40` 定义 approval/clarify；`tui_gateway/server.py:704–727` 在客户端无响应handler时撤回审批。
- 影响：需要用户批准或补充信息的真实工具任务无法在 Lite 完成，用户只看到回复中/后端撤回。
- 修复：使用原生 server request/response 和 canonical pending prompt 契约展示并回答；不得自动批准。暂不支持的请求必须可辨识并能引导用户到官方客户端处理。
- 验证：批准/拒绝/过期/取消/重连恢复；多个会话同时等候不得串请求；澄清输入和多选按原生值提交。

### ENG-06 / P1：项目会话没有使用已经封装的原生项目会话投影

- Lite 证据：`App.tsx:158–165` 从全局（实际前100条）会话列表本地匹配 owner/id/cwd；`domain-api.ts:437` 的 `projects.project_sessions` 包装从未被调用。
- 影响：旧项目会话与原生分支/worktree归属可能不同；明明有历史却显示项目无会话。
- 修复：项目详情使用 `projects.project_sessions` 的原生投影及计数，保留 profile 归属。路径不应由另一套前端规则重新判定业务归属。
- 验证：多个项目嵌套目录、不同folder、worktree、超过100个全局会话、不同profile同项目ID，和官方投影一致。

### ENG-07 / P2：退出登录没有检查服务端是否真正成功

- Lite 证据：`src/services/auth.ts:59–60` await fetch但不检查status；App随后清空前端并显示登录页。
- 触发：logout返回403/500，cookie仍然有效，用户刷新即重新进入。
- 修复：非2xx抛出明确错误，保留当前登录状态并允许重试。不得把前端清空误报为已退出。
- 验证：200成功、403/500拒绝、网络失败和重试。

### ENG-08 / P2：发送回执被丢弃，队列/终态信息无法传给会话层

- Lite 证据：`domain-api.ts:325–327` 的 submit 返回void。Controller统一设running=true，无法读取原生 `voice_stopped`、canonical `queued/terminal/outcome/execution_generation`。
- 原生证据：`contracts/prompt_voice.py:59–80` 和 `contracts/canonical.py:29–39`。
- 修复：适配层返回类型化回执，交给会话层区分排队、执行和已终结。停止仍以原生执行代次为界，不要为规避stale-generation去无条件停止更新的一轮。
- 验证：legacy streaming、canonical queued/started/terminal、无generation旧端、voice_stopped、晚返回的旧回执不覆盖新一轮。

## 已验证的良好边界

- 路由使用 profile + session/room ID，异步结果不直接选择当前页面。
- 会话缓存仅在内存中；原生对象没有另建 localStorage 数据副本。
- project member 单独存储；审核期间主 Agent 已增强损坏JSON/无效成员校验及持久化失败处理，应按修改后的代码重新测试。
- 文件写接口使用 `{path, content}`，与原生 write-text 契约一致；需要补的是防截断和冲突控制。
- 停止通过真实 `session.interrupt`，没有把ACK直接等同于执行结束。

## 测试证据与空白

- 已完成：原生源码逐项对照，groupLog 201事件契约复现；基线测试/构建由主流程记录。
- 未完成：真实登录浏览器、真实流式多端同步、真实文件写回、真实审批/澄清。
- 现有 tests 主要覆盖路由、受控组件和会话controller；缺少 domain-api 分页/认证/项目归属/文件保护契约测试。
- 下一步：先修P0及P1；添加真实契约形状的adapter测试；用专用测试session/group/file补浏览器及API端到端证据，再进行第2轮复核。

## 本轮工程修复结果

适配层修复已完成，以上行号记录的是审核时的触发证据，不代表修复后仍存在。

| 编号 | 当前适配层结果 | 回归证据 |
| --- | --- | --- |
| ENG-03 | 按 `since_seq/cursor/has_more` 读取群日志，按 event ID 去重；跟随字节限额导致的短页；检测停滞游标；以首个 `latest_seq` 作为快照结束边界避免活跃群无限读取 | 201事件、短页、控制事件、快照边界、无效游标测试 |
| ENG-04 | 会话逐页读取并去重置顶回填；群列表消费 `next_offset`；401/403/500不再被RPC fallback掩盖 | 201会话+额外置顶项、每页offset=100增长、群分页、错误状态测试 |
| ENG-05 | `SessionRuntimeStatus.pendingPrompts` 保留实际 snapshot 顶层 `prompts`，包括 prompt ID 和 execution generation | resume/status都保留原生请求结构；UI及服务端请求处理由主流程继续 |
| ENG-07 | 非成功HTTP退出返回 `HermesAuthError`，不再假报退出成功 | 500退出、204退出、认证401与503区分 |
| ENG-08 | submit返回类型化回执，保留status/admissionId/outcome/executionGeneration/voiceStopped/userRowId | canonical queued和legacy voice-stop回执；会话层消费由主流程继续 |

原生源码复核发现额外约束：`gateway/session_controls.py:571–573` 将 canonical `session.list` 的 limit 限制为1–200，且没有offset。兼容回退因此只请求200；如果触达上限，明确提示需要 WebApp 完整列表接口，不能请求非法limit，也不能静默当作全部。本机正常路径使用支持分页的原生REST接口。停止功能原有的generation fence保留：已有代次直接发送，只有没有代次时才读snapshot，避免无条件刷新后误停新一轮。

新增 `tests/domain-api.test.ts`、`tests/auth.test.ts` 共25项测试全部通过；`npm run typecheck` 通过（2026-11-16 本轮修复后运行）。测试全部使用明确的隔离fixture，只检验真实adapter契约，不向真实Hermes发送消息、改文件或退出用户登录。ENG-01/02由文件编辑审核角色修复，ENG-05/06/08的界面/会话层整合由主流程负责，不能把本节当成这些跨层事项已完成的E2E证据。
