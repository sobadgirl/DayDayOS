---
_id: 01MA13XN9P005MDQ
---
# Hermes Lite 系统测试计划

分组当前入口、原生回读与取消操作按[就地编辑验收](customer-acceptance/inline-groups.md)检查。旧版目录从入口到归属回读，以及保存、取消、跨页使用结果等步骤的覆盖缺口，见[小功能闭环复核](customer-acceptance/scenario-closure-review.md)。

当前执行顺序与证据规则见 [测试工作流](WORKFLOW.md)，功能到需求/场景/测试文件的映射见 [追踪索引](../TRACEABILITY.md)。本文保留历史用例细节；当前验收结论见 [交付结果](customer-acceptance/completion.md)。

2026-11-21 当前BOT文档增量对应`FEATURE:BOT-14 / R-BOT-10 / B11`，并把六个文件入口统一到`FileWorkspacePanel`。测试源码已同步，但按用户要求尚未运行AUTO/TYPE/BUILD/LIVE/BROWSER/AT；见[BOT文档栏目](customer-acceptance/bot-document-tabs-20261121.md)。

版本：2026-11-17，客户交付验收更新。当前需求总表、完整场景和未关闭问题分别见 [requirements](customer-acceptance/requirements.md)、[test-matrix](customer-acceptance/test-matrix.md)、[issues](customer-acceptance/issues.md)。执行结果按版本另行记录；本文保留第 1–8 轮历史用例和证据，不是通过声明。本文编号是测试用例编号，与 FEATURES.md 的功能编号分别命名；跨文档引用请注明 TEST:CHAT-07 或 FEATURE:CHAT-07，避免同号不同义。

## 需求边界与分层证据

- 真实 Hermes 登录、profile、session/流式、Bot Group、project、board、文件。生产运行不使用替代数据。
- 自有持久化业务关系只有 project member；owner 是原生 profile-project 归属，board-project 保持官方一对一绑定。
- BOT 先进入个人资料；去聊天只选择 BOT 筛选；会话列表/筛选常驻；刷新、返回、前进保持路由含义。
- 文件真实编辑，沉浸模式支持文件、编辑、聊天。BOT 分组归属写回原生 profile。
- 从目录卡片、组标题及资料页就地执行创建、换组、移到未分组、改名及解散。覆盖取消、部分失败、回执未知和刷新，沿用原 D01–D10。
- BOT 创建、会话管理及项目功能按最新用户要求逐项追踪；早期实现文档没有入口，不代表用户撤销。原文只明确看板展示/切换，不能凭“管理”一词额外推导所有任务编辑、owner 转移或独立 Desktop 包都已获承诺；这些口径在客户验收需求表单列，不默默排除或扩张。

证据类型：STATIC（源码定位）、AUTO（单元/组件）、CONTRACT（独立核对原生协议与适配器）、LIVE（真实后端）、BROWSER（真实界面操作/截图）、AT（键盘/辅助技术）。AUTO 的隔离测试可以使用受控响应，但这些不能进入生产代码，也不能被描述为 LIVE。

状态仅用：PASS、FAIL、NOT RUN、BLOCKED、PARTIAL；未执行不得记 PASS。每个 PASS 必须说明环境、版本、时间与证据。历史基线为 79 个 AUTO 测试及构建通过，详见 round-01/qa-design-review.md。第 2 轮已归档的全量证据为 [20 文件 / 198 项测试](evidence/round-02-vitest.json) 与 [构建日志](evidence/round-02-build.log)。第 3 轮归档全量结果为 [21 文件 / 205 项测试](evidence/round-03-vitest.json) 与 [构建日志](evidence/round-03-build.log)，本轮新增回归和发现见 round-03/test-evidence-review.md。不能把历史 198 项结果覆盖到后来新增用例。矩阵中 AUTO 引用表示具体测试层的现有证据，不代表整行所有条件已通过。第 4 轮当时用户选择稍后接入浏览器；第 5 轮 Full Access 后已接入，按实际逐项记录，不批量将 BROWSER/AT 改为通过。

第 4 轮最新归档为 [22 文件 / 238 项 AUTO 全通过](evidence/round-04-vitest.json)、[测试日志](evidence/round-04-tests.log) 与[构建日志](evidence/round-04-build.log)。工作区规格及组件证据见 [UI 审核](round-04/workspace-ui-review.md)，目录树与路由边界见 [工程审核](round-04/engineering-review.md)。新增 PRJ-06、FILE-07、IMM-04、IMM-05 引用这些证据；该轮LIVE/BROWSER/AT当时为NOT RUN。第5轮后新增的真实结果以下方引用为准，未覆盖组合仍不能由AUTO推定通过。

