# 功能、需求与验收追踪

更新：2026-11-21。这里是查找入口，不重写历史验收状态。以 [FEATURES](FEATURES.md) 的稳定 `FEATURE:` ID 为起点，关联[客户需求](qa/customer-acceptance/requirements.md)的 `R-` ID、[场景矩阵](qa/customer-acceptance/test-matrix.md)的场景 ID，以及现有测试文件。

原索引基线覆盖 **75 个功能、44 项需求、80 个场景**（含 2 个明确不提供的能力边界场景），后续追加 R-NAV-03 / N04。这表示关联可查，**不表示全部场景及其子状态均已真实执行通过**。同一行可聚合相关功能，场景和测试入口共同覆盖该组，并非逐项一一对应或完整覆盖证明。这里的 `S01` 等均指客户验收矩阵，不与旧 TEST-PLAN 的同号条目混用。

当前结论见[交付结果](qa/customer-acceptance/completion.md)与[检查门槛](qa/customer-acceptance/final-gates.md)。2026-11-21追加 **FEATURE:BOT-14 / R-BOT-10 / B11**：BOT工作台默认SOUL，记忆、日记和根目录其它文件独立；`MEMORY.md`/`USER.md`优先，nested记忆属于profile-local文档，日记严格只收合法`YYYY-MM-DD.md`且最新优先。同时追加 **FEATURE:BOT-12 / R-BOT-08 / B09** 并将六个文件入口统一到唯一`FileWorkspacePanel`。同日FEATURE:FILE-09 / R-FILE-06 / F09与「快速访问」命名继续保留。按用户要求测试源码虽已同步但暂不运行，统一回归状态见[BOT文档栏目](qa/customer-acceptance/bot-document-tabs-20261121.md)、[技能记录](qa/customer-acceptance/skill-file-workspace-20261121.md)与[快速访问/项目文件记录](qa/customer-acceptance/quick-access-and-project-files-20261121.md)。[可信发送时材料](qa/customer-acceptance/material-provenance-20261118.md)的FEATURE:CHAT-22 / R-SES-08 / S14继续保留其历史限定结论，旧结果不继承为新源码通过。

首页默认/项目/自定义目录互斥、目的地摘要及建议不覆盖关联 HOME-01/02/03、R-HOME-01、H01/H02；输入建议加载/空/错误时 Enter 保稿以及 Shift+Tab 不补全关联 CHAT-11/13/14、UX-03、R-CMD-01/02、C01/C03/C04/X02。沿用原有 ID，详细子步骤和执行结果见上述专项记录。

## 功能映射

基线以外的 **R-NAV-03** 覆盖「快速访问」独立详情、返回完整清单、当前项目聊天与沉浸工作，现已接线。上一增量追加 **R-FILE-04/05、R-UX-03** 和 **F07/F08/X06**，保持旧编号不复用；证据和边界见[对应报告](qa/customer-acceptance/continue-work-20261118.md)，[N04历史缺口](qa/customer-acceptance/project-navigation.md)保留。2026-11-21新增 **R-FILE-06 / F09**，覆盖普通项目文件与文件夹混排及名称/类型排序。

其后追加的 **FEATURE:CHAT-21 / R-SES-07 / S13** 已限定交付长消息阅读；**FEATURE:CHAT-22 / R-SES-08 / S14** 进一步交付可信材料分层，旧/损坏结构继续由CHAT-21回退。**FEATURE:UX-06 / R-UX-04 / X07** 处理MR-01，按顺序旅程限定关闭；同需求下MR-02已知compact窗口由本轮原重叠序列限定关闭，其余设备/重排不扩承诺。

测试链接均相对本文件；完整目录见 [tests](../tests/)。表内为优先阅读入口，跨模块行为还需结合 App 集成测试。

