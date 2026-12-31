---
_id: 01MA13XNXJ2SPJ8J
---
# 交付检查与历史门槛

[Windows Desktop 与助手 AI 服务检查](../windows-desktop-base-bots.md)中，Windows 11 ARM 本地同名库的打开、编辑、重启恢复和两种全屏退出操作已验证。助手导入已核对本机无密钥服务，未使用真实付费账号。保存模型后误报失败的修订还缺桌面点击复测。完整首装仍受第 3 步限制。独立客户端的通过结果不能代替内置运行环境的安装包验收。

2026-12-31 · [桌面运行包核验](../desktop-runtime-20261230.md)涵盖 Mac 本地实测。内置运行环境的 Windows 和 Linux 安装包、远端 Actions 和发行签名未验，现有自动化有失败，不能据此发布。

Desktop 斜杠命令 · [逐项对照与验证](../desktop-slash-results.md)　类型检查和前端生产构建通过。定向回归 23 个文件 321 项通过，随后 5 文件 105 项复测通过。开发中的全量回归 2038 项通过、66 项失败、14 项跳过。浏览器与真实写入待验。


2026-12-30 · [输入框与首条命令](../composer-native-20261230.md)已完成定向自动化与前端构建。全量回归仍有失败，浏览器和真实服务待验。

2026-12-30 · [桌面首次设置](../desktop-setup-20261230.md)已在 macOS 独立环境跑通已有模型、用户点发送、本机真实推理与回复、自动保存、自动进入和重开。模型不能回答时未记完成。[Windows 11 ARM64](../windows-desktop-utm-20261230.md)上 x64 安装包能安装和启动，干净系统上第 2 步失败后无法通过向导续装，补齐依赖后还遇到第 4 步缺失 Webapp、已保存的本地服务被误判。全新安装未通过。人工处理后的真实对话、完成标记、应用重开已验证。重启 Windows 后仍需点「启动并连接」。新版自动化、原生 x64 Windows 和云端账号授权及回复仍待验收。

2026-12-30 · [文件标签内存与恢复](../file-tabs-memory-20261230.md)已完成定向检查、Web 构建、隔离浏览器和 macOS Electron 组件测量。尚未测量 Windows 安装包、连接真实 Hermes 的完整桌面进程或辅助技术操作。