第 5 轮增加 BOT 文件/工作空间/技能、定时任务及统一 Hermes 原生连接管理。Notion 仅为普通连接示例，无专用页面或品牌特例，不增加运行位置/设备管理。本轮 [系统用例与局部执行结果](round-05/system-test-cases-and-results.md) 汇总真实单聊、群聊双向同步、测试文件与截图证据，并明确仍待验收的项目；历史第 4 轮 pending 是当时状态，不覆盖新证据。首张旧缓存截图只用于诊断，不参与当前版本 PASS。[第5轮全量JSON](evidence/round-05-vitest.json)已归档32文件333项AUTO通过及构建通过；真实分页/流式停止恢复、项目成员/看板、普通目录沉浸、BOT文件/技能读取/无效cwd、任务管理/本地执行、MCP管理/失败呈现、文件宽屏/手机修后均有证据。完整视觉/认证/审批和其它未执行边界按实际状态记录，不把所有外部授权/读屏当作本次demo的自动阻断。

## 环境与数据

1. 记录 Node、浏览器、OS、Hermes 源码版本、前端版本、服务地址及登录方式；禁止保存密码、cookie、token。
2. 至少准备 default 与两个不同 profile；同名项目/相同 session id 的隔离测试只用受控 AUTO 数据，真实环境以实际可用数据为准，不改造用户历史来制造条件。
3. 文件写入测试仅使用明确的测试目录与可丢弃文档：短 UTF-8、中文名/空格、空文件、嵌套目录、二进制、超预览上限文件。写前记录长度/hash，写后重新读完整文件验证。禁止用用户原文测试截断覆盖。
4. 原生群聊同步验证用标识明确的测试房间/测试内容；正式 UI 与官方客户端各发一条，双向核对 owner、room、作者、顺序。不把浏览器本地记录当同步证明。
5. 项目成员存储保留测试前快照并恢复；失败注入在隔离浏览器存储或 AUTO 环境执行。不得清空用户全部 localStorage。
6. 建议宽度 1440、1280、900、768、640、390、320；正常高度与短窗口；200%/400% 缩放。VoiceOver+Safari/Chrome 和键盘至少各一次。实际验证了哪些组合就记录哪些。

## 测试矩阵

### 登录与连接

| 用例 | 步骤与预期 | 必要证据/现有覆盖 |
| --- | --- | --- |
| AUTH-01 | 未登录直达 session 深链→登录→仍到同一目标，未提前请求受保护资源 | LIVE+BROWSER；未覆盖 |
| AUTH-02 | 正确凭据成功；错误凭据清楚提示并可重试；密码不进日志/存储 | AUTO：auth.test.ts、LoginView.test.tsx；CONTRACT/LIVE/BROWSER 仍按实际执行记录 |
| AUTH-03 | password/OAuth 单独及同时配置，所有官方可用登录方式均可选择 | AUTO：LoginView 覆盖共存/外部独立/方式变化；真实 OAuth BROWSER 待测 |
| AUTH-04 | 401/会话过期→可恢复登录；403/500/超时不得误报无数据 | AUTO：auth、LoginView、App 读取失败重试有覆盖；真实失效/重连待 LIVE |
| AUTH-05 | 退出→受保护页面消失；刷新不可继续访问；无串账号数据 | AUTO：auth 退出状态、draft 清理；完整退出联动/真实 cookie 待 LIVE+BROWSER |
| AUTH-06 | 断网/后端停机/WS 断开→明确状态；恢复后只恢复正确会话且不重复提交 | AUTO 部分（controller）；LIVE+BROWSER 待测 |

### 路由、BOT 与首页

