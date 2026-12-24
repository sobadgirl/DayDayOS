---
_id: 01MA13XNQ8GX082B
---
# 明确项目导航后的焦点交接

日期：2026-11-18。本补充保留 226 版浏览器失败及已有全量/构建证据，不覆盖旧 manifest。仅记录源码与 AUTO；未构建、未操作浏览器。

## 问题与修复

[226 版新 BOT 选择记录](draft-bot-switched-1280.json)显示目录、owner、聊天 BOT 和草稿正确，但 activeElement 为 BODY。原 Select 关闭时先返回旧 trigger，随后 App 以 profile/session 为 key 重挂 ChatView，旧控件卸载；项目历史 picker 的旧 ref 也不能将焦点交给新挂载控件。

App 现在仅在明确选择新草稿 BOT 或项目历史会话、且导航实际接受后，建立一次性焦点意图。请求包含 token、目标入口类型和原聚焦节点，App 按登录身份与完整目标 route 门控；拒绝、同项、初载、外部导航没有新的意图，目标变化清掉旧请求。新 ChatView 首次布局后的下一帧检查：原控件确已卸载、当前焦点仍在 BODY/HTML、目标同类入口可见且可用，才使用 `focus({preventScroll:true})`。已有更晚的外部焦点优先；尝试后由稳定父级消费请求，不随摘要刷新或再次挂载重放。

普通项目与真实 Immersive wrapper 透传同一协议；没有删除 ChatView 身份 key、没有改原生 profile/runtime、没有自动聚焦输入框，也没有复用文件引用的 `focusRequest`。

## 行为证据

| 检查 | 结果 |
| --- | --- |
| [focus-red.log](focus-red.log) / [JSON](focus-red.json) | 修复前真实 App 普通/沉浸两项都失败：选择新 BOT 后未回到新入口；57 项未选中。 |
| [focus-first.log](focus-first.log) / [JSON](focus-first.json) | 两项修复后通过；57 项未选中。 |
| [focus-final.log](focus-final.log) / [JSON](focus-final.json) | 4 文件 116/116：App.navigation 59、ChatView 19、ProjectConversationPicker 11、file-workspace 27。 |
| [focus-typecheck.log](focus-typecheck.log) | `npm run typecheck` exit 0。 |

两条真实 App 路径同时覆盖选择新 BOT、恢复项目历史、正常 Escape 关闭后回触发器，以及原稿/精确原生恢复身份。另补组件边界：`preventScroll`、输入选择区不变、消费后不抢用户再次聚焦、源控件仍存在时不移动、外部新焦点优先、hidden/disabled 目标不聚焦、请求被撤回后不聚焦初载/外部目的地。既有草稿冲突取消路径另断言仍在原 BOT 选择入口。

## Escape 边界

本次未修改 Escape 生产逻辑。真实普通/沉浸组件接线在 AUTO 下验证键事件可关闭弹层并返回触发器；226 版浏览器工具的 Escape/key dispatch 没有得到可信事件交付记录，不能用 AUTO 覆盖该 BROWSER 限制。点击“关闭对话查找”的浏览器实证由主 Agent 保留；新版本焦点与键盘结果待集中复验。

## 文件责任

本次生产差异为 `src/app/App.tsx`（产生/消费目标限定意图）、`src/components/ChatView.tsx`（移交到可见新入口）、`src/components/ImmersiveWorkspaceView.tsx`（Pick 透传）、`src/components/ProjectConversationPicker.tsx`（新增触发器 ref 接口）。测试为 `tests/App.navigation.test.tsx` 和 `tests/ChatView.test.tsx`。CSS、原生读写协议、目录查询 hook、草稿仓库没有修改。

本次六个修改文件的内容哈希另见 [focus-changed-sources.json](focus-changed-sources.json)；这只是本次差异清单，不代替主 Agent 最终完整源码 manifest。
