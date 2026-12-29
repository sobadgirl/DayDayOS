---
_id: 01MAY10PQ7M37XBA
---
# Hermes Agent 1.x 功能演进与 DayDayOS 接入评估

**截止：2026-12-28 04:30 UTC（纽约 12-27 夜 / 北京 12-28 中午）**  
**范围：v0.23.6 → v1.0.0 → v1.1.2；含所有正式 1.x 版本，不把 canary 或 main 未发布变更算入。**  
**性质：调研、产品建议及静态技术审计，非实施或验收。**

## 0. 先给结论

Hermes 的 1.x 变化不是单纯多了些聊天按钮：它从一个可持续对话的 Agent 工具，发展为拥有**多机器、多 Agent、长任务、主动例行工作、安全权限、插件能力与原生电脑操作**的运行平台。DayDayOS 不需要复制整个官方 Desktop；最有价值的是把这些能力接到自己的工作流里。

建议顺序：

1. **先解决原生兼容及真源：** 新版 projects.db 原生共享、协议和连接识别、安全审批、更新/启动/恢复行为；做好现有 v1.0.0 兼容。
2. **第一批做高频工作闭环：** 主 BOT 的 Bot Chat + teammate 状态、项目共享/群聊变更、任务收件箱、引用某条消息回复、后台工作/目标卡、文件级检查点历史、长会话加载与续聊恢复。这些与现有产品直接契合。
3. **第二批开放能力入口：** 连接/插件卡、模型/账号与审批策略、图片音视频附件、技能市场、明确授权的主动任务建议、记忆更新审核。
4. **第三批做真正的 Desktop 差异：** 机器目录与每台机器状态、系统通知、Quick Entry、原生计算机权限桥、实时语音与进阶浏览器能力。基础可视浏览器工作区已提前纳入 P2。先设计宿主能力与安全模型，别把 Web 客户端伪装成官方 Desktop。
5. **保持 DayDayOS 的优势：** 本地 Markdown、.dbase、协同、项目索引、真实文件和编辑器。官方项目共享/文件历史不是替换这些能力的理由，也不是新的文件同步系统。

**不建议**重做官方 UI、另建 Hermes 会话或调度器、直接操作其 SQLite、更改或打补丁到 Hermes 源码，也不为未发布特性承诺接口。

**2026-12-28 用户确认（P2，规划中、未实施）：** 将 Hermes Desktop 可视浏览器纳入 DayDayOS 正式路线，在沉浸工作区中与文档、数据库并列，允许用户与 BOT 在授权范围内操作同一网页。先接入官方可视浏览器协议与会话路由；独立账号、后台自动化、多机及远程宿主留待后续阶段。详细边界见[可视浏览器工作区规划](browser-workspace.md)。

## 1. 审计依据与版本基线