| 用例 | 步骤与预期 | 必要证据/现有覆盖 |
| --- | --- | --- |
| NAV-01 | 各主页面、BOT 资料、单聊/群聊/文件/项目/看板深链刷新定位正确 | AUTO 部分（routes+navigation）；BROWSER |
| NAV-02 | 连续切换过滤/BOT/session→前进后退逐步还原；不得自动新建会话 | AUTO 有；BROWSER |
| NAV-03 | 非法编码、缺失实体、删除后深链→可理解空态与可离开入口 | AUTO 路由输入有；LIVE+BROWSER |
| NAV-04 | 快速跨 profile/同 room id 切换，晚到响应不覆盖当前页 | AUTO 有（navigation/controller）；LIVE |
| NAV-05 | 320–640px 所有全局入口可见或通过菜单可达，当前页可识别 | STATIC 发现 QA-03；BROWSER |
| BOT-01 | 与官方 profile 列表逐项比对姓名、模型、描述、原生部门；无人工伪造分组 | CONTRACT+LIVE |
| BOT-02 | 点击 BOT→资料；点击去聊天→对应筛选清单且右侧未擅自打开/创建 | AUTO；[真实导航](evidence/round-05-bot-chat-navigation.json)assistant筛选、无选中会话、刷新保持PASS |
| BOT-03 | 资料显示拥有/参与项目并正确跳转；owner 不重复列入成员 | AUTO+LIVE+BROWSER |
| BOT-04 | 同名部门不同 section id、无分组、中文长名称、空搜索结果都可区分/恢复 | AUTO：BotsView.test.tsx；真实长名称与布局 BROWSER 待测 |
| HOME-01 | 默认 BOT；选择另一个 BOT 后数据刷新不重置；同 id 不同 owner 项目可区别 | AUTO：HomeView 覆盖切 BOT 清理默认 cwd/保留项目路径；刷新与同名项目仍需补测 |
| HOME-02 | 输入+BOT+项目/目录→真实 session；cwd与选项一致；发送失败保留草稿 | AUTO：HomeView、conversation-drafts、App 首次失败；原生 cwd/真实提交待 LIVE |
| HOME-03 | 中文 IME 确认不误发，Enter 发送/Shift+Enter 换行，连点不重复创建 | AUTO+LIVE+BROWSER |
| HOME-04 | 最近项目/会话入口可用；无历史时说明如何开始而非空白 | AUTO+BROWSER |

### 单聊与会话管理

| 用例 | 步骤与预期 | 必要证据/现有覆盖 |
| --- | --- | --- |
| SES-01 | 跨 profile 按活动时间排序；筛选/搜索后左列表仍在；新建使用当前 BOT | AUTO 部分（SessionsView）；LIVE+BROWSER |
| SES-02 | 点击列表→正确历史；不加载另一 profile 同 id；恢复中禁发 | AUTO 有；LIVE+BROWSER |
| SES-03 | URL 选择刷新后可恢复；空筛选、零会话、失效 session 有入口 | AUTO 部分；BROWSER |
| SES-04 | 回复中/发送中/失败/可继续/已结束与真实状态相符；近期活跃不可当执行中 | AUTO 有；CONTRACT+LIVE |
| SES-05 | 会话管理逐项核对新建、恢复、切换、标题生成与手工改名/归档恢复/删除入口。标题生成不能替代所有管理能力；主代理已明确将后三项纳入必要交付闭环，当前缺口必须补齐，不以旧“最小范围”结案；操作须真实生效，删除有确认且取消不写 | 见客户验收 R-SES-01/02/05/06；新增边界为主代理产品决定P0。LIVE+BROWSER与原生读取，未实现不能虚称支持 |
| SES-06 | 大量会话首屏每 BOT 只读最近一页且独立显示；全部总数与已加载数区分；明确加载更多才请求后页，pins 去重但 offset 固定按原生 limit 推进 | AUTO：session-pagination、useSessionIndex、SessionsView；[真实分页](evidence/round-05-session-pagination.json)初始100/11884、手动200；responseEnd不是完整可交互时间 |
| SES-07 | 轮询仅刷新最近页并保留已加载历史；跨身份/profile 移除时取消旧请求，迟到结果不得复活；读取失败保留现有列表及下一页游标 | AUTO：useSessionIndex；[真实分页](evidence/round-05-session-pagination.json)轮询offset0已验证；身份取消/恢复实际网络路径仍未验 |
| SES-08 | 搜索明确仅覆盖已加载会话；兼容接口 200 条上限不宣称全量，也不提供虚假的继续加载；HTTP401/403/500 不伪装空列表 | AUTO：session-pagination、SessionsView；真实旧接口条件不可用时保持 pending |
| CHAT-01 | 真实发送→逐步显示→完成→刷新与官方历史一致，不缺字/重复 | AUTO controller 有；CONTRACT+LIVE+BROWSER |
| CHAT-02 | 停止→原生停止确认前状态正确，已有文本保留，之后可继续 | AUTO 有；LIVE+BROWSER |
| CHAT-03 | 发送失败保留草稿、明确错误、重试一次；历史加载失败可重试 | AUTO 输入有；LIVE+BROWSER |
| CHAT-04 | 跨会话并行回复、晚到响应、重复事件、断线重连不串话或重复 | AUTO 有；CONTRACT+LIVE |
| CHAT-05 | IME/换行/空文本/快速双击/加载与发送忙态 | AUTO 单聊有；BROWSER |
| CHAT-06 | 阅读旧记录遇到 delta 不跳底；在底部时继续跟随；主动回到最新可用 | STATIC QA-06；AUTO+BROWSER |
| CHAT-07 | 切换会话/文件/页面草稿保留且绝不串发；create 等待时后写的 B 不被 A 的成功清除 | AUTO：conversation-drafts 身份/成功/失败/迁移/退出、第三轮创建竞态回归；BROWSER 待测 |
| CHAT-08 | 长文本、长单词、代码内容、较长历史滚动，不遮挡输入区 | BROWSER |