| 功能 ID / 范围 | 需求 ID | 客户场景 ID | 自动化入口 |
| --- | --- | --- | --- |
| FEATURE:AUTH-01、FEATURE:AUTH-02、FEATURE:AUTH-03：登录、连接恢复、退出 | R-AUTH-01、R-NAV-02、R-FILE-02 | A01、A02、A03、A04 | [认证](../tests/auth.test.ts)、[Gateway](../tests/gateway-client.test.ts)、[登录页](../tests/LoginView.test.tsx)、[身份与未保存内容](../tests/App.lifecycle.test.tsx) |
| FEATURE:NAV-01、FEATURE:NAV-02：路由、历史与搜索 | R-NAV-01 | N01、N03 | [路由解析](../tests/routes.test.ts)、[Hash 历史](../tests/useHashRoute.test.tsx)、[App 导航](../tests/App.navigation.test.tsx) |
| FEATURE:NAV-03：折叠与窄屏主导航 | R-UX-01、R-UX-02 | X01、X02 | [Sidebar](../tests/Sidebar.test.tsx)、[页面布局](../tests/page-layout.test.tsx) |
| FEATURE:NAV-04：恢复各模块位置 | R-NAV-02、R-NAV-01 | N02、N03、A04 | [App 导航恢复](../tests/App.navigation.test.tsx)、[身份清理](../tests/App.lifecycle.test.tsx) |
| FEATURE:NAV-05：按项目分组的快速访问与同一会话跨入口续接 | R-NAV-03、R-PRJ-01、R-FILE-02 | N04、J04、F06 | [快速访问侧栏](../tests/Sidebar.test.tsx)、[App 导航](../tests/App.navigation.test.tsx)、[文件工作区](../tests/file-workspace.test.tsx) |
| FEATURE:NAV-06：快速访问行菜单、置顶分组、移除“进行中” | R-NAV-03、R-PRJ-01 | N04 | [快速访问侧栏](../tests/Sidebar.test.tsx)、[App 会话管理](../tests/App.session-management.test.tsx)、[会话写入服务](../tests/session-management-service.test.ts)、[近期分组](../tests/recent-conversations.test.tsx)、[本轮记录](qa/sidebar-menus-20261127.md) |
| FEATURE:HOME-01、FEATURE:HOME-02：创建会话与项目/cwd | R-HOME-01、R-SES-02 | H01、H02 | [首页](../tests/HomeView.test.tsx)、[首发恢复](../tests/App.navigation.test.tsx)、[草稿](../tests/conversation-drafts.test.tsx) |
| FEATURE:HOME-03：首页项目与最近会话入口 | R-HOME-01、R-NAV-01、R-PRJ-01、R-SES-01 | H01、N01、J01、S01 | [首页](../tests/HomeView.test.tsx)、[App 导航](../tests/App.navigation.test.tsx)；无单独的快捷入口验收行，见下文 |
| FEATURE:BOT-01：目录、搜索、分组及真实统计 | R-BOT-01、R-DEPT-01 | B01、B02、D01 | [目录统计](../tests/bot-directory-metrics.test.tsx)、[卡片](../tests/BotCard.test.tsx)、[目录](../tests/BotsView.test.tsx) |
| FEATURE:BOT-02、FEATURE:BOT-03、FEATURE:BOT-04：名片预览、开始聊天、拥有/参与项目 | R-BOT-03、R-BOT-09、R-PRJ-02 | B04、B10、J02 | [目录名片](../tests/BotsView.test.tsx)、[App 导航](../tests/App.navigation.test.tsx)、[项目成员](../tests/project-members.test.ts) |
| FEATURE:BOT-05：BOT Markdown 文件编辑 | R-BOT-04、R-FILE-02 | B05、F03、F04 | [BOT 文件接口](../tests/bot-profile-api.test.ts)、[资料管理](../tests/BotProfileManagement.test.tsx)、[文件状态](../tests/file-workspace-state.test.tsx)；历史写入证据仍需当前共享组件统一回归 |
| FEATURE:BOT-06：默认工作目录 | R-BOT-05 | B06 | [BOT 配置接口](../tests/bot-profile-api.test.ts)、[资料管理](../tests/BotProfileManagement.test.tsx) |
| FEATURE:BOT-07：技能查看、编辑、启停与保护 | R-BOT-06 | B07 | [BOT 技能接口](../tests/bot-profile-api.test.ts)、[资料管理](../tests/BotProfileManagement.test.tsx) |
| FEATURE:BOT-12：技能卡片、README/Skill文档与唯一共享文件组合 | R-BOT-08、R-FILE-01/02 | B09、B05、F01–F05 | [技能列表与详情](../src/features/bot-profile/BotSkillsPanel.tsx)、[技能文件来源](../src/features/bot-profile/SkillFileWorkspace.tsx)、[共享文件工作区](../src/components/FileWorkspacePanel.tsx)：六个入口统一；业务页不再直接装配`FileTree`/`FileEditor`。最终统一回归待执行 |
| FEATURE:BOT-13：BOT名片预览与全屏管理工作台 | R-BOT-09 | B10 | [目录入口](../src/components/BotsView.tsx)、[名片弹窗](../src/features/bot-directory/BotPreviewDialog.tsx)、[工作台](../src/components/BotProfileView.tsx)、[目录测试](../tests/BotsView.test.tsx)、[资料管理测试](../tests/BotProfileManagement.test.tsx)；[本轮记录](qa/customer-acceptance/bot-preview-dialog-20261121.md)说明统一“查看详情”和项目Tab，按用户要求最终统一回归待执行 |
| FEATURE:BOT-14：BOT文档默认SOUL、记忆/日记分栏、严格范围与排序 | R-BOT-10、R-FILE-02 | B11、B05、F03、F04 | [文档接口](../src/services/bot-profile-api.ts)、[文档工作区](../src/features/bot-profile/BotFilesPanel.tsx)、[工作台](../src/components/BotProfileView.tsx)、[API测试](../tests/bot-profile-api.test.ts)、[资料管理测试](../tests/BotProfileManagement.test.tsx)、[App导航](../tests/App.navigation.test.tsx)；测试源码已同步但未运行，见[BOT文档栏目](qa/customer-acceptance/bot-document-tabs-20261121.md) |
| FEATURE:BOT-08：详情 Tab、深链与离开保护 | R-NAV-01、R-NAV-02、R-FILE-02 | N01、N02、N03、B05、B06、B07 | [App 导航](../tests/App.navigation.test.tsx)、[资料管理](../tests/BotProfileManagement.test.tsx) |
| FEATURE:BOT-09：新建真实 BOT | R-BOT-02 | B03 | [创建协议](../tests/create-bot-service.test.ts)、[创建表单](../tests/CreateBotDialog.test.tsx)、[App 创建入口](../tests/App.session-management.test.tsx) |
| FEATURE:BOT-10：就地创建、改名、解散分组及换组 | R-DEPT-01、R-DEPT-02、R-DEPT-03、R-DEPT-04、R-DEPT-05 | D01–D10 | [原生分组协议](../tests/bot-departments.test.ts)、[目录连续操作](../tests/DepartmentManager.test.tsx)、[卡片入口](../tests/BotCard.test.tsx)、[App 跨页验证](../tests/App.bot-management.test.tsx)。逐项结果见[本轮验收](qa/customer-acceptance/inline-groups.md)。 |
| FEATURE:BOT-11：显示名、简介、默认模型 | R-BOT-07 | B08 | [设置协议](../tests/bot-settings-service.test.ts)、[设置界面](../tests/BotSettingsPanel.test.tsx)、[App 设置入口](../tests/App.session-management.test.tsx) |
| FEATURE:CHAT-01、FEATURE:CHAT-02、FEATURE:CHAT-05：会话聚合、分页、筛选与状态 | R-SES-01、R-SES-02、R-CRON-02 | S01、S02、S03、S05、T04 | [会话索引](../tests/useSessionIndex.test.tsx)、[分页](../tests/session-pagination.test.ts)、[会话清单](../tests/SessionsView.test.tsx)、[会话状态](../tests/conversations.test.ts) |
| FEATURE:CHAT-03：会话清单与聊天分栏 | R-SES-01、R-UX-01 | S01、X01 | [会话清单](../tests/SessionsView.test.tsx)、[页面布局](../tests/page-layout.test.tsx)、[App 导航](../tests/App.navigation.test.tsx) |
| FEATURE:CHAT-04、FEATURE:CHAT-06、FEATURE:CHAT-08：发送、流式、停止、重试、输入法与草稿 | R-SES-02、R-HOME-01、R-NAV-01 | S03、S04、S05、H02 | [会话控制](../tests/conversations.test.ts)、[聊天界面](../tests/ChatView.test.tsx)、[草稿](../tests/conversation-drafts.test.tsx)、[群输入](../tests/GroupChatView.test.tsx) |
| FEATURE:CHAT-07、FEATURE:CHAT-15：阅读位置、最新历史、Markdown 与折叠 | R-SES-03 | S06、S07 | [历史分页](../tests/chat-history-pages.test.ts)、[滚动](../tests/chat-history-scroll.test.tsx)、[原生投影](../tests/chat-message-projection.test.ts)、[渲染](../tests/chat-message-renderer.test.tsx)；2026-12-02 与编辑器同一解析取舍，见[remark 插件回归](../tests/remark-avoid-accidental-blocks.test.ts)与[记录](qa/customer-acceptance/markdown-accidental-structure-20261202.md) |
| FEATURE:CHAT-09、FEATURE:CHAT-10：审批、澄清与结果不明 | R-PROMPT-01 | P01、P02 | [请求状态](../tests/pending-requests.test.ts)、[显式回应面板](../tests/PendingRequestsPanel.test.tsx)、[会话控制](../tests/conversations.test.ts)；Lite 丢弃入口仍未提供 |
| FEATURE:CHAT-11、FEATURE:CHAT-12、FEATURE:CHAT-17：共享命令、/model、/reasoning | R-CMD-01 | C01、C02、C05 | [模型协议](../tests/chat-composer-model-service.test.ts)、[命令执行](../tests/session-command.test.tsx)、[输入组件](../tests/ChatComposer.test.tsx)、[宿主集成](../tests/App.composer.test.tsx) |
| FEATURE:CHAT-13、FEATURE:CHAT-14：真实技能与文件引用 | R-CMD-02 | C03、C04 | [补全与调用协议](../tests/chat-composer-service.test.ts)、[输入组件](../tests/ChatComposer.test.tsx)、[聊天命令](../tests/ChatView.commands.test.tsx) |
| FEATURE:CHAT-16：标题、元信息与标题菜单（重新生成标题／编辑） | R-SES-04、R-SES-05 | S08、S09 | [标题协议](../tests/session-title-service.test.ts)、[标题界面](../tests/session-title-ui.test.tsx)、[改名入口](../tests/SessionActions.test.tsx)、[会话上下文](../tests/session-context.test.tsx) |
| FEATURE:CHAT-18：项目/cwd 与会话文件 | R-SES-04、R-FILE-01、R-FILE-02 | S08、F01、F03、F05 | [上下文协议](../tests/session-context-service.test.ts)、[上下文状态](../tests/session-context.test.tsx)、[App 导航](../tests/App.navigation.test.tsx) |
| FEATURE:CHAT-19：手动改名、归档/恢复、删除 | R-SES-06 | S10、S11、S12 | [管理协议](../tests/session-management-service.test.ts)、[操作界面](../tests/SessionActions.test.tsx)、[App 管理](../tests/App.session-management.test.tsx)、[删除草稿隔离](../tests/conversation-draft-deletion.test.tsx) |
| FEATURE:GROUP-01、FEATURE:GROUP-05：原生群清单、筛选与创建 | R-GROUP-01 | G01、G02 | [原生投影](../tests/domain-api.test.ts)、[创建协议](../tests/group-creation-service.test.ts)、[创建界面](../tests/GroupCreatePanel.test.tsx)、[App 群入口](../tests/App.navigation.test.tsx) |
| FEATURE:GROUP-02、FEATURE:GROUP-03、FEATURE:GROUP-04：群日志、同步、分页与呈现 | R-GROUP-02 | G03、G04 | [群分页](../tests/domain-api.test.ts)、[群聊天](../tests/GroupChatView.test.tsx)、[共享渲染](../tests/chat-message-renderer.test.tsx)；真实双端同步须查历史 LIVE 证据 |
| FEATURE:AUTOMATION-01、FEATURE:AUTOMATION-02：定时任务生命周期与执行控制 | R-CRON-01 | T01、T02、T03 | [任务协议](../tests/bot-automation-service.test.ts)、[任务界面](../tests/bot-automation-ui.test.tsx) |
| FEATURE:AUTOMATION-03：任务内只读运行记录 | R-CRON-02 | T04 | [运行记录](../tests/cron-run-records.test.ts)、[记录界面](../tests/CronRunDetails.test.tsx) |
| FEATURE:CONNECTION-01、FEATURE:CONNECTION-02：MCP 管理、凭据与 OAuth | R-CONN-01 | M01、M02、M03 | [MCP 协议](../tests/connections-mcp-service.test.ts)、[MCP 界面](../tests/connections-mcp-ui.test.tsx) |
| FEATURE:CONNECTION-03：原生账号托管连接 | R-CONN-04 | M08 | [托管连接](../tests/connections-hosted.test.tsx)；原生能力开关/外部账号条件限制真实授权 |
| FEATURE:CONNECTION-04：市场目录、安装与连接 Tab | R-CONN-02、R-CONN-03、R-NAV-02 | M04、M05、M06、M07、N02 | [目录安装协议](../tests/connections-catalog-service.test.ts)、[市场与 Tab](../tests/connections-catalog-ui.test.tsx)、[App 导航](../tests/App.navigation.test.tsx) |
| FEATURE:PROJECT-01、FEATURE:PROJECT-04、FEATURE:PROJECT-06：项目列表、原生会话与就地聊天 | R-PRJ-01、R-PRJ-03、R-UX-01 | J01、J04、X01 | [项目会话投影](../tests/file-workspace-state.test.tsx)、[App 工作区](../tests/App.navigation.test.tsx)、[布局](../tests/page-layout.test.tsx) |
| FEATURE:PROJECT-07：项目新草稿选BOT与目录讨论发现 | R-PRJ-04、R-PRJ-03、R-DATA-01 | J07、J04、X03 | [目录API](../tests/directory-session-api.test.ts)、[发现分页](../tests/project-directory-conversations.test.tsx)、[标题查找](../tests/ProjectConversationPicker.test.tsx)、[接收者草稿](../tests/project-draft-recipient.test.tsx)、[既有草稿](../tests/conversation-drafts.test.tsx)、[App导航](../tests/App.navigation.test.tsx)及[沉浸拒绝接线](../tests/ChatView.test.tsx)；[报告](qa/customer-acceptance/project-bot-continuation-20261118.md)记录最终AUTO、真实首发/重新发现及短窗口限定通过；复杂分页/失败主要AUTO，DF-06 Escape开放 |
| FEATURE:PROJECT-02、FEATURE:PROJECT-03：owner/member 与 BOT 资料往返 | R-PRJ-02、R-BOT-03 | J02、J03、B04 | [成员存储](../tests/project-members.test.ts)、[App 往返](../tests/App.navigation.test.tsx) |
| FEATURE:PROJECT-05、FEATURE:BOARD-01、FEATURE:BOARD-02：原生看板、项目绑定与切换 | R-BOARD-01 | J05 | [绑定核对](../tests/board-project-context.test.ts)、[原生接口](../tests/domain-api.test.ts)、[页面布局](../tests/page-layout.test.tsx) |
| FEATURE:FILE-01、FEATURE:FILE-02、FEATURE:FILE-07：目录、多根与懒树 | R-FILE-01 | F01、F02 | [目录树](../tests/FileTree.test.tsx)、[文件工作区](../tests/file-workspace.test.tsx)、[App 工作区](../tests/App.navigation.test.tsx) |
| FEATURE:FILE-03、FEATURE:FILE-04、FEATURE:FILE-06：真实保存、拒写与冲突 | R-FILE-02 | F03、F04 | [文件状态与原生写入](../tests/file-workspace-state.test.tsx)、[文件工作区](../tests/file-workspace.test.tsx) |
| FEATURE:FILE-05：未保存保护及身份/路径隔离 | R-FILE-02、R-FILE-03、R-NAV-01 | F05、N03、A03 | [App 导航保护](../tests/App.navigation.test.tsx)、[身份生命周期](../tests/App.lifecycle.test.tsx)、[文件工作区](../tests/file-workspace.test.tsx) |
| FEATURE:IMM-01、FEATURE:IMM-02、FEATURE:IMM-03、FEATURE:IMM-04：项目/普通 cwd 沉浸、会话与退出 | R-FILE-03、R-PRJ-03、R-UX-01 | F06、F05、J04、X01 | [App 工作区](../tests/App.navigation.test.tsx)、[文件状态](../tests/file-workspace-state.test.tsx)、[布局](../tests/page-layout.test.tsx) |
| FEATURE:UX-01、FEATURE:UX-02：区域反馈与中文文案 | R-UX-02、R-BOT-01、R-SES-01、R-FILE-01、R-BOARD-01 | X02、B02、S01、F01、J05 | [目录反馈](../tests/BotsView.test.tsx)、[会话反馈](../tests/SessionsView.test.tsx)、[文件反馈](../tests/file-workspace.test.tsx)、[布局](../tests/page-layout.test.tsx)；文案没有独立逐页场景 |
| FEATURE:UX-03、FEATURE:UX-04：键盘、焦点、选择器与全高面板 | R-UX-01、R-UX-02 | X01、X02 | [Select](../tests/Select.test.tsx)、[Sidebar](../tests/Sidebar.test.tsx)、[页面布局](../tests/page-layout.test.tsx)；不等于完整辅助技术认证 |
| FEATURE:FILE-08：Markdown阅读、源码及同文件状态 | R-FILE-04、R-FILE-02/03 | F07、F03–F06 | [文件阅读](../tests/file-reading.test.tsx)、[文件状态](../tests/file-workspace-state.test.tsx)、[文件工作区](../tests/file-workspace.test.tsx) |
| FEATURE:FILE-09：普通项目文件/文件夹混排与名称/类型排序 | R-FILE-06 | F09 | [文件工作区](../tests/file-workspace.test.tsx)；等待后续统一回归 |
| FEATURE:FILE-10：沉浸工作区实时编辑与外部修改同步 | R-FILE-07、R-FILE-02 | F10 | [同步引擎](../tests/live-file-sync.test.ts)、[App 文件引用与实时编辑](../tests/App.file-reference.test.tsx)；浏览器与真实写盘见[本轮记录](qa/customer-acceptance/live-file-editing-20261127.md) |
| FEATURE:FILE-11：沉浸工作区 Markdown 实时预览 | R-FILE-08、R-FILE-07 | F11 | [App 文件引用与实时编辑](../tests/App.file-reference.test.tsx)（默认实时预览下输入并自动写回）；[实时预览双链](../tests/markdown-live-wiki.test.ts)（解析、隐藏标记、打开与找不到、作废、图片嵌入）；预览渲染与复选框的临时核对及浏览器口径见[本轮记录](qa/customer-acceptance/markdown-live-preview-20261127.md)与[双链补充](qa/customer-acceptance/markdown-live-wikilinks-20261127.md)；2026-12-02 解析取舍见[意外结构记录](qa/customer-acceptance/markdown-accidental-structure-20261202.md)，回归[markdown-syntax](../tests/markdown-syntax.test.ts) |
| FEATURE:FILE-12：`@` 引用、链接修复与本地图片 | R-FILE-08、R-FILE-07 | F11 | [链接测试](../tests/file-links.test.tsx)；[编辑规则与表格](../tests/markdown-live-editing.test.ts)；[记录](qa/customer-acceptance/markdown-editor-links-20261129.md) |
| FEATURE:FILE-13：项目内移动并更新链接 | R-FILE-07、R-DATA-01 | F11 | [插件接口](../tests/plugin/test_plugin_api.py)；[移动界面](../tests/file-move.test.tsx)；[App 接线](../tests/App.file-reference.test.tsx)；[记录](qa/customer-acceptance/markdown-editor-links-20261129.md) |
| FEATURE:FILE-14：目录树滚动、菜单与拖动 | R-FILE-07、R-UX-02 | F11 | [菜单与拖动](../tests/file-move.test.tsx)；[目录树](../tests/FileTree.test.tsx)；横向滚动与高亮仅样式，未经浏览器验收；[记录](qa/customer-acceptance/markdown-editor-links-20261129.md) |
| FEATURE:FILE-15：沉浸栏宽调整 | R-UX-02、R-UX-03 | X06 | [拖动与记忆](../tests/pane-resizer.test.tsx)；实际布局未经浏览器验收；[记录](qa/customer-acceptance/markdown-editor-links-20261129.md) |
| FEATURE:FILE-16：渐进式全选 | R-FILE-08、R-UX-02 | F11 | [选区层级](../tests/markdown-live-select.test.ts)；浏览器未验收；[记录](qa/customer-acceptance/markdown-editor-links-20261129.md) |
| FEATURE:FILE-17：斜杠命令 | R-FILE-08 | F11 | 暂无回归测试（按用户要求未新增）；[记录](qa/customer-acceptance/markdown-editor-links-20261129.md) |
| FEATURE:FILE-18：目录树图标与新建 | R-FILE-07、R-UX-02 | F11 | 暂无回归测试（按用户要求未新增）；[记录](qa/customer-acceptance/notion-database-20261129.md) |
| FEATURE:FILE-19：Notion 式数据库 | R-FILE-07、R-DATA-01（新增范围，基线需求待追加） | F11 | 暂无回归测试（按用户要求未新增）；[记录](qa/customer-acceptance/notion-database-20261129.md) |
| FEATURE:FILE-20：文内批注 | R-FILE-07（新增范围，基线需求待追加） | F11 | [适配层测试](../tests/doc-comments.test.ts)、上游自带测试（`npm run test:comments-upstream`）；[记录](qa/customer-acceptance/doc-comments-20261129.md) |
| FEATURE:FILE-21：选区右键菜单 | R-FILE-08、R-UX-02 | F11 | [菜单](../tests/selection-menu.test.ts)、[批注锚点](../tests/doc-comments.test.ts)；[记录](qa/customer-acceptance/doc-comments-20261129.md) |
| FEATURE:FILE-22：统一文件组件与目录树 | R-FILE-07、R-UX-02 | F11 | 本轮未新增、未运行测试（按用户要求）；原“编辑→保存”相关用例已过时；[记录](qa/customer-acceptance/unified-file-editor-20261130.md) |
| FEATURE:FILE-23：编辑前确认 | R-FILE-07、R-UX-02 | F11 | 未新增测试（按用户要求）；[记录](qa/customer-acceptance/unified-file-editor-20261130.md) |
| FEATURE:FILE-24：更多文件类型 | R-FILE-07、R-UX-02 | F11 | 未新增自动化测试；浏览器样例核对见[记录](qa/customer-acceptance/file-types-20261130.md) |
| FEATURE:FILE-25：列表缩进与分层标记 | R-FILE-07、R-UX-02 | F11 | 未新增回归测试（按用户要求） |
| FEATURE:FILE-26：阅读排版主题 | R-FILE-07、R-UX-02 | F11 | 未新增测试；浏览器样例核对 |
| FEATURE:FILE-27：表格结束规则同 Obsidian | R-FILE-07 | F11 | 未新增回归测试 |
| FEATURE:CHAT-20：当前文件加入目标草稿 | R-FILE-05、R-DATA-01 | F08、C04、S05 | [引用规则](../tests/file-reference.test.ts)、[引用按钮](../tests/file-reference-button.test.tsx)、[App接线](../tests/App.file-reference.test.tsx)、[草稿](../tests/conversation-drafts.test.tsx) |
| FEATURE:UX-05：小屏笔记本材料与对话 | R-UX-03、R-UX-02 | X06、X02 | [面板状态](../tests/WorkspacePanels.test.tsx)、[会话工作区](../tests/ConversationWorkspace.test.tsx)、[布局](../tests/page-layout.test.tsx)；BROWSER/AT证据单列 |
| FEATURE:CHAT-21：长用户消息可逆阅读与完整公开原文复制 | R-SES-07、R-SES-03、R-UX-02/03 | S13、S06/S07、X06 | [长用户消息](../tests/user-message-reading.test.tsx)、[阅读滚动与身份](../tests/message-reading-scroll.test.tsx)、[旧页锚点](../tests/chat-history-scroll.test.tsx)、[消息渲染](../tests/chat-message-renderer.test.tsx)、[公开投影](../tests/chat-message-projection.test.ts)；执行层级见[本轮记录](qa/customer-acceptance/message-reading-20261118.md) |
| FEATURE:CHAT-22：可信发送时材料、问题与回复分层 | R-SES-08、R-SES-07、R-UX-02/03 | S14、S13、X06 | [原生投影](../tests/chat-message-projection.test.ts)、[REST恢复](../tests/chat-history-pages.test.ts)、[错误终态](../tests/conversations.test.ts)、[结构化阅读](../tests/user-message-reading.test.tsx)；CONTRACT/AUTO/LIVE持久化/限定BROWSER与AT见[本轮报告](qa/customer-acceptance/material-provenance-20261118.md) |
| FEATURE:CHAT-23：上下文用量与分类明细 | R-SES-09、R-DATA-01 | S15 | [上下文用量](../tests/context-usage.test.tsx)（AUTO）；浏览器与真实后端未执行 |
| FEATURE:UX-06：跨尺寸任务面板与位置 | R-UX-04、R-UX-03、R-NAV-01 | X07、X06、F05 | [任务面板连续性](../tests/workspace-continuity.test.tsx)、[面板状态](../tests/WorkspacePanels.test.tsx)、[会话工作区](../tests/ConversationWorkspace.test.tsx)、[位置连续性](../tests/task-continuity-scroll.test.tsx)、[布局](../tests/page-layout.test.tsx)、[App导航](../tests/App.navigation.test.tsx)；最终AUTO/构建及顺序旅程限定通过，见[本轮记录](qa/customer-acceptance/task-continuity-20261118.md)；本轮[尾帧过渡回归](../tests/workspace-wheel-transition.test.tsx)与原重叠BROWSER另限定关闭MR-02已知窗口 |
| FEATURE:UX-08：可信对象与地点状态 | R-UX-06、R-UX-02、R-SES-06 | X09、X02、S10 | [上下文读取](../tests/session-context.test.tsx)、[纯展示推导](../tests/session-context-presentation.test.ts)、[头部状态](../tests/session-context-header.test.tsx)、[会话管理](../tests/SessionActions.test.tsx)、[App导航](../tests/App.navigation.test.tsx)；最终AUTO/构建与代表真实任务、局部AT限定通过，见[本轮报告](qa/customer-acceptance/session-context-confidence-20261118.md)；受控GET失败不是后端故障，DF-04/05保留 |
| FEATURE:UX-07：短窗口讨论层级 | R-UX-05、R-SES-06、R-NAV-03 | X08、S13、N04 | [讨论层级](../tests/discussion-header.test.tsx)、[标题反馈](../tests/session-title-ui.test.tsx)、[单聊](../tests/ChatView.test.tsx)、[群聊](../tests/GroupChatView.test.tsx)、[App导航](../tests/App.navigation.test.tsx)；定向通过，最终范围与执行见[本轮记录](qa/customer-acceptance/discussion-focus-20261118.md)；已加载后代表旅程与局部键盘限定通过，当轮DF-01/02由后续X09限定处理，完整AT边界保留 |

