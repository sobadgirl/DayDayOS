---
_id: 01MA13XNAWV0MT19
---
# 第 8 轮：问题登记与范围缺口

日期：2026-11-16。依据和任务编号见 [需求与旅程](requirements-and-journeys.md)。上半部保留改造前源码基线，下半部记录当前修复与证据；真实浏览器由主代理执行，局部结果不扩大为全站通过。不能用历史轮次测试关闭本轮任务。

优先级：P1 = 操作对象错误或核心任务缺失；P2 = 高频上下文、效率、可达性或信息表达问题；P3 = 不直接阻断任务的文档维护。确认类型分为源码确认缺陷、需求能力缺口、待验证设计判断、过时文档。

## 可执行缺陷

| 编号/优先级 | 来源、复现与实际 | 应有结果/原生支持 | 影响范围、验收与状态 |
| --- | --- | --- | --- |
| R8-01 / P2 | N1；SessionsView 群模式筛 BOT，算法已匹配 owner 或成员，但选择器只有“筛选 BOT”，未解释关系 | 标明“BOT 创建/参与的群”；筛选 owner 与成员各有可观察例子。已有 groups 数据即可实现 | 群筛选；J15。源码确认表达缺陷，LIVE NOT RUN |
| R8-02 / P1 | N2；群模式标题加号固定 aria-label 新建单聊并调用 onNewSession | 独立原生群创建，能力、owner、成员、名称和最终群一致；groups.capabilities/create 支持，不能以旧范围隐藏需求 | SessionsView + 新群创建模块；J16。已分配实施，未验收 |
| R8-03 / P2 | N3；ChatView header 主 strong 是 BOT 名，会话标题为次级，缺少真实时间/消息量摘要 | 会话标题主位，BOT 次级；未知元数据不虚构。SessionSummary 已有时间/messageCount | 普通/项目/沉浸 ChatView；J10。源码确认，LIVE NOT RUN |
| R8-04 / P1 | N4；普通 ChatView 接收 cwd 但没有可见项目/工作位置上下文 | 显示来源明确的 project/cwd，无项目与无 cwd 分开；复用原生会话和项目关系 | 普通聊天与关联文件；J11。源码确认缺口，LIVE NOT RUN |
| R8-05 / P1 | N5/O4；App 普通 renderChat 只有 ChatView，不能在同一会话查看右侧文件 | 复用真实 file workspace，正确 owner+cwd；切换与折叠保护文件草稿 | J12/J23。原生文件接口已有；源码确认缺口，LIVE NOT RUN |
| R8-06 / P2 | N6；Home、Sessions、Chat、Automation、MCP 等分散使用浏览器 select | 同一套可访问弹层/搜索/当前项/键盘选择；不要只统一边框 | J30。共享 Select 已在实施；尚未全站验收 |
| R8-07 / P1 | N7；ProjectWorkspaceView 分栏上有大横头；文件树/编辑内容上下组织，缺全高可折叠规则 | 紧凑工具条、全高纵栏、独立滚动；窄屏用可发现切换/抽屉；隐藏不能丢编辑器 | 项目、会话、文件、沉浸；J18/J24/J31。源码和用户反馈确认，布局正在实施 |
| R8-08 / P2 | H2/O3；ChatView 会话下拉有 value="" 的“新会话”，onChange 却要求 truthy value，选择无动作 | 可见新会话选项应触发新建，或移出候选并保留清晰独立新增；作用范围保持当前项目/cwd | J20；原生 create 已有，前端动作缺口。源码确认，LIVE NOT RUN |
| R8-09 / P2 | N4；FilesView 只收到 contextKey，不收到可展示的 BOT 身份；顶部泛称文件，难区分哪位 BOT 的目录 | 与路径一起可辨认文件 owner；不要把聊天 BOT 等同文件 owner | J22/J24；前端有身份来源，主代理接线。源码确认上下文不足 |

