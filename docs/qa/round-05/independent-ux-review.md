---
_id: 01MA13XNC4463Y7Q
---
# 第 5 轮：独立 UX 与截图审核

日期：2026-11-16。已独立打开10张截图：旧筛选图仅作诊断，另有当前聊天、文件、连接、技能、文件宽屏及移动聊天/文件/BOT工作空间图。已核对相应操作记录和最终32文件333项AUTO及构建日志。主要demo流程已有证据，尚未覆盖的尺寸、异常组合和辅助技术另列，不伪称整站验收完成。

## 分工与证据边界

主代理独占 Ego 浏览器。主代理报告Full Access后TaskSpace 2初始p1（后因renderer挂起改用p3）已成功打开 `http://127.0.0.1:5180` 且存在真实登录态；本审核者没有重复操作浏览器，也没有将这一转述当作独立界面验证。本报告仅检查主代理提供的本地截图和操作记录。后续另受委派完成会话分页性能修复，范围与 AUTO 证据单列在[性能报告](session-index-performance-review.md)，不混为截图结果。

已复读 [TEST-PLAN](../TEST-PLAN.md)、[RESULTS](../RESULTS.md) 及角色来源 [Reality Checker](../../../../tools/agency-agents/testing/testing-reality-checker.md)、[Evidence Collector](../../../../tools/agency-agents/testing/testing-evidence-collector.md)、[Accessibility Auditor](../../../../tools/agency-agents/testing/testing-accessibility-auditor.md)、[UI Designer](../../../../tools/agency-agents/design/design-ui-designer.md)。遵循主代理独占浏览器分工，不另行运行角色模板中的截图命令。

此前 22 文件 / 238 项 AUTO 与构建证据仍有效，但不自动升级为真实流程验收。截图用于证明可见布局、文字和状态；发送成功、保存落盘、双端同步与路由恢复须结合实际操作/重新读取结果。静态焦点截图不能证明完整键盘或读屏可用，更不能建立整站 WCAG 符合性结论。没有统一评分量表，不打主观总分。

## 优先采集的 8 组场景

每组记录 viewport、当前 hash（避免凭据）、步骤、截图路径及实际结果；未执行部分独立保留 pending。

| 优先组 | 对应测试 | 截图和行为证据要求 | 本角色状态 |
| --- | --- | --- | --- |
| 1 BOT → 个人资料 → 去聊天 | BOT-02、BOT-03、NAV-01 | 个人页与筛选后页面各一帧；去聊天只选 profile，不自动打开/创建会话；可见的 owner/member 关系与原生部门可辨认 | PARTIAL：旧筛选图已排除；当前资料/聊天截图与源码一致，成员资料参与项目真实记录已读；[新导航记录](../evidence/round-05-bot-chat-navigation.json)资料→去聊天筛选assistant且无选中会话、刷新保持已核对；其它前进/后退组合未验 |
| 2 桌面筛选列表与真实单聊 | SES-01/02/04、CHAT-01/06/08 | 已选会话、流式中、完成/刷新后；列表常驻，历史和输入可达；向上阅读不被更新拉回需操作记录 | PARTIAL：1920×974完成态、原生resume及15行时streaming=true/实际停止/同路由刷新均有证据；上翻阅读仍pending |
| 3 普通项目就地工作 | PRJ-06、FILE-07 | 编辑、展开树、切项目会话仍保稿；owner/member摘要和看板入口可达 | PARTIAL：成员添加→资料参与1→移除及一对一看板导航记录已读；项目dirty文件切聊天仅AUTO，尚无对应截图 |
| 4 普通目录沉浸 | IMM-01/03/04 | 树、文档、聊天、退出；cwd固定，owner不串，退出保留目录 | PARTIAL：真实测试cwd进入、未发草稿、展开nested/读child不清聊天草稿、退出保留文件路由已有JSON；跨身份与视觉滚动未验 |
| 5 窄屏可达与布局 | NAV-05、IMM-02、A11Y-04 | 390/768菜单、聊天、沉浸输入/保存可达，无横溢或隐藏聊天 | PARTIAL：390聊天/文件修后图已审，logo32×32、无横溢、菜单Esc关闭；管理页/沉浸及其它尺寸/缩放未验 |
| 6 原生群聊 | GRP-01/02/04/06 | 房间成员、历史与发送状态；双端同步须两端同一测试消息加实际结果，单帧不证明同步；不把轮询中停留画面判为阅读不受打扰 | PARTIAL：已读主代理真实双向同步 JSON，GRP-02 的该次双向结果 PASS；未收到两端截图，群聊视觉/上翻阅读仍 pending |
| 7 真实测试文件写回 | FILE-03/05/06 | 专用可丢弃文件的编辑态、保存结果、重新读取内容/hash；若测试外部改变冲突或取消，需要证明文字保留；不得覆盖用户原文制造场景 | PARTIAL：已审保存图与原生重读/hash JSON、冲突草稿/提示记录、二进制/截断只读记录；发现桌面内容区过窄 P2；完整离开/取消路径 pending |
| 8 连接恢复与焦点 | IMM-05、AUTH-04/06、A11Y-01/02 | 可控或自然断线时错误/重连/dirty 编辑器同屏；重连后仍在正确工作区；键盘焦点截图配操作序列。无可控条件时保持 pending，不为截图强制破坏已有登录态 | NOT RUN：未收到截图 |

