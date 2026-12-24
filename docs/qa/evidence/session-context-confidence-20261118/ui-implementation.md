---
_id: 01MA13XNKDY1A0RP
---
# 会话上下文可信度：UI 实现与定向证据

记录日期：2026-11-18。本记录来自源码检查与 jsdom 自动化；没有新增浏览器、实体设备或辅助技术实测。原生协议、路径选择和业务持久化未在此子任务中修改。

## 展示与动作边界

- `ChatView` 接收可选的 `SessionContextPresentation`，消费质量 Agent 的统一派生结果，不在组件内重新判断原生读取阶段。目录摘要保留已有路径线索，核对、失败及项目状态在独立可换行的状态区显示，避免被摘要省略号截掉。目录和项目分别标明对象，不把项目失败说成目录不可用。
- 一次展开详情可看到完整可选路径及状态解释。详情继续保持挂载，读取结果变化不重建消息区或原稿。确认空值与未提供字段使用不同文案；首次未读到的状态不再冒充“未设置”。
- 文件入口仍遵守原有 `onOpenFiles && cwd` 条件并调用原 callback。展示模型不改变操作目录、不添加授权、不创建或发送消息；既有 owner 提示、错误重试与标题生成反馈保持原入口。
- 手机样式对新建会话、查看文件、标题再生使用足够具体的局部选择器，令已有 `min-height: 40px` 规则胜过旧的 30/32px 规则。桌面不变。本条是 STATIC，实现后的尺寸、密度与触控行为待主 Agent BROWSER，不表示整个界面达到 40px 或 AT 全通过。

## 会话管理焦点

旧 `ActionDialog` 在 effect 内记录焦点时，带 `autoFocus` 的标题输入框已经得到焦点；关闭后对已卸载的输入框调用 focus 不能返回管理入口。

现在由同一个 `SessionActionScope` 的常驻入口负责回焦：只在用户接受关闭或操作完成时提出请求，在对话框清理 `inert`/`aria-hidden` 后查找当前可见、可用入口，并使用 `preventScroll`。未知回执对应的“核对未确认操作”可以接收焦点。拒绝放弃会继续保留编辑框及草稿；任意 scope 卸载不恢复旧焦点；导航后已有的新对象焦点、隐藏面板或禁用入口不会被抢回。原生确认、写入 attempt、未知回执核对和 callback 顺序未改变。

## AUTO 与保留的失败

1. [管理焦点首次日志](management-focus-first.log) / [JSON](management-focus-first.json)：11/11 通过。覆盖接受/拒绝放弃、同 scope 成功后回焦、未知回执当前入口、导航和身份切换不抢新焦点、隐藏入口不回焦。
2. [UI 组合首次日志](header-first.log) / [JSON](header-first.json)：8 文件共 123 项，120 通过、3 失败；**不是组合 PASS**。其中本子任务相关 7 文件 70/70 通过：ChatView 9、GroupChatView 3、SessionActions 11、discussion-header 11、session-context-header 7、session-title-ui 12、task-continuity-scroll 17。
3. 组合内 `App.navigation.test.tsx` 50/53：首次读取失败的占位标题、文件 owner 路径等待入口、项目无路径时既有工作区查询计数三个场景失败，已交主 Agent 调查。组合启动后与主 Agent 独立 App 定向产生一次重叠；本日志保留原始事实，不覆盖或重跑同一组合以制造全绿。App 后续修正及最终结果以主 Agent 的独立记录为准。
4. [类型检查首次日志](ui-typecheck-first.log)：`npm run typecheck` exit 0。

新增 `session-context-header.test.tsx` 的 7 项使用真实统一派生函数：首次 pending→ready 保留原消息 DOM、原稿与 selection；已知路径刷新时状态不挤入截断摘要且原文件 callback 可用；仅项目失败不吞目录；离线保留路径；明确 null 与缺字段分别表达；首次失败重试保稿且不创建/发送。

## 文件与待验

本子任务生产修改为 `src/components/ChatView.tsx`、`src/components/DiscussionHeader.tsx`、`src/components/discussion-header.css`、`src/features/session-management/SessionActions.tsx`；测试为 `tests/SessionActions.test.tsx` 和新增 `tests/session-context-header.test.tsx`。App 接线、统一派生/hook、产品和工具文档由各自负责人维护。

待主 Agent 集中确认真实窄屏状态区高度、按钮实际高度、已有路径/完整路径可辨性，以及原生放弃确认结束后浏览器焦点。自动化中的焦点和消息保留不替代这些 BROWSER 项，也不构成真人研究结论。
