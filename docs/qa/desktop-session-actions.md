# Desktop 会话命令适配与验证

这些命令用于已打开的 Hermes 单聊。输入建议只填充文本，明确发送才执行。命令通过当前 BOT 的 profile 和会话运行时 session_id 访问原生协议。浏览器端复用 DayDayOS 会话历史、发送和输入框，命令输出显示在当前会话。

## 用法和协议

| 输入 | 操作 | 回执和限制 |
| --- | --- | --- |
| `/skin`、`/skin next`、`/skin list`、`/skin <名称>` | 空参和 next 循环切换亮色主题。list、ls、status 列出可选项并标记当前选择。名称或显示名均可直接输入。 | 以当前 BOT 的 profile 记住浏览器配色偏好。用 `/skin default` 或 `/skin daydayos` 恢复 DayDayOS 原配色。 |
| `/stop` | 按当前 profile、运行时会话和回复代次调用 `session.interrupt`，再以同一 profile 和运行时会话调用 `process.stop`。 | 分开显示回复中断状态、已停止进程数和委派中断数。空闲或前台中断失败时仍可停止该会话的后台工作。常规停止按钮仍只请求停止回复。 |
| `/history` | 以 `session.resume` 读取会话，用现有对话投影显示用户和助手文本。 | 每条预览最多 400 个字符，过滤隐藏记录、工具输出与内部提示。快照未就绪时提示重试。 |
| `/agents`、`/tasks` | 并行读取 `subagent.list`、`process.list`。 | 显示子助手、运行中的后台进程。缺少任一列表时提示读取失败。 |
| `/config` | 读取 `config.get` 的 `key=full`。 | 只展示 display、approvals、两项粘贴折叠阈值和 voice 下的 record_key、submit_mode。过滤嵌套凭据字段和网址中的用户信息。 |
| `/save [json\|md\|html] [文件名] [--redact]` | 通过 `session.export` 在会话所属端生成内容，由当前浏览器下载。默认 JSON，脱敏参数交给 Hermes。 | 核对格式和文本内容，文件名只取末段。下载结果由浏览器管理。旧版网关缺少导出协议时停止。 |
| `/compress [参数或主题]`、`/compact` | 如 `/compress --preview 保留排期`。读取 `session.resume` 的 revision 和 execution_generation，再以 `session.mutate` 的 compress 操作提交 focus，参数解释交给 Hermes。 | 核对会话和操作。preview 和 noop 只显示报告，实际压缩收到版本回执后刷新记录。 |
| `/undo [N]` | 默认撤回一轮。按当前快照从后向前选第 N 条用户消息，以 `session.mutate` 的 rewind 操作提交持久化消息编号和版本。 | 核对会话、操作、版本、撤回数量和目标编号，完成后刷新记录，回填可还原的原始纯文本。 |
| `/retry` | 撤回最近一轮，按撤回回执中的用户原文重新提交。 | 仅支持纯文本。遇到附件、带注释的片段、缺失的消息编号或忙碌会话时提前停止。 |
| `/rollback`、`/rollback list`、`/rollback diff 1` | `rollback.list` 列工作目录检查点，`rollback.diff` 按编号或哈希查看文件差异。 | 只读。工作目录需已启用检查点。 |
| `/rollback 1`、`/rollback <哈希> [文件路径] [--all]` | 从 `rollback.list` 解析编号或唯一哈希前缀，按完整哈希确认后调用 `rollback.restore`。 | 整目录默认保留手动修改。指定单文件或加 `--all` 会覆盖手动修改。整目录恢复可能连带撤回对话，按 history_removed 刷新历史。结果显示保留、跳过或删除失败的文件。 |

## 异常恢复

撤回和重试共用同一会话的写入保护。回执超时后再次明确执行相同命令，客户端在当前连接内沿用原请求编号、版本、执行代次和目标消息编号核对回执。此时切换撤回轮数或改用另一命令会提示先核对。不同会话独立处理。重载页面会清除这份临时请求信息，重载后请先核对会话记录。恢复文件的请求发生超时时请核对工作目录与会话记录，再决定是否重新执行。

