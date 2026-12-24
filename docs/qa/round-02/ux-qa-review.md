---
_id: 01MA13XNDKMTC3XZ
---
# 第 2 轮：草稿、登录恢复与工作区复核

日期：2026-11-16。依据第 1 轮测试矩阵及最新用户要求。本轮为源码/组件验证；用户已明确稍后接入浏览器，因此没有尝试浏览器替代路径，也没有新增浏览器体验结论。

## 结论

本轮修复了会话切换丢草稿、首次发送失败后找不到输入内容、首页切 BOT 继承错误目录、混合登录方式缺失及登录失败无重试的问题。针对这些变化的 **5 个测试文件、30 用例通过，TypeScript 检查通过**。

新文件编辑器的保护和 App 接线已静态复核；发现的编辑基线问题已由文件工作区改动修复。新增文件操作样式与短窗口滚动兜底。**响应式视觉、键盘/辅助技术体验、实际登录和原生群聊双向同步仍待浏览器与 LIVE 验证，不能据本轮绿灯认定全系统验收完成。**

## 草稿机制及边界

实现：`src/app/hooks/useConversationDraft.ts`。

- 只在当前页面进程的内存 Map 保存未发送文本；不使用 localStorage、sessionStorage 或数据库，不缓存原生会话/群聊消息。
- 单聊身份是 JSON 元组 `[session, profile, storedSessionId]`。尚未创建的会话使用独立的 null 标识；不会与名为 `new` 的真实 session 冲突。
- 群聊身份是 `[group, ownerProfile, roomId]`。同 roomId 不同 owner 分开；单聊与群聊命名空间分开；身份字符串里的冒号不会造成碰撞。
- 普通会话页和沉浸聊天使用同一个 profile/stored session，即可共享同一份草稿。离开、重挂载再回来能恢复。
- 成功提交才清空对应版本；失败保留。revision/generation 防止迟到的发送结果删除更新后的草稿或下一次登录的草稿。
- `clearConversationDrafts()` 清空未挂载草稿及当前输入；App 已接入退出登录与认证失效清理。
- `moveNewConversationDraft(profile, storedId)` 在新建聊天创建完成后、导航之前迁移输入；返回的回调仅在首次发送成功后调用。首次发送失败时可直接在新建 session 重试。
- `stageConversationDraft(profile, storedId, text)` 将首页提交内容放入新建 session，并返回同样受版本保护的成功回调；不覆盖已存在的其他草稿。
- 页面刷新/关闭不恢复草稿，这是有意的内存生命周期。尚未创建的每个 profile 只有一个新会话草稿；该阶段没有原生 session 身份。

这是一层输入体验状态，不改变“只有 project member 是自有持久化业务关系”的约定。

## 可追踪的执行结果

| 测试矩阵关联 | 本轮操作/判断 | 结果与证据 |
| --- | --- | --- |
| CHAT-07、IMM-03 | 会话 A→B→A、卸载重挂载；同 id 跨 profile；普通区与另一工作区恢复 | AUTO PASS，conversation-drafts.test.tsx |
| CHAT-03、GRP-06 | 发送 pending 时不清空；成功后清空；失败后离开再回保留 | AUTO PASS，同上及原单/群聊输入测试 |
| CHAT-04、AUTH-05 | 原发送迟到、用户已编辑、退出后同身份同文本再次输入 | AUTO PASS，旧确认不得清空新版本 |
| HOME-02、CHAT-03 | 新建会话迁移、首页提交暂存、首次失败重试 | AUTO PASS，草稿模块行为；App 接线 STATIC 已确认，LIVE 待测 |
| HOME-01/02 | 无项目时切 BOT 清空旧 cwd；有明确项目时保留项目目录 | AUTO PASS，HomeView.test.tsx；实际新 BOT 默认目录由 App 读取 |
| AUTH-02/03/04 | 密码+外部方式同时显示、外部独立显示、错误随 props 更新、配置读取失败重试、防重复提交 | AUTO PASS，LoginView.test.tsx |
| CHAT-06、GRP-04 | 保持第 1 轮近底跟随/上翻不跳底、相同轮询不滚动 | AUTO 回归 PASS，ChatView/GroupChatView 测试 |
| FILE-04/05/06 | 完整/截断/二进制保护、保存忙态、失败保留、脏状态接线、同文件读重试不卸载 | STATIC 已确认；file-workspace/useFileWorkspace 测试由根代理汇总执行 |
| FILE-06 | 编辑时服务端文件变化，保存快照必须使用编辑基线；取消编辑采用最新读取内容 | 审核发现后已修；FileEditor 的 snapshot.text=baseline 与取消逻辑 STATIC 确认，补充回归用例已存在 |
| NAV-05、IMM-02、A11Y-04 | 手机导航、沉浸所有区域可达、短窗口避免输入被固定高度裁掉 | STATIC 改善；BROWSER NOT RUN |
| A11Y-02 | 全局文件预览已改页面内编辑区，不再采用旧的伪模态弹层 | STATIC 已确认；原弹层焦点陷阱问题不再适用；页面内焦点路径仍待 AT |

