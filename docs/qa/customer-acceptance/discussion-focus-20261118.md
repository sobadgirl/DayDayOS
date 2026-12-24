---
_id: 01MA13XNWX3J9CEA
---
# 短窗口优先继续讨论：2026-11-18

状态：**已完成已加载后代表任务的限定交付**。用户可以读讨论线索、核对真实身份与工作地点、回原消息附近继续输入；单聊、原生群聊和跨owner项目/文件分别验收。最终80文件1026个测试项全部通过，类型检查、构建及216文件/预览一致性通过，浏览器空间14已释放。这里不包含真人理解度或效率研究，也不把正文增高视为任务成功的充分证据。

本轮追踪 **FEATURE:UX-07 → R-UX-05 → X08**。标题、身份/状态与直接操作常驻，完整资料和低频标题生成放在命名详情中；“会话操作”、未知回执核对和异步异常保持可达。[五层方案](../../proposals/discussion-focus.md)保留改动前事实、设计假设和验收标准。框架配套 **R-UX-04 / X07 / MR-02** 已以原重叠输入序列限定关闭已知compact交叠窗口；CW-01B可信材料分层、DF-01触控尺寸与DF-02初载上下文状态仍开放，见[问题表](issues.md)。

## 分层结果

| 层级 | 实际结果 | 边界 |
| --- | --- | --- |
| STATIC / CONTRACT | 共享头部/详情、原生BOT与材料owner接线、群归属与时间单位已核对；无新业务记录或发送/管理协议 | 原生身份不代表新增授权、群主或管理员 |
| AUTO 定向 | 头部最终9文件141/141；MR-02组合3文件39/39；类型检查通过 | 两组不相加为全量；迟到/unknown/生成失败等主要由隔离AUTO覆盖 |
| AUTO 全量 / 构建 | 80文件1026/1026个测试项、typecheck/build通过 | 测试项按Vitest的assertionResults计，不是expect调用次数；保留既有大chunk提示，不是性能基准 |
| 版本 / 预览 | 216文件SHA/bytes与冻结清单相同，9改/4增/0删；5181 HTML/JS/CSS逐字节匹配dist；浏览器后0源码差异 | 无Git，不虚构commit或PR；13为总受影响文件，不能再加4 |
| LIVE / BROWSER | 已加载单聊核对/返回续写、真实cwd文件入口、群成员归属、跨owner项目与目录；1440/1280/有效1024/390代表尺寸和1280/390初载 | 没有本轮模型发送或原生写入验收，不外推所有对象/异常/名称组合 |
| AT | 实际键盘激活详情、Escape收起并恢复可见触发器、继续输入 | 管理取消后focus为BODY，不称恢复通过；无完整Tab、读屏、软键盘或实体设备认证 |
| 真人成效 | 未开展研究 | 不编造理解度、任务用时、满意度或效率收益 |

全量[JSON](../evidence/discussion-focus-20261118/full-tests.json)和[日志](../evidence/discussion-focus-20261118/full-tests.log)、[类型检查](../evidence/discussion-focus-20261118/typecheck.log)、[构建](../evidence/discussion-focus-20261118/build.log)已归档。[独立产物核验](../evidence/discussion-focus-20261118/verification-audit.json)与[说明](../evidence/discussion-focus-20261118/verification-audit.md)核对源文件、dist和预览，不重复运行测试或浏览器；其“浏览器待验”是核验写作时点，最终状态见[交付汇总](../evidence/discussion-focus-20261118/verification-summary.json)与本报告。

## 真实任务与可观察结果

