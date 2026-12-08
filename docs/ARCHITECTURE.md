# DayDayOS 架构

2026-11-21 当前界面增量把BOT工作台拆为默认SOUL与独立的记忆、日记、文件栏目，并把全局文件、BOT文档、技能文件、项目、会话和沉浸六个入口统一到受控`FileWorkspacePanel`。业务页不再直接渲染`FileTree`或`FileEditor`；二者成为共享组合内部primitive。技能栏目继续使用专用文档外壳，只在文件Tab挂载`FileWorkspacePanel`。当前测试源码已同步但统一测试未执行，见[BOT文档栏目](qa/customer-acceptance/bot-document-tabs-20261121.md)与[技能记录](qa/customer-acceptance/skill-file-workspace-20261121.md)。

同日 BOT 入口改为两层：`BotsView` 只负责打开受控预览弹窗，`BotPreviewDialog` 通过 portal 渲染真实 BOT 名片并读取目录层已有统计；统一“查看详情”再进入 `BotProfileView` 全屏工作台。工作台默认SOUL，Tab继续包含记忆、日记、文件、工作空间、技能、项目、基本设置、定时任务和连接；不再保留概述封面路由或滚动吸顶状态。预览弹窗只增加界面状态，不新增持久化业务关系或后端请求。

2026-11-18 此前增量为[跨尺寸任务连续性](qa/customer-acceptance/task-continuity-20261118.md)，同上下文面板选择与位置保持已接线并按顺序旅程限定验收，当轮MR-02原失败保留，后续discussion-focus轮已知compact交叠窗口限定关闭；不新增业务真源。此前[长消息阅读](qa/customer-acceptance/message-reading-20261118.md)和[材料旅程](qa/customer-acceptance/continue-work-20261118.md)保持原生身份/发送/文件边界。代码接线与实际验收分开记录。

本文描述 `daydayos` 0.1.0 当前源码，包含 BOT 创建/分组/基本设置、会话管理、定时任务、统一连接与渐进会话分页。Lite 是独立的 React + TypeScript Web 界面，复用 Hermes Desktop/WebApp 使用的 Gateway 与 WebApp HTTP 接口。当前仓库提供 Vite Web 应用，没有独立 Desktop 安装包或 Tauri/Electron 宿主；也不依赖 Dashboard 页面或其前端组件。代码接入和实机验收状态分别记录，不能将本页当作全部端到端通过证明。

### 项目目录会话发现（已接线，工程通过）

新增发现按profile/root独立游标，使用原生`/api/sessions`的cwd_prefix、recent、offset/limit及cron/归档过滤，分页前过滤及total沿用原生契约。返回pin可重复、超页长并带出归档项，保其archived标识，offset按请求limit推进；纯根前缀不可可靠匹配时显式不可查、不扫全库。刷新成功替换各查询第一页、失败保值，retry仅失败页；跨根与原生关联来源按profile+stored ID去重，不合计唯一total。局部失败保已读结果并能重试，跨身份/项目迟到不回填新上下文；不退回RPC200条充当完整检索。

原生tree mergeKey是folder聚合展示，不是统一owner/project身份，也没有完整分页能力，本轮不拿它造业务关联。新BOT选择与draft迁移只影响当前页面临时草稿，现有session身份不变。`listDirectorySessionsPage`负责原生请求与响应身份/分页校验，`useProjectDirectoryConversations`按认证、owner/project、BOT和root集合隔离查询；`ProjectConversationPicker`承载按需两来源和临时当前项，App只以profile+stored ID接入资料fallback。普通/沉浸共用`chatIntegration`与`projectHistory`，导航拒绝回执传回弹层；`prepareNewDraftRecipientChange`在导航接受后按两端revision及登录generation提交。App另为接受的显式BOT/历史选择记录一次性焦点意图，按认证及完整目标route门控；新ChatView只在原控件已卸载、目标可用且无更新外部焦点时preventScroll回同类入口，消费后不重放。最终工程结果见[独立核验](qa/evidence/project-bot-continuation-20261118/verification-focus-final.md)，限定LIVE/BROWSER及清理见[最终记录](qa/evidence/project-bot-continuation-20261118/browser-final.md)；Escape的DF-06与重试焦点DF-05仍开放。

### 上下文读取与展示

`useSessionContext`的phase/projectPhase为idle、pending、ready、error、offline、disabled；同identity/profile/stored ID保摘要，同identity/profile/effectiveCwd保项目，pending及失败不抹同key旧值。断线、禁用、标题/归档更新会结束被取消的读取，旧回执不能回填新身份。首次项目失败是undefined与error，不伪造成功null；已知null的刷新/失败保留其上次语义。

`deriveSessionContextPresentation`只从App现有effectiveCwd派生主路径，摘要/runtime/listed信息说明来源冲突，不改变操作目录。`displayedProject`承载既有workspace/index项目，目录归属查询单列；跨owner聊天查询不擦掉现有项目/owner。普通草稿default、固定草稿fixed、尚无路径的workspace-pending/unavailable分开，不创建会话或额外fetch。ChatView消费统一结果；文件按钮仍用原cwd/callback。目录和项目note在独立可换行区域，不藏在被截断的摘要中。

### 上下文用量

`ComposerSettings` 的用量入口并行读取原生 `session.context_breakdown`（分类与窗口，对应官方 `useContextBreakdown` / `ContextUsagePanel`）和 `session.stats`（总量与压缩次数）。明细带窗口值时以它为准，否则用 stats。按 profile + runtime session 隔离，进入、回合结束、打开弹层和压缩后重读；回复中丢弃明细，读取失败不保留旧数字。未复刻官方的退避重试和 `context_files` 清单。分类颜色变量名由后端返回，取值在 `tokens.css`；数字格式使用复制的 `@hermes/shared` `compactNumber`。

## 模块与调用方向

```mermaid
flowchart TD
  User[浏览器与 Hash URL] --> App[App 页面编排]
  App --> UI[components 页面与共享组件]
  App --> Route[routing URL 与导航保护]
  App --> Conversation[useConversations 会话内存状态]
  App --> Index[useSessionIndex 按需会话分页]
  Index --> API
  App --> Management[features BOT管理与连接]
  Management --> HTTP
  Management --> Gateway
  App --> Prompts[usePendingRequests 待确认请求]
  App --> API[HermesDomainApi 领域适配]
  Conversation --> API
  Prompts --> Gateway[HermesLiteGateway]
  API --> Gateway
  Gateway --> Shared[官方 @hermes/shared JSON-RPC 客户端]
  Shared --> WS[Hermes WebApp Gateway WebSocket]
  API --> HTTP[Hermes WebApp HTTP API]
  App --> Auth[auth 登录与退出]
  Auth --> HTTP
  API --> Members[ProjectMemberStore]
  Members --> Local[owner profile 的原生 ui_meta]
```