输入 `/stop` 后，客户端等待原生结束事件再更新回复状态。仅在 Hermes 明确报告运行时会话已失效时，才按原 profile 和持久化会话编号恢复一次，并核对执行代次。超时后保留未确认状态。断连、会话删除或运行时被替换时会取消后续操作。该命令不暂停等待队列。

## 验证

- STATIC / CONTRACT 对照官方 Desktop 的 `slash-desktop-commands.ts`、`slash-session-commands.ts` 和网关的 `session_tui_ops.py`、`session_config.py`、`session_mutations.py`。DayDayOS 直接使用网关的 `session.mutate`，负责传入 Desktop 由主进程补齐的版本信息和请求编号。
- AUTO 在 daydayos 目录执行 `npm test -- --maxWorkers=1 tests/desktop-actions.test.ts tests/session-context-service.test.ts tests/session-command.test.tsx`，3 个文件共 40 项通过。覆盖身份、只读投影、错误回执、压缩预览、下载请求、目标选择、重复提交保护、检查点取消和超时等。协议回执使用隔离测试替身。
- 本页记录分项自动化范围。真实恢复用户文件、撤回用户对话、重新提交模型请求、浏览器下载落盘均未在本组验证中执行。整体验收状态见 [命令对照表](desktop-slash-inventory.md)。

实现见 [会话动作](../../src/features/chat-composer/desktop-actions.ts)、[会话控制](../../src/features/chat-composer/session-controls.ts) 和 [回归用例](../../tests/desktop-actions.test.ts)。

### /stop 分项验证

- CONTRACT 核对官方 Desktop 的 `slash.ts`、`stop-turn.ts`，以及原生 `session_controls.py` 和 `session_ancillary.py`。单次 `process.stop` 由所属会话筛选进程和委派。网关返回 killed、delegations 数量，缺少合法的 killed 数量时显示失败。
- AUTO 执行 `npm test -- --maxWorkers=1 tests/conversations.test.ts tests/domain-api.test.ts tests/background-session-queue.test.tsx`，3 个文件共 92 项通过，`npm run typecheck` 通过。覆盖普通停止按钮隔离、前后台单边失败、空闲会话、失效运行时恢复与断线保护。真实进程停止尚未在本组执行。
- 实现和回归见 [会话控制器](../../src/app/hooks/useConversations.ts)、[网关](../../src/services/gateway/domain-api.ts)、[会话测试](../../tests/conversations.test.ts) 和 [协议测试](../../tests/domain-api.test.ts)。

### /skin 主题适配

对照 Desktop 的 `src/themes/use-skin-command.ts` 和 `presets.ts`，支持 portal、nous、github、catppuccin、everforest、solarized、nous-alt、classic、midnight、ember、mono、noir、slate、cyberpunk 共 14 个内置名称。ares 对应 ember，gold 与 hermes 对应 classic，nous-light 对应 nous。DayDayOS 首次使用和 default 均取 [原始亮色变量](../../src/app/tokens.css)，Desktop 的默认主题可用 `/skin nous` 选取。

[主题命令](../../src/features/chat-composer/skin.ts) 使用本应用的亮色组件变量适配主题，切换背景、面板、文字、悬停和强调色。字体、字号和字号偏好独立。当前范围包含 15 套本地配色，不含 Desktop 深色模式、用户导入的主题和终端的 display.skin 写入。浏览器只保存按 profile 区分的内置主题名。禁用浏览器存储时，该次选择只在当前页面生效。

AUTO 执行 `npm test -- --maxWorkers=1 tests/desktop-skin.test.ts tests/conversations.test.ts tests/domain-api.test.ts tests/background-session-queue.test.tsx`，4 个文件共 96 项通过。[主题回归](../../tests/desktop-skin.test.ts) 通过浏览器 DOM 替身验证 15 套配色的循环、默认值还原、旧名称、无效参数、profile 隔离和禁止存储。实际屏幕的视觉效果与浏览器重载归入整体验收。会话失效判定提取至[独立工具函数](../../src/services/gateway/session-errors.ts)，聊天和后台任务共享该判断，测试无需模拟额外的网关导出。
