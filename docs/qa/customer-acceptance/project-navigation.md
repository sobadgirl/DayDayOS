---
_id: 01MA13XNZ4RVDR0H
---
# 项目、最近对话与沉浸工作：当前入口与缺口历史

更新：2026-11-18。R-NAV-03 / N04 的独立详情与返回浏览已经接线，当前分层证据以[继续这项工作](continue-work-20261118.md)为准。详情沿用原 `sessions` / `groups` 地址增加 `layout=detail`，项目标题选择器继续原位换聊；主导航「对话」/「全部对话」恢复路由级浏览位置，不宣称跨板块长消息滚动恢复。导航定向3文件141/141，后续最终全量74文件933/933；LIVE/BROWSER按本轮实际执行范围记录。

本页最初用于补齐文档提及却缺失的文件。下文保留当时的缺口与失败记录，**是修复前快照，不是当前仍未实现清单**；旧失败不改写为通过。

## 修复前用户任务与状态（历史）

| 用户动作 / 目标 | 当前源码行为 | 结论 |
| --- | --- | --- |
| 侧栏查看最近活动，按项目辨认对话 | `useRecentConversations` 取最近八项，按原生归属分组；`Sidebar` 组头仅折叠，区分同名和跨 profile | 已接线；已有组件覆盖，不代表真实全量归属验收 |
| 从任意页面点最近对话，只看该段消息和输入区 | `App.openRecent` 在当前项目匹配时仍原地切项目右栏；其他情况进入会话页面，仍包在 `SessionsView` 的清单与内容布局内 | **未达到当前设计** |
| 从最近对话独立详情点主导航「对话」，明确回完整浏览清单 | 当前没有独立详情布局标识；点当前主导航模块直接保留当前位置 | **未达到当前设计** |
| 在项目标题选择器换对话，保留文件草稿 | 当前项目与沉浸共用 ChatView、项目会话投影及文件编辑状态 | 已接线，相关 AUTO 见下方；新版真实往返待验 |
| 项目新草稿首发才创建 session，并使用项目主目录 | `sendMessage` 调用原生 create/submit；空项目不需先建对话即可浏览文件 | 已接线，基线中的相关长旅程超时，不能据此标 PASS |
| 由全局单聊打开所属项目时带入该会话身份 | 工作上下文入口带入 profile + session ID，并恢复项目文件位置 | 相关 App 基线断言通过；LIVE / BROWSER 尚缺本版记录 |
| 宽/窄屏、刷新、前进后退、同项目保稿及跨项目取消 | URL 记录文件、会话、面板与沉浸状态；导航保护仍在 App / useHashRoute | 具有部分测试，未对 N04 全部组合做当前实机验收 |

## 修复前已有证据（历史）

- STATIC：本次核对 [App 接线](../../../src/app/App.tsx)、[路由](../../../src/app/routing/routes.ts)、[最近对话](../../../src/app/hooks/useRecentConversations.ts)、[侧栏](../../../src/components/Sidebar.tsx)及 [App 测试](../../../tests/App.navigation.test.tsx)。旧测试 `switches project chat in place without losing the selected file or its unsaved draft` 仍验证侧栏同项目原位切换，与新设计矛盾；后续实现时须同步改成项目标题选择器的操作。
- BUILD：[此前构建日志](../evidence/project-navigation/build.log)记录 TypeScript 与 Vite 构建成功。没有随日志归档源码摘要，不能将它当作当前源码的最终构建证明。
- AUTO：[本次完整基线](../evidence/product-polish-20261118/baseline-vitest.json)为 68 文件、833 测试，824 通过、9 失败；[日志](../evidence/product-polish-20261118/baseline-tests.log)保留原始失败。其中项目草稿隔离、项目新会话与沉浸往返超时，会话文件重连找不到编辑入口。失败需定向定位，不能直接认定数据丢失，也不能当作通过。
- AUTO 后续：上述项目和文件旅程在[三个 App 文件定向](../evidence/product-polish-20261118/app-after-vitest.json)中通过，最终[完整测试](../evidence/product-polish-20261118/final-vitest.json)为 68 文件、846/846。当前测试仍包含同项目侧栏原位换聊的旧行为，不覆盖尚未实现的独立详情目标，不能因此关闭 N04。
- LIVE / BROWSER / AT：`evidence/project-navigation/` 原来仅有上述构建日志，没有此版专项记录。历史其他轮次只证明其当时范围；独立 HTML 交互稿不证明正式客户端行为。

## 当时提出的验收要求（已转入本轮N04）

1. 同一最近单聊/群聊入口从首页、项目、BOT 与会话列表进入时，始终到相同的独立聊天呈现；URL 可恢复这一含义。
2. 主导航「对话」恢复可查找和筛选的完整浏览界面；项目右侧标题选择器独立承担原位换聊。
3. 真实 profile + 持久化 session ID、原生 Bot Group owner + room ID 不变；草稿、运行态及项目返回不重复创建或串身份。
4. 文件未保存时离开可取消，取消后 URL、选中项和文本不变；同项目标题选择器换聊、沉浸进出仍保稿。
5. 代码与定向测试通过后，集中验证宽屏与窄屏入口、焦点、面板及返回路径，记录精确版本和边界。

上一轮首页和输入增量见[持续打磨记录](product-polish-20261118.md)。本页保留缺口来源；当前 [DESIGN](../../DESIGN.md) 与[本轮验收](continue-work-20261118.md)记录后续实现，不据历史失败撤销用户要求。