| 位置 | 责任 | 不承担的责任 |
| --- | --- | --- |
| `src/main.tsx` | 挂载 React 应用 | 业务初始化与后端协议 |
| `src/app/App.tsx` | 登录后的数据装载、路由对应页面、跨模块操作与错误反馈 | 自建 Hermes 业务数据库 |
| `src/app/routing/routes.ts` | Hash 路由编解码，选中实体与筛选条件 | 根据迟到数据改变页面 |
| `src/app/routing/useHashRoute.ts` | 前进、后退、直接 Hash 变化、导航保护 | 持久化原生会话内容 |
| `src/app/hooks/useConversations.ts` | profile/session 隔离、恢复历史、流式合并、提交/停止、并发隔离 | 渲染聊天气泡或另建历史存储 |
| `src/app/hooks/useSessionIndex.ts` | 每个profile首批100条、加载更多、首屏刷新、失败重试与身份切换中止 | 启动时遍历全部历史、把局部搜索当全文搜索 |
| `src/app/hooks/useFileWorkspace.ts` | 目录/文件读取、加载/失败恢复、按scope/profile/file隔离、保存前检查 | 自建文件副本或原子版本锁 |
| `src/app/hooks/useProjectSessions.ts` | 读取原生项目会话投影、去重、定期刷新 | 用另一套路径规则替代原生归属 |
| `src/app/hooks/useRecentConversations.ts` | 合并普通单聊与群聊活动、取最近八项，按已确认的项目归属分组 | 遍历每个项目的历史或存储另一套会话关系 |
| `src/app/hooks/useConversationDraft.ts` | 按profile/session或owner/room暂存未发送文字，保护迟到提交与退出清理 | 持久化聊天历史或永久保存草稿 |
| `src/app/hooks/usePendingRequests.ts` | 原生 approval/clarify 请求、显式回答、取消与重连恢复 | 自动批准工具操作 |
| `src/services/gateway/client.ts` | 官方共享 JSON-RPC 客户端包装、ticket、连接与事件/请求 | 解释项目和成员业务关系 |
| `src/services/gateway/domain-api.ts` | 原生响应归一化、分页、领域类型、文件与看板 HTTP 调用 | 用假数据替代后端失败 |
| `src/services/auth.ts` | 原生身份提供商、密码登录、当前用户和退出 | 保存密码或另造登录账号 |
| `src/features/bot-directory` | BOT 创建、真实统计、行内分组编辑与基本设置，共用原生协议适配器 | 本地分组数据库、Desktop 空组/排序同步、BOT 删除/克隆 |
| `src/features/session-management` | 手动标题、归档/恢复、删除及同次操作核对；由 App 更新会话清单和当前路由 | 复制会话历史、把未知回执当失败后另发写入 |
| `src/services/bot-profile-api.ts`、`src/features/bot-profile` | BOT Markdown、默认工作目录、已安装技能，原生HTTP适配与独立tab | 复制profile配置库、显示原始凭据、技能市场 |
| `src/features/bot-automation` | profile范围的cron CRUD、启停、立即运行/取消与运行记录 | 在浏览器自行调度任务 |
| `src/features/connections` | profile范围MCP和原生账号范围连接目录、权限与授权 | 为某个服务创建专页、自建OAuth或凭据存储 |
| `src/services/native-http.ts` | 任务/连接共用的同源HTTP、profile参数、状态分类与敏感错误处理 | 保存业务状态 |
| `src/services/state/project-members.ts` | 唯一新增的持久化业务关系：项目成员 | 改写 owner、授予文件权限、启动调度 |
| `src/components/FileTree.tsx` | `FileWorkspacePanel`内部的标准嵌套树：原生目录回调懒展开/收起，按owner/root隔离临时缓存与分支错误 | 被业务页面直接装配为独立文件工作区 |
| `src/components/FileWorkspacePanel.tsx` | 唯一高层文件浏览/编辑组合：标准或自定义树、搜索、选择、编辑器、宽窄面板、dirty handoff、受控query/panel state、`autoShowFile`与`forceCompact` | 识别项目/技能协议、复制业务记录、绕过 owner/root |
| `src/features/file-reference`、`src/components/FileReferenceButton.tsx` | 路径/身份/完整性校验，原生候选核对，捕获草稿生命周期后追加引用并聚焦目标 | 读取待发送文件正文、自动发送、创建session或附件关系 |
| `src/components/ConversationDetail.tsx` | 独立详情外壳与返回完整浏览入口，共用原ChatView/GroupChatView | 另一套会话身份、完整搜索列表 |
| `src/components/FileEditor.tsx`、`FileViewer.tsx`、`LiveCodeEditor.tsx` | CodeMirror 查看与编辑，阅读为只读状态；按当前文件共享内存显示方式；`FileEditor`由`FileWorkspacePanel`组合 | 业务页面绕过组合直接装配编辑器、所见即所得、抓取远程图片或执行HTML |
| `src/components/WorkspacePanels.tsx` | ResizeObserver测量容器、媒体默认收起与用户手动选择、隐藏面板保持挂载 | 持久化业务状态或根据窗口改变cwd |
| `src/components` | BOT 资料、会话清单、聊天、项目、文件、看板、登录等界面 | 直接拼装 Gateway 业务协议 |
| `src/domain/types.ts` | 页面使用的归一化数据类型 | 复制整个 Hermes 领域模型 |

`ProjectsView`、`ConversationHome` 等遗留组件不等于当前已接入页面；判断入口以 `App.tsx` 的渲染路径为准。

### 讨论头部与核对层

`DiscussionHeader`供单聊/群聊共享标题、身份、操作、地点摘要与详情结构；局部容器查询在至少640px宽时合并排布，不新增专注模式。详情保持挂载，以`hidden`切换，Escape/收起将焦点返回可见触发按钮。展开作用域为profile+stored ID或新草稿scope；runtime迟到补齐不关闭同一对话的详情，不新增路由或持久化。

`ChatView`把完整cwd呈现为可选择静态文本，直接文件导航单独保留；真实开始时间/原生计数及标题生成进入详情。`SessionActions`仍常驻并沿用原生管理身份、dirty与未知结果核对。`SessionTitleAction`仅新增UI状态回调，生成中/错误在详情外可见；反馈按profile+stored+runtime隔离，打开详情不重发生成请求。原生请求/重试attempt的所有权仍在原组件/service。

App按当前原生项目或文件工作区传入`workspaceOwner`，详情分列对话BOT与材料所属BOT；异主或未知独立显示，不从聊天BOT推断，不新增权限/成员关系。群`ownerLabel`只按已有ownerProfile匹配BOT显示名；群详情展示原生成员与秒单位更新时间，不添加单聊cwd或管理协议。具体契约和验证边界见[本轮记录](qa/customer-acceptance/discussion-focus-20261118.md)。

MR-02配套在`WorkspacePanels`处理实际容器已小于compact阈值而旧多栏尚未提交的wheel：更新队列中的合法任务优先于异栏尾事件。显式pointer/key/touch/show、身份变化及宽屏正常wheel仍生效；没有固定等待、全局手势锁或默认滚动拦截。原重叠BROWSER确实捕获旧多栏chat尾帧且保留editor，已限定关闭该窗口；不承诺所有重排/设备行为或尾帧绝不改变旧栏内部scrollTop。

## 视觉 token 与受阻信号（2026-11-25）

- `src/app/tokens.css` 是唯一的颜色、字体、圆角来源，`App.tsx` 最先导入；其余样式文件只引用 `var(--…)`，旧变量名（`--muted`、`--purple` 等）暂作别名保留。BOT 配色表与项目色在数据层以 `oklch()` / `var()` 给出。
- `src/app/hooks/useBlockedTasks.ts`：对前 6 个有任务的看板调用原生 `getBoard`，收集状态为 `blocked` 的任务，供首页提醒与项目页概览使用。只读；失败时静默为空，不伪造；不新增持久化。

## BOT 标签（2026-11-27）

标签只用于 BOT 页的筛选和备注，没有业务逻辑。真源是各 profile 的 `profile.yaml`：`ui_meta['daydayos'].tags = ['xxx', ...]`；页面标签列表由全部 BOT 的标签合并而来，没有任何 BOT 带的标签即不存在，不另存标签名单。读取经 `profiles.list`，写入经 `profiles.configure` 逐个 profile 提交，带 `ui_meta_expected_revisions` 版本校验，只写 `daydayos` 命名空间，不触碰 `hermes-bots`。版本冲突时重读重试；回执丢失时先核对、不自动重发。跨多个 BOT 的改名或删除不是原子操作，部分失败会列出。实现见 `src/features/bot-directory/bot-tags.ts`。

此前的浏览器存储（`daydayos.bot-tags.v1` 等）不再读取，也不自动导入或删除；原生 sectionName 预填一并取消。BOT 页不提供原生分组的新建、改名、解散与移动入口（`useGroupEditing` / `BotGroupPicker` 代码保留未删）。

## 项目元数据（2026-11-26 核对）

