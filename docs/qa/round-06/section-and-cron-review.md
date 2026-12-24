---
_id: 01MA13XNBEDAHMG9
---
# 第 6 轮：Section 与 Cron 运行记录核对

本报告按 [Product Manager](../../../../tools/agency-agents/product/product-manager.md)、[API Tester](../../../../tools/agency-agents/testing/testing-api-tester.md) 与 [Reality Checker](../../../../tools/agency-agents/testing/testing-reality-checker.md) 的证据方法，区分原生存储事实、当前入口、隔离回归和真实验收。官方源码基准为 `~/.hermes/hermes-agent`。不把本地展示配置描述为 Agent 完整业务实体，也不将没有实现的入口称为已完成。

## Section 是混合存储

Section 是官方 Desktop 的 Bot Mode 定义的分组能力。BOT 的成员归属由 Agent 后端保存，但分组目录本身、空分组和顺序仍是客户端布局数据。

| 内容 | 事实及官方代码证据 |
| --- | --- |
| 成员归属 | `apps/desktop/src/plugins/hermes-bots/user-sections.ts:286–304` 对每个成员调用 `saveBotMeta(bot, {sectionId, sectionName})`。一个 BOT 同时属于一个 section；清空归属写 null。 |
| 后端真源 | `tui_gateway/methods_profiles.py:257–297` 从各 profile 的 `profile.yaml` 读取 `ui_meta`，由 `profiles.list` 返回；成员字段位于 `ui_meta['hermes-bots']`。 |
| 写入与并发 | `apps/desktop/src/plugins/hermes-bots/data.ts:337–413` 保存前重读 `profiles.list`，合并服务端 namespace，再调用 `profiles.configure`，带 `ui_meta_expected_revisions`。`tui_gateway/methods_profiles.py:605–647` 执行 namespace CAS、64KB 限制和原子 YAML 写入。它是通用 UI metadata 能力，没有专门的 section CRUD 实体接口。 |
| 分组目录 | `user-sections.ts:38,92–106` 将 `[{id,name}]` 保存到插件键 `bot-sections-v1`；`apps/desktop/src/contrib/plugin.ts:214–232` 拼成 `hermes.plugin.hermes-bots.bot-sections-v1`；`apps/desktop/src/lib/storage.ts:42–46,80–86` 使用 localStorage。 |
| 空组与排序 | `user-sections.ts:149–157` 明确说明："Order and empty sections remain this desktop's own." `moveBotSection` 第 262–275 行只改变本地目录数组顺序。空组在顶层可展示，嵌套 gateway bucket 内通常隐藏，仅拖放时出现，见 `roster-pane-sections.tsx:85–92`。 |
| 跨客户端恢复 | `user-sections.ts:159–190` 依据成员的 id+name 重建未见过的分组；已知组仅在成员名称一致时改名。它不是整个目录的同步；没有成员的组无法据此恢复。`roster-pane.tsx:303–314` 在 roster/meta 变化时执行恢复及旧名称补齐。 |
| 旧版本边界 | 旧成员只有 sectionId、没有 sectionName 时，只有持有原本地目录的客户端能补齐名称，见 `user-sections.ts:193–219`。不应推测名称。后端不支持 ui_meta 保存时，官方 `data.ts:568–582` 明确区分本地 fallback 与真正保存成功。 |
| 删除 | `user-sections.ts:230–257` 移除本地目录并逐个清空成员归属，不删除 BOT。另一客户端已经保存的空目录不因此获得统一的远端删除事件。 |
| 群聊的 section | `user-sections.ts:315–323,341–360` 是 Desktop room 的本地布局字段，`sync:false`；不属于原生群聊会话同步投影。不能把它与 BOT profile 中的 section 成员字段混为一谈。 |