## 跨功能约束与范围边界

以下使用需求和矩阵已有编号，不为质量门槛或未交付能力创造 FEATURE ID。

| 需求 / 决策 | 场景 | 映射说明与核查入口 |
| --- | --- | --- |
| R-DATA-01 | X03 | 适用于全部功能：Hermes 为业务真源，project member 是唯一自有持久化业务关系。查[架构](ARCHITECTURE.md)、[服务适配器](../src/services/)、[成员存储测试](../tests/project-members.test.ts)及最终门槛中的原生/存储边界。源代码检查不等于全部真实操作通过。 |
| R-DELIVERY-01 | X04、X05 | 适用于本次交付：源码、测试/构建、预览一致以及 QA 清理/保留交接。查[最终核验](qa/evidence/bot-directory/final-verification.json)、[交付与清理](qa/customer-acceptance/completion.md)，不是独立用户功能。 |
| D-GROUP | G05 | 群成员编辑/解散本轮不提供；没有对应已交付 FEATURE 或独立 R 项，不把 GROUP 功能组外推为完整管理。 |
| D-PRJ、D-BOARD | J06 | 项目全量 CRUD、owner 迁移、看板任务编辑本轮不提供；没有对应已交付 FEATURE 或独立 R 项，已有项目/看板映射只涵盖展示与协作范围。 |
| D-BOT、D-SKILL、D-DEPT、D-PACKAGE | 无独立场景行 | BOT 删除/克隆、技能安装/卸载、完整 cron 高级字段、Desktop 空组/排序、安装包/公网运维未交付。保留在[需求能力决策](qa/customer-acceptance/requirements.md)与[功能边界](FEATURES.md)，不编造 R 或场景 ID。 |