Hermes 原生项目（`hermes_cli/projects_db.py` 的 `Project`，经 `projects.list` / `projects.get`）字段：`id`、`slug`、`name`、`created_at`、`description`、`icon`、`color`、`board_slug`、`primary_path`、`archived`、`folders[]`（`path`、`label`、`is_primary`、`added_at`）。`projects.tree` / `projects.project_sessions` 的项目节点另有 `sessionCount`、`lastActive`、`totalTokens`、`totalCostUsd`、`repos[]`（Git 仓库与分支/工作树 lanes）、`previewSessions`。原生没有任务进度与文件数：任务进度取自关联看板快照（`useBoardDigest`），文件数取主目录第一层列表。Lite 的 `getProjectBoard` 现保留 `lastActive`、`totalTokens`、`totalCostUsd`，`useProjectSessions` 以 `summary` 返回；`listProjects` 保留 `created_at` 为 `createdAt`（尚未展示）。

## 数据真源

### 首页上下文与输入建议

`HomeView` 将工作位置建模为内存中的 `default | project | directory` 互斥状态，项目选择和自定义路径各自保留。默认模式不提交启动时缓存的 `defaultCwd`；App 的 `startHomeChat` 在创建前读当前 profile 默认目录。项目模式只使用所选项目主目录并传入该原生项目，自定义模式只传 cwd。摘要不产生业务关系；真实项目归属仍由 Hermes 判定。

`ChatComposer` 将“建议菜单打开”与“候选条数”分开处理。Enter 在菜单打开时只补全可用项，加载/空/错误状态保稿；Shift+Tab 放行浏览器焦点移动。显式发送仍沿用原生命令/技能校验与 create / submit，不因候选为空伪造支持。当前原生 `gateway/session_complete_path.py` 无 session ID 时返回空候选；这是本机契约静态限制，未据此宣称所有无会话路径都已在线穷举。

| 对象 | 唯一业务真源 | Lite 的处理 |
| --- | --- | --- |
| BOT/profile | Hermes `profiles.list` | 显示资料、模型、会话入口 |
| BOT Markdown、默认工作目录、技能 | 原生profile home文件、`terminal.cwd`、skills API | 精确profile读写，仅提交用户修改的字段 |
| 定时任务与执行记录 | Hermes cron API | 创建/编辑/启停/运行/取消；不另建任务库 |
| MCP服务器与凭据 | Hermes profile MCP配置及`mcp.servers.*` | 保留未修改的配置；已有敏感值不回显 |
| 官方应用连接与策略 | Hermes `connectors.*`，`owner:{type:'account'}` | 同账号共享语义；组织/成员权限及revision由原生判定 |
| BOT 分组 | Hermes `ui_meta['hermes-bots']` | 按原生 section ID 分组，保留同名不同 ID |
| session、消息、执行状态 | Hermes session 协议与 WebApp 会话投影 | 内存缓存与页面呈现，按 profile + session ID 隔离 |
| Bot Group、群日志 | Hermes `groups.*` | 原生日志读取与发送；不建本地群聊历史 |
| project、owner、目录、项目会话 | Hermes `projects.*` | owner 沿用原生 profile-project 关系；不强制迁到 default |
| board、task、project-board 绑定 | Hermes Kanban 插件 API | 读取原生绑定和任务；不自建一对多绑定 |
| 文件内容与目录 | Hermes WebApp filesystem API 对应的真实文件系统 | 读取、完整文本编辑、真实写回 |
| project member | owner profile `ui_meta['daydayos']` | `projectMembers[projectId]`，owner 天然区分同 ID 项目 |

成员记录存于 owner profile 的 `ui_meta['daydayos'].projectMembers[projectId]`（`profiles.list` / `profiles.configure`，按键版本比较后写入，冲突时重读重试；原生单次写入上限 64KB）。每条只存 `profileId`、`addedAt`，`id` 读取时按项目键派生，profile 以新名称导入后仍成立。没有“管理者”第三种角色。旧键 `daydayos.project-members.v1` 只在载入项目时对当前后端存在的项目做并集迁入，写入成功后删除对应项。该记录不是 Hermes 权限或自动调度配置。未保存文本、运行中的消息缓存及导航状态属于临时界面状态，不是第二份业务真源。

## 原生协议边界

### 认证与连接

默认路径先请求 `GET /api/auth/me`。未登录时读取 `GET /api/auth/providers`，密码登录提交 `POST /auth/password-login`；外部身份提供商通过 Hermes 登录跳转。认证完成后 `POST /api/webapp/socket-ticket?socket=gateway` 获取一次性 ticket，连接 `/api/ws`。退出使用 `POST /auth/logout`，非成功响应不当作已退出。

开发与本地预览通过 Vite 将 `/api`、`/auth`、`/login` 代理至 Hermes WebApp listener。默认上游是 `http://127.0.0.1:9120`。`vite.config.ts` 用 `loadEnv` 读取环境文件，shell 中的 `VITE_HERMES_API_ORIGIN` 优先。当前代理删除浏览器 Origin 和 Fetch Metadata 头，以适配本机 listener；这是只监听 loopback 的开发配置，不是经过认证的公网部署方案。正式宿主需自行实现可信的同源 HTTPS、WebSocket 和认证转发边界。

### 操作映射

| 功能 | 当前调用 |
| --- | --- |
| BOT 清单 | Gateway `profiles.list` |
| BOT 创建、基本设置与分组 | `profiles.create`、`profiles.configure`；分组及显示名使用 `hermes-bots` namespace 和原生版本校验 |
| 会话清单 | HTTP `/api/sessions` 按profile逐批读取；补读 Gateway `session.list` live 状态 |
| 新建/恢复/发送/停止 | `session.create`、`session.resume`、`prompt.submit`、`session.interrupt` |
| 会话手动标题、归档/恢复与删除 | `session.mutate`；操作前通过 `/api/sessions/{sessionId}` 及其 `/mutation-snapshot` 读取持久化身份、版本和代次 |
| 用户审批/澄清 | 原生 server request/response，或带 prompt ID、profile、session、execution generation 的 `approval.respond` / `clarify.respond` |
| 群清单/日志/发送 | `groups.list`、`groups.log`、`groups.send` |
| 项目 | `projects.list`、`projects.get`、`projects.project_sessions` |
| 默认目录/目录列表/文本读写 | `/api/fs/default-cwd`、`/api/fs/list`、`/api/fs/read-text`、`/api/fs/write-text` |
| BOT文件与默认目录设置 | `/api/profiles`确认home；`/api/profiles/{name}/soul`；`PUT /api/config`仅提交`terminal.cwd` |
| 技能 | `/api/skills`、`/api/skills/content`、`/api/skills/toggle`、`/api/skills/lock` |
| 定时任务 | `/api/cron/jobs`及job的`pause`、`resume`、`trigger`、`cancel`、`runs`，`/api/cron/delivery-targets` |
| MCP | `/api/mcp/servers`及启停/测试；`mcp.servers.set_api_key`、`mcp.servers.oauth.*` |
| 官方应用连接 | `connectors.list/catalog/accounts/connect`、`connectors.operation.*`、`connectors.policy.*`、`connectors.accounts.*`、`connection.respond` |
| 看板/任务 | `/api/plugins/kanban/boards`、`/api/plugins/kanban/board` |

Kanban 是 Hermes 的原生插件 API；使用该 API 不等于依赖 Dashboard。看板范围以当前已认证插件端点实际返回值为准，Lite 不推断不存在的跨 profile 看板集合。

### 分页与兼容

登录启动不再等待所有历史遍历：`useSessionIndex`在基础资料就绪后读取每个profile的首个100条窗口，用户点击“加载更多会话”才读下一页。筛选特定BOT时加载它的下一页，全部BOT视图则继续有下一页的profile；搜索仅覆盖已加载记录，界面明确提示此范围。选定会话直接resume，不要求先在清单分页中出现。