| 任务 | 已执行结果与证据 | 未据此宣称 |
| --- | --- | --- |
| X08.1 回到讨论并续写 | [同一会话尺寸记录](../evidence/discussion-focus-20261118/same-task-layout.json)保留原生QA对象、草稿、展开消息及文件布局，标题/BOT/目录摘要和直接操作可辨；[核对旅程](../evidence/discussion-focus-20261118/context-task.json)真实滚轮回到指定长消息后续写“继续核对。” | 布局初图并非同一阅读起点，不称每屏同时看到长请求与后续回复；没有真人“更快读懂”数据 |
| X08.2 核对地点后回原处 | 1280详情显示完整可选择cwd、BOT、原生时间与6条计数；展开/关闭后长消息顶部偏移约0.156px不变，原请求附近保留，Escape返回触发器。[文件入口](../evidence/discussion-focus-20261118/file-action.json)到真实cwd，[返回](../evidence/discussion-focus-20261118/file-return.json)保留聊天稿和阅读点 | 初载上下文未返回时仍可能暂示无目录，列DF-02；不把当前文件内容当发送时材料 |
| X08.3 管理可达与取消 | [管理/移动记录](../evidence/discussion-focus-20261118/management-and-mobile.json)进入改名、输入QA标题、取消并接受放弃确认；原标题、聊天草稿与阅读点保留，没有提交 | 取消后focus BODY，未证明管理焦点完整恢复；本轮未真实生成标题、归档、删除或构造unknown，相关行为限AUTO |
| X08.4 跨owner项目/目录继续 | [项目记录](../evidence/discussion-focus-20261118/project-owner-task.json)使用原生default/p_ef62a678与assistant聊天，1280/1024和沉浸390常驻区分材料所属与聊天BOT，详情可核对完整项目/cwd，原稿续写；[文件记录](../evidence/discussion-focus-20261118/files-owner-task.json)验证真实目录default与聊天assistant的同类差异 | 这些是未发送草稿，没有创建新会话或写用户项目；不把owner/member变成调度或权限角色 |
| X08.5 群聊归属与成员 | [群记录](../evidence/discussion-focus-20261118/group-task.json)核对真实default作用域、2个成员default/assistant，1280→390打开详情并续写原群稿，最后清空 | 未发送或验证多人实时生成；不添加群cwd、单聊会话管理或虚构群主 |
| X08.6 短窗口/局部键盘 | 390详情展开/关闭后同长消息顶部约0.063px，原请求约49.063px，输入始终可达并追加“小屏继续。”；[初载记录](../evidence/discussion-focus-20261118/initial-loads.json)单独验证390/1280 reload无页面横溢、草稿为空 | 不是完整AT或软键盘验收；极长BOT/项目名与异常叠加未全部LIVE |

[群展示契约](../evidence/discussion-focus-20261118/group-presentation-contract.json)确认`BotGroup.ownerProfile`沿用既有`groups.list`请求profile，显示名只从同profile的BOT匹配；“所属BOT”只是该原生作用域。原生更新时间以秒提供，显示层转换一次。未知归属不静默替成default，异主材料提示独立换行，同profile不因显示名不同误判异主。

[空间比较](../evidence/discussion-focus-20261118/layout-comparison.json)显示聊天正文1440从485.0到540.1px、1280从385.0到440.1px、1024从230.9到258.9px、390从361.9到379.1px。这是同对象/布局的空间辅证，首可见消息不同，不是逐像素阅读前后对照。详情临时展开使1280正文降至211.6px、390降至142.6px；收起后恢复440.1/379.1px并续写，支持主动核对后返回的任务设计，不表示常开仍有充裕正文。[独立视觉复核](../evidence/discussion-focus-20261118/visual-review.md)同时审查普通、群、项目/文件异主与沉浸证据，限制没有被净高数字抵消。

## MR-02：原重叠序列的限定关闭

[修前RED](../evidence/discussion-focus-20261118/workspace-wheel-first.json)在旧实现的新11项中8失败/3通过；修后[定向JSON](../evidence/discussion-focus-20261118/workspace-wheel-targeted.json)、[日志](../evidence/discussion-focus-20261118/workspace-wheel-targeted.log)为3文件39/39，[类型检查](../evidence/discussion-focus-20261118/workspace-wheel-typecheck.log)通过。[实现诊断](../evidence/discussion-focus-20261118/workspace-wheel-diagnosis.md)保留全部范围及原始结果。

实现只在事件时实际容器已低于compact阈值、旧多栏仍可命中的窗口内，按更新队列中的上一合法任务拒绝异栏wheel覆盖。真实pointer/key/touch、显式show、身份变化和正常宽屏wheel仍生效；没有150ms等待、全局手势锁、滚轮转发、新业务状态或默认滚动拦截。

[原交叠复验](../evidence/discussion-focus-20261118/wheel-overlap-attempt-1.json)直接执行wheel 1800后立即resize，没有等待静止或在两者间快照。11个editor wheel后，seq14确实在800视口、`data-compact=false`时落到chat，随后单面提交仍保留editor，390可读TC-08且草稿/hash不变。[独立复核](../evidence/discussion-focus-20261118/wheel-overlap-review.md)将其与上一轮原失败对照：不是未触发竞态，也不是用静止序列替代原条件。