补充：SessionsView 的 `children || welcome` 默认欢迎区也固定创建单聊，属于模式不敏感的组件分支；当前 App 群模式传入独立空态，因此不能说该欢迎按钮已在实际群路由可复现。R8-02 的确定入口是标题加号，组件默认空态应一起修复，避免测试或新调用再次出现同类问题。

## 待验证的设计判断

| 编号 | 判断与证据 | 下一步，而非直接判失败 |
| --- | --- | --- |
| R8-U01 | BoardsView 列表可见绑定项目，选中 board 详情仅呈名称/列/任务；切换后项目关联上下文弱 | 按 J25 在独立/绑定看板之间切换，检查用户是否还能辨认关系；可复用已有 projectName，不应新增绑定模型 |
| R8-U02 | BotProfileView 声明 tablist/tab，当前源码未见方向键/Home/End 和 roving tabindex | 键盘走查 J05–J08；如采用完整 tab 语义则补齐相应交互，或用语义准确的普通导航 |
| R8-U03 | 当前窄屏多个工作区可能仍能到达，但上下堆叠不符合最新 N7 | 代表页面实测主任务和焦点，不凭“元素没隐藏”通过；由共享分栏统一解决 |
| R8-U04 | 首页快捷项目来自集合截取，不能仅因位置称为近期项目 | 检查实际排序来源；无原生活动字段时使用不误导的文案，不虚构时间 |

## 能力缺口：保留范围，不擅自认定撤销

| 编号 | 当前缺口与需求强度 | 原生依据/推进边界 |
| --- | --- | --- |
| R8-G01 | BOT 分组只有 profile section 归属，没有完整空组/排序/编辑；H6/O1 明确复用分组 | 后端元数据与 Desktop 本地 section 存储不同。先完整显示真实归属，完整管理需单独核对可共享原生契约；不能称已完全复用 |
| R8-G02 | 群创建、解散、成员编辑曾全未实现 | N2 现在明确推动创建；创建进入本轮。解散/编辑未被明确撤销，列后续能力范围，不能顺手扩成全部群管理 |
| R8-G03 | BOT 创建/删除、部分资料和默认模型编辑缺入口 | O1 的“管理主要查看”不足以断言全部 CRUD 为本轮阻断；历史范围仍需保留并与用户目标逐项确认，不让文档自行结案 |
| R8-G04 | 项目创建/删除/换 owner 缺入口 | 当前明确任务是查看原生项目和扩展 member；owner 不可被前端假改。原生 CRUD 能力核对后安排，不从“项目管理”一词盲推所有操作 |
| R8-G05 | 看板创建/绑定编辑/任务 CRUD/拖动缺入口 | O3/原文 51 行只明确切换和展示。可记录能力缺口，不误报成已要求的所有编辑均未完成 |
| R8-G06 | 项目 member 不提供自动调度、权限或跨设备同步 | H4 是 owner/member 关系，不能把记录成员等同自动调度完成；未来若要求调度再核对原生协作能力 |
| R8-G07 | BOT 技能安装/卸载及 cron 全部高级配置未提供 | 当前技能管理、任务核心流程有真实接口；仅实现字段必须透明，不能声称与 Desktop 所有配置完全等价 |
| R8-G08 | 当前交付 Web demo，未有独立 Desktop 包、全部外部 OAuth/读屏实测 | 用户允许先体验 demo；这不撤销未来 Desktop 方向，也不构成当前可用 demo 的自动阻断 |

## 文档冲突与陈旧状态

