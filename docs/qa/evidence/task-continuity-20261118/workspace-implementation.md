---
_id: 01MA13XNHYETDC0E
---
# MR-01 面板任务连续性交接

2026-11-18。面板实现与测试已冻结；本文件是 AUTO／STATIC 交接，不是浏览器验收或真人效果报告。

## 最终行为与边界

- 可见工作面中的主指针操作、非单独修饰键的键盘操作、Tab 松开后的新目标、普通滚轮与触摸开始记录临时任务。悬停、程序 focus、程序 scroll、Ctrl+wheel 缩放不算任务。宽屏实际展示和项目 URL 不因此改变；进入 compact 才选最近任务。
- 明确 `show()`、已提交目录/文件目标优先。临时记录在导航 key 变化时实际清除，A→B→A 不复活旧候选。Project 受控状态没有每次滚轮写路由。嵌套工作区分别记录外层 conversation 与内层 chat/editor。
- 显式 `collapsed=true` 不被缩窄自动打开。可见自动折叠目录被实际使用后，本挂载内临时保持展开，跨1440默认断点仍可继续搜索；后来操作聊天不让目录反复回折。显式 toggle 按有效折叠状态取反，自动默认没有写入业务或路由记录。
- 隐藏面板保留 DOM；焦点落入隐藏区时移到可见面板或折叠栏，并使用 `preventScroll`。项目自定义目录、文件、详情与聊天也接入同一规则，宽屏聊天互动不会把打开的项目详情换回文件。
- `selectedFilePath?: string | null` 区分旧调用未提供字段与路由明确没有文件；明确 null 不被旧文件内容或错误覆盖。Conversation/Immersive 的 `routePath?: string | null` 使用已提交导航目标，迟到目录列表不能冒充新导航。Conversation 进入目录后选择 files，单独关闭文件后选择 chat；Immersive 目录导航/文件关闭选择 tree，初始没有操作仍保留旧默认。
- App 的导航回执为同步 boolean；相关 Props 明确允许 `void | boolean` 以兼容旧调用，但只有 `true` 被解释为已接受导航。同目录来源仅在接受后记录、路由字段变化后消费；取消不会留下待执行来源，关闭动作会清来源。Immersive 会话选择、新建和项目会话选择成功后明确 `show('chat')`。
- 工作区任务按 owner/project 或文件工作区及目录/文件目标隔离，不把迟到的 BOT/session 摘要或首次生成持久会话 ID 当成新工作区。消息、草稿与阅读状态仍由 ChatView 的原生身份边界负责。DirectoryHistory 位于 header，因此单独记录其真实操作；折叠按钮没有被纳入该区域。选择当前项不触发 Select 的 `onChange`，但真实 header 操作仍会让 compact 选择聊天。
- 不新增持久化，不承诺跨 remount/普通与沉浸模式的任务记忆。本轮没有在此子任务中运行浏览器。

## 文件责任

生产：`WorkspacePanels.tsx`、`ConversationWorkspace.tsx`、`ProjectWorkspaceView.tsx`、`ImmersiveWorkspaceView.tsx`、`FilesView.tsx`、`SessionsView.tsx`、`BoardsView.tsx`。`ChatView.tsx`仅授权修改 `ProjectChatHistory.onSelect`、`onSessionChange`、`onNewSession` 三处回执类型，未修改 quality 所有的阅读逻辑。App 的 selectedFilePath/routePath 接线由 root 完成。

测试：新增 `tests/workspace-continuity.test.tsx`，22项任务行为；`tests/ConversationWorkspace.test.tsx`仅修 ResizeObserver 替身，按实际 observe 的元素派发，保留原断言。

## 结果与保留的过程证据

最终：[5文件64/64](workspace-final.json)，[原始日志](workspace-final.log)，[typecheck通过](workspace-typecheck.log)。覆盖目录默认断点、显式收起、任务优先级、焦点、嵌套、受控路由不写、A→B→A、导航取消与晚到数据、聊天摘要与持久 ID、同项 header 操作。测试数量不等于完整场景覆盖率，尺寸与真实滚动效果由后续浏览器证据单列。

| 过程 | 原因与处置 |
| --- | --- |
| [初始28项终端归档](workspace-initial-terminal.log) | 非重定向原始日志，明确保留来源；早于自动目录继续展开与新阅读 ResizeObserver。 |
| [56/57](workspace-first.json) / [日志](workspace-first.log) | 既有 ConversationWorkspace 替身只存最后注册的 ResizeObserver；新增 FileEditor observer 后，工作区 resize 被投给错误目标。修替身按 observe 元素派发，原 compact/草稿断言不变。修后[57/57](workspace-targeted.json)。 |
| [62/63](workspace-navigation-first.json) / [日志](workspace-navigation-first.log) | 新真实 ChatView 测试进入自动跟随后，jsdom 缺 `HTMLElement.scrollTo`。补有限 DOM 方法替身，不为此改生产滚动逻辑。修后[63/63](workspace-before-header.json)。 |
| [63/64](workspace-header-first.json) / [日志](workspace-header-first.log) | 新 header 用例原先假定选择当前值仍触发 `onChange`，与共享 Select 契约不符。改为断言没有回调/导航，保留核心“真实操作后 compact 选择聊天”断言，最终64/64。生产 header 实现没有为此改动。 |
| [并行typecheck首次错误](workspace-typecheck-first.log) | quality 正在修改的 FileEditor DOM key listener 类型不匹配；由对应所有者修复。最终 typecheck 无诊断。 |

其间通过记录与失败记录均保留，不把中间总数相加，也不改写首轮失败。