[后续明确切聊天](../evidence/discussion-focus-20261118/wheel-continuation.json)仍优先，缩窄后直接续稿；该记录首次fileContinued没有位移，不冒称滚动成功。[实际续读](../evidence/discussion-focus-20261118/file-actual-continuation.json)另记录真实滚轮后scrollTop 2142→2262、TC-08附近继续至TC-09。原交叠记录未在滚轮与resize之间测阅读块，因此不单凭它宣称同一文字像素偏移完全相同；它也不证明尾帧绝未滚动旧chat内部。宽屏到宽屏重排、物理触控板惯性与全部设备仍未验证。上一轮[原失败诊断](../evidence/task-continuity-20261118/immersive-wheel-diagnosis.md)及错误显示chat的原图原样保留。

## 头部交接、原始失败与限制

[实现交接](../evidence/discussion-focus-20261118/header-implementation.md)记录`DiscussionHeader`、至少640px容器下两行排布、保持挂载的详情和外露标题生成反馈。详情按profile+stored/newdraftScope隔离，runtime补齐不关闭核对；标题反馈另按profile+stored+runtime隔离。归档状态、会话管理和执行异常保持原入口。

头部首轮[JSON](../evidence/discussion-focus-20261118/header-first.json)及[日志](../evidence/discussion-focus-20261118/header-first.log)为136/137：新wheel夹具未模拟默认滚动，补真实scrollTop/scroll顺序后[首版](../evidence/discussion-focus-20261118/header-before-owner.json)137/137、[类型检查](../evidence/discussion-focus-20261118/header-typecheck-before-owner.log)通过；未改生产阅读实现或放宽位置断言。随后补齐材料owner，新增4项组件用例和App既有两条跨owner集成断言，得到[最终141/141](../evidence/discussion-focus-20261118/header-final.json)、[日志](../evidence/discussion-focus-20261118/header-final.log)及[类型检查](../evidence/discussion-focus-20261118/header-typecheck-final.log)。首版结果保留，未冒充最终版本。

- **DF-01开放**：390实测新建会话80×32、查看文件60×30；BOT、会话操作、详情为40px高，见同任务与管理/移动JSON。动作可达不等于全header40px或全触控合规。其他按钮视觉估测不冒充精确量测。
- **DF-02开放**：首次goto会话资料尚在加载时曾观察到“正在读取会话…”同时摘要“未设置工作目录”，随后正确读取cwd。未单独留截图；[ChatView条件](../../../src/components/ChatView.tsx)与汇总限制记录此边界。已加载后核对通过不等于未知/加载/真实空值已全面区分。
- 管理取消焦点BODY、极长名称/多行异常组合、完整Tab/读屏、真实zoom、软键盘和实体Mac触控板均不写为通过；标题生成busy/error与unknown恢复主要限AUTO。
- **CW-01B开放**：仍保留完整公开原文，没有可靠结构就不按`Attached Context`字符串猜问题/附件，不把当前磁盘内容替换历史材料。真人任务成效未研究。

## 数据、版本与工具交接

[交接](../evidence/discussion-focus-20261118/browser-handoff.json)记录ego-browser 2.2.1、空间14完成`finish({keep:[]})`，本轮页面释放。既有dev5180、preview5181与原生9120保持运行，没有新启服务。浏览器后216个源码文件与冻结清单仍完全一致。

[最终页面状态](../evidence/discussion-focus-20261118/browser-final-state.json)记录普通/群/项目/目录验收草稿已清空、原QA标题保留；没有模型发送、生成标题、文件保存、改名提交、会话创建、归档、删除或成员变更。原生[前](../evidence/discussion-focus-20261118/native-before.json)/[后](../evidence/discussion-focus-20261118/native-after.json)为相同6个row ID，[文件前](../evidence/discussion-focus-20261118/fixture-before.json)/[文件后](../evidence/discussion-focus-20261118/fixture-after.json)三份既有QA材料SHA一致。上轮shell创建的任务连续性材料本轮仅复用，不冒称本轮应用保存证据；原QA会话、群和文件按既有交接保留。

三类产物：可运行代码与启动依赖见[应用README](../../../README.md)和[架构](../../ARCHITECTURE.md)；五层设计、功能/需求/测试与当前结果见[文档入口](../../README.md)；工具选择与同任务对比、真实重叠事件、初载/resize及局部AT方法见[工具入口](../../../../tools/README.md)和[浏览器指南](../../../../tools/guides/browser-verification.md)。没有新增工具或业务真源；旧报告和失败证据均保留。
