---
_id: 01MA13XN8FNMMVYP
---
# Hermes Lite 功能清单

## 2026-12-31 · Desktop

- `BOT-AI-01` 助手基本设置显示当前服务，支持添加、按来源助手选一项导入、沿用现有连接和单独确认默认模型。支持从首页助手导入安装时添加的无密钥本机服务。导入需新版 DayDayOS 插件，账号是否能复用取决于该服务允许的授权方式。
- `DBASE-WIN-01` Windows 项目及普通文件夹按真实相对路径读取 `.dbase` 和关联记录。支持反斜杠、混合分隔符和盘符大小写差异。全屏工具栏在 Windows 窗口按钮下方，支持用鼠标退出。网络共享盘不在本轮 Desktop 验收内。

[代码、协议与桌面操作结果](qa/windows-desktop-base-bots.md)

**FEATURE:WIN-ICON-01 / FEATURE:FILE-13**　Windows 窗口和可执行文件共用多尺寸图标。本机窗口会话过期时合并并发认证，文件状态查询最多重试一次。目录、文档、图片、演示文稿和保存提示按已知原因给出下一步。见[验证记录](qa/win-icon-file-errors-20261230.md)。

**FEATURE:DOCTOR-01（2026-12-28）**　[DayDayOS Doctor](../skills/daydayos-doctor/SKILL.md) 能在没有 Node.js 和 Python 的电脑上开始检查，指导本机助手按系统补齐环境并验收 Hermes。通过后再安装和验证插件，按需构建与连接桌面版。已验证离线检查与限定对话，完整装机待实测。见[结果与限制](qa/daydayos-doctor-bootstrap-20261228.md)。2026-12-30 增补 [Windows PowerShell 验收](qa/daydayos-doctor-powershell-20261230.md)，覆盖命令冲突、用户 PATH 和新窗口复验。原生 Windows 待实测。

**FEATURE:AVATAR-01（2026-12-27）**　BOT 头像保留按身份生成的造型、呼吸、眨眼和工作时的个性化跳动。滚出画面后暂停，返回时恢复，并遵循系统“减少动态效果”设置。见[头像动效验证](qa/avatar-motion-20261227.md)。

本轮使用 DayDayOS 0.9.0-beta.1。本文按实际入口与接线描述功能，代码已接入不等于全部真实操作已验收。当前范围见[客户需求](qa/customer-acceptance/requirements.md)，最终结果与证据边界见[交付结果](qa/customer-acceptance/completion.md)、[需求与证据对应](qa/customer-acceptance/final-gates.md)。历次结果保留在 [RESULTS](qa/RESULTS.md)。

当前 BOT 目录支持就地编辑分组。创建、改名、换组、移出和解散的本轮证据见[分组编辑验收](qa/customer-acceptance/inline-groups.md)。原生群聊和项目成员仍各有独立入口。

2026-11-21 当前界面增量把BOT工作台文档拆为默认SOUL、独立记忆、独立日记和根目录其它文件，并把六个文件入口统一到同一个`FileWorkspacePanel`组合；技能仍默认以卡片网格浏览，点“查看详情”后进入竖排清单与详情，顶层为“概述 / Skill / 文件”。对应FEATURE:BOT-14 / R-BOT-10 / B11及BOT-12 / R-BOT-08 / B09，见[BOT文档栏目](qa/customer-acceptance/bot-document-tabs-20261121.md)和[技能记录](qa/customer-acceptance/skill-file-workspace-20261121.md)。同日还完成「快速访问」命名与项目文件/文件夹混排。按用户要求，测试源码已同步但统一测试尚未执行。

2026-11-18 上一增量为[跨尺寸任务连续性](qa/customer-acceptance/task-continuity-20261118.md)，MR-01按已结束操作后的旅程限定关闭，保留当时MR-02重叠失败；更早[回到讨论](qa/customer-acceptance/message-reading-20261118.md)、[继续这项工作](qa/customer-acceptance/continue-work-20261118.md)及[首页与输入](qa/customer-acceptance/product-polish-20261118.md)保留，不把历史通过数字用于新源码。

本页ID使用 `FEATURE:` 命名空间，例如 `FEATURE:CHAT-07`。测试计划中的同号ID使用 `TEST:` 命名空间；两者编号不表示相同条目，关联时须写清文档或前缀。

需求、客户场景与测试文件的对应关系见 [TRACEABILITY](TRACEABILITY.md)；项目意图与板块规范见 [文档索引](README.md)。

“已实现”表示代码已接入；“部分实现”表示范围仍有明确缺口；“未实现”表示无可用入口。每项另外记录验证证据或空白。当前是真实后端 Web 客户端，没有生产 mock 连接模式，也尚未交付独立 Desktop 安装包。

## 数据与关系边界

