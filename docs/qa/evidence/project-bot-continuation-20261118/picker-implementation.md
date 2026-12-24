---
_id: 01MA13XNQPMQRVSG
---
# 项目对话查找与新草稿身份入口

日期：2026-11-18。UX 子任务实现记录；未操作浏览器。App、原生目录分页 hook、草稿迁移及普通/沉浸父接线由其他负责人维护。

## 实现范围

- 新 `ProjectConversationPicker` 替换 ChatView 的项目标题 Select，触发器仍为 `combobox`，标签“切换项目对话”。弹层按需打开、可搜索已加载的标题/BOT/profile/目录，并分列“项目对话”和“其他BOT在项目目录的对话”。精确 `profile + storedId` 去重，原生项目来源优先。当前会话不在两类已读结果时单列“当前对话”，不冒充归属或发现结果。
- 目录发现仅由“查找其他BOT对话”显式触发。未开始、加载中、查询不可用、确认空、部分失败、还有更多和刷新分别可达；部分失败保留成功行并显示 BOT/root/原因。离线禁用新查询并保留已读结果。归档行标“已归档”，不将原生回填的归档置顶项冒充普通记录。没有汇总各源总数，也不把已加载部分叫完整清单。
- 弹层依据触发器和 visual viewport 定位，内部滚动、宽度和高度有上限。Escape 返回触发器并 `preventScroll`；搜索框的上下箭头进入候选，候选支持上下/Home/End/Enter/Space，IME 确认不选择；Tab 可到查询动作而不必逐一经过所有候选。点击外部或切 scope 关闭，A→B→A 不恢复旧搜索。导航拒绝时保留当前对象与查找面板。
- 同一个面板中，异步状态移除或禁用原聚焦查询控件、且焦点落在 BODY 时回到搜索；已有外部焦点不被抢回。此处是组件 AUTO，实际浏览器位置、焦点样式、软键盘和 AT 仍待对应验收。
- 新 `draftBotSelection` 仅在没有持久会话、非 focused 模式时显示身份位 Select“选择新对话 BOT”，加载/提交/禁用阶段不可切换；BOT 资料仍可从会话详情进入。组件只把选择交回 App，不修改原生身份、草稿仓库或发送路径。项目新草稿空态改成“使用项目工作目录与此 BOT 开始对话。”，不再承诺原生归属。

## 证据

| 检查 | 结果与来源 |
| --- | --- |
| RED | 新组件尚不存在时导入失败，未执行测试用例；[日志](picker-red.log) / [JSON](picker-red.json)。不是业务断言失败。 |
| 首版定向 | 5 文件 66/66；[日志](picker-first.log) / [JSON](picker-first.json)。 |
| 首版类型 | exit 0；[日志](picker-typecheck-first.log)。 |
| 最终定向 | 5 文件 68/68；[日志](picker-final.log) / [JSON](picker-final.json)。新增断线/归档与异步控件移除后键盘恢复两个行为例。 |
| 最终类型 | exit 0；[日志](picker-typecheck-final.log)。 |
| 沉浸拒绝接线补强 | root 修正真实沉浸 wrapper 返回原回执后，补一个完整 wrapper→ChatView→Picker 回归，ChatView 13/13；[日志](picker-wrapper.log) / [JSON](picker-wrapper.json)。原 68 项记录不覆盖。 |

68 项组合采集时：`ProjectConversationPicker.test.tsx` 11、`ChatView.test.tsx` 12、`discussion-header.test.tsx` 11、`session-context-header.test.tsx` 7、`file-workspace.test.tsx` 27。随后增加沉浸 wrapper 拒绝场景，只运行发生变化的 ChatView 文件（13/13）；验证真实 wrapper 保留 false 回执，拒绝后 finder、当前身份及原稿均保留。未运行 App 定向或全量，避免与 root 并发重复。

新增覆盖重点：显式查询、不把未读当空；来源去重与跨 BOT 同 storedId；临时当前项单列；搜索分页边界；部分失败恢复；禁用与归档；拒绝导航；IME/键盘；scope 隔离；新草稿选择被拒绝时保稿与 cwd；已有会话无切 BOT 控件；创建时禁用。

## 文件与限制

生产：`src/components/ChatView.tsx`、新增 `ProjectConversationPicker.tsx` / `project-conversation-picker.css`。测试：`tests/ChatView.test.tsx`、新增 `tests/ProjectConversationPicker.test.tsx`。其他已有组件测试只运行未修改。

这些证据不证明真实首次发送后能长期找回；该结果依赖 App、原生按目录分页和精确恢复的组合旅程，须由主 Agent 的集成/LIVE/BROWSER 证据确认。弹层视觉密度、390 视口实际空间及切换新草稿 BOT 后重挂载的焦点/续写仍待集中浏览器验收，没有声称完整键盘/触控/读屏合规。