`HOME-03` 的快捷入口、`UX-02` 的全页中文文案没有独立的一对一场景；上表提供的是最近的用户任务与测试入口，不能据此声称两项已获逐项完整验收。`CHAT-10` 对应 P02，但 Lite 内的 `resolve_unknown` 丢弃动作仍缺；文件、简介/默认模型等写入也不具备跨客户端原子事务保证。外部 OAuth/托管连接、完整读屏/缩放和所有设备组合的边界以最终门槛为准。

## 执行证据与维护

- 2026-11-17 历史全量 AUTO：[最终 JSON](qa/evidence/bot-directory/final-fixed-vitest.json)与[日志](qa/evidence/bot-directory/final-fixed-tests.log)，67 个测试文件、797 项通过，0 失败、0 跳过。此数字是单元/组件/App 自动化结果，不是客户场景数；当前结果查[本轮记录](qa/customer-acceptance/task-continuity-20261118.md)。
- 2026-11-17 历史 TypeScript 与生产构建：[构建日志](qa/evidence/bot-directory/final-fixed-build.log)；当时的预览产物一致性见[最终核验](qa/evidence/bot-directory/final-verification.json)。
- 真实操作、原生读回、继承历史、清理与未覆盖条件：先看[交付结果](qa/customer-acceptance/completion.md)和[最终门槛](qa/customer-acceptance/final-gates.md)，再沿证据链接查原始记录。[独立 UX 报告](qa/customer-acceptance/final-ux-review.md)只支持其实际查看的代表画面。
- 添加或变更功能时沿用 FEATURES 的稳定 ID，同时核对需求、矩阵和测试入口；需要新验收承诺时先更新来源文档，不在本页暗增范围。本轮执行结果按[专项记录](qa/customer-acceptance/task-continuity-20261118.md)分层报告，不用链接校验代替应用验证。