2026-12-30 · [打开并连接 DayDayOS](completion.md#打开并连接-daydayos)的验收止于工作台显示已连接且能看到自己的 BOT。隔离 macOS 窗口已通过，Windows 安装与唤起尚未实机验收。全量回归仍有失败，详见[本轮证据](../../proposals/daydayos-connection.md#证据与限制)。

2026-12-30 · CHAT-26 已通过定向回归、Web 构建和隔离 Hermes 分支续聊实测。详见[在新对话中分支](completion.md#在新对话中分支)。

2026-12-30 · CHAT-25 与 CHAT-12 已完成 macOS 桌面版构建、安装与启动校验。[本轮记录](completion.md#消息编辑与复制)列出定向测试、隔离浏览器和用户现场验收边界。

2026-12-30 · CHAT-12 模型菜单已通过组件与隔离浏览器检查，现场验收范围见[结果](completion.md#模型菜单裁剪)。

## 2026-12-30 文件与图标

[F16](test-matrix.md#f16) 的模拟和构建结果见[本轮记录](../win-icon-file-errors-20261230.md)。Windows 实机任务栏与用户原项目打开仍待验收。

## 2026-12-30 Doctor 的 Windows 验收

[DOCTOR-13～16](test-matrix.md#doctor-13至16)要求在用户常用的新 PowerShell 中直接运行目标 Agent。静态检查和离线对话不能替代 Windows 实测，详见[本轮记录](../daydayos-doctor-powershell-20261230.md)。

## 2026-12-29 Desktop 本机认证

按 [A05](test-matrix.md#a05) 核对本机静默认证的触发条件、有效会话复用、失败恢复及凭据隔离。单独检查 Web、远程和强制登录环境未触发本机 CLI。真实登录、外部账号回跳和桌面安装验证以[本轮记录](../local-webapp-auth-20261229.md)为准。

## 2026-12-29 本机读取与 Hermes 保存

- 按 [F14](test-matrix.md#f14) 及 [F15](test-matrix.md#f15) 逐端核对完整 HTML、截断时不显示片段、本机授权、二进制读取、音视频 Range 和普通文本 8 MiB 写入边界。实际保存必须从原路径读回。
- 按 [F12](test-matrix.md#f12) 和 [F13](test-matrix.md#f13) 分开核对本机大文稿读取、远程分级预览、放映、编辑资格、原件和导出结果 100 MiB 边界、Hermes 上传及写后核对。冲突或未知回执不自动再传。
- [本轮验证](../html-full-20261229.md)分别记录源码、实际部署和未覆盖项。已安装录屏版的 HTML 与 PPTX 直接写回只属于中间版本。[此前 PowerPoint 测试](../ppt-react-20261229.md)不覆盖新的上传流程。

## 2026-12-28 独立技能

[Doctor 首轮装机检查](../daydayos-doctor-bootstrap-20261228.md)覆盖技能结构、脚本和受限对话。未在新机完整安装、实际登录、重启、构建或发消息。保留[前轮应用退出登录文案断言失败](../daydayos-doctor-20261228.md)，分开判定应用发布条件。

## 2026-12-09 Hermes Agent v1.0.0 适配与源码红线门槛

详见 [Hermes v1.0.0 适配说明](../hermes-v1-0-adaptation-20261209.md)：

| 层级 | 门槛结果 |
| --- | --- |
| SOURCE RED-LINE | `~/.hermes/hermes-agent` 纯净 `v1.0.0`（`2e0157dd93`，`git status --short` 空）；原 `context_references_v1` 核心补丁已移除，纯净上游下 R-SES-08 退回 R-SES-07（CHAT-21），其 2026-11-20 补丁期 LIVE/BROWSER 证据保留为历史快照 |
| VENDOR / TYPE / BUILD | `npm run sync:hermes -- --check`（42 files, 0 differ）、`npm run typecheck`、`npm run build`、`npm run plugin` 与 `desktop/*.{mjs,cjs,js}` 语法检查全部 PASS |
| AUTO / PLUGIN | `npm test` 111 passed / 1 skipped（`DepartmentManager.test.tsx` 14 项历史跳过），1311 passed / 14 skipped，0 失败 / 0 未捕获异常；`npm run test:comments-upstream` 21 files 536 passed；`npm run test:plugin` 10 passed |
| LIVE / BROWSER | 只读探测 `127.0.0.1:9120/api/health`（`v1.0.0` `2e0157dd93`）与 `/api/plugins/daydayos/health`（`401 Unauthorized` 受鉴权保护）通过；R-CONN-02 对应内置 MCP 目录已在 `v1.0.0` 移除（HTTP 410），改以自定义 MCP 为准；完整登录浏览/聊天/写入端到端本轮未重跑 |

---

以下为此前各界面增量的历史门槛记录，原样保留不改写：

当前界面门槛：**FEATURE:BOT-14 / R-BOT-10 / B11、FEATURE:BOT-12 / R-BOT-08 / B09、FEATURE:NAV-05 / R-NAV-03 / N04与FEATURE:FILE-09 / R-FILE-06 / F09**。BOT工作台默认SOUL；记忆、日记与其它根Markdown独立，核心记忆优先、nested文档为profile-local，日记只收合法日期文件。六个文件入口统一到唯一`FileWorkspacePanel`，业务页不再直接装配`FileTree`/`FileEditor`。测试源码已同步，但按用户要求2026-11-21统一AUTO/TYPE/BUILD/LIVE/BROWSER/AT尚未执行，代码与文档完成不等同于门槛通过。见[BOT文档栏目](bot-document-tabs-20261121.md)、[技能记录](skill-file-workspace-20261121.md)与[快速访问/项目文件记录](quick-access-and-project-files-20261121.md)。

同日最终收敛 **FEATURE:BOT-13 / R-BOT-09 / B10**：目录卡片先打开浅色 BOT 名片，展示身份、职责、真实模型/技能/会话、BOT ID，并只保留“开始聊天 / 查看详情”；统一详情默认SOUL，Tab继续承载记忆、日记、文件、工作空间、技能、项目、设置、任务和连接。不保留概述封面、长页滚动或吸顶。最终AUTO、TYPE、BUILD与集中BROWSER尚未执行，见[BOT名片与工作台记录](bot-preview-dialog-20261121.md)。

上一交付门槛：**R-SES-08 / S14可信发送时材料、原问题与回复分层**，CW-01B按来源、持久化、刷新恢复与错误终态限定关闭，见[对应报告](material-provenance-20261118.md)。下表保留该历史版本结果，不替代当前源码。

| 层级 | 门槛结果 |
| --- | --- |
| CONTRACT | 原生`context_references_v1`生产者、版本、UTF-16区间与状态严格校验；3文件44项定向通过，补丁`git diff --check`通过。 |
| AUTO/BUILD | Lite 86文件1147/1147、typecheck及生产构建通过；大chunk提示保留。 |
| LIVE | 专用用户行`22837`持久化问题/材料/正文区间并在刷新后恢复；助手行`22838`为真实`model_not_found`，不是成功回答。 |
| BROWSER/AT | 1280与有效1024×640摘要/展开、无页面横溢、问题/回复/输入可达及材料按钮Enter开合有证据；完整Tab/读屏/缩放未验。 |
| 清理 | QA会话删除后原生读取404、界面396→395；TaskSpace 2正常结束且未保留页面。 |

CW-01C“选择可用模型后的真实成功回答”继续开放。错误回复、本地fixture、部分键盘或两种窗口尺寸不替代完整端到端或真人研究；DF-05/DF-06等其他历史缺口不因本轮关闭。

## 上一轮可信上下文门槛快照

上一增量门槛（历史）：**R-UX-06 / X09可信上下文状态**已按分层证据限定通过，见[本轮报告](session-context-confidence-20261118.md)。冷打开、已知路径、受控读取失败→恢复→显式回输入续稿、真实跨owner容器与目录均取得证据；cwd/发送/root优先级保持。DF-01指定40px、DF-02状态、DF-03管理取消DOM回焦限定关闭。

最终82文件1075测试项、类型检查、构建、219文件冻结和预览一致性通过；空间15与阻断结束，验收草稿清空、三QA文件SHA和6原生row不变。初版thread.loading接线修正及完整重验分别保留，不混版。

保留DF-04跨owner项目首发归属承诺、DF-05重试焦点BODY和CW-01B。null/缺字段/身份迟到、单独项目请求失败等主要AUTO；传输阻断非后端故障，焦点环、全Tab/读屏、软键盘、实际Mac/触控板/zoom和真人成效未全部验证。

## 上一轮讨论层级门槛快照

上一增量门槛（历史）：**R-UX-05 / X08 短窗口讨论层级**按已加载后代表旅程限定通过，见[本轮记录](discussion-focus-20261118.md)。真实单聊、群聊和跨owner项目/文件完成读线索→核对身份/地点→返回续稿；管理取消未提交，异常与unknown保留入口，相关失败/迟到组合主要限AUTO。

最终80文件1026个测试项、类型检查、构建、216文件冻结与预览核验通过。MR-02原重叠wheel立即resize确实触发已知compact窗口并保留editor，配套限定关闭；不是用settled序列代替。空间14结束、草稿清空、原生6行与三份QA文件SHA保持不变，无本轮模型发送/原生写入验收。

该历史轮次不阻断限定交付的保留项：CW-01B可信分层、DF-01触控尺寸一致性、DF-02初载加载/空值区分；管理取消焦点BODY、极长名称/多行异常组合、真人理解度、完整AT/软键盘/物理触控板和所有wide重排均未推广为通过。

## 上一轮任务连续性门槛快照

上一增量门槛（历史）：**R-UX-04 / X07跨尺寸任务连续性**按明确操作结束后的代表旅程限定通过，MR-01限定关闭；当轮MR-02和CW-01B仍开放，后由各自专项处理。权威[本轮记录](task-continuity-20261118.md)包含78文件1000/1000、构建、212文件/预览一致性、原生读取、普通/项目/沉浸连续阅读续写及空间13交接。初载、resize和主动切回分开取证，实际内容附近与原选区续写支持结论，非仅scrollTop相等。

真实stream/旧页并发、dirty离开取消及身份迟到组合本轮仍限AUTO；所有Tab、读屏、软键盘、物理Mac/触控板与真实zoom未验。原始999/1000的测试观察同步诊断与沉浸滚轮尾事件失败不改写为通过，等待事件结束的诊断条件不是用户操作要求，也不是生产修复。

## 上一轮长消息阅读门槛快照

下段保留当轮结果；其中“当前/本轮”只指该历史增量。

上一增量门槛（历史）：R-SES-07 / S13的长消息**查看—核验—返回—继续**，CW-01A按[本轮限定证据](message-reading-20261118.md)关闭。最终AUTO/构建/版本通过；真实QA公开文本复制、文末返回保稿与代表尺寸/局部键盘已验；复制失败和实时分页/流组合限AUTO。当轮CW-01B仍开放，现已由[材料增量](material-provenance-20261118.md)限定关闭。未以高度缩小、历史计数或40px阅读按钮推定全用户成效/全触控通过。

下段是上一增量事实，不是新源码最终门槛结果。

2026-11-18 上一增量见[继续这项工作记录](continue-work-20261118.md)：R-NAV-03 / N04、R-FILE-04/05 / F07/F08、R-UX-03 / X06及既有保存/返回场景。最终AUTO74文件933/933、TypeScript和构建通过；204文件版本与预览一致，指定引用发送与UI保存已回读，代表布局及局部键盘已验证、空间11已释放。其原生附带正文问题由后续长消息阅读增量处理；新会话首发引用、完整AT及真人成效未验，不将单个写入成功推广到全部条件。

上一轮[首页与输入打磨](product-polish-20261118.md)及原始失败保留。下文“已完成/已关闭”均为2026-11-17此前增量的历史结论。

## 2026-11-17 历史检查门槛

后续 U9 已改为在 BOT 卡片和分组标题就地编辑。本页下方保留当时的界面、问题与证据，当前 D01–D10 对应的操作见[分组编辑验收](inline-groups.md)。

后续独立复测及开放问题见[同日晚间系统诊断](../system-diagnosis-20261117.md)。以下门槛与证据保留该次增量交付时的判断。

更新：2026-11-17。本次 BOT 目录/部门、新建及基本设置、会话管理、导航与连接 Tab 增量已完成代码、集成和集中界面验收，当前无未关闭 P0/P1。结论限于本页范围，不表示全部原生功能、全部外部授权或80个场景的每个状态均做过真实操作。

此前浏览器 hard stop 已结束：主代理按官方指引新建空间5完成集中验收，正常 finish 并保留 p1，无遗留控制阻碍。本次文档终审只读取归档证据，没有执行新测试、浏览器操作或增加范围。

## 最终权威结果

| 层级 | 最终结果与证据 |
| --- | --- |
| 自动化 | [final-fixed-vitest.json](../evidence/bot-directory/final-fixed-vitest.json)：67个测试文件、797/797通过、0失败、0pending。文件数取testResults长度，不把152个测试suite误当文件数。 |
| 构建 | [final-fixed-build.log](../evidence/bot-directory/final-fixed-build.log)：TypeScript与Vite生产构建成功。chunk体积提醒保留，不把构建成功当性能测量。 |
| 独立体验 | [final-ux-review.md](final-ux-review.md)：亲验9张代表截图，0个P0/P1、2个非阻断P2；含修后设置ready态与连接器窄屏图。 |
| App集成 | [8项管理集成](../evidence/bot-directory/app-management-pass.json)及最终全量覆盖跨BOT同ID、归档隔离、dirty、删除旧深链和迟到导航保护。此前失败日志继续保留。 |

实测发现的空`display_name`遮蔽BOT展示名问题已修为优先使用`metadata.title`，增加6项回归并包含于最终797项。删除旧链接永久loading/错误不可见问题也已修并回归。**当前仍需代码修复的确定阻断清单为空**，不再开启新审查轮。

## F1–F4最终结果

| 旅程 | 已完成行为与证据边界 | 状态 |
| --- | --- | --- |
| F1 BOT组织与资料 | 新建`lite-qa-20261117-final`，改显示名/简介并保存；[RPC回读](../evidence/bot-directory/final-rpc-profile-readback.json)确认title与部门归属，设置ready图与标题一致。部门创建/分配/改名/移出复用已有实测和完整AUTO；旧B部门本轮UI删除，assistant/content-ops/content-research归属恢复null。没有把每个模型选项重新在线写一遍。 | 本次闭环完成 |
| F2 普通会话管理 | 新BOT真实回复`LITE_FINAL_OK`；手改名、归档（only=1、exclude=0）、[恢复](../evidence/bot-directory/final-session-restored.json)及[删除](../evidence/bot-directory/final-session-deleted.json)完成。恢复后同一会话archived=false、2条消息；删除后普通/归档总数均0。删除取消、旧链接与迟到响应边界有App回归。 | 完成 |
| F3 跨模块继续工作 | 项目`.gitignore`仅在内存追加`LITE_QA_UNSAVED_ONLY`；跳BOT取消离开后URL/草稿保持，随后取消编辑且未保存。BOT↔项目恢复同一文件，沉浸进出完成；[普通项目](../evidence/bot-directory/final-project-wide.png)与[沉浸](../evidence/bot-directory/final-project-immersive.png)已独立看图。未改写用户文件，未另起无必要模型任务。 | 完成 |
| F4 连接与窄屏 | Airtable表单打开但未提交，Tab往返保稿、跳项目取消离开、取消添加后主导航恢复市场Tab；微软“管理配置”正确定位。微软先取消删除再确认删除，[原生清单](../evidence/bot-directory/final-mcp-cleanup.json)只剩原有notion。390px设置ready、连接器、部门和会话代表图已独立验收。 | 完成 |

创建/资料读回、会话和清理是实际原生行为；截图只证明呈现，不代替写入结果。模型费用确认、未知回执、部分失败等保留协议/组件测试，未人为制造实际付费或网络故障。

## 44项需求与历史证据的归属

[需求表](requirements.md)保留44个稳定ID；[80场景矩阵](test-matrix.md)是完整索引与建立时状态快照，不是本次80轮重复实测要求。相关代码未变化的第5–8轮证据继续有效，旧报告不改写。

| 需求组 | 当前关闭依据 / 边界 |
| --- | --- |
| R-DATA-01、R-DELIVERY-01 | 原生真源和唯一project member业务扩展保持；最终797项、构建与清理结果已归档。 |
| R-AUTH-01 | 保留认证AUTO与已登录实测；未穷举真实外部登录、过期和退出，不把旧边界作为本次新增P1。 |
| R-NAV-01/02、R-UX-01/02 | 当前App回归、F1–F4往返/dirty与9图代表验收；全读屏、全部设备和缩放不在通过声明内。 |
| R-HOME-01、R-SES-01–05、R-CMD-01/02、R-PROMPT-01 | 保留真实回复、最新页/折叠、标题、命令/技能和文件上下文证据，F2新回复完成；unknown admission仍引导官方端，不提供Lite丢弃入口。 |
| R-BOT-01–03/07、R-DEPT-01–05 | 新目录、创建、基本设置、部门管理由模块/集成AUTO、当前读回/清理及F1关闭。 |
| R-BOT-04–06 | 核心文件/工作目录/技能与先前核对版本一致，旧真实写入和配置边界证据保留；不冒称本次重做全部技能操作。 |
| R-SES-06 | 当前跨BOT管理回归及F2真实改名/归档恢复/删除完成。 |
| R-GROUP-01/02 | 保留官方双向同步、原生创建/回复刷新历史；本次未重发两端消息，不作废原证据。 |
| R-PRJ-01–03、R-BOARD-01 | 保留owner/member和精确boardSlug证据；F3补当前导航/文件/沉浸。不新增项目全CRUD或看板任务编辑承诺。 |
| R-FILE-01–03 | 保留真实写盘/冲突/cwd证据，F3补当前保稿和未写盘取消；前读检查不是原子CAS。 |
| R-CRON-01/02 | 保留原生创建/改名/本地运行/删除及只读记录证据，不重开计划或外部投递；未在线覆盖的停止组合据实说明。 |
| R-CONN-01–04 | 保留MCP添加/测试及协议证据，F4关闭最终Tab/取消/删除；托管连接与外部OAuth仍受原生开关、账号条件限制。 |

## QA数据已清理

- 旧B部门已UI删除，assistant、content-ops、content-research的sectionId/sectionName均为null，见[RPC回读](../evidence/bot-directory/final-rpc-profile-readback.json)。
- 本轮QA会话已删除，普通与归档列表均为空，见[删除记录](../evidence/bot-directory/final-session-deleted.json)。
- QA BOT原生DELETE成功，[最终名单](../evidence/bot-directory/final-profile-cleanup.json)恢复原16个BOT。此清理不代表Lite新增BOT删除入口。
- Microsoft Learn已移除、原有notion保留，见[清理记录](../evidence/bot-directory/final-mcp-cleanup.json)。
- [目录最终reload](../evidence/bot-directory/final-directory-cleanup.json)：16张卡，本轮QA BOT/部门标识不可见，无页面错误。
- 第8轮获准保留的QA会话/群/文件遵照原交接，不是本轮待清残留；用户项目文件本轮未保存修改。

## 保留边界与非阻断项

真实外部OAuth/托管账号未全面在线验收；完整辅助技术认证、全部设备、独立Desktop包及全原生CRUD均未承诺交付。BOT删除/克隆、群成员编辑/解散、项目owner迁移、看板任务编辑、技能市场和Desktop本地空组/排序保持边界。简介/model、文件、MCP安装的原生非原子性不被描述为跨客户端事务保证。

独立UX的2项P2仅为手机“+”占一行、连接器顶层当前栏目文字需横滚查看；任务入口可达，留作后续精修，不阻断本次关闭，不触发新修改或新验收轮。

**本次增量已关闭。** 最终交付汇总见[交付结果](completion.md)及[RESULTS](../RESULTS.md)；不扩称所有旧未测边界均已LIVE通过。
