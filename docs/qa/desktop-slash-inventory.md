# 官方 Desktop 斜杠命令逐项核对

当前实现见[逐项接入结果与限制](desktop-slash-results.md)。下表保留修改前的状态。

本机官方 Hermes Agent 提交 `d8778557d3`。以下为本轮开始时的源码对照。[交付结果与测试边界](desktop-slash-results.md)。

官方 Desktop 的 37 条手写主命令包括 33 个客户端动作、2 个选择器、1 个专用 RPC 和 1 个显式后端命令。再从注册表补出 24 个后端主命令。合并别名并排除当前版本已退役的名称后，共 58 个主命令、15 个别名。每个 BOT 返回的技能、插件、快速命令及配置开关随运行时变化，数目另计。

## 比较方法

1. 只读检查本机官方仓库。以 `apps/desktop/src/lib/desktop-slash-commands.ts` 的手写表及其别名为优先，再取同目录 `desktop-slash-registry.json` 中其余名称。Python 的 `hermes_cli/commands.py` 提供别名、子命令约束与迁移名。最后检查 Desktop 专有的禁用项。以会话实际返回的 `commands.catalog` 判断退役、技能冲突和动态可见性。
2. 逐一查看 `apps/desktop/src/app/session/hooks/use-prompt-actions/` 下的 `slash.ts`、`slash-desktop-commands.ts` 和 `slash-session-commands.ts`。界面动作和选择器由客户端执行；后端命令先受参数限制，再按原生契约分发。插件、技能、别名和普通消息保留各自的提交协议。
3. DayDayOS 调整前的证据来自 [路由](../../src/features/chat-composer/completion.ts)、[输入框](../../src/features/chat-composer/ChatComposer.tsx)、[服务](../../src/features/chat-composer/service.ts)、[会话所有者](../../src/app/hooks/useConversations.ts)、[会话控件](../../src/features/chat-composer/session-controls.ts)和[对话宿主](../../src/components/ChatView.tsx)。客户端动作只登记了 new、stop、model、reasoning、help、palette。已路由表示存在执行路径；部分表示仅覆盖某些行为；缺入口表示输入框尚未将该动作连到对应处理器。此表依据源码，真实网关、布局及验收结论另记。

## Desktop 手写命令

主命令与别名共用一行。当前网关返回退役提醒时，提醒优先。输入别名需要区分会话和目录版本，`/clear` 在 Desktop 归到 `/new`。

