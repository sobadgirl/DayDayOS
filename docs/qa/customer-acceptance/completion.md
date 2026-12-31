---
_id: 01MA13XNWD8HARYP
---
# 本轮交付与验收结果

[2026-12-31 Windows Desktop 验收](../windows-desktop-base-bots.md)已在 Parallels 中文 Windows 11 ARM 桌面上验证两个同名数据库的打开、切换、编辑、取消、退出后文件核对、重启恢复及鼠标和 Esc 退出全屏。已验证测试助手导入本机服务、取消、复用连接和保存默认模型。保存后曾误报验证失败，修订后的界面待复测。自动启用插件曾受阻，后续在已启用的环境里完成。完整首次安装仍未通过。

## 内置 Hermes 与旧资料

本轮交付新增本地与 CI 共用的桌面打包流程，修订旧版插件更新行为。详见[实际构建、界面操作和限制](../desktop-runtime-20261230.md)。历史 Windows 结果基于旧安装包。

Desktop 斜杠命令 · [逐项对照与验证](../desktop-slash-results.md)　类型检查和前端生产构建通过。定向回归 23 个文件 321 项通过，随后 5 文件 105 项复测通过。开发中的全量回归 2038 项通过、66 项失败、14 项跳过。浏览器与真实写入待验。


## 聊天输入框与首条命令

2026-12-30 · [CHAT-11、CHAT-14 本轮结果](../composer-native-20261230.md)。已接入 BOT 提及、目录选择和新会话首条命令，调整常用提示行高。浏览器布局、真实协作工具和真实目标执行待验。

## 桌面首次设置

2026-12-30 · FEATURE:SETUP-01 / R-SETUP-01 / SETUP-01.1～.13。macOS 独立窗口核对欢迎页、点击后八步、停止安装、第 4 步密码框和第 5 步已有服务预选、切换与添加。新版实点「下一步」保留原模型，进入第 6 步后点「发送」。本机离线模型实际回复，向导显示回答、写入完成版本并自动进入工作台。重开直接进入已连接的首页，最近对话不出现该问候。未重跑自动化，云端账号完整授权及回复待验。见[本轮验证与限制](../desktop-setup-20261230.md)。[Windows 11 ARM64 实测](../windows-desktop-utm-20261230.md)中，x64 客户端安装并启动，首次安装 Hermes 时第 2 步失败，点击「重新检查」退回第 1 步并受阻。手动补齐依赖、Webapp 并调整测试模型配置后，原应用完成真实问候与保存，退出再开能自动回到首页。重启 Windows 后仍需点一次「启动并连接」。全新安装未通过。

## 多文件标签的内存与恢复

2026-12-30 · FILE-30 / R-FILE-14 / F17。近期 4 个文件保留编辑器，另行保护未完成的修改。16 个相关测试文件共 242 项、类型检查和生产构建通过。隔离浏览器验证了保存、回收、外部追加和切回恢复，两轮 macOS Electron 离屏测试中 30 份 Markdown 只保留 4 个编辑器。全量回归和未测范围见[分层记录](../file-tabs-memory-20261230.md)。

## 打开并连接 DayDayOS