本角色实际运行：

```text
npm test -- tests/LoginView.test.tsx tests/conversation-drafts.test.tsx tests/ChatView.test.tsx tests/GroupChatView.test.tsx tests/HomeView.test.tsx
5 files / 30 tests passed

npm run typecheck
passed
```

其中草稿 16 用例、登录 5、首页 2、单聊 5、群聊 2。受控组件测试没有发送真实聊天或修改用户文件。

## 文件与导航独立复核

审核过程中发现新 FileEditor 有两个边界问题：编辑期间新的 file.text 到来会前移“已看过的服务端文本”，取消却仍展示旧 baseline；保存快照如果使用更新后的 file.text，会让前置冲突检查比较错误基线。现已改为取消采用最新 file.text，保存使用编辑起点的 baseline。不能只验证“草稿没丢”，还要验证“草稿对应的原文没变”。

App 现在向全局文件、项目和沉浸工作区传递完整 FileContent、路径/根目录、目录与文件的独立加载/错误/重试状态、导航及 onDirtyChange。保存通过 useFileWorkspace，验证目标与完整预览，并在写入前重新读取比较。该原生接口没有原子的 compare-and-swap；前置检查与写入之间仍存在并发修改窗口，不能宣称具备事务性冲突保护。这属于明确的原生接口限制。

新增样式覆盖 file-navigation/actions、file-editor-actions、file-detail、member-profile、project-board：长路径可换行，操作按钮有间距及换行，窄屏编辑按钮占可操作宽度，成员入口不受旧通用 button 样式挤压，沉浸编辑器使用新组件结构。

复核首轮响应式修复时发现一个短窗口问题：手机会话列表固定 210px、聊天有最小高度，而外层 overflow:hidden；在软键盘或短窗口下可能裁掉输入。已改 ≤520px 的会话工作区可纵向滚动，并为聊天保留 260px 操作区。没有通过无布局能力的 jsdom 声称真实视口已通过；需要在 390×500、320px、软键盘和 400% 缩放时验证实际可达性。

## 登录与交付限制

- 登录标题和说明已改普通中文；移除 HttpOnly 等实现说明。
- 外部登录 `next=/` 按根代理要求保持原值，尚未验收跨外部身份服务的深链返回；不要宣称外部登录返回可还原任意 hash。
- LoginView 新增 onRetry 异步入口，重试期间禁用重复操作并保留可重试错误。App 负责真实认证请求与身份清理，组件本身不存凭据。
- 手机导航开启/关闭与 Escape 已有组件测试；菜单尺寸、触控、键盘焦点、VoiceOver 和对比度全覆盖仍未实测。
- 保留第 1 轮的 LIVE/BROWSER 待验项目，不因为新增测试数量增加而将这些项目改为 PASS。

下一轮应以实际浏览器的登录→BOT→会话→群聊→文件→沉浸链路为主，并复核原生数据及错误恢复。若浏览器尚未接入，继续完成契约/组件证据和文档，不重复向用户询问，也不伪造截图与体验结论。