REST按请求的100条窗口推进，去重原生置顶回填，不把返回行数当offset。会话页每10秒及聚焦刷新首批，保留已加载旧页；其它页面不定时刷新这个索引。每profile串行合并请求；身份epoch变化会中止旧读取并丢弃旧结果。加载更多失败保留已有记录并可重试。仅首个REST端点返回404/405时尝试stored RPC兼容路径；认证失败或服务错误不会静默降级。兼容接口最多200条且无offset，触及上限会保留可读记录并显示notice，不宣称完整。adapter中旧的全量读取辅助函数仍保留，但App使用渐进索引。

当前项目的 `useProjectSessions` 读取 `projects.project_sessions`，展开 lanes 和 previewSessions，按 profile 与持久化 session ID 去重，并按最近活动时间排序。普通项目和沉浸布局共用这份列表，每 10 秒及窗口聚焦时刷新，请求上限为 `max(5000, 已加载的 profile 会话数 + 1)`。已选深链会话在当前历史窗口外时仍保留其标题与身份。

侧栏「快速访问」合并已加载的普通会话索引与 Hermes 群列表，按原生活动时间取全局八项后分组。窗口重新获得焦点时刷新两个索引；已加载近页不足时，通过每个 profile 的原生最近窗口补足候选，不新增本地最近记录。单聊只接收有效持久化 ID、原生身份和活动时间，排除归档、cron、kanban、oneshot 与空会话；项目归属优先使用原生 `projectId`，必要时以所属 profile 的 `projects.tree` 投影核实。群聊使用原生 owner、`roomId` 与房间更新时间。同一时间以 `profile + stored ID/room ID` 稳定排序。无法确证的归属保留「归属待确认」，仍按真实身份打开。折叠和展开只改变界面状态。

快速访问的行菜单（`SidebarMenu.tsx`，`radix-ui` DropdownMenu/ContextMenu）不持有业务状态。会话写入沿用 `features/session-management`：先读版本，再发 `session.mutate`；置顶与已读是 `sidebar` 操作的 `pinned` / `unread` 字段，与官方 Desktop 相同。顶部栏与侧栏共用 `applySessionChange`，只有目标正是当前对话时才改变路由。项目重命名、删除使用原生 `projects.update` / `projects.delete`；回执丢失时回读 `projects.list` 判断是否已生效，删除后清除本站点该项目的成员名单。

普通项目目录把同一层的文件和文件夹投影到一个 `FileItem[]` 混合列表。名称排序使用 `Intl.Collator` 自然比较，同名时文件优先，`path` 作为最后稳定兜底；类型排序先按界面类型，再按名称与同一路径兜底。类型标签是展示层分类，不回写 Hermes。搜索仅过滤当前已加载目录；排序不改 `path`、owner 或文件身份。

群列表遍历 `next_offset`；群日志遍历 `since_seq/cursor/has_more`，处理短页、去重、停滞游标，以首次快照的 `latest_seq` 为读取边界。界面定期重新读取原生日志，不用本地群消息数据库。长群日志的真实性能与双端同步仍需实际验收。

### 会话并发与请求安全

长消息阅读与可信材料分层仅作用于授权公开展示文本，设计约束见[原生研究](proposals/context-message-reading.md)。`native-transcript.ts`已有的hidden、显式`display_content`（含空字符串）及技能等公开投影仍是源边界，阅读/复制不得旁路读取`content`、`api_content`或provider sidecar。没有普通文件引用可信分界时，保留整条文本；不按`Attached Context`或`Context Warnings`字符串推断附件、切割或过滤。

`MessageList`对`role=user`的公开正文使用`UserMessageContent`；`MarkdownContent`继续负责完整Markdown渲染。当前长消息判定为`text.length > 600`或超过12个源文行；折叠态截取开头并以纯文本显示最多6个视觉行，避免截断Markdown生成误导链接或结构。展开态显示完整Markdown，顶部和末尾可收起；完整复制直接使用公开`text`，复制不可用/拒绝时显示只读完整源文及选择全部/关闭动作。异步复制请求按当前文本和挂载生命周期隔离。这些阈值是初始阅读参数，不是提问/附件分界或成效结论。

`useMessageReadingScroll`在布局变化前捕获稳定顶部控件的容器内偏移并暂停自动跟随，变化后恢复可见锚点；从末尾收起时将已离屏的顶部控件带回容器可见区。程序性scroll不触发旧页读取或恢复跟随，用户通过「回到最新」恢复跟随。ChatView原生旧页prepend与阅读变化需要共用提交后的几何基线；GroupChatView轮询同样尊重阅读意图。

单聊阅读scope为profile+持久化session（新草稿再含draftScope）；群聊为owner+room。`MessageList`按scope重建，再按原生消息ID管理各行，不跨身份复用展开和复制反馈。展开状态只是当前挂载内存，不新增业务持久化，也不承诺普通/沉浸往返或刷新后记住展开。助手流式输出、工具/技能/图片及群聊原语义不被推断为文件材料。

Hermes 原生在普通用户行的`display_metadata.context_references_v1`保存材料来源。当前schema只接受`producer=hermes.context_references`、`version=1`，并校验正文长度、问题与材料UTF-16区间、逐项状态和警告；`attached`必须有有效区间，原生合法`null`可表示没有行范围。原生链路从解析、展开、turn persistence到REST transcript继续携带同一结构，Gateway重启后可从历史行读回。[原生定向测试](qa/evidence/material-provenance-20261118/native-targeted-final.log)在基线HEAD`2bd378ed1b8d6bf2192cb26e0a55ff3091e6bd19`的应用工作树上3文件44项通过；补丁、真实行和错误终态见[本轮报告](qa/customer-acceptance/material-provenance-20261118.md)。

Lite收到结构后，`UserMessageContent`把已验问题作为主层，材料作为可逆次层；材料正文仅从同一条公开`text`的已验区间截取，不另读文件当前版本。错误/未知/越界结构回退CHAT-21完整原文。`useConversations.send`把回执`userRowId`绑定到乐观行，并在成功、错误等终态执行reconciliation，防止重复用户行和错误后仍显示无结构文本。阅读scope、复制请求和迟到隔离规则不变。最终集成与执行证据见[可信材料报告](qa/customer-acceptance/material-provenance-20261118.md)与[CW-01A历史记录](qa/customer-acceptance/message-reading-20261118.md)。

URL 决定选中对象，异步响应只更新自己的 profile/session 或 owner/room 状态。会话层区分持久化 ID 与运行时 ID，处理历史恢复期间到达的流、断线失效、旧执行代次和迟到回执。停止使用原生代次边界，ACK 不直接等于停止完成。待审批请求只有用户明确回答才提交；不能用自动批准来绕过交互缺口。prompt状态按owner/session/prompt/generation隔离，重复hydrate不重开正在提交的操作；新generation重建澄清输入，避免沿用旧答案。原生unknown admission停止本地无限等待并提示到官方客户端处理，不自动重发；当前未提供 `prompt.resolve_unknown` 的Discard入口。

首次发送和首页发送在入口捕获认证/连接epoch，在等待默认目录和创建完成后再次核对，旧登录操作不能在新登录中继续发消息。新会话草稿在create之前用 `captureNewConversationDraft(profile, submittedText)` 捕获源revision；create迟到时只迁移当时提交的文字，用户后改的新草稿留在原位置。群聊的sending/error与发送锁提升到App，组件切走再回来不会重置锁。

### 项目与普通目录工作区

Sidebar 的最近条目统一打开独立聊天详情，通过单聊的 profile/session 或群聊的 owner/room 读取同一段历史。在项目右侧通过标题选择器切换对话时，路由只更新 `chatProfile` 和 `chatSession`，保留 `path` 与 `file`。详情直接渲染该聊天，不挂载 SessionsView 的模式切换、筛选与清单。点击主导航「对话」回到完整 SessionsView。从全局单聊打开关联项目时，当前 profile 和持久化 session ID 优先于该项目上次选中的会话。通用项目入口使用界面记录的上次项目位置。