2026-12-30 · AUTH-01～03、DESKTOP-01～03 / R-AUTH-01 / A06。首次连接只显示当前一步。定向前端 204 项、插件入口 5 项通过。已验证隔离 macOS Electron 从停机到可见 BOT、浏览器分流与原地重试，已生成 macOS 测试包。全量 22 项失败，其中 21 项与历史复现记录一致，另 1 项单跑通过。Windows 实机与系统唤起待验。[本轮结果与限制](../../proposals/daydayos-connection.md#证据与限制)。

## 在新对话中分支

2026-12-30 · CHAT-26 / R-SES-11 / S17。范围为本地 Web 生产构建和隔离的 DayDayOS 会话列表插件。

- STATIC / CONTRACT：类型检查及本次差异空白检查通过。只读核对 Hermes v1.1.2 的 [消息边界](../../../src/features/chat-messages/MessageList.tsx)、`session.mutate` 和原生回执。按 profile、持久化会话 ID 和选定回复的行 ID 创建子会话。请求超时且结果未知时，同一身份在同一回复重试核对原请求。
- AUTO：[分支接口](../../../tests/branch-api.test.ts)、[消息操作](../../../tests/message-actions.test.tsx)、[会话导航](../../../tests/App.session-management.test.tsx)和聊天、分页、草稿、工作区等共 23 组 309 项通过。初跑侧栏改名用例在弹窗恢复可访问性前查找区域，改为等待该区域和按钮出现后通过。Python [聚合会话](../../../tests/plugin/test_sessions_api.py) 7 项通过，覆盖多级分支、旧库、子代理、损坏标记、隐藏行和分页。
- BUILD / WEB：`npm run build -- --outDir <临时目录>/web` 完成。ego-browser 访问 Vite preview `http://127.0.0.1:49067/#/sessions/default/branch-test-20261230`，使用独立 HOME 和 Hermes 运行目录。上游仅限回环网关 48677，本机模型 48678 回显测试输入。新建对话、持久化、原生历史、会话列表和恢复使用真实 Hermes。
- BROWSER / LIVE：初验从第 2 轮开分支、续聊成功，但刷新只列 1 个会话。定位到聚合接口只选根记录，修正后仅在隔离服务加载新版插件。刷新后从列表重开原对话和分支，验证父草稿留在原处、子输入框为空，双方追加相互独立。390 × 820 触屏模拟下，从 #2 第 2 轮再次开分支，页面无横向溢出。
- 原生回读：父会话保留全部 6 条并追加 2 条；#2 继承前 4 条并独立追加 2 条；#3 仅继承前 2 条；#4 从 #2 继承前 4 条。分支点后的消息互不串入。全局和 default 列表均返回 4 条。
- AT 边界：项目、目录、跨 BOT、未保存文件保护、超时断线与并发交互仅有部分自动或静态覆盖。真实用户数据、外部模型和桌面端未参与。此轮未发布到常用服务，现有旧插件更新前可能无法在列表重开分支。沿用[开发与契约](../../../../tools/guides/development-and-contracts.md)、[浏览器验收](../../../../tools/guides/browser-verification.md)和[维护与证据](../../../../tools/guides/maintenance-and-evidence.md)。

## 消息编辑与复制

2026-12-30 · CHAT-25 / R-SES-10 / S16，含 CHAT-12 模型菜单修复的 macOS 交付。

- STATIC：类型检查和本次代码差异空白检查通过。CONTRACT：只读核对本机 Hermes Desktop v1.1.2 的 user-message、assistant-message、rewind 与 methods_prompt。DayDayOS 编辑后通过原输入框追加，保留后续消息，未调用历史截断。
- AUTO：[消息操作](../../../tests/message-actions.test.tsx)、ChatView、chat-message-renderer、user-message-reading、GroupChatView、ChatView.commands、context-usage、ChatComposer、App.composer、message-reading-scroll、chat-message-projection 共 11 组 122 项通过。覆盖回填聚焦、修改后主动发送、草稿附件保护、提问与材料分离、合并回复、流式隐藏、复制失败重试。
- BROWSER：ego-browser 在临时回环页面 127.0.0.1:48736 使用 esbuild 打包的 ChatView，440px 宽，隔离示例消息。按钮位于气泡下方 3px，复制回复出现成功提示，编辑回填获得焦点，已有草稿时编辑禁用。后续微调按钮显隐和窄栏换行后已重跑自动测试。未在用户会话内发送消息。
- BUILD / DESKTOP：npm run desktop -- --build-only 完成网页、插件组装、macOS arm64 打包和本机签名。确认活动任务及子代理结束后，备份旧包并正常退出，安装到 /Applications/DayDayOS.app 并启动。codesign --verify --deep --strict 通过。新进程在 127.0.0.1:5181 提供的脚本与样式同本轮构建逐字节一致，SHA-256 前 16 位为 b6c4240f1c700557 和 d7962180eeab0f7b。
- LIVE / AT：原工作区内的真实模型切换、历史提问重发、系统剪贴板内容读回、群聊实机及触屏待验。工具沿用[维护与证据](../../../../tools/guides/maintenance-and-evidence.md)和[浏览器验收](../../../../tools/guides/browser-verification.md)。

## 模型菜单裁剪

2026-12-30 · CHAT-12 / C02。STATIC 通过类型检查。AUTO 通过 ChatView.commands、context-usage、ChatComposer、App.composer 四组共 55 项。BROWSER 使用 ego-browser 及本机临时页面（127.0.0.1:48735），esbuild 打包当前 ComposerSettings，模拟模型目录。245px 裁剪栏中，310px 菜单两侧均可命中，30 项列表可滚动，搜索可筛至单项，放大层中菜单可见。浏览器自动按键首次未关闭菜单，聚焦搜索框派发 Escape 键盘事件后关闭并回焦。CONTRACT、LIVE、AT、完整应用构建和用户原工作区复测未执行。

**2026-12-30 · Windows 图标与文件错误**　源码、Web 和插件构建已验证，Windows 桌面安装与现场复测待做。见[本轮结果](../win-icon-file-errors-20261230.md)。

**2026-12-30 · DayDayOS Doctor**　已补充原生 Windows 的 [PowerShell 命令验收](../daydayos-doctor-powershell-20261230.md)。脚本和指引已交付，新窗口、用户 PATH 修复与真实 Agent 调用尚待 Windows 实测。

**2026-12-29 · Desktop 本机认证**　AUTH-01 补充本机免登录时的窗口会话认证，Web 和远程连接沿用 Hermes 原有认证方式。实际验证与部署范围见[本轮记录](../local-webapp-auth-20261229.md)。

**2026-12-29 · 本机读取与 Hermes 保存**　当前源码中，FILE-38 要求 HTML 完整预览，FILE-39 由 Desktop 直接读取经授权核对的本机文件。所有端的普通文本由 Hermes 保存，上限 8 MiB。FILE-36、FILE-37 区分本机与远程预览，符合条件的本机 PPTX 手动上传至 Hermes 更新原件，原件和导出结果各限 100 MiB。实际部署和核对结果见[本轮记录](../html-full-20261229.md)。

**已安装录屏版**　这个中间版本仅对本机 HTML 提供不限大小的直接读写，PPTX 由 Desktop 直接写回。保留[此前 PowerPoint 验证](../ppt-react-20261229.md)、[大文件预览](../ppt-large-20261229.md)和[首轮结果](../ppt-preview-20261229.md)作为历史证据。

**2026-12-28 · 独立装机**　[DayDayOS Doctor](../../../skills/daydayos-doctor/SKILL.md) 可从没有 Node 和 Python 的电脑开始检查，明确先验收 Hermes、再装插件、确认加载后再编译。[本次验证](../daydayos-doctor-bootstrap-20261228.md)限于离线检查与对话。未改动运行中的后端。

**2026-12-16 追加：数据库关联改为链接写法**（FEATURE:DB-12，R-DB-06）。`.dbase` 的关联写成 `[显示内容](路径 "id:编号")`，应用内改名同步、应用外改名按编号找回；插件 0.3.1 已装进本机；typecheck、插件 87 项、前端全量 1432 通过 / 14 跳过、build 通过。真实环境结果见[实现结果第七节](dbase-results.md#七关联改为链接写法)。

**2026-12-16 增量：`.dbase` 数据库**（FEATURE:DB-01～11，需求 R-DB-01～05）。已实现并装进本机（插件 0.3.0）；typecheck、插件 81 项、build 通过；前端全量限 4 并发时 1427 通过 / 0 失败 / 14 跳过（默认并发在高负载下有一个已有用例超时）；隔离项目里主要操作实测通过，部分细项未在浏览器点过。详见[实现结果](dbase-results.md)。

**2026-12-16 增量：文档存储与管理层（第一层）**（FEATURE:DOC-01～17，需求 R-DOC-01～10，场景 DOC-S01～09）。核心库、插件接口 0.2.0、命令行、前端接线以及文件树顺序与子文档展开、上移/下移与拖放、复制/回收对话框、引用面板已实现，STATIC / AUTO / BUILD 通过（插件 76 项、Vitest 1371 项通过 / 0 失败、typecheck、build、plugin 组装；含同日追加的自动认领同名文件夹 DOC-17）；**LIVE 与 BROWSER 部分通过**：插件 0.2.0 已装进本机真实 Hermes 并重启，在一个隔离 QA 项目里走通补编号、文件树折叠/换序（含真实指针拖放）、复制、回收确认、外部改名跟随、重复编号处理、`@` 引用补编号和过期路径更新，真实验收发现并修复了“项目顶层文件夹被接口拒绝”（见[第五节](document-storage-layer-results.md#五真实-hermes-与浏览器验收2026-12-16)）；**AT 未执行**；应用内移动/改名对话框、点开失效链接按编号找回、非空反向链接、性能、多进程与长时间运行未在真实环境验；`.dbase` 未开始，正文链接状态标记、编辑页内子文档区、自动改动回退未做。**本机现已装着 0.2.0：之后第一次打开任何项目，里面没有 `_id` 的 `.md` 都会被补一行。**详见[实现结果](document-storage-layer-results.md)。根 `AGENTS.md` 的数据边界补充句待用户确认。

**2026-12-09 Hermes Agent `v1.0.0` 适配与源码红线对齐**，详见[适配说明](../hermes-v1-0-adaptation-20261209.md)与[RESULTS](../RESULTS.md)：
- `~/.hermes/hermes-agent` 已还原为纯正上游 `v1.0.0`（`2e0157dd93`，0 本地修改），并在根 [AGENTS.md](../../../../AGENTS.md) 明确严禁修改任何 Hermes 源码；此前核心补丁 `context_references_v1` 已回滚，未修改上游下 `CHAT-22` 自动退回 `CHAT-21` 长消息折叠。
- 完成 Desktop 共享层重同步（42 文件 0 差异）与 v1.0 适配：`catalog-service.ts` HTTP `410` 降级与 `McpPanel` “发现” 自定义 MCP 引导、`commands.catalog.retired` 退役斜杠命令拦截、`native-transcript.ts` / `MessageList.tsx` 转录投影与通知分组修复、`domain-api.ts` `pagination.has_more`，并修复 `UserRefText.tsx`、`LiveCodeEditor.tsx` 与 `DraftBotAvatarPicker.tsx`。
- 最终验证：`npm run sync:hermes -- --check` 通过；`npm run typecheck` 通过；`npm test` **111 文件通过 / 1 跳过（`DepartmentManager.test.tsx` 14 项），1311 通过 / 14 跳过，0 失败 / 0 未捕获异常**；`npm run test:comments-upstream` **21 文件 536 通过**；`npm run test:plugin` **10 项通过**；`npm run build`、`npm run plugin` 与只读 `127.0.0.1:9120` 网关健康/插件路由探针通过。真实登录聊天与浏览器走查本轮未执行。

---

2026-11-27 增量：**沉浸工作区实时编辑**（FEATURE:FILE-10 / R-FILE-07 / F10）。已接线，typecheck、build 与同步引擎 20 项、App 集成用例通过；真实 Hermes 写盘、浏览器与 Windows/Electron 未验证，见[本轮记录](live-file-editing-20261127.md)。

2026-11-27 增量：**沉浸工作区 Markdown 实时预览**（FEATURE:FILE-11 / R-FILE-08 / F11）。已接线，typecheck、build、定向 38 项通过；全量 1115/1177（62 项为此前已有失败）；浏览器与真实 Hermes 写盘未验证，见[本轮记录](markdown-live-preview-20261127.md)。

2026-11-21 当前界面增量：**BOT工作台默认SOUL，记忆、日记与其它根文件分为独立栏目；记忆优先`MEMORY.md`/`USER.md`，nested记忆属于profile-local；日记只收合法`journal/YYYY-MM-DD.md`且最新优先；全局文件、BOT文档、技能文件、项目、会话与沉浸统一到唯一`FileWorkspacePanel`。** 对应新增FEATURE:BOT-14 / R-BOT-10 / B11，并收敛BOT-12 / R-BOT-08 / B09，见[BOT文档栏目](bot-document-tabs-20261121.md)与[技能记录](skill-file-workspace-20261121.md)。代码、路由和测试源码已同步；按用户要求，最终统一AUTO、类型检查、构建、LIVE、浏览器和AT验收尚未执行，本页不把本轮写成已经验收通过。

同日 BOT 入口最终收敛为“目录卡片 → 浅色名片预览 → 统一查看详情 → 全屏管理工作台”。名片只保留身份、职责、真实模型/技能/会话、BOT ID 和“开始聊天 / 查看详情”；工作台默认SOUL并继续承载记忆、日记、文件、工作空间、技能、项目、设置、任务和连接。对应FEATURE:BOT-13 / R-BOT-09 / B10，见[BOT名片与工作台记录](bot-preview-dialog-20261121.md)。同日还完成「快速访问」命名、技能文件工作区与项目文件/文件夹混排，分别见对应同日记录；这些结果均受统一测试未执行边界约束。

上一交付增量：**可信发送时材料、原问题与回复分层**，FEATURE:CHAT-22 / R-SES-08 / S14已按其版本的分层证据限定交付，见[对应报告](material-provenance-20261118.md)。工程当时通过86文件1147/1147测试项、typecheck/build；原生相关3文件44/44通过，基线HEAD`2bd378ed1b8d6bf2192cb26e0a55ff3091e6bd19`的补丁已应用并重启Gateway。[最终全量与构建](../evidence/material-provenance-20261118/verification-summary.json)、[真实用户行](../evidence/material-provenance-20261118/native-user-row-before-cleanup.json)及1280/1024[浏览器证据](../evidence/material-provenance-20261118/browser-1024-latest.png)分层保留。专用QA会话已删除并读取404；错误回复、未完成的成功回答、完整AT和真人效果没有改写成PASS。该结果不替代2026-11-21当前源码的统一回归。

三类产物当前位置：可运行代码与启动条件见[应用README](../../../README.md)、[架构](../../ARCHITECTURE.md)；产品和交互规则见[板块设计](../../DESIGN.md)、[技能文件工作区记录](skill-file-workspace-20261121.md)、[快速访问方案](../../proposals/quick-access.md)及[功能/需求/追踪](../../TRACEABILITY.md)；工具选择、测试和浏览器方法沿用[工具入口](../../../../tools/README.md)及对应指南，本轮未新增工具。

## 上一轮可信上下文交付快照

上一增量（历史）：**回到工作后核实对象与地点**，FEATURE:UX-08 / R-UX-06 / X09已完成分层限定交付，见[本轮报告](session-context-confidence-20261118.md)。冷打开未知不假空、已有路径保留、受控摘要GET失败后真实恢复并续稿；跨owner项目/目录各保实际归属。DF-01指定390动作40px、DF-02事实状态和DF-03管理取消DOM回焦限定关闭；当轮DF-04/DF-05仍开放，CW-01B后由2026-11-20材料增量限定关闭。

最终82文件1075个测试项、类型检查、构建、219源码与5181产物一致性通过；直接透传thread.loading的修正后完整重验，first旧版本与原始失败保留。空间15已释放、受控阻断清除、验收草稿清空；6个原生row及三份QA文件SHA不变，无本轮模型发送、文件保存或改名提交。受控传输失败不是后端业务故障，重试恢复后续稿是显式回输入，不能推广自动回焦、实体设备、全AT或真人成果。

三类产物已同步：运行与依赖见[应用README](../../../README.md)、[架构](../../ARCHITECTURE.md)；五层方案和功能→需求→测试→结果见[文档索引](../../README.md)；真实冷载、受控故障与工具生命周期方法见[工具入口](../../../../tools/README.md)、[浏览器指南](../../../../tools/guides/browser-verification.md)。下方仅为历史快照。

## 上一轮讨论层级交付快照

上一增量（历史）：**短窗口优先继续讨论**，FEATURE:UX-07 / R-UX-05 / X08已完成已加载后代表任务的限定交付，见[本轮记录](discussion-focus-20261118.md)。单聊核对完整cwd/身份后返回原消息附近续写，群和跨owner项目/文件分别验证；管理和异步异常入口保留。MR-02原重叠序列确实捕获旧多栏chat尾帧，仍保持文件任务，已知compact窗口限定关闭。当轮CW-01B及DF-01/02后续分别处理。

最终80文件1026个测试项通过，typecheck/build与216文件/5181预览一致性通过，浏览器后源码无变化。空间14已释放；验收草稿清空、原生6行ID与三份QA文件SHA未变，没有本轮模型发送或原生写入。管理取消focus BODY、标题生成/unknown主要AUTO、极长名称组合、真人成效及实体设备/完整AT均保留边界，不称全站全部状态通过。

三类交付物已同步：代码和启动条件见[应用README](../../../README.md)、[架构](../../ARCHITECTURE.md)；五层方案与功能→需求→测试→结果见[文档索引](../../README.md)；工具选择、同任务对比与真实重叠输入验收见[工具入口](../../../../tools/README.md)、[浏览器指南](../../../../tools/guides/browser-verification.md)。当前证据、清理与版本统一归档本轮报告；下方仅保留历轮快照。

## 上一轮任务连续性交付快照

上一增量（历史）：**窗口变化后继续当前任务**，MR-01按明确操作结束后的代表旅程限定关闭；当轮MR-02与CW-01B仍开放，后由各自专项限定处理。五层取舍、X07旅程和证据见[本轮记录](task-continuity-20261118.md)：主动目标优先，不猜注意力或一律滚最新。最终78文件1000/1000、类型检查、构建及212文件/预览核对通过；普通会话、项目及沉浸代表链和局部键盘已验，空间13已释放。首轮AUTO失败及沉浸重叠事件失败保留，不称真人成效、全设备/全AT或所有时序通过。

该历史轮次三类产物已同步：运行与依赖见[应用README](../../../README.md)和[架构](../../ARCHITECTURE.md)；五层设计、功能/需求/测试与结果见[文档索引](../../README.md)；实际输入、初载/resize和重叠事件的工具方法见[工具入口](../../../../tools/README.md)及[浏览器指南](../../../../tools/guides/browser-verification.md)。验收用专用材料由shell先创建，浏览器编辑未保存、无新模型发送，验收草稿已清空、原生6个row及新旧材料SHA未变，详情见本轮交接；不笼统称零文件写入。

## 上一轮长消息阅读交付快照

下段保留当轮结果；其中“当前/本轮”只指该历史增量。

上一增量（历史）：**回到讨论的查看—核验—返回—继续**，CW-01A按限定证据关闭。权威入口为[message-reading-20261118](message-reading-20261118.md)：76文件961/961、构建与209文件/预览核对通过，648字符公开原文复制一致，代表尺寸/局部键盘完成，空间12已释放；首次全量失败与未确认根因保留。当轮CW-01B仍开放，现已由[本轮材料记录](material-provenance-20261118.md)限定关闭。用户理解收益没有真人研究结论，不称全设备/全AT通过。

以下2026-11-18“继续这项工作”结果是上一增量事实，保留原证据，不代替当前源码验收。

2026-11-18 上一增量为**继续这项工作**：独立详情、Markdown阅读、当前文件加入草稿和小屏工作区已接线。最终全量74文件933/933，TypeScript与生产构建通过；204文件版本及预览一致性已核对，指定真实引用和文件保存已回读，代表尺寸/局部键盘已验、浏览器空间已释放。完整证据及限制见[当轮记录](continue-work-20261118.md)，不外推全部场景。当时发现原生附带上下文全文挤占讨论区，后续长消息阅读增量处理可逆阅读，可信语义分层仍开放。更早[首页与输入打磨](product-polish-20261118.md)保留。

三类交付物：可运行代码与启动条件见[应用README](../../../README.md)和[架构](../../ARCHITECTURE.md)；五层方案、功能、需求和测试链见[文档索引](../../README.md)；工具与验收规则见[工具入口](../../../../tools/README.md)和[浏览器指南](../../../../tools/guides/browser-verification.md)。本轮没有新业务库或新工具。真人任务成效、全部设备/读屏及原生新会话首发引用不因已有证据自动记为通过。

## 2026-11-17 历史交付记录

以下“已完成/已关闭”与797项结果均属此前增量，不能覆盖本轮未验或失败项。

后续 U9 已改为在 BOT 卡片和分组标题就地编辑。本页下方保留当时的界面、问题与证据，当前 D01–D10 对应的操作见[分组编辑验收](inline-groups.md)。

本页记录功能交付当时的结论。同日晚间的[系统诊断](../system-diagnosis-20261117.md)另有全量复跑、故障复现及当前修复优先级。部门移动和其他连续操作的逐步证据见[小功能闭环复核](scenario-closure-review.md)。下列端口为当时使用的本地入口，体验时需启动相应服务。

2026-11-17。本轮代码、测试、构建和集中界面验收已完成。体验入口：http://127.0.0.1:5180/#/bots 。生产构建预览：http://127.0.0.1:5181/#/bots 。两者均连接本机 Hermes 原生后端。

## 已交付

- BOT 目录使用紧凑卡片，展示真实技能数量、普通会话总数、默认模型及部门，配置文件路径不再占据主要信息区。
- 部门管理包含创建并分配成员、分配到已有部门、移动、移出、改名和解散。归属使用 Hermes 原生 metadata，保留其余字段并校验版本；空部门和排序仍受原生同步能力限制。
- 新建 BOT 可设置名称、职责和默认模型；个人页可修改显示名、简介、默认模型，并进入已有的文件、工作空间、技能、任务和连接栏目。
- 会话顶部支持手动改名、重新生成标题、归档/恢复和确认删除；归档列表独立，定时任务记录仍不混入普通会话。删除后旧历史和草稿不会被返回导航或迟到请求复活。
- BOT、项目、连接器栏目保留各自导航位置；项目、目录、文件与聊天使用全高分栏；文件草稿与会话操作草稿分别保护。

## 最终检查

| 检查 | 实际结果 |
| --- | --- |
| 全量自动测试 | **67 个文件，797 项通过，0 失败，0 跳过**。见[最终 JSON](../evidence/bot-directory/final-fixed-vitest.json)和[日志](../evidence/bot-directory/final-fixed-tests.log)。 |
| TypeScript 与生产构建 | `npm run build`（先运行 `tsc -b`）通过，见[构建日志](../evidence/bot-directory/final-fixed-build.log)。有 bundle 大小优化提示，不是失败；本轮未宣称性能基准达标。 |
| 源码与预览一致 | 180 个源码/测试/构建配置文件；文件修改时间均早于最终测试开始。预览 HTML/JS/CSS 与 dist 逐 SHA256 相同，见[最终核验](../evidence/bot-directory/final-verification.json)。 |
| 真实 BOT 与会话 | UI 新建专用 BOT → 保存显示名和简介 → 原生回读 → 真实回复 `LITE_FINAL_OK` → 手动改名 → 归档（only=1、exclude=0）→ 恢复 → 删除（两清单均为0）。[资料回读](../evidence/bot-directory/final-rpc-profile-readback.json)、[恢复结果](../evidence/bot-directory/final-session-restored.json)、[删除结果](../evidence/bot-directory/final-session-deleted.json)。 |
| 导航与文件草稿 | 项目 `.gitignore` 只编辑内存草稿；离开取消后 URL 与草稿保持，随后取消编辑，未保存文件。BOT/项目主导航恢复文件和栏目，沉浸进入/退出仍保留项目和文件。[普通项目图](../evidence/bot-directory/final-project-wide.png)、[沉浸图](../evidence/bot-directory/final-project-immersive.png)。 |
| 连接器操作 | 读取66项官方 MCP 目录；Airtable 表单未提交，Tab 往返保留表单、离开取消保留当前位置；取消添加后主导航恢复市场。已有 Microsoft Learn 的管理入口能定位已连接项，取消删除保留、确认删除后原生清单只剩原有 Notion。[清理读回](../evidence/bot-directory/final-mcp-cleanup.json)。 |
| 独立 UX 审查 | 专门的用户体验 Agent 实际查看9张代表性截图，覆盖1440与390宽度、BOT/部门/设置、聊天、项目及连接器。指定画面没有 P0/P1；2项手机密度改进记录为 P2。见[逐图报告](final-ux-review.md)。 |

本轮先完成代码/协议检查、单元和 App 集成测试，再集中做一次最终浏览器验收。实际页面发现新 BOT 的原生 `display_name` 为空时会隐藏名称，已按 Desktop 的 `ui_meta['hermes-bots'].title` 优先规则修复，增加6项测试，并重新完成全量测试及构建。此前测试失败和修前截图保留，没有将局部测试数量相加冒充全量结果。

## 数据清理

- 本轮临时 A/B 部门均已解散；assistant、content-ops、content-research 回到未分组。原有 namespace 其余内容与基线一致；原生版本计数自然递增，空归属表现为 null。
- 本轮新建的专用会话与 `lite-qa-20261117-final` BOT 已清理。原有16个 BOT 完整保留，刷新后的目录没有本轮临时 BOT/部门。[BOT 清理](../evidence/bot-directory/final-profile-cleanup.json)、[目录核对](../evidence/bot-directory/final-directory-cleanup.json)。
- 前次 Microsoft Learn 测试连接已清理；原有 Notion 未删除或修改。此前明确保留的第8轮 QA 会话、群和文件沿用原安排，没有额外删除。
- 浏览器验收已结束，保留生产预览页面供体验；没有操作其他用户标签页。

## 适用范围

当前交付为本机 Web App 基础版本。原生账号托管连接仍返回未启用，因此没有宣称外部 OAuth 登录/授权成功；统一 MCP 市场与管理可用。完整辅助技术认证、所有第三方服务连通性及公网运维不在本次通过声明中。

本轮未添加独立 Desktop 安装包、BOT 删除/克隆界面、项目全量 CRUD、群成员编辑/解散、看板任务编辑或技能市场安装。文件和部分配置写入受原生事务能力限制；已有冲突、失败保稿与未知结果处理，不宣称跨客户端原子事务。项目成员仍是唯一自有持久化业务关系。

全部需求和测试场景见[44项需求](requirements.md)、[80项场景矩阵](test-matrix.md)；本轮增量与有效历史证据的对应见[最终门槛](final-gates.md)。