### 原生群聊

| 用例 | 步骤与预期 | 必要证据/现有覆盖 |
| --- | --- | --- |
| GRP-01 | 原生房间、成员、owner 正确；筛选含 owner 与参与成员；无前端自建历史 | AUTO 筛选有；CONTRACT+LIVE |
| GRP-02 | Lite 发送→官方可见；官方发送→Lite 出现；作者/顺序/文本一致 | [第5轮双向同步](evidence/round-05-group-sync.json)该次LIVE PASS；其它群聊边界不外推 |
| GRP-03 | 加载/发送失败、权限不足、删除房间、无历史、长历史分页提示 | CONTRACT+AUTO+LIVE+BROWSER |
| GRP-04 | 无变化轮询和新增消息都不打断向上阅读；靠底时跟随 | STATIC QA-06；AUTO+BROWSER |
| GRP-05 | 同 room id 不同 owner 不串历史；切群后晚到结果被忽略 | AUTO navigation 有；LIVE |
| GRP-06 | 群聊 IME/重试草稿/防重复；切群再回来时仍防重复；无复制到 localStorage 的业务历史 | AUTO：GroupChatView、conversation-drafts；第 3 轮 App 跨导航发送锁/精确群错误状态回归已转绿，归档205项结果包含该修复 |

### 原生待确认请求（第 3 轮补充）

| 用例 | 步骤与预期 | 必要证据/现有覆盖 |
| --- | --- | --- |
| PROMPT-01 | 原生 server request/canonical prompt 到达后只展示；显式允许/拒绝才回应，选项必须由原生提供 | AUTO：pending-requests、gateway-client；LIVE 待触发真实工具 |
| PROMPT-02 | 批准/拒绝精确路由至 profile/runtime session/prompt/generation，不答到另一 BOT | AUTO：pending controller 精确参数与同 ID 跨 profile；App 状态联动待补 |
| PROMPT-03 | 澄清单选/多选/自由输入/批量题号符合官方格式；多选空集合禁发 | AUTO：PendingRequestsPanel 多选/自由输入/清空及controller批量；LIVE 待测 |
| PROMPT-04 | 取消请求或另一端已解决，卡片撤回；更老 generation 的取消不撤当前卡片 | AUTO：pending request.cancel/settled/旧 generation；LIVE 双端待测 |
| PROMPT-05 | 发送 pending 遇重放/恢复，仍禁重复回答；失败留卡并可显式重试 | AUTO：pending controller in-flight、失败、重复快照；真实网络待 LIVE |
| PROMPT-06 | 已 settled 的旧快照晚到不复活；早快照缺少 live prompt 不误撤卡 | AUTO：pending controller 专门时序用例 |
| PROMPT-07 | 无 profile 时需先确认唯一归属；同 session ID 多 owner 不猜测，不串答/串撤 | AUTO：pending controller unowned/ambiguous 路由用例 |
| PROMPT-08 | 同 prompt_id 新 generation 的表单清空旧输入/错误；同 generation 重放保留尚未提交输入 | AUTO：第三轮 Panel generation 回归（发现后修复）；原同代锁定答案测试保留 |
| PROMPT-09 | 官方已锁定的回答不可修改；其它未答输入可继续；跳过不覆盖锁定回答 | AUTO：Panel 锁定答案已有覆盖；跳过组合/真实原生端仍待核对 |
| PROMPT-10 | 断线/退出清理待确认；旧回应晚到不影响新身份；列表“待确认”与实际卡片一致 | AUTO：controller reset/旧响应及 App.lifecycle 身份失效；待确认列表联动与LIVE仍待补 |