历史静态校验基线为 FEATURE 75/75、R 44/44、场景 80/80；后续追加编号以上述增量为准，不拿历史总数冒充当前覆盖率。当前链接结果单列在专项记录。编号出现率仅衡量本索引是否漏项，不衡量实现或执行覆盖率。

## 2026-11-25 界面改版追加

**FEATURE:UI-01…UI-09** 对应方案 [整体设计方案](proposals/ui-design-diagnosis-and-plan.md)。本轮未追加新的 `R-` 需求与场景编号：这是对既有页面的呈现与信息架构调整，原需求与场景的语义不变。证据与限制见 [本轮记录](qa/customer-acceptance/ui-redesign-20261125.md)；各层结果分别记录，不合并为通过。

## 2026-11-27 会话顶部栏追加

**FEATURE:UI-14**：沿用 R-UX-05、R-SES-06 与场景 X08，追加用户本轮要求，未新增 R/场景编号。测试入口：[顶部栏操作](../tests/discussion-header-actions.test.tsx)、[App 接线：进入沉浸](../tests/App.navigation.test.tsx)、[标题反馈](../tests/session-title-ui.test.tsx)；结果与限制见[本轮记录](qa/conversation-header-20261127.md)。

## 2026-11-27 项目清单追加

| FEATURE | 需求 | 覆盖 | 状态 |
| --- | --- | --- | --- |
| PROJECT-08 | R-PRJ-01（用户 2026-11-27 追加：清单页可创建项目） | [新建项目](../tests/project-create.test.tsx)、[App 导航](../tests/App.navigation.test.tsx) | AUTO 定向通过；BROWSER/LIVE/AT 未执行；见[记录](qa/project-create-20261127.md) |
| PROJECT-09 | R-PRJ-01、R-NAV-03（用户 2026-11-27 追加：固定快速访问） | 无专门测试 | 已接线；仅 STATIC；见[记录](qa/project-create-20261127.md) |

