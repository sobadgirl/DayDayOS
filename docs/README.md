# 项目文档索引

[Windows Desktop 打开数据库与助手 AI 服务](qa/windows-desktop-base-bots.md)覆盖同名数据库、为单个助手接入服务和从另一个助手导入。Windows 可执行程序、安装包和隔离协议验证分别记录。

[官方命令表与当时缺口](qa/desktop-slash-inventory.md) → [本轮接入结果、命令用法与边界](qa/desktop-slash-results.md)。


**Desktop 内置 Hermes**　[本地构建、CI 和复测](desktop-runtime.md) · [运行包与真实启动结果](qa/desktop-runtime-20261230.md) · [原 Windows 安装问题](qa/windows-desktop-utm-20261230.md)

2026-12-30 · [聊天输入框对齐 Desktop](qa/composer-native-20261230.md)　提及其他 BOT、选择文件夹、常用提示排版和新对话首条 `/goal`。

**2026-12-30 · 桌面首次设置、已有模型与示例对话**　[使用步骤](USER-GUIDE.md#第一次在这台电脑上使用) · [设计](DESIGN.md#桌面首次设置) · [本机安装与模型配置](ARCHITECTURE.md#桌面首次设置) · [SETUP-01 证据和限制](qa/desktop-setup-20261230.md) · [Windows 11 安装验收](qa/windows-desktop-utm-20261230.md) · [早期调研](proposals/first-run-and-provider.md)

**2026-12-30 · 同时打开多份文件**　[使用说明](USER-GUIDE.md#浏览与编辑文件) · [保留规则与恢复](ARCHITECTURE.md#文件标签的内存与恢复) · [30 个文件的对照和验收结果](qa/file-tabs-memory-20261230.md)

**2026-12-30 · 打开并连接 DayDayOS**　[用户操作](USER-GUIDE.md#打开-daydayos) · [装机标准、连接决策与验证边界](proposals/daydayos-connection.md) · [验收场景 A06](qa/customer-acceptance/test-matrix.md#a06)。

**2026-12-30 · Windows 图标与文件打开**　[文件报错处理](USER-GUIDE.md#打开或保存文件时遇到提示)与[验证记录](qa/win-icon-file-errors-20261230.md)。Windows 实机验收待做。

**新电脑从这里开始。** 只有 [DayDayOS Doctor](../skills/daydayos-doctor/SKILL.md) 也能请本机助手准备环境，先装好 Hermes Agent，再安装 DayDayOS。见[使用指南](USER-GUIDE.md#先让-doctor-帮你)和[装机验证](qa/daydayos-doctor-bootstrap-20261228.md)及 [Windows 命令检查](qa/daydayos-doctor-powershell-20261230.md)。

**2026-12-29 · Desktop 本机认证**　连接允许免登录的本机 Hermes 时，Desktop 可在需要时自动建立窗口会话。见[连接与重试](USER-GUIDE.md#desktop-本机认证)、[认证流程](ARCHITECTURE.md#desktop-本机静默认证)及[验证范围](qa/local-webapp-auth-20261229.md)。

**2026-12-29 · 本机读取与 Hermes 保存**　Desktop 直接读取经 Hermes 授权核对的本机文件，所有端都通过 Hermes 保存。参见[本机和远程文件](USER-GUIDE.md#本机和远程文件)、[完整 HTML 预览](USER-GUIDE.md#查看完整-html-网页)及[本轮验证与限制](qa/html-full-20261229.md)。

**2026-12-29 · PowerPoint 预览、动画放映与本机编辑**　Desktop 本机预览不设文件总大小上限。符合条件的本机 PPTX 可手动保存，原件和导出结果均不得超过 100 MiB。见[使用说明](USER-GUIDE.md#查看-powerpoint-幻灯片)和[验收场景](qa/customer-acceptance/test-matrix.md#f13)。

**文件功能的版本说明**　上述文件读写与 PowerPoint 行为以当前源码为准。已安装的录屏版是中间版本，只有本机 HTML 可不限大小直接读写，PPTX 当时由 Desktop 直接写回。实际部署与验证以[本轮记录](qa/html-full-20261229.md)为准。

历史资料保留[早期选型](proposals/ppt-desktop.md)、[首轮预览](qa/ppt-preview-20261229.md)和[旧引擎大文件测试](qa/ppt-large-20261229.md)。

**2026-12-28 原生适配阶段记录**　[Hermes v1.1.2 原生兼容、项目共享迁移方案及验证](proposals/hermes-v112-native-adaptation.md)。当时优先兼容已有工作流，暂缓重启 Gateway 和打包 Desktop。次日单独确认增加上述文件预览，沿用现有 Hermes 文件接口。

**2026-12-28 用户确认纳入 P2**：[可视浏览器工作区规划](proposals/browser-workspace.md)，人与 BOT 在沉浸工作区共用可视浏览器，先验证官方会话级交互协议和宿主权限；未实施。

**2026-12-28 Hermes 1.x 能力升级调研**：[逐版更新与 DayDayOS 接入评估](proposals/hermes-1x-capability-audit-20261228.md)，对照 v0.23.6、v1.0.0 至 v1.1.2 正式发布、官方契约及本地代码；是调研和候选路线，尚未实施。

**2026-12-09 Hermes Agent `v1.0.0` 适配与源码红线对齐**：`~/.hermes/hermes-agent` 已恢复为纯正上游 `v1.0.0`（commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`），根 [AGENTS.md](../../AGENTS.md) 已明确“严禁改动任何 Hermes 源码”。DayDayOS 完成 Desktop 共享代码重同步（42 文件 0 差异）、HTTP `410` MCP 目录移除适配、`commands.catalog.retired` 退役斜杠命令、v1.0 转录投影（`model_only` / `content_refused` / `failed_turn` / `has_more`）适配及 `vitest`（111 文件 1311 通过；`DepartmentManager.test.tsx` 14 项历史跳过）/`typecheck`/`build`/`plugin` 构建验证；详见[Hermes v1.0.0 适配说明](qa/hermes-v1-0-adaptation-20261209.md)。

2026-11-21 当前界面增量把 BOT 工作台拆为默认 SOUL、独立记忆、独立日记和根目录其它文件，并把全局文件、BOT文档、技能文件、项目、会话与沉浸统一到唯一 `FileWorkspacePanel`。对应FEATURE:BOT-14 / R-BOT-10 / B11与BOT-12 / R-BOT-08 / B09，见[BOT文档栏目](qa/customer-acceptance/bot-document-tabs-20261121.md)。

同日[BOT技能文件工作区](qa/customer-acceptance/skill-file-workspace-20261121.md)保持技能卡片网格、“查看详情”后的竖排清单与“概述 / Skill / 文件”层级；[快速访问与项目文件混排](qa/customer-acceptance/quick-access-and-project-files-20261121.md)对应NAV-05 / R-NAV-03 / N04、FILE-09 / R-FILE-06 / F09。测试源码已同步，但用户要求本轮暂不运行统一测试。

同日[BOT名片预览](qa/customer-acceptance/bot-preview-dialog-20261121.md)将目录卡片收敛为先看浅色名片，再以唯一“查看详情”进入全屏工作台。名片只承载身份、职责、真实模型/技能/会话和 BOT ID，文件、技能、项目、设置等由工作台 Tab 承载；不再保留概述封面、长页滚动或吸顶。对应FEATURE:BOT-13 / R-BOT-09 / B10，最终统一回归待执行。

2026-11-20 上一交付增量：[可信发送时材料：原问题、材料与回复分层](qa/customer-acceptance/material-provenance-20261118.md)，对应FEATURE:CHAT-22 / R-SES-08 / S14。该页的限定结论只属于对应源码版本，不替代当前界面增量的统一回归。

2026-11-18 此前增量：[窗口变化后继续当前任务](qa/customer-acceptance/task-continuity-20261118.md)，MR-01已按已结束操作后的代表旅程限定关闭，当时MR-02原失败保留；CW-01B在当时仍开放，现已由2026-11-20可信材料增量限定关闭。此前[回到讨论](qa/customer-acceptance/message-reading-20261118.md)与[材料旅程](qa/customer-acceptance/continue-work-20261118.md)保留，下方历史数字不代表新源码全通过。

更新：2026-11-21。本目录把当前规范、使用说明、实现清单和验证证据分开维护。阅读当前状态无需从第1轮测试报告开始；历史报告用于追溯具体发现。

## 从意图到交付

| 需要回答的问题 | 权威入口 |
| --- | --- |
| Hermes v1.0.0 更新了什么、源码红线和旧核心补丁去向、DayDayOS 如何适配 | [Hermes v1.0.0 适配与源码红线说明](qa/hermes-v1-0-adaptation-20261209.md)：官方纯源码恢复、内置 MCP 目录移除（410）、`retired` 斜杠命令、v1.0 转录/分页与插件可行性边界 |
| 聊天输入框和官方 Desktop 比还差什么 | [输入框能力对照](qa/composer-desktop-parity.md)：模型、思考、附件、回复中引导与排队等已接线；测试与浏览器验收未执行 |
| 沉浸工作区怎样实时编辑文件、怎样同步外部修改和处理冲突 | [设计](DESIGN.md)、[架构](ARCHITECTURE.md)、[使用指南](USER-GUIDE.md)、[本轮记录](qa/customer-acceptance/live-file-editing-20261127.md) |
| Markdown 怎么支持本地优先离线同步、AI 安全改块、外部软件合并与 Y.js 协同 | [本地优先 Markdown 多方编辑与 Y.js 协同架构方案](proposals/local-first-collab-sync.md)：已落地阶段 3 内容协议/CLI、阶段 2 `shadow` + `EchoGuard` + 结构化 `diff3`、阶段 1 真实 `YjsCollabDoc`（`yjs` + `y-indexeddb` + `@hocuspocus/provider`）与 `daydayos-hub/collab` Hocuspocus v4 网关 |
| DayDayOS 怎么接通 `daydayos-hub`（多 Hub 权限、`.daydayos-hub.yaml` 与离线可用） | [DayDayOS Hub 接入与权限模型](proposals/hub-permission-and-access-link.md)、[2026-12-23 完整实现与验证记录](qa/hub-full-verification-20261223.md)：5 类资源、云同步、Y.js 实时协同、`profile` `config.yaml` / `skill` `./daydayos-hub.json` 与默认软链、BOT/技能托管标识与版本更新弹层 |
| Markdown 怎样以所见即所得（实时预览）编辑、为什么不用富文本编辑器 | [设计](DESIGN.md)、[架构](ARCHITECTURE.md)、[使用指南](USER-GUIDE.md)、[本轮记录](qa/customer-acceptance/markdown-live-preview-20261127.md) |
| 为什么打一个 `-` 会把上一段变成标题、缩进会变代码块（2026-12-02 已修） | [记录](qa/customer-acceptance/markdown-accidental-structure-20261202.md)、[设计](DESIGN.md)、[使用指南](USER-GUIDE.md)：只有 `#` 算标题，缩进不变成代码块；聊天与阅读同一取舍 |
| BOT工作台默认打开什么，SOUL、记忆、日记与其它文件如何区分 | [BOT文档栏目](qa/customer-acceptance/bot-document-tabs-20261121.md)、[技术架构](ARCHITECTURE.md#bot管理任务与统一连接)：SOUL专用端点、`MEMORY.md`/`USER.md`优先、profile-local嵌套记忆、严格日期日记；统一测试待执行 |
| 怎样浏览技能目录、编辑技能文件，并与其他文件入口复用同一体验 | [BOT技能文件工作区记录](qa/customer-acceptance/skill-file-workspace-20261121.md)、[共享组件](../src/components/FileWorkspacePanel.tsx)：真实技能根目录、`SKILL.md`与普通文件分开保存、宽窄目录/文件切换；统一测试待执行 |
| 怎么实现类似 Grok Bot 的“只跟一个主 Bot 沟通”单入口（改造 `default` / `assistant` 对接规范 `Bot Chat`、`message_agent`、自动压缩与持续记忆） | [主 Bot 统一沟通入口方案与待办](proposals/primary-bot-chat-entry.md)：2026-12-25 调研结论（不替换为 `mira.pro`，复用 Hermes 原生 Bot Mode）；**待办，尚未实施** |
| 怎样最快回到最近未完成的工作，快速访问和完整对话清单怎样分工 | [快速访问的五层逻辑](proposals/quick-access.md)、[本轮实现与待测边界](qa/customer-acceptance/quick-access-and-project-files-20261121.md)：原生最近单聊/群聊、最多八项、项目分组；不做第二套完整导航或本地最近记录 |
| 怎样在项目内选BOT讨论，离开后再找回 | [五层方案](proposals/project-bot-continuation.md)、[本轮记录](qa/customer-acceptance/project-bot-continuation-20261118.md)：两来源、按需分页、草稿迁移与原生首发/再发现闭环，已按分层证据限定交付 |
| 短窗口怎样先读懂讨论，再核实对象与地点继续 | [五层方案](proposals/discussion-focus.md)、[本轮限定结果](qa/customer-acceptance/discussion-focus-20261118.md)：标题/当前操作/详情分层，管理和异常可达；MR-02已复现compact窗口配套限定关闭 |
| 怎样区分尚未读到工作目录、已确认无目录与读取失败 | [已采纳方案](proposals/session-context-confidence.md)、[本轮记录](qa/customer-acceptance/session-context-confidence-20261118.md)：已有线索保留，目录/项目/历史状态分开；冷初载、保值、受控GET失败恢复与局部键盘限定通过；空值/身份等广泛组合主要AUTO |
| 缩窗后怎样继续正在处理的材料或讨论 | [本轮五层取舍、旅程与限定结果](qa/customer-acceptance/task-continuity-20261118.md)：最后明确互动、主动导航优先、阅读/草稿及手动收放边界；保留MR-02重叠事件失败 |
| 长材料挡住讨论、怎样区分原问题和发送时依据 | [本轮可信材料记录](qa/customer-acceptance/material-provenance-20261118.md)、[Hermes v1.0 适配说明](qa/hermes-v1-0-adaptation-20261209.md#2-此前的核心修改说明及合法-api--插件替代可行性)、[契约提案](proposals/context-message-reading.md)：原核心补丁已在恢复纯净上游 `v1.0.0` 时移除，未修改上游退回 CW-01A 全文阅读；CW-01B 仅保留对应补丁版本历史结论 |
| 产品怎样从战略到表现系统优化 | [战略与交叉评审](proposals/experience-strategy.md)、[继续工作五层方案](proposals/continue-work.md)：本轮任务、范围、入口、桌面/小屏框架及失败恢复；真人使用假设仍待验证。 |
| 文档怎样统一存储与管理（`_id`、同名子文件夹、引用、索引、常驻索引服务、复制/改名/移动同步，以及它与 `.dbase` 数据库的分层） | [文档存储与管理层](proposals/document-storage-layer.md)：2026-12-16 用户确认的规则、实现取舍、待确认与待验证项；**第一层已实现并通过自动化测试，已在隔离测试项目里做过真实 Hermes 与浏览器验收（部分），`.dbase` 未开始**；结果见[实现结果](qa/customer-acceptance/document-storage-layer-results.md)，功能 ID 为 FEATURES 的 DOC-01～16 |
| 为什么采用目录分片缓存 + 双 SQLite（`refs.sqlite` / `dbase.sqlite`），以及 `.dbase` 改名引用同步怎么实现 | [目录分片缓存与双 SQLite 派生索引设计](proposals/sharded-refs-and-sqlite-index.md)：2026-12-23 实测基线、嵌套项目 `A ⊃ B` 分片复用、`.files.index.jsonl` 指纹、`refs.sqlite`（项目引用图）与 `dbase.sqlite`（原 `query.sqlite`，`.dbase` 查询读模型）分离及 `moves.py` `.dbase` 局部改写 |
| `@` 怎么搜到正文、AI 怎么按意思查资料（图片、视频也能搜），能撑多大规模 | [项目检索：文字匹配与语义检索](proposals/project-search-and-semantic-retrieval.md)：2026-12-25 用户确认的方案：选型、本地库位置与表结构、文件身份、后台任务的状态/水位线/日志、M2 抽样实测；**只有设计，尚未实现** |
| 数据库（`.dbase`）是什么格式、和 Notion 差在哪、验到什么程度？ | [`.dbase` 数据库](proposals/dbase.md)、[实现结果](qa/customer-acceptance/dbase-results.md) |
| 为什么保留 `.files.jsonl` 分片、派生 SQLite（`dbase.sqlite` / `refs.sqlite`）怎么分工、公式引擎怎么选型、目录/对话/`.dbase` 慢与 N+1 怎么治理 | [`.dbase` 后端查询引擎、性能重构与设计决策](proposals/dbase-backend-query-and-perf-decisions.md)：保留 `.files.jsonl` 分片、放弃前端/Notion 公式转向后端 AST + JSONLogic、强转失败降级 `null` 修复、去 `.obsidian` 全库扫描、聚合 `sessions_api.py` 与 2026-12-23 实测基准；示例夹具见[26-公式数据库](../../文件类型样例/26-公式数据库/) |
| 当前这一轮界面改版做了什么、验证到哪 | [整体设计方案](proposals/ui-design-diagnosis-and-plan.md)、[视觉稿](proposals/ui-board.html)、[本轮记录](qa/customer-acceptance/ui-redesign-20261125.md)：亮色为主的 token、外壳、首页、对话、项目、看板、BOT、文件；深色模式未做 |
| 怎样找对话、看项目文件或进入沉浸工作 | [当前交互](DESIGN.md#导航与上下文)、[对应材料旅程验收](qa/customer-acceptance/continue-work-20261118.md)。[原导航缺口](qa/customer-acceptance/project-navigation.md)与[早期交互稿](proposals/project-workspace-preview.html)保留供追溯。 |
| 当前最影响用户的是什么、先做什么、如何核对 | [项目跨BOT旅程](qa/customer-acceptance/project-bot-continuation-20261118.md)已完成DF-04核心任务，DF-05/DF-06仍开放；[跨尺寸任务旅程](qa/customer-acceptance/task-continuity-20261118.md)保留原失败与限定结果，[契约提案](proposals/context-message-reading.md)保留CW-01B。历史诊断不直接当当前排期。 |
| 如何在卡片上换组、原位改名，哪些操作已验证 | [分组编辑验收](qa/customer-acceptance/inline-groups.md)、[使用说明](USER-GUIDE.md#整理-bot-分组) |
| 旧版目录及其他功能的连续操作有哪些断点 | [小功能闭环复核](qa/customer-acceptance/scenario-closure-review.md) |
| 为什么做、给谁用、要解决什么、范围是什么 | [项目背景与意图](PRODUCT.md) |
| 有哪些板块、怎样布局和跳转、交互应该怎样工作 | [板块与交互设计](DESIGN.md) |
| 每个功能具体做了什么、哪些尚未提供 | [功能模块清单](FEATURES.md) |
| 怎样安装、配置、启动、构建 | [应用启动说明](../README.md) |
| 普通用户怎样完成操作、遇到失败怎么办 | [用户使用说明书](USER-GUIDE.md) |
| 模块如何分工、数据属于谁、调用什么协议 | [技术架构](ARCHITECTURE.md) |
| 功能对应哪个需求、场景、测试文件与结果 | [功能与测试追踪索引](TRACEABILITY.md) |
| 测试从哪里开始、分哪些层、怎样记录通过 | [当前测试工作流](qa/WORKFLOW.md) |
| 用户要求原文与稳定需求编号 | [44项历史基线及追加需求](qa/customer-acceptance/requirements.md) |
| 完整场景步骤和预期、历史用例细节 | [80场景历史基线及后续追加场景](qa/customer-acceptance/test-matrix.md)、[系统测试计划](qa/TEST-PLAN.md) |
| 当前交付实际验证到什么程度 | [交付结果](qa/customer-acceptance/completion.md)、[最终检查与证据](qa/customer-acceptance/final-gates.md) |
| 已知限制、问题与视觉审查 | [当前问题](qa/customer-acceptance/issues.md)、[最终体验审查](qa/customer-acceptance/final-ux-review.md) |
| 历次测试结果与原始证据如何找 | [QA索引](qa/README.md)、[结果记录](qa/RESULTS.md)、[证据目录](qa/evidence/) |
| Agent 做事必须交付哪些内容 | [根 AGENTS.md](../../AGENTS.md) |
| 工具怎么选、怎么用、怎么维护 | [分层工具文档](../../tools/README.md) |

## 文档之间的关系

`PRODUCT → DESIGN → FEATURES → TRACEABILITY → 场景/测试 → 结果与证据` 是阅读顺序。架构解释实现边界，使用说明书解释实际操作；两者不能代替功能或验收清单。

- **当前规范**：PRODUCT、DESIGN、FEATURES、ARCHITECTURE、USER-GUIDE 描述当前方向、行为与范围。FEATURES 的“已接线”不代表全部分支都经真实后端验证。
- **需求来源**：[原始口述](../../界面设计说明.md)及需求基线保留历史。原口述“点BOT直接聊天”已由后续要求改成“先资料，再去筛选”；“项目全归default”的早期设想已由原生owner加member取代。
- **当前证据**：[嵌入表格/首开速度/属性关联/日历配色](qa/customer-acceptance/embed-calendar-20261223.md)、[BOT文档栏目](qa/customer-acceptance/bot-document-tabs-20261121.md)、[BOT技能文件工作区](qa/customer-acceptance/skill-file-workspace-20261121.md)与[快速访问/项目文件](qa/customer-acceptance/quick-access-and-project-files-20261121.md)记录当前源码改动、产品规则与用户要求的暂缓测试状态；尚无本轮最终AUTO/TYPE/BUILD/LIVE/BROWSER/AT结论。[可信发送时材料](qa/customer-acceptance/material-provenance-20261118.md)及更早专题报告保留各自版本事实。
- **历史记录**：`round-*` 和专题报告保留当时发现、失败、修复与限制。旧的“未完成”不能覆盖后来已归档的结果；后来的通过也不能把没执行的分支写成通过。

## 维护规则

入口、布局或行为变化时，同时更新设计、功能清单及使用说明。协议/模块变化更新架构；功能或回归变化维护需求与场景映射、对应测试和结果。工具变化更新工具对应层级。具体交付规则见 [AGENTS.md](../../AGENTS.md)。

当前已有启动说明与用户说明书；本地源码依赖、default profile 导出不含项目与成员、未提供独立Desktop包、外部OAuth未全面验收等限制均须保留。文档覆盖完整链条，不承诺完整原生CRUD、所有设备或所有故障组合已经验证。