### 项目、成员与看板

| 用例 | 步骤与预期 | 必要证据/现有覆盖 |
| --- | --- | --- |
| PRJ-01 | 与官方核对 owner、路径、归档状态；同 id 不同 owner 分开 | CONTRACT+LIVE+BROWSER |
| PRJ-02 | 项目相关 sessions 与官方一致；点击使用 session 实际 profile 和 cwd | CONTRACT+LIVE+BROWSER |
| PRJ-03 | 添加/移除成员→项目和 BOT 资料同步；owner 唯一且不能误移除 | AUTO；[第5轮成员记录](evidence/round-05-project-member.json)添加assistant→资料参与1→移除，指定步骤LIVE PASS |
| PRJ-04 | 刷新/另一标签页/损坏存储/空间满/禁用存储，不静默丢关系或显示假成功 | AUTO：project-members.test.ts；真实跨标签页/存储受限 BROWSER 待测 |
| PRJ-05 | 项目移除/成员 profile 删除/重复添加/同名不同 owner 的成员隔离 | AUTO+LIVE |
| PRJ-06 | 普通项目页直接显示聊天历史及会话下拉；切换和新建仍留在该项目路由，使用正确 profile/cwd；文件保持选中且未保存草稿不变；owner 与成员人数无需展开即可看到，展开后成员/看板入口可用 | AUTO：[App.navigation](../../tests/App.navigation.test.tsx) 项目内切聊/新建及 file dirty 回归、[file-workspace](../../tests/file-workspace.test.tsx) 真实 ChatView 插槽/折叠摘要/稳定编辑器；见 [R4-UI-01/02](round-04/workspace-ui-review.md)。真实历史、发送、窄屏布局 LIVE/BROWSER pending |
| BOARD-01 | 原生项目一对一看板对应准确；项目和独立看板入口到同一资源 | CONTRACT；[原项目绑定导航](evidence/round-05-board-navigation.json)指定LIVE路径PASS；不覆盖任务编辑 |
| BOARD-02 | 列、任务数、标题、状态与原生 snapshot 一致；未知状态不静默丢任务 | CONTRACT+AUTO+LIVE |
| BOARD-03 | 空看板、慢加载、失败、快速切换不会残留上一板内容 | AUTO+BROWSER |

### 文件与沉浸