- 上游：[官方 Releases](https://github.com/NousResearch/hermes-agent/releases)、[v0.23.6](https://github.com/NousResearch/hermes-agent/releases/tag/v0.23.6)、[v1.0.0 Olympus](https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.0)、[v1.1.0 Marquee](https://github.com/NousResearch/hermes-agent/releases/tag/v1.1.0)、[v1.1.2](https://github.com/NousResearch/hermes-agent/releases/tag/v1.1.2)。直接读取 GitHub release API 返回的正文，自 v1.0.0 至 v1.1.2 共 12 个稳定标签（v1.0.0–1.0.8、v1.1.0–1.1.2）。
- v1.0.0 官方整理说明覆盖 v0.23.0 之后所有 0.23.x 补丁，因此其中若干功能在 v0.23.6 已经有协议或实现；不是全部在 12 月 8 日首次出现。v1.1.0 官方说明汇总 1.0.1–1.0.8，避免重复把同一能力算作两次新增。1.1.1/1.1.2 未发布全量整理说明（官方预告并入 1.2.0），以下包括已公开内容和关键契约，不声称遍历全部 PR。
- 本机 Hermes HEAD = `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`（v1.0.0），读取时工作树干净；历史基线 v0.23.6 = `a6d60eda2aa6d0bf59189a79647ca8e35600a141`。最新稳定 v1.1.2 = `d8778557d325`（release notes 12/27，GitHub 在 12/28 02:40 UTC 发布）。未更新本机。
- 对照已读 [产品方向](../PRODUCT.md)、[板块设计](../DESIGN.md)、[功能清单](../FEATURES.md)、[架构](../ARCHITECTURE.md)、[既有 v1.0.0 适配](../qa/hermes-v1-0-adaptation-20261209.md)、[验收记录](../qa/customer-acceptance/completion.md)与本地源码。最新 upstream 源码/契约仅下载到临时目录；未修改上游。
- 证据口径：**已接入** = 找到本地实现/入口；**部分** = 现有基础但新版能力缺口；**未见** = 本轮未找到该入口/调用，不等于遍历全部代码；**后端继承** = 升级 Hermes 后可由 Agent/官方接口取得但未在 DayDayOS 运行验证；**待论证** = 接口/身份/权限尚未核定。优先级 P0 迁移/安全前置、P1 核心体验、P2 增量、P3 远期；不代表已经决定排期。

## 2. 按版本更新（逐版去重）

| 正式版、官方报告日 | 核心/平台变化 | Desktop 与 DayDayOS 特别关注 |
| --- | --- | --- |
| [v1.0.0](https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.0) 12/08 | 后台常驻、等待空闲更新、子 Agent 可续、缓存生命周期、插件迁移和统一 MCP、网关群聊 | 新布局（机/Agent/项目），跨机群聊、编辑群成员、收件箱、远程使用本机、Cloud 自动发现、插件市场、浏览器登录辅助、备份转移、缓存倒计时 |
| [v1.0.1](https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.1) 12/10 | MCP 无账号安装/启停、插件权限同意、Git 路由注入漏洞修复 | 模型统一设置、ChatGPT 连接、紧凑侧边栏、等待状态、更新通道；此版未发完整 Desktop installer |
| [v1.0.2](https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.2) 12/10 | memory provider 外部文件导入白名单及恢复点、Nix 修复 | 补齐 1.0.1 Desktop 各安装包；部分 E2E 例外放行 |
| [v1.0.3](https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.3) 12/12 | 提前准备 compaction、目标阻塞解除自动继续、语音引擎与 STT、插件适配器热更新 | 模型搜索、语音进展播报/答复审批、性能改善；Windows 更新先排空 gateway |
| [v1.0.4](https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.4) 12/13 | 配置写锁/CAS，插件自动更新默认开，Codex 手动压缩改善、停滞目标可清除 | 历史提示词补全、语音实时波形/字幕、机器版本与各自更新、CLI provider 登录与多账户、本机执行开关 |
| [v1.0.5](https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.5) 12/16 | 命名 SSH 机器作为 Agent 设备、视频参考音频/末帧/镜头、插件技能审核控制 | 尺寸变化跟随最新回复且尊重向上阅读，提示音量、侧栏 hover 开关、Codex 配额重置时间 |
| [v1.0.6](https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.6) 12/16–17 | 修复 Cloud relay 手机推送/重启状态、内联图片过大拒绝时保留会话 | 更准确的终端超时说明、图像缩放防止超限 |
| [v1.0.7](https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.7) 12/17 | 本地模型新选项、插件可通过凭据边界使用 Nous provider | 输入框下条建议（幽灵文字、可关）、快速打开/切换聊天 |
| [v1.0.8](https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.8) 12/19 | **跨 Agent 原生项目共享**、cron 错峰、Webhook 批次、shell hook 唤醒、Cloud 并列复制 | 项目共享、颜色预览、桌面背景与强调色 |
| [v1.1.0](https://github.com/NousResearch/hermes-agent/releases/tag/v1.1.0) 12/23 | 上列补丁汇总，Python SDK beta、电脑操作批次、实时语音、断网同一请求续跑、长目标/子 Agent 调度、安全及技能来源调整 | **精确引用回复、状态与目标卡、连接/安装卡、远程 HTML、附件到 slash、独立浏览器页、每 Agent 本机授权、系统通知、插件/技能预览、模型账号、跨项目看板和性能** |
| [v1.1.1](https://github.com/NousResearch/hermes-agent/releases/tag/v1.1.1) 12/24 | 移动端登录响应兼容修复；滚动窗口子 Agent 与费用上限、真实浏览器选择、音视频跨轮次 | 缓存 miss 解释、群成员按机器筛选、预览查找/全选、Linux 更新回滚保护；中间代理重写 UA 可能需要重新登录 |
| [v1.1.2](https://github.com/NousResearch/hermes-agent/releases/tag/v1.1.2) 12/27 | 重复任务推荐实验、跨机器群更省配置、Nous 限额可选 fallback、记忆审核 | **文件历史预览/比较/还原**、回复产物在系统文件管理器定位、带文件变更预览的审批、长行换行、聊天提速；任务完成后重复运行建议仅部分新安装/指标共享用户参与，不是默认全量功能 |

版本发布日期按 release 正文；GitHub 实际 UTC 发布时间可能跨日。源材料为上游官方说明，不以其作者测量直接宣称 DayDayOS 性能。

## 3. Desktop & Webapp 功能矩阵（重点）

### A. 对话、主 BOT 与多 Agent

| 功能/演进 | DayDayOS 当前基础 | 建议及接入面 |
| --- | --- | --- |
| 1.0 原生新版 Sidebar、机器/Agent/项目分组、任意页面 split、Agent Overview、头像 | 已有左栏、BOT 名片/工作台、项目沉浸三栏、快速访问与头像；设计方向不同 | **保留**自己的 UI；只借用多机器标识、后台状态与显式 split 能力；不要恢复已删“进行中”常驻列表 |
| 1.0 群聊网关常驻、增删群成员、单条 BOT 工具记录 | GROUP-01…05 已有同 profile 群创建、分页、发送；尚无完整群成员编辑 | P1 原生 `groups.members.update`（要求 idle hosted room）+ 按能力显示；成员变更保历史，运行时晚响应不串群 |
| 1.0 Waiting on teammates、bot-to-bot；1.1 地址簿与重置后路由修复 | 主 BOT 统一入口有 12/25 方案但未实施；CHAT-24 已有 subagent/process 状态，不等价于 teammate | P1 落实主 BOT 的 Bot Chat、原生 `message_agent` 和 `delegate_task`，区分跨 profile BOT、同 Agent 子任务、普通群；显示 queued/working/waiting/failed 并跳回原会话 |
| 1.0.8/1.1 项目共享，1.1.1/1.1.2 按机器筛群及一键跨机成员 | PROJECT-02 自建成员关系；群列表逐 profile 汇总 | **P0/P1** 先处理第 4 节项目迁移；群用 `groups.list_all`、`groups.peer.reachable`、`groups.peer.seat`，明确需要机器连接与 operator 权限 |
| 1.0 子 Agent 断点续跑/分支；1.1 专家路由、继续原 worktree、可审计验证、滚动并发/费用上限（1.1.1） | CHAT-24 显示背景状态且局部测试；没有完整原生 subagent 控制中心 | P1 复用状态堆栈，按任务进入原生子会话、继续或取消、列分支和耗时；以 `session.worktrees` 等能力回读，避免重跑/重复支出；专家路由作为高级配置 |
| 1.1 精确回复消息/选区 | 当前长消息折叠、@引用、材料投影；未见原生 reply-to | P1 在 UserMessage/AssistantMarkdown/MessageList 加“回复这条”、发送前引用预览、稳定 row 与回跳。引用是一条已发送消息或选区，不是发送时文件材料；须先核对原生保存形态 |
| 1.1.0 前置压缩，掉线后最长 6h 续跑、Goal 250 turn 上限、阻塞解决续跑、卡上操作 | CHAT-04/05 发送恢复、CHAT-15 offset 分页、CHAT-23 上下文用量；无完整 Goal 管理卡 | P1 先承接状态/原生生命周期；暂停、继续、结束、明确 budget；Stop、取消后台任务和结束目标分开，不在客户端重放已受理请求 |
| 1.0 工作时间折叠、1.1 背景结果作为系统通知、等待原因/并行任务名 | ProcessBlock、native-transcript、ComposerStatusStack、PendingRequestsPanel 已部分同类 | P1 对齐新投影类型、执行代次与真实等待缘由；把后台结果当系统事件、不假装人发消息；保用户阅读正文与旧消息锚点 |
| 1.1 历史 prompt 自动补全与下一条建议 | 已有 slash、@、首页任务建议，并无历史/生成式下一条 | P2 `prompt.history.list/add` / `prompt.suggestion`；Tab/右键只采纳为草稿，明确发送才执行；默认可关，下一条建议每次额外模型请求，注意成本和隐私 |
| 1.1.2 缓存 miss 解释（1.1.1 起）与配额、模型权限 | CHAT-23 上下文统计已在，模型选择已有；未见 cache miss 解释 | P2 模型选择/上下文弹层升级为 native cache 计时、原因、配额与 reset；不要自创 token 估值冒充原生 |
| 1.1 长聊/多 Agent 性能，远程压缩与复用 | 50条 offset，60s目录缓存、2并发后台队列、会话切换/草稿有基础 | P0/P1 原生 `before_cursor` + `tool_preview_chars`、后台请求优先级、重连去重、消息窗口/延迟高亮；官方 45k 行 0.75s 是特定测试，不作本地承诺 |

### B. 例行工作、提醒、任务、通知

| 功能 | 当前基础 | 建议 |
| --- | --- | --- |
| 1.0 Inbox 集中承接 cron 运行结果，未读、回复转正常聊天 | BOT 定时任务管理及 run records；普通列表主动排除 cron；首页有受阻看板任务 | **P1** 添加“待处理/收件箱”统一入口，调用原生 `inbox.list/read`，聚合各可读 profile。官方 inbox 前 200 个 run 窗口须注明；回复走原生 session，不造通知 DB 或 cron 会话 |
| 1.1 主动推荐定时任务、保存为暂停、错峰、Webhook 合批、shell 唤醒与无变化静默 | CronJobForm、BotAutomationPanel、历史结果；呆呆与提醒未实施 | P1/P2 先处理现有 cron 的结果和确认；提示确认卡/暂停启动，再考虑主动建议。不经用户同意不保存“建议重复”，且保留关闭开关、原生 delivered/refused/unknown |
| 1.1 看板可用任意 Agent 的项目，配额限制 | BoardsView 与原生一对一绑定，只读为主 | P2 在原生项目迁移之后核对 board.project 关系；可接编辑/评论/派发受限动作，不凭空新增独立任务引擎 |
| Desktop 1.1 系统通知、完成提示音量、未读通知托盘 | 已有应用内状态提示和独立 Electron 开壳；呆呆仅规划 | P2 OS 通知（明确授权、前台不打扰、按 machine/profile/stored ID 去重）；呆呆未来消费同一事件流，不另造事件或重复提醒 |
| v1.1.2 任务完成后建议定时重复；1.1.0 proactive cron 的后续实验 | 现有原生 cron 编辑器可作为审批后落点 | P2 可在后端明确支持时呈现卡片；不复制试验隐私分组或当成全账号普及，不自动执行 |

### C. 文件、预览与生产力

| 功能 | 当前基础 | 建议 |
| --- | --- | --- |
| v1.1.2 文件检查点版本、差异、还原 | FileWorkspacePanel、LiveFileSession、CodeMirror、冲突保护；doc_store 本地索引与日志并非文件版本备份 | **P1** 先在聊天产物与项目文件菜单添加“Agent 修改历史”；见第 5 节。严格使用会话 checkpoint 的原生可用范围；不能声称用户手工编辑全量版本都有历史 |
| v1.1.2 产物定位系统文件管理器 | FileActionsMenu + desktop/preload.cjs 已有 revealInFolder、openPath/openWithApp | **复用**，补齐聊天产物入口与远程路径身份；仅文件真实在当前机器才提供 Finder/Explorer，远程则在对应机器或文件浏览器查看 |
| v1.1.0 远程交互 HTML，1.1.1 文件预览查找/全选，1.1.2 文本软换行 | HtmlPreview/DeliveryBlocks 已有 opaque sandbox、文件编辑搜索、PDF/DOCX/表格/图谱/Canvas 等 | P1/P2 兼容官方安全契约的 remote artifact、查看器 find 和软换行，CSP 禁外网、禁止 same-origin/权限请求；不重做已有丰富的编辑器和数据库视图 |
| 1.1 slash/skill 文件、1.1.1 音视频跨回合附加 | attachments.ts：图片原生附件，其他转 @file；原生文件引用、项目搜索 | P2 `media.attach` / `media.attach_bytes`，模型能力与文件限制、远程上传、防止重复入队；统一 attachments 进 /goal 等命令前核对支持状态 |
| 1.0 Webapp 现场文件预览刷新、项目发现、文件改名 | 本地已有真实文件读写、标签、文档身份/索引、项目重命名删除 | 保留；只增量补齐协议与跨机器文件 scope，文件本体/派生库分别管理 |

### D. 机器、系统与原生 Desktop 宿主

| 功能 | 当前基础 | 建议 |
| --- | --- | --- |
| 1.0 Cloud 机器自动发现、SSH 复用 gateway；1.1 命名 SSH 与 URL/Cloud 终端、独立机器升级 | BackendSwitchDialog、HermesStatusPopover、单活后端；desktop/server.mjs 提供代理 | P2/P3 先统一 MachineRef（backend/connection/profile），账户明确；保留旧后端选择；机器状态/切换之后才做并行机器/同聊天远程设备。休眠机器不被后台轮询唤醒 |
| 1.0 remote Agent 使用本机；1.1 从 machine-wide 权限变为 per-agent consent，审批显示位置/文件范围 | preload 只暴露有限文件选择、打开与诊断、后端切换；共享 vendored user-device 不等于已注册桥 | P3 只 Electron 声明 `device=user`；原生 `device.authorize/cancel/exec/release`，逐 Agent 单次首次许可、可撤销；危险动作仍走原生审批，Web 不假装支持本机执行。见第 6 节 |
| 1.1 操作电脑批次（检查 UI 状态、等待、同一请求执行多步），macOS 无独立 driver | 无完整屏控、截图/浏览器 host；现有 Electron 不是官方宿主 | P3 优先复用官方 runtime 插件、已有授权桥，而非自己开发无约束屏控；分别验证本机/远端/浏览器，macOS 系统权限明确 |
| 1.0 浏览器密码辅助、真实浏览器 profile 与安全表单；1.1 每聊天专用浏览器、1.1.1 选 profile | 这是 HTML/文件预览，不是上游隔离浏览器；无安全登录桥 | **P2（用户确认）** 可视 Browser 页签，先复用 Hermes Desktop 的会话级 preview/drive 协议；P3 再扩展登录授权、独立身份、后台及多机。不把 cookies、密码、验证码抄到对话或 DayDayOS 存储；页面会话归属不等于账号完全隔离；拒绝通用 IPC |
| 1.1 Quick Entry 可选窗口截图附件、直播语音/听写 | `useDictation` 录音 → /api/audio/transcribe，120s 录制上限；非实时 | P2 先实时字幕波形和无误发草稿；P3 才全局快捷入口/窗口选择与 GPT-Live 等 voice chat，按宿主许可及 provider 可用性 |
| 1.0 后台启动、空闲更新、备份转移；1.1 多机更新/Cloud 并列导入、crash 提示 | desktop/main.mjs、hermes.mjs、脚本、builder mac/win/linux 配置，本地 release/mac-arm64 产物目录；独立正式安装交付未验证 | P0 将 DayDayOS 自身更新与 Hermes runtime 更新区分，保活动会话/可恢复，显示版本与日志。不自动调用上游升级；先检查迁移与备份，Cloud copy 要保持权限与暂停的任务 |

### E. 能力管理、安全与扩展

| 功能 | 当前基础 | 建议 |
| --- | --- | --- |
| 1.0 统一 MCP 目录入口；内置 catalog 移除，1.1 自定义 MCP 对话内安装/状态/禁用/删除、每 Agent 应用权限 | 已做 410 降级、MCP/HostedConnectors，BOT 工作台连接 | P0/P1 *不要重新复活 catalog*；接原生能力安装和 form elicitation；确认卡显示真实账号/接收人、未知写入结果禁止盲重试 |
| 1.0 Hermes Market、插件背景安装、1.1 权限审阅/自动更新、技能预览/撤销名单 | 已有安装技能详情/文件编辑/防 Agent 修改开关；欠原生市场入口 | P2 在 BOT 技能页提供原生 Market（预览代码来源/权限/扫描结果），保持用户控制；禁止回用 skills.sh、ClawHub；撤销技能禁止执行 |
| 1.1 Provider 登录/多账号/模型 fallback/quota，1.1.1 音视频，1.1.2 Nous 限额 fallback | 默认模型选择与 profile 设置；没有完整 auth health 控制 | P2 复用 `provider.auth.status/refresh`、auth change、原生账户/配额信息；高级选项单独展示，绝不把 provider key 放进前端 |
| 1.1 allow/ask/deny 任意工具、仅各用户可答的审批与 shared-chat 限制 | 原生审批/澄清、部分受阻聚合 | **P0** 让审批目标、账号、机器、文件范围、规则生命周期可见；P1 安全策略设置及变更预览。原生 `approval.save_rule` 只记录过期请求的规则，不重跑它；`/approvals preapproved` 官方说 TUI/Desktop 尚无入口，不当支持 |
| 1.1.2 待审核记忆变更与 Guarded 文件审批显示差异 | BOT 工作台原生记忆文档编辑、日志等；未见审核 UI | P2 优先核对对应插件/后端契约与 capability，再在记忆 Tab 显示待审、diff、接受/拒绝；不得另建记忆权威库或把系统审核伪成交付 |
| 1.0 插件 API、1.1 Python SDK beta、插件聊天 overlay、plugin.request | DayDayOS 官方插件扩展 doc_store/会话/Hub，旧 register(ctx) | P0 现有插件兼容检查；P2 用 SDK TestHost/公开 contract 避免耦合内部函数；整合新卡片/插件能力要逐个核验，Web 不承诺 Desktop 插件嵌入/原生窗口能力 |
| Mac/Win/Linux 安全、密码掩码、Git 路由、下载/文件预览限制 | 当前路径边界、凭据不可编辑、禁同源 iframe | P0 确认新安全默认 & 回归。维护文档记录权限，留证据不留秘密，比 UI 追齐更重要 |

## 4. 最大架构变化：共享项目不是原来的 owner/member

**已核对源码。** 最新 [projects_db.py](https://github.com/NousResearch/hermes-agent/blob/v1.1.2/hermes_cli/projects_db.py) 将项目迁为每台机器共享 `<host_root>/projects.db`，用 `project_agents` 表记录 attached profiles；原 per-profile 库按迁移机制导入并尽可能维持 ID；active project 按 profile 存。 [methods_projects.py](https://github.com/NousResearch/hermes-agent/blob/v1.1.2/tui_gateway/methods_projects.py) 提供 `projects.set_agents`；参数 `{profile?, id, agents: string[]}`，是整个集合替换且至少一名 Agent，删除某 Agent 时也清其对此项目的 active 指针。当前 schema 的 ProjectInfo 新增 `agents`，没有新的独立 owner 字段。

而 DayDayOS `src/services/state/project-members.ts` 将成员存在 owner 的 `ui_meta['daydayos'].projectMembers[projectId]`；`src/app/App.tsx` 及 `src/domain/types.ts` 的项目 owner 决定项目/成员两种入口、文件权限和 query 路由。不能简单把 agents 当作旧 member；更不能只换一个字段直接让项目 owner 消失，也不能直接用 SQL 更新。

建议做有向兼容：

1. **只读扫描**：以 backend/machine + native project ID 为标识，发现新版多个 profile 返回同一实际项目时折叠成一个对象；验证同 ID 路径与冲突，防止重复卡片/索引/看板。
2. **语义决策先于迁移**：用户原来区分 owner 和 member，并规定 member 不是自动授权或调度。原生共享为真实 attached profile/可见性，可能改变工作上下文。若业务仍须负责人，可保留单独的展示责任角色（是否保留由用户确认），不能以旧元数据复制出两套成员真源或把展示负责人当权限。
3. **双版本适配**：v1.0.0 沿用原元数据；支持新 schema 则以原生 agents 为共享关系真源；区分旧数据遗留与当前分享；不能自动把全历史成员升级成可见项目。
4. **明确映射/确认**：对每个项目生成 owner + 旧 members → proposed agents 差异；旧 owner 永远不会被默认移除。读取原生集合并发冲突策略；执行完整替换会删遗漏项，出现不确定结果先回读，非盲重试。
5. **工作流验收**：同机两 Agent 看到同一 ID/根；改名、移除成员、原 owner 改变/失效、会话 cwd、项目 pinned、DB 文档根与本机索引、备份恢复；看板绑定保持一份，互不串 profile。新版不支持跨机器项目同步这一结论不能从 sharing 推导；DayDayOS Hub 继续负责它的独立协同设计。

## 5. 文件历史与上下文的具体接法

- 最新 [file-history.ts](https://github.com/NousResearch/hermes-agent/blob/v1.1.2/apps/desktop/src/store/file-history.ts) 把文件历史明确归属到修改文件的**那个聊天的 checkpoints**。使用 `rollback.file_history`、`rollback.file_restore`，通过原聊天 profile/机器/runtime session 解析路由；restore 携带读取时的 current_hash；不匹配拒绝覆写。原生返回 enabled、versions(hash/reason/timestamp)、当前 hash 与可选 diff/image/text。
- DayDayOS 保留文件编辑器组件，给 FileActionsMenu / 消息产物增加历史入口；无活跃 runtime 或无 checkpoint 明确提示“不支持此文件的 Agent 历史”，read-only 预览先行。与 LiveFileSession 的 dirty、协同编辑、文件引用、当前 hash 冲突检测合并：有未保存稿先解决；恢复写入由原生执行，刷新编辑读取 baseline 和 doc_store 缓存，不能擅自清草稿。原生仅批准文件级 restore，不触发整段会话 rollback。
- 这不取代 DayDayOS 的 .dbase、文件日志、Hub/Yjs 协同或全文件树版本系统；恢复一份 .md 涉及 metadata/reference 时，再按现有文件索引协议刷新。全局历史与用户每次手工编辑版本可另规划，不称本次官方 checkpoint 已解决。
- `CHAT-22` 发送时材料结构历史缺口：最新 OpenRPC 没看到 `context_references_v1` 字段，不足以证明上游没有另一个消息 display_metadata 接口；目前不能宣布恢复。单独走官方源码/插件钩子核对路线，若无正式权威持久化仍使用现有全文降级。
- 精确引用回复与文件引用有不同语义，分别验收；不要重用临时本地路径、今天的文件正文或拼写字符串假充历史。

## 6. 技术迁移实施建议（不是立即升级）

### 6.1 切入点与真实契约

用 [v1.1.2 OpenRPC](https://github.com/NousResearch/hermes-agent/blob/v1.1.2/apps/shared/src/gateway-contract.openrpc.json) 和本机两个稳定 tag 的同一文件做集合比较，不是仅阅读发布标题。契约的 `methods` 与 `x-canonical-methods` 是两个列表，不能简单相加当作总 RPC 数；结果字段也可能变，不能只核对名字。

- 0.23.6→1.0.0：发现 `groups.members.update`、`vault.update` 等方法；canonical 新 `client.hello`、`prompt.resume_queue`、`session.worktrees`；四个 device server requests。Inbox 的 `inbox.list/read` 在 0.23.6 contract 已存在，所以 v1.0 说明是这段版本窗口的集成变化，不是 v1.0 首次新增 RPC。
- 1.0.0→1.1.2：新增（去重）`approval.save_rule`、`groups.list_all`、`groups.peer.reachable/seat`、`media.attach/attach_bytes`、`projects.set_agents`、`provider.auth.status/refresh`；canonical 中还有 `prompt.history.add/list`、`prompt.recheck_detached_hold`、`rollback.file_history/file_restore`。新通知 `model_catalog.changed`、`prompt.suggestion`、`provider.auth.changed`；新 server request `plugin.request`。具体参数和返回结果需按 tag 固定。
- 本地已经从 Hermes 复制共享代码和 selected Desktop 源码（12/09 当轮 42 个文件证据），`scripts/sync-hermes-vendor.mjs` 为正式同步入口。先在隔离副本跑差异核对，更新清单、接口 type 与 license notices，不直接引用上游运行目录，不假设换 shared 包就会自动渲染新功能。
- 原生 RPC/公开 HTTP/TUI API 优先，其次现有插件机制。若接口不存在或内部，明确降级，不直接操作 Hermes DB/源码。Beta SDK 不强制本轮重写 DayDayOS 插件，且旧 `register(ctx)` 在 v1.1 已标为新插件 deprecated，旧内部 import 兼容期应标记并拆除不稳定依赖。
- 关键位置：`src/services/gateway/domain-api.ts`（sessions/groups/projects）；`src/services/state/project-members.ts`；`src/features/chat-composer/`、`chat-messages/`、`bot-automation/`、`connections/`；`src/components/FileWorkspacePanel.tsx`、`LiveFileSession.tsx`；`desktop/main.mjs`、`preload.cjs`；`plugin/dashboard/plugin_api.py` 等本地插件。
- 变更默认：cron 主动建议、插件自动更新、提示词建议、Goal 上限、终端 secrets 不再注入、LSP 默认关、remote relay wss、skills.sh/ClawHub 移除、旧 dashboard 迁移。核对当前部署/Hub/授权影响，不随新版本自动改用户已有配置。

### 6.2 推荐里程碑与验收

| 阶段 | 交付 | 验收/风险门 |
| --- | --- | --- |
| M0 / P0 兼容基线 | 无写入预检、固定 v1.1.2 隔离运行对比/现有 v1.0.0 fallback；识别 capabilities/项目共享语义、安全 token 与连接默认变更；先隔离数据备份恢复 | 原生读回、升级前后项目ID/会话/插件/文件/cwd 不丢；对照旧基线、plugin 与 vendor 测试，失败可回滚；不得直接更新真实 Hermes |
| M1 / P1 工作连续性 | 项目共享只读去重及经确认的迁移、主 BOT/teammate 状态、群编辑、消息引用、Goal/后台状态、游标分页 | 两 profile 同项目、异步晚到/断线恢复、运行中/失败/取消、保稿、共享同 ID、不重复发送；45k 行模拟及约束网络实测（单次样本不能外推） |
| M2 / P1 主动/文件闭环 | 运行结果 Inbox、回复续聊、文件级历史和对比（还原按原生审批与 hash） | independent profile read watermark、取消/失败/静默、同一个结果不重复通知、未保存稿不被覆写、版本不可用合理提示、索引回读 |
| M3 / P2 能力管理 | MCP/插件/模型账户、权限配置、附件、记忆审核、提示建议、任务建议、看板管理、基础可视浏览器工作区（用户确认） | 账号/身份路由、拒绝/过期审批、未知结果不重试、token 不泄漏、插件扫描、可关闭高级项 |
| M4 / P3 原生 Desktop | 多机器、通知/快捷入口、实时声音、浏览器独立登录身份/后台及跨机能力、屏控 & device bridge 的接入研究/原型 | 仅宿主按需启用；每 Agent 首次/撤销授权，机器身份及范围；Mac/Win/Linux 分平台验；Web fallback 不伪造。呆呆从同一已验证事件流取数据 |

每批遵循根 AGENTS：文档范围 → 定向 CONTRACT/STATIC/AUTO → 必要 typecheck/build → 真后端与真实 UI；已有失败证据不改写。所有新功能默认先做明确可见的状态与降级，不把设置/实验默认带进用户生产环境。工期暂不报价，需先做 M0 数据迁移和新系统契约的小样闭环。

## 7. 核对完成情况与限制

- 本次进行了 12 个稳定发布正文阅读、Git 只读标签核对、两个版本区间 OpenRPC 对照、最新项目存储/RPC、Inbox / file-history / prompt-suggestion 关键 Desktop 源码和现有 DayDayOS 代码及文档对照。
- 本次记录是调研与建议：未修改本机 Hermes 源码、配置、会话、用户数据，未运行升级，未实现或验收新功能。未跑全量测试，因为没有应用代码改动。
- 官方 v1.1.2 部分 release E2E 报告有 waived tests；不能把稳定发布当作所有部署/更新路径均已验。远程 Webapp 新窗口额外连接旧服务是官方明确已知问题（[PR #177635](https://github.com/NousResearch/hermes-agent/pull/177635) 指向下一版修复）。
- 后续验证的重点：projects 共享迁移/owner 角色究竟怎么保留；MCP/记忆审核与 Goal/引用回复的完整 payload/schema；后台收件箱回读；DayDayOS Electron 配置/真正安装验收；许可、网络和远端机器对媒体/屏控的实际影响。

进一步阅读：[官方 1.0→1.1.2 diff](https://github.com/NousResearch/hermes-agent/compare/v1.0.0...v1.1.2) · [0.23.6→1.0.0 diff](https://github.com/NousResearch/hermes-agent/compare/v0.23.6...v1.0.0) · [固定 tag 的 Desktop README](https://github.com/NousResearch/hermes-agent/blob/v1.1.2/apps/desktop/README.md) · [官方 SDK 指南](https://hermes-agent.nousresearch.com/docs/developer-guide/plugins/sdk-guide) · [Inbox store](https://github.com/NousResearch/hermes-agent/blob/v1.1.2/apps/desktop/src/store/inbox.ts) · [Prompt suggestion store](https://github.com/NousResearch/hermes-agent/blob/v1.1.2/apps/desktop/src/store/prompt-suggestion.ts)。