ProjectWorkspaceView 在同一中央区域显示目录、文件正文或详情，未选项目时显示项目索引。普通项目和沉浸项目聊天共用 ChatView、useConversations 与项目对话选择器。选择操作同时传递 BOT 和 session，新建操作先打开内存草稿，发送时使用项目主目录创建原生会话。

普通文件页也可进入沉浸模式。files URL 记录文件owner `profile`、进入时固定的 `cwd`、当前浏览 `path` / `file`，以及独立的 `chatProfile` / `chatSession`。文件读取继续使用文件owner；新会话通过原生create使用固定cwd，已有会话沿用原生会话上下文。没有project的目录会话下拉按当前profile及cwd路径边界筛选；这只是界面过滤，不改变原生项目归属，也不创建project或新的持久化关系。退出仅移除immersive，保留其余上下文。

普通项目中的文件夹通过路由更新浏览 path，文件使用 file 选中。普通文件页、BOT文档、技能文件、会话文件区、项目与两种沉浸工作区最终都组合 `FileWorkspacePanel`；展开调用对应文件 owner 的 `api.listFiles`，不更新当前 path 或 file。子目录缓存、展开状态、加载和重试由组合内部树维护，owner/root改变后丢弃；旧上下文的异步响应不会写入新树。普通文件页同时保留上一级、根目录及目录导航。各入口共享选择、编辑、保存和未保存保护。

### 文件编辑

Markdown扩展名 `.md` / `.markdown` 默认 CodeMirror 实时预览，可切只读阅读或源码，三者是同一个编辑器；内嵌 HTML 不执行，网络图片不自动加载。

各文件入口由 `FileWorkspacePanel` 组合唯一的目录树 `FileTree` 与唯一的查看编辑组件 `FileEditor`。`FileEditor` 对文本一律使用 `LiveFileSession`（CodeMirror 6；Markdown 的“阅读”是同一渲染的只读状态），图片和 PDF 走预览。悬停预览、数据库记录正文和定时任务输出用同一渲染的嵌入组件 `FileViewer`。公式由 `markdown-live-math.ts`（KaTeX）渲染。业务页只提供内容和可选的读写通道 `live`：提供则自动写盘，不提供则只读（`LiveCodeEditor` 只读时用 `changeFilter` 拦下菜单、批注卡片等程序化改动）。通道在打开文件时绑定对象：文件页与沉浸区来自 `useFileWorkspace`，BOT 文档走 `readDocument/saveDocument`，技能文件限定在技能目录内。离开保护经 `onDirtyChange` 交给 App；原生 write-text 无原子版本检查，不能宣称等同 CAS。普通项目与其沉浸编辑器共享内存里的显示方式。具体跨层验证状态见 [问题清单](qa/ISSUES.md)。

#### 文件类型查看器（2026-11-30）

`src/features/viewers/kinds.ts` 是类型登记表。文本类可视化组件统一接口 `VisualProps`（编辑器格式文本进、文本出），写回经 `engine.replace`，沿用同一实时同步、合并与冲突处理；组件按需加载。CSV 用自带解析器保留原引号；画布按 JSON Canvas 1.0 写回；Excalidraw 字体由构建时复制到 `public/excalidraw-assets`，不请求外部站点；Mermaid 用 `securityLevel: strict`。二进制类型不经 `read-text`：图片走 `read-data-url`（上限 16MB），PDF 经 `/api/fs/download` 取字节后用自带阅读器 `PdfViewer.tsx`（pdfjs-dist 6.5.438，应用内上限 100MB；字符映射、字体、解码器构建时复制到 `public/pdfjs-assets`；不整份引入 `pdf_viewer.css`，它会把全页设为跟随系统深色），音视频直接用 `/api/files/stream`（Range、Cookie 鉴权），Office/ZIP 经 `/api/fs/download` 读字节（应用内上限 30MB）；xlsx 用自带只读解析器 `xlsx.ts`（fflate + DOMParser）。画板字体首次复制后开发服务器需重启一次。docx 渲染进禁脚本 iframe 并关闭 altChunk；pptx 只解析 XML 取文字（`pptx-preview` 会把文档文字当 HTML 插入，弃用）。

#### 沉浸工作区实时编辑（2026-11-27）

文件页、BOT 页、技能文件与两种沉浸工作区传入 `live`；项目详情与会话文件区不传，只读显示。

- **编辑器**：`LiveCodeEditor` 使用 CodeMirror 6，与官方 Desktop `code-editor.tsx` 同库、同版本（state/view/commands/language/language-data），语言按 `LanguageDescription.matchFilename` 按需加载；整块组件懒加载，不进首屏包。`@codemirror/merge`（冲突时的行内对比）、`@codemirror/search` 与 `node-diff3`（三方合并）是在官方基础上的增补。Desktop 自身的编辑器仍是编辑后保存，没有自动保存与外部修改合并，这部分是 Lite 的有意差异。
- **同步引擎**：`src/features/live-file/sync-engine.ts` 与界面无关，维护 base（上次与磁盘一致的内容）、local（编辑器内容）和磁盘最新内容，所有读写串行排队。自动保存：停止输入 800ms，连续输入最多 5s；写前重读磁盘，不等于 base 时先合并。外部修改：local 未变则载入；可三方合并则合并后写回；冲突则暂停自动保存，冲突状态保存“冲突处取本地/取磁盘”的两份全文供逐块选择，解决后以发现冲突时的磁盘内容为新 base 再写。写入错误带 HTTP 状态表示服务端明确拒绝（403/413 等需手动重试，5xx/408/429 自动退避重试）；无状态（断网）视为回执未知，先读磁盘核对，相同即成功，不同则记录为“未确认写入”并退避重试，之后在磁盘上看到它时当作自己的写入，避免误判冲突。输入法组字期间不保存、不载入。
- **文本格式**：`text-format.ts` 在磁盘与编辑器之间换算。纯 CRLF 在编辑器内为 LF、写回还原 CRLF；混合换行按 `\n` 分行、`\r` 作为字符保留；BOM 不显示、写回补上。含 U+FFFD 的文本（Hermes 按 UTF-8 解码丢失字节）不进入实时编辑，普通编辑也禁止保存。
- **数据通道**：`useFileWorkspace().live` 固定打开时的 profile 与路径，读用 `/api/fs/read-text`（404 视为文件不存在），写用 `/api/fs/write-text`；登录身份变化后拒绝写入。写成功后更新该文件的预览内容；会话结束且有写入或载入时重读一次，供只读预览使用。`refreshDirectory` 静默重读当前目录，`FileTree` 的 `refreshSignal` 静默重读已展开子目录。
- **变化来源**：`useLiveFile` 定时读（页面可见 2s、隐藏 15s）、窗口切回立即读；沉浸视图把对话中“已结束工具数 + 是否在回复”作为信号，变化即读文件并刷新目录。`LiveFileSource.watch` 预留给系统文件监听（如以后在 `desktop/` 的 Electron 主进程接 fs.watch 并经 preload 推送），定时读继续兜底。
- **离开保护**：只有冲突、写入失败、文件缺失、只读且仍有未写内容时才报告 dirty；仍在等待自动保存的内容在卸载时写完（`dispose`），关闭页面时尝试立即写并触发浏览器确认。

边界：Hermes `write-text` 没有“磁盘未变才写入”的条件写，重读与写入之间仍有极短窗口；没有变更推送，外部修改最多约 2 秒后发现；每次检查读取整个文件（≤512KB），只检查当前打开的文件。相邻行的两边修改按 diff3 规则视为冲突。

#### Markdown 实时预览（2026-11-27）

所见即所得不换编辑器：仍是同一个 CodeMirror 文档，`markdown-live-preview.ts` 按语法树加装饰，文本不变，所以同步引擎、三方合并、冲突对比与写盘全部沿用。没有采用 ProseMirror 类富文本编辑器：它们把文档转成结构再序列化回 Markdown，会改写列表符号、空行和表格对齐，第一次自动保存就产生整文件改动，并加大与 Agent 修改的冲突；官方 Desktop 也没有这类依赖。

