---
_id: 01MA13XN8TM57K8A
---
# 功能、需求与验收追踪

SETUP-01 · Windows 上检查已有安装、启动工作台和本机登录的[实测与限制](qa/windows-desktop-base-bots.md#parallels-复测2026-12-31)对应[首次设置场景](qa/customer-acceptance/test-matrix.md#setup-01)。

[2026-12-31 桌面验收](qa/windows-desktop-base-bots.md)追踪 `R-BOT-AI-01` → `BOT-AI-01` 和 `R-DBASE-WIN-01` → `DBASE-WIN-01`。参见[需求](qa/customer-acceptance/requirements.md)与[场景](qa/customer-acceptance/test-matrix.md)。

CHAT-11 / CHAT-17 · R-CMD-DESKTOP-01 → [验收条件](qa/customer-acceptance/requirements.md#r-cmd-desktop-01) → [场景](qa/customer-acceptance/test-matrix.md#cmd-desktop-01) → [逐项对照与验证](qa/desktop-slash-results.md)。


**CHAT-11、CHAT-14 · R-CMD-01、R-CMD-02 · C04、C05**　[输入菜单与首条命令验证](qa/composer-native-20261230.md) · [会话集成](../tests/App.composer.test.tsx) · [提及解析](../tests/bot-mentions.test.ts) · [添加菜单](../tests/composer-add-menu.test.tsx)。

**2026-12-30 · [FEATURE:SETUP-01](FEATURES.md#桌面首次设置)**　[首次设置需求](qa/customer-acceptance/requirements.md#r-setup-01) → [桌面向导设计](DESIGN.md#桌面首次设置)与[用户步骤](USER-GUIDE.md#第一次在这台电脑上使用) → [SETUP-01.1～.13](qa/customer-acceptance/test-matrix.md#setup-01)。[执行结果与限制](qa/desktop-setup-20261230.md)。原有 [A05](qa/customer-acceptance/test-matrix.md#a05)、[A06](qa/customer-acceptance/test-matrix.md#a06) 只覆盖连接与恢复。

八步、停止安装、密码框和面向普通用户的文案见[macOS 操作记录](qa/desktop-setup-20261230.md)与 [Windows 全新安装和重试](qa/windows-desktop-utm-20261230.md)。下表的自动化文件对应先前实现，尚未按最新交互更新。

| SETUP-01 场景 | [测试目录](../tests/)与验收边界 |
| --- | --- |
| .1～.3、.5、.6、.8 本机安装与复用、远程连接、重开与网页版 | [向导界面](../tests/DesktopSetup.test.tsx)、[本机完成标记](../tests/desktop-setup.test.ts)、[本机安装检查](../tests/desktop-setup-local.test.ts)、[工作台连接](../tests/App.lifecycle.test.tsx) |
| .4、.9～.11 常用服务置顶、完整目录与搜索、授权取消、敏感输入和默认模型 | [向导界面](../tests/DesktopSetup.test.tsx)、[服务协议](../tests/setup-provider.test.ts) |
| .7、.12、.13 预选、沿用、用户手动发送及实际回复 | 见[桌面实机记录](qa/desktop-setup-20261230.md)。区分配置核对、模型实际回答与完成标记写入。云端账号待验收。Windows 按[独立记录](qa/windows-desktop-utm-20261230.md)逐项判定 |
| .14～.18 运行包、受管重开、本地模型与旧资料保护 | [本机与 CI](desktop-runtime.md) · [主进程](../desktop/bundled-runtime.mjs) · [识别与核对](../src/features/setup/provider-catalog.ts) · [实测与尚未验证项](qa/desktop-runtime-20261230.md) |

**2026-12-30 · FILE-30**　[R-FILE-14](qa/customer-acceptance/requirements.md#r-file-14) → [F17](qa/customer-acceptance/test-matrix.md#f17) → [回收与重读](../tests/file-tab-residency.test.tsx)、[位置恢复](../tests/tab-view-state.test.tsx)、[数据库编辑保护](../tests/bases-tab-retention.test.tsx)、[标签导航](../tests/file-tabs.test.tsx) → [实测和限制](qa/file-tabs-memory-20261230.md)。

**2026-12-30 · AUTH-01～03、DESKTOP-01～03**　[R-AUTH-01](qa/customer-acceptance/requirements.md#r-auth-01) → [A06](qa/customer-acceptance/test-matrix.md#a06) → [本机启动](../tests/desktop-local-connect.test.ts)、[登录与求助](../tests/HermesAuthDialog.test.tsx)、[连接生命周期](../tests/App.lifecycle.test.tsx) → [结果与边界](proposals/daydayos-connection.md#证据与限制)。

**2026-12-30 · CHAT-12 / R-CMD-01 / C02**　[模型菜单窄栏回归](../tests/ChatView.commands.test.tsx)与[浏览器结果](qa/customer-acceptance/completion.md#模型菜单裁剪)。

**2026-12-30 · WIN-ICON-01 / FILE-13**　[Windows 图标与文件错误](qa/customer-acceptance/requirements.md#r-file-13) → [F16](qa/customer-acceptance/test-matrix.md#f16) → [结果](qa/win-icon-file-errors-20261230.md)。

**FEATURE:DOCTOR-01 / [R-DOCTOR-01](qa/customer-acceptance/requirements.md#r-doctor-01) / [DOCTOR-08～12](qa/customer-acceptance/test-matrix.md#doctor-08至12)**　[技能定位](../skills/daydayos-doctor/SKILL.md) → [前置环境与 Hermes](../skills/daydayos-doctor/references/hermes.md) → [插件与桌面](../skills/daydayos-doctor/references/daydayos.md) → [预检测试](../tests/daydayos-doctor/preflight.cases.mjs)、[范围和连接测试](../tests/daydayos-doctor/check.cases.mjs)及[本轮结果](qa/daydayos-doctor-bootstrap-20261228.md)。保留[早期场景](qa/customer-acceptance/test-matrix.md#doctor-01至07)。

**2026-12-30 · [DOCTOR-13～16](qa/customer-acceptance/test-matrix.md#doctor-13至16)**　[PowerShell 验收](../skills/daydayos-doctor/references/hermes.md#windows-powershell-验收) → [命令解析](../skills/daydayos-doctor/scripts/check-hermes.ps1) → [Windows 用例](../tests/daydayos-doctor/windows-command.cases.ps1)与[结果](qa/daydayos-doctor-powershell-20261230.md)。

**2026-12-27 · FEATURE:AVATAR-01 / R-AVATAR-01 / AVATAR-01**　优化渲染时保留各 BOT 的个性化动作。核对同一身份的造型与节奏、空闲和工作状态切换、离屏暂停与恢复、减少动态效果，并在相同条件下比较渲染开销。见[组件测试](../tests/BotAvatar.test.tsx)和[本轮证据与限制](qa/avatar-motion-20261227.md)。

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
| FEATURE:AUTH-01、FEATURE:AUTH-02、FEATURE:AUTH-03：进入工作台后恢复连接、左下角状态与后台切换、Desktop 本机静默认证、Webapp 登录与退出 | [R-AUTH-01](qa/customer-acceptance/requirements.md#r-auth-01)、R-NAV-02、R-FILE-02 | A01、A02、A03、A04、[A05](qa/customer-acceptance/test-matrix.md#a05) | [Desktop 本机认证](../tests/desktop-webapp-auth.test.ts)与[本轮记录](qa/local-webapp-auth-20261229.md) · [认证](../tests/auth.test.ts)、[连接状态与切换](../tests/hermes-connection.test.tsx)、[Gateway](../tests/gateway-client.test.ts)、[认证弹窗](../tests/HermesAuthDialog.test.tsx)、[身份与未保存内容](../tests/App.lifecycle.test.tsx)、[布局与导航](../tests/page-layout.test.tsx) |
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
| FEATURE:BOT-10 / UI-10：官方分组区块与标签并存（吸顶分组、紧凑卡片、拖拽/菜单移组、名片快捷标签） | R-DEPT-01～05、R-BOT-01 | D01–D10、B01、B10 | [原生分组协议](../tests/bot-departments.test.ts)、[卡片](../tests/BotCard.test.tsx)、[目录分组/拖拽/名片标签](../tests/BotsView.test.tsx)（2026-12-30 AUTO/BUILD 通过，37/37；真实浏览器待验） |
| FEATURE:BOT-11：显示名、简介、默认模型 | R-BOT-07 | B08 | [设置协议](../tests/bot-settings-service.test.ts)、[设置界面](../tests/BotSettingsPanel.test.tsx)、[App 设置入口](../tests/App.session-management.test.tsx) |
| FEATURE:CHAT-01、FEATURE:CHAT-02、FEATURE:CHAT-05：会话聚合、分页、筛选与状态 | R-SES-01、R-SES-02、R-CRON-02 | S01、S02、S03、S05、T04 | [会话索引](../tests/useSessionIndex.test.tsx)、[分页](../tests/session-pagination.test.ts)、[会话清单](../tests/SessionsView.test.tsx)、[会话状态](../tests/conversations.test.ts) |
| FEATURE:CHAT-03：会话清单与聊天分栏 | R-SES-01、R-UX-01 | S01、X01 | [会话清单](../tests/SessionsView.test.tsx)、[页面布局](../tests/page-layout.test.tsx)、[App 导航](../tests/App.navigation.test.tsx) |
| FEATURE:CHAT-04、FEATURE:CHAT-06、FEATURE:CHAT-08：发送、流式、停止、重试、输入法与草稿 | R-SES-02、R-HOME-01、R-NAV-01 | S03、S04、S05、H02 | [会话控制](../tests/conversations.test.ts)、[聊天界面](../tests/ChatView.test.tsx)、[草稿](../tests/conversation-drafts.test.tsx)、[群输入](../tests/GroupChatView.test.tsx) |
| FEATURE:CHAT-07、FEATURE:CHAT-15：阅读位置、最新历史、Markdown 与折叠 | R-SES-03 | S06、S07 | [历史分页](../tests/chat-history-pages.test.ts)、[滚动](../tests/chat-history-scroll.test.tsx)、[原生投影](../tests/chat-message-projection.test.ts)、[v1.0 投影与折叠组件](../tests/chat-message-projection.test.tsx)、[渲染](../tests/chat-message-renderer.test.tsx)；2026-12-02 与编辑器同一解析取舍，见[remark 插件回归](../tests/remark-avoid-accidental-blocks.test.ts)与[记录](qa/customer-acceptance/markdown-accidental-structure-20261202.md) |
| FEATURE:CHAT-09、FEATURE:CHAT-10：审批、澄清与结果不明 | R-PROMPT-01 | P01、P02 | [请求状态](../tests/pending-requests.test.ts)、[显式回应面板](../tests/PendingRequestsPanel.test.tsx)、[会话控制](../tests/conversations.test.ts)；Lite 丢弃入口仍未提供 |
| FEATURE:CHAT-24：后台任务与子代理状态栏（对齐官方 Desktop `ComposerStatusStack`） | R-SES-02、R-SES-03 | — | [后台状态控制](../tests/BackgroundWork.test.ts)、[状态栏组件](../tests/ComposerStatusStack.test.tsx)、[会话列表标识](../tests/SessionsView.test.tsx)、[聊天放置](../tests/ChatView.test.tsx)；STATIC/AUTO/BUILD 通过，真实 Hermes 与浏览器待验 |
| FEATURE:CHAT-11、FEATURE:CHAT-12、FEATURE:CHAT-17：共享命令、/model、/reasoning | R-CMD-01 | C01、C02、C05 | [模型协议](../tests/chat-composer-model-service.test.ts)、[命令执行](../tests/session-command.test.tsx)、[输入组件](../tests/ChatComposer.test.tsx)、[宿主集成](../tests/App.composer.test.tsx) |
| FEATURE:CHAT-13、FEATURE:CHAT-14：真实技能与文件引用 | R-CMD-02 | C03、C04 | [补全与调用协议](../tests/chat-composer-service.test.ts)、[输入组件](../tests/ChatComposer.test.tsx)、[聊天命令](../tests/ChatView.commands.test.tsx) |
| FEATURE:CHAT-16：标题、元信息与标题菜单（重新生成标题／编辑） | R-SES-04、R-SES-05 | S08、S09 | [标题协议](../tests/session-title-service.test.ts)、[标题界面](../tests/session-title-ui.test.tsx)、[改名入口](../tests/SessionActions.test.tsx)、[会话上下文](../tests/session-context.test.tsx) |
| FEATURE:CHAT-18：项目/cwd 与会话文件 | R-SES-04、R-FILE-01、R-FILE-02 | S08、F01、F03、F05 | [上下文协议](../tests/session-context-service.test.ts)、[上下文状态](../tests/session-context.test.tsx)、[App 导航](../tests/App.navigation.test.tsx) |
| FEATURE:CHAT-19：手动改名、复制会话 ID、归档/恢复、删除 | R-SES-06 | S10、S11、S12 | [管理协议](../tests/session-management-service.test.ts)、[操作界面](../tests/SessionActions.test.tsx)、[App 管理](../tests/App.session-management.test.tsx)、[删除草稿隔离](../tests/conversation-draft-deletion.test.tsx) |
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
| FEATURE:FILE-10：沉浸工作区实时编辑与外部修改同步 | R-FILE-07、R-FILE-02 | F10 | [同步引擎与临时草稿](../tests/live-file-sync.test.ts)（含 `/api/fs/stat` 指纹短路、`replace()` 立即保存/合并/组字保护及草稿恢复/合并/冲突/隔离/过期/异常）；[刷新恢复](../tests/live-file-draft-recovery.test.tsx)（`useLiveFile` 活跃与后台标签 `pagehide`→重载写盘与 `beforeunload` 保护）；[回收站提示、恢复与永久删除二次确认](../tests/live-file-trash.test.tsx)；[App 文件引用与实时编辑](../tests/App.file-reference.test.tsx)；2026-12-23 新增逻辑 AUTO PASS，改完即刷新 BROWSER 通过，见[验收记录](qa/customer-acceptance/embed-calendar-20261223.md)；早期真实写盘见[本轮记录](qa/customer-acceptance/live-file-editing-20261127.md) |
| FEATURE:FILE-11：沉浸工作区 Markdown 实时预览 | R-FILE-08、R-FILE-07 | F11 | [App 文件引用与实时编辑](../tests/App.file-reference.test.tsx)（默认实时预览下输入并自动写回）；[标准链接/图片与 .dbase 嵌入](../tests/markdown-live-wiki.test.ts)（2026-12-22 起验证 `[[...]]`/`![[...]]` 保持纯文本，标准链接、图片与 `![名称](路径.dbase#视图名)` 正常解析与越界拒绝；2026-12-23 补齐嵌入宽/高滚动与 `ResizeObserver` 触发 `requestMeasure` 回归，主要路径 BROWSER 通过，未验部分见[浏览器验收](qa/customer-acceptance/embed-calendar-20261223.md)；同日修复窄面板正文随面板变窄、表格去竖向滚动条与按面板宽度收窄留白，BROWSER 通过，见[验收记录](qa/customer-acceptance/embed-calendar-20261223.md)）；[插件链接测试](../tests/plugin/test_doc_store.py)（忽略 `[[...]]`/`![[...]]`，索引与重写标准 Markdown 链接和嵌入）；历史双链记录[2026-11-27](qa/customer-acceptance/markdown-live-wikilinks-20261127.md)已废止；2026-12-02 解析取舍见[意外结构记录](qa/customer-acceptance/markdown-accidental-structure-20261202.md)，回归[markdown-syntax](../tests/markdown-syntax.test.ts) |
| FEATURE:FILE-12：`@` 引用、链接显示文字编辑、链接修复与本地图片 | R-FILE-08、R-FILE-07 | F11 | [链接测试](../tests/file-links.test.tsx)；[编辑规则与表格](../tests/markdown-live-editing.test.ts)（2026-12-23 补齐未聚焦表格单元格文档引用渲染与点击打开、编辑态 `@` 引用与单行 `/` 命令回归，STATIC/AUTO 通过，浏览器待验收，未聚焦单元格悬停预览未实现，单元格 `/` 排除多行块及 `插入图片`/`插入附件`/`子文档`）；[子文档命令](../tests/subpage-command.test.ts)；[插件接口](../tests/plugin/test_doc_api.py)；[记录](qa/customer-acceptance/markdown-editor-links-20261129.md)（2026-12-20 链接显示文字编辑与默认含后缀文件名仅 AUTO，浏览器未验收） |
| FEATURE:FILE-13：项目内移动并更新链接 | R-FILE-07、R-DATA-01 | F11 | [插件接口](../tests/plugin/test_plugin_api.py)；[移动界面](../tests/file-move.test.tsx)；[App 接线](../tests/App.file-reference.test.tsx)；[记录](qa/customer-acceptance/markdown-editor-links-20261129.md) |
| FEATURE:FILE-14：目录树滚动、自动定位、混排排序、菜单与拖动 | R-FILE-07、R-UX-02 | F11 | [菜单与拖动](../tests/file-move.test.tsx)；[目录树](../tests/FileTree.test.tsx)；[顺序、混排、开关状态与热区](../tests/doc-tree.test.tsx)；横向滚动、开关样式与新版热区未经浏览器验收；[记录](qa/customer-acceptance/markdown-editor-links-20261129.md) |
| FEATURE:FILE-15：沉浸栏宽调整 | R-UX-02、R-UX-03 | X06 | [拖动与记忆](../tests/pane-resizer.test.tsx)；实际布局未经浏览器验收；[记录](qa/customer-acceptance/markdown-editor-links-20261129.md) |
| FEATURE:FILE-16：渐进式全选与属性/正文分离、`.dbase` 渲染统一 | R-FILE-08、R-UX-02 | F11 | [选区层级](../tests/markdown-live-select.test.ts)；[属性分离、文档 ID 只读、关联属性点击与无损移除及嵌入模式](../tests/markdown-properties.test.tsx)；[数据库测试](../tests/bases-notion.test.tsx)；主要路径 BROWSER 通过，未验部分见[浏览器验收](qa/customer-acceptance/embed-calendar-20261223.md)；[记录](qa/customer-acceptance/markdown-editor-links-20261129.md) |
| FEATURE:FILE-17：斜杠命令 | R-FILE-08 | F11 | [斜杠与资源测试](../tests/editor-assets.test.ts)；[记录](qa/customer-acceptance/markdown-editor-links-20261129.md) |
| FEATURE:FILE-18：目录树图标与新建 | R-FILE-07、R-UX-02 | F11 | 暂无回归测试（按用户要求未新增）；[记录](qa/customer-acceptance/notion-database-20261129.md) |
| FEATURE:FILE-19：Notion 式数据库 | R-FILE-07、R-DATA-01（新增范围，基线需求待追加） | F11 | [bases-notion.test.tsx](../tests/bases-notion.test.tsx)（2026-12-23 补充 `views_order` 排序/拖动/增删改复制/设为默认、视图与表头右键菜单、表头左右插入列、画廊卡片字段名/排布及视图级与字段级设置、`text` 属性 Markdown 渲染及表格内覆盖式浮层 CodeMirror 编辑器（不撑大行高、上下自动悬浮、失焦/点内边距不关、该行滚出屏幕自动保存关闭、点击外部保存关闭与 `Esc` 取消）、删除字段可选同步移除文档 frontmatter 同名属性回归；另有 `table.css`/`board.css` 多行 `.base-md-text:has(> div)` 的 `max-height` 行数截断样式修复（`STATIC/BUILD`，实际截断视觉待浏览器验）；`bases-notion.test.tsx` 49/49、`typecheck`、`build` 通过，浏览器待验收）；[记录](qa/customer-acceptance/notion-database-20261129.md) |
| FEATURE:FILE-20：文内批注 | R-FILE-07（新增范围，基线需求待追加） | F11 | [适配层测试](../tests/doc-comments.test.ts)、上游自带测试（`npm run test:comments-upstream`）；[记录](qa/customer-acceptance/doc-comments-20261129.md) |
| FEATURE:FILE-21：选区右键菜单 | R-FILE-08、R-UX-02 | F11 | [菜单](../tests/selection-menu.test.ts)、[批注锚点](../tests/doc-comments.test.ts)；[记录](qa/customer-acceptance/doc-comments-20261129.md) |
| FEATURE:FILE-22：统一文件组件与目录树 | R-FILE-07、R-UX-02 | F11 | 本轮未新增、未运行测试（按用户要求）；原“编辑→保存”相关用例已过时；[记录](qa/customer-acceptance/unified-file-editor-20261130.md) |
| FEATURE:FILE-23：编辑前确认 | R-FILE-07、R-UX-02 | F11 | 未新增测试（按用户要求）；[记录](qa/customer-acceptance/unified-file-editor-20261130.md) |
| FEATURE:FILE-24：更多文件类型 | R-FILE-07、R-UX-02 | F11 | [2026-11-30 历史样例核对](qa/customer-acceptance/file-types-20261130.md)，当前 PowerPoint 预览见 FILE-36 |
| FEATURE:FILE-36：PowerPoint 本机直读与远程预览 | [R-FILE-09](qa/customer-acceptance/requirements.md#r-file-09) | [F12](qa/customer-acceptance/test-matrix.md#f12) | [预览分派](../src/features/viewers/BinaryViewers.tsx) · [远程分级下载](../src/features/viewers/ppt-download.ts) · [本轮验证](qa/html-full-20261229.md) · [历史验证](qa/ppt-react-20261229.md) |
| FEATURE:FILE-37：PowerPoint 放映、本机编辑与 Hermes 保存 | [R-FILE-10](qa/customer-acceptance/requirements.md#r-file-10) | [F13](qa/customer-acceptance/test-matrix.md#f13) | [宿主](../src/features/viewers/PptViewer.tsx) · [演示与编辑](../src/features/viewers/ppt-frame.tsx) · [保存检查](../src/features/viewers/ppt-save.ts) · [主进程授权与上传](../desktop/ppt-ipc.mjs) · [原件核对](../desktop/ppt-file.mjs) · [宿主测试](../tests/ppt-viewer.test.tsx) · [保存测试](../tests/ppt-save.test.ts) · [原件测试](../tests/ppt-file.test.ts) · [本轮验证](qa/html-full-20261229.md) |
| FEATURE:FILE-25：列表缩进与分层标记 | R-FILE-07、R-UX-02 | F11 | 未新增回归测试（按用户要求） |
| FEATURE:FILE-29：Notion 风格块手柄（`+` 插入与 `⋮⋮` 拖动/菜单） | R-FILE-08、R-UX-02 | F11 | [块识别与操作测试](../tests/markdown-blocks.test.ts)（7 项：front matter 保护、列表父子整体识别与拖动、代码块/表格/引用识别、副本/删除、实时预览挂载与只读隐藏）；真实浏览器拖拽视觉待验 |
| FEATURE:FILE-34：Markdown 图片分栏与拖动排版 | R-FILE-08、R-UX-02 | F11 | [图片分栏测试](../tests/markdown-media-row.test.ts)（6 项：适用范围、合并、换序、拆行、空行整理、无变化不写）；2026-12-24 用临时独立页面在 ego lite 里核对拖动合并/换序/拆行/撤销/只点不拖/500px 窄屏（图片为页面内生成数据）；真实项目写盘、真实后端图片、触屏未验 |
| FEATURE:FILE-35：图片双击看大图 | R-FILE-08、R-UX-02 | F11 | [大图测试](../tests/markdown-lightbox.test.ts)（3 项：张数与切换、Esc 不传给下层、缩放/比例菜单/换图复位）；2026-12-24 独立页面核对按钮位置固定、滚轮缩放、拖动、菜单、复位；真实项目图片、触控板捏合、触屏未验 |
| FEATURE:FILE-30（2026-12-24 追加）：弹窗放大与 Shift 点击开新标签 | R-FILE-07、R-UX-02 | F11 | [弹窗放大测试](../tests/popup-new-tab.test.tsx)（6 项：一级直接/带修饰键、二级并关闭外层）；Shift 点链接、记录弹窗放大、弹窗内拖图层级未做自动化与浏览器验收 |
| FEATURE:FILE-32：HTML 渲染预览（PC 端 / 移动端切换与 URL 同步 PC 全屏查看） | R-FILE-07、R-UX-02 | F11 | [HTML 预览测试](../tests/html-preview.test.tsx)、[路由测试](../tests/routes.test.ts)（沙箱隔离、全屏按钮位置与移动端禁用、PC/移动端切换保活、1280px 缩放与宽屏铺满、URL `fullscreen=1` 往返/刷新保持/返回退出/切源码清除、PC 全屏门户/刷新/`Esc` 含 `iframe` 转发/焦点归还、非 HTML 不误清 URL、`.htm` 与 SVG 边界）；浏览器实测待验 |
| FEATURE:FILE-38：HTML 完整预览与源码编辑 | [R-FILE-11](qa/customer-acceptance/requirements.md#r-file-11) | [F14](qa/customer-acceptance/test-matrix.md#f14) | [读取与显示测试](../tests/html-full-preview.test.tsx) · [对话网页卡片](../src/features/chat-messages/DeliveryBlocks.tsx) · [验证与限制](qa/html-full-20261229.md) |
| FEATURE:FILE-39：Desktop 本机读取与全端 Hermes 保存 | [R-FILE-12](qa/customer-acceptance/requirements.md#r-file-12) | [F15](qa/customer-acceptance/test-matrix.md#f15) | [文件服务](../src/services/file-text.ts) · [保存服务](../src/services/write-text.ts) · [本机读取测试](../tests/local-file.test.ts) · [授权测试](../tests/local-file-ipc.test.ts) · [验证与限制](qa/html-full-20261229.md) |
| FEATURE:FILE-33：沉浸式阅读激光笔与通用阅读视图全屏 | R-FILE-07、R-UX-02 | F11 | [激光笔与全屏测试](../tests/laser-pointer-and-fullscreen.test.tsx)（非沉浸不展示、未开启时悬停限定 `Space` 开启并忽略聊天栏/输入框、开启后单层全屏覆盖整屏且跨栏可用/单击按钮直接关闭/聊天区 `Space` 关闭、切编辑与卸载自动退出、`@excalidraw/laser-pointer` 二次贝塞尔曲线、双击派发单击、`Esc` 先退激光再退全屏、`.excalidraw`/`.canvas`/`.mmd`/`.csv` 原位全屏不重挂载、`.svg`/`.pdf` 全屏及二进制激光笔）；BROWSER / LIVE 待验收 |
| FEATURE:FILE-26：阅读排版主题 | R-FILE-07、R-UX-02 | F11 | 未新增测试；浏览器样例核对 |
| FEATURE:FILE-27：表格结束规则同 Obsidian | R-FILE-07 | F11 | 未新增回归测试 |
| FEATURE:FILE-28：编辑器上传图片与附件 | R-FILE-08、R-DATA-01 | F11 | [上传服务与斜杠](../tests/editor-assets.test.ts)（AUTO）；[插件接口](../tests/plugin/test_plugin_api.py)（CONTRACT）；浏览器与真实后端待验 |
| FEATURE:CHAT-20：当前文件加入目标草稿 | R-FILE-05、R-DATA-01 | F08、C04、S05 | [引用规则](../tests/file-reference.test.ts)、[引用按钮](../tests/file-reference-button.test.tsx)、[App接线](../tests/App.file-reference.test.tsx)、[草稿](../tests/conversation-drafts.test.tsx) |
| FEATURE:UX-05：小屏笔记本材料与对话 | R-UX-03、R-UX-02 | X06、X02 | [面板状态](../tests/WorkspacePanels.test.tsx)、[会话工作区](../tests/ConversationWorkspace.test.tsx)、[布局](../tests/page-layout.test.tsx)；BROWSER/AT证据单列 |
| FEATURE:CHAT-21：长用户消息可逆阅读与完整公开原文复制 | R-SES-07、R-SES-03、R-UX-02/03 | S13、S06/S07、X06 | [长用户消息](../tests/user-message-reading.test.tsx)、[阅读滚动与身份](../tests/message-reading-scroll.test.tsx)、[旧页锚点](../tests/chat-history-scroll.test.tsx)、[消息渲染](../tests/chat-message-renderer.test.tsx)、[公开投影](../tests/chat-message-projection.test.ts)；执行层级见[本轮记录](qa/customer-acceptance/message-reading-20261118.md) |
| FEATURE:CHAT-22：可信发送时材料、问题与回复分层 | R-SES-08、R-SES-07、R-UX-02/03 | S14、S13、X06 | [原生投影](../tests/chat-message-projection.test.ts)、[REST恢复](../tests/chat-history-pages.test.ts)、[错误终态](../tests/conversations.test.ts)、[结构化阅读](../tests/user-message-reading.test.tsx)；历史补丁版限定证据见[本轮报告](qa/customer-acceptance/material-provenance-20261118.md)；2026-12-09 恢复纯正 `v1.0.0` 上游并禁止改核后自动退回 CHAT-21，见[v1.0.0 适配说明](qa/hermes-v1-0-adaptation-20261209.md) |
| FEATURE:CHAT-23：上下文用量与分类明细 | R-SES-09、R-DATA-01 | S15 | [上下文用量](../tests/context-usage.test.tsx)（AUTO）；浏览器与真实后端未执行 |
| FEATURE:CHAT-25：消息编辑与复制 | R-SES-10 | S16 | [消息操作回归](../tests/message-actions.test.tsx)、[本轮记录](qa/customer-acceptance/completion.md#消息编辑与复制) |
| FEATURE:CHAT-26：在新对话中分支 | R-SES-11 | S17 | [消息操作](../tests/message-actions.test.tsx)、[分支协议](../tests/branch-api.test.ts)、[会话导航](../tests/App.session-management.test.tsx)、[分支列表](../tests/plugin/test_sessions_api.py)、[本轮记录](qa/customer-acceptance/completion.md#在新对话中分支) |
| FEATURE:UX-06：跨尺寸任务面板与位置 | R-UX-04、R-UX-03、R-NAV-01 | X07、X06、F05 | [任务面板连续性](../tests/workspace-continuity.test.tsx)、[面板状态](../tests/WorkspacePanels.test.tsx)、[会话工作区](../tests/ConversationWorkspace.test.tsx)、[位置连续性](../tests/task-continuity-scroll.test.tsx)、[布局](../tests/page-layout.test.tsx)、[App导航](../tests/App.navigation.test.tsx)；最终AUTO/构建及顺序旅程限定通过，见[本轮记录](qa/customer-acceptance/task-continuity-20261118.md)；本轮[尾帧过渡回归](../tests/workspace-wheel-transition.test.tsx)与原重叠BROWSER另限定关闭MR-02已知窗口 |
| FEATURE:UX-08：可信对象与地点状态 | R-UX-06、R-UX-02、R-SES-06 | X09、X02、S10 | [上下文读取](../tests/session-context.test.tsx)、[纯展示推导](../tests/session-context-presentation.test.ts)、[头部状态](../tests/session-context-header.test.tsx)、[会话管理](../tests/SessionActions.test.tsx)、[App导航](../tests/App.navigation.test.tsx)；最终AUTO/构建与代表真实任务、局部AT限定通过，见[本轮报告](qa/customer-acceptance/session-context-confidence-20261118.md)；受控GET失败不是后端故障，DF-04/05保留 |
| FEATURE:UX-07：短窗口讨论层级 | R-UX-05、R-SES-06、R-NAV-03 | X08、S13、N04 | [讨论层级](../tests/discussion-header.test.tsx)、[标题反馈](../tests/session-title-ui.test.tsx)、[单聊](../tests/ChatView.test.tsx)、[群聊](../tests/GroupChatView.test.tsx)、[App导航](../tests/App.navigation.test.tsx)；定向通过，最终范围与执行见[本轮记录](qa/customer-acceptance/discussion-focus-20261118.md)；已加载后代表旅程与局部键盘限定通过，当轮DF-01/02由后续X09限定处理，完整AT边界保留 |
| FEATURE:UX-09：全局禁用 `Ctrl+S`/`Command+S` 并提示自动保存 | R-UX-02、R-FILE-07（新增范围，基线需求待追加） | X02、F11 | [disable-save-shortcut.test.ts](../tests/disable-save-shortcut.test.ts)（AUTO/STATIC/BUILD 通过；浏览器未验收） |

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
| DESKTOP-01～03 | 2026-11-28 追加连接选择、检测与后台启动。2026-12-30 收敛为优先连接已配置的本机服务 | [A05](qa/customer-acceptance/test-matrix.md#a05)、[A06](qa/customer-acceptance/test-matrix.md#a06) | 早期轮次仅检查语法和构建。工作台恢复见[连接决策](proposals/daydayos-connection.md)，首次安装和远程入口另见 [SETUP-01](qa/customer-acceptance/test-matrix.md#setup-01) |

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

## 2026-12-09 Hermes Agent v1.0.0 适配

| 范围 | 关联功能 / 需求 | 覆盖测试与检查 | 状态 |
| --- | --- | --- | --- |
| 纯正上游 `v1.0.0` 恢复与 Desktop 同步 | R-DATA-01 | `npm run sync:hermes -- --check`（42 文件 0 差异）、`~/.hermes/hermes-agent` `git status --short` 为空 | PASS |
| MCP 目录移除（HTTP 410）、`retired` 斜杠、v1.0 转录/分页、`MessageList` 与 UI 回归 | CONNECTION-04、CHAT-11、CHAT-15、R-SES-03/08、R-CONN-02/03 | [connections-catalog-service](../tests/connections-catalog-service.test.ts)、[chat-composer-service](../tests/chat-composer-service.test.ts)、[chat-history-pages](../tests/chat-history-pages.test.ts)、[chat-message-projection](../tests/chat-message-projection.test.tsx) 及全仓 111/112 Vitest、`test:plugin`、`test:comments-upstream`、`typecheck`、`build`、`plugin` | AUTO / PLUGIN / BUILD PASS（[2026-12-09 报告](qa/hermes-v1-0-adaptation-20261209.md)）；`DepartmentManager.test.tsx` 14 项历史跳过；完整登录浏览器 E2E 未重跑 |

## 2026-12-16 文档存储与管理层（第一层）

功能 ID 见 [FEATURES](FEATURES.md#2026-12-16-文档存储与管理层第一层)的 DOC-01～17；规则来源是[设计与状态](proposals/document-storage-layer.md)（2026-12-15/16 与用户逐项确认），结果与未验证项见[实现结果](qa/customer-acceptance/document-storage-layer-results.md)；真实 Hermes 与浏览器的隔离项目验收见其[第五节](qa/customer-acceptance/document-storage-layer-results.md#五真实-hermes-与浏览器验收2026-12-16)（只覆盖标注“隔离 QA 通过”的行，其余行仍为 AUTO）。需求与场景已追加到[需求基线](qa/customer-acceptance/requirements.md#2026-12-16-文档存储与管理层第一层追加需求)（R-DOC-01～09）与[场景矩阵](qa/customer-acceptance/test-matrix.md#2026-12-16-文档存储与管理层第一层)（DOC-S01～08）。

| 需求 | 场景 | 功能 |
| --- | --- | --- |
| R-DOC-01 | DOC-S01 | DOC-01 |
| R-DOC-02 | DOC-S02 | DOC-02、DOC-03 |
| R-DOC-03 | DOC-S03 | DOC-04～07、DOC-16 |
| R-DOC-04 | DOC-S04 | DOC-08、DOC-09、DOC-15 |
| R-DOC-05 | DOC-S05 | DOC-11、DOC-13、DOC-14 |
| R-DOC-06 | DOC-S06 | DOC-11、DOC-15、DOC-16 |
| R-DOC-07 | DOC-S07 | DOC-10 |
| R-DOC-08 | DOC-S08 | DOC-12 |
| R-DOC-09 | —（约束，待用户确认） | 见根 `AGENTS.md` 数据边界 |
| R-DOC-10 | DOC-S09 | DOC-17 |

| 功能 | 覆盖测试 | 状态 |
| --- | --- | --- |
| DOC-01 编号补齐与护栏、属性区局部改写 | [test_doc_store.py](../tests/plugin/test_doc_store.py)（`IdsAndFrontMatter`、`Stamping`，含 `plugin-dist` 跳过）、[plugin-build.test.mjs](../tests/plugin-build.test.mjs)（`scripts/plugin.mjs` 构建剥离 `_id` 与缓存过滤）、[markdown-syntax](../tests/markdown-syntax.test.ts)（隐藏 `_id`） | AUTO PASS；LIVE/BROWSER 隔离 QA 通过（2026-12-22 `plugin-dist` 修复待重装插件并重启 Hermes 生效） |
| DOC-02 文档与同名文件夹跟随、冲突不动 | [test_doc_store.py](../tests/plugin/test_doc_store.py)（`Pairs`、`Indexes`） | AUTO PASS；LIVE 隔离 QA 通过（终端改名模拟 Finder）|
| DOC-03 成对移动与引用重写、打开文件换位置 | [test_doc_store.py](../tests/plugin/test_doc_store.py)（`MovesAndPairs`）、[test_doc_api.py](../tests/plugin/test_doc_api.py)、[test_plugin_api.py](../tests/plugin/test_plugin_api.py)（原移动重写用例）、[file-move](../tests/file-move.test.tsx)、[App.file-reference](../tests/App.file-reference.test.tsx) | AUTO PASS；BROWSER 未执行 |
| DOC-04 带编号的引用与状态、反向链接 | [test_doc_store.py](../tests/plugin/test_doc_store.py)（`Links`） | AUTO PASS；引用面板见 DOC-16；正文无状态标记 |
| DOC-05 `@` 引用补编号 | [doc-store.test.tsx](../tests/doc-store.test.tsx)（“@ 引用时补编号”）、[test_doc_api.py](../tests/plugin/test_doc_api.py) | AUTO PASS；LIVE/BROWSER 隔离 QA 通过 |
| DOC-06 路径失效按编号找回 | [doc-store.test.tsx](../tests/doc-store.test.tsx)（“按编号找回链接”）、[file-links](../tests/file-links.test.tsx)（原按文件名找回） | AUTO PASS；BROWSER 未执行 |
| DOC-07 过期路径更新、补编号 | [test_doc_store.py](../tests/plugin/test_doc_store.py)（`Links`）、[doc-store.test.tsx](../tests/doc-store.test.tsx)（整理对话框） | AUTO PASS；LIVE/BROWSER 隔离 QA 通过（引用面板更新本文）；补编号无界面 |
| DOC-08 整体复制 | [test_doc_store.py](../tests/plugin/test_doc_store.py)（`Copies`）、[test_doc_api.py](../tests/plugin/test_doc_api.py) | AUTO PASS；LIVE/BROWSER 隔离 QA 通过；入口见 DOC-15 |
| DOC-09 重复编号提示与处理 | [test_doc_store.py](../tests/plugin/test_doc_store.py)（`Copies`）、[doc-store.test.tsx](../tests/doc-store.test.tsx)（整理提示与对话框） | AUTO PASS；LIVE/BROWSER 隔离 QA 通过（终端复制模拟 Finder） |
| DOC-10 三类独立对账（纯 HTTP、无 Python 定时器） | [test_doc_store.py](../tests/plugin/test_doc_store.py)（`Watching`：单飞去重/无定时器/零脏写）、[test_doc_api.py](../tests/plugin/test_doc_api.py)（`reconcile/{index,dbase,trash,status}`、`dbase/ensure` O(1)、`children` 服务端分页与签名短路、`outgoing` 冷态单篇）、[doc-store.test.tsx](../tests/doc-store.test.tsx)（独立 60s/5m/10m 节奏、`running` 期间轮询状态）、[App.file-reference](../tests/App.file-reference.test.tsx) | AUTO PASS（2026-12-23）；待重装插件并重启 Hermes 后做 LIVE/BROWSER 验收 |
| DOC-11 顺序、混排、排序、回收、日志 | [test_doc_store.py](../tests/plugin/test_doc_store.py)（`FolderView`、`Trash`、`Journal`、`test_sort_and_mix_persist_and_children_include_mtime`） | AUTO PASS；旧版顺序 LIVE/BROWSER 隔离 QA 通过；2026-12-20 新增 `混排`/`排序`/文件夹 `修改` 需重装插件并重启 Hermes 后做 LIVE/BROWSER 验收 |
| DOC-12 命令行 | [test_doc_store.py](../tests/plugin/test_doc_store.py)（`CommandLine`）；`npm run plugin` 后用打包副本手动冒烟 | AUTO PASS |
| DOC-13 文件树顺序、自动定位、混排开关与排序菜单、子文档展开与添加子文档 | [doc-tree.test.tsx](../tests/doc-tree.test.tsx)（纯逻辑、“项目文件树”、根目录空白处右键菜单、混排开关/422 提示、显示隐藏文件与显示系统配置文件、合并行文件夹图标与 `db`/`md` 角标、半展开 `.dbase` 保留混合文档行与三态切换）、[FileTree.test.tsx](../tests/FileTree.test.tsx)（自动展开定位、解耦异步元数据不阻塞列表渲染）、[test_doc_store.py](../tests/plugin/test_doc_store.py)（`FolderView`） | AUTO PASS；2026-12-23 新增解耦加载、服务端分页/签名短路与虚拟滚动待浏览器实测与重装插件 |
| DOC-14 上移/下移、拖放热区与自动混排/自定义、混合文档行拖入与新建 | [doc-tree.test.tsx](../tests/doc-tree.test.tsx)（含上下 30% 排序与中部 40% 移入、跨类型自动混排/自定义、混合文档行拖入子目录/禁拖入自身及新建落在子目录）、[test_doc_api.py](../tests/plugin/test_doc_api.py) | AUTO PASS；旧版真实指针拖放 LIVE/BROWSER 隔离 QA 通过（Chromium）；2026-12-20 新版热区与 2026-12-25 混合文档行修正待浏览器验收 |
| DOC-15 复制与回收对话框 | [doc-tree.test.tsx](../tests/doc-tree.test.tsx)、[test_doc_store.py](../tests/plugin/test_doc_store.py)（`Copies`、`Trash`） | AUTO PASS；LIVE/BROWSER 隔离 QA 通过 |
| DOC-16 引用面板、自动改动查看 | [doc-tree.test.tsx](../tests/doc-tree.test.tsx)（引用面板）、[doc-store.test.tsx](../tests/doc-store.test.tsx)（整理对话框）、[test_doc_store.py](../tests/plugin/test_doc_store.py)（出链状态）、[test_doc_api.py](../tests/plugin/test_doc_api.py)（`outgoing`） | AUTO PASS；LIVE/BROWSER 隔离 QA 通过（反向链接仅看到 0 篇的情形）；无回退 |
| DOC-17 自动认领同名文件夹 | [test_doc_store.py](../tests/plugin/test_doc_store.py)（`Pairs` 里的认领 6 项）、[doc-store.test.tsx](../tests/doc-store.test.tsx)（版本变化让文件树重读） | AUTO PASS；LIVE/BROWSER 隔离 QA 通过 |
| DOC-19 后台任务底座、去 10 万上限与接口事件解耦 | [test_tasks.py](../tests/plugin/test_tasks.py)（真实进程启动/重复触发/强杀后续跑/6 进程并发/停止继续/事件不丢/嵌套互斥/日志上限/项目编号防并发）、[test_doc_store.py](../tests/plugin/test_doc_store.py)（`Watching`/`Journal`/`CommandLine`）、[test_doc_api.py](../tests/plugin/test_doc_api.py)（`/docs/status` 只读、stop/resume/history） | AUTO PASS（macOS，Python 3.11，插件 182/182）；LIVE/BROWSER、Windows 未验证 |
| DOC-20 v4 指纹、`index.sqlite` FTS5、`typeCounts`/分类筛选、紧凑项目头与 Notion 风格 `DocSearchDialog` | [test_refs_and_dbase_moves.py](../tests/plugin/test_refs_and_dbase_moves.py)（v4 指纹、全分片同步与本机 `index.sqlite`）、[test_references_api.py](../tests/plugin/test_references_api.py)（`index.sqlite` 含非文档文件）、[test_doc_api.py](../tests/plugin/test_doc_api.py)（`/docs/search`、标题/正文综合排序、分层中文分词召回与去子序列伪命中）、[doc-store.test.tsx](../tests/doc-store.test.tsx)（静默状态栏/进度/停止/继续/历史/单一「文本检索」综合分组/平铺类型胶囊与右上角取消 `×`/单清除按钮/分组最近打开/悬停预览缓存/新标签打开）、[FileTree.test.tsx](../tests/FileTree.test.tsx)、[hermes-connection.test.tsx](../tests/hermes-connection.test.tsx)（移除连接向导后的 `BackendSwitchDialog`） | AUTO PASS（2026-12-25）；待重装插件并重启 Hermes 与桌面端实机视觉验收 |
| DOC-21 多模态语义检索（`vectors.sqlite` + `vector_daemon` + 设置弹窗 + UI） | [test_settings.py](../tests/plugin/test_settings.py)（默认/项目/本机分层与重置）、[test_vectors.py](../tests/plugin/test_vectors.py)（切片/去重/水位线/校验/7 天清理/失败重试/`vector_log`）、隔离 `DAYDAYOS_HOME` 真实 GPU EmbeddingGemma 2 端到端冒烟、[doc-store.test.tsx](../tests/doc-store.test.tsx)（`综合` 模式 RRF 融合排序与双源徽标、`综合/文本搜索/语义搜索` 下拉框、触底分页、文本/语义命中高亮与长文居中自动滚动、相似度/时间段/页码徽标、`#t=` 预览、双齿轮设置弹窗、黄色 `语义检索建立中` 状态与双绿规则） | AUTO PASS（2026-12-25，macOS arm64 GPU）；真实全量项目建库、Windows 与桌面端实机交互待验收 |

## 2026-12-16 `.dbase` 数据库

| 需求 | 场景 | 功能 |
| --- | --- | --- |
| R-DB-01 | DB-S01 | DB-01 |
| R-DB-02 | DB-S02 | DB-02、DB-03 |
| R-DB-03 | DB-S03 | DB-04～06 |
| R-DB-04 | DB-S04 | DB-07 |
| R-DB-05 | DB-S05 | DB-08～11 |
| R-DB-06 | DB-S06 | DB-12 |

| 功能 | 覆盖测试 | 状态 |
| --- | --- | --- |
| DB-01 | [bases-notion](../tests/bases-notion.test.tsx)、[markdown-live-wiki](../tests/markdown-live-wiki.test.ts)（嵌入宽度/限高与 `ResizeObserver` 重测）、[subpage-command](../tests/subpage-command.test.ts)、[test_doc_store.py](../tests/plugin/test_doc_store.py)（`Databases`） | 2026-12-23 嵌入修复已补回归测试，主要路径 BROWSER 通过，未验部分见[浏览器验收](qa/customer-acceptance/embed-calendar-20261223.md) |
| DB-02～07 | [bases-notion](../tests/bases-notion.test.tsx)（含标准/额外属性分区、一键加入标准属性、筛选范围批量改键名）、[calendar-view](../tests/calendar-view.test.tsx)（日历 `colorRules` / `colorBy` / 选项色、设置“颜色按”、多行自适应与周历时间排序+前缀）、[notion-formula](../tests/notion-formula.test.ts) | 2026-12-23 日历增强已补回归测试，主要路径 BROWSER 通过，未验部分见[浏览器验收](qa/customer-acceptance/embed-calendar-20261223.md) |
| DB-08～11 | [bases-notion](../tests/bases-notion.test.tsx) | AUTO；BROWSER 主路径通过 |
| DB-13 | [bases-folders](../tests/bases-folders.test.ts) | AUTO；BROWSER 未验收 |
| DB-12 | [bases-notion](../tests/bases-notion.test.tsx)（关联）、[test_doc_store.py](../tests/plugin/test_doc_store.py)（`RelationValues`） | AUTO；BROWSER 见结果第七节 |
| DB-14 | [test_doc_store.py](../tests/plugin/test_doc_store.py)（`.config.yaml` 迁移、伴生配置目录找回/补建/回收恢复/模板 CRUD）、[test_doc_api.py](../tests/plugin/test_doc_api.py)（`dbase/*` 接口）、[doc-tree](../tests/doc-tree.test.tsx)、[subpage-command](../tests/subpage-command.test.ts)、[bases-notion](../tests/bases-notion.test.tsx) | AUTO；BROWSER / LIVE 未验收 |

未验证项见[实现结果第五节](qa/customer-acceptance/dbase-results.md#五没有在浏览器里验证的部分)。

## 全局文字大小设置（2026-12-20）

| 功能 | 覆盖测试 | 状态 |
| --- | --- | --- |
| FEATURE:UI-15：全局三类文字大小滑块（系统 / 对话 / 编辑器） | [font-size-settings.test.tsx](../tests/font-size-settings.test.tsx) | AUTO PASS；BROWSER 未验收 |

## 沉浸工作区文件标签栏（2026-12-22）

| 功能 | 覆盖测试 | 状态 |
| --- | --- | --- |
| FEATURE:FILE-30：沉浸工作区文件切换标签栏（最近 4 个文件与待处理编辑、同源替换、异源新开、`Alt/Option` 强制新开、`‹ ›` 历史、`+` 空白标签、中键关闭、右键关闭其他/左侧/右侧、拖动排序、去重、后台暂停轮询、冲突态保护、本机持久化、重命名同步） | [file-tabs.test.tsx](../tests/file-tabs.test.tsx)、[file-workspace.test.tsx](../tests/file-workspace.test.tsx)、[live-file-sync.test.ts](../tests/live-file-sync.test.ts)、[App.file-reference.test.tsx](../tests/App.file-reference.test.tsx)、[App.navigation.test.tsx](../tests/App.navigation.test.tsx)、[file-reading.test.tsx](../tests/file-reading.test.tsx)、[immersive-exit.test.tsx](../tests/immersive-exit.test.tsx)、[workspace-continuity.test.tsx](../tests/workspace-continuity.test.tsx) | [F17 结果](qa/file-tabs-memory-20261230.md)。历史记录为 2026-12-23 定向 4 文件 70/70，当时未执行 BROWSER 和 LIVE |

## 本地优先协同与多方编辑基础层（2026-12-22）

| 功能 | 覆盖测试 | 状态 |
| --- | --- | --- |
| FEATURE:DOC-18：AI 文档内容操作协议（`read` / `patch` / `set-prop`、版本校验、保护 `_id`/BOM/CRLF、CLI 与 `/docs/content/*` API） | [test_doc_content.py](../tests/plugin/test_doc_content.py)（含 CLI 与 FastAPI 路由测试） | PLUGIN PASS（`npm run test:plugin` 110/110）；LIVE 待重装插件重启 Hermes |
| FEATURE:FILE-31：本地 `shadow` 基线、`EchoGuard` 防回声环、最小 `TextOp` diff 与 Markdown 结构化三方合并（YAML 字段级合并 + 正文行级 `diff3`） | [collab-and-merge.test.ts](../tests/collab-and-merge.test.ts)、[live-file-sync.test.ts](../tests/live-file-sync.test.ts)、[file-reading.test.tsx](../tests/file-reading.test.tsx)、[markdown-properties.test.tsx](../tests/markdown-properties.test.tsx) | AUTO / TYPECHECK / BUILD PASS（定向 5 文件 52/52）；BROWSER / LIVE 未执行 |
| FEATURE:COLLAB-01：Y.js 房间协议、`CollabRoomBridge`、`YjsCollabDoc`、`cm-yjs-sync`、`useProjectCollab` 与 `daydayos-hub/collab` Hocuspocus v4 实时协同（含 `POST /rooms/seed`、Awareness 远程光标、只读保护与重启恢复） | [collab-and-merge.test.ts](../tests/collab-and-merge.test.ts)、[yjs-collab-doc.test.ts](../tests/yjs-collab-doc.test.ts)、[collab-editor.test.tsx](../tests/collab-editor.test.tsx)、[collab-gateway.test.mjs](../../daydayos-hub/collab/test/collab-gateway.test.mjs)、[hub-full-verification-20261223.md](qa/hub-full-verification-20261223.md) | AUTO / TYPECHECK / BUILD / LIVE（单机多进程 WS + Docker PG/Redis 容器重启恢复）PASS |
| FEATURE:HUB-01：DayDayOS Hub 登录/注册、多 Hub、成员与订阅审批/拒绝、5 类资源（含 Web 后台）、KB 语义检索、资产安装（`profile` 写 `config.yaml` `daydayos-hub.id`、`skill` 写 `./daydayos-hub.json` 且默认软链并保留 `agents/openai.yaml`）、`dh profile tag/restore-skills/pack` 与 `providers.json`（`0600`）凭据隔离 | [test_hub_client.py](../tests/plugin/test_hub_client.py)、[test_hub_sync.py](../tests/plugin/test_hub_sync.py)、[hubs-view.test.tsx](../tests/hubs-view.test.tsx)、[test_profile_and_lifecycle.py](../../daydayos-hub/tests/test_profile_and_lifecycle.py)、[test_remote_store.py](../../daydayos-hub/tests/test_remote_store.py)、[hub-full-verification-20261223.md](qa/hub-full-verification-20261223.md) | AUTO / PLUGIN / TYPECHECK / BUILD / LIVE / BROWSER / DOCKER（PG+`pgvector`+Redis+MinIO）PASS |
| FEATURE:HUB-02：多人项目云同步（Markdown + 二进制去重、冲突副本、删除到回收目录、文件移动与增量 `changes`、软锁与管理员强解、评审批注、`ProjectHubSyncDrawer`） | [test_hub_sync.py](../tests/plugin/test_hub_sync.py)、[hubs-view.test.tsx](../tests/hubs-view.test.tsx)、[test_remote_server.py](../../daydayos-hub/tests/test_remote_server.py)、[test_profile_and_lifecycle.py](../../daydayos-hub/tests/test_profile_and_lifecycle.py)、[hub-full-verification-20261223.md](qa/hub-full-verification-20261223.md) | AUTO / PLUGIN / TYPECHECK / BUILD / LIVE（隔离多进程 + Docker MinIO/Redis）PASS |
| FEATURE:HUB-03：Hub 托管标识、BOT 卡片更新提示（含技能更新聚合）、BOT/技能本地 vs 云端版本对比弹层与一键更新 | [test_hub_sync.py](../tests/plugin/test_hub_sync.py)、[hub-version-badge.test.tsx](../tests/hub-version-badge.test.tsx)、[hub-full-verification-20261223.md](qa/hub-full-verification-20261223.md) | AUTO / PLUGIN / TYPECHECK / BUILD / BROWSER（隔离服务实测更新）PASS；真实 Hermes 已重装重启 |
| FEATURE:HUB-04：将本地 Profile 与 Skill 同步/发布到 Hub（未登录置灰、未绑定弹窗选择/新建 Hub、先绑定再上传防孤儿资产、已绑定递增版本发布、`target_profile` 规避 Hermes 作用域冲突） | [test_hub_sync.py](../tests/plugin/test_hub_sync.py)、[hub-version-badge.test.tsx](../tests/hub-version-badge.test.tsx)、[hub-full-verification-20261223.md](qa/hub-full-verification-20261223.md) | PLUGIN（148/148）/ AUTO（24/24）/ TYPECHECK / BUILD / DOCKER（`18080` PG+MinIO v0.1.0→v0.1.1）PASS；`5180`→`8760` 已重启待复测 |

## 项目删除与重命名入口（2026-12-22）

| 功能 | 覆盖测试 | 状态 |
| --- | --- | --- |
| FEATURE:PROJECT-11：项目重命名与多入口删除（清单卡片菜单、详情页“项目管理”、侧栏快速访问菜单、成员与文件标签清理；已取消更换负责 BOT） | [project-management.test.tsx](../tests/project-management.test.tsx)（3 项）、[Sidebar.test.tsx](../tests/Sidebar.test.tsx)、[App.session-management.test.tsx](../tests/App.session-management.test.tsx) | AUTO / TYPECHECK / BUILD PASS（定向 6 文件 44/44）；BROWSER / LIVE 未执行 |

## 项目成员按标签分组（2026-12-22）

| 功能 | 覆盖测试 | 状态 |
| --- | --- | --- |
| FEATURE:PROJECT-02（扩展）：项目“成员”页签按 BOT 标签分组展示，并支持按项目隐藏/恢复指定分组（负责人独立顶部；多标签成员出现在各自标签组，组按人数降序再按中文排序，无标签归入末尾“未打标签”，全部无标签保持平铺；总人数去重，编辑态仅保留一个添加入口；隐藏按钮悬停标签时显示，已隐藏分组默认折叠收纳在成员区最底部，展开后悬停标签显示恢复图标；隐藏态存浏览器 `localStorage`，支持单个恢复、“显示全部”、仅在已隐藏分组内的成员数量提示及焦点移交） | [file-workspace.test.tsx](../tests/file-workspace.test.tsx)（31/31）、[App.navigation.test.tsx](../tests/App.navigation.test.tsx)（64/64）、[project-management.test.tsx](../tests/project-management.test.tsx)（3/3） | AUTO / TYPECHECK / BUILD PASS（本轮增量重跑 `file-workspace.test.tsx` 31/31、`typecheck`、`build`）；BROWSER / LIVE 未执行 |

## 共享后台会话队列、嵌入与日历增强（2026-12-23）

| 功能 | 覆盖测试 | 状态 |
| --- | --- | --- |
| FEATURE:PROJECT-07 / SESSION-INDEX（共享后台队列与 60 秒目录缓存）：全局 2 并发限流、当前项目/BOT 优先、批量同步取消延迟 microtask `pump` 防连环误发、60 秒 `(api, identity, profile, root, offset)` 目录缓存及 `revision`/重试/删除/改名失效、固定项目原生先行展示与 `focus` 限流 | [background-session-queue.test.tsx](../tests/background-session-queue.test.tsx)、[project-directory-conversations.test.tsx](../tests/project-directory-conversations.test.tsx)、[project-pins.test.ts](../tests/project-pins.test.ts)、[directory-session-api.test.ts](../tests/directory-session-api.test.ts)、[useSessionIndex.test.tsx](../tests/useSessionIndex.test.tsx) | 回归测试已补齐，typecheck 与相关测试通过；打开速度已实测，缓存失效与名额释放未做浏览器验收，见[浏览器验收](qa/customer-acceptance/embed-calendar-20261223.md) |

## `.dbase` 后端查询引擎、聚合接口与性能重构（2026-12-23）

设计方案与选型决策见[`.dbase` 后端查询引擎、性能重构与设计决策](proposals/dbase-backend-query-and-perf-decisions.md)；永久保留的复杂示例夹具位于[26-公式数据库](../../文件类型样例/26-公式数据库/)。

| 变更项 | 覆盖测试 / 证据 | 状态 |
| --- | --- | --- |
| 派生 SQLite 读模型（`.daydayos/dbase.sqlite`）、ANTLR4 4.13.2 双端公式引擎（`DbaseFormula.g4` → Python/TS、`doc_store/_vendor/antlr4`、57 函数含 `LET` 中英文变量与 `JOIN`/`UNIQUE`/`COMPACT`/`MAP`/`FILTER`/`REDUCE`、中文标点/括号/`**`/作用域报错、`[关联].[字段]` 跨表强转）、`.dbase` → `.dbase`/`view` 关联（`property_database` + 改名自动改写 + 候选过滤）、`POST /projects/{id}/dbase/query`、`/dbase/formula/preview`、`/dbase/formula/eval-column`（单列增量求值 + `formulaExprs` + 移除初始双查）、前端 `FormulaField` 函数补全与参数签名提示及内联防裁切、弃用 Obsidian 顶层 `formulas:` 与 `FormulaRow`（`rollup.ts` 改为 ANTLR4 `schema.properties` 公式） | [test_query_index.py](../tests/plugin/test_query_index.py)、[test_refs_and_dbase_moves.py](../tests/plugin/test_refs_and_dbase_moves.py)、[formula-antlr.test.tsx](../tests/formula-antlr.test.tsx)、[relation-database.test.tsx](../tests/relation-database.test.tsx)、[bases-notion.test.tsx](../tests/bases-notion.test.tsx)、[26-公式数据库](../../文件类型样例/26-公式数据库/) | AUTO / PLUGIN / BUILD PASS（`typecheck`、`test:plugin` 144/144、`vitest` 3 文件 59/59、`vite build`）；8 个 `班级学生名单.dbase` 迁完直测 0 错（跳过 `.trash/`）；插件已同步重装（待重启 Hermes Gateway PID `949` 以加载新函数与 `eval-column`；网页 `BROWSER` 目视验收待确认） |
| 会话/项目/启动聚合接口（`GET /sessions`、`POST /projects/{id}/sessions`、`GET /workspace/bootstrap`）与客户端按需加载（懒挂载标签、`useVault` 单飞缓存、快速访问展开才查） | [test_sessions_api.py](../tests/plugin/test_sessions_api.py)、[aggregated-sessions.test.tsx](../tests/aggregated-sessions.test.tsx)、[useVault-and-tabs.test.tsx](../tests/useVault-and-tabs.test.tsx)、[project-pins.test.ts](../tests/project-pins.test.ts) | AUTO / BUILD PASS；`01:42` 版已在 Gateway 实测消除读池告警与 N+1；最新强转修复及仓库并发重构尚未重装至 `~/.hermes/plugins/daydayos/` |

## 目录分片缓存、双 SQLite 与 `.dbase` 改名引用同步（2026-12-23）

| 功能 / 改造 | 覆盖测试 | 状态 |
| --- | --- | --- |
| 分片 v3 提取 `.dbase` 引用 + 清单 `mtimeNs`/`size`/`rev`/`rootHash` 指纹 + `refs.sqlite`（项目级引用图/反链/改名候选）+ `dbase.sqlite`（原 `query.sqlite`）+ `moves.py` 保留格式局部改写 `.dbase`（含 `file.inFolder`、`views[].filters`、`schema.sources`、`properties[].folder`、动态条件保护、`glob` 提示与嵌套项目 `A ⊃ B` 分片复用） | [test_refs_and_dbase_moves.py](../tests/plugin/test_refs_and_dbase_moves.py)（5 项）、[test_query_index.py](../tests/plugin/test_query_index.py)、[test_doc_store.py](../tests/plugin/test_doc_store.py)、[test_doc_api.py](../tests/plugin/test_doc_api.py) | PLUGIN PASS（见本轮验证结果）；插件需 `npm run plugin -- --install` 并重启 Hermes 生效；BROWSER / 大仓库压测未执行 |



## 2026-12-28 Hermes 1.x 原生适配追加（用户确认阶段要求）

| 功能 ID | 需求与风险门 | 定向检查 |
| --- | --- | --- |
| PROJECT-12 | 共享原生 agents 真源、旧版兼容、添加/解除明确确认、去重、写回核验 | tests/native-projects.test.ts; tests/project-members.test.ts; tests/project-management.test.tsx; tests/plugin/test_native_project_migration.py |
| PROJECT-13 | 按 native ID 的快访与旧 UI 状态兼容；多 BOT 项目分组与同目录其它对话分开 | tests/project-pins.test.ts; tests/project-directory-conversations.test.tsx; tests/native-projects.test.ts; tests/plugin/test_sessions_api.py |
| COMPAT-01 | 固定官方 v1.1.2 同步、兼容 v1.0.0、旧/新版官方项目 scope、新版原生群目录、凭据隔离 | sync:hermes --check、typecheck、gateway/client/composer/projection 定向、两版本 plugin 真实源隔离数据库 |

实际结果、未执行生产迁移与验收详见[适配迁移方案](proposals/hermes-v112-native-adaptation.md)。禁止以这些定向检查代替全量/真运行验收。