| 事项 | 当前实现 |
| --- | --- |
| BOT/profile与分组归属 | Hermes profile；新建及资料设置写回原生。分组使用profile的hermes-bots元数据，可创建有成员分组、改名、解散及分配/移动/移出BOT；不另存分组数据库，不还原Desktop本地空组和排序 |
| BOT 文件、默认工作目录与技能 | 原生 profile 文件、terminal.cwd 和技能配置；直接读取与修改当前 BOT |
| 定时任务 | Hermes 原生 cron；Lite 不运行自己的调度器 |
| 连接管理 | profile 范围的 MCP 和原生账号范围应用连接；同一 Hermes 账号的 BOT 可能共享授权 |
| 单聊/群聊/消息 | Hermes session和原生Bot Group；群创建读取原生能力和成员范围，原生保存群；仅在内存缓存页面状态及待确认创建意图 |
| 命令、技能选择、文件引用与模型选择 | 原生 RPC catalog/complete/dispatch 与模型选项/会话变更协议；共享输入组件不建立新的持久化业务数据 |
| Project owner | 原生profile-project关系，唯一owner；不强制改成default |
| Project member | 唯一新增的持久化业务关系；owner profile 原生 `ui_meta`，按project ID区分；无“管理者”角色 |
| Project-board | 显示原生一对一绑定；不增加本地多对多关系 |
| 文件 | 真实文件系统读写；非前端虚拟文件 |
| 文档编号、同名子文件夹配对、目录索引 | 写在项目目录里的：每篇 `.md` 的 `_id`、通用文件夹隐藏配置 `.config.yaml`（旧 `_config.yaml` 自动迁入）、`.dbase` 伴生隐藏配置目录 `.<stem>_dbase_config/`（不含 `.config.yaml`）、每个非空文件夹的 `.files.jsonl`（v4，含 SHA-256 指纹与 `.dbase` 引用提取）、项目根 `.files.index.jsonl`（POSIX `/` 相对路径）、`.trash/` 与 `.trash.index.jsonl`、项目编号 `.daydayos/config.yaml`（兼容自动迁入旧 `project.json`） 与 `.dbase` 查询缓存 `.daydayos/dbase.sqlite`。每台电脑独享、不同步的派生库位于 `~/.daydayos/db/<项目编号>/`（Windows `%LOCALAPPDATA%\DayDayOS\db\<项目编号>\`）：`index.sqlite`（合并原 `refs.sqlite` 并含 FTS5 全文索引）与 `logs.sqlite`（任务状态、防膨胀运行记录与自动改动，取代旧 `.daydayos/journal.jsonl`），删掉索引可重建（见 DOC-01～20、DB-14、[检索方案](proposals/project-search-and-semantic-retrieval.md)） |
| 草稿 | 单聊/群聊未发送文字为临时内存状态；可编辑的文件随输入自动写回磁盘（FILE-22），仅在存在未完成写入期间于 `sessionStorage` 暂存 `{ base, local }` 供刷新后按三方合并恢复（不进 `localStorage`，保存/放弃/登出/超 24 小时即清，不是业务记录库） |
| Dashboard | 不依赖其页面/前端；看板使用Hermes原生Kanban插件API |

## 已接入功能与验收

| ID | 功能 | 实现状态 | 当前证据 / 待验证 |
| --- | --- | --- | --- |
| AUTH-01 | 本机授权与工作台内登录 | [连接决策](proposals/daydayos-connection.md) | 桌面版复用有效会话，必要时按[本机授权条件](qa/local-webapp-auth-20261229.md)建立窗口会话。支持密码时在当前页登录，仅提供单一外部认证时沿用指定入口。本机私有服务尚未给网页版授权时，提示打开桌面版 |
| AUTH-02 | 连接检查与恢复 | [操作说明](USER-GUIDE.md#desktop-本机认证) | 工作台连接时主区只显示当前一步，使用中断线保留页面。读取失败提示「重新连接」。插件缺失、启动未成功、会话没有保存、权限受限或无明确可用登录方式时提示「复制求助信息」。切换地址在左下角连接设置。验收要求工作台显示已连接且能看到 BOT，见[交付结果](qa/customer-acceptance/completion.md) |
| AUTH-03 | 原生退出后端认证（仅非 loopback Webapp 认证会话显示），失败不假报成功 | 已实现 | `HermesStatusPopover` 按 `identity.provider !== 'loopback'` 控制显隐；auth 用例与生命周期回归覆盖，实际认证 cookie 退出待验证 |
| NAV-01 | Hash路由、刷新/深链/前进后退、非法地址反馈 | 已实现 | routes/useHashRoute/App导航测试；真实浏览器行为待验证 |
| NAV-02 | 搜索替换历史、实体选择进入历史 | 已实现 | 路由测试覆盖，避免每输入一字增加历史 |
| NAV-03 | 桌面主导航折叠、窄窗口导航菜单 | 已实现 | 保留名称/当前页语义；2026-12-29 移除进入「对话」自动折叠侧栏逻辑，仅保留手动收起/展开；Hub 入口默认隐藏，由 `VITE_DAYDAYOS_ENABLE_HUB` 控制 |
| NAV-04 | 主导航恢复各模块最近位置，显式返回全部清单 | 已实现 | BOT/项目等模块分别保存已接受的完整 URL；刷新/前进后退/身份清理，BOT 搜索及连接 Tab、项目搜索与面板状态受控恢复；[回归记录](qa/navigation-restoration.md)及[最终F3/F4](qa/customer-acceptance/final-gates.md)覆盖当前代表性往返、保稿与连接市场恢复 |
| NAV-05 | 全局「对话」、「项目」与下方「快速访问」 | 已接线 | 原生最近单聊/群聊统一取最多八项并按真实归属分组；排除归档、cron、kanban、oneshot、空会话及无效身份，无法确证时保留待确认状态。组名仅折叠，具体条目直接打开独立详情。「全部对话」/主导航恢复完整浏览位置，旧深链兼容。产品逻辑见[快速访问方案](proposals/quick-access.md)，本轮最终统一回归待执行。 |
| NAV-06 | 快速访问行菜单与移除“进行中” | 已接线 | 项目标题：＋新对话、重命名/设置/文件/复制/删除；「其他对话」标题：＋新建对话（与「对话」页新建一致，2026-12-29）；单聊：新标签页、重命名、置顶、已读、复制、归档、删除；群聊仅打开与复制；原生置顶单列。此菜单未移植 Desktop 的外观颜色、整段会话分支、导出、移动到项目、添加文件夹、设为活跃。按回复创建分支见 CHAT-26。菜单见[本轮记录](qa/sidebar-menus-20261127.md)。 |
| HOME-01 | 首页选择BOT、输入任务创建真实会话 | 已实现 | App连接create/send；输入法、防重和失败反馈代码存在；真实创建待验证 |
| HOME-02 | 发送前选择默认、项目或自定义工作目录 | 已实现 | 三模式互斥，目的地摘要显示 BOT/工作位置；默认模式发送时读取 BOT 最新默认目录，项目固定主目录，自定义不携带旧项目；无主目录/空路径保稿并提示。[本轮证据与边界](qa/customer-acceptance/product-polish-20261118.md) |
| HOME-03 | 项目、最近会话快捷入口与任务建议 | 已实现 | 项目/会话来自已加载原生列表；首页项目仅前4项，不宣称按最近使用排序。任务建议对已有输入追加文字并聚焦，不覆盖或发送 |
| HOME-04 | Bot 模式首页叠层卡片长对话与 `default` 全局隐藏 | 已实现（2026-12-30，浏览器复验中） | `~/.daydayos/config.yaml` 保存 `chat_mode`（`bot` / `session`，默认 `bot`），经 `GET/PUT /api/plugins/daydayos/app-config` 读写；切换入口位于侧栏底部独立「设置」弹窗（`SystemSettingsDialog`，绿点 `HermesStatusPopover` 仅负责后台连接状态与二次确认重启/启动 Gateway）；`bot` 模式下前端全局隐藏 `default` profile 及其全部普通会话，仅首页去掉 BOT/目录选择器并替换为 `BotModeHomeView`（经 `/api/plugins/daydayos/primary-bot-chat` 定位 `hidden=1` 的规范 `"Bot Chat"`，保留原「常用项目 / 最近对话」下栏），详见[主 Bot 统一沟通入口](proposals/primary-bot-chat-entry.md) |
| BOT-01 | 紧凑BOT列表、搜索、分组与真实统计 | 已实现 | 2026-12-30 改版：标签及以上区域固定不滚，下方列表独立滚动；紧凑卡片（封面 76px、头像 50px、统一 16px 内外呼吸感），头像右侧排布名称与单行溢出隐藏标签，悬停显示完整标签；统计经 `/api/plugins/daydayos/bot-metrics` 一次批量汇总，支持手动刷新 |
| BOT-02 | 点击BOT卡片先看名片，再进入工作台 | 已接线，统一回归待执行 | 浅色名片显示职责、状态、真实模型/技能/会话数、BOT ID，2026-12-30 新增名片内标签展示与快捷增删（`ui_meta['daydayos'].tags`）；只提供“开始聊天”和统一“查看详情”，详情进入全屏工作台。含Escape（先关标签输入再关弹窗）、遮罩关闭、焦点回卡片和背景滚动锁定，见[BOT预览记录](qa/customer-acceptance/bot-preview-dialog-20261121.md) |
| BOT-03 | “开始聊天”进入选中BOT的筛选列表 | 已实现 | 名片与工作台入口都只跳到筛选清单，不自动resume或create |
| BOT-04 | 区分拥有项目与参与项目，并进入项目 | 已接线 | owner来源原生，member查询本地；两项进入全屏工作台“项目”Tab，多owner同名项目真实往返待验证 |
| BOT-05 | BOT profile Markdown 文件查看/编辑 | 已接线，统一回归待执行 | 原生 roster 精确定位 BOT；只展示允许的 Markdown；使用共享文件工作区、冲突/截断/目标校验及 dirty 保护；原始 config.yaml/.env 不展示。栏目划分见 BOT-14；旧真实写入证据不替代当前共享组件回归 |
| BOT-06 | 查看、设置默认工作目录并进入文件工作区 | 已实现 | 原生 filesystem 校验后只提交 terminal.cwd；已有 session 保留自身 cwd；失败留稿和迟到保存有测试 |
| BOT-07 | 已安装技能卡片、搜索、分类筛选、启停、防 Agent 修改与技能文件浏览 | 已接线，统一回归待执行 | 默认卡片网格，点“查看详情”进入竖排清单与详情；顶层为概述、Skill、文件，README存在时默认概述，否则只显示Skill与文件；文档Tab不挂载文件树/编辑器，进入文件Tab并点击文件后才打开正文；`SKILL.md`继续用skills content写入，分类链接技能有精确owner fallback；不含技能市场安装/卸载。见[本轮记录](qa/customer-acceptance/skill-file-workspace-20261121.md) |
| BOT-08 | 详情 tab 深链、刷新、离开保护 | 已实现 | SOUL、记忆、日记、文件、工作空间、技能、项目、基本设置、任务、连接均有地址入口；切 BOT/tab 及返回保护未保存修改 |
| BOT-09 | 创建真实BOT | 已实现并接入App | BOT页“新建BOT”；名称校验、模型目录、原生创建及显示名保存；未知结果只能核对，不直接重复创建。[最终F1](qa/customer-acceptance/final-gates.md)已UI创建专用BOT、原生回读并清理 |
| BOT-10 | 官方分组区块与标签并存（吸顶分组、拖拽移组、菜单操作） | 已实现（2026-12-30） | 与官方 `ui_meta['hermes-bots'].sectionId/sectionName` 互通；存在分组时默认按分组区块纵向排布，分组标题滚动吸顶紧贴标签栏下方，支持折叠/展开与「分组 / 平铺」视图切换（本机 `localStorage` 记忆）；支持拖拽卡片跨组移动及封面右上角 `⋯` 菜单移组；标题栏「新建分组」进入勾选模式（至少选一名成员），组标题 `⋯` 菜单支持重命名/解散。写入带原生版本校验 CAS，严格隔离不触碰 `ui_meta['daydayos'].tags`。定向单测、类型检查与构建通过；真实浏览器视觉与拖拽手感待验收 |
| BOT-11 | 显示名、简介和BOT默认模型编辑 | 已实现并接入App | “基本设置”；取消/重读、原生模型确认、保存后刷新目录。显示名全namespace CAS；简介/model不具备原生原子CAS，窄字段写入并读回；模块及App回归纳入最终全量，[最终F1](qa/customer-acceptance/final-gates.md)验证显示名/简介保存与原生回读，未重新在线写遍所有模型选项 |
| BOT-12 | 唯一共享文件浏览/编辑组合与技能支持文件编辑 | 已接线，统一回归待执行 | `FileWorkspacePanel`是全局文件、BOT文档、技能文件、项目、会话与沉浸的唯一高层组合；提供标准或自定义树、受控搜索与面板状态、`autoShowFile`、`forceCompact`、保存和dirty交接。业务页不再直接装配`FileTree`/`FileEditor`。技能根目录由canonical`SKILL.md`路径推导，普通文本写前重读baseline；不识别业务协议。见[BOT文档栏目](qa/customer-acceptance/bot-document-tabs-20261121.md)与[技能记录](qa/customer-acceptance/skill-file-workspace-20261121.md) |
| BOT-13 | BOT名片预览与全屏管理工作台 | 已接线，统一回归待执行 | 目录卡片打开浅色模态名片，显示身份、职责、真实状态数据与BOT ID，只保留“开始聊天”和统一“查看详情”；不内置六个栏目。详情默认进入SOUL，Tab继续承载记忆、日记、文件、工作空间、技能、项目、基本设置、定时任务和连接管理。无概述页、长页滚动或吸顶。见[BOT名片记录](qa/customer-acceptance/bot-preview-dialog-20261121.md) |
| BOT-14 | BOT工作台SOUL/记忆/日记/文件分栏 | 已接线，统一回归待执行 | 新地址默认SOUL；记忆按`MEMORY.md`、`USER.md`优先并支持最多三层profile-local Markdown，其中nested `user`不是Hermes自动维护的核心记忆；日记只收`journal/YYYY-MM-DD.md`且最新优先；其它root Markdown归文件。缺失SOUL、排序、默认选择、dirty与换BOT隔离按B11待验。见[BOT文档栏目](qa/customer-acceptance/bot-document-tabs-20261121.md) |
| CHAT-01 | 全BOT聚合、排序、BOT筛选和搜索 | 已实现 | SessionsView与App导航测试通过 |
| CHAT-02 | 渐进加载普通会话、按需加载更早记录 | 已实现 | 原生exclude_sources=cron在分页及计数前排除任务会话；保留其它来源。每BOT首次100条窗口、按需更多、置顶去重；搜索仅已加载记录，RPC原窗口满200仍提示不完整；见[第6轮过滤审核](qa/round-06/cron-filter-engineering.md) |
| CHAT-03 | 完整对话浏览、独立聊天详情和窄屏面板切换 | 已接线 | 完整清单保留搜索/筛选；`layout=detail`只显示当前原生对话，无完整列表，文件入口仍可达；详情一键回原浏览上下文。导航定向141项通过，本轮浏览器范围见[记录](qa/customer-acceptance/continue-work-20261118.md) |
| CHAT-04 | 单聊新建、发送、流式、历史恢复、停止 | 已实现 | controller覆盖身份/代次/停止；第5/7轮有指定真实模型与历史证据，第8轮真实QA回复已取得；不等于所有模型边界通过 |
| CHAT-05 | 运行/等待执行/待确认/错误/未读等状态 | 已实现 | 结合native snapshot、receipt、pending和controller；queued/terminal等有controller回归，真实状态转换待验证 |
| CHAT-06 | 中文输入法、失败重试、防重复提交 | 已实现 | ChatView/GroupChatView定向用例通过 |
| CHAT-07 | 阅读旧记录保持位置、回到最新 | 已实现 | 单聊流/群轮询滚动回归；第7轮上翻锚点有实测，第8轮新布局不据此推定所有滚动组合通过 |
| CHAT-08 | 切换保留单聊/群聊未发送草稿 | 已实现 | 18项草稿测试及App回归；create前捕获源revision/提交文本，失败可重试，旧提交不清新草稿；退出清理已接 |
| CHAT-09 | 原生审批与澄清面板、显式回答 | 已实现 | controller15项和Panel4项覆盖owner/generation隔离、并发/重复hydrate、取消/失败、多选和新轮答案；真实请求待验证 |
| CHAT-10 | unknown admission结果不明提示 | 部分实现 | 停止无限等待、保留原生已接收状态并引导官方客户端处理；未提供prompt.resolve_unknown的Discard入口，不自动重发 |
| CHAT-11 | 首页、单聊、普通项目与沉浸聊天共用命令输入 | 已接入，部分受宿主限制 | BOT 目录、官方别名与迁移、界面操作、专用 RPC 和网关执行。查看本会话标识使用 /status。目标、后台任务、检查点、审批和当前限制见 [逐项对照与验证](qa/desktop-slash-results.md)。 |
| CHAT-12 | /model会话选择与新会话模型草稿 | 已实现限定范围 | 输入时内联原生model.options，模型和服务商完整补全，发送后才session.mutate；新会话用create override，不改BOT默认；支持精确目录模型和--provider，生成中、全局/单次/reset及其它flags未开放；输入框模型菜单支持跨栏显示和视口避让 |
| CHAT-17 | 思考强度、显示和作用范围 | 已实现，按后端能力生效 | 查询当前配置，已有对话可更改本会话强度，草稿支持临时选择；显示与明确指定的全局设置写入当前 BOT。见[用法和限制](qa/desktop-reasoning.md)。 |
| CHAT-13 | 技能菜单、关键词匹配与真实调用 | 已实现 | 原生commands.catalog/complete.slash/command.dispatch；真实runtime重新核验技能、展开后发送；命令碰撞不当作技能，无静态假技能 |
| CHAT-14 | @BOT、文件和目录引用、添加菜单 | 已实现限定范围 | 账号和显示名补全，发送时指明提到的 BOT。跨 BOT 联系取决于当前会话工具。保留文件引用、目录选择、常用提示、键盘与输入法支持。新会话的路径候选取决于工作目录和接口 |
| CHAT-15 | 最近消息优先、按需加载更早消息、Markdown与折叠详情 | 已实现 | 单聊原生latest消息页与稳定row ID去重（2026-12-09 优先使用 `pagination.has_more`）；尊重原生 `hidden`/`model_only`/`content_refused`/`failed_turn`/机器通知投影，并在 `MessageList` 避免机器通知并入助手气泡，思考/工具折叠；第7轮指定真实样本通过，后续改动按本轮复验；2026-11-28 修复思考过程中气泡宽度随动态文字跳动（按用户要求未做测试验收，仅修复时以注入样例测过宽度）；2026-11-28 工作区/沉浸侧边对话栏改为紧凑布局与三点菜单（仅类型检查，按用户要求未做测试和浏览器验收）；2026-11-28 输入框与用户消息显示引用标签（仅类型检查，输入法、粘贴、删除与现有输入框用例均未验证）；2026-11-28 引用标签支持点击打开（仅类型检查，点击行为未验证）；2026-11-28 后台任务通知改为收起的系统提示（仅类型检查）；2026-12-02：聊天、用户消息与阅读同一解析取舍——段落下方单独一行 `-` / `===` 不再变成标题，四空格缩进不再变成代码块（见[记录](qa/customer-acceptance/markdown-accidental-structure-20261202.md)）；2026-12-09 修复四反引号代码围栏内 `@file:` 正则 |
| CHAT-16 | 会话主标题、真实元信息与标题菜单（重新生成标题／编辑） | 已实现 | 标题为主、BOT为次；标题旁一个编辑图标，点开菜单两项：重新生成标题、编辑（2026-11-29，取代原常驻文字按钮）；2026-12-21：工作区/沉浸紧凑对话栏的三点菜单移除旧的「修改标题」单项，改为与项目对话行菜单一致的「重命名 → 重新生成标题／编辑标题」子菜单；2026-12-29：非沉浸顶部「会话操作」菜单改为 Radix 下拉菜单，「修改标题」同样展开「重新生成标题／编辑标题」二级菜单（经 `SessionTitleMenuContext` 与 `SessionTitleAction` 联动）；时间/消息数来自原生而非已加载长度；原生oneshot生成后受版本保护改名；编辑复用“会话操作”的改名流程（版本校验、未知回执核对），用户已验收标题操作 |
| CHAT-18 | 项目/cwd上下文与普通聊天右侧文件 | 已实现 | 原生session详情及projects.for_cwd；目录树/真实编辑复用文件工作区；浏览路径不改变会话cwd，同身份重连保留context和文件稿 |
| CHAT-19 | 手动修改标题、复制会话 ID、归档/恢复与删除 | 已实现并接入App | 顶部“会话操作”（2026-12-29 新增「复制会话 ID」，离线可用并同步加入沉浸三点菜单与项目对话行菜单），列表“会话/已归档”；原生持久化身份与版本校验，未知回执核对同一次操作，删除明确确认，运行中拒删。[最终F2](qa/customer-acceptance/final-gates.md)完成真实回复→改名→归档→恢复→删除并原生回读；取消、旧深链与迟到响应由App回归覆盖 |
| GROUP-01 | 原生群聊清单、创建/参与关系筛选 | 已实现 | 界面明确“BOT 创建或参与的群”；同room ID跨owner、owner/member筛选、读取错误和重试有回归 |
| GROUP-02 | 原生群日志、发送、定期刷新 | 已实现 | 第5轮已有官方客户端双向同步证据；第8轮新群真实回复、刷新持久与BOT筛选有证据，本轮未重复官方端双向同步，不推定所有长日志/断线边界 |
| GROUP-03 | 多页群日志和最新消息可达 | 已实现 | >200事件、短页、游标停滞、快照上限测试通过；真实长群性能待验证 |
| GROUP-04 | 共享消息呈现，保留原生群聊输入协议 | 已实现限定范围 | 共用Markdown/折叠消息renderer；不把单聊的/model、技能或slash输入强接到群聊，也不把裸@BOT实现为新调度方式 |
| GROUP-05 | 群模式原生创建 | 已实现 | 群加号打开创建者/名称/2–6成员表单；成员来自groups.capabilities，原生groups.create保存；未知结果保留同ID请求，明确重试且跨身份隔离；不含解散和成员编辑 |
| AUTOMATION-01 | BOT 定时任务列表、创建、编辑与删除 | 已实现 | 主agent实机用独立暂停任务验证创建、改名仍暂停、空运行记录和删除，见[证据](qa/evidence/round-05-cron-lifecycle.json)；未把此结果扩大为真实定时执行已验收 |
| AUTOMATION-02 | 暂停/启用计划、立即运行与停止当前执行 | 已实现 | 分离计划开关和运行取消；同步提交锁和失败反馈；不自行调度 |
| AUTOMATION-03 | 在BOT定时任务的运行记录内查看历史 | 已实现 | 第6轮指定记录实机通过；原生runs与对应运行内容，在任务内只读查看对话/运行输出，不跳普通聊天或恢复可交互会话；分页与明确输出文件，不宣称覆盖Desktop全部交互 |
| CONNECTION-01 | MCP 列表、新建、编辑、启停、测试与删除 | 已实现 | 独立无凭据MCP实机创建、停用、删除通过且保留原有条目，见[证据](qa/evidence/round-05-mcp-deleted.json)；测试连接与真实OAuth另行验收；插件提供条目不直接修改 |
| CONNECTION-02 | MCP 凭据更新与原生 OAuth | 已实现 | 既有敏感 URL/命令/参数留空保留，密钥不回显；header 认证不误显示 OAuth；取消核验原生 ok，失败不假报成功 |
| CONNECTION-03 | 统一原生应用目录、授权/重新授权、别名与断开、成员权限开关 | 已实现 | 原生 connectors.* 与 account owner；明确共享账号影响，组织限制和权限 revision 由 Hermes 判定；未提供能力/缺少 Nous 身份时显示真实限制，没有服务品牌专页 |
| CONNECTION-04 | 已安装/发现 Tab、原生 MCP 目录兼容与自定义添加引导 | 已适配 Hermes `v1.0.0` | Hermes `v1.0.0` 移除内置 MCP 目录（`GET /api/mcp/catalog` 返回空存根，`POST /api/mcp/catalog/install` 返回 `410`）；前端“发现”展示移除提示并引导至“添加自定义 MCP”，`catalog-service` 将 `HTTP 410` 映射为非不确定错误，见 [v1.0.0 适配记录](qa/hermes-v1-0-adaptation-20261209.md)（历史实机目录证据见 [增量记录](qa/mcp-catalog-verification.md)） |
| PROJECT-01 | 原生项目索引、全高文件工作区及右侧聊天 | 已实现 | 项目索引包含尚无对话的活跃项目。首次进入项目先看文件，列表与正文原位切换。右侧对话可收起，顶部面包屑返回索引。多 profile、多根的完整实机组合仍待验 |
| PROJECT-02 | owner显示、member增删、标签分组与隐藏、BOT参与查询 | 已实现 | 目录上方显示负责人和成员数，详情“成员”页签按 BOT 标签分组展示成员（负责人独立顶部；多标签成员出现在各自标签组内，无标签归入末尾“未打标签”，全部无标签时保持平铺；总人数去重），并支持按项目隐藏/恢复指定分组（隐藏按钮悬停标签时显示，已隐藏分组默认折叠收纳在成员区最底部，展开后悬停标签显示恢复图标；浏览器 `localStorage` 记忆、仅隐藏组内的成员有数量提示）；第5轮真实增删/反查已验证，同ID隔离与标签分组/隐藏有AUTO；本轮新布局另行复验 |
| PROJECT-03 | 点击owner/member进入BOT资料 | 已实现 | 组件覆盖owner/member、App覆盖owner资料跳转；真实完整往返待验证 |
| PROJECT-04 | 使用原生项目会话归属并打开历史 | 已实现 | hook/App测试覆盖原生lanes、worktree归属和profile；普通项目页原地打开聊天；真实多根、服务上限待核对 |
| PROJECT-05 | 项目直达唯一原生绑定看板 | 已实现 | 原生board.project与project.boardSlug归属；第8轮修复误标独立并实测正确关联，失效/多owner组合仍有边界 |
| PROJECT-06 | 普通项目就地续聊、切换与新建 | 已实现 | 项目与沉浸布局复用 ChatView 中的标题选择器和加号。复合身份区分不同 BOT 的同 ID 对话。新草稿首次发送时使用项目主目录。全局单聊可携当前对话打开关联项目 |
| PROJECT-07 | 项目新草稿选BOT与按目录重新发现讨论 | 已按分层证据限定交付（2026-12-23 接入共享 2 并发后台队列与 60 秒目录缓存；2026-12-29 修正成员与子项目目录过滤） | 普通/沉浸两来源共用标题入口；2026-12-29 起 `useProjectDirectoryConversations` 仅扫描当前项目成员 BOT（`projectTeamBots`），并在 `directoryProjectSessions` 排除明确绑定其他项目的会话及命中其他未归档项目更长子目录前缀的会话（避免如 `personal-assistant` 混入子项目 `琳琳老师工作台` 的非成员 `teacher-*` 对话）；空目标迁稿、有目标稿确认恢复或取消。2026-12-23：`useSessionIndex`、`usePinnedProjectSessions` 与 `useProjectDirectoryConversations` 共享 2 并发队列（当前查看的项目/BOT 优先，批量取消延迟 microtask pump 防连环误发）及 60 秒 `(api, identity, profile, root, offset)` 目录缓存（`revision`、重试、删除/改名立即失效缓存；固定项目原生结果先行显示、focus 限流），已补单测（`background-session-queue.test.tsx`、`project-pins.test.ts`、`App.navigation.test.tsx`），打开速度已实测，缓存失效未做浏览器验收，见[浏览器验收](qa/customer-acceptance/embed-calendar-20261223.md)；DF-06 Escape 开放，见[J07](qa/customer-acceptance/project-bot-continuation-20261118.md) |
| FILE-01 | 全局、会话、项目及沉浸目录和文件预览 | 已接线，统一回归待执行 | 全局、会话、项目、沉浸、BOT文档和技能文件最终都经`FileWorkspacePanel`组合；业务页仅注入owner、root、路由和读写来源。显示文件owner及路径；历史入口证据不替代本轮共享重构回归 |
| FILE-02 | 子目录、上级、根目录、项目多根选择 | 已实现 | 组件覆盖上级/根/多根，hook覆盖默认目录/恢复；实际目录待验证 |
| FILE-03 | 完整文本编辑和真实保存 | 已实现 | Markdown 使用源码编辑，输入暂存在内存，手动保存调用原生 write-text。第5/8轮专用文件保存后已有原生与磁盘核对，跨入口覆盖见任务表 |
| FILE-04 | 二进制/截断禁保存，保存失败保留草稿 | 已实现 | 组件测试通过；hook再次校验；真实截断边界待验证 |
| FILE-05 | 未保存离开保护与路径/身份隔离 | 已实现（2026-12-23 新增 `replace()` 立即保存与 `sessionStorage` 未完成写入刷新恢复） | 第8轮dirty取消跨项目导航有实测；同账号重连保稿/认证失效显式放弃有回归；2026-12-23 起一次性修改（数据库设置、属性面板、勾选等）经 `replace()` 立即保存并合并连续修改，未落盘修改（含常驻后台标签）在 `replace`/`pagehide`/`beforeunload` 暂存 `sessionStorage`、重载后读盘三方合并恢复（按 profile+路径隔离、退出清空、超 24 小时丢弃、不重建已删/已移动文件），`live-file-sync.test.ts` 与 `live-file-draft-recovery.test.tsx` 已通过，改完即刷新 BROWSER 通过，见[验收记录](qa/customer-acceptance/embed-calendar-20261223.md)；认证过期仍需先保留内容再取消编辑重连，无永久草稿 |
| FILE-06 | 外部修改冲突检测 | 已实现 | 重读比较baseline、冲突拒写留稿；第5轮磁盘复核证明外部文本未覆盖；不是原子CAS，本轮新布局未穷举所有冲突组合 |
| FILE-07 | 项目沉浸及文件工作区的目录树懒展开、收起与分支重试 | 已接线，统一回归待执行 | 原生owner调用listFiles，展开不切path或关闭文件；`FileTree`继续作为`FileWorkspacePanel`内部primitive，缓存仅在内存；共享重构后的真实目录与窄屏组合待验证 |
| IMM-01 | 项目及普通目录的全高目录/编辑/聊天工作区与退出 | 已实现 | 宽屏三栏可收放，窄屏切换目录/文件/聊天且保留内容；第8轮项目进出保留draft/file有真实证据 |
| IMM-02 | 切换工作区对话、新建对话 | 已实现 | 项目与普通项目页使用同一组原生历史和操作，保留当前对话、文件和草稿。普通目录沉浸仍按当前 BOT 和固定 cwd 筛选 |
| IMM-03 | 切文件时聊天状态稳定 | 已实现 | 工作区外层key不含file，聊天草稿内存隔离；完整用户流程待验证 |
| IMM-04 | 未绑定项目的工作目录进入/退出沉浸 | 已实现 | 文件页入口与files路由记录cwd/chatProfile/chatSession；不创建project或新增业务关系；深链/退出有App定向证据 |
| BOARD-01 | 原生看板列表、任务状态列、手动刷新 | 已实现 | 第8轮清单/任务全高分栏、列内滚动、窄屏切换；真实任务与修后绑定已有证据，失败及全部尺寸另行复验 |
| BOARD-02 | 绑定项目说明、独立看板说明 | 已实现 | 读取原生board.project元数据并与project.boardSlug核对；本轮指定绑定看板修后实测，维持一对一 |
| UX-01 | 加载、空、搜索无结果、错误与重试 | 已实现关键区域反馈 | 文件/项目会话/聊天和看板都有区域状态；第4轮238项全量回归通过；看板慢网络状态仍需真实浏览器验证 |
| UX-02 | 面向中文普通用户的文案 | 已实现主要入口调整 | 导航、BOT、文件、登录、看板已统一主要用语；真实逐页扫读待验证，见I-20 |
| UX-03 | 标签、焦点、对比、键盘与缩放 | 部分实现与局部实测 | 已补标签、focus-visible、导航/tabs语义；按钮、链接、勾选框保留键盘焦点环，文字输入框按用户要求只靠光标指示（2026-11-27）；统一Select指定键盘步骤实测；完整对比、键盘/读屏仍未覆盖 |
| UX-04 | 统一选择器与全高工作面板 | 已实现主要入口 | 首页/会话/项目/登录/任务/MCP复用Select；支持搜索、当前项、键盘和弹层；WorkspacePanels折叠不卸载编辑器，手机显式切换；并非全辅助技术通过 |

## 2026-11-25 界面改版（亮色为主）

方案见 [整体设计方案](proposals/ui-design-diagnosis-and-plan.md)，当前结果见 [本轮记录](qa/customer-acceptance/ui-redesign-20261125.md)。深色模式不在范围内。

| ID | 功能 | 实现状态 | 当前证据 / 待验证 |
| --- | --- | --- | --- |
| UI-01 | 设计 token：颜色、字体、圆角只经 `src/app/tokens.css` 取值，样式文件内无颜色字面量；字阶最小 12px | 已实现 | 静态检查 CSS 无颜色字面量；真实页面浏览器截图核对；对比度未逐项实测 |
| UI-02 | 悬浮主面板外壳：侧栏落在底色上，主区为圆角面板 | 已实现 | 真实页面截图；1024×640 与窄屏未验收 |
| UI-03 | 首页“等你处理”：聚合原生看板里 blocked 状态任务；读取失败或没有则不显示 | 已实现 | 真实账号见到旅居花溪小程序 1 条受阻；pending requests 信号未接 |
| UI-04 | 侧栏“进行中”：受阻任务与 `running` 会话置顶 | 已移除（2026-11-27，按用户要求，见 NAV-06） | 历史记录保留；受阻任务仍在首页与项目页 |
| UI-05 | 对话列表按日期分组（今天、昨天、本周、具体日期） | 已实现 | 真实账号可见；仅对已加载页分组 |
| UI-06 | 项目页签、受阻提醒与看板读数（2026-11-26 由 UI-11 取代） | 已替换 | 见 UI-11 |
| UI-11 | 项目清单改为卡片（名称、说明、主目录、负责人、是否有看板）；项目详情重做：返回“全部项目”、项目标识与“沉浸工作/去对话”、四张快捷信息卡（负责人→BOT 资料、成员数→详情、看板任务数与受阻数→看板、主目录→文件）、受阻提醒、选项卡“文件 / 对话 / 详情”（详情含成员与项目信息）。宽屏时对话停靠在文件与详情右侧、可收起；“对话”选项卡或“去对话”让对话铺满；窄屏只显示当前选项卡 | 已实现（2026-11-26） | 真实页面截图（清单、文件、打开文件、对话、成员）；App.navigation / file-workspace / workspace-continuity 三个文件 105 通过、6 失败，6 项均为改前已有失败；测试中“Owner ·”“返回文件”“展开项目对话（窄屏）”按新界面名称更新 |
| UI-12 | 项目详情头部改为居中主页式（2026-11-26 v3）：图标、名称、说明（隐藏“Hermes project”占位）；负责人与成员头像叠排（无成员时显示虚线“+”）+ 最近活跃时间；读数行“N 次对话 / N 个文件 / 已完成/总数 任务完成 / Tokens”（各自可点进对应页签或看板，Tokens 悬停显示累计费用）；4px 分段进度条（完成/进行中/受阻/其余），受阻以红字链接列出；一个主操作“继续上次对话”（无历史时“开始对话”）+ 沉浸工作图标；去掉四张快捷卡片与红色横幅 | 已实现 | 类型检查通过；项目相关测试只剩改前已有的 6 项失败；未做浏览器截图核对（按用户要求）。对话数/最近活跃/Tokens/费用来自原生 `projects.project_sessions` 项目节点；任务进度来自原生看板快照；文件数为主目录第一层不含隐藏项，未进入过主目录时显示“—” |
| UI-13 | 项目详情只做展示（2026-11-26 v4）：名称下固定显示项目简介（无简介时显示“暂无项目简介”）；成员并入读数行（“N 位成员”含负责人，点击进详情）；去掉项目页内的对话页签、停靠对话与文件编辑，页签只剩“文件 / 详情”；文件为只读目录树（逐级展开）+ 只读预览；“继续上次对话/开始对话”与“沉浸工作”进入项目工作区，编辑与对话都在那里；从会话详情带着对话打开项目时直接进入项目工作区；详情补充创建时间、最近活跃、对话与用量 | 已实现 | 类型检查只剩改前已有错误；受影响测试已改为在项目工作区验证对话与编辑，项目相关测试只剩改前已有的 3 项失败；未做浏览器核对（按用户要求） |
| UI-07 | 看板列名中文化，空列收窄，受阻列强调 | 已实现 | 真实看板可见；原始状态名仍在 title 与 aria-label |
| UI-08 | 首字圆形头像与在线点（名册式单行排布已于 2026-11-26 按用户要求撤回，恢复卡片） | 已实现 | 真实页面截图 |
| UI-10 | BOT 页分组与标签并存：标题栏保留“新建分组 / 新建 BOT”；标签及以上固定不滚；搜索栏右侧提供“分组 / 平铺”切换与刷新；标签筛选条保留多选“全部 + 各标签（同步 URL `?tag=...`）”与“编辑”（展开后显示标签编辑图标、“新建标签”和“完成”）；紧凑卡片名称与单行标签置于头像右侧，溢出悬停浮层显示完整标签；BOT 名片弹窗内展示标签并支持快捷增删（已有标签一键添加/新建/移除） | 已实现（2026-11-26；2026-11-27 改存 profile.yaml；2026-12-06 调整编辑入口与 URL 同步；2026-12-30 接入官方分组并重做紧凑卡片与吸顶布局） | 2026-12-30 通过 `npm run typecheck`、`BotCard` / `BotsView` / `bot-departments`（37 项通过）与 `npm run build`；真实浏览器布局、吸顶滚动与拖拽待实测。分组存 `ui_meta['hermes-bots']`，标签存 `ui_meta['daydayos'].tags`，两者严格隔离 |
| UI-09 | 文件列表默认折叠 `.` 开头隐藏项，可展开；搜索时不折叠 | 已实现 | 单元测试未新增；真实目录截图待补 |

## 2026-12-16 文档存储与管理层（第一层）

规则与取舍见[设计与状态](proposals/document-storage-layer.md)，实现结构见[架构](ARCHITECTURE.md#文档存储与管理层2026-12-16)，结果与未验证项见[实现结果](qa/customer-acceptance/document-storage-layer-results.md)。状态栏的“AUTO 通过”指 `npm run test:plugin`、`npm test`、`npm run typecheck`、`npm run build` 在 2026-12-16 通过；**所有行的 LIVE（真实 Hermes）、BROWSER、AT 均未执行**。

| ID | 功能 | 状态 | 说明与证据 |
| --- | --- | --- | --- |
| DOC-01 | 每篇 `.md` 的 `_id`：发现没有就补，只改一行并保留换行与 BOM；标准文件（README、CHANGELOG、LICENSE、CONTRIBUTING、CODE_OF_CONDUCT、SECURITY、AGENTS、CLAUDE、GEMINI、SKILL）、隐藏目录、`node_modules`、`dist`/`build`/`plugin-dist`（2026-12-22 新增）等不补；项目根 `_config.yaml` 的 `排除` 可追加；文件刚被写入时等 1.5 秒并核对修改时间与内容 | 已实现，AUTO、LIVE、BROWSER 通过（隔离 QA 项目，见[验收结果](qa/customer-acceptance/document-storage-layer-results.md#五真实-hermes-与浏览器验收2026-12-16)）；2026-12-22 `plugin-dist` 排除与插件构建剥离 `_id` 为 AUTO（需重装插件并重启 Hermes 以在运行中生效） | `test_doc_store.py`（Stamping、IdsAndFrontMatter）；`plugin-build.test.mjs`（`scripts/plugin.mjs` 构建时剥离 `skills/` 下 `.md` 的 `_id` 并跳过 doc_store 缓存）；编辑器属性卡片隐藏 `_` 开头的属性，只有 `_id` 时整块隐藏（`markdown-syntax.test.ts`） |
| DOC-02 | 文档与同名文件夹成对：改名或移动任何一边，另一边自动跟随；两边都改过、目标被占用、孤立文件夹只报告不动 | 已实现，AUTO、LIVE、BROWSER 通过（隔离 QA 项目，见[验收结果](qa/customer-acceptance/document-storage-layer-results.md#五真实-hermes-与浏览器验收2026-12-16)） | `test_doc_store.py`（Pairs）；对账最慢约 3 秒发现（实测终端改名约 1 秒后文件夹跟随），应用内移动/改名即时成对；应用内移动/改名对话框未在真实环境走过 |
| DOC-03 | 应用内移动/改名走成对：预览显示同名文件夹一起移动，只重写需要改的引用，并随之更新打开文件的路径 | 已实现，AUTO 通过 | `test_doc_store.py`（MovesAndPairs）、`test_doc_api.py`、`file-move.test.tsx`；取代旧的逐文件扫描式重写 |
| DOC-04 | 带编号的引用 `[标题](路径 "id:编号")`：状态为正常/路径过期/未验证/有歧义/断开；路径→编号→标题依次查找；反向链接来自索引 | 已实现，AUTO 通过 | `test_doc_store.py`（Links）；反向链接与本文链接状态在编辑器“引用”面板里查看（DOC-16）；正文里**没有**链接状态标记 |
| DOC-05 | 编辑器里 `@` 引用 Markdown 文档：先写普通链接，再异步补上 `"id:编号"`（目标无编号时服务端当场补；链接被改动则放弃） | 已实现，AUTO、LIVE、BROWSER 通过（隔离 QA 项目，见[验收结果](qa/customer-acceptance/document-storage-layer-results.md#五真实-hermes-与浏览器验收2026-12-16)） | `doc-store.test.tsx`、`test_doc_api.py`；文件视图（无项目）与非 Markdown 文件保持普通链接 |
| DOC-06 | 点开路径失效的链接：先按链接里的编号在项目内找，找到才提示“打开并更新链接”，找不到再按文件名猜 | 已实现，AUTO 通过 | `doc-store.test.tsx`；只处理“文件不存在”，路径还在但已换成别的文档的情况不检查 |
| DOC-07 | 过期链接路径的批量更新、给普通链接补编号（需用户确认才改文档内容） | 部分实现，AUTO、LIVE、BROWSER 通过（隔离 QA 项目，见[验收结果](qa/customer-acceptance/document-storage-layer-results.md#五真实-hermes-与浏览器验收2026-12-16)） | 整理对话框的“更新这些链接”、引用面板的“更新本文里 N 个过期路径”（只改本文，点按钮才改）；补编号（seal）只有命令行与接口；不支持 Obsidian `[[…]]` / `![[…]]` 语法 |
| DOC-08 | 整体复制：文档连同同名文件夹，换新编号并改内部链接，保留外部链接 | 已实现，AUTO、LIVE、BROWSER 通过（隔离 QA 项目，见[验收结果](qa/customer-acceptance/document-storage-layer-results.md#五真实-hermes-与浏览器验收2026-12-16)） | 接口 `docs/copy`、命令行 `copy`；界面入口是文件树菜单“复制（含子文档）…”（DOC-15） |
| DOC-09 | 外部复制（Finder）产生的重复编号：项目里有事项时左下角提示数量，打开“文档整理”逐项处理；默认保留原件、给新出现的重建编号并补齐子文档文件夹，分不出原件时让用户选 | 已实现，AUTO、LIVE、BROWSER 通过（隔离 QA 项目，见[验收结果](qa/customer-acceptance/document-storage-layer-results.md#五真实-hermes-与浏览器验收2026-12-16)） | `doc-store.test.tsx`、`test_doc_store.py`（Copies）；用终端复制模拟；Finder 本身未试 |
| DOC-10 | 三类独立对账（纯 HTTP、无 Python 定时器）：打开项目期间由客户端各自按节奏触发（`index` 每 60s、`trash` 每 5m、`dbase` 每 10m），后端单飞幂等、无变化不写盘；仅运行期间每 1.5s 查状态；`docs/watch` 保留兼容入口（单次触发 `index`）；插件缺失或过旧时静默 | 已实现（2026-12-23 重构），AUTO 通过；待重装插件并重启 Hermes 后做 LIVE/BROWSER 验收（旧版后台 3 秒轮询验收记录保留作历史） | `test_doc_store.py`（`Watching`）、`test_doc_api.py`（独立对账/单飞/零脏写）、`doc-store.test.tsx`、`App.file-reference.test.tsx` |
| DOC-11 | 文件夹内容顺序与排序偏好（`_config.yaml` 的 `顺序`、`混排`、`排序`，文档按编号、其他文件按名字，改名不丢位置）；回收站连同子文档移动，被引用时先确认；自动改动日志 | 已实现，AUTO、LIVE、BROWSER 通过（隔离 QA 项目，见[验收结果](qa/customer-acceptance/document-storage-layer-results.md#五真实-hermes-与浏览器验收2026-12-16)）；2026-12-20 新增 `混排`/`排序` 与文件夹修改时间仅 AUTO（待重装插件并重启 Hermes） | 接口与命令行可用；界面：文件树按顺序/排序方式显示、上移/下移与拖放（DOC-13/14）、回收站入口（DOC-15）、自动改动只读查看（DOC-16）；日志不能在界面里回退 |
| DOC-12 | 命令行 `python3 -m doc_store`（查找、反向链接、引用、移动、复制、重复处理、链接修复、排序、日志、回收站） | 已实现，AUTO 与手动冒烟通过 | [使用说明](../../tools/guides/development-and-contracts.md#文档存储命令行)；没有 MCP/工具注册 |
| DOC-13 | 项目文件树按文件夹顺序与排序偏好显示：默认自动展开并滚动定位到当前打开的文档；目录树顶部不放排序/新建按钮；在空白处右键弹出根目录菜单，与各文件夹菜单保持一致，提供新建、混排开关（带“已启用/未启用”状态文字、滑块开关与 `Shuffle`/`Folders` 图标区分）、“排序方式”二级菜单（名称 A→Z/Z→A、修改时间最新/最早、文件类型、自定义；各选项有独立图标）与复制路径/名称；同名子文件夹并入文档本身（文档行前出现单独的展开按钮，图标改用与文件夹一致的样式并带右下角类型角标，如 `md`、`db`，展开看子文档与附件；半展开的 `.dbase` 下直接打开的带同名子目录文档同样异步补齐轻量元数据并保留混合文档行渲染；有已打开子项的 `.dbase` 在「当前浏览的展开（45° 箭头）→ 完全展开（向下箭头）→ 完全关闭（向右箭头）」三种状态间循环，无已打开子项时正常在关闭与完全展开间切换）；目录树底部提供“设置”按钮，点击弹出“目录设置”模态框，内含“文档下挂同名文件夹”（默认开启）、“显示隐藏文件”（默认关闭，普通 `.` 开头非系统项）和“显示系统配置文件”（默认关闭，控制 `.trash`、`.daydayos`、`_config.yaml`、`.files.jsonl`、`.files.index.jsonl`、`.trash.jsonl`、`.trash.index.jsonl`、`.index.jsonl`、`*_order.jsonl`）三个本机 `localStorage` 记忆开关，对顶层与展开的子目录同时生效；项目树不再显示底部“显示/收起 N 个隐藏项”按钮（非项目目录保留）；插件自己的 `_config.yaml` 不显示；菜单“添加子文档”先建同名文件夹、展开它、再在里面新建文档（仅 Markdown 文件、且有新建入口时出现） | 已实现，AUTO、LIVE、BROWSER 通过（隔离 QA 项目，见[验收结果](qa/customer-acceptance/document-storage-layer-results.md#五真实-hermes-与浏览器验收2026-12-16)）；底部开关（2026-12-18）及自动定位、混排开关与排序二级菜单（2026-12-20）已补充单元测试，尚未做浏览器实测且需重装插件并重启 Hermes | `doc-tree.test.tsx`、`FileTree.test.tsx`；只在有项目编号的文件树里生效，目录视图与其他文件树照 Hermes 的列表原样显示；插件缺失或过旧时静默回到原列表，保存排序遇旧插件 HTTP 422 时在树顶部置顶提示升级；只有插件确认“成对”才折叠，普通的同名文件夹照常显示；已有的同名文件夹由后台自动认领（DOC-17） |
| DOC-14 | 手动调整顺序：菜单“上移/下移”（键盘可用，首尾项置灰）；同级拖动支持文件与文件夹混排排序：文件夹行与带同名子目录的混合文档行上/下 30% 为排序（横线+圆点指示），中部 40% 为移入该文件夹/同名子目录（虚线框+“移入”徽标并触发悬停展开，禁止拖入自身或自身同名子目录内）；普通文件行上/下 50% 均为排序；混合文档行菜单的新建文档/文件夹/数据库也落在其同名子目录（普通文件仍在父目录）；手动调整后自动切换为“自定义”，跨类型边界自动开启“混排” | 已实现，AUTO、LIVE、BROWSER 通过（隔离 QA 项目，见[验收结果](qa/customer-acceptance/document-storage-layer-results.md#五真实-hermes-与浏览器验收2026-12-16)）；2026-12-20 拖动热区、视觉反馈与自动开启混排/自定义及 2026-12-25 混合文档行拖入/新建修正已补充单元测试，浏览器未验收 | `doc-tree.test.tsx`；保存的是该文件夹完整顺序（文档用编号、其他用文件名，改名不丢位置）；保存后重读目录；保存失败在目录顶部置顶显示原因；旧版单测真实指针拖放已在 Chromium 里验证，新版热区与混合文档行修正待浏览器实测 |
| DOC-15 | 菜单“复制（含子文档）…”：默认副本名“<名字> 副本.<扩展名>”，名字含斜杠或与原名相同时不可提交，服务端拒绝（如重名）时原样显示原因；菜单“移入回收站…”：被其他文档引用时先列出引用者，确认后才执行；删除带子文件夹的文档时仅提示会连同关联子文件夹一同移除；删除绑定的同名子文件夹时弹窗内可选“仅移除子文件夹”或“连同文档一起”；回收的文件移入所在目录的 `.trash` 子目录并在该 `.trash/` 下写 `.trash.jsonl`（记录文档 `docId` 与绑定文件夹 `ownerId`），同时在项目根目录维护 `.trash.index.jsonl`（打开项目时同步，打开回收站时通过 `.trash.index.jsonl` 合并所有 `.trash.jsonl` 而无需全盘扫描；成对删除的绑定文档与同名文件夹合并展示并一起恢复/彻底删除）。**编辑器回收站提示与操作（2026-12-23）**：已打开文件变为缺失时，自动通过 `docs/trash/find`（旧插件回退 `docs/trash/list`）查找该文件；命中后显示红色横幅提示已被移动到回收站，提供 **恢复** 与 **永久删除** 按钮，永久删除前弹出默认聚焦“取消”的二次确认框并明确提示不可恢复 | 已实现，AUTO、LIVE、BROWSER 通过（隔离 QA 项目，见[验收结果](qa/customer-acceptance/document-storage-layer-results.md#五真实-hermes-与浏览器验收2026-12-16)）；“仅移除子文件夹”选项、两级回收站索引与成对恢复/彻底删除（2026-12-18）及编辑器回收站横幅/二次确认（2026-12-23，需重装插件并重启 Hermes）已完成 AUTO 回归，未做浏览器实测 | `doc-tree.test.tsx`、`live-file-trash.test.tsx`、`test_doc_store.py`、`test_doc_api.py`；位置即原路径真源（即使父目录改名或索引被删也可重建恢复）；原位置重名时拒绝覆盖；完成后目录与文件树重读 |
| DOC-16 | 编辑器工具栏“引用”（项目里的 Markdown）：被哪些文档引用（点击打开）、本文每个链接现在指向哪里与状态、只更新本文的过期路径、与本文有关的最近自动改动；整理对话框里“最近的自动改动”只读列出最近 10 条 | 已实现，AUTO、LIVE、BROWSER 通过（隔离 QA 项目，见[验收结果](qa/customer-acceptance/document-storage-layer-results.md#五真实-hermes-与浏览器验收2026-12-16)） | `doc-tree.test.tsx`、`doc-store.test.tsx`、`test_doc_store.py`（出链状态）、`test_doc_api.py`；自动改动**只能查看，不能在界面里回退**；与本文有关的记录取最近 200 条里的匹配项，更早的看不到；真实环境只看到“被 0 篇引用”的情形，非空反向链接未看 |
| DOC-17 | 自动认领同名文件夹（用户 2026-12-16）：没人说过归属的同名文件夹由后台自动认领：同一目录里有且只有一篇同名文档、该文档已有编号且编号没有重复、它还没有别的配对文件夹时，往文件夹的 `_config.yaml` 写入 `属于`（保留原有内容与注释）；`属于: ""` 表示不认领；认领后文件树自动重读 | 已实现，AUTO、LIVE、BROWSER 通过（隔离 QA 项目，见[验收结果](qa/customer-acceptance/document-storage-layer-results.md#六自动认领同名文件夹2026-12-16)） | `test_doc_store.py`（Pairs）、`doc-store.test.tsx`；代码目录同样会被认领（靠 `属于: ""` 排除）；两篇同名文档、重复编号、只读或截断扫描不认领；没有界面上的“解除”按钮 |
| DOC-19 | 后台文件索引底座（独立进程、OS 文件锁、`logs.sqlite` 状态与防膨胀记录、项目编号防并发、移除 10 万文件硬上限、`reconcile_dbase` 共用 `tree.lock`、接口发事件不阻塞） | 已实现（2026-12-25），AUTO 通过（插件全量 182/182 通过，前端构建与定向测试通过）；待重装插件并重启 Hermes 后做 LIVE/BROWSER 验收 | `test_tasks.py`（25 项含真实进程强杀续跑、并发启动）、`test_doc_store.py`（`Watching`/`Journal`/`CommandLine`）、`test_doc_api.py` |
| DOC-20 | 分片 v4 SHA-256 指纹、本机 `index.sqlite`（合并原 `refs.sqlite` + FTS5 中文/Office 全文索引）、`typeCounts` 分类统计与 `category` 筛选、属性媒体只读引用、统一敏感名单、`@` 满 2 字搜正文、标题加权与正文综合排序（内置精简纯 Python `jieba` 分层分词召回、单字中文 token 参与标题/路径多词匹配、平滑 BM25 加分避免平分饱和、去中文子序列伪命中、摘要剥离 frontmatter）、静默单行索引状态栏（悬停明细浮窗）、沉浸工作区紧凑项目头（BOT 小行/文件总数/类型悬停浮窗）与 Notion 风格双栏 `DocSearchDialog`（平铺类型胶囊换行防裁切、单清除按钮、分组最近打开、右侧实时预览、点击/`Shift`/`Alt` 新开标签页） | 已实现（2026-12-25，2026-12-30 内置 `jieba` 与排序修复），AUTO 通过；待安装部署与实机界面验收 | `test_refs_and_dbase_moves.py`、`test_references_api.py`、`test_doc_api.py`、`test_file_access_and_ranking.py`、`doc-store.test.tsx`（26/26）、`App.file-reference.test.tsx`、`FileTree.test.tsx`；`jieba==0.42.1` 已精简内置于 `doc_store/_vendor/jieba/`（6.1 MB，首次切换到 `jieba` 后后台自动重建 FTS 索引）；`pypdf`/`fitz` 为可选依赖 |
| DOC-21 | 多模态语义检索（`vectors.sqlite` + `sqlite-vec` int8 768 维余弦 + EmbeddingGemma 2 端侧模型 + 常驻 `vector_daemon` 本地 Unix Socket + `doc_store vector` CLI + `/docs/vector/*` & `/docs/settings/*` API）：简介卡与 600 字正文（90 字/15% 同节重叠）、图片、PDF 逐页（默认不限页数）、音视频 30 秒/60 秒切片；双齿轮设置弹窗（新建项目初始化 `.daydayos/config.yaml` 时默认写入 `index`/`vector` 配置：`vector.autoRun: true`，默认不勾选 `video`，大音频按 `vector.maxAudioMB: 50` 跳过、非 PDF 大文档向量化内置 10 MB 上限，PDF 默认不限页数；文件索引不设单文档 MB 用户开关，内置全局排除清单自动生效并在弹窗内只读展示；本机个性化存 `~/.daydayos/db/<id>/settings.json`）；双任务黄色进度状态栏（`语义检索建立中 xxx/xxxx`，两者都完成才亮绿灯）；按 `index.sqlite` `(db_id, change_seq)` 水位线增量同步、指纹去重、7 天回收、`failures` 上限与重试、`logs.sqlite` `vector_log`；与精准搜索分栏展示，含 `文本检索`/`语义检索` 来源徽标、`综合/文本搜索/语义搜索` 检索类型下拉框、文本/语义命中高亮与长文居中自动滚动、相似度、时间段、页码徽标及 `#t=` 视频预览跳转 | 已实现（2026-12-25），AUTO 与真实 GPU EmbeddingGemma 2 端到端冒烟通过；待重启 Gateway 后实机验收 | `test_settings.py`、`test_vectors.py`（切片/去重/水位线/校验/7 天清理/失败重试/`vector_log` 升级）、`vector_daemon` 真实 GPU 端到端冒烟、`doc-store.test.tsx`；运行时固定查找 `~/.daydayos/models/embeddinggemma-2-lite/model.litertlm` 与 `~/.daydayos/venv/bin/python`（可通过 `DAYDAYOS_VECTOR_*` / `~/.daydayos/config.yaml` 覆盖；子进程经 `clean_env()` 隔离 Hermes Python 3.11 环境变量） |

## 2026-12-16 `.dbase` 数据库

格式与 Notion 对照见[设计](proposals/dbase.md)，结果与未验证项见[实现结果](qa/customer-acceptance/dbase-results.md)。2026-12-20 起放弃对 `.base` 文件的支持，仅支持 `.dbase`。

| ID | 功能 | 状态 | 说明与证据 |
| --- | --- | --- | --- |
| DB-01 | `.dbase` 新建（含文件树、新建文档与 `/` 子文档手输 `.dbase` 后缀均写入默认模板并创建同名文件夹绑定；支持在设置中配置 1 个主文件夹 + 多个其他关联文件夹并在修改后解除一一绑定；新建记录前自动确保目标主文件夹存在，写入失败透传后端原因）、打开、嵌入（2026-12-20 起不再支持 `.base` 文件；2026-12-23 修复嵌入占满正文宽度、高度上限 `min(560px, 70vh)` 内部滚动及 `ResizeObserver` 触发 CodeMirror 重测） | 已实现（2026-12-23 修复 `.dbase` 嵌入窄缝、内部滚动与重测） | 新建有浏览器实测；嵌入布局与重测已补单测（`markdown-live-wiki.test.ts`），主要路径 BROWSER 通过，未验部分见[浏览器验收](qa/customer-acceptance/embed-calendar-20261223.md)；多文件夹数据源、解绑、子文档 `.dbase` 创建、主文件夹自动建目录与 HTTP 400 原因透传、`.base` 移除已补充单元测试 |
| DB-02 | 公式（Notion 语法）、创建与最后编辑时间 | 已实现 | 公式实测；时间字段只有测试 |
| DB-03 | 数字与日期显示格式、记录图标与封面、属性显隐、按钮多步动作；记录弹窗标准属性/额外属性分区、一键加入标准属性、从文档已有属性新建字段；字段编辑拆分「显示名称（仅改此库）」与「批量改文档属性名称（仅改当前筛选记录并同步当前库）」 | 已实现（2026-12-20 属性分区、属性发现与筛选范围批量改键名已补单测） | 图标实测，其余只有测试或类型检查，浏览器未验收 |
| DB-04 | 相对日期筛选与条件标签 | 已实现 | 浏览器实测 |
| DB-05 | 手动排序（每视图独立）；无排序时按文件夹顺序 | 已实现 | 键盘排序实测；鼠标拖动与文件夹顺序只有测试 |
| DB-06 | 日期分组、组顺序与隐藏、分组汇总、新增汇总方式 | 已实现 | 列合计实测，其余只有测试 |
| DB-07 | 动态视图、图表类型与堆叠、日历周视图（2026-12-23 新增日历按 `colorRules` → `colorBy` → 首个 `select`/`status` 选项固定配色、“设置 → 颜色按”、周历完整换行与按开始时间排序+时间前缀、月历两行省略与自适应行高）、时间线刻度、视图预览（图片/视频/不支持扩展名提示）、字段类型统一图标、全屏查看、工具栏/表头吸顶、列宽拖动持久化与表头渐变遮罩、单元格默认 2 行与按列行数限制 | 已实现（2026-12-23 增强日历配色、换行与周历时间排序） | 动态视图与公式合计柱图实测；2026-12-22 新增附件预览、字段图标、全屏、吸顶、列宽与行数限制已补单测，待浏览器验收；2026-12-23 日历配色/设置/换行/时间排序已补单测（`calendar-view.test.tsx`），主要路径 BROWSER 通过，未验部分见[浏览器验收](qa/customer-acceptance/embed-calendar-20261223.md) |
| DB-13 | 筛选里“在文件夹/不在文件夹”及 `file.folder` 比较，路径可从下拉选择（列出项目内全部文件夹）或手输 | 已实现（2026-12-18） | 选项推导与适用条件有单元测试；未做浏览器验收；未处理 `file.folder == this.file.folder` 这类表达式行（仍按文本编辑） |
| DB-08 | 撤销/重做属性修改 | 已实现 | 撤销实测 |
| DB-09 | 锁定、数据库图标与说明 | 已实现 | 锁定实测 |
| DB-10 | CSV 导出与导入 | 已实现 | 浏览器实测（导出内容在页面内核对） |
| DB-11 | 自动化（新建记录/属性变化时写属性） | 已实现 | 属性变化触发实测 |
| DB-12 | 关联写成 `[显示内容](路径 "id:编号")`，改名移动后仍能找到（`.dbase` 写入，两种都能读）；2026-12-23 直接打开 `.md` 笔记及记录弹窗额外属性里的关联链接也仅显示名称、点击打开并支持按编号找回与无损逐项移除 | 已实现（2026-12-23 补齐直接打开笔记属性区的关联渲染与安全编辑） | 见[实现结果](qa/customer-acceptance/dbase-results.md#七关联改为链接写法)；属性区关联渲染/移除/编号找回已补单测（`markdown-properties.test.tsx`），主要路径 BROWSER 通过，未验部分见[浏览器验收](qa/customer-acceptance/embed-calendar-20261223.md) |
| DB-14 | `.config.yaml` 文件夹隐藏配置与必有伴生目录 `.<stem>_dbase_config/`（含 `meta.json`、视图排序 `*_order.jsonl`、独立模板文件 `templates/<名称>.md` 及 `templates.json` 重复计划）；缺失补齐、外部移走找回、同目录约束、Notion 式新建/编辑模板弹窗、文档直接复制存为模板、旧 `_config.yaml`/`*_order.jsonl`/`schema.templates` 自动迁移 | 已实现（2026-12-21） | STATIC（`typecheck` PASS）、BUILD（`vite build` PASS）、AUTO（`test:plugin` 104/104；定向 vitest 7/7 共 112/112；全量 vitest 122 passed / 1 skipped / 1 个无关既有失败 `BotProfileManagement.test.tsx:230`，1488 passed / 14 skipped）；BROWSER / LIVE 待验收（插件 0.4.0 需重装重启 Hermes） |

## 当前未提供的入口

| 功能 | 状态与范围 |
| --- | --- |
| BOT删除与克隆 | 暂不提供；创建、显示名/简介/默认模型设置已接入。删除涉及资料和历史，不宣称完整原生BOT CRUD |
| 全量Desktop slash语义、全局模型设置与裸@BOT调度 | 未完整实现；当前只提供已接入命令、真实技能、会话/新草稿模型选择和文件/目录引用。复杂参数/reset明确拒绝，不假报成功 |
| 空分组与分组排序同步 | 不提供独立空组目录或排序。现有分组操作写原生成员归属；Desktop空组/排序属于其本地插件存储 |
| 技能市场安装/卸载、原始密钥文件编辑 | 未提供；当前管理已安装技能，不展示config.yaml/.env原文 |
| 定时任务完整高级配置 | 已有基本任务、脚本、发送目标、时区与补跑策略；模型/provider、skills选择、repeat等高级字段不提供独立编辑入口，已有未改字段保留 |
| 解散群聊、编辑群成员 | 尚无入口；新建群聊已接原生接口，已有群继续共享原生数据 |
| 项目创建/删除/更换owner | 未实现；当前查看原生项目，扩展member关系 |
| 看板创建、绑定编辑、任务增删改/拖动 | 未实现；当前查看原生看板和任务 |
| 项目成员自动调度、权限控制 | 未实现；member为参与关系，不是调度/授权系统 |
| Desktop安装包和正式生产部署 | 未实现；当前提供Vite Web应用与本地构建预览 |
| 文档存储层里正文内的链接状态标记、编辑页内单独的“子文档区”（子文档现在在文件树的文档行下展开）、自动改动的界面回退 | 未实现 |
| 数据库的表单视图、分享与权限、多人协作、提醒推送、外部同步、AI 填写、地图视图 | 不做，原因见[对照](proposals/dbase.md#做不到或不做) |

以上是仍保留的能力缺口，不代表用户撤销过往需求，也不自动推导本轮必须实现所有 CRUD；按最新要求与优先级安排，在对外介绍中不得声称已有。

## 真实验收路径与证据要求

以下列出持续验收的路径和成功证据要求，不表示每条路径的全部组合均在本次重新执行。当前关闭依据、继承的历史证据和未覆盖边界以[最终门槛](qa/customer-acceptance/final-gates.md)为准。

| 路径 | 成功证据 |
| --- | --- |
| BOT→资料→去聊天→选历史→发送/停止 | 正确profile/session；清单常驻；刷新后历史真实存在 |
| BOT→文件/工作空间/技能→修改→保存→重读 | 写回当前BOT、未改配置和凭据不受影响；失败/冲突保留草稿，切tab/返回有保护 |
| 快速访问→单聊或群聊→主导航对话 | 从项目或其他页面点快速访问条目，均先直接看到所选聊天的消息与输入框，再回到完整清单与筛选 |
| 会话清单→加载更多→筛选/搜索→切换历史 | 加载不阻塞聊天，去重且不串BOT；不把已加载记录的搜索称为全部历史搜索 |
| BOT→定时任务→独立测试任务 | 原生创建/修改/计划开关与运行停止一致；结果不明不重复创建；运行记录属于正确profile |
| BOT→连接管理→原生测试连接/授权 | MCP与账号范围清晰、既有敏感值不回显、不覆盖；真实OAuth和共享账号变化需单独验收 |
| 首页选BOT和项目→发送 | 原生session已创建，cwd对应所选上下文 |
| 原生群聊双端发送 | Lite与官方端共用owner/room，双向可见，长日志仍完整 |
| 群模式新增→选owner/成员→创建→刷新 | 原生room存在且使用同owner/ID；未知结果不换ID重复创建，同账号重连后可明确确认旧请求 |
| 普通会话→右侧文件→保存→刷新/切会话 | cwd/文件owner正确，真实写盘，URL恢复文件；换会话或折叠不暗改工作目录、不丢dirty |
| 项目→成员→BOT资料→参与项目 | owner唯一、成员查询一致、同名/同ID跨owner不串 |
| 项目→原地切会话→新建→进入/退出沉浸 | 项目/文件保持；新会话cwd为项目主目录；历史及发送属于正确profile |
| 全局对话→关联项目→沉浸→返回项目 | 全程保持当前对话的 profile 和持久化 ID，即使项目上次打开的是另一段对话 |
| 项目→关联看板 | 对应原生唯一绑定，独立看板不伪造项目关系 |
| 文件读取→编辑→保存→重读 | 专用完整文本保存一致，失败留稿，截断不写，外部更新拒绝覆盖 |
| 未保存文件→切页/返回/退出 | 取消时URL/文件/草稿不变，确认放弃才离开 |
| 普通文件目录→沉浸→聊天→退出 | 无需project，固定cwd正确，保留目录/文件/会话，刷新可恢复 |
| 目录树、沉浸模式与窄窗口 | 展开/收起真实子目录不关闭文件或丢草稿；目录/文件/聊天可达，键盘、缩放及操作实际通过 |

## 持续工作与阅读增量

| ID | 功能 | 实现状态 | 当前证据 / 待验证 |
| --- | --- | --- | --- |
| FILE-08 | Markdown阅读/源码切换与源码编辑 | 已接线 | 阅读默认文章排版，代码/表格局部滚动；普通/沉浸共用同文件阅读模式、各阅读态滚动位置及编辑状态；不自动加载图片或执行原始HTML。本轮F07状态见[验收](qa/customer-acceptance/continue-work-20261118.md) |
| FILE-09 | 普通项目文件与文件夹混合列表、按名称/类型排序 | 已接线 | 当前目录共用一个列表；默认名称自然排序，同名时文件在文件夹前，路径稳定兜底；类型排序只在展示层分类。搜索与排序控件在窄容器换行保留。实现与边界见[本轮记录](qa/customer-acceptance/quick-access-and-project-files-20261121.md)；等待后续统一回归。 |
| FILE-10 | 沉浸工作区实时编辑与外部修改同步 | 已接线；AUTO 通过，浏览器与真实 Hermes 写盘待验 | 项目与普通目录沉浸工作区中，文本文件用 CodeMirror 6 直接编辑（与官方 Desktop 同库同版本），停止输入 0.8 秒或连续输入每 5 秒自动写回，⌘S/失焦/切文件/离开立即写；写前重读磁盘。2026-12-22 调整文件头：移除空闲态“实时保存已开启”提示；沉浸工作区中项目内文件从项目根目录名开始显示、悬停展示完整路径，非项目文件默认显示完整路径（2026-12-24 经 `FileDisplayRootsContext` 统一透传至引用文件弹窗 `FilePeek`、嵌入 `.dbase` 弹窗及项目详情文件预览）；在“加入对话”右侧新增 `⋯` 更多文件操作菜单（2026-12-24 统一“加入对话”为相对当前会话 `cwd` 的 `@file:` 引用，与输入框 `@` 补全渲染一致；菜单含复制路径、复制相对路径、复制文件名、打开方式含系统默认应用/选择应用/下载文件、打开所在文件夹，以及项目内重命名与移动到…；本机打开/定位经 Electron IPC `desktop:reveal-in-folder` / `desktop:open-path` / `desktop:open-with` 实现，仅 Desktop 连接本机 Hermes 时可用）。外部修改靠定时读（可见 2 秒、后台 15 秒）、窗口切回、对话中工具执行完立即读：本地未改则载入，改的不是同一处则三方合并（node-diff3），改到同一处则暂停自动保存并在编辑器内逐块选“保留我的/用外部的”。删除/移动、写入失败（断网自动重试、4xx 手动重试）、回执未知先核对不重发。CRLF/BOM 原样保留；截断时提示无法预览，二进制或解码有损的内容不能按文本写入。所有端均通过 Hermes 保存普通文本，上限 8 MiB。详见 FILE-38、FILE-39。项目详情仍只读；文件页与 BOT 页自 FILE-22 起使用同一实时编辑。见[本轮记录](qa/customer-acceptance/live-file-editing-20261127.md) |
| FILE-11 | 沉浸工作区 Markdown 实时预览（所见即所得） | 已接线；STATIC/AUTO 通过，浏览器待用户查看 | 沉浸工作区 Markdown 默认“编辑”：同一 CodeMirror 文档按语法树显示排版（标题、强调、行内代码、标准 Markdown 超链接/图片与 `![名称](路径.dbase)` 嵌入、引用、列表圆点、任务复选框、分隔线、代码块、可直接编辑的表格），**2026-12-22 明确不支持 Obsidian `[[...]]` / `![[...]]` 语法**（按纯文本保留，已移除 `wikiSyntax`、`remark-wiki-link` 与 `doc_store` 双链索引/重写）；2026-11-28 起光标经过也不露出标记；退格取消行首格式，⌘B/⌘I/⌘K 与选中浮动工具条改格式和链接，表格在格子里编辑，行列手柄拖动排序与菜单操作、末尾加号、框选多格（2026-11-29，浏览器未验收）（2026-11-28 改动见[11-29 记录](qa/customer-acceptance/markdown-editor-links-20261129.md)，浏览器未验收）；写回磁盘的文本不变。链接与对话引用同款外观（2026-11-29；2026-12-23 补齐表格单元格未聚焦时的引用渲染：支持 `<...>`、`id:...` 标题与括号路径解析、复用 `createRefIcon` 图标与 `.ref` 样式、接通编辑态文件引用单击/Alt+单击及只读/⌘/Ctrl+单击打开与文内锚点跳转；未聚焦单元格暂未接悬停预览，仅 STATIC/AUTO 通过，浏览器待验收）；同日补齐单元格编辑态 `@` 引用文件（含异步补编号）与单行 `/` 命令（浮层挂 `document.body`、`z-index: 1080` 防表格滚动裁切与全屏遮挡；过滤 `提示框`/`代码块`/`表格`/`分隔线` 及依赖外层编辑器位置的 `插入图片`/`插入附件`/`子文档`；补全菜单激活时由菜单消费方向键/`Tab`/`Escape`；STATIC/AUTO 通过，浏览器待验收）。可切“阅读 / 源码”；复选框点击改 `[ ]`/`[x]` 并自动保存；单击链接打开网页或工作区文件、悬停预览；front matter 渲染为属性卡片（编辑态可切回源码）、HTML 块按源码；冲突时强制源码。历史双链记录留档于[2026-11-27 补充](qa/customer-acceptance/markdown-live-wikilinks-20261127.md)（已于 2026-12-22 废止）；2026-12-02 解析取舍：只有 `#` 算标题，段落下方单独一行 `-` / `===` 不再把上一段变成标题；行首缩进不再变成代码块，Tab 两次只缩进；文首 `---` 需像 YAML 才按 front matter 处理；聊天与阅读同一取舍。见[本轮记录](qa/customer-acceptance/markdown-accidental-structure-20261202.md) |
| FILE-12 | 编辑器 `@` 引用文件、链接修复、本地图片、链接显示文字编辑 | 已接线；STATIC/AUTO 通过，浏览器未验收 | Markdown 编辑器输入 `@` 按名称选工作目录内文件（只打 `@` 时列出当前层的文件和文件夹，可逐级进入；输入文字即跨子目录搜索），插入相对路径的标准链接，默认显示完整文件名含后缀，路径使用原始中文不 URL 转码（含空格/括号用 `<...>` 包裹）（2026-12-20，含 `@`、`/sub-page`、资源上传、插件与 `docs/link`；图片文件也按普通链接）；悬停普通 Markdown 链接（含 `[xxx](xxx "id:xxx")`）可点“编辑”或按 ⌘K 打开浮层同时编辑显示文字与地址，显示文字留空时本地文件引用自动显示解码后的完整文件名含后缀，保存时规范化本地编码路径并保留文档编号与其他链接标题，支持取消链接；改名/移动/修复链接时若显示文字与旧文件名一致自动同步（自定义文字保留），CLI `fix-links --decode` 可批量还原存量编码路径（2026-12-20）；打开失效链接时按同名文件给出候选，确认后改当前文档；工作目录内图片在阅读和实时预览直接显示，网络图片不自动加载。见[记录](qa/customer-acceptance/markdown-editor-links-20261129.md) |
| FILE-13 | 项目内重命名/移动并更新链接 | 已接线；需安装启用插件；STATIC/AUTO/CONTRACT 通过，浏览器未验收 | 项目文件树的文件和文件夹可经菜单重命名、移动，或拖到文件夹；先预览将改写的链接，再确认执行；插件按原生项目记录限定范围，不覆盖已有目标、不动凭据文件和符号链接；部分失败逐项列出。见[记录](qa/customer-acceptance/markdown-editor-links-20261129.md) |
| FILE-14 | 目录树横向滚动、自动定位、混排排序与行操作菜单 | 已接线；STATIC/AUTO 通过，浏览器未验收 | 深层展开时左右滚动；切换当前文档时自动展开祖先目录并滚动定位（不打断同路径手动收起）；空白处右键菜单与各文件夹菜单一致，提供新建、“文件夹和文件混排”开关（显式已启用/未启用与图标区分）、“排序方式”二级菜单（名称、修改时间、类型、自定义）与复制路径/名称；行内不再显示类型和大小文字；悬停高亮并出现“更多操作”，右键弹出同一菜单；项目树拖动区分上下 30% 排序（横线+圆点）与文件夹中部 40% 移入（虚线框+“移入”徽标）。见[记录](qa/customer-acceptance/markdown-editor-links-20261129.md) |
| FILE-15 | 沉浸工作区拖动调整栏宽 | 已接线；STATIC/AUTO 通过，浏览器未验收 | 目录栏和对话栏的分隔线可拖动或用方向键调整，双击恢复默认；宽度记在本机浏览器。见[记录](qa/customer-acceptance/markdown-editor-links-20261129.md) |
| FILE-16 | 实时预览渐进式全选与属性/正文统一分离 | 已接线；STATIC/AUTO 通过，浏览器未验收 | 所有 `.md`（含 `.dbase` 记录）在阅读/编辑态分离 frontmatter 与正文：`LiveFileSession` 上方为 Notion 风格无边框双栏属性区（`文档 ID` 与创建/修改/更新时间只读，其他 `_` 字段隐藏，普通属性可增删改与折叠），下方 `LiveCodeEditor` 仅载入正文，因此 ⌘A（macOS）/ Ctrl+A（Windows）依次选当前内容、整组、正文全文，永不选中属性；源码态和冲突态保留完整原文。`.dbase` 记录弹窗直接复用 `LiveFileSession` `embedded` 模式（无切换按钮，保持原只读/编辑状态）。见[记录](qa/customer-acceptance/markdown-editor-links-20261129.md) |
| FILE-17 | 编辑器斜杠命令 | 已接线；STATIC/AUTO 通过，浏览器未验收 | 输入 `/` 弹出：插入图片、插入附件（支持上传时）、子文档（`/sub-page`，项目内可用：创建同名子文件夹下的子文档、插入链接并打开）、正文、一至三级标题、无序/有序/待办列表、引用、代码块、表格、分隔线、引用文件、今天日期；支持中文、拼音和英文过滤；写入标准 Markdown。见[记录](qa/customer-acceptance/markdown-editor-links-20261129.md) |
| FILE-18 | 目录树按类型图标、悬停样式、文件夹内新建 | 已接线；STATIC 通过，浏览器未验收 | 文件按类型显示图标和颜色；悬停只加底色。沉浸工作区的文件夹行有 + 与菜单项：新建文档；项目内还可新建数据库。同名不覆盖 |
| FILE-19 | Notion 式数据库（`.base`） | 已接线；STATIC 通过，临时脚本与假数据浏览器核对，真实写盘未验收 | 表格、看板、画廊、列表、日历、甘特图；字段与选项在 `.base` 的 `schema` 里定义；单元格、记录侧栏（含正文编辑）、批量操作、拖拽改状态和日期、视图/字段/筛选/排序管理、汇总、人员与附件字段、记录模板、子项与依赖（顺延方式、避开周末）、图表视图、二级分组、冻结与条件着色、打开方式、编号/按钮字段、双向关联、记录备注、重复模板。与 Notion 的差距见模块内对照表。沉浸工作区可编辑，项目详情只读；非项目目录可用但不能改名删除；笔记可用 `![名称](路径.dbase)` 或 `![名称](路径.dbase#视图名)` 嵌入（2026-12-22 改为标准 Markdown 写法，不再支持 `![[...]]`；历史 `.base` 已于 2026-12-20 弃用）。需最新 daydayos 插件。见[模块说明](../src/features/bases/README.md) 2026-12-17：记录默认改为居中弹窗打开；点引用的文件（关联值、正文链接、反向引用）也先在弹窗里打开。仅做类型检查，未运行测试、未做浏览器验收。 2026-12-23：`.dbase` 视图页签支持拖动重排（写入顶层 `views_order: []`，优先保存稳定 `id` 并兼容手写 `name`，保留 `views` 原始定义顺序，复制/设为默认/删除/新增同步维护），视图页签与表头均改为右键弹出编辑菜单（不再支持再次左键点击选中视图或左键点击表头弹菜单），表头菜单新增“在左侧插入列”“在右侧插入列”（按目标列锚点写入 `view.order`）；AUTO / TYPECHECK / BUILD 通过，浏览器待验收。同日补齐画廊/看板卡片字段名（参考飞书多维表格）：默认显示字段名，`number`/`select`/`status`/`checkbox`/`date`/`datetime`/`created_time`/`updated_time`/`id`/`person` 及结果同类的公式默认左右同行排布（放不下自动折为上下左对齐），文字/多选/链接/关联/附件等默认上下结构；视图设置新增全局“显示字段名”开关及每列“卡片样式”（显示字段名、自动/左右同行/上下结构、允许换行/单行省略），分别存 `cardShowLabels` 与 `cardFieldOptions`；AUTO / TYPECHECK / BUILD 通过，浏览器待验收。同日将 `.dbase` 表格/卡片/记录面板等所有共用 `PropertyCell` 的 `text` 属性改为 Markdown 渲染（含文档引用图标与点击打开、任务框切换；`table.css` 的 `data-lines`/`data-nowrap` 与 `board.css` 的 `data-nowrap` 对含块级子 `div` 的 `.base-md-text` 改用 `max-height` 按行数截断，修复 `-webkit-line-clamp` 对多行 Markdown 失效的问题）及 CodeMirror 实时预览编辑（表格内挂到 `document.body` 的 `.base-inline-editor.is-overlay` 固定定位浮层、`z-index: 1070`，原触发节点保留 `visibility: hidden` 不撑大行高，按上下可用空间自动向下或向上悬浮并随窗口 `resize` 与外部滚动更新，最小宽 `280px`、最大高 `320px`；记录面板与卡片等非表格场景保持流内原地展开；不随失焦、点浮层内边距/滚动条、点表格滚动条、切窗口或编辑链接/`@`/`/` 菜单关闭，也不随后台刷新 `initial` 重建，仅在点击外部区域、`⌘/Ctrl+Enter`、`⌘/Ctrl+S`、该行滚出视口/滚动容器/吸顶表头后保存关闭，或按 `Esc` 取消关闭），其余类型保持原浮层编辑器；AUTO / TYPECHECK / BUILD 通过，浏览器待验收。同日为 `.dbase` 删除字段确认区增加“同时删除文档中的这个属性”复选框（默认不勾选、公式/时间等计算字段及 `_` 内部键不显示，范围覆盖本数据库全部 `.md` 文档并实时显示包含篇数，不影响其他数据库）；AUTO / TYPECHECK / BUILD 通过，浏览器待验收。 |
| FILE-20 | 文内批注（兼容 Obsidian 插件 Document Comments） | 已接线；AUTO 与假数据浏览器核对，真实写盘未验收 | 沉浸工作区选中文字批注、回复、解决、删除，右侧卡片；阅读模式高亮。语法与插件一致。见[适配说明](../src/features/doc-comments/README.md) |
| FILE-21 | 编辑器选区菜单 | 已接线；AUTO 通过，拖选弹出未经浏览器核对 | 实时预览里拖选或双击松开鼠标即弹出，右键同样弹出同一菜单：转换块类型、加粗、斜体、删除线、行内代码、链接、公式、清除格式、评论、复制、剪切。只读时只有复制；表格单元格内不弹出 |
| FILE-22 | 全站统一的文件查看编辑组件与目录树 | 已接线；STATIC 通过类型检查，测试与浏览器验收未做（用户要求） | 所有文本文件经 `FileEditor` 用 CodeMirror 6 显示（Markdown 沉浸模式默认实时预览、其他页面默认阅读，阅读为同一渲染的只读状态，可切源码；公式与文内锚点可用）。悬停预览、记录正文、定时任务输出同一渲染。可编辑处（文件页、BOT 的 SOUL/记忆/日记/其他文件、技能文件、沉浸工作区）自动写盘并同步外部修改，取消“编辑文件→保存文件”；项目详情与会话文件栏只读。目录树统一为 `FileTree`。单个 `~` 不再显示成删除线 |
| FILE-23 | 阅读/编辑/源码与编辑前确认 | 已接线；STATIC 通过类型检查，浏览器未验收 | 文本文件有三个切换，非 Markdown/txt 默认阅读，点“编辑”弹窗选“仅预览/仍要编辑”，“源码”只读；“不再提示”按扩展名记在 sessionStorage（只记允许编辑） |
| FILE-24 | 更多文件类型的查看与编辑 | 已接线；STATIC 通过类型检查与构建，2026-11-30 用样例文件做过浏览器核对 | CSV/TSV 表格编辑（原引号与换行保留）；`.canvas` 画布与 `.excalidraw` 画板可视化编辑；JSON 树形编辑（编辑前确认）；Mermaid 阅读看图、编辑为源码加实时图；图片（含 avif/ico）、PDF、音视频（按需分段）预览。docx 版式预览、xlsx 单元格预览、zip 目录均只读，Web 和远程连接上限 30 MiB。本机读取见 FILE-39，PowerPoint 见 FILE-36 |
| FILE-36 | PowerPoint 预览与文件大小限制 | [本轮验证](qa/html-full-20261229.md) · [此前验证](qa/ppt-react-20261229.md) | 本机 Desktop 直接读取授权文稿，读取不设文件总大小上限。Web 和远程连接在 100 MiB 以内直接预览，超过 100 MiB 至 500 MiB 需确认，取消后可重新检查。超过 500 MiB 提示本机打开。各端保留内存和解析保护 |
| FILE-37 | PowerPoint 动画放映与本机 PPTX 编辑 | [本轮验证与限制](qa/html-full-20261229.md) | Web 和 Desktop 可放映。仅 Desktop 核对本机可写 `.pptx` 后提供编辑。手动保存时提交给 Hermes 更新原文件，原件与导出结果均限 100 MiB。冲突时停止写入，不自动重试。保存失败保留修改 |
| FILE-25 | Notion 式列表缩进与分层标记 | 已接线；STATIC 通过，临时脚本核对改写结果，浏览器未验收 | Tab/Shift+Tab 按 Markdown 内容列缩进，子项跟随；有序列表新层从 1 起、同层自动续号，删除/粘贴/移动后补齐。显示：有序 1→a→i，无序 •→◦→▪，第四层循环；文件内仍为标准 Markdown 数字 |
| FILE-26 | Notion 风格阅读排版与主题变量 | 已接线；STATIC 通过，样例在浏览器核对 | `markdown-theme.css` 用变量定义字号、行距（1.55）、段距（普通段落上下各 4px、列表/引用 2px、空行收窄至 0.7 倍行高）、缩进、间距；列表换行对齐、引用与 `> [!tip]` 提示块、代码块复制、任务框、表格公式间距 |
| FILE-27 | 表格在无 `|` 的行结束（同 Obsidian） | 已接线；临时脚本核对解析 | 紧跟表格的普通文字显示为段落；与 GFM 标准（GitHub）不同，用户确认以 Obsidian 为准 |
| FILE-28 | 编辑器上传图片与附件（粘贴、拖拽、斜杠） | 已接线；STATIC/AUTO/CONTRACT 通过，真实后端与浏览器待验 | Markdown 编辑器支持粘贴、拖拽与 `/插入图片` `/插入附件` 上传文件；经 `daydayos` 插件接口落盘到当前文档同目录 `.assets/<文档创建时间 YYYYMMDDHHmmss.SSS>/` 下（目录或同名文件冲突时通过系统原子创建依次补 `-01` 序号），插入兼容 Obsidian 与实时预览的标准 Markdown 相对路径链接（图片 ≤ 25 MB，其他附件 ≤ 16 MB） |
| FILE-29 | Notion 风格块手柄（`+` 插入与 `⋮⋮` 拖动/菜单） | 已接线；STATIC/AUTO 通过，真实浏览器拖拽视觉待验 | 仅在非只读 Markdown 实时预览生效：悬停块在左侧显示 `+` 与 `⋮⋮`；点 `+` 在下方插入空行并弹出斜杠菜单；按住 `⋮⋮` 上下拖动整块（列表父项连同缩进子项整体移动，代码块/表格/公式/引用整体移动，跳过 front matter）并显示放置指示线；点击 `⋮⋮` 打开块菜单（转换为、在下方插入、创建副本、复制内容、删除）；触屏、窄屏、只读与嵌入式预览自动隐藏 |
| FILE-34 | Markdown 图片分栏与拖动排版（2026-12-24） | 已接线；STATIC/AUTO 通过，独立页面浏览器核对拖动通过，真实项目写盘与真实后端图片未验 | 只含图片的一行并排显示，按宽高比分配宽度使各图等高，640px 以下上下排列；可编辑实时预览里直接拖图片：落在另一张图左/右并成一排或换序，落在图片上下边缘或其他块前后则单独成行。写回标准 Markdown，可一次撤销。视频嵌入、手动调宽、栏内文字未实现 |
| FILE-35 | Markdown 图片双击看大图（2026-12-24） | 已接线；STATIC/AUTO 通过，独立页面浏览器核对通过，真实项目图片与触控板捏合未验 | 编辑与阅读态双击图片打开；左右按钮固定在默认图片框（最宽 960px）外侧、浮在图片上层且半透明；每张图默认缩放到框内；滚轮缩放、拖动平移，底部显示张数与缩放比例（相对原始像素），点比例可选适应窗口/50%–400%；切换图片恢复适配；Esc、×或点空白处关闭，只关大图。网络图片、目录外图片和 `.dbase` 嵌入不计入；不支持触屏双指缩放 |
| CHAT-20 | 当前文件加入目标对话草稿 | 已接线 | 仅追加带引号的原生`@file:`，保原稿并聚焦，不自动发送；已有runtime精确候选核对，新草稿限同owner+固定cwd；dirty/不完整/越界/命令草稿拒绝，迟到结果隔离。真实发送时读取，F08分层证据见[验收](qa/customer-acceptance/continue-work-20261118.md) |
| UX-05 | 小屏Mac笔记本材料与对话框架 | 已接线 | 按实际工作区<900切换面板；沉浸视口≤1440默认收起目录、手动选择优先；不缩字号，隐藏不销毁内容。1280×800/1440×900/有效1024×640的X06浏览器门槛见[验收](qa/customer-acceptance/continue-work-20261118.md) |
| CHAT-21 | 长用户消息可逆阅读与完整公开原文复制 | 已接线 | 有界开头、完整展开、顶部/末尾收起与锚点恢复、复制及失败可选原文；按原生消息身份隔离。R-SES-07 / S13的分层证据见[历史记录](qa/customer-acceptance/message-reading-20261118.md)；无可信材料结构时继续作为回退 |
| CHAT-22 | 可信发送时材料、问题与回复分层 | 消费者已实现；纯正上游 `v1.0.0` 退回 CHAT-21 | 严格校验原生`context_references_v1`，通过时分层呈现问题与发送时正文，旧/损坏或缺失结构时安全退回CHAT-21全文原文。R-SES-08 / S14历史补丁版限定证据见[本轮报告](qa/customer-acceptance/material-provenance-20261118.md)；2026-12-09 恢复纯正上游 `v1.0.0` 且禁止改核后不再写入该字段，详情与插件边界见[适配说明](qa/hermes-v1-0-adaptation-20261209.md) |
| CHAT-23 | 输入框下方上下文用量与分类明细 | 已接线；STATIC/AUTO 通过，浏览器与真实 Hermes 待验（按用户要求本轮不做浏览器验收） | 控制行右端“上下文 N%”（环形指示）；弹层显示已用/窗口、分类条与清单（系统提示词、工具定义、规则、技能、MCP、子代理定义、记忆、对话）、剩余空间、压缩次数与原有“压缩对话”。分类来自原生`session.context_breakdown`（本地估算，不调模型），读不到时退回`session.stats`总量；回复进行中不读估算。仅已有会话runtime时出现；官方的“上下文文件”清单与失败自动退避重试未做 |
| CHAT-24 | 输入框上方后台任务与子代理状态栏（对齐官方 Desktop `ComposerStatusStack`） | 已接线；STATIC/AUTO/BUILD 通过，真实 Hermes 与浏览器待验 | 通过原生 `process.list`、`process.kill`、`subagent.roster` 以及 `agent.terminal.output`、`terminal.close`、`subagent.*`、`tool.complete`/`message.complete` 同步后台状态；在 `ChatView`（含工作区与沉浸收起窄条）输入框正上方展示折叠卡片（运行中摘要 + 首条预览、展开后支持单进程停止、移除已结束项、查看输出尾部最多 4000 字符、只读子代理列表、`subagent.roster` 占位）；会话列表与收起窄条区分“后台运行”（空心）与“回复中”（实心）。未含 todo/goal/loop/heartbeat 分组与子代理终止入口 |
| CHAT-25 | 消息编辑与复制 | 已接线 | 单聊提问可回填，手动发送后追加为新消息。单聊和群聊可复制提问与已生成的回复正文。见[验收范围](qa/customer-acceptance/completion.md#消息编辑与复制)。 |
| CHAT-26 | 在新对话中分支 | 已接线 | 单聊、项目和目录工作区可从已保存的助手回复另开对话，包含选中回复及之前的历史。原会话保留后续消息和草稿。见[验收范围](qa/customer-acceptance/completion.md#在新对话中分支)。 |
| UX-06 | 跨尺寸保留当前任务面板与位置 | 已实现，限定旅程已验 | 主动目标导航优先，再采用同scope最后明确点击/键盘/滚轮所在面板；忽略hover/程序滚动等自动事件，保草稿/阅读意图与手动收放，不一律滚最新。顺序旅程证据见[R-UX-04 / X07及MR-01记录](qa/customer-acceptance/task-continuity-20261118.md)；本轮另以原重叠序列限定关闭MR-02的compact窗口，不承诺全部设备/重排 |
| UX-08 | 回到工作时可信的对象与地点状态 | 已实现，限定旅程已验 | 区分首次核实/刷新保值/失败/明确空值/未提供；目录与项目独立，跨身份不借旧值，不改实际cwd/发送/root；指定动作与取消焦点配套。R-UX-06 / X09见[本轮记录](qa/customer-acceptance/session-context-confidence-20261118.md)；冷打开、受控传输失败/恢复、跨owner核对、指定40px与取消回焦已验，null/迟到等主要AUTO。DF-04首发承诺与DF-05重试焦点仍开放 |
| UX-07 | 短窗口讨论正文与归属核对层级 | 已实现，限定旅程已验 | 标题、身份/状态、直接操作与工作地点摘要清楚，完整资料按命名详情展开；管理/未知回执常驻，异步异常不隐藏；单聊/群聊/项目语义分开。R-UX-05 / X08见[本轮记录](qa/customer-acceptance/discussion-focus-20261118.md)，已加载单聊/群聊/跨owner项目与文件核对后续写、全量及局部键盘已验；当轮DF-01/02后由X09限定处理，不以净高代替真人成效 |
| UI-14 | 会话顶部栏整理：移除会话详情上方“新建会话”（2026-11-27）；项目内已保存对话提供“沉浸工作”并带当前对话；标题旁改为编辑图标＋标题菜单“重新生成标题／编辑”（2026-11-29）；右侧栏开关命名“产物与文件” | 已接线；AUTO 定向通过，浏览器待用户查看 | 见[顶部栏记录](qa/conversation-header-20261127.md)与[标题菜单记录](qa/conversation-title-menu-20261129.md)；“查看文件”与右侧栏开关是否合并待决定 |
| UI-15 | 沉浸式工作文字大小设置（2026-12-20）：沉浸式工作目录树底部“设置”（目录设置）弹窗新增“文字大小”分区，提供三个拖动滑块——系统文字（`12`–`18px`，默认 `14px`）、对话文字（`12`–`22px`，默认 `14px`）、编辑器文字（`12`–`24px`，默认 `15.5px`），含实时预览与“恢复默认”，写入 `:root` CSS 变量并存本机 `localStorage`（`daydayos.appearance.fontSizes`）；目录树基础字号调至 `15px`（随系统文字联动），合并行 `db`/`md` 角标无背景并放大至 `10px` | 已实现；STATIC/AUTO 通过，浏览器未验收 | `font-size-settings.test.tsx`、`doc-tree.test.tsx`；纯前端本机偏好 |
| UX-09 | 全局禁用浏览器原生 `Ctrl+S`/`Command+S` 保存网页弹窗（2026-12-23）：在 `main.tsx` 挂载捕获阶段监听，保留编辑器内 `Mod-s` 事件继续传播（`flush`/提交浮层仍生效）；位于编辑器/数据库界面（或焦点在 `body` 且当前打开编辑器/数据库）时弹出轻提示“内容会自动保存，无需手动保存”（`role="status"`，2.2 秒自动收起，重复按复用同一节点不堆叠）。本机 Desktop 的 PowerPoint 编辑快捷键单独用于保存原件，见 FILE-37 | 已实现；STATIC/AUTO/BUILD 通过，浏览器未验收 | [disable-save-shortcut.test.ts](../tests/disable-save-shortcut.test.ts) |

## 验证来源

本轮接线与验证分层记录，当前结果见[交付结果](qa/customer-acceptance/completion.md)，需求组与证据对应见[最终门槛](qa/customer-acceptance/final-gates.md)，全量与构建记录由 [RESULTS](qa/RESULTS.md) 统一索引。第8轮的[旅程](qa/round-08/requirements-and-journeys.md)、[问题登记](qa/round-08/issue-register.md)、[布局规范](qa/round-08/layout-spec.md)及53文件571项结果属于当时版本的有效历史证据。

以下保留第1–7轮相关历史来源，数字和“本轮”均指对应历史阶段：

第5轮新增 BOT 管理、定时任务、统一连接管理与渐进会话加载。对应模块已接线，新增自动化证据见 [BOT工程报告](qa/round-05/bot-profile-engineering.md)、[连接交叉审核](qa/round-05/connections-cross-review.md)；全量与真实浏览器结果由 [RESULTS](qa/RESULTS.md) 统一记录。以下第3/4轮数字是历史检查结果，不代表新增范围已全部完成实机验收。

已归档第3轮全量结果：**21个测试文件、205项全部通过**，TypeScript + Vite build通过。证据：[测试输出](qa/evidence/round-03-tests.log)、[结构化结果](qa/evidence/round-03-vitest.json)、[构建输出](qa/evidence/round-03-build.log)。本轮包含R2-P01/R2-P02、认证生命周期和群聊发送/澄清代次修复。定向5文件38项也通过，见[定向结果](qa/evidence/round-03-targeted.log)。这些仍是隔离自动化证据，真实后端与浏览器待测。

- 原基线：6测试文件、79用例与构建通过，见 [质量记录](qa/README.md)。
- 第3轮全量中的文件/App子集：file-workspace-state 6、file-workspace 11、App.navigation 12、App.lifecycle 2，共31项通过；不是另一次独立定向运行。
- 第1轮工程适配定向历史结果：`domain-api.test.ts`、`auth.test.ts` 共25项通过，见 [工程报告](qa/round-01/engineering-review.md)。
- 第1轮设计交互定向历史结果：Chat/Group/Bots/Sidebar/App 5测试文件、14项通过，见 [QA报告](qa/round-01/qa-design-review.md)。
- 架构与使用边界见 [ARCHITECTURE](ARCHITECTURE.md) 和 [USER-GUIDE](USER-GUIDE.md)。

第4轮已补原规格中的普通项目就地聊天、普通目录沉浸和懒加载目录树。**22个测试文件、238项全部通过**，TypeScript + Vite生产构建通过，见[测试输出](qa/evidence/round-04-tests.log)、[结构化结果](qa/evidence/round-04-vitest.json)、[构建输出](qa/evidence/round-04-build.log)。此前[App定向结果](qa/evidence/round-04-app.log)为2个测试文件、19项通过；这些用例包含于全量结果，不另加计数。原始发现与修复复核见[范围审计](qa/completion-scope-audit.md)。

当前交付与验证状态见 [执行结果](qa/RESULTS.md)。自动化、真实浏览器、真实模型、官方端同步和真实文件写入分别记录，不用“已实现”代替“已验收”。

## 2026-11-27 项目清单追加

| ID | 功能 | 状态 | 说明 |
| --- | --- | --- | --- |
| PROJECT-08 | 项目清单新建原生项目 | 已接线；AUTO 定向通过，浏览器/实机未验证 | 见[本轮记录](qa/project-create-20261127.md) |
| PROJECT-09 | 项目固定／取消固定快速访问；侧栏只为已固定项目成组 | 已接线；仅 typecheck，未测试未验收 | 整机界面偏好存储，见[本轮记录](qa/project-create-20261127.md)；NAV-05 的项目自动成组规则由此取代 |

## 桌面首次设置

Windows 上首次读取已有 Hermes 配置可能较慢。安装向导在检查期间保持进度和停止入口，读取超时后提示「重新检查」。[复测记录](qa/windows-desktop-base-bots.md#parallels-复测2026-12-31)

**FEATURE:SETUP-01（2026-12-30）**　[首次使用说明](USER-GUIDE.md#第一次在这台电脑上使用) · [R-SETUP-01](qa/customer-acceptance/requirements.md#r-setup-01) · [验收场景](qa/customer-acceptance/test-matrix.md#setup-01)。Windows、macOS 新机安装、真实账号授权和实际回复待验收。

- [完整桌面安装包](desktop-runtime.md)含固定版本 Hermes 和预编译工作台。新机缺件时提示重新安装，不在用户电脑上下载源码编译。已有工作台保留原有安装。由 DayDayOS 创建并完成设置的本机工作台可在重启后自动恢复。
- 自定义服务按实际地址和唯一已认证条目识别，支持本机地址自动生成的服务名。受管工作台保留 Gemini 密钥方式，不借用官方登录凭据。

- 点击「立即安装」后才检查本机。按[八个独立步骤](DESIGN.md#桌面首次设置)显示实际进度。可点「停止安装」返回欢迎页，保留已完成部分。已核实的组件、连接和授权直接复用。文字入口「连接远程工作台」打开[已有地址切换框](../src/components/BackendSwitchDialog.tsx)，沿用远程登录，免本机安装，不改远程 AI 配置。
- 核对本机 Hermes 身份、插件和默认 BOT。需要密码时在第 4 步直接登录。第 5 步列出默认助手已有的 AI 服务，置顶并预选当前项，底部展示所选服务和模型。用户可以点「下一步」沿用、切换服务并确认模型，或添加服务。当前项需重新连接时保留标记。只有自动提供的匿名免费服务时仍需用户选择。
- 尚未配置服务或用户点「添加 AI 服务」时展开完整目录，支持搜索、识别已连接项。搜索 Claude 能找到 Anthropic 的 API 密钥入口，也能看到需要已有授权的 Anthropic Account 和需要在本机登录的 Claude Code。常用项按 ChatGPT、MiniMax、Gemini 排序置顶，其余服务全部展开，不预选品牌。
- 按所选服务提供账号登录、内置服务的 API 密钥或本地和自定义模型服务地址。依赖外部工具的方式说明限制。取消返回服务选择并清空敏感输入。
- 新服务和模型只为 `default` 配置，回读核对。其他 BOT 和已有会话保留各自的模型。部分授权可共用。本版插件加载时不再批量修改已有助手。旧插件如有自动覆盖技能的行为，在冷启动前提示用户备份并更新主插件。
- 第 6 步显示示例问候。用户点击「发送」后核对默认助手的真实回复。失败和停止不记完成，未收到确定结果时不自动重发。第 7 步仅在收到有效回复后保存完成版本，保存失败可以单独重试。第 8 步显示回复后自动进入工作台，后续直达工作台。保留已有远程连接，网页不进入向导。

## 桌面应用连接（2026-12-30 更新）

2026-11-28 的连接选择向导已于 2026-12-25 移除。新机安装与默认助手配置见[桌面首次设置](#桌面首次设置)。下表记录进入工作台后的[连接与恢复](proposals/daydayos-connection.md)。

| ID | 功能 | 状态 | 说明 |
| --- | --- | --- | --- |
| DESKTOP-01 | 双击 DayDayOS 打开工作台 | 首次设置完成后复用已保存的连接 | 已有远程连接保留，更换地址在左下角连接设置 |
| DESKTOP-02 | 检测本机 Hermes | 工作台检查已有本机服务 | 需要安装协助时可使用 [Doctor](../skills/daydayos-doctor/SKILL.md) |
| DESKTOP-03 | 启动已停止的本机服务 | 用户点击「启动并连接」触发 | 仅在确认本机服务已停止且能安全启动时提供。服务状态未知时重新检查，实际验证见[交付结果](qa/customer-acceptance/completion.md) |

## 2026-11-28 项目成员改存 Hermes

| ID | 功能 | 状态 | 说明 |
| --- | --- | --- | --- |
| DATA-MEMBER | 项目成员随 owner profile 保存，可备份与导出；旧浏览器记录自动迁入 | 已接线；typecheck 与存储单测通过；浏览器、实机、导出再导入未验证 | `ui_meta['daydayos'].projectMembers`；default profile 导出不含项目与成员 |

## 2026-11-28 新建项目改为选择文件夹

| ID | 功能 | 状态 | 说明 |
| --- | --- | --- | --- |
| PROJECT-10 | 项目主目录只能从 Hermes 所在机器的文件夹中选择，不可手输 | 已接线；AUTO 定向通过，浏览器未验证（用户要求） | 桌面应用连本机时用系统文件夹对话框；网页版和连远程时用页面内弹窗经 `/api/fs/list` 浏览（不列隐藏项）；不新建文件夹 |

## 2026-11-28 Hermes 插件

| ID | 功能 | 状态 | 说明 |
| --- | --- | --- | --- |
| PLUGIN-01 | `hermes desktop-lite` 构建并打开桌面应用 | 已接线；命令实际构建路径未执行 | 产物在 `cache/daydayos` |
| PLUGIN-02 | `hermes desktop-lite webapp` 经 gateway 插件静态路由提供网页版 | 隔离 Hermes 目录中命令可注册、页面与清单返回 200；页面内登录与功能未验证（用户要求不验收） | 见 README |

## 2026-11-29 沉浸对话栏收起入口

用户反馈在项目沉浸模式找不到对话栏的收起按钮。原因：该栏没有面板标题栏，“收起对话栏”只在三点菜单里。现改为标题行三点菜单左侧的常驻按钮（CHAT/工作区布局，宽屏生效；窄屏单栏仍用“文件/聊天”切换）。类型检查通过，相关定向测试 70/71（唯一失败为原有的 discussion-header 用例）；未做浏览器验收。

## 2026-12-09 Hermes Agent v1.0.0 适配与源码红线对齐

1. **恢复纯正上游并建立源码红线**：`~/.hermes/hermes-agent` 还原为纯上游 `v1.0.0`（`2e0157dd93`，0 本地改动）；此前修改核心的 [native-context-references.patch](qa/evidence/material-provenance-20261118/native-context-references.patch) 已移除，纯净上游下 `CHAT-22` 自动退回 `CHAT-21`（详见[适配与插件边界报告](qa/hermes-v1-0-adaptation-20261209.md)）。
2. **Desktop 共享库同步与协议适配**：`sync:hermes -- --check` 匹配 `2e0157dd93` 全部 42 个文件；接入 `commands.catalog.retired`、MCP 目录移除 HTTP `410` 错误映射、`pagination.has_more`、`model_only` / `content_refused` / `failed_turn` 投影，并修复 `MessageList` `groupTurns` 机器通知拆分、`LiveCodeEditor` 动态 `aria-label`、`DraftBotAvatarPicker` 重建回焦与 `UserRefText` 围栏正则。
3. **验证状态**：`npm run sync:hermes -- --check`（42 files, 0 differ）、`npm run typecheck`、`npm test`（111 文件 1311 通过；`DepartmentManager.test.tsx` 14 项历史跳过）、`npm run test:comments-upstream`（21 文件 536 通过）、`npm run test:plugin`（10 项通过）、`npm run build`、`npm run plugin` 与只读 `127.0.0.1:9120` 网关健康/插件路由探针通过；完整登录后浏览器端到端待测。

## 2026-12-22 沉浸工作区文件标签栏

| ID | 功能 | 状态 | 说明与证据 |
| --- | --- | --- | --- |
| FILE-30 | 沉浸工作区 Notion 风格文件标签栏：目录树/AI 对话按打开入口来源同源替换、异源新开；正文链接替换当前标签并保留来源；普通点击去重聚焦，按住 `Alt/Option`（或目录树菜单“在新标签打开”）强制新开标签；支持 `‹ ›` 标签内历史、`+` 空白标签、`×`/中键关闭、右键菜单（关闭标签页、关闭其他标签页、关闭左侧标签页、关闭右侧标签页，含批量脏标签确认）、拖动排序重排、本机 `localStorage` 记忆、冲突/保存异常态保护以及项目内重命名/移动同步更新路径。最近 4 个文件保留编辑器，未完成的编辑、写入和冲突额外保留。较早的文件再激活时重读，并恢复可用的视图、选区及滚动位置 | 已实现，见[内存对照与验收范围](qa/file-tabs-memory-20261230.md) | [标签栏](../src/components/FileTabBar.tsx)、[编辑器管理](../src/components/ResidentTabEditors.tsx)、[位置恢复](../src/features/file-tabs/tab-view-state.ts)、[写入保护](../src/features/file-tabs/tab-retention.ts)。对应 [R-FILE-14](qa/customer-acceptance/requirements.md#r-file-14) 与 [F17](qa/customer-acceptance/test-matrix.md#f17) |

## 2026-12-22 本地优先协同与多方编辑（方案与 3 → 2 → 1 基础层）

设计见[本地优先 Markdown 多方编辑与 Y.js 协同架构方案](proposals/local-first-collab-sync.md)。

| ID | 功能 | 状态 | 说明与证据 |
| --- | --- | --- | --- |
| DOC-18 | 阶段 3：AI 文档内容操作协议（`content.py` / `read`、`patch`、`set-prop` CLI 与 `/projects/{id}/docs/content/*` API）：按 `_id` 或路径定位、校验 `expectedVersion`（SHA-256 前 16 位）、支持 `replace_text`/`replace_section`/`append`/`set_prop`/`delete_prop`、保护 `_id`/BOM/CRLF、写入 `.daydayos/journal.jsonl` | 已实现，AUTO / PLUGIN 通过；LIVE 待重装插件重启 Hermes 后验收 | [content.py](../plugin/dashboard/doc_store/content.py)、[frontmatter.py](../plugin/dashboard/doc_store/frontmatter.py)、[cli.py](../plugin/dashboard/doc_store/cli.py)、[plugin_api.py](../plugin/dashboard/plugin_api.py)；`npm run test:plugin` 110/110（含 [test_doc_content.py](../tests/plugin/test_doc_content.py)） |
| DOC-19 | 后台任务底座：文件索引在独立进程里跑，同一项目只跑一份，触发后跑到完成；可停止（会记住）和继续；崩溃后接着跑；文件事件、运行记录和状态存本机 `~/.daydayos/db/<项目编号>/logs.sqlite`，系统运行日志存 `~/.daydayos/logs/` | **仅命令行可用**（`doc_store index …`，命令行改文件后自动触发）；AUTO 通过，参考项目隔离副本手动运行通过。网页仍走 DOC-10 的旧流程，界面没有停止/继续入口，应用接口不发事件；Windows 未运行过；未装进本机 Hermes | `test_tasks.py`；[方案第七、八节](proposals/project-search-and-semantic-retrieval.md) |
| FILE-31 | 阶段 2：本地 `shadow` 基线存储、`EchoGuard` 防回声环、最小 `TextOp` 增量 diff 与 Markdown 结构化三方合并（YAML front matter 按字段级合并、保护 `_id`、正文行级 `diff3`），并接入 `LiveFileSync` / `LiveFileSession` | 已实现，AUTO / TYPECHECK / BUILD 通过；BROWSER / LIVE 待验收 | [shadow-store.ts](../src/features/live-file/shadow-store.ts)、[text-diff.ts](../src/features/live-file/text-diff.ts)、[structured-merge.ts](../src/features/live-file/structured-merge.ts)、[sync-engine.ts](../src/features/live-file/sync-engine.ts)；见 [collab-and-merge.test.ts](../tests/collab-and-merge.test.ts) 与 `live-file-sync.test.ts`（5 文件 52/52 通过） |
| FILE-32 | HTML 文件渲染预览增强（PC 端 / 移动端切换与 URL 同步 PC 全屏查看）：沉浸式工作区及所有复用 `FileEditor` 的入口打开完整 `.html` / `.htm` 时，工具栏显示“预览 / 源码”，可写时另有“编辑”（见 FILE-38），预览态右侧依次提供 **全屏查看**（移动端时禁用）、**PC 端 / 移动端** 切换与刷新预览；PC 端在窄栏按 `1280px` 桌面视口等比缩放（宽栏 1:1 铺满，不嵌套标题栏），移动端以 `390px` 手机视口框居中展示；切换设备保活同一 `iframe`；PC 全屏状态写入 URL `fullscreen=1`（刷新保持全屏、浏览器返回退出全屏，切文件/退出沉浸/切源码或移动端自动清除），全屏门户支持实时尺寸显示、刷新、按钮/`Esc`（含 `iframe` 内 `postMessage` 转发）退出与焦点归还；严格维持 `sandbox="allow-scripts"` 不含 `allow-same-origin` | 已实现，AUTO / TYPECHECK / BUILD 通过；BROWSER / LIVE 待验收 | [routes.ts](../src/app/routing/routes.ts)、[HtmlPreview.tsx](../src/features/viewers/HtmlPreview.tsx)、[html-preview.css](../src/features/viewers/html-preview.css)、[FileVisualPreview.tsx](../src/components/FileVisualPreview.tsx)、[LiveFileSession.tsx](../src/components/LiveFileSession.tsx)、[ResidentTabEditors.tsx](../src/components/ResidentTabEditors.tsx)、[DeliveryBlocks.tsx](../src/features/chat-messages/DeliveryBlocks.tsx)；单测见 [html-preview.test.tsx](../tests/html-preview.test.tsx) 与 [routes.test.ts](../tests/routes.test.ts) |
| FILE-38 | HTML 完整预览与源码编辑 | [验证与限制](qa/html-full-20261229.md) | 本机 Desktop 直接读取经核对的 `.html`、`.htm`。通过 Hermes 读取时请求完整网页，上限 64 MiB。所有端完整网页超过 8 MiB 只读。对话卡片按需预览，无编辑。截断时提示不可预览，不显示或运行片段 |
| FILE-39 | Desktop 本机读取与全端 Hermes 保存 | [验证与限制](qa/html-full-20261229.md) | 经授权核对后，Desktop 按本机路径直接读取文本、图片、PDF、Word、Excel、ZIP、PPT 及分段音视频。Web 和远程保留原有限制，文本截断或超限时不显示片段。普通文本统一通过 Hermes 写入，上限 8 MiB。PPTX 见 FILE-37 |
| FILE-33 | 沉浸式阅读激光笔与通用阅读视图全屏：仅在沉浸式工作模式的阅读/预览态提供居中放置的 **激光笔** 按钮（退出沉浸、切到编辑/源码或冲突态自动关闭，不改文件、不触发写盘）；`Space` 快捷键与按钮悬停提示（Radix Tooltip `<kbd>Space</kbd>`、`aria-keyshortcuts`）绑定同一 `LASER_POINTER_SHORTCUT` 常量，未开启时仅在指针位于中间文件查看区（或全屏层）、焦点不在可编辑区、无阻挡弹层时触发（避免误触 AI 对话框）；开启后在 `ImmersiveLaserProvider` 层挂载单一 `position: fixed; inset: 0` 透明 SVG 覆盖层（复用 `@excalidraw/laser-pointer` 与二次贝塞尔平滑曲线），覆盖**整个沉浸式工作区屏幕（含左侧目录树、中间文件查看区、右侧 AI 对话与全屏视图）**，支持跨栏连续画红线、单击 **激光笔** 按钮直接关闭、左键双击向同源底层元素派发单击（`sandbox="allow-scripts"` 无 `allow-same-origin` 的 HTML 和 PowerPoint 预览 iframe 内部受浏览器跨源限制不支持穿透点击）、滚轮透传滚动/缩放；开启时任意非可编辑位置按 `Space` 或 `Esc` 关闭（全屏下 `Esc` 优先退出激光笔，再按一次退出全屏）。复用现有 URL 驱动 `fullscreen=1` 全屏机制为 **`.excalidraw` 画板、`.canvas` 画布、`.mmd`/`.mermaid`、`.csv`/`.tsv`、`.svg`、`.pdf`、图片**（连同既有 `.html` 与 `.dbase`）统一提供全屏查看，原位保持组件实例不重挂载 | 已实现，AUTO / TYPECHECK / BUILD 通过；BROWSER / LIVE 待验收 | [shortcut.ts](../src/features/laser-pointer/shortcut.ts)、[LaserPointerContext.tsx](../src/features/laser-pointer/LaserPointerContext.tsx)、[LaserPointerButton.tsx](../src/features/laser-pointer/LaserPointerButton.tsx)、[LaserPointerOverlay.tsx](../src/features/laser-pointer/LaserPointerOverlay.tsx)、[laser-pointer.css](../src/features/laser-pointer/laser-pointer.css)、[ViewerFullscreen.tsx](../src/features/viewers/ViewerFullscreen.tsx)、[ImmersiveWorkspaceView.tsx](../src/components/ImmersiveWorkspaceView.tsx)、[LiveFileSession.tsx](../src/components/LiveFileSession.tsx)、[FileEditor.tsx](../src/components/FileEditor.tsx)、[HtmlPreview.tsx](../src/features/viewers/HtmlPreview.tsx)；单测见 [laser-pointer-and-fullscreen.test.tsx](../tests/laser-pointer-and-fullscreen.test.tsx) |
| COLLAB-01 | 阶段 1（协议、真实 Y.js 与 CodeMirror 6 编辑器接线）：`doc:<_id>` 稳定房间 ID、`CollabDocAdapter`、`CollabRoomBridge`、`YjsCollabDoc`（`yjs` + `y-indexeddb` + `@hocuspocus/provider`、Awareness 远程光标与 `seedIfEmpty`）、`cm-yjs-sync.ts`、`useProjectCollab.ts`（自动按 `.daydayos-hub.yaml` 建连、只读保护、离线降级与防回声环落盘）及 `LiveFileSession` 状态徽章/在线成员；服务端 `daydayos-hub/collab/` Hocuspocus v4 提供幂等 `POST /rooms/seed` 与结构化 `GET /rooms/snapshot` | 已实现，AUTO / TYPECHECK / BUILD / LIVE（单机多进程 WS + Docker PG/Redis 容器重启恢复）通过 | [collab-protocol.ts](../src/features/collab/collab-protocol.ts)、[yjs-collab-doc.ts](../src/features/collab/yjs-collab-doc.ts)、[cm-yjs-sync.ts](../src/features/collab/cm-yjs-sync.ts)、[useProjectCollab.ts](../src/features/collab/useProjectCollab.ts)、[LiveFileSession.tsx](../src/components/LiveFileSession.tsx)、[LiveCodeEditor.tsx](../src/components/LiveCodeEditor.tsx)、[collab-editor.test.tsx](../tests/collab-editor.test.tsx)、[hub-full-verification-20261223.md](qa/hub-full-verification-20261223.md) |
| HUB-01 | DayDayOS Hub 接入（账号登录/注册、多 Hub 区分组织/空间、成员移除与订阅审批/拒绝、5 类资源浏览、KB 语义检索、资产安装与软链挂载、远程 Project 绑定到本地 `.daydayos-hub.yaml`、短期 `sync-ticket` 代理与 Hub Web 管理后台 5 类资源完整化）；`profile` 身份存 `config.yaml`（`daydayos-hub.id`），`skill` 身份保持 `./daydayos-hub.json` 且默认软链到 `~/.agents/skills/`（保留 `agents/openai.yaml`）；凭据仅存 `~/.daydayos-hub/providers.json`（`0600`）；2026-12-29 起导航入口默认隐藏，需 `VITE_DAYDAYOS_ENABLE_HUB=true` 开启 | 已实现，AUTO / PLUGIN / TYPECHECK / BUILD / LIVE / BROWSER / DOCKER（PG+`pgvector`+Redis+MinIO）通过 | [hub_client.py](../plugin/dashboard/hub_client.py)、[config.ts](../src/features/hub/config.ts)、[plugin_api.py](../plugin/dashboard/plugin_api.py)、[service.ts](../src/features/hub/service.ts)、[HubsView.tsx](../src/components/HubsView.tsx)、[test_hub_client.py](../tests/plugin/test_hub_client.py)、[test_hub_sync.py](../tests/plugin/test_hub_sync.py)、[hubs-view.test.tsx](../tests/hubs-view.test.tsx)、[hub-full-verification-20261223.md](qa/hub-full-verification-20261223.md) |
| HUB-02 | 多人项目云同步（Markdown `collab_text` + 二进制对象去重上传/下载、SHA-256 校验、忽略临时与敏感文件、双向/推送/拉取对账、乐观锁冲突副本、远程/本地删除传播与回收目录保护、文件移动与增量 `changes`、二进制软锁/管理员强解、评审批注与解决状态）及 `ProjectHubBadge` + `ProjectHubSyncDrawer` 界面 | 已实现，AUTO / PLUGIN / TYPECHECK / BUILD / LIVE（双用户+只读+重连+Docker MinIO/Redis）通过 | [hub_client.py](../plugin/dashboard/hub_client.py)、[ProjectHubBadge.tsx](../src/components/ProjectHubBadge.tsx)、[ProjectHubSyncDrawer.tsx](../src/components/ProjectHubSyncDrawer.tsx)、[test_hub_sync.py](../tests/plugin/test_hub_sync.py)、[hubs-view.test.tsx](../tests/hubs-view.test.tsx)、[hub-full-verification-20261223.md](qa/hub-full-verification-20261223.md) |
| HUB-03 | Hub 托管标识与克制版本更新 UX：`GET /hub/managed-status` 扫描本地 `config.yaml` `daydayos-hub.id` 与软链 `./daydayos-hub.json` 对比云端版本；非托管对象零干扰；BOT 卡片显示极简云标与更新胶囊（含技能更新聚合数量与悬停明细）；BOT 详情页与技能卡片/详情提供本地 vs 云端版本对比弹层及一键更新（更新后写回 `config.yaml` 或 `./daydayos-hub.json` 并维持软链）；`技能与连接` 页签及 `技能` 子栏带更新圆点 | 已实现，AUTO / PLUGIN / TYPECHECK / BUILD / BROWSER（实测点击更新 `v0.2.0 → v0.3.0`）通过；真实 Hermes 已重装重启 | [hub_client.py](../plugin/dashboard/hub_client.py)、[HubVersionBadge.tsx](../src/components/HubVersionBadge.tsx)、[hub-version-badge.css](../src/components/hub-version-badge.css)、[BotCard.tsx](../src/components/BotCard.tsx)、[BotsView.tsx](../src/components/BotsView.tsx)、[BotProfileView.tsx](../src/components/BotProfileView.tsx)、[BotSkillsPanel.tsx](../src/features/bot-profile/BotSkillsPanel.tsx)、[hub-version-badge.test.tsx](../tests/hub-version-badge.test.tsx) |
| HUB-04 | 将本地 Profile 与 Skill 同步/发布到 Hub：`POST /hub/profiles/{target_profile}/publish` 与 `POST /hub/profiles/{target_profile}/skills/{skill_name:path}/publish`（参数规避 `profile` 以免触发 Hermes 二级作用域拒绝）；未登录时入口按钮置灰禁用；未绑定 Hub/资产 ID 时弹窗支持选择已有 Hub 或就地新建 Hub（`private`/`unlisted`/`public`），已绑定时直接预填 patch 递增版本号发布；创建远端资产后**先写回本地绑定再上传 ZIP**（防孤儿资产）；Profile 打包自动排除记忆/会话/密钥及外部软链技能并同步 `daydayos-hub.skills` 清单、写回 `config.yaml` `daydayos-hub.id`；Skill 同步解析软链至中心库、保留 `agents/openai.yaml`、不改 `SKILL.md`、写回 `./daydayos-hub.json` 并更新 profile 技能清单 | 已实现，PLUGIN（148/148）/ TYPECHECK / AUTO（24/24）/ BUILD / DOCKER（`18080` PG+MinIO 实测 v0.1.0→v0.1.1）通过；真实 `5180`→`8760` 已重启就绪待用户复测 | [hub_client.py](../plugin/dashboard/hub_client.py)、[plugin_api.py](../plugin/dashboard/plugin_api.py)、[service.ts](../src/features/hub/service.ts)、[HubPublishDialog.tsx](../src/components/HubPublishDialog.tsx)、[BotProfileView.tsx](../src/components/BotProfileView.tsx)、[BotSkillsPanel.tsx](../src/features/bot-profile/BotSkillsPanel.tsx)、[test_hub_sync.py](../tests/plugin/test_hub_sync.py)、[hub-version-badge.test.tsx](../tests/hub-version-badge.test.tsx) |

## 2026-12-22 项目删除与重命名入口

| ID | 功能 | 状态 | 说明与证据 |
| --- | --- | --- | --- |
| PROJECT-11 | 项目重命名与多入口删除：在项目清单卡片操作菜单、项目详情“详情”页签“项目管理”区块与侧栏快速访问菜单提供重命名和删除项目；删除时同步清理 owner profile 下保存的成员名单、快速访问固定状态与排序、上次打开文件与本机文件标签；同时修正成员保存位置说明文案（不再误写为仅存当前浏览器/本站点）。经用户确认，取消更换项目负责 BOT 功能（原生 `projects.db` 按 profile 隔离且无转移 RPC） | 已实现，AUTO / TYPECHECK / BUILD 通过；BROWSER / LIVE 未执行 | [ProjectActionDialog.tsx](../src/components/ProjectActionDialog.tsx)、[ProjectWorkspaceView.tsx](../src/components/ProjectWorkspaceView.tsx)、[Sidebar.tsx](../src/components/Sidebar.tsx)、[file-tabs.ts](../src/features/file-tabs/file-tabs.ts)、[App.tsx](../src/app/App.tsx)；定向 6 文件 44/44（含 [project-management.test.tsx](../tests/project-management.test.tsx)、[Sidebar.test.tsx](../tests/Sidebar.test.tsx)）、`typecheck`、`build` 通过 |

## 2026-12-28 可视浏览器工作区（P2 规划项）

用户已确认纳入产品路线；**待实施，未接线、未测试**。先提供经原生能力探测的沉浸式 Browser 标签页、用户与 BOT 共用网页及明确会话归属；进阶登录、后台和多机在后续验证，不把独立浏览器自动化或 HTML 文件预览当作同一能力。见[可视浏览器工作区规划](proposals/browser-workspace.md)。


## 2026-12-28 原生适配阶段（不新增功能）

| ID | 变更 | 状态 |
| --- | --- | --- |
| PROJECT-12 | 新版原生共享项目按稳定 ID 去重；项目成员由 Hermes agents / set_agents 管理，旧版保留原 owner/member；原生共享变化明确告知 | 代码已接线；生产迁移/实际界面验收未执行 |
| PROJECT-13 | 原生附属 BOT 项目分组与快速访问、稳定 UI 偏好键、本地 UI 状态兼容迁移、官方项目存储读取 | 代码已接线；生产迁移/实际界面验收未执行 |
| COMPAT-01 | 固定 v1.1.2 官方共享代码；旧版本保留兼容；新版本原生群目录优先、按 profile 校验共享项目文件范围 | 代码已接线；发布/打包/运行中的后端未变更 |

见[适配迁移方案与证据](proposals/hermes-v112-native-adaptation.md)。本阶段不添加可视浏览器、Goal 卡等后续功能。