| 用例 | 步骤与预期 | 必要证据/现有覆盖 |
| --- | --- | --- |
| FILE-01 | 全局文件多层进入→父级返回；中文/空格路径正确；path 与当前 profile 正确 | STATIC QA-05；CONTRACT+LIVE+BROWSER |
| FILE-02 | 项目多目录、空目录、读取失败/无权限、路径不存在有反馈；刷新还原目录 | LIVE+BROWSER |
| FILE-03 | 编辑可丢弃完整文本→保存→重新读 hash/内容→官方客户端可见 | LIVE+BROWSER；必须真实写盘 |
| FILE-04 | truncated 与 binary 不允许覆盖写；缺字段/空文件分别处理 | AUTO：file-workspace、file-workspace-state；缺字段/空文件边界与真实测试文件 LIVE 待核对 |
| FILE-05 | 脏编辑切文件/项目/后退/退出沉浸/刷新时保护；不写错路径/profile | AUTO：App 脏保护、useHashRoute Back/Hash、file-workspace-state 身份隔离；真实 beforeunload/沉浸 BROWSER 待测 |
| FILE-06 | 保存中防重复；失败留稿可重试；取消采纳最新读取；保存比较编辑基线；外部改变拒写 | AUTO：FileEditor、useFileWorkspace、App冲突回归；[冲突磁盘证据](evidence/round-05-file-conflict-disk.json)原生外部更新未被覆盖PASS；其它保存/取消组合未覆盖，无原子CAS |
| FILE-07 | 项目与沉浸目录树按需读取原生子目录，展开/收起不切换当前文件或清除编辑草稿；失败可按目录重试；同一读取未结束时不重复请求；跨 owner/根目录后旧缓存及迟到结果不污染当前树；点击另一文件仍执行脏保护 | AUTO：[FileTree](../../tests/FileTree.test.tsx) 懒展开/收起缓存/并发去重/重试/跨 owner 迟到、[file-workspace](../../tests/file-workspace.test.tsx) 两工作区保稿、[App.navigation](../../tests/App.navigation.test.tsx) 实际适配器调用与点击文件脏保护；见 [R4-UI-04](round-04/workspace-ui-review.md) 和[工程审核](round-04/engineering-review.md)。[真实普通目录展开并读取child](evidence/round-05-immersive.json)保留聊天草稿；文件dirty、跨owner/失败恢复仍只有AUTO，键盘/滚动未验 |
| FILE-08 | 文件页在 1920 宽度不再收缩为约 466px；390 宽度下仍无横向溢出，长路径、保存、取消和沉浸入口可达；修复不能改变聊天列宽 | STATIC：限定 `.main-shell > .workspace-view.page-width` width 修复；R5-QA-02宽屏及R5-QA-03手机logo修后图已复核；[390布局](evidence/round-05-mobile-layout.json)无溢出/菜单Esc关闭；手机编辑器及其它断点仍pending |
| IMM-01 | 大屏文件/编辑/聊天独立滚动，输入与保存入口始终可达 | BROWSER 对照 Notion 参考 |
| IMM-02 | 900/768/640/390px 与缩放时三个核心区域都可达，不删除聊天 | STATIC QA-04；BROWSER |
| IMM-03 | 切文件不清空聊天草稿/重发；退出与重新进入保留正确 session 路由 | AUTO+BROWSER |
| IMM-04 | 普通文件目录可进入沉浸、创建真实 session、退出回到原文件页；进入时固定 cwd，之后浏览子目录不得更改新会话工作目录；fileOwner 与 chatProfile 可不同，默认目录按 fileOwner 读取而会话按 chatProfile 创建；深链刷新保留两种身份、cwd 和会话 | AUTO：[routes](../../tests/routes.test.ts) schema/特殊字符/固定 cwd/独立身份往返，[App.navigation](../../tests/App.navigation.test.tsx) 普通目录进入/创建/退出/深链恢复及不同文件 owner 与聊天 profile，[file-workspace](../../tests/file-workspace.test.tsx) 入口回调；见 [R4-UI-03](round-04/workspace-ui-review.md) 和[工程审核](round-04/engineering-review.md)。[真实目录沉浸](evidence/round-05-immersive.json)固定测试cwd、展开树/未发草稿保留、退出文件路由PASS；跨身份创建/刷新组合仍pending |
| IMM-05 | 沉浸模式断线时全局连接状态、错误及重连入口可见；重连不主动离开工作区；认证失效且文件为 dirty 时展示保稿原因，保留编辑器及未保存文字，由用户显式决定取消编辑/离开；提示不能盖住输入和保存入口 | AUTO：[App.navigation](../../tests/App.navigation.test.tsx) 沉浸深链断线提示、[file-workspace](../../tests/file-workspace.test.tsx) 提示插入/重连回调不卸载 dirty 编辑器；[App.lifecycle](../../tests/App.lifecycle.test.tsx) 已覆盖普通文件页认证失效保稿，未把它当作沉浸认证组合的直接执行证据。见 [R4-UI-05](round-04/workspace-ui-review.md)。实际沉浸认证失效组合、重连成功恢复和提示布局 LIVE/BROWSER pending |

### BOT 管理与统一原生连接（第 5 轮追加）