- **语言**：`.md`/`.markdown` 直接用 `@codemirror/lang-markdown`（GFM 基础 `markdownLanguage`，代码块按 `language-data` 高亮），源码与实时预览共用；其他文件仍按 `language-data` 按需加载。`lang-markdown` 原本就是 `language-data` 的依赖，现按同一版本 6.5.2 显式声明。Markdown 键位（回车续列表、退格删标记）随之启用。解析配置集中在 `markdown-syntax.ts`：在 GFM、双链与公式之上用 `@lezer/markdown` 的 `remove` 去掉 `SetextHeading`（段落下方单独一行 `-`/`===` 不再把上一段变成标题）、`IndentedCode`（行首缩进不变成代码块）、`HTMLBlock` 与 `LinkReference`；同时补齐中文紧邻标点的加粗/斜体兼容、算式单星号乘号保护，以及对齐 Notion 的块边界（紧贴段落输入 `- ` / `2. ` 立即成为列表，列表与引用/Callout 下一行去掉前缀后不再被懒续行吸回原块）。
- **装饰**：行内部分由 ViewPlugin 只处理可视区域，在文档、视口或语法树变化时重建；表格需要跨行整块替换，由 StateField 提供。标记始终隐藏，被替换的区间同时作为 `atomicRanges`。
- **隐藏后的编辑**：`markdown-live-editing.ts` 用 keymap、`transactionFilter`、`inputHandler`、`showTooltip` 处理删除、回车（含空引用行退出、标题与列表首字前插行保留原块）、行首与围栏光标保护、中文/空行无选区暂存格式快捷键和浮动工具条。
- **表格**：`markdown-table.ts` 解析并按单元格改写源码，`markdown-live-table.ts` 是可编辑小部件；改一格只替换该格区间。front matter 在开头单独识别，避免被解析成分隔线与二级标题。
- **交互**：复选框点击按语法位置把 `[ ]`/`[x]` 改一个字符，作为普通编辑交给同步引擎；Callout 默认标题在编辑态点击即可直接改名；双链与本地文件引用芯片单击直接打开，普通网页/锚点链接在只读态单击打开、在编辑态单击落光标编辑（⌘/Ctrl+单击或悬停卡片入口打开），经 `markdown-link-target.ts`（与阅读模式共用的 `linkedFile`，沿用官方 `isPreviewFileHref` 判定）区分网页和文件。
- **双链**：`markdown-live-wiki.ts` 给 `lang-markdown` 加行内语法节点 `WikiLink`/`WikiEmbed`（显式依赖 `@lezer/markdown` 1.8.2），行内代码、代码块与转义照常优先。查找与读图复用阅读模式的 `features/wiki-links`（目录列表搜索、`/api/fs/read-data-url`），范围来自 `WikiScope`；同一编辑器内按范围和目标缓存已读图片，失败不缓存。打开动作只认最后一次点击，文档改动或编辑器销毁后作废。
- **显示方式**：`ProjectFileEditorState.markdownView`（`reading | live | source`，缺省 `live`）只在沉浸工作区使用；文件页的 `readingMode` 不受影响。冲突期间强制源码，避免隐藏装饰与 `unifiedMergeView` 叠加。

#### 文件引用与项目内移动（2026-11-29）

- **引用**：`markdown-file-links.ts` 用官方 `@codemirror/autocomplete`（6.20.4）提供 `@` 补全；文件查找由 `listing-search.ts` 遍历原生 `/api/fs/list`（跳过隐藏项和依赖目录，最多 600 个目录，结果缓存 5 秒），`@`、`[[双链]]` 和断链找回共用。不用 `complete.path`：网关只在带会话时应答且根目录取会话 cwd，文件编辑器会一直得到空结果。`features/file-links` 生成相对链接，用 `HEAD /api/fs/download` 判断断链，用 `/api/fs/read-data-url` 读工作目录内图片。
- **插件接口**：`plugin/dashboard/plugin_api.py` 经清单的 `api` 字段挂载到 `/api/plugins/daydayos/`，由 Hermes 进程托管。提供 `GET health`（前端启动门禁，未检测到插件时拒绝进入工作台）、`GET bot-metrics`（单次请求汇总全部或指定 profile 的默认模型、技能数、定时任务与 MCP 连接数），以及 `POST projects/{id}/move/preview`、`POST projects/{id}/move`（带预览 token）。归属 profile 放请求体：Hermes 只允许启动 profile 的用户插件副本应答 `?profile=`。允许范围从该 profile 的原生 `projects.db` 读取，客户端不能指定根目录。
- **安全与一致性**：解析父目录符号链接后仍须在项目内；拒绝移动项目根、符号链接、凭据文件及覆盖已有目标；SSH 远程文件拒绝。预览后内容变化返回 409。移动用 `os.rename`，链接文件逐个原子替换并复核哈希；整体不是事务，目标检查与改名之间有极短窗口。

### 当前文件到对话草稿

`FileReferenceButton`在App取得文件owner/path/完整性/dirty及目标profile、持久化ID、runtime、cwd、draftScope。旧会话须恢复runtime后，使用`completeReferences`/原生`complete.path`得到精确文件候选；显示标签、前缀或目录不作为文件确认。新草稿没有runtime时不调用空候选接口，只在同owner、固定cwd且路径在cwd内时准备语法。两者都拒绝dirty、二进制、截断、路径不完整/越界及命令/技能输入。

引用token选择可用引号包住完整绝对路径，避免空格、冒号等被误解；无法安全表示时明确拒绝。异步操作按完整文件/聊天身份和草稿生命周期核对，追加时读取当前草稿，不覆盖核对期间新增文字，目标变化则作废。`useConversationDraft`提供指定草稿插入准备；App把成功动作接到显示目标面板与ChatView输入焦点，不调用create或send。

项目新草稿按owner+project ID隔离；普通目录沉浸按文件owner+进入时固定的`directoryChatRoot`隔离，与普通新聊及其他目录分开。兼容缺cwd的旧文件沉浸深链时，先把可确定的根目录固定到路由，浏览子目录不改变新会话目的地；首次发送迁移相同scope草稿，不带走别处输入。

候选校验不是权限或文件内容承诺；新草稿语法准备更不等于原生已读。明确发送后Hermes在其冻结的policy cwd解析、解析符号链接、检查allowed root并读取当时已保存内容。[原生契约证据](qa/evidence/continue-work-20261118/file-reference-contract.json)仅验证抽取parser的6种语法与静态边界，不能替代LIVE。

### BOT管理、任务与统一连接

`BotsView`保存目录级预览对象，点击卡片只打开`BotPreviewDialog`；弹窗复用目录层已有的原生模型、技能和普通会话统计，只负责身份识别与“开始聊天 / 查看详情”分流，不另建持久化状态。`BotProfileView`按BOT身份重建全屏工作台，内置SOUL/记忆/日记/文件/工作空间/技能/项目，基本设置、定时任务与连接通过`extraTabs`组合。BOT URL缺省进入SOUL。所有栏目使用同一工作台标题和内容区滚动，切换时归零滚动位置，不保留概述封面或吸顶耦合。tab由Hash路由控制，受控切换只交给App导航保护，不双重确认或提前清dirty。文件/技能内部切换自行保护，基本设置/任务/MCP/账号别名表单把dirty交给父层；失败保留输入，迟到请求不更新另一个BOT页面。

`bot-directory`通过原生profile协议创建BOT和更新基本设置；显示名与分组归属保存在`ui_meta['hermes-bots']`，写入带namespace版本检查，保留其它字段。创建分组至少选择一个 BOT。移动前核对目标，写入按 profile 校验版本。涉及多个 BOT 的改名或解散逐个报告结果，跨 profile 写入没有原子事务。目录和资料页收到回执后重新读取 BOT 清单。简介和默认模型以窄字段更新并读回，原生接口没有与namespace相同的原子CAS保证。`session-management`先确认profile及持久化session身份，再提交改名、归档/恢复或删除；结果不明时核对同次操作。App负责刷新普通/归档索引、同步项目标题，并清理删除对象的草稿与导航目标。