| 主命令与别名 | 官方执行方式 | 改动前 | 对齐所需的行为或现成能力 |
| --- | --- | --- | --- |
| `/new`、`/clear`、`/reset` | `action · new` | 部分 | 新草稿已有入口，需核实可选标题及同 BOT 和工作目录。 |
| `/stop` | `action · stop` | 部分 | 已有停止回复；检查 session.interrupt 与 process.stop 的组合和空闲后台任务。 |
| `/branch`、`/fork` | `action · branch` | 缺入口 | 可复用回复分支，按当前会话最后一条可分支消息定位。 |
| `/yolo` | `action · yolo` | 缺入口 | 官方为当前会话的审批策略开关，需按原生权限范围和回执更新。 |
| `/reasoning` | `action · reasoning` | 部分 | 已接会话强度与草稿；需核对裸命令、显示开关和全局参数。 |
| `/wake` | `action · wake` | 缺入口 | 需要唤醒词监听、设备权限、运行状态及断开清理。语音转写只覆盖手动录音。 |
| `/handoff` | `action · handoff` | 缺入口 | 需连接官方平台选择、会话属主和投递结果。 |
| `/profile` | `action · profile` | 缺入口 | 可复用 BOT 目录与草稿选择，不能改写已有会话的 profile。 |
| `/skin` | `action · skin` | 缺入口 | 可复用主题偏好，需区分两端可选主题名。 |
| `/title` | `action · title` | 缺入口 | 现有会话标题组件；Desktop 有参数调用 session.title，无参数委托执行器。 |
| `/help` | `action · help` | 部分 | 已打开命令菜单；需要按参数查找及区分技能。 |
| `/browser` | `action · browser` | 缺入口 | 官方 browser.manage；连接和断开只用于本机连接，先检查状态与能力。 |
| `/journey`、`/learning`、`/memory-graph` | `action · journey` | 缺入口 | 需要可浏览的原生记忆、技能关系图与历史时间线。 |
| `/memory` | `action · memory` | 缺入口 | 裸命令和 pending 由界面审阅；其它子命令官方调用执行器。 |
| `/model` | `picker · model` | 部分 | 已接模型选择及新会话临时设置；官方通过选择器提供，目录标记 hidden。 |
| `/resume` | `picker · session` | 缺入口 | 已有会话列表和切换能力；按名称或 ID 搜索，定位到正确 BOT。 |
| `/compress`、`/compact` | `action · compress` | 缺入口 | 设置面板已有压缩。Desktop 使用 session.compress，需校验主题、超时和历史刷新。 |
| `/btw` | `action · btw` | 缺入口 | prompt.btw 回复先给任务号，异步 btw.complete 需回到原会话。 |
| `/bg`、`/background` | `action · background` | 缺入口 | prompt.background 创建后台轮次，结果由 background.complete 送回。 |
| `/undo` | `action · undo` | 缺入口 | 原生 rewind，需快照版本、目标轮次和回填原提示。 |
| `/retry` | `action · retry` | 缺入口 | 按原始输入撤回再提交，需回执确认、附件和避免重复执行。 |
| `/steer`、`/s` | `action · steer` | 缺入口 | 沿用回复中引导控件与 session.steer，核对已投递、被拒及排队状态。 |
| `/queue`、`/q` | `action · queue` | 缺入口 | 沿用输入队列和 prompt.submit；核对无参数列表、忙碌排队和空闲提交。 |
| `/pet` | `action · pet` | 缺入口 | 依赖 Desktop 吉祥物目录、展示宿主与偏好。 |
| `/hatch`、`/generate-pet` | `action · hatch` | 兼容项 | 当前网关已迁移到 /pet hatch。旧版进入生成器。 |
| `/rollback` | `action · rollback` | 缺入口 | rollback.list、rollback.diff、rollback.restore；恢复后重新读取会话与文件。 |
| `/agents`、`/tasks` | `action · agents` | 缺入口 | 已有后台工作显示。官方读取 subagent.list、process.list，按真实运行时过滤。 |
| `/config` | `action · config` | 缺入口 | config.get key=full 后仅投影可展示字段，排除凭据与原始机密配置。 |
| `/history` | `action · history` | 缺入口 | 已有会话历史分页。官方用 session.resume 快照显示用户与助手记录。 |
| `/save` | `action · save` | 缺入口 | session.export 按格式及脱敏要求导出，文件由客户端保存。 |
| `/backup` | `action · backup` | 缺入口 | 只开放 export、import；需官方档案接口、文件选择、确认与导入结果。允许的首参数：`export, import`。 |
| `/export` | `action · export` | 兼容项 | 当前网关已迁移至 /backup export。旧后端保留原档案导出入口。 |
| `/import` | `action · import` | 兼容项 | 当前网关已迁移至 /backup import。旧后端保留原档案导入入口。 |
| `/timestamps`、`/ts` | `action · timestamps` | 缺入口 | 需同步消息和 /history 的时间显示及开关状态。 |
| `/palette` | `action · palette` | 已有 | 上轮已打开命令搜索，官方打开桌面命令面板。 |
| `/status` | `rpc · session.status` | 已路由 | session.status 读取本会话状态，包括会话 ID。检查无目录项时的发现和执行。 |
| `/skills` | `exec` | 已路由 | 按 Desktop 子命令白名单执行。允许的首参数：`pending, approve, reject, diff, approval`。 |

## 注册表派生的后端命令

以下条目全部沿用 Desktop 的普通执行通道。DayDayOS 调整前已按 `commands.catalog` 发现列表进入 `slash.exec`，并解析显示输出、回填及启动消息的区别。接线依据不涵盖每一条指令的权限、模型成本、服务端启用状态或实际执行结果。

| 主命令与别名 | 网关声明的用途 | 改动前 |
| --- | --- | --- |
| `/approvals` | 查看或设置危险命令的持续审批模式 | 已路由 · exec |
| `/approve` | 批准待审批命令 | 已路由 · exec |
| `/autoprune` | 设置旧会话自动清理 | 已路由 · exec |
| `/billing` | 查看账户余额与套餐，按参数充值或升级 | 已路由 · exec |
| `/blueprint`、`/bp` | 从蓝图模板创建自动化 | 已路由 · exec |
| `/bundles` | 列出可合并调用多项技能的技能包 | 已路由 · exec |
| `/context`、`/ctx` | 检查令牌用量、上下文组成、压缩与吞吐量 | 已路由 · exec |
| `/debug` | 生成诊断或按请求上传报告，保留官方隐私提示 | 已路由 · exec |
| `/deny` | 拒绝待审批命令，可说明原因 | 已路由 · exec |
| `/diff` | 查看工作目录的 Git 变更 | 已路由 · exec |
| `/goal` | 设置或管理持续目标 | 已路由 · exec |
| `/init` | 为当前仓库生成或更新 AGENTS.md | 已路由 · exec |
| `/learn` | 根据描述、路径、网页或当前对话学习可复用技能 | 已路由 · exec |
| `/loop` | 按指定间隔反复执行任务 | 已路由 · exec |
| `/moa` | 按多助手预设运行一次，完成后恢复模型 | 已路由 · exec |
| `/pause` | 全局暂停或恢复新任务 | 已路由 · exec |
| `/personality` | 选择预设人格 | 已路由 · exec |
| `/plan` | 起草实现计划并保存在原生计划目录 | 已路由 · exec |
| `/refine` | 回顾当前对话并沉淀记忆或技能 | 已路由 · exec |
| `/review` | 启动独立子代理审阅当前工作 | 已路由 · exec |
| `/suggestions`、`/suggest` | 处理自动化建议 | 已路由 · exec |
| `/usage` | 检查令牌用量和额度，按条件兑换重置 | 已路由 · exec |
| `/version`、`/v` | 显示 Hermes Agent 版本 | 已路由 · exec |
| `/whoami` | 显示当前账号的命令访问权限 | 已路由 · exec |