| 用例 | 步骤与预期 | 必要证据/现有覆盖 |
| --- | --- | --- |
| BOT-MGMT-01 | 目录点击卡片先打开浅色名片且不改 URL；名片显示真实身份/职责/模型/技能/会话/BOT ID，只保留“开始聊天 / 查看详情”；关闭、Escape、遮罩、焦点回卡片；详情默认SOUL，SOUL/记忆/日记/文件/工作空间/技能/项目/设置/任务/连接由Tab承载并写入路由；刷新/返回恢复同BOT；文件草稿切页签/切BOT/全局导航只有一次保护且不提前清稿 | AUTO源码入口：BotPreviewDialog/BotsView、BotProfileManagement、App导航；历史[BOT去聊天/刷新](evidence/round-05-bot-chat-navigation.json)和[390工作空间](evidence/round-05-bot-mobile.png)仅保留旧版证据；当前统一回归未执行 |
| BOT-MGMT-02 | BOT 配置文件根来自原生 roster path；SOUL使用专用端点并区分未创建/空内容；记忆优先`MEMORY.md`/`USER.md`并支持最多三层profile-local Markdown；日记只收合法直接层`YYYY-MM-DD.md`；其它root Markdown归文件；缺目标不回退default；二进制/截断/外部冲突/链接目标变更拒写，失败留稿 | AUTO源码：bot-profile-api、BotProfileManagement；[QA文件保存](evidence/round-05-bot-file-save.json)仅证明历史单文件写回。测试源码已同步但未运行；见[BOT文档栏目](customer-acceptance/bot-document-tabs-20261121.md) |
| BOT-MGMT-03 | 默认工作目录读取准确；设置前验证真实目录；只提交 terminal.cwd，保持已有会话 cwd；保存中切 BOT 的迟到结果不覆盖新 BOT | AUTO：bot-profile-api、BotProfileManagement；[无效cwd](evidence/round-05-bot-workspace.json)原生拒绝、留稿、取消恢复原cwd已验；有效目录修改/还原未验 |
| BOT-MGMT-04 | 技能列表/全文/正文修改/启停/防 Agent 修改均按选定 BOT；启停与保护互不替代，用户仍能编辑受保护技能；请求失败不丢草稿或假成功 | AUTO：bot-profile-api、BotProfileManagement；[嵌套全文](evidence/round-05-skill-detail.json)2380字符编辑取消已验；真实技能写入/启停/保护未改，symlink锁原生限制明确 |
| AUTO-01 | 任务按当前 BOT 列出；创建/编辑保存真实计划，重命名保留原 schedule/skill/script 字段；时区与下次运行明确；创建回执未知不自动重建 | AUTO：bot-automation-service、bot-automation-ui；[暂停任务管理](evidence/round-05-cron-lifecycle.json)创建/改名/历史/删除已验 |
| AUTO-02 | 暂停/恢复与立即运行/停止运行区分；运行记录打开原生 owner/session；同 job id 跨 BOT 不串响应；失败保留原任务 | AUTO：bot-automation-ui；[本地no_agent执行](evidence/round-05-cron-execution.json)ok/completed、UI历史marker、无外投已验；原生trigger启用暂停任务，文案须明确；停止/模型/外投未验 |
| AUTO-03 | 删除有明确目标及确认；编辑草稿受全局脏保护；保存防重，失败留稿，取消才清稿 | AUTO：bot-automation-ui、App.bot-management（三类管理dirty保护）；真实删除已有记录，完整dirty浏览器组合未验 |
| CONN-01 | 原生连接统一呈现；Notion 使用同一条目/详情/动作逻辑，无专用页面；明确当前 BOT，原生不可用/读取失败/空列表分开 | AUTO：connections-hosted；原生官方连接不可用有真实明确说明；可用目录/账号操作仍待条件 |
| CONN-02 | MCP 列表/新增/启停/测试/删除固定 owner；插件提供项不误当可编辑用户配置；编辑时保留其它服务与未改凭据，配置已改变或目标消失时拒绝覆盖 | AUTO：connections-mcp-service、connections-mcp-ui；[QA配置管理](evidence/round-05-mcp-deleted.json)已清理；[真实探测](evidence/round-05-mcp-probe.json)失败正确呈现；不能当外部服务已连通 |
| CONN-03 | 原生授权只使用安全返回链接；成功以原生状态确认；切 BOT 后停止或隔离旧流程，取消失败不假装已取消；不显示原始秘密错误/URL凭据 | AUTO：connections-mcp-ui、connections-hosted；实际 OAuth 与返回路径 LIVE+BROWSER pending |
| CONN-04 | 账号重连/别名/移除按 connection_id；共享成员修改使用最新 revision 并尊重组织锁；dirty 别名编辑失败保留；不误操作同名条目 | AUTO：connections-hosted；真实账号关系操作须可恢复，LIVE pending |

### 部门与 BOT 目录闭环（客户验收新增）

详细可执行步骤与状态以 [客户矩阵 D01–D10、B01–B05](customer-acceptance/test-matrix.md) 为准。以下都是必验动作，不以独立 service 或组件测试替代真实页面完整往返。