profile home来自`GET /api/profiles`按name精确选path，不能使用会返回启动home的旧`config.get key=profile`。文档分栏严格按来源：

- `soul`只返回roster home的`SOUL.md`；通过`GET/PUT /api/profiles/{name}/soul`读写，读取结果保留原生`exists`，缺失文件显示为尚未创建而不是空文件。
- `memories`只浏览`memories/`下的可见Markdown，最多三层普通目录；跳过隐藏项、`.lock`/`.bak`，并排除原生列表明确标记为符号链接的目录或文件。若响应未提供链接元数据，前端不能另行承诺通用符号链接识别。`MEMORY.md`固定优先，其次`USER.md`，其余按相对路径自然排序。Hermes核心记忆仅指这两个根记忆文件；嵌套`user/*.md`是profile本地组织约定。
- `journal`只收`journal/`直接子文件中合法日历日期命名的`YYYY-MM-DD.md`，不递归、不根据内容猜日记；按文件名校验日期并从新到旧排序。
- `files`只返回profile home根层其它可见Markdown，排除`SOUL.md`，不重复记忆或日记。

核心记忆、日记与其它根文件使用带当前profile的filesystem读写；保存前比较内容、完整性和canonical path，但重读后至写入前不是原子事务。`MEMORY.md`/`USER.md`绕过memory tool的结构、配额、威胁扫描与审批链，且修改已冻结会话的提示快照不会自动生效。工作目录保存先验证目录，并以最小patch更新`terminal.cwd`，现有session.cwd不改变。

技能启停与Agent编辑保护分离。技能详情先调用原生content接口取得`SKILL.md`内容和真实路径，再以该文件父目录作为技能根目录；根目录与子目录通过当前profile的`/api/fs/list`读取并由`FileWorkspacePanel`组织的`FileTree`懒展开，普通文本通过`/api/fs/read-text`和`/api/fs/write-text`读取与保存。前端拒绝技能根目录之外的路径，读取返回的canonical path也必须留在根目录内。`SKILL.md`保存继续使用原生skills content接口，保留frontmatter校验和技能缓存刷新；其它支持文件使用文件接口，并在写前重读baseline，冲突时保稿拒写。

实机发现：原生列表扫描支持分类目录符号链接，content/edit/lock的`_find_skill`使用`Path.rglob`却无法遍历它。Lite仅在content404且名称为安全分类相对路径时，通过选中profile的home解析`skills/<完整名称>/SKILL.md`，再以真实路径继续浏览文件树，不猜basename，不改Hermes源码。该fallback的`SKILL.md`是直接文本编辑，不经过skill manager的frontmatter校验；截断/二进制仍不能保存。toggle仍提交完整load_name；lock404明确失败，不自建保护状态或修改usage sidecar。尚无技能市场安装/卸载入口。

文件浏览与编辑最终由唯一受控`FileWorkspacePanel`高层组合承载。六个业务入口是`FilesView`、`BotFilesPanel`、`SkillFileWorkspace`、`ProjectWorkspaceView`、`ConversationWorkspace`和`ImmersiveWorkspaceView`；业务页不再直接装配`FileTree`或`FileEditor`。通用组合统一目录搜索、文件选择、当前项高亮、加载/失败、关闭、dirty handoff和按容器宽度切换“目录/文件”。

共享契约支持`treeLead`在目录主体中加入项目身份/说明，controlled `query/onQueryChange`与`panelState/onPanelStateChange`承接路由级搜索和面板状态，`autoShowFile`允许外层聊天/详情活跃时保留休眠文件目标，`forceCompact`让已受约束的宿主内部固定使用单工作面。会话和沉浸在外层“聊天/文件”分栏内再组合共享目录/编辑器。业务页仍分别拥有真实owner、root、路由、读取和保存协议，通用组件不识别技能、项目或BOT业务。

技能详情因为需要“卡片列表→竖排清单→README/SKILL文档→文件Tab”的业务层级，用只读的`FileEditor`显示文档，并在文件Tab挂载`FileWorkspacePanel`。技能context包含profile、完整技能名称与真实根目录，防止不同BOT、同名技能和链接目录串状态。

任务默认以暂停状态新建，暂停计划与取消正在执行是两个独立动作。仅有真实session ID的运行记录可进入对应profile会话。原生HTTP424且`job_saved`表示任务已保存但注册失败，界面刷新并提示不要重复创建；网络中断造成创建结果不明也明确提示先核实。未提供独立模型/provider/skills/repeat高级字段，更新保留未编辑字段。

所有服务都在同一连接管理tab内。MCP属于当前profile；插件提供条目仅查看/测试，原生插件设置负责修改。修改MCP前重读当前配置，比较目标条目并合并最新其它entry，再提交原生要求的完整MCP map。既有URL、命令、参数、环境变量默认留空表示保留；替换或清除必须显式输入/选择。卡片隐藏URL认证信息和参数值，凭据经原生API更新且不回显。此重读检查同样不是原子CAS。

官方应用目录、账号和授权使用`connectors.*`，连接操作带`owner:{type:'account'}`及当前profile；同一Hermes账号的BOT可能共享连接。账号移除确认说明影响范围，权限开关带当前member revision并遵守组织限制。授权等待使用原生operation，停止等待不等于撤销账号授权。未启用连接能力、缺少支持身份或被组织策略限制时显示真实状态，MCP区域独立可用；不为Notion等单一品牌建立特例页面。

## 路由与状态

| 地址形式 | 意义 |
| --- | --- |
| `#/home` | 首页 |
| `#/bots` / `#/bots/{profile}` | BOT 清单 / 个人资料 |
| BOT URL 的 `tab=soul/memories/journal/files/workspace/skills/projects/settings/automation/mcp` | SOUL、记忆、日记、根目录其它文件、工作目录、技能、拥有/参与项目、基本设置、定时任务、统一连接；BOT URL 缺省为SOUL |
| `#/sessions?profile={profile}&q={text}` | 已筛选会话清单，不自动打开会话 |
| 会话 URL 的 `archived=1` | 已归档单聊清单或会话；群聊和新会话不使用此参数 |
| `#/sessions/{profile}/{sessionId}` | 单聊；筛选与会话列表仍在 |
| `#/sessions/{profile}/new` | 新会话输入，发送时才创建 |
| `#/groups/{ownerProfile}/{roomId}` | 完整对话浏览中的原生群聊 |
| `#/sessions/{profile}/{sessionId}?layout=detail` | 独立单聊详情，保留原身份和文件入口，不挂完整列表 |
| `#/sessions/{profile}/new?layout=detail` | 独立新草稿，明确发送才创建 |
| `#/groups/{ownerProfile}/{roomId}?layout=detail` | 独立群聊详情，沿用原owner/room |
| `#/projects/{ownerProfile}/{projectId}` | 项目工作区 |
| 项目 URL 的 `path`、`file`、`immersive=1`、`chatProfile`、`chatSession` | 目录、文件、沉浸与对话上下文 |
| `#/boards/{boardId}` | 看板 |
| `#/files?profile=...&path=...&file=...` | 文件工作区 |
| 文件 URL 的 `immersive=1`、`cwd`、`chatProfile`、`chatSession` | 普通目录沉浸、固定新会话目录与聊天身份；退出只移除immersive |

`layout`仅用于实际单聊、单聊新草稿或群聊详情；未带参数的旧深链保留完整浏览布局。`useHashRoute`将各模块已接受的位置存入当前history.state；详情不覆盖sessions浏览记忆，主导航「对话」与「全部对话」恢复原筛选/搜索/归档/选中项，无记忆则回该类型清单。App把layout纳入编辑/操作离开上下文，取消时不改URL或记忆。身份变化清理导航与草稿边界。

