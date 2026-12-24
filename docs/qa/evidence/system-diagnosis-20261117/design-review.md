---
_id: 01MA13XNJ0RVYC6Y
---
# Hermes Lite 体验与交互证据

2026-11-17，应用 0.1.0。采用 gstack-plan-design-review 的信息层级、交互状态、窄屏与键盘评审方法。审查者重新查看五张归档截图，核对当前组件，并用隔离的 React 组件验证两种按键行为。此次未招募用户或操作真实会话。

## 整改顺序

| 优先级与证据 | 用户任务与观察 | 建议与复测 |
| --- | --- | --- |
| 高 · 本轮 AUTO | 用户输入“请阅读 @不存在”，文件候选为空。页面显示“没有匹配的引用。”和“Enter 补全”，按一次 Enter 却提交了整句普通消息。首页、会话和项目共用这个输入组件。 | 菜单打开时截住 Enter。分别令候选为空、请求挂起、读取失败，按 Enter 都应保稿且提交次数为零。Esc 后按 Enter 或明确点击发送，只提交一次。见 [ChatComposer.tsx](../../../../src/features/chat-composer/ChatComposer.tsx) 第 206–216 行和 [输入约定](../../../DESIGN.md)。 |
| 中 · 本轮 AUTO | 键盘用户输入“查看 @d”并看到候选，Shift+Tab 想退回上一个控件，却把首项插入草稿，浏览器的反向焦点移动也被阻止。 | 保留 Tab 选词。Shift+Tab 应回到前一个可聚焦控件并保留输入，用同一条候选验证两个方向。见 [ChatComposer.tsx](../../../../src/features/chat-composer/ChatComposer.tsx) 第 210 行。 |
| 中 · 归档 BROWSER 图与当前 STATIC | 项目编辑区已打开文件，目录树里的对应行没有可见选中态。树接受文件列表和打开回调，未接收当前文件路径。切回目录辨认同名文件时，用户只能再与编辑器标题对照。 | 用完整路径关联树行和编辑器，提供持久选中样式与可访问状态。打开不同子目录的同名文件后再移走焦点，应始终只有实际打开的那一行被标明。[项目画面](../bot-directory/final-project-wide.png) · [FileTree.tsx](../../../../src/components/FileTree.tsx) 第 6–13、53–61 行。 |
| 中 · 归档 BROWSER 图与当前 STATIC | 在 390×844 的单聊截图中，消息区约从纵坐标 334 像素开始，顶部约占视口四成。会话列表／当前会话及对话／文件两层切换、标题和上下文行依次常驻。标题下靠右的淡紫色“+”对应新建会话，单独占一行。 | 先把新建收进同一行，保留明显的返回列表与文件入口。对同一会话比较正文可见行数，再以实机软键盘展开时的输入框和最后一条消息复验。软键盘尚无本次证据。[手机聊天图](../bot-directory/final-chat-mobile.png) · [新建按钮](../../../../src/components/ChatView.tsx) 第 142–145 行。 |
| 低 · 归档 BROWSER 图与当前 STATIC | 从深链或模块记忆进入手机连接器市场时，上方横向栏目看不到当前栏目名称。下方仍能看见“连接器市场”。 | 活动栏目在恢复时滚入可视区域并保留内容焦点。以 390 像素从另一个模块返回验收。[手机连接器图](../bot-directory/final-connectors-mobile-clean.png) · [BotProfileView.tsx](../../../../src/components/BotProfileView.tsx) 第 65–94 行。 |

手机聊天顶部“+”独占一行、连接器栏目的可见性已有[上一轮记录](../../customer-acceptance/final-ux-review.md)。重复查看能确认画面仍构成历史证据，当前设备上的尺寸与表现应单独测量。

## 隔离验证边界

Node v22.22.3，内存编译项目中的 ChatComposer，使用项目本地 React Testing Library 与 JSDOM 渲染。引用候选使用隔离的接口替身，onSubmit 只计数并保存参数。无真实发信、文件读取或模型调用。

| 初始输入 | 候选结果 | 模拟事件 | 实际结果 |
| --- | --- | --- | --- |
| 请阅读 @不存在 | 空数组，待“没有匹配的引用。”可见 | 在消息框触发 Enter | onSubmit 收到一次 `{"kind":"message","text":"请阅读 @不存在"}` |
| 查看 @d | 一项 `@file:demo.md`，待 option 可见 | 在消息框触发 Shift+Tab | 浏览器默认动作被阻止，草稿变为 `查看 @file:demo.md `，提交零次 |

## 应保留与待验证

- 项目桌面把项目、目录、编辑器和对话摆在同一视口，操作对象可以相互参照。BOT 目录将职责置于名字下，部门命名与归属直接可见，指标读取失败也有独立呈现。[项目图](../bot-directory/final-project-wide.png) · [BOT 目录图](../bot-directory/final-bots-wide.png) · [BotCard.tsx](../../../../src/components/BotCard.tsx)
- 手机部门抽屉能同时看见对象、取消及创建。源码中有背景 inert、Tab 环绕、Escape 与恢复焦点的处理。共享选择器有方向键、高亮滚动与 Esc 归还焦点，建议把这些行为作为同类控件的基线。[部门抽屉图](../bot-directory/final-department-mobile.png) · 旧版 `DepartmentManager.tsx`（[现行就地编辑器](../../../../src/features/bot-directory/BotGroupPicker.tsx)） · [Select.tsx](../../../../src/components/ui/Select.tsx)
- 读屏验证可从“发送后等待补充信息”开始。确认区作为具名 aside 插入主导航之前，常规新请求未设置实时播报或焦点转移。能否及时发现待答请求尚无辅助技术实测；保持输入焦点，检验能否听到简短提醒并用键盘到达待答卡即可。[PendingRequestsPanel.tsx](../../../../src/components/PendingRequestsPanel.tsx) 第 43–45 行。
