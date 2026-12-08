# 项目文档索引

2026-11-21 当前界面增量把 BOT 工作台拆为默认 SOUL、独立记忆、独立日记和根目录其它文件，并把全局文件、BOT文档、技能文件、项目、会话与沉浸统一到唯一 `FileWorkspacePanel`。对应FEATURE:BOT-14 / R-BOT-10 / B11与BOT-12 / R-BOT-08 / B09，见[BOT文档栏目](qa/customer-acceptance/bot-document-tabs-20261121.md)。

同日[BOT技能文件工作区](qa/customer-acceptance/skill-file-workspace-20261121.md)保持技能卡片网格、“查看详情”后的竖排清单与“概述 / Skill / 文件”层级；[快速访问与项目文件混排](qa/customer-acceptance/quick-access-and-project-files-20261121.md)对应NAV-05 / R-NAV-03 / N04、FILE-09 / R-FILE-06 / F09。测试源码已同步，但用户要求本轮暂不运行统一测试。

同日[BOT名片预览](qa/customer-acceptance/bot-preview-dialog-20261121.md)将目录卡片收敛为先看浅色名片，再以唯一“查看详情”进入全屏工作台。名片只承载身份、职责、真实模型/技能/会话和 BOT ID，文件、技能、项目、设置等由工作台 Tab 承载；不再保留概述封面、长页滚动或吸顶。对应FEATURE:BOT-13 / R-BOT-09 / B10，最终统一回归待执行。

2026-11-20 上一交付增量：[可信发送时材料：原问题、材料与回复分层](qa/customer-acceptance/material-provenance-20261118.md)，对应FEATURE:CHAT-22 / R-SES-08 / S14。该页的限定结论只属于对应源码版本，不替代当前界面增量的统一回归。

2026-11-18 此前增量：[窗口变化后继续当前任务](qa/customer-acceptance/task-continuity-20261118.md)，MR-01已按已结束操作后的代表旅程限定关闭，当时MR-02原失败保留；CW-01B在当时仍开放，现已由2026-11-20可信材料增量限定关闭。此前[回到讨论](qa/customer-acceptance/message-reading-20261118.md)与[材料旅程](qa/customer-acceptance/continue-work-20261118.md)保留，下方历史数字不代表新源码全通过。

更新：2026-11-21。本目录把当前规范、使用说明、实现清单和验证证据分开维护。阅读当前状态无需从第1轮测试报告开始；历史报告用于追溯具体发现。

## 从意图到交付