普通项目、会话文件工作区和沉浸通过`ResizeObserver`测量实际可用宽度，小于900时切换面板；初次没有有效测量时使用媒体查询兜底。沉浸目录、以及已打开文件的会话目录在视口≤1440默认收起，显式true/false选择覆盖自动值。隐藏面板保持挂载；这些是临时界面状态，不新增业务记录。完整对话浏览位置恢复限于路由级筛选/选中项，不等于跨板块消息滚动位置持久化。

本轮MR-01接线使用`WorkspacePanels`的临时互动候选，仅在compact布局选择当前面板，不让宽屏详情被被动互动替换。`WorkspacePane`正文捕获主键pointerdown、非Ctrl缩放wheel、touchstart及键盘动作；正文外的目录会话选择器也接同一互动入口。Tab由keyup的新目标记录，程序focus/scroll不记录。`continuityKey`按工作区身份及显式目录/文件目标隔离，变化时清除旧候选；同工作区切聊天不另造workspace，选聊被接受后明确`show('chat')`，聊天内容/草稿/阅读独立按原生身份隔离。`show()`目标优先于来源捕获，显式collapsed=true不被resize打开。没有手动收放选择时，明确使用过的自动折叠目录可临时保持展开。父会话工作区与内层文件/聊天分别维护自身候选，不写URL或持久业务记录。App传路由的`selectedFilePath`和`routePath`作为已请求目标，避免把迟到文件content/目录结果误当导航意图；目录接受来源只在true回执后记录，取消不残留。

`reading-layout-anchor.ts`保存可见最内层DOM块及视口偏移；同文长块可恢复相对进度，块文字变化不用旧比例。`useMessageReadingScroll`和`FileEditor`在有效尺寸变化后恢复，隐藏/零尺寸不覆盖旧锚点。程序布局滚动不解除阅读暂停、不触发加载旧页；原本跟随最新才继续贴底。文件源码按行包装且保留原textContent；编辑只调整当前焦点textarea的内部滚动以使活动选区端可达，不改文字、焦点或选区，不触发保存。位置是同挂载界面状态，不是字级精确定位或跨刷新恢复。定向证据和真实几何验证边界见[本轮报告](qa/customer-acceptance/task-continuity-20261118.md)，代表浏览器结果限操作结束后的尺寸变化；重叠滚轮MR-02的原失败与后续静止条件证据分别保留，本轮已知compact交叠窗口的实际复验另见当前报告。

参数通过 URL 编码处理。搜索替换当前历史记录；选实体正常进入历史，刷新和前进后退按 URL 恢复。非法路由显示返回入口，不靠数据装载顺序猜测选中页面。

## 桌面应用连接（2026-11-28，未验收）

只在 Electron 壳内，网页客户端不变。`desktop/connect.html` 经 `preload.cjs` 调用主进程 IPC（校验发送页面）；`main.mjs` 持有当前后端地址，`server.mjs` 的本地代理按该地址转发，页面 origin 固定不变，换后端时清 Cookie。选择记录在应用数据目录 `config.json`（`mode`、`remoteUrl`、`lastApi`，不含凭据）。`hermes.mjs` 参照官方 `resolveHermesBackend`、`bootstrap-runner`：查找可执行的 `hermes`，未安装时跑官方 `install.sh --manifest/--stage`，启动用 `hermes webapp --no-open`（内部 ensure 脱离进程的 gateway）。与官方不同：官方连本机用 `hermes gateway ensure` 返回的本地票据端点，Lite 走带账号登录的 Webapp 监听；应用不停止任何 Hermes 进程。

## 选择项目目录（2026-11-28）

与官方 Desktop 的 `selectDesktopPaths` 同样分两路：Electron 壳经 `preload.cjs` 暴露 `pickFolder`（仅应用自身页面的顶层框架），本机连接时用 `dialog.showOpenDialog`；浏览器或远程连接用 `DirectoryPicker` 弹窗读 `/api/fs/list`。弹窗为本项目实现，未复制官方 `remote-picker.tsx`（它依赖官方组件库与 i18n）。

## Hermes 插件（2026-11-28）

`plugin/` 为插件源，`scripts/plugin.mjs` 组装 `plugin-dist/daydayos`：`plugin.yaml`、`__init__.py`（`register_cli_command('desktop-lite')`）、`dashboard/manifest.json`（隐藏页签，仅为让 Hermes 提供静态文件）、`dashboard/app`（以 `--base=./` 构建的网页）、`desktop/`（壳源码）。网页版不经本项目任何代理或进程：gateway 的 `/dashboard-plugins/<name>/` 路由与 `/api` 同源。这与官方 webapp 不同，官方由 gateway 核心代码按 `webapp.enabled` 挂载单一网页目录。该路由与 `webapp_settings` 属 Hermes 内部接口，升级 Hermes 后需复核。

## 扩展与验证原则

新增功能先核对 Hermes 原生契约，适配放在 service 层，交互放在组件/状态层。新的持久化关系必须单独说明真源；临时缓存不应该成为另一套业务后端。测试 fixture 仅存在于 `tests`，运行时没有 mock 连接模式。

[功能清单](FEATURES.md) 描述实际范围，[系统测试计划](qa/TEST-PLAN.md) 定义验收，[问题清单](qa/ISSUES.md) 区分自动测试、真实主流程和浏览器证据。2026-11-17增量结论保留为历史；当前测试、构建和实机结果见[交付结果](qa/customer-acceptance/completion.md)，需求组与历史证据的适用范围见[最终门槛](qa/customer-acceptance/final-gates.md)，历次记录见[RESULTS](qa/RESULTS.md)。fixture回归不等于全部OAuth、调度和写盘通过；当前文档不代表已取得生产部署、安全或可访问性认证。

## 新建项目（2026-11-27）
`ProjectCreateDialog` → `App.submitNewProject` → `HermesDomainApi.assertDirectory`（`/api/fs/list` 的 `error` 字段）→ `projects.create`（profile、name、folders、primary_path、description、`use:false`）→ `projects.list` 回读。重复主目录由原生拒绝。回执丢失按写入前后的项目 ID 差集认领，不重试写入。

## 项目固定快速访问（2026-11-27）
`features/project-pins`（`useProjectPins`、`quickAccessGroups`）→ `HermesDomainApi.listPinnedProjects / setProjectPinned` → `/api/ui-preferences`。键 `hermes.desktop.lite.pinnedProject.<profile>.<projectId>`，按键合并写入。浏览器不另存副本。侧栏分组在归属投影之后过滤，聊天的项目归属仍用未过滤结果。

聊天输入框（2026-11-28）：`RichInput` 用 Desktop 复制来的 `rich-editor`（contenteditable 标签、光标与删除）替代 textarea，对外仍提供 `value` 与选区偏移；引用语法表、斜杠识别经 `npm run sync:hermes` 跟进。本地差异：标签保留原始引用文本，不按官方重新加引号；文本末尾尚在输入的引用暂不成标签。

## 数据库视图（2026-11-29）

数据真源仍是项目目录里的文件：记录为 Markdown 笔记，字段值在 frontmatter，字段定义与视图在 `.base`。插件 `scan` 返回目录内文件元数据（最多 5000 个，笔记超过 2 MB 不读属性），查询在浏览器由 `@type32/obsidian-bases-parser` 完成。写入用原生 `/api/fs/*`；改名用插件 move（含双链改写），删除用插件 `trash`。非项目目录不经插件，用原生接口逐个读取。`.base` 经实时保存引擎落盘（`LiveFileSync.replace`）。模块分层与协议见[模块说明](../src/features/bases/README.md)。

## 文内批注（2026-11-29）

整仓依赖 `document-comments`（固定提交的压缩包地址），`src/features/doc-comments/` 适配；`vite.config.ts` 与 `tsconfig.json` 把 `obsidian` 指到适配器。批注存在笔记的 HTML 注释里，经实时编辑引擎写盘。该依赖以 TypeScript 源码发布，因此排除预打包并在测试里一起转译。