## Desktop 自身限制的名称

官方表中的禁用分类决定入口位置。别名与主命令在下表合并。这里同时计入 TypeScript 为终端显示项和拼写提示追加的名称。明确限制到某个子命令的情况应进一步按首参数判断。

| 官方限制原因 | 名称及别名 |
| --- | --- |
| `advanced` | `/curator`；`/fast`；`/insights`；`/kanban`；`/reload` |
| `composer-voice` | `/voice` |
| `messaging` | `/mute`；`/restart`；`/sethome`；`/start`；`/topic` |
| `settings` | `/login`；`/pets` |
| `terminal` | `/busy`；`/copy`；`/cron`；`/density`；`/details`；`/discard`；`/footer`；`/image`；`/logs`；`/mcp`；`/mouse`；`/paste`；`/platforms`；`/plugins`；`/prompt`、`/compose`；`/quit`、`/exit`；`/redraw`；`/rewind`；`/statusbar`、`/sb`；`/tools`；`/toolsets`；`/update`；`/verbose`；`/worktree` |

## 迁移名与动态扩展

官方后端返回 `retired` 时，先展示迁移建议。以下为本机 `RETIRED_COMMANDS` 逐项读取结果。迁移目标有些是 CLI 或平台功能，保留原生适用范围。

| 旧名称 | 官方替代调用 |
| --- | --- |
| `/battery` | `/statusbar battery` |
| `/codex-runtime` | `/model --runtime` |
| `/commands` | `/help` |
| `/egress` | `/status` |
| `/export` | `/backup export` |
| `/focus` | `/verbose focus` |
| `/gateway` | `/platforms` |
| `/generate-pet` | `/pet hatch` |
| `/hatch` | `/pet hatch` |
| `/hb` | `/loop … --later --forever` |
| `/heartbeat` | `/loop … --later --forever` |
| `/import` | `/backup import` |
| `/indicator` | `/statusbar indicator` |
| `/platform` | `/platforms` |
| `/proactive` | `/loop` |
| `/reload-mcp` | `/reload mcp` |
| `/reload-skills` | `/reload skills` |
| `/session` | `/resume` |
| `/sessions` | `/resume` |
| `/set-home` | `/sethome` |
| `/snap` | `/backup snapshot` |
| `/snapshot` | `/backup snapshot` |
| `/subgoal` | `/goal add` |
| `/subscription` | `/billing upgrade` |
| `/switch` | `/resume` |
| `/topup` | `/billing topup` |
| `/upgrade` | `/billing upgrade` |

## 统计口径与例外

本机当前命令表里，37 个手写主命令中有 3 个由后端给出迁移提示。其余 34 个里面，26 个缺少输入框入口，5 个只覆盖部分参数或操作，1 个已能打开面板，2 个走原生执行路径。再加 24 个由注册表补出的主命令，共 58 个可用主命令。15 个别名另计。Desktop 自身限制的 40 个名称单列。

[命令表](../../src/vendor/hermes-desktop/lib/desktop-slash-commands.ts)指定客户端动作的归属，[路由](../../src/features/chat-composer/completion.ts)和[发送](../../src/features/chat-composer/ChatComposer.tsx)分别决定用户能否发现和执行。调整前，缺少目录项的命令在进入 Desktop 处理分支前会被筛掉，少数显式接入的本地动作除外。专用 RPC 也可能受此影响。

## 复核入口

- 通过只读方式比较官方 Desktop 命令表与[本地副本](../../src/vendor/hermes-desktop/lib/desktop-slash-commands.ts)。核对 JSON 注册表的每个键都归入一行主命令或别名，并关注命令表覆盖注册表分类的例外。
- 对换 BOT、重连、草稿转会话重复读取原生目录。已移除的技能不能沿用上个 BOT 的展开内容，退役名称只给替代建议。
- 对本地动作、后端 RPC、普通执行、技能四种路径分别核对调用次数和 owner。异步任务应读回最终结果；写入结果不明时先查询状态。