| 编号/优先级 | 位置与冲突 | 正确处理 |
| --- | --- | --- |
| R8-D01 / P2 | FEATURES GROUP-02 仍说官方双向同步无真实证据，但第 5 轮有 group-sync 证据 | 历史已验与本轮待复测分开，不把历史全部写成未测，也不沿用历史 PASS 覆盖新布局 |
| R8-D02 / P3 | FEATURES 两项使用 CHAT-14（reasoning 与 @引用） | 分配唯一稳定编号，避免测试/问题映射歧义 |
| R8-D03 / P2 | FEATURES/USER-GUIDE 尚称会话重命名无入口，与新增重新生成标题不一致 | 区分“生成标题并原生改名”与“任意手动重命名/归档/删除”，不要笼统全有或全无 |
| R8-D04 / P2 | FEATURES/USER-GUIDE 群创建未实现是历史事实，不能再作为 N2 无需实现的依据 | 创建落地后更新真实范围，解散/成员编辑继续诚实保留缺口 |
| R8-D05 / P3 | experience-audit-plan 首尾仍写未开始改造 | 该文是初步方案历史基线；本轮执行结果由 round-08 及后续验收记录承接，主代理统一更新阶段说明 |
| R8-D06 / P2 | 原始设计 BOT 点击直接聊天与后续 H1 不一致 | H1 优先；保留原文件原意，在产品基线明确覆盖关系，不修改用户原始描述来消除差异 |

## 实施与复验顺序

1. 先修错对象和核心缺口：群创建、普通会话工作位置/文件；明确原生能力和身份隔离。
2. 统一全高分栏与选择器，覆盖会话、项目、文件和沉浸；此时回归 dirty、焦点、输入区与手机切换。
3. 补标题/元信息、群筛选说明、相关上下文及无动作控件。
4. 按 J01–J31 做代表任务验收，再处理经实测成立的 U 类问题；实现型文档同步真实范围。

原生群创建实现必须读取当前 profile 的 `groups.capabilities` 与可入席成员；`groups.create` 接收 `profile/room_id/name/members`。复用同 room ID 的幂等语义处理未知结果，不因重试生成新群。具体成员约束以本机 native handler 为准，不能只按前端 BOT 列表猜测能力。

本轮关闭问题需要：实现证据、对应需求用例结果、原生数据核对（涉及写入时）、最新布局/键盘证据。没有执行的项目保持 NOT RUN；测试数量、截图数量和编译成功均不能代替任务结果。

## 本轮修复闭环与最终证据

最终 **53文件571项AUTO、TypeScript和生产构建通过**，已独立核对 [全量JSON](../evidence/round-08-vitest.json)每个文件及断言；[147文件源码清单](../evidence/round-08-source-manifest.json)逐SHA重算一致，摘要 `6608f814fa8d5d39597ef61b02d40900f96924e5be011f4aeae38405d32070a6`。自动化替身只在测试中使用；真实验收在原生Hermes中保留专用会话、群和临时文件，清单见浏览器报告。首次全量失败记录保留，最终源包含后续绑定补丁和新增回归，完整执行过程见 [RESULTS](../RESULTS.md)。定向32/47/48等子集互相重叠，不与571相加。

| 问题 | 实施与关闭依据 | 仍保留的边界 |
| --- | --- | --- |
| R8-01 群筛选 | 已修说明；assistant真实筛选仅两项匹配群：[群往返](../evidence/round-08/group-native-roundtrip.json) | 未实测所有owner/member组合 |
| R8-02 群加号 | 已接原生capabilities/create、2–6成员/200字符、精确owner、同ID幂等；[创建](../evidence/round-08/group-created.json)与刷新/回复持久化实测 | 未做群解散/成员编辑；未知网络/跨身份主要由AUTO覆盖；本轮不宣称官方双端同步 |
| R8-03 会话主标题 | 标题主位、BOT次级、原生时间/消息数；[最终聊天图](../evidence/round-08/conversation-mobile-chat-final.png)可见真实2条消息 | 不把已加载条数当总量；未知元数据不补造 |
| R8-04 会话上下文 | session详情/projects.for_cwd已接；QA真实cwd与未关联项目可区分 | 多根/所有项目映射未穷举 |
| R8-05 聊天文件区 | ConversationWorkspace真实目录/编辑；保存重读/刷新保留文件，dirty取消有[记录](../evidence/round-08/dirty-guard.json) | 原生write-text非原子CAS；无文件草稿永久存储 |
| R8-06 选择器 | shared Select覆盖原生select入口；MCP[键盘选择](../evidence/round-08/select-keyboard.json)与取消实测 | 不是逐页全部键盘/读屏通过 |
| R8-07 全高分栏 | WorkspacePanels共享，收放不卸载，手机切面板；[尺寸](../evidence/round-08/conversation-dimensions.json)、[项目沉浸](../evidence/round-08/project-immersive.json)、[最终响应式](../evidence/round-08/responsive-final.json)有证据 | 所有设备/缩放/短长内容组合未穷举 |
| R8-08 新会话下拉无动作 | 已接onNewSession，保留项目/cwd流程；最终AUTO覆盖 | 本轮未对项目新建会话再执行模型任务 |
| R8-09 文件owner | FilesView/App/project/immersive接线；assistant工作空间到文件的[owner记录](../evidence/round-08/files-owner.json)明确 | fileOwner不等于chatProfile，跨owner组合保留AUTO约束 |
| R8-U01 看板关联上下文 | 选中详情已显示项目关系，原生绑定映射修正后[实测](../evidence/round-08/project-member-roundtrip.json) | 无绑定编辑/多对多扩展 |
| R8-U02 BOT键盘栏目 | tabs手动键盘焦点/激活保留dirty guard，最终AUTO覆盖 | 完整读屏实测未执行 |
| R8-U03 窄屏上下堆叠 | 已改显式选择面板；最终390图和输入位置有证据 | 其它尺寸按剩余矩阵验证 |
| R8-U04 近期项目措辞 | 首页文档明确只是集合前几项，不冒称原生近期排序 | 原生最近项目排序能力尚未新增 |