| 用例 | 步骤与预期 | 必要证据 |
| --- | --- | --- |
| DEPT-01 | 从 BOT 页发现管理入口；创建部门并选成员，提交后以原生 section ID/名称确认；空名/零成员拒绝，取消不写 | CONTRACT+AUTO+LIVE+BROWSER |
| DEPT-02 | 未分组 BOT→已有部门→另一部门→未分组；各阶段刷新及回资料后归属一致，不能误开聊天或改其它 BOT | CONTRACT+AUTO+LIVE+BROWSER |
| DEPT-03 | 改名保留 section ID 并更新所有当前成员；CAS 冲突、部分成功、结果未知按成员显示，刷新核对，不自动重发 | CONTRACT+AUTO+限定真实验证 |
| DEPT-04 | 解散部门先取消无写，再确认；成员归未分组，BOT/会话/技能不删除；另一客户端/刷新读取原生归属验证 | CONTRACT+AUTO+LIVE+BROWSER |
| DEPT-05 | 保存中防连点，离开取消保表单；跨身份/卸载晚回执不改新页面；空组和排序的原生客户端限制清楚说明 | AUTO+BROWSER；未知故障不在用户对象上制造 |
| BOT-DIR-01 | 卡片显示真实技能数、普通会话总量、默认模型；加载/失败/未知/真实零区分；ROLE/SOUL 配置路径不占角色简介，项目 cwd 保持可用 | CONTRACT+AUTO+LIVE+BROWSER |

### 可访问性与界面

| 用例 | 步骤与预期 | 必要证据/现有覆盖 |
| --- | --- | --- |
| A11Y-01 | Tab/Shift+Tab/Enter/Space 完成主路径；焦点可见且未被滚动裁切 | STATIC 部分问题；BROWSER+AT |
| A11Y-02 | 文件已改为页内编辑：文件内容区/输入/保存取消有明确名称；关闭后焦点可达且无隐藏陷阱 | AUTO：FileEditor 命名输入与按钮；STATIC 无旧模态层；实际 Tab/读屏/关闭焦点 AT 待测 |
| A11Y-03 | 实际各状态前景/背景对比；普通文本≥4.5:1；关键小字可读 | STATIC QA-08；计算+BROWSER |
| A11Y-04 | 320px/400% 缩放仍可操作，不把主要功能隐藏；触控目标不重叠 | BROWSER |
| A11Y-05 | 输入/图标按钮有名称，选中导航可感知，错误关联，加载/完成有适当播报 | STATIC QA-10；AUTO+AT |
| A11Y-06 | prefers-reduced-motion；流式不逐 token 扰民播报；焦点不随轮询抢走 | AUTO+AT |
| UX-01 | 面向普通中文用户：文案一致、置顶/在线/运行状态真实、不暴露无用协议术语 | STATIC QA-11；BROWSER |
| UX-02 | 飞书常驻列表、WorkBuddy 主输入、Notion 工作区意图满足；长名/零数据/失败状态可读 | BROWSER+参考图对照 |

## 执行与结果记录

每轮先跑对应变更的有意义测试，必要时补契约测试；全部修复合并后统一跑 `npm test`、`npm run build`。不通过反复跑同一绿灯替代新增覆盖。原生服务不可用时明确记录 LIVE/BROWSER 的阻碍与已完成部分。

每条执行结果使用以下字段：用例 ID、提交/工作树版本、日期、环境、准备数据、操作、预期、实际、状态、证据文件/源码行、缺陷 ID、复测轮次、清理结果。截图建议命名 `round-02-NAV-05-390px.png`，存放 `docs/qa/evidence/`；不采集凭据或无关用户私密内容。

首次完整体验序列：登录深链 → BOT 资料 → 筛选列表 → 真实单聊与停止/重试 → 快速切换 → 原生群聊双向同步 → 项目 owner/member → 测试文件修改并重新读取 → 沉浸与窄窗口 → 原生看板 → 退出并刷新。

发布验收：无未解决 P0/P1；客户需求矩阵中的必需流程有对应层级证据；AUTO 与构建通过；失败/恢复、取消和窄窗口路径通过；测试写入已清理或明确交付保留，已知限制清楚列出。早期“最多 8 轮”是历史安排，不构成当前完成工作的停止条件；不能因为达到轮数或测试全绿而隐去尚未执行的关键体验。
