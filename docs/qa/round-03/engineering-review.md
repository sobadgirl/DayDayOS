---
_id: 01MA13XNCN24V8Z1
---
# 第 3 轮独立工程复核

范围：只读复核主流程新改的 `App.tsx`、`useFileWorkspace.ts`、`useProjectSessions.ts`、`routing/useHashRoute.ts`、`FileEditor.tsx`，关注owner/path、保存、路由离开保护、认证生命周期、首次发送。没有修改生产源码，也没有操作真实Hermes内容。

## 结论与已运行证据

现有App、文件workspace、文件组件、路由4个文件40项定向测试全过。本轮另外发现并实际复现2项P1，已即时通知主流程；没有为了增加条目而扩大scope。

两个问题均使用真实App、真实hooks和既有测试专用transport fixture复现：先断言坏结果存在，2/2通过；随后将正确行为固定为永久回归文件 `tests/App.lifecycle.test.tsx`。修复前运行该文件2/2失败，失败点分别是登录页错误替换了编辑器、旧登录的createSession实际被调用。主流程负责修复及转绿，不能把最初的“复现通过”误写为修复通过。

## R3-ENG-01 / P1：认证过期会绕过离开保护，丢弃未保存文件草稿

- 精确触发：文件进入编辑并有草稿 → Gateway断开 → 点击重新连接 → socket-ticket返回401/403 → App显示登录页 → 再次登录。
- 审核时证据：`App.tsx:120–123`的认证失败分支无条件`setAuthenticated(false); setReady(false)`；文件离开确认只在路由guard和`handleLogout:164`。`FileEditor.tsx:20–21`的baseline/draft仅在组件state中，卸载就丢失。
- 实际结果：认证失败时没有询问是否放弃；重新登录后编辑框变成“磁盘原文”，原草稿不见。没有发write请求，丢失的是尚未保存的用户工作。
- 主流程选定的最小修复：fileDirty时保持现有编辑器挂载和草稿，明确说明认证失效、先复制或取消编辑后再登录；用户显式取消之后才允许下一次重连进入登录页。无需新增持久化或自动写盘。
- 永久回归：`App.lifecycle.test.tsx`第1项期望401后仍保留原草稿、没有写入；点击取消编辑后再次401可以进入登录页。

## R3-ENG-02 / P1：首次发送可跨越退出/重新登录继续创建并发送旧消息

- 精确触发：新会话首次发送，需要读取BOT的默认cwd → cwd请求未完成时退出 → 重新登录 → 旧cwd请求返回。
- 审核时证据：`App.tsx:229–236`先await `getWorkspacePath`，之后才调用`conversations.create/send`；`startHomeChat:242`同样如此。入口没有捕获认证生命周期；ConversationController的epoch从create调用时才捕获，因此它看见的是新登录后的epoch，无法取消更早开始的UI操作。
- 实际结果：退出前发起的旧请求，在重新认证后调用 `createSession('designer', {cwd:'/designer/workspace'})`，随后真正调用 `submit('designer', 'runtime-created', '旧登录发起的消息')`。测试transport隔离了真实后端，但调用路径、时序与业务方法完全真实。
- 修复要求：首次发送和首页发送从入口捕获认证生命周期标识；cwd/创建等每次await之后检查原身份仍有效，再做后续创建、路由、消息写入和草稿迁移；退出或认证失效必须使旧任务失效。取消旧任务后释放创建锁，不能挡住新登录者之后的明确发送。
- 永久回归：`App.lifecycle.test.tsx`第2项期望旧cwd返回不创建/不发送；随后新登录主动发送必须正常创建并只发送新文字。

## 本轮确认正常的边界

- 文件目录和预览的缓存key包含scope、profile和path/file，异步读取消后不会显示成另一个owner的数据。
- 保存捕获原始profile/path和不可变baseline；读前置检查拒绝截断、二进制和外部内容变化；晚返回的保存不覆盖新选择的预览。现有对应测试通过。
- 原生write-text没有原子compare-and-swap，读取检查和最终写入之间仍有竞争窗口；当前行为与官方Desktop相同，此轮未把既有原生边界列为新增缺陷。
- 项目会话来自原生lanes/previewSessions并按profile+id去重，保留原生worktree归属；不再用本地路径判断归属。
- 路由guard覆盖正常导航、浏览器Back、直接hash变化；编辑同一文件的读取重试保留组件和草稿。现有测试覆盖且通过。
- 创建完成后的路由跳转受origin route约束，正常离开页面不会被迟到的创建结果强制拉回；失败首条消息迁移到已创建会话的重试行为已在现有测试覆盖。

## 验收边界

没有真实登录、文件写回、工具审批或双客户端同步的新增E2E证据。本轮工程审核仅新增独立生命周期回归测试和本报告，未修改App或其它生产源码；生产修复由主流程完成。

## 修复后独立复核

2026-11-16 主流程完成修复后，工程角色只读重新核对两项P1的生产路径，并读取 `docs/qa/evidence/round-03-targeted.log`：包含上述两条生命周期回归以及App、Group、PendingPanel、draft相关测试的5个文件、38项全部通过。原先两项失败已经转绿。

- **R3-ENG-01 已修复。** `App.tsx:40–41`维护当前`fileDirtyRef`，固定callback的catch在`:123`读取最新值；有草稿时保留原页面和FileEditor，不执行authenticated/ready切换，也不自动保存。提示明确要求先复制草稿或取消编辑后重连。取消后下一次401正常进入登录页，符合选定的最小保留策略。文件草稿仍仅保留在当前挂载编辑器内，未增加持久化承诺。
- **R3-ENG-02 已修复。** 首次发送`:239–249`和首页发送`:261–267`在入口捕获`bootEpoch`，分别在cwd与create返回后检查，旧生命周期不再继续创建/发送/迁移草稿。退出清空创建锁；`:233`使用单调creation token，`:257`只有仍持有自己token的finally可以清锁，旧任务不能清除新任务的锁。消息草稿迁移也从提交时捕获，避免迟到创建移走更新的草稿。
- 创建锁token的所有权判断经过源码核对；现有生命周期测试验证退出后的旧请求不写入及新主动发送可用，不将它夸大为覆盖所有任意时序组合。

在这两项原始P1的限定范围内，没有发现明确残留P0/P1；未扩大本次复核范围。全量第三轮测试与构建结果由主流程记录。