项目目录栏保留紧凑“Owner · 名称 · N位成员”，避免布局改造撤销历史需求；[成员往返](../evidence/round-08/project-member-roundtrip.json)实际由0→1→BOT参与项目→移除回0。共享面板show/toggle/panelId已稳定，折叠/移动焦点等进入最终回归。

### 实施期间新增问题

| 编号/优先级 | 问题与当前处理 | 证据/限度 |
| --- | --- | --- |
| R8-10 / P1 | metadata-only cwd重连清详情使文件编辑器失去挂载条件；已分离authIdentity与刷新版本、保留context、取消旧读 | 最终AUTO含同身份保稿/401显式放弃；[重连定向](../evidence/round-08-context-reconnect.log)。不宣称真实认证组合全部通过 |
| R8-11 / P2 | 慢重连提前发项目RPC后不恢复；已按connected控制，连接恢复自动刷新 | 同日志及最终AUTO通过 |
| R8-12 / P2 | 390外内层同称“对话”；已改外层当前会话/群聊内容，创建态独立文案 | [最终390图](../evidence/round-08/conversation-mobile-chat-final.png)与responsive-final已复核 |
| R8-13 / P2 | 折叠BOT快捷列局部横滚；已修栅格最小宽度/横向溢出 | [最终1280×600图](../evidence/round-08/conversation-compact-final.png)，clientWidth=scrollWidth=44 |
| R8-14 / P2 | 原生绑定看板被误标独立；原生board.project字段映射及project.boardSlug核对补齐 | 旧[错误图](../evidence/round-08/board-wide.png)保留；[修后看板](../evidence/round-08/board-final.png)和成员/看板往返实测正确关联 |

### 文档修复与未完成范围

D01–D05 的当前入口已更新：第5轮群双向同步保留为历史，第8轮不复用为本轮PASS；Feature重复ID纠正；重新生成标题与任意手动改名区分；群创建已实现，解散/成员编辑仍缺；审核方案改为已执行阶段。D06 保留用户原始设计文件，并在基线说明H1优先，不改写原始用户表达。

G01–G08能力缺口继续保留，不把旧范围说明当用户撤销，也不把尚未要求的全部CRUD扩成本轮阻断。J01完整登录本轮未执行；J03首页创建、J14内联候选、J27只读输出已执行限定子路径；J29原生应用连接不可用，其余部分路径及辅助技术边界见 [31条当前矩阵](requirements-and-journeys.md)和[浏览器报告](browser-verification.md)。最终结论是本轮代码/自动化和指定真实任务已完成闭环，不是全站所有状态、外部OAuth、所有管理写入或正式生产发布全部通过。