| 需要回答的问题 | 权威入口 |
| --- | --- |
| 聊天输入框和官方 Desktop 比还差什么 | [输入框能力对照](qa/composer-desktop-parity.md)：模型、思考、附件、回复中引导与排队等已接线；测试与浏览器验收未执行 |
| 沉浸工作区怎样实时编辑文件、怎样同步外部修改和处理冲突 | [设计](DESIGN.md)、[架构](ARCHITECTURE.md)、[使用指南](USER-GUIDE.md)、[本轮记录](qa/customer-acceptance/live-file-editing-20261127.md) |
| Markdown 怎样以所见即所得（实时预览）编辑、为什么不用富文本编辑器 | [设计](DESIGN.md)、[架构](ARCHITECTURE.md)、[使用指南](USER-GUIDE.md)、[本轮记录](qa/customer-acceptance/markdown-live-preview-20261127.md) |
| 为什么打一个 `-` 会把上一段变成标题、缩进会变代码块（2026-12-02 已修） | [记录](qa/customer-acceptance/markdown-accidental-structure-20261202.md)、[设计](DESIGN.md)、[使用指南](USER-GUIDE.md)：只有 `#` 算标题，缩进不变成代码块；聊天与阅读同一取舍 |
| BOT工作台默认打开什么，SOUL、记忆、日记与其它文件如何区分 | [BOT文档栏目](qa/customer-acceptance/bot-document-tabs-20261121.md)、[技术架构](ARCHITECTURE.md#bot管理任务与统一连接)：SOUL专用端点、`MEMORY.md`/`USER.md`优先、profile-local嵌套记忆、严格日期日记；统一测试待执行 |
| 怎样浏览技能目录、编辑技能文件，并与其他文件入口复用同一体验 | [BOT技能文件工作区记录](qa/customer-acceptance/skill-file-workspace-20261121.md)、[共享组件](../src/components/FileWorkspacePanel.tsx)：真实技能根目录、`SKILL.md`与普通文件分开保存、宽窄目录/文件切换；统一测试待执行 |
| 怎样最快回到最近未完成的工作，快速访问和完整对话清单怎样分工 | [快速访问的五层逻辑](proposals/quick-access.md)、[本轮实现与待测边界](qa/customer-acceptance/quick-access-and-project-files-20261121.md)：原生最近单聊/群聊、最多八项、项目分组；不做第二套完整导航或本地最近记录 |
| 怎样在项目内选BOT讨论，离开后再找回 | [五层方案](proposals/project-bot-continuation.md)、[本轮记录](qa/customer-acceptance/project-bot-continuation-20261118.md)：两来源、按需分页、草稿迁移与原生首发/再发现闭环，已按分层证据限定交付 |
| 短窗口怎样先读懂讨论，再核实对象与地点继续 | [五层方案](proposals/discussion-focus.md)、[本轮限定结果](qa/customer-acceptance/discussion-focus-20261118.md)：标题/当前操作/详情分层，管理和异常可达；MR-02已复现compact窗口配套限定关闭 |
| 怎样区分尚未读到工作目录、已确认无目录与读取失败 | [已采纳方案](proposals/session-context-confidence.md)、[本轮记录](qa/customer-acceptance/session-context-confidence-20261118.md)：已有线索保留，目录/项目/历史状态分开；冷初载、保值、受控GET失败恢复与局部键盘限定通过；空值/身份等广泛组合主要AUTO |
| 缩窗后怎样继续正在处理的材料或讨论 | [本轮五层取舍、旅程与限定结果](qa/customer-acceptance/task-continuity-20261118.md)：最后明确互动、主动导航优先、阅读/草稿及手动收放边界；保留MR-02重叠事件失败 |
| 长材料挡住讨论、怎样区分原问题和发送时依据 | [本轮可信材料记录](qa/customer-acceptance/material-provenance-20261118.md)、[契约提案](proposals/context-message-reading.md)：CW-01B按分层证据限定关闭，旧消息退回CW-01A全文阅读，CW-01C成功回答分支开放 |
| 产品怎样从战略到表现系统优化 | [战略与交叉评审](proposals/experience-strategy.md)、[继续工作五层方案](proposals/continue-work.md)：本轮任务、范围、入口、桌面/小屏框架及失败恢复；真人使用假设仍待验证。 |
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
- **当前证据**：[BOT文档栏目](qa/customer-acceptance/bot-document-tabs-20261121.md)、[BOT技能文件工作区](qa/customer-acceptance/skill-file-workspace-20261121.md)与[快速访问/项目文件](qa/customer-acceptance/quick-access-and-project-files-20261121.md)记录当前源码改动、产品规则与用户要求的暂缓测试状态；尚无本轮最终AUTO/TYPE/BUILD/LIVE/BROWSER/AT结论。[可信发送时材料](qa/customer-acceptance/material-provenance-20261118.md)及更早专题报告保留各自版本事实。
- **历史记录**：`round-*` 和专题报告保留当时发现、失败、修复与限制。旧的“未完成”不能覆盖后来已归档的结果；后来的通过也不能把没执行的分支写成通过。

## 维护规则

入口、布局或行为变化时，同时更新设计、功能清单及使用说明。协议/模块变化更新架构；功能或回归变化维护需求与场景映射、对应测试和结果。工具变化更新工具对应层级。具体交付规则见 [AGENTS.md](../../AGENTS.md)。

当前已有启动说明与用户说明书；本地源码依赖、default profile 导出不含项目与成员、未提供独立Desktop包、外部OAuth未全面验收等限制均须保留。文档覆盖完整链条，不承诺完整原生CRUD、所有设备或所有故障组合已经验证。