新版 `/api/ui-preferences` 没有接管这一目录：`apps/desktop/src/lib/ui-preferences/keys.ts:20–96` 的共享白名单不含 `hermes.plugin.*`；`hermes_cli/ui_preferences.py:42` 允许的前缀也不含它。不能因为存在通用 UI 偏好接口就宣称空组和排序已有跨端同步。

## 当前交付确有入口缺口

- `src/services/gateway/domain-api.ts:183–199` 已按正确 namespace 读取 sectionId/sectionName；`src/components/BotsView.tsx:18–26` 按 ID 聚合，同名不同 ID 不会合并。当前不是读取一份完整 section 目录。
- **BOT 创建入口、分组创建/改名/删除及成员移组入口当前确实缺失。** 当前 BOT 列表只搜索、分组展示和打开详情；没有调用 `profiles.create` 或分组 metadata 写入。Agent 已提供 BOT 创建能力：`tui_gateway/methods_profiles.py:306–325`，可直接复用，不能归因为后端不支持。
- 空分组、官方目录顺序尚未读取；“未分组”目前按 BOT 遍历时首次出现的位置展示，没有官方的固定末尾规则。
- 缺 sectionName 的旧归属和改名过程中成员名称不一致，当前展示没有官方本地目录和名称一致性恢复机制。
- `src/app/App.tsx:95` 仅启动或重连读取 BOT；当前事件监听只刷新 session，不自动刷新 roster。官方 `data.ts:955–964` 每 5 秒刷新 roster。因此在另一客户端调整分组后，这里还需刷新页面或重连。

本轮只核对事实，**没有自行新增持久化分组方案，也没有擅自把新存储纳入交付**。成员分组可复用后端 ui_meta；若要空组和排序也跨端一致，需要单独确认持久化设计，不能假定仅靠成员字段已经足够。

## Cron 运行记录边界

官方运行清单携带任务 owner。`apps/desktop/src/api/cron.ts:54–66` 明确说明 HTTP 返回 profile，再附加官方 connection identity；`hermes_cli/web_routers/cron.py:465–483` 标记调度器拥有的运行记录。查看执行记录不能无条件将其当成可继续聊天的普通 session。

本轮实现是在 BOT 定时任务栏目内只读查看已保存运行详情，Agent transcript 通过原生 `/api/sessions/{id}/messages` 读取，脚本输出另走原生文件读取；不调用 resume/submit，也不新增运行记录存储。主工程已移除 App 的 `onOpenRun` 普通聊天路由接线；`BotAutomationPanel.tsx:70–71` 选择原生记录 owner 并挂载原地详情，`run-records.ts:14–31` 执行带 profile 的存储读取并检查返回归属。脚本分支第 35–53 行核对任务、profile 和原生 hermes_home 后读取其输出文件。

## App 集成回归

在 [App.bot-management.test.tsx](../../../tests/App.bot-management.test.tsx) 新增完整入口用例：`#/bots/designer?tab=automation` → 运行记录 → 查看运行详情 → 关闭。真实 App、路由、管理组件和 HTTP 适配层参与执行，只有测试传输/启动清单使用隔离 fixture。

验证结果：

- URL 始终停留在原 BOT 的 automation 页面，关闭后仍保留运行清单。
- 已保存的完整正文出现在“运行对话 · 只读”区域；没有普通 ChatView composer 或发送输入框。
- 没有调用 resumeSession、createSession、submit 或 Gateway RPC。
- 运行清单和 transcript HTTP 均为 GET、同源 cookie、`profile=designer`；详情完整参数为 `limit=100&offset=0&order=oldest&include_compacted=true&profile=designer`。

该文件 **4 项全部通过**，包含此前 3 个 workspace/Cron/MCP 未保存离开用例，见 [round-06-app-cron-details.log](../evidence/round-06-app-cron-details.log)。本审计只新增上述测试与本报告，没有修改生产代码或其他测试。此结果是 App 集成回归，不替代根代理对真实 BOT 任务与消息数据的浏览器验收；脚本详情分支由模块测试及主验收另行记录。