## 独立发现

### R5-QA-01：首图与当前源码不一致，须先确认验收版本

证据：[round-05-bot-filter.png](../evidence/round-05-bot-filter.png)，1920×974。本审核者使用 view_image 实际打开。主代理操作记录为 Bots → default 资料 → 去聊天，hash 为 `/sessions?profile=default`。

截图中可以看到筛选已选中一个 BOT，会话列表存在，右侧显示选择会话提示，没有选中历史。与此同时，主导航显示 `Home/Bots/Projects/Boards/Files`、快捷分区 `PINNED BOTS`、底部 `Sign out`、列表标题 `Sessions`。当前 `src/components/Sidebar.tsx` 的对应文字是“首页/BOT/项目/看板/文件”“BOT 快捷入口”“退出登录”，`SessionsView.tsx` 标题是“筛选会话”。这些文字差异直接可核对，不是纯粹的字体或 hover 差异。

图中 Bots 呈白底，筛选会话呈淡底；当前源码中 Sidebar 的 `aria-current` 与 `is-active` 均严格由 `activeView === view` 控制，App 直接传 `route.view`。这条源码链路未显示把 sessions 当 bots 的逻辑。暂不能把旧实例、旧构建或缓存的可能性归因成当前导航组件缺陷；已请主代理核对 5180 服务进程/cwd 与实际加载脚本，再复核截图。

状态：**已确认旧Vite缓存并由主代理定向重启解决**，不是当前导航P1缺陷。旧图保留诊断用途，排除在当前版本的PASS证据之外。

后续 [round-05-chat-connected.png](../evidence/round-05-chat-connected.png) 已呈现源码中的中文导航、BOT 快捷入口和退出登录，当前“筛选会话”主导航白底正确。首张旧图不用于新版本通过声明，也不据此继续指控最新版 active 状态错误；真实 aria-current 的 DOM/读屏行为仍未独立执行。

### 已观察：桌面真实聊天完成态

本审核者实际打开上述 1920×974 聊天图：左侧筛选与会话列表常驻，右侧头部、两条消息、输入与发送入口均可见，无明显遮挡。长标题有截断，未把相邻按钮推出边界。该帧可以支持“此尺寸下完成态布局可用”，不推出所有屏幕通过。

[round-05-chat-native.json](../evidence/round-05-chat-native.json) 记录原生 session、专用测试 cwd、一条 user 与一条 assistant，内容与截图完全匹配，running 为 false，与选中行“可继续”一致。结合主代理的真实发送及原生重新 resume 操作记录，支持一次真实完成聊天；不能仅由这张完成帧证明逐 token 流式、停止或浏览器刷新恢复。

### R5-QA-02：全局文件页在宽屏过度收缩（P2）

证据：[round-05-file-saved.png](../evidence/round-05-file-saved.png)，1920×974，已实际打开。内容约从 x=844 延伸到 x=1310，宽约 466px；其余主工作区留下大量空白。文件网格、长路径、文档编辑器都挤在同一窄栏，长内容与编辑操作需要更多纵向滚动。保存入口并未在本图中被证明不可达，因此评为效率与布局问题，不是文件保存功能失败。

源码证据：`src/app/styles.css` 的 `.page-width` 只有max-width、auto margin与padding，flex子项缺显式width。授权后对 `.main-shell > .workspace-view.page-width` 加入 `width:100%; min-width:0`，保留原1080px上限；不匹配聊天/项目/沉浸。独立打开[修后宽屏图](../evidence/round-05-files-wide.png)，1908×962内容已约972px，两列网格可用；[修后390文件图](../evidence/round-05-files-mobile-fixed.png)单列及长路径无可见横溢。**指定收缩问题复测PASS**；两帧未打开文件编辑器，不能覆盖手机编辑长文/保存布局。

[round-05-file-native.json](../evidence/round-05-file-native.json) 记录保存后 92 bytes、SHA-256 与 expectedMatch=true，内容对应截图“已保存”和正文。冲突记录 [round-05-file-conflict.json](../evidence/round-05-file-conflict.json) 同时保留用户草稿和“未覆盖原文件”提示；该 JSON自身不是磁盘证据；后续[冲突磁盘重读](../evidence/round-05-file-conflict-disk.json)已独立读取，外部更新文本精确匹配、SHA已记录，证明该次没有被旧草稿覆盖。只读记录 [round-05-file-readonly.json](../evidence/round-05-file-readonly.json) 分别显示二进制和截断提示，editable=false。上述每项仅支持所记录范围，不等同全部文件用例通过。

### 已核对：原生群聊双向同步记录

