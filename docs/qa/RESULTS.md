---
_id: 01MA13XN9EK5091Q
---
# 系统测试执行结果

[Windows Desktop 数据库与助手服务](windows-desktop-base-bots.md)记录 2026-12-31 Parallels 实测。本地同名库读写、重启恢复和退出全屏通过。测试助手已导入本机服务，复用后连接数仍为一条。模型已保存，修订后的成功提示待复测。第 3 步自动启用插件未通过，首次设置后半段在手动准备插件后完成。

## 2026-12-31 内置 Hermes 和旧资料保护

见[本机打包与桌面实测](desktop-runtime-20261230.md)。分别记录官方初始化、插件备份、旧资料比对、本地模型问候、后台重开和各平台验证边界。

Desktop 斜杠命令 · [逐项对照与验证](desktop-slash-results.md)　类型检查和前端生产构建通过。定向回归 23 个文件 321 项通过，随后 5 文件 105 项复测通过。开发中的全量回归 2038 项通过、66 项失败、14 项跳过。浏览器与真实写入待验。


## 2026-12-30 聊天输入框

[定向验证、全量失败与待测项](composer-native-20261230.md)覆盖 BOT 提及、文件夹选择、常用提示和新会话命令。

## 2026-12-30 桌面首次设置

[SETUP-01.1～.13](customer-acceptance/test-matrix.md#setup-01) 覆盖本机安装、远程连接、AI 服务选择、默认模型、示例对话和完成标记。[Windows 11 验收](windows-desktop-utm-20261230.md)单独记录 x64 安装包在 ARM64 虚拟机中的表现。全新安装未通过。人工处理后收到本地模型实际回复，重开应用直达首页，重启电脑还需启动工作台。[本轮分层结果](desktop-setup-20261230.md)区分隔离测试、真实 CLI、目标系统与用户账号验收。

## 2026-12-30 多文件标签的内存与恢复

[场景 F17](customer-acceptance/test-matrix.md#f17)覆盖 30 个文件、回收后重读、位置恢复及未完成编辑保护。见[分层验证与对照数据](file-tabs-memory-20261230.md)。

## 2026-12-30 打开并连接 DayDayOS

[场景 A06](customer-acceptance/test-matrix.md#a06)覆盖首次打开、服务停止、私有网页与密码登录、求助和恢复。见[分层结果与限制](../proposals/daydayos-connection.md#证据与限制)。

## 2026-12-30 Windows 图标与文件错误

[定向验证与限制](win-icon-file-errors-20261230.md)涵盖图标尺寸、窗口会话、读写和预览。

## 2026-12-30 DayDayOS Doctor

[Windows 命令验收](daydayos-doctor-powershell-20261230.md)记录脚本解析、离线检查、对话试用和待实测范围。

## 2026-12-29 Desktop 本机认证

[AUTH-01 本轮记录](local-webapp-auth-20261229.md)对应[场景 A05](customer-acceptance/test-matrix.md#a05)。定向 117 项通过。真实隔离环境验证了首次连接、稍后启动服务再重连、会话失效恢复和窗口外请求隔离。全量 23 项失败中，21 项在改动前复现，另两项单独复跑通过。macOS arm64 包独立构建，未覆盖已安装版本。

## 2026-12-29 Desktop 本机读取与全端 Hermes 保存

[本轮验证与限制](html-full-20261229.md)区分 [FILE-38 完整网页](customer-acceptance/test-matrix.md#f14)、[FILE-39 统一读取与保存](customer-acceptance/test-matrix.md#f15)及 [PPTX 经 Hermes 保存](customer-acceptance/test-matrix.md#f13)。已安装录屏版是中间版本，本机 HTML 不限大小直接读写，PPTX 由 Desktop 直接写回。该版本结果单独保留。

当前版本已单独完成 macOS arm64 打包和签名核验。289 项定向检查通过。全量 1853 项通过、14 项跳过、33 项失败，失败用例与上一轮相同。Web 已验证超限提示。隔离 Electron 窗口已验证本机大文件读取、101 MiB 样例放映、经 Hermes 保存文本与 PPTX 副本及阻止外部修改被覆盖。未在正式登录服务中保存。

## 2026-12-29 PowerPoint 查看器历史验证

保留 [FILE-36、FILE-37 预览、放映和原本机保存流程](ppt-react-20261229.md)、旧引擎的[首轮验证](ppt-preview-20261229.md)及[大文件确认与读取限制](ppt-large-20261229.md)。当前读取和上传规则以本轮记录为准。

## 2026-12-28 DayDayOS Doctor

[独立装机验证](daydayos-doctor-bootstrap-20261228.md)记录未安装运行时的启动、Hermes 验收、插件加载和技能选择。保留[首版检查与应用断言失败记录](daydayos-doctor-20261228.md)。

## 2026-12-28 Hermes v1.1.2 原生适配（代码阶段，未部署）

46 个同步文件 0 差异；当前类型检查通过；14 文件 120 个定向用例通过；两版本官方 Projects 与插件 API 隔离测试通过，真实数据 dry-run 预检 4 项目 26 条成员追加、0 项已识别阻塞。初始基线全量 48 失败，最终未重跑全量；按用户要求不重启 Gateway、不构建/打包 Desktop、不执行正式迁移。见[完整方案与证据](../proposals/hermes-v112-native-adaptation.md)。

## 2026-12-27 个性化头像渲染

[AVATAR-01 实测与限制](avatar-motion-20261227.md)覆盖分层跳动、眨眼、滚出暂停及系统减少动态效果。桌面试用包已校验，未替换运行中的版本。

## 2026-12-16 文档存储与管理层（第一层）

详见[实现结果](customer-acceptance/document-storage-layer-results.md)。**AUTO / STATIC / BUILD / PLUGIN 通过；LIVE（真实 Hermes）与 BROWSER 在隔离 QA 项目里部分通过（[第五节](customer-acceptance/document-storage-layer-results.md#五真实-hermes-与浏览器验收2026-12-16)）；AT 未执行。**

- `npm run test:plugin`：**76 项通过**（原 13 项 + `test_doc_store.py` 55 项 + `test_doc_api.py` 8 项；同日追加自动认领后的数字）；`test_doc_store.py` 另用系统 Python 3.10 跑 49 项通过。
- `npm test`：**115 个文件通过、1 个跳过；1371 项通过、14 项跳过、0 失败**（相对 2026-12-09 的 111 文件 / 1311 项，新增 `doc-store.test.tsx` 14 项、`doc-tree.test.tsx` 26 项及 `file-move`、`markdown-syntax` 共 3 项，其余为此后其它改动）。首次全量中 `App.session-management` 的一项偶发失败一次，单独运行三次与下一次全量均通过，原因未查明，见实现结果。
- `npm run typecheck`、`npm run build`、`npm run plugin`（含打包后从 `plugin-dist` 加载插件并运行命令行）通过。
- 真实 Hermes 与浏览器（2026-12-16，隔离 QA 项目）：补编号、文件树折叠/展开、上移/下移、真实指针拖放换序、整体复制、被引用时回收确认、外部改名跟随、重复编号处理、`@` 引用补编号、过期路径更新、四种宽度的版式均通过；验收中发现并修复项目顶层文件夹被接口拒绝、子文件夹里露出 `.index.jsonl` 两处问题；QA 项目与临时目录已清理，用户的 8 个真实项目未被触碰。
- 同日追加“自动认领同名文件夹”（DOC-17）：隔离项目里 LIVE/BROWSER 通过，见实现结果第六节。
- 未执行：应用内移动/改名对话框与点开失效链接的真实环境验收、非空反向链接、辅助技术、数千文件性能、多进程重复加载、长时间运行、同步盘与 Windows。

## 2026-12-09 Hermes Agent v1.0.0 适配、纯上游恢复与全量回归

详见 [Hermes v1.0.0 适配与源码红线说明](hermes-v1-0-adaptation-20261209.md)。本轮在不改动 `~/.hermes/hermes-agent` 任何源码的前提下完成：

- **上游与共享层一致**：`~/.hermes/hermes-agent` 已还原为纯正 `v1.0.0`（commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`，`git status --short` 为空）；`npm run sync:hermes -- --check` 校验 42 个官方同步文件 `0 differ`。
- **TypeScript 与构建**：`npm run typecheck` 通过；`npm run build` 生成 `dist/`；`npm run plugin` 组装 `plugin-dist/daydayos/`；`desktop/*.{mjs,cjs,js}` 通过 `node --check`。
- **自动化全量（AUTO / UPSTREAM / PLUGIN）**：
  - `npm test`：**111 个文件通过，1 个文件跳过（[tests/DepartmentManager.test.tsx](../../tests/DepartmentManager.test.tsx) 14 项因目录分组入口未接线而标 `describe.skip`）；1311 个用例通过，14 个跳过，0 失败，0 未捕获异常**。包含 v1.0 新增/修补用例以及对齐当前 UI 契约的 24 份回归套件。
  - `npm run test:comments-upstream`：**21 文件 536 项通过**。
  - `npm run test:plugin`：**10 项通过**。
- **只读 LIVE 探测**：本机 `http://127.0.0.1:9120/api/health` 返回 `version: "1.0.0"`, `commit: "2e0157dd930767521e3f9ed1a7f61a7b59a0576d"`, `auth_required: true`；`/api/plugins/daydayos/health` 返回 `HTTP 401 Unauthorized`（路由已注册并受鉴权保护）。完整登录后真实模型聊天与浏览器走查未在本轮重跑；原 `context_references_v1` 核心补丁已遵循红线回滚，纯净 `v1.0.0` 下退回 CHAT-21。

## 2026-11-21 BOT文档分栏与共享文件工作区（历史增量快照）

[BOT文档栏目](customer-acceptance/bot-document-tabs-20261121.md)覆盖BOT-14 / R-BOT-10 / B11：工作台默认SOUL，记忆、日记和根目录其它文件独立；`MEMORY.md`/`USER.md`优先，nested记忆属于profile-local，日记只收合法`YYYY-MM-DD.md`且最新优先。六个文件入口统一到`FileWorkspacePanel`，业务页不再直接装配`FileTree`/`FileEditor`。测试源码已同步，但用户要求本轮暂不测试，因此没有新的AUTO、TypeScript、构建、真实后端、浏览器或AT通过结论。

同日[技能记录](customer-acceptance/skill-file-workspace-20261121.md)覆盖BOT-12 / R-BOT-08 / B09：技能默认卡片网格，只有进入详情文件Tab后才显示真实目录并点击文件编辑。

同日[BOT名片预览记录](customer-acceptance/bot-preview-dialog-20261121.md)覆盖BOT-13 / R-BOT-09 / B10。最终方案改为目录卡片打开浅色名片，只保留“开始聊天 / 查看详情”，再由全屏工作台Tab承载文件、技能、项目、设置等管理内容；不保留概述封面或长页吸顶关系。用户要求本轮不执行统一测试，因此没有新增最终AUTO、类型检查、构建或浏览器通过结论。

## 2026-11-21 快速访问与项目文件混排（同日界面增量）

[本轮记录](customer-acceptance/quick-access-and-project-files-20261121.md)覆盖NAV-05 / R-NAV-03 / N04及FILE-09 / R-FILE-06 / F09。代码与规范已写到当前源码状态；用户明确要求本轮写完暂不测试，后续统一执行。因此当前没有新的全量、类型检查、构建、真实后端或浏览器通过数字，也不把开发过程中的临时观察写成最终证据。

## 2026-11-20 可信发送时材料（上一交付增量）

[本轮记录](customer-acceptance/material-provenance-20261118.md)对应CHAT-22 / R-SES-08 / S14，CW-01B按来源、持久化、刷新恢复与错误终态限定关闭。Lite最终[86文件1147/1147](evidence/material-provenance-20261118/lite-full-final.log)、typecheck和build通过；原生相关[3文件44/44](evidence/material-provenance-20261118/native-targeted-final.log)通过。真实用户行`22837`保存问题、材料、警告和`294..408`正文区间，刷新后Lite恢复结构；错误助手行`22838`为provider`custom`/`codex/gpt-6.1-sol`的`model_not_found`，成功回答列CW-01C开放。1280/1024摘要与展开、无横溢、输入可达和Enter开合已验；完整AT、成功模型回答与真人效果未验。QA会话删除后404、列表396→395，TaskSpace 2已正常结束。[结构化摘要](evidence/material-provenance-20261118/verification-summary.json)

## 2026-11-18 项目跨BOT讨论与重新发现（上一增量）

[本轮记录](customer-acceptance/project-bot-continuation-20261118.md)对应PROJECT-07 / R-PRJ-04 / J07，已按分层证据限定交付。最终86测试文件1138/1138测试项、typecheck/build通过；[独立审计](evidence/project-bot-continuation-20261118/verification-focus-final.md)确认226源SHA一致、7修改/7新增/0删除，DzTzEsH3/Cdqh7oIH及5181与dist逐字节一致。一次原生首发、回读、刷新后主动重新发现及短窗口续稿已按[最终浏览器记录](evidence/project-bot-continuation-20261118/browser-final.md)验证，QA新会话/项目已清理，旧六条消息和三份文件未变。DF-04限定关闭；当轮DF-05/DF-06/CW-01B仍开放，CW-01B后由2026-11-20增量限定关闭。首批1130/CitDHqiY及下方更早结果保留为历史，不混版。

## 2026-11-18 回到工作后核实对象与地点（上一增量）

[本轮记录](customer-acceptance/session-context-confidence-20261118.md)对应UX-08 / R-UX-06 / X09，分层限定交付。最终82文件1075测试项、类型检查、构建及219文件/预览一致性通过；冷载、受控GET失败恢复、跨owner核对、指定40px与管理取消DOM回焦已验。空间15释放，阻断/草稿清理、6row及三QA文件SHA不变。DF-01/02/03限定关闭；当轮DF-04/05与CW-01B仍开放，后续分别处理。first旧版本、定向失败及控制脚本条件不足记录保留，不混版或泛化全错误/设备/AT/真人成果。

## 2026-11-18 短窗口优先继续讨论（上一增量）

[本轮记录](customer-acceptance/discussion-focus-20261118.md)对应UX-07 / R-UX-05 / X08，已加载后单聊/群聊/跨owner项目与文件核对、返回续写的代表旅程限定通过。最终80文件1026个测试项、类型检查、构建及216文件/预览核验通过；空间14结束，草稿清空、原生6行与三份QA文件SHA不变，无新模型发送或原生写入。MR-02真实捕获原compact交叠尾帧后仍保editor，已知窗口限定关闭；原失败和RED保留。当轮CW-01B、DF-01/02仍开放，后续分别处理；管理取消focus BODY、完整AT/实体设备/真人成效未写为通过。测试项不是expect调用次数，净高增益只是辅助证据。

## 2026-11-18 跨尺寸任务连续性（上一增量）

MR-01“窗口变化后继续当前任务”按明确操作结束后的代表旅程限定关闭，[本轮记录](customer-acceptance/task-continuity-20261118.md)列出五层取舍与X07证据。最终78文件1000/1000、类型检查、构建和212文件/预览一致性通过；普通会话、项目、沉浸的真实读取与连续阅读/续写、局部键盘已验，空间13已释放。首轮999/1000及未确认生产成因的测试观察同步修正保留；当轮MR-02与CW-01B仍开放，后由各自专项限定处理。不外推真人成效、全时序/设备/AT。新编号FEATURE:UX-06 / R-UX-04 / X07。

## 2026-11-18 回到讨论（上一增量）

通用长用户消息查看、核验、返回和继续已完成限定验收，详见[本轮记录](customer-acceptance/message-reading-20261118.md)。最终[76文件961/961](evidence/message-reading-20261118/full-final.json)、[构建](evidence/message-reading-20261118/build-final.log)及[209文件/预览一致性](evidence/message-reading-20261118/verification-summary.json)通过；648字符公开原文复制一致，1280/1440/有效1024/390代表旅程及局部键盘已验。首次960/961失败及未确认根因保留。CW-01A限定关闭；当轮CW-01B可靠分层仍开放，现已由[材料增量](customer-acceptance/material-provenance-20261118.md)限定关闭。无新模型发送/文件写入或真人成效结论。

## 2026-11-18 继续这项工作（上一增量）

独立详情、Markdown阅读、当前文件加入草稿和笔记本工作框架的执行结果统一见[本轮记录](customer-acceptance/continue-work-20261118.md)。最终全量[74文件933/933](evidence/continue-work-20261118/full-final.json)及[日志](evidence/continue-work-20261118/full-final.log)、[TypeScript与构建](evidence/continue-work-20261118/build-final.log)通过；首次72文件920/920仍保留，不把两轮计数相加。实际引用发送、文件保存与恢复、代表尺寸、预览一致性及限制在本轮记录分层列明，最终收尾状态以该页为准。

## 2026-11-18 首页与输入打磨（上一增量）

首页工作位置和输入建议的改动、基线失败、修后测试及浏览器边界统一见[历史记录](customer-acceptance/product-polish-20261118.md)。当时导航详情缺口见[历史专项](customer-acceptance/project-navigation.md)，后在“继续这项工作”增量接线。下文各轮结果只支持对应历史版本。

最新 BOT 分组已改为就地编辑。当前自动化、浏览器及真实写入的覆盖范围见[分组编辑验收](customer-acceptance/inline-groups.md)。

## 2026-11-17 小功能闭环复核

部门定向测试 4 个文件、41/41 通过。另用当前组件和 App 的隔离夹具复现了同名部门无法辨认、默认目录保存后首页仍提交旧值等问题。各场景的操作、证据层级及修后验收条件见[小功能闭环复核](customer-acceptance/scenario-closure-review.md)。本次执行范围为定向检查。

## 2026-11-17 晚间系统诊断

同一应用产物本次构建通过，全量测试 796/797 通过。BOT 设置保存后离开保护的断言在单文件及单用例复跑中均失败。涉及草稿、上下文与发送的隔离复现、真实页面走查及验收标准见[系统诊断](system-diagnosis-20261117.md)和[本次执行日志](evidence/system-diagnosis-20261117/verification.log)。

## 此前的功能交付

2026-11-17历史交付为 **BOT 部门/创建/设置、会话管理及导航体验收尾**：最终自动化 **67 文件、797 项全部通过，0 失败、0 跳过**；TypeScript、生产构建和预览产物一致性核验通过。代码与集成测试先行，随后完成集中真实 UI 旅程和独立截图审查。本轮临时 BOT、会话、部门与前次 Microsoft Learn 测试连接均已清理，原有16个 BOT 和 Notion 保留。

本次权威入口：[完整交付结果](customer-acceptance/completion.md)、[最终核验 JSON](evidence/bot-directory/final-verification.json)、[需求与证据对应](customer-acceptance/final-gates.md)、[独立 UX 审查](customer-acceptance/final-ux-review.md)。原生未启用的账号托管连接/OAuth及未覆盖边界如实列明。以下第8轮及更早记录保留为历史证据，相关核心未变的有效结果按最终门槛继承，不将旧轮次“待验”误作当前缺陷。

## 第8轮历史：实施与验收进展

本轮覆盖群模式的筛选/正确创建、会话标题与真实元信息、项目/cwd 上下文、普通会话文件区、统一选择器、全高可折叠分栏；同时整理 BOT 资料、主导航、任务/连接和看板的入口。需求、来源和可观察结果见 [31 条旅程矩阵](round-08/requirements-and-journeys.md)，问题与修复优先级见 [问题登记](round-08/issue-register.md)，布局见 [统一规范](round-08/layout-spec.md)。

### 自动化与构建归档状态

**最终 AUTO：53 文件、571 项全部通过；TypeScript 与生产构建通过。** 已独立逐文件/逐断言读取 [最终 JSON](evidence/round-08-vitest.json)：53 个 testResults 和571条 assertionResults 均为 passed，failureMessages 为空、success=true；见 [测试日志](evidence/round-08-tests.log)。最终运行采用 `--maxWorkers=4`，没有降低断言或放宽等待时间。

[构建日志](evidence/round-08/build.log)记录2446模块转换成功，主JS 681.40KB（gzip 206.06KB）、CSS 100.09KB（gzip 18.60KB）。大于500KB的单bundle提醒是优化提示，不是构建失败或性能达标证明。[源码清单](evidence/round-08-source-manifest.json)147文件已独立逐项重算一致，摘要 `6608f814fa8d5d39597ef61b02d40900f96924e5be011f4aeae38405d32070a6`；该清单不含docs、环境/密钥、node_modules、dist及外部Hermes checkout。

[构建一致性记录](evidence/round-08-build-verification.json)核对当前dist入口/JS/CSS与生产预览逐SHA相等。清单在运行后捕获，源码mtime与已冻结的测试/构建时序相符；不是运行前密码学快照。预览目录有旧的未引用资源，不声称整个目录完全相等。

首次高并发运行52文件564项，558通过、6项失败，App初始读取出现超时；保留 [首次日志](evidence/round-08-tests-first.log) 与 [首次 JSON](evidence/round-08-vitest-first.json)。最终运行也纳入后续绑定修复和新增回归，不能将两次差异全部归因于worker数量；失败记录不删除，不以初步并发争用判断忽略代码问题。

已取得的定向证据：[群创建/会话](evidence/round-08-groups-sessions.log)、[聊天路由阶段](evidence/round-08/chat-route-tests.log)、[重连上下文/保稿](evidence/round-08-context-reconnect.log)、[布局](evidence/round-08/layout-targeted.log)。这些范围有重叠，不相加成为全量数字；布局文案和绑定修正之后以最终源码对应的全量为准。

### 当前真实任务证据

| 任务 | 当前范围 | 证据与未覆盖边界 |
| --- | --- | --- |
| 普通会话真实聊天、文件和工作上下文 | 指定 QA 路径已实测，主代理回报 | 新建会话得到原生 R8 回复；会话文件保存后磁盘一致、刷新保留 file URL/内容；dirty 取消跨项目导航保稿。[取消离开证据](evidence/round-08/dirty-guard.json)保留相同URL/草稿；完整步骤见[浏览器报告](round-08/browser-verification.md)，不推定所有会话/cwd/失败组合 |
| 普通会话全高/窄屏 | 指定尺寸有证据 | [尺寸 JSON](evidence/round-08/conversation-dimensions.json)覆盖1280×720、900×700、390×844，无页面横向溢出且显示面板到底；[1280图](evidence/round-08/conversation-1280.png)、[390图](evidence/round-08/conversation-390.png)已独立审阅。修后[响应式记录](evidence/round-08/responsive-final.json)、[390聊天图](evidence/round-08/conversation-mobile-chat-final.png)、[1280×600图](evidence/round-08/conversation-compact-final.png)已独立核对：外层“当前会话”与内层“对话”区分、输入可达、dirty切面板保留；BOT列clientWidth与scrollWidth均44，无局部横滚 |
| 原生群创建、筛选、回复与刷新 | PASS（指定原生路径）；双端本轮未测 | [创建](evidence/round-08/group-created.json)、[发送](evidence/round-08/group-send.json)、[回复/刷新/筛选](evidence/round-08/group-native-roundtrip.json)：新room持久存在，原生BOT回复marker刷新后仍可见，assistant筛选只返回两项匹配群。不推定每位成员都已完成；第5轮双端同步仍仅为历史 |
| 项目文件、进出沉浸、草稿恢复 | 指定链路已实测 | [沉浸记录](evidence/round-08/project-immersive.json)、[退出/跳看板记录](evidence/round-08/project-board-restore.json)：原生文件仍打开、未发送聊天草稿保留、三栏无横溢出。读取原有项目文件，没有写入用户项目文件 |
| 项目成员与绑定看板 | PASS（指定往返与修后关联） | [成员/看板往返](evidence/round-08/project-member-roundtrip.json)：临时加assistant→资料参与项目→移除恢复0，owner保持；修后看板显示正确关联，见[修后图](evidence/round-08/board-final.png)。旧[错误记录](evidence/round-08/project-board-restore.json)保留，不作为修后PASS证据 |
| BOT 文件/工作目录/技能/任务/连接 | 只读与指定控件步骤，部分覆盖 | [只读记录](evidence/round-08/bot-panels-readonly.json)有真实文件、84技能、3任务和MCP，无alerts；工作目录读到原生路径。首次BOT文件等待超时，切回后才正常，首次不记PASS。[MCP表单](evidence/round-08/bot-mcp-form.png)和[键盘选择](evidence/round-08/select-keyboard.json)只验证选择“本机命令”后取消、不保存；[文件owner](evidence/round-08/files-owner.json)证明assistant工作空间进入文件后owner/路径明确。官方应用连接当前原生不提供，显示说明，不做OAuth |

[生产预览smoke](evidence/round-08/preview-build-smoke.json)在5181载入当前生产JS；最终快照在加载完成后更新，真实会话标题/元信息、cwd与保存的文件已出现，assistant回复为“R8 界面验收连接成功。”且无页面错误。

本轮完整操作与交接见 [浏览器报告](round-08/browser-verification.md)。最终AUTO/构建通过，指定真实任务及修后图已有证据；这不等于全站所有入口、错误状态、设备和辅助技术全部通过。

### 剩余验证与能力边界

- 本轮官方端群聊双向核对、跨多个 owner 的创建、真实断线后未知创建确认仍单独列待验；自动化同请求重试不替代真实网络结果。
- 会话 metadata-only cwd 重连保稿、认证失效显式放弃、慢连接后自动刷新已有回归；实机认证/断线组合仍需指定步骤。
- BOT 管理、任务和连接本轮主要是只读/表单操作；真实凭据、外部 OAuth、共享账号变更、任务停止/外部投递不因页面可打开而通过。
- 全站读屏、所有键盘路径、缩放/短窗口/长内容的组合尚未完整覆盖；单个390px样本不是所有移动设备通过。
- BOT/分组全管理、群解散/成员编辑、项目/看板 CRUD、全量 Desktop 命令、project member 跨设备同步与独立 Desktop 包仍是缺口，不由旧“范围外”自行撤销。当前交付为可迭代的本机 Web App demo。

## 第8轮之前的独立增量（历史）

重新生成会话标题已获用户实际验收，当时全量46文件494项与构建通过，见 [标题生成记录](session-title.md)。更早的输入辅助/发送执行修正当时44文件460项与构建通过，见 [命令记录](command-input-flow.md)。这些数字不用于第8轮最终结论。

## 第7轮历史：消息展示、历史分页与输入

| 检查 | 结果 | 独立核对 |
| --- | --- | --- |
| 全量自动化 | **PASS：43 文件 / 432 项** | [测试日志](evidence/round-07-tests.log)、[完整 JSON](evidence/round-07-vitest.json)。`testResults` 为43项且全部 passed；各文件 `assertionResults` 合计432项且全部 passed；失败、pending、todo 均为0，断言 failureMessages 均为空。JSON 的95 suites包含 describe 分组，不等于95个文件 |
| TypeScript / 生产构建 | **PASS** | [构建日志](evidence/round-07-build.log)：`tsc -b && vite build` 成功，2428模块转换。主 JS bundle 636.78KB、gzip 191.33KB；Vite 的大于500KB提醒是体积优化提示，不是构建失败或性能达标证明 |
| App 输入集成 | PASS（AUTO） | [定向日志](evidence/round-07-app-composer.log)的3文件25项包含 `/new`、技能 owner/runtime、首轮失败保稿与可见错误、新会话模型 override、重连迟到取消。该子集已计入432项，不重复相加 |

本轮增加独立消息展示/投影模块、原生最近50条历史分页、思考及工具折叠、Markdown、slash/技能/文件引用辅助与模型选择器。原生费用确认、会话版本和代次隔离、未知结果重试有自动化覆盖；不会把未知 slash 直接当普通聊天发送。详细协议与边界见 [消息展示与历史工程](round-07/message-rendering-and-history.md)、[输入组件工程](round-07/chat-composer-engineering.md)、[模型与 App 独立核对](round-07/model-and-composer-review.md)及[独立 UX 范围审核](round-07/independent-ux-review.md)。

| 真实验收项 | 当前状态 | 证据与限制 |
| --- | --- | --- |
| 空气泡、Markdown、思考/工具展示 | PASS（指定会话样本） | [修前记录](evidence/round-07-chat-render-before.json)、[修后记录](evidence/round-07-chat-render-after.json)、[修后截图](evidence/round-07-chat-render-after.png)。当前样本37个气泡、空气泡0、思考块19、工具块12；独立审图与结构证据相符，不推断全部历史都已验收 |
| 思考与工具展开 | PASS（指定记录） | [展开证据](evidence/round-07-chat-disclosure.json)：思考1191字符；工具972字符，包含输入与结果。完整窄屏、读屏及键盘组合仍单独待验 |
| 历史首屏与上翻分页 | PASS（指定会话） | [历史实机记录](evidence/round-07-history-live.json)：首次 `limit=50&offset=0&order=latest` 停在底部；上翻只追加offset50，旧锚点位置差为-0.21875px，无错误。实时流、连续多页及异常网络组合不由此推定 |
| 原生模型目录 | PASS（读取目录） | [目录记录](evidence/round-07-model-catalog.json)、[选择器截图](evidence/round-07-model-picker.png)：188个匹配模型、无页面错误。custom服务商current标记按原生aliases修复，[实机当前项](evidence/round-07-model-current-alias.json)已显示“当前使用”，实际传参仍保留目录slug |
| 模型 mutation | PASS（同模型确认） | 主代理实际执行同模型 `session.mutate`；[结果记录](evidence/round-07-model-mutation.json)显示选择器关闭、成功提示且无错误。**不是跨模型/跨服务商切换或费用确认的LIVE通过** |
| 真实工具调用与结果展示 | PASS（验收专用会话） | [工具完成记录](evidence/round-07-live-tool-final.json)、[截图](evidence/round-07-live-tool-final.png)：terminal仅执行QA printf，返回marker、exit_code=0、error=null，卡片为“已完成”，输入与结果均可见。不是技能执行的替代证据 |
| `/new` 与含空格文件引用 | PASS（导航和引用插入） | [输入实机记录](evidence/round-07-composer-live.json)：`/new`进入同profile新草稿路由；文件引用插入为带反引号的 `@file:` 路径。这里只证明正确插入，尚不将文件正文展开到模型上下文标为已验 |
| 命令与技能目录 | PASS（目录与指定键盘步骤） | 原生目录可读，ArrowDown+Enter选择插入见[键盘记录](evidence/round-07-mobile.json)；具体范围见[浏览器总报告](round-07/browser-verification.md)。不把目录可读视为全部技能可执行 |
| 原生技能执行与刷新投影 | PASS（临时QA技能，修后） | [即时记录](evidence/round-07-skill-live.json)证明预期ACK；刷新曾暴露展开体，现复用官方 `skillInvocationText` 修复。[修后刷新](evidence/round-07-skill-refresh-after.json)：history-22821显示22字符短命令，expandedBody=false、ACK=true、空泡0、无错误。[清理记录](evidence/round-07-skill-cleanup.json)确认临时技能按SHA核对后删除；会话及原生usage保留。即时记录的observer states不用于流式判断 |
| 390px布局与菜单键盘插入 | PASS（指定布局/操作与修后菜单） | [窄屏记录](evidence/round-07-mobile.json)无横向溢出/空泡/错误，ArrowDown+Enter插入第二项且关闭菜单。透明底色及长说明已修；[修后结构](evidence/round-07-mobile-final.json)与[最终截图](evidence/round-07-composer-mobile-final.png)已独立复核：纯白背景、两行说明限制、390px无溢出。不是完整手机/读屏验收 |
| 引用正文展开、跨模型切换/费用确认、完整辅助技术 | **未完成 LIVE 验收** | 对应协议与隔离回归已有 AUTO；仍需逐项实际证据。高级命令、裸 `@BOT` 路由及生成中模型切换未列为已支持；不把一个断点的通过推定为全部设备通过 |

第6轮 cron 实机结论在下方保留。BOT创建/删除和分组管理入口仍未补；只有成员的 sectionId/sectionName 原生归属读取，不等于完整空组、排序或跨客户端分组管理。project member 仍为唯一自有持久化业务关系。

## 第6轮：cron 过滤与只读运行详情历史

普通会话清单使用原生 `exclude_sources=cron`，由服务端在分页和计数前过滤，保留其他来源。任务历史从 **BOT → 定时任务 → 运行记录 → 查看运行详情** 进入，在任务内只读查看对话与运行输出（含脚本结果），不跳普通聊天、不恢复可交互会话。本轮没有声称与Desktop全部任务交互等同。

| 验收项 | 本轮结果 | 证据与范围 |
| --- | --- | --- |
| cron来源过滤与分页计数 | PASS（指定真实profile） | diet原有全部会话11884条，原生排除cron后6条，Lite显示6/6；[来源比较](evidence/round-06-cron-source-comparison.json)、[普通列表结果](evidence/round-06-filtered-sessions.json)、[页面截图](evidence/round-06-filtered-sessions.png)。不按标题/ID猜测，也不额外排除messaging等来源 |
| 任务运行对话只读查看 | PASS（指定真实记录） | 15条消息、88943字符，无页面错误、无聊天输入区，URL仍为automation；[详情记录](evidence/round-06-cron-transcript.json)、[截图](evidence/round-06-cron-transcript.png)。不推定全部历史分页及实时运行边界均已实测 |
| 运行输出文件查看 | PASS（指定真实记录） | 读取3100字符运行输出，无错误/聊天输入区，留在任务页；[输出记录](evidence/round-06-cron-output.json)。运行输出可包含脚本结果，不能把所有cron_output都定义为脚本任务 |
| 会话过滤定向回归 | PASS | 两文件39项及类型检查通过，原生依据、RPC原窗口200条限制与保留其它来源见[工程报告](round-06/cron-filter-engineering.md) |
| 第6轮第一轮全量与构建 | 阶段性PASS | 34文件353项通过，生产构建通过；[日志](evidence/round-06-tests.log)、[JSON](evidence/round-06-vitest.json)、[构建](evidence/round-06-build.log)。此数字对应微调前的第一轮全量，不作为最终补丁结果 |
| 清单与渲染微调后的当前回归 | PASS（已纳入第7轮全量） | 输出名称改为“运行输出”，最近20条清单可滚动且避免重复摘要；sidecar只接受公开 final 投影，原始analysis/commentary不回填。最近完整回归版本的43文件432项与构建见上方；第6轮353项仍仅是当时阶段证据 |

BOT创建/删除与分组管理仍无入口。profile后端提供sectionId/sectionName成员归属；空组和排序属于Desktop本地插件存储，不代表Lite已复用完整分组管理。未新增本地业务存储，项目成员仍为唯一自有持久化关系。

## 第5轮及此前历史（非当前补丁复核结果）

以下保存第5轮交付时的记录，包含当时的源码清单、测试数字、浏览器状态与后续边界。第5轮最终32文件333项AUTO、TypeScript与生产构建通过，主要真实交互已有证据。交付范围仍是可继续迭代的本机Web App demo，不等于正式生产发布、全部外部授权或完整辅助技术验收。**以下“本轮/最终/当前”均指当时第5轮状态；最新状态以上方第8轮记录为准。**

### 第5轮历史：环境与版本

- 环境：macOS 26.5.2 arm64，Node v22.22.3，npm 10.9.8。
- Hermes 源码 revision：`2bd378ed1b8d6bf2192cb26e0a55ff3091e6bd19`；本地 shared 包复用该源码。
- Lite工作树没有可用Git提交版本。[第5轮源码清单](evidence/round-05-source-manifest.json)冻结95个文件，digest `83af0130878b72e9b57ade6432b186c87d39e332149fceef38d8af11131bcd6a`；本角色独立重算95项SHA均一致。[第4轮清单](evidence/round-04-source-manifest.json)只标识历史版本。
- 第 5 轮浏览器：Full Access 后 Ego 0.6.3.14、TaskSpace 2（初始 p1，renderer 挂起后关闭并在同一 TaskSpace 改用 p3）已连到 `http://127.0.0.1:5180`，有真实 Hermes 登录态；浏览器由主代理统一操作并已完成TaskSpace收尾，保留5180 BOT资料结果页供用户，p2关闭。已有登录态不等于新登录/退出流程已测。
- Agency Agents：固定归档 `8ae6164602c95ca78828b148b9052460ee426885`，283 个 Codex 角色定义完成工作区安装；实际审核使用产品、UX、设计、工程、测试及技术写作角色，详见 [安装说明](../../../tools/README.md)。

### 第5轮历史：此前轮次与过程

| 轮次 | 执行过程 | 实际结果 |
| --- | --- | --- |
| 基线 | 路由、会话与组件测试及生产构建 | 6 文件、79 项通过；构建通过；缺少文件和原生协议边界覆盖 |
| 01 | 3 个角色组独立审核需求、参考图、源码及原生契约；复核具体入口；建立功能清单、缺陷表和测试计划 | 发现截断覆盖、外部写入冲突、历史分页缺失、审批入口缺失、窄屏入口消失等问题；实现首批修复及定向测试 |
| 02 | 交叉复核新控制器与组件，接入文件/项目/审批主流程，补认证、回执、草稿、错误恢复测试 | 20 文件、198 项通过；TypeScript 与生产构建通过；原始日志保留，不追溯改写为最终结果 |
| 03 | 再独立检查主流程，新增失败回归再修复；明确验证登录生命周期、创建期间草稿、审批代次和群聊切换 | 21 文件、205 项通过；TypeScript 与生产构建通过；原始发现与修复后复核均记录在本轮报告 |
| 04 | 回到原始口述规格核对，补普通项目就地聊天、普通工作目录沉浸、可展开目录树；复核owner与cwd、编辑保护、连接恢复 | 22 文件、238 项通过；TypeScript 与生产构建通过；三项此前漏项已补，真实浏览器仍待验 |
| 05 | 恢复真实浏览器；识别旧 Vite 缓存；修新建/提交/群聊发送契约与大列表性能；补 BOT 文件/工作空间/技能、定时任务及统一原生连接管理 | 32 文件 / 333 项 AUTO 与构建通过；下表主要真实链路已取得证据，嵌套技能详情和移动标识修后已复核；未覆盖边界单列 |

第 3 轮并非单纯重复测试：独立审核实际复现了 401 丢文件草稿、旧工作目录响应跨登录发送、创建中误迁新草稿、确认卡片跨代次复用答案、切群后重复发送及状态错误。对应缺陷均有实现修复与回归证据。第 4 轮又核对原始要求，避免以已写功能文档代替范围验收；[范围审计](completion-scope-audit.md)记录三项漏项及补齐证据。

### 第5轮历史：自动化与构建

以下为已读取并核对的第 5 轮最终全量 JSON：32 文件 / 333 项全部通过。它是 AUTO 范围的通过结果，不代表所有 LIVE/BROWSER/AT 用例完成；最终构建日志通过，移动 BrandMark 的修后截图也已复核。

执行命令（在 `hermes-lite/`）：

```bash
npm test -- --reporter=default --reporter=json --outputFile=docs/qa/evidence/round-05-vitest.json
npm run build
```

| 测试模块 | 文件 / 用例数 | 验证的主要行为 |
| --- | ---: | --- |
| 路由与浏览器历史模型 | 2 / 65 | 编码、无默认跳转、刷新式重挂载、前进后退、脏文件拒绝离开、files沉浸与独立cwd、BOT管理页签 |
| App 主流程与生命周期 | 3 / 22 | BOT资料链路、常驻列表、同ID隔离、原生项目投影、文件离开/冲突保护、初次失败草稿、登录重试、旧请求跨登录取消、群聊发送锁/状态、项目就地聊天、目录沉浸、文件owner与聊天BOT分离、工作空间/任务/MCP的App级dirty导航保护 |
| 会话控制器及草稿 | 2 / 38 | resume/流式并发与去重、停止代次、提交回执、unknown结果提示、profile隔离、失败保留、退出清理、创建期间版本保护 |
| 原生适配、认证与Gateway | 3 / 39 | 会话/群聊完整分页、短页/停滞游标、置顶去重、原生prompt字段、创建/提交身份与group thread_id、状态码/ticket/退出 |
| 待确认控制器与界面 | 2 / 19 | 仅明确操作提交、profile/generation隔离、settled先于snapshot、锁定答案、多选编码、跨代次清空旧答案 |
| 文件工作区与编辑器 | 3 / 31 | 二进制/截断禁写、冲突拒写、保存防重、失败草稿、迟到保存隔离、真实路径/多根入口、native项目会话归属、懒加载目录树与上下文隔离、内嵌聊天不卸载草稿 |
| 项目成员存储 | 1 / 4 | 无效数据清洗、去重、跨owner隔离、写入失败不报成功、外部清除不复活 |
| 其余 UI 组件 | 7 / 31 | 首页/BOT/单聊/群聊/登录/列表/导航操作、IME、滚动、混合登录方式、草稿与分页提示 |
| BOT 文件/工作空间/技能 | 2 / 25 | 精确profile路径、Markdown/SOUL/技能读写、工作目录检查、脏保护、符号链接/嵌套技能契约、迟到响应 |
| 定时任务 | 2 / 16 | owner、创建结果未知/部分成功、暂停/编辑/历史/删除、dirty及执行字段保留、暂停运行会重新启用的文案与原生scripts目录说明 |
| 统一原生连接 | 3 / 26 | 原生目录/账号/策略、MCP配置保留/冲突、凭据隐藏、OAuth归属、取消失败、无Notion特例 |
| 渐进会话分页 | 2 / 17 | 每BOT首屏、按需分页、最近页轮询、pins去重、身份取消、容量提示与失败保留 |
| **合计** | **32 / 333** | **全部 AUTO 通过；0 失败** |

历史证据：[第 2 轮测试日志](evidence/round-02-tests.log)、[第 2 轮 JSON](evidence/round-02-vitest.json)、[第 2 轮构建](evidence/round-02-build.log)、[第 3 轮定向回归](evidence/round-03-targeted.log)、[第 3 轮全量日志](evidence/round-03-tests.log)、[第 3 轮 JSON](evidence/round-03-vitest.json)、[第 3 轮构建](evidence/round-03-build.log)、[第 4 轮 App 集成](evidence/round-04-app.log)、[第 4 轮全量日志](evidence/round-04-tests.log)、[第 4 轮 JSON](evidence/round-04-vitest.json)、[第 4 轮构建](evidence/round-04-build.log)。JSON 中的 suite 数包含 describe 分组，文件数按 testResults/日志统计。

第 5 轮全量证据：[测试日志](evidence/round-05-tests.log)、[JSON](evidence/round-05-vitest.json)，已核对 testResults 为32文件、assertions合计333且0失败。此前定向证据：分页 4 文件 56 项与类型检查（本角色执行，见[性能报告](round-05/session-index-performance-review.md)）；任务/连接 [5 文件 40 项](evidence/round-05-automation-connections.log)；BOT 管理见[工程报告](round-05/bot-profile-engineering.md)。定向子集不能与全量相加。[本轮最终构建日志](evidence/round-05-build.log)记录 `tsc -b && vite build` 成功，2166 个模块转换，已独立读取核对。[源码清单](evidence/round-05-source-manifest.json)95项已逐项重算一致；[生产预览smoke](evidence/round-05-preview-smoke.json)在5181加载生成bundle，真实已连接、六页签、3个“启用并运行”按钮和恢复原定时计划说明均可见。该smoke不等于生产部署验收。

AUTO 使用明确隔离的 transport、fetch、storage 和文件 fixture，没有把替代数据加入生产模式。第 5 轮 LIVE 另在专用测试会话/房间与 `/private/tmp/hermes-lite-qa-20261116-task2` 进行真实操作，没有覆盖用户原业务文档；自己创建的 Cron/MCP 测试条目已删除，原有 notion MCP 保持启用。其它测试会话/房间/文件仍按后文交接记录处理，不宣称全部清理完毕。

### 第5轮历史：实际环境与人工验收状态

| 验收项 | 结果 | 本轮已取得证据 / 后续动作 |
| --- | --- | --- |
| 本地应用与生产构建预览 | PASS（指定smoke） | 5180真实主流程及[5181生产bundle预览](evidence/round-05-preview-smoke.json)已连接、六页签/暂停运行说明可见；不是部署验收 |
| BOT资料→去聊天→刷新 | PASS（指定链路） | [导航记录](evidence/round-05-bot-chat-navigation.json)：assistant资料去聊天后hash为sessions?profile=assistant、未选会话、有空态，刷新保持profile且仍无选中会话 |
| Hermes HTTP 代理与认证门槛 | PASS（未认证 smoke） | `/api/auth/me` 未携带 Cookie 返回 401；不把它记作已登录验收 |
| 真实账号登录/过期/退出/外部登录回跳 | PARTIAL | 已有真实登录态可访问工作区；重新登录/失效/退出/回跳未完整执行 |
| 实际 BOT/部门、项目owner及目录核对 | PARTIAL | 原生读取 16 个 served BOT；现有元数据无部门配置，未分组符合原生数据；项目成员和一对一看板另有本轮实际记录，未穷举每个项目 |
| 实际单聊新建、流式、停止、历史恢复与审批 | PARTIAL | [完成态截图](evidence/round-05-chat-connected.png)与[原生恢复 JSON](evidence/round-05-chat-native.json)证明真实新建/发送/完成及正确 cwd；[流式记录](evidence/round-05-chat-stream.json)在15行时 streaming=true，实际停止后保留39行片段；[刷新记录](evidence/round-05-chat-reload.json)为同一 session 路由、streamMarker=true、stopVisible=false。该次发送/流式/停止/恢复 PASS；真实审批及其它并发边界未执行 |
| Lite 与官方客户端群聊双向同步 | PASS（该次 LIVE 双向） | [同一 room 双向 marker 记录](evidence/round-05-group-sync.json)，官方→Lite、Lite→官方均确认；其它群聊边界不由此推定通过 |
| 实际文件写回、冲突、截断保护 | PARTIAL | [保存截图](evidence/round-05-file-saved.png)与[重读/hash](evidence/round-05-file-native.json)证明测试文本写回；[冲突草稿/提示](evidence/round-05-file-conflict.json)与[独立磁盘复核](evidence/round-05-file-conflict-disk.json)证明仍精确为外部更新、hash已记录；[二进制/截断禁编辑](evidence/round-05-file-readonly.json)已验证。完整离开/取消组合仍待补 |
| 项目成员与原生看板实际操作 | PASS（本轮指定步骤） | [成员记录](evidence/round-05-project-member.json)：default原生项目添加assistant→成员资料参与项目显示1→移除恢复；[看板记录](evidence/round-05-board-navigation.json)：项目唯一绑定进入原生board，blocked 1 / done 12。未修改原任务，不覆盖完整看板任务编辑 |
| 普通目录沉浸 | PASS（本轮指定步骤） | [沉浸记录](evidence/round-05-immersive.json)：固定测试cwd进入、输入未发送草稿、展开nested并读取child、草稿保留，清稿退出后保留目录/文件路由。项目内dirty文件切聊天、跨身份和窄屏沉浸仍只有对应AUTO或待补LIVE |
| BOT 文件/工作空间/技能 | PARTIAL | SOUL全文3725字符编辑取消、真实workspace及84技能已读；[嵌套技能](evidence/round-05-skill-detail.json) apple/apple-notes完整canonical路径2380字符编辑取消，未改用户技能；[QA文件保存](evidence/round-05-bot-file-save.json)独立重读71bytes/hash精确匹配后删除；[无效cwd](evidence/round-05-bot-workspace.json)被原生拒绝、留稿后取消还原。有效cwd更改/还原及真实技能写入/开关未验 |
| 定时任务管理与执行 | PASS（指定管理与本地脚本执行）；停止未测 | [暂停管理](evidence/round-05-cron-lifecycle.json)创建/改名/空历史/删除；另[执行记录](evidence/round-05-cron-execution.json)no_agent本地printf脚本经UI运行，原生last_status=ok、completed、delivery=suppressed，UI历史有marker，job删除。原生trigger会启用暂停任务，按钮按该语义显示；运行中停止、模型任务与外部投递未覆盖 |
| 原生连接管理/MCP | PARTIAL | [连接页截图](evidence/round-05-connections.png)无 Notion 特例；[QA MCP 创建](evidence/round-05-mcp-created.json)/[删除](evidence/round-05-mcp-deleted.json)证明本机无凭据条目创建、停用、删除，原 notion 未动。[真实测试调用](evidence/round-05-mcp-probe.json)对原notion返回连接失败，UI正确呈现；未更改凭据，不能据此声称外部服务连通。OAuth/账号操作未执行；官方应用连接原生不可用明确显示 |
| 大会话列表性能 | PASS（限定按页读取和记录指标） | [真实分页记录](evidence/round-05-session-pagination.json)：diet初始100/11884，offset0 responseEnd≈2235ms；约12s/21s轮询仍offset0；手动加载offset100耗时≈392ms后显示200/11884。responseEnd不是完整可交互时间，不声称全面性能达标 |
| 响应式、参考图、美观、键盘与辅助技术 | PARTIAL | 已独立审聊天/连接/技能、[文件宽屏修后图](evidence/round-05-files-wide.png)、[手机聊天](evidence/round-05-chat-mobile.png)和[手机文件修后图](evidence/round-05-files-mobile-fixed.png)；宽屏收缩及手机logo已修复。[390布局记录](evidence/round-05-mobile-layout.json)：scrollWidth=390、logo32×32、菜单Esc关闭。[390 BOT工作空间截图](evidence/round-05-bot-mobile.png)六页签换行、路径/表单/按钮无可见溢出；其它管理页状态/沉浸、断点/缩放、完整键盘/读屏仍未覆盖 |

历史受限环境中浏览器工具曾遇到 macOS 系统服务错误，见[旧重查日志](evidence/browser-recheck.log)。**第 5 轮 Full Access 后已解决，不再是当前阻塞。** 第一次截图还识别到旧 Vite 模块缓存，重启后中文界面与当前源码一致；旧 `round-05-bot-filter.png` 只保留为诊断证据。当前主要demo验收已完成，后续是清单中的边界覆盖，不是等待用户再次打开浏览器。详见[本轮系统用例结果](round-05/system-test-cases-and-results.md)和[独立 UX 审核](round-05/independent-ux-review.md)。

### 第5轮历史：交接时保留的行为边界

- 文件写入前检查与 Hermes Desktop 一致，但原生 write-text 没有原子 compare-and-swap，重读后到写入间仍有并发窗口。
- 未保存文件遇到认证过期时保留编辑器并提示处理。需要保留内容时先复制草稿，再取消编辑、重新连接并登录；没有自动永久保存文件草稿。
- 草稿只存在进程内存；刷新会清空聊天草稿。project member 是唯一自有持久化业务关系，目前按浏览器 origin 保存，不跨设备同步。
- 原生 unknown admission 显示“结果不明”，不会自动重发；完整处置需官方客户端。secret/sudo 等扩展交互没有宣称已覆盖。
- 当前交付为本机 Web App 与构建产物，没有独立 Desktop 安装包或生产部署验收。
- 连接按 Hermes 原生能力统一管理，Notion 仅普通条目；不自建 Notion 授权或设备/location 管理。官方应用账号可能被多个 BOT 共享，MCP whole-map 配置写入也没有原子 CAS。

后续未覆盖边界见[浏览器验收交接](BROWSER-HANDOFF.md)：真实审批、认证恢复、部分dirty组合、有效工作目录变更、技能写入/开关、任务停止与其它执行方式、外部OAuth及完整辅助技术。这些按能力和风险继续验证，不把全部外部服务可用性或读屏覆盖强加为本次可用demo的代码阻断，也不标为已通过。已验证流程只在新变化或新问题时回归。当前第5轮，总轮次不超过8。
