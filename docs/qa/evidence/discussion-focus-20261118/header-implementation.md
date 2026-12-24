---
_id: 01MA13XNSYQCNHT9
---
# 讨论优先：标题与上下文实现交接

2026-11-18。UX Agent 执行 STATIC 与 AUTO；本文件不代表本轮 BROWSER、实体 Mac 或完整 AT 已通过。最终页面验收由 root 统一执行。

## 实现

- 新共享 [DiscussionHeader](../../../../src/components/DiscussionHeader.tsx) 与 [局部样式](../../../../src/components/discussion-header.css) 组织标题、身份/直接操作、上下文摘要。容器至少640px时合并为两行，小聊天栏保标题完整换行；没有缩小标题字号。保留现有外层返回和面板管理。
- [ChatView](../../../../src/components/ChatView.tsx) 保留 BOT、运行状态、直接新建、原会话操作；新增真实 `session.archived` 标识。项目标题选择器及 BOT/项目/文件回调继续使用原入口。完整 cwd、原生开始时间/计数和标题重新生成进入“会话详情”。完整 cwd 是可选文本，选择路径不会导航；“查看文件”仍直接可用。
- `workspaceOwner?: { kind: 'project' | 'files'; profile: string | null; label?: string }` 由 root 使用现有原生项目/文件 owner 接线，不从聊天 BOT 猜测。明确异主或 owner 未知时，context 内有独立可换行提示，不放在可能省略的目录摘要中；已知相同不重复。详情分列“对话 BOT”与“项目所属 BOT/文件所属 BOT”。目录短名在摘要中优先，完整项目名和 cwd 在详情核对。没有新授权、导航或持久关系。
- 详情始终挂载，开闭只改变 `hidden`，Escape/收起回到触发按钮并使用 `preventScroll`。详情按 profile + stored ID / 新草稿 scope 隔离；同一 stored 会话迟到的 runtime 补齐不关闭详情。没有主动滚动正文、重建输入或发出原生请求。
- `sessionActions` 位于常驻 header，与详情独立，原 dirty、未知回执、确认和事务作用域不改。[SessionTitleAction](../../../../src/features/session-title/SessionTitleAction.tsx) 仅新增 UI 状态回调：生成中、失败与更新反馈位于详情外。失败后“查看标题操作”只展开；显式点击原生成按钮才重试原 attempt。反馈按 profile + stored + runtime 隔离，不复制 service 协议。
- [GroupChatView](../../../../src/components/GroupChatView.tsx) 显示原生 owner scope、BOT 数及真实发送状态。`ownerLabel` 仅为 App 对准确 profile 的显示名映射；缺少 owner 时显示未知。群聊详情列真实成员与更新时间，不加入单聊管理或虚构 cwd。时间单位由 root 另行核对原生契约。
- 原 `focused` 单聊模式保留既有精简入口契约；生产普通、项目、沉浸调用使用新的标题布局。没有改变消息、输入、原生身份、管理 service 或 WorkspacePanels。

## 验证及保留失败

首次定向：[header-first.log](header-first.log)、[JSON](header-first.json)，9文件137项，136通过、1失败。新滚动测试设置了尺寸后发出 wheel，却没有模拟其默认滚动；阅读 hook 首次尺寸核对按原 follow 到底，jsdom 不会自行执行 wheel 默认动作。按现有群聊测试的真实顺序补上 wheel 后的 scrollTop 与 scroll 事件，不修改阅读实现、不降低位置断言。

归属补齐前定向保存为[header-before-owner.log](header-before-owner.log)、[JSON](header-before-owner.json)，9文件137/137通过，对应[类型检查](header-typecheck-before-owner.log)和[源码摘要](header-source-before-owner.json)单独保留。

归属补齐后最终同范围定向：[header-final.log](header-final.log)、[JSON](header-final.json)，**9文件141/141通过**。[首次类型检查](header-typecheck-first.log)及[最终类型检查](header-typecheck-final.log)均通过。当前[源码摘要](header-source.json)记录时间与最终文件 SHA。

新增7项 [discussion-header.test.tsx](../../../../tests/discussion-header.test.tsx)覆盖完整地点一次核对、直接文件入口、开闭保稿/选区、Escape焦点、上翻后继续流式不跟底、管理状态保持、取消新建保稿、runtime hydration、A→B→A草稿 scope、未知上下文及群owner未知边界。[标题 UI](../../../../tests/session-title-ui.test.tsx)新增4项，覆盖收起期间异步失败仍可见、重开不重发、原 attempt 重试及 profile/stored/runtime 三种切换的迟到失败隔离。

随后新增4项归属用例，使 discussion-header 共11项：项目/文件 owner B 与聊天 BOT A 的差异提示及一次详情核对、选区/草稿保留且不导航、不发送；同 profile 不按显示名误判异主；未知 owner 不沿用缓存名字或聊天 BOT。root 另在既有 App.navigation 两条跨 owner 项目/目录沉浸旅程补上真实父接线与保稿核对断言，包含于上述141项。

[ChatView 原有测试](../../../../tests/ChatView.test.tsx)与[App 导航测试](../../../../tests/App.navigation.test.tsx)适配显式打开详情和静态完整路径；原对象、dirty/导航、身份、归档、管理、路径与发送断言保留。定向同时执行 GroupChatView、session-title-service、App.session-management、page-layout、task-continuity-scroll。

## 待集中页面核验

重点看1280双栏约394px聊天栏、1024较宽单面板、390及嵌入式聊天：标题/BOT/地点摘要是否清楚，真实讨论和输入能否直接继续，管理/新建是否可发现，展开一次能否核实完整路径，关闭后是否留在原阅读附近。宽单面板不能因固定三行增加高度。长标题、管理未知回执、生成错误和群 owner 必须另看真实排布。

手机动作不能笼统称为40px：[首批页面量测](same-task-layout.json)的390样例中，BOT/会话操作/会话详情为40px，但新建会话为32px、查看文件为30px。通用移动规则未覆盖所有更具体的控件样式；本轮不把它改写为全头部或全应用触控合规，也不因这项尺寸差异单独重开已冻结实现。触控操作一致性留作后续问题。像素高度是辅助指标，截图不证明真人理解或完整辅助技术通过。