## 2026-11-28 桌面应用连接选择追加

| FEATURE | 需求 | 覆盖 | 状态 |
| --- | --- | --- | --- |
| DESKTOP-01～03 | 用户 2026-11-28 追加：参考官方 Desktop 选择连接、检测安装、后台启动且不随应用退出停止 | 无测试 | 用户要求本轮不写测试、不验收；仅语法检查与 desktop 构建 |

## 2026-11-28 项目成员改存 Hermes

| FEATURE | 需求 | 覆盖 | 状态 |
| --- | --- | --- | --- |
| DATA-MEMBER | R-DATA-01（用户 2026-11-28：成员需能迁移导出） | [成员存储](../tests/project-members.test.ts) | AUTO 4项通过；LIVE/BROWSER 未执行。App.* 组件测试另有 29 项失败，改动前后清单一致 |

## 2026-11-28 测试对齐

同日修复两项发现后，自动化全量 1198 项通过、14 项跳过，typecheck 通过；此前各节写的 App.* 29 项失败已由测试改写消除。范围与未覆盖项见[记录](qa/test-alignment-20261128.md)。

## 2026-11-28 新建项目改为选择文件夹

| FEATURE | 需求 | 覆盖 | 状态 |
| --- | --- | --- | --- |
| PROJECT-10 | R-PRJ-01（用户 2026-11-28：目录需选择，不能输入） | [新建项目](../tests/project-create.test.tsx)、[App 导航](../tests/App.navigation.test.tsx) | AUTO 通过；BROWSER/LIVE/AT 未执行 |

## 2026-11-28 Hermes 插件

| FEATURE | 需求 | 覆盖 | 状态 |
| --- | --- | --- | --- |
| PLUGIN-01～02 | 用户 2026-11-28：做成插件，webapp 由 gateway 托管 | 无自动化测试 | STATIC：typecheck、`hermes plugins validate`；LIVE 仅隔离目录静态路由；BROWSER/AT 未执行 |