已独立读取 [round-05-group-sync.json](../evidence/round-05-group-sync.json)：同一 room 记录 officialToLite/liteToOfficial=true，官方与 Lite 两个测试 marker 都存在；Lite 文本包含官方发起消息、两个 BOT 的“收到”及 Lite 反向消息。主代理说明两端实际操作在官方新建的 default+assistant 专用房间完成，期间发现并修复 groups.send 必填 thread_id。该记录支持本次双向同步结果；本角色未独立打开两端群聊截图，所以不把它写为群聊布局、滚动、移动端或发送中状态视觉通过。

### 已观察：统一连接页与测试条目管理

已实际打开 [round-05-connections.png](../evidence/round-05-connections.png)，1920×974：BOT 详情身份和去聊天入口保留；“连接管理”为同一页签，官方应用连接与 MCP 服务采用真实能力分区，notion 是普通 MCP 条目，没有专用品牌页面。当前原生官方应用连接不可用的说明清晰，不伪装为空账号；共享账号影响也有说明。此尺寸下卡片、文字和动作没有重叠或裁切。

截图中“已启用”仅代表配置状态。独立读取MCP创建/删除JSON确认本机无凭据QA条目已删除、原notion保持启用；[测试记录](../evidence/round-05-mcp-probe.json)证明实际调用后明确显示“连接失败”，没有改凭据。这支持测试动作与错误呈现可用，不是外部连接成功。最初Cron记录仅证明暂停管理；后续[执行记录](../evidence/round-05-cron-execution.json)另证明no_agent本地脚本ok/completed、UI历史marker、delivery suppressed、删除。停止执行/模型任务/外部投递、成功连接与OAuth仍未覆盖。

非阻断的后续文案建议：连接卡片当前同时显示测试、编辑、停用、更新凭据、OAuth、删除等动作，1920px 可容纳；390px 需要实际验证换行与触控。是否把高级动作收进详情应以窄屏体验判断，不仅凭此宽屏截图定缺陷。

### R5-QA-03：手机品牌标识拉伸并隐藏图形（P2，已复测）

独立打开修前[390文件图](../evidence/round-05-files-mobile.png)：左上约148×32紫条，轨道/星标消失。移动CSS原先匹配所有 `.sidebar-header > div` 并隐藏其内部span，误伤BrandMark。现限定文字容器 `:not(.brand-mark)`，品牌固定 `flex:0 0 32px`。独立打开[手机聊天](../evidence/round-05-chat-mobile.png)与[文件修后](../evidence/round-05-files-mobile-fixed.png)，标识恢复且标题/菜单不重叠；[布局JSON](../evidence/round-05-mobile-layout.json)记录390宽、scrollWidth390、logo32×32、Esc菜单关闭。该缺陷复测PASS，不推定整站移动端通过。

### 已观察：技能全文和新增管理边界

独立打开[技能图](../evidence/round-05-bot-skills.png)：个人身份和六个页签保留，84技能列表与选中apple/apple-notes详情并列，canonical文件路径可读，全文编辑入口及symlink限制说明可见，无明显遮挡。[技能记录](../evidence/round-05-skill-detail.json)为2380字符、进入编辑后取消、未写用户技能。原生symlink详情404由工程修正为精确路径的原生fs回退；lock404明确限制，不伪造成功。

另已读[QA文件写回](../evidence/round-05-bot-file-save.json)：71bytes、SHA和expected匹配、测试文件已删除；[workspace失败取消](../evidence/round-05-bot-workspace.json)：不存在路径被拒、草稿保留，取消恢复原路径。这些是指定行为的结果，不证明技能开关、有效cwd变更或所有异常已实测。

### 已核对：项目关系、看板与普通目录沉浸

[成员记录](../evidence/round-05-project-member.json)证明添加assistant后资料“参与的项目”显示1并列出原项目，测试后移除；[看板记录](../evidence/round-05-board-navigation.json)为原项目绑定board、blocked1/done12。[沉浸记录](../evidence/round-05-immersive.json)保留测试cwd、nested/child.txt及未发送草稿，退出URL保留文件上下文。这些操作记录已读，但无对应项目/沉浸截图，不能把它们扩展成该页面视觉或项目dirty切聊天通过。

### 已观察：390 BOT工作空间与最终导航

独立打开[手机BOT页](../evidence/round-05-bot-mobile.png)：去聊天可见，六页签分两行排列，选中的工作空间可辨；路径输入、保存/取消、查看文件入口均在390宽度内，没有可见重叠。它覆盖这个表单状态，不覆盖移动技能/任务/MCP的全部详情。[导航记录](../evidence/round-05-bot-chat-navigation.json)确认当前版本资料→去聊天只筛选assistant、无选中会话，刷新保持。浏览器任务已由主代理收尾，保留5180 BOT资料结果页给用户。

## 当前结论

本轮可用demo主要链路与三项明确UI/版本发现已有结果，桌面文件宽度及手机标识复测通过。最终32文件333项AUTO和构建已独立核对，95文件源码哈希逐项一致；生产bundle预览也有实际连接与最新暂停任务说明记录。正式发布与完整辅助技术结论未建立；未覆盖边界见[继续清单](../BROWSER-HANDOFF.md)，不将它们一概作为本次demo代码阻断，也不记为PASS。
