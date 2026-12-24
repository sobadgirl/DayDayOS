---
_id: 01MA13XNZCRWC1S2
---
# 回到工作后核实对象与地点：2026-11-18

状态：**代表任务已完成限定验收**。最终82文件1075个测试项、类型检查、构建及219文件/预览一致性通过；冷打开、受控传输失败与恢复、跨owner核对、指定按钮尺寸及管理取消回焦已取得真实浏览器证据。主任务是回到已有工作，分清已知、未知与失败，核对真实BOT/项目/目录，再继续原稿。对应 **FEATURE:UX-08 → R-UX-06 → X09**，具体五层取舍、改动前事实、状态文案和阻断标准见[方案](../../proposals/session-context-confidence.md)。没有真人研究结论。

DF-02按初载、保值、恢复和隔离AUTO的范围限定关闭；DF-01按指定390动作尺寸、DF-03按同对象接受取消后的回焦旅程限定关闭。DF-04跨owner项目首发归属承诺与DF-05重试状态切换后焦点仍开放。仅新增读取阶段和展示推导，当前cwd、发送、引用和文件root优先级保持；不造新业务记录，不因展开详情追加原生请求。CW-01B可信提问/材料分层继续开放，MR-02上一轮已知compact交叠窗口的限定结论不扩展。

## 分层结果

| 层级 | 本轮验收内容 | 当前状态 |
| --- | --- | --- |
| STATIC / CONTRACT | 摘要/项目/历史恢复独立，原生null/缺字段/来源冲突可辨；同身份保旧值、跨身份隔离；操作路径不变 | 最终hook、纯展示推导、ChatView与App已接线；本机Desktop/WebApp契约已核对，未冒充LIVE结果 |
| AUTO 定向 | 首次/后台/失败/取消读取、项目保值、标题更新abort、身份/迟到、请求次数；指定触控与焦点行为 | 上下文4文件86/86，UI相关7文件70/70，App最终53/53；重叠范围不相加，原始失败保留 |
| AUTO 全量 / build | 最终源的类型检查、全量测试、构建，保留原失败 | 82文件1075/1075个测试项、typecheck/build通过；既有大chunk提示保留 |
| 版本 / 预览 | 前后源码清单与构建/预览对应；无Git不虚构commit | 最终219文件SHA/bytes与冻结一致，较216基线10修改/3新增/0删；5181 HTML/JS/CSS逐字节匹配dist |
| LIVE / BROWSER | 冷打开→核对地点→继续；已有路径刷新→保线索→恢复；真实跨owner工作区；指定尺寸 | 1280/390冷打开与真实原生读取、1280核对后续稿、隔离GET阻断下1024/390重试恢复、跨owner项目/目录限定通过；传输故障不是后端故障或假业务响应 |
| AT | 详情/重试/管理取消后可见焦点、指定390操作矩形、回原稿输入 | 管理取消后DOM焦点回可见会话操作，下一Tab到详情；三个指定动作实际40px高。焦点环视觉、完整读屏/软键盘/全触控未验 |
| 真人成效 | 用户理解状态与继续工作的成本 | 未开展，不编造数据 |

## 已接线与AUTO证据

[本机原生契约](../evidence/session-context-confidence-20261118/context-native-contract.json)核对Desktop/WebApp实际使用的会话详情、原生sessions行投影、profile范围项目RPC和Lite适配器：成功摘要的`cwd:null`可表示空字段，缺字段/runtime undefined不能证明空；成功项目null和查询失败不同。不是另一个gateway平台包装API，也不是新LIVE响应。

[上下文模块交接](../evidence/session-context-confidence-20261118/context-implementation.md)与[UI交接](../evidence/session-context-confidence-20261118/ui-implementation.md)记录最终机制。`useSessionContext`以idle/pending/ready/error/offline/disabled表达真实读取阶段，同key刷新/失败保值，断线/禁用/标题与归档更新取消请求后有终态；迟到回执保持身份隔离。纯`deriveSessionContextPresentation`只以既有effectiveCwd为主路径，源信息用于说明已知/冲突，不重新选目录；工作区已知项目与目录归属查询分别表达。未知固定工作区使用pending/unavailable，只有普通草稿才默认BOT目录。

ChatView把目录与项目的短状态各自标明对象并置于可换行区域，完整路径和解释仍在详情；文件入口沿用原cwd条件及callback。取消管理只在接受关闭、同scope且当前入口可见/可用时preventScroll回焦，拒绝放弃保编辑焦点，切身份/导航不抢新焦点。指定手机按钮在最终390视口实测40px高；管理取消的DOM回焦和下一Tab已验证，但这不等于全触控或完整AT通过。

最终[全量JSON](../evidence/session-context-confidence-20261118/full-tests.json)逐测试项为82文件1075/1075，[日志](../evidence/session-context-confidence-20261118/full-tests.log)、[类型检查](../evidence/session-context-confidence-20261118/typecheck.log)与[构建](../evidence/session-context-confidence-20261118/build.log)完成。测试项按Vitest assertionResults计，不是expect调用次数。[冻结清单](../evidence/session-context-confidence-20261118/source-manifest.json)为219文件，[改动前清单](../evidence/session-context-confidence-20261118/source-before.json)保留216基线；构建的大于500KB提示不是失败，也不构成性能基准。

### 原始失败与定向结果

- hook[修前RED](../evidence/session-context-confidence-20261118/context-hook-first.json)原9项通过、新7项失败；实现后[16/16](../evidence/session-context-confidence-20261118/context-hook-targeted.json)。[展示初轮](../evidence/session-context-confidence-20261118/context-presentation-first.json)46/47唯一失败是matcher要求显式`note:undefined`，改为验证实际省略值，未改生产；[组合初轮](../evidence/session-context-confidence-20261118/context-integration-first.json)85/86原重试测试将清错当完成，改等真实ready并保原null/error/loading断言。最终[4文件86/86](../evidence/session-context-confidence-20261118/context-targeted.json)及[类型检查](../evidence/session-context-confidence-20261118/context-typecheck.log)通过。
- [管理焦点首次](../evidence/session-context-confidence-20261118/management-focus-first.json)11/11。UI[首次组合](../evidence/session-context-confidence-20261118/header-first.json)123项中120通过、3个App失败，不能写整组通过；其中UI相关7文件70/70，详见UI交接和[类型检查](../evidence/session-context-confidence-20261118/ui-typecheck-first.log)。
- App[首次独立](../evidence/session-context-confidence-20261118/app-context-first.json)50/53与上述组合有一次执行重叠，两份原记录保留、不相加。[诊断](../evidence/session-context-confidence-20261118/app-context-diagnosis.md)说明三项是新夹具的既有生命周期校准：摘要runtime触发刷新、legacy目录读取误挂住bootstrap、发送前已有bootstrap目录调用。均未修改生产代码、延长timeout或放宽业务断言；[最终53/53](../evidence/session-context-confidence-20261118/app-context-final.json)及[日志](../evidence/session-context-confidence-20261118/app-context-final.log)通过。隔离假数据不冒充真实网络故障。

### 最终接线修正与版本

首版全量82文件1075/1075及构建通过后，独立STATIC发现runtime.loading曾由ready/error间接推导，遗漏ready=true且再次loading的情况。改为直接透传既有thread.loading，不改变runtime或操作路径；详见[App诊断末节](../evidence/session-context-confidence-20261118/app-context-diagnosis.md)。首版[全量](../evidence/session-context-confidence-20261118/full-tests-first.json)、[清单](../evidence/session-context-confidence-20261118/source-manifest-first.json)、[类型检查](../evidence/session-context-confidence-20261118/typecheck-first.log)、[构建](../evidence/session-context-confidence-20261118/build-first.log)及[首版审计](../evidence/session-context-confidence-20261118/verification-audit-first.json)保留，不作最终结果。

直接透传修正后重新冻结并完成全量/类型检查/构建，再开始BROWSER，没有混版。[最终独立核验](../evidence/session-context-confidence-20261118/verification-audit.json)及[说明](../evidence/session-context-confidence-20261118/verification-audit.md)对应`index-MJ5JtDNN.js`（830493字节）、`index-BUC7Yqdh.css`（151032字节）与HTML（449字节），219源码及5181静态产物均一致。旧`index-BNDwFUUi.js`只属于first历史；审计未重复运行测试或浏览器。

## 代表任务与失败恢复

[浏览器任务汇总](../evidence/session-context-confidence-20261118/browser-summary.md)与下表采用同一最终版本；只据实际动作与证据关闭对应范围。

| 场景 | 实际动作与结果 | 结论边界 |
| --- | --- | --- |
| X09.1 冷打开 | [1280被动轨迹](../evidence/session-context-confidence-20261118/cold-1280-probe.json)和[390轨迹](../evidence/session-context-confidence-20261118/cold-390-probe.json)从“正在读取会话/正在核实工作目录”到真实QA路径、项目独立核对后稳定；没有中途伪称“未设置” | 轨迹证明状态变化，完成截图不能单独证明加载过程；明确null/未提供字段主要限AUTO |
| X09.2 核对后继续 | [核对前](../evidence/session-context-confidence-20261118/task-before-details.json)、[展开](../evidence/session-context-confidence-20261118/task-details.json)、[收起](../evidence/session-context-confidence-20261118/task-after-details.json)保原稿、消息展开与同首段offset 30.375px，完整路径/身份可读；[后续记录](../evidence/session-context-confidence-20261118/rename-cancel-focus.json)显示原稿已追加“已核实。” | 保持同消息附近并续写，不是跨刷新永久阅读恢复 |
| X09.2 首次失败与已有路径恢复 | [最终失败轨迹](../evidence/session-context-confidence-20261118/controlled-failure-probe.json)先无路径时进入“会话资料/工作目录暂不可用”，真实runtime与列表陆续到达后保路径和原生标题，错误继续可见；[重试前](../evidence/session-context-confidence-20261118/failure-before-retry.json)与[仍失败](../evidence/session-context-confidence-20261118/failure-retry-still-blocked.json)保当时已输入草稿和消息offset | 仅隔离QA页阻断精确摘要GET；不是后端返回业务错误，不宣称所有错误分支LIVE |
| X09.2 解除故障后续写 | 清除阻断后[390恢复](../evidence/session-context-confidence-20261118/recovery-390.json)，目录/错误状态归于真实结果；[继续输入](../evidence/session-context-confidence-20261118/recovery-continued.json)在原稿追加“恢复后继续。”，显式重新聚焦输入后续写，焦点位于可见textarea；[1024记录](../evidence/session-context-confidence-20261118/recovery-1024.json)无横溢 | 输入于该失败流程中的稿保留；失败重试及恢复瞬间焦点仍为BODY，列DF-05；没有声称自动回焦、跨reload保存未发送稿或创建/发送成功 |
| X09.3 空值/来源冲突 | AUTO覆盖明确null、缺字段、runtime ready但loading、摘要和现有路径不一致；App验证不改实际文件root | 本轮未制造真实空目录数据或写原生记录，不把AUTO当LIVE |
| X09.4 跨owner项目/目录 | [项目详情](../evidence/session-context-confidence-20261118/project-cross-owner-details.json)保default项目与assistant聊天、完整根目录，lookup null时说明当前工作区项目仍在；[未展开](../evidence/session-context-confidence-20261118/project-cross-owner-closed.json)与详情状态均记录同稿，不从文件命名推断关闭后时序。[目录详情](../evidence/session-context-confidence-20261118/files-cross-owner-details.json)及[1024](../evidence/session-context-confidence-20261118/files-cross-owner-1024.json)保固定cwd和材料owner | 均为未发送草稿；已知容器不是当前BOT关联/授权证明。legacy文件深链等待owner目录、项目无根及默认草稿边界主要AUTO |
| X09.5 身份与取消读取 | hook/App覆盖identity/profile/stored ID、cwd、迟到、断线/禁用、标题/归档abort终态与请求预算 | 未将所有真实断线/并发组合推广为BROWSER通过 |
| X09.6 指定动作与取消焦点 | [390矩形](../evidence/session-context-confidence-20261118/touch-targets-390.json)：新建80×40、查看文件60×40、标题再生106×40。改名仅填QA稿后取消并接受原放弃确认，[焦点](../evidence/session-context-confidence-20261118/rename-cancel-focus.json)回“会话操作”且hidden=false，[下一Tab](../evidence/session-context-confidence-20261118/rename-next-tab.json)到详情 | 未提交改名、未生成标题；DOM回焦不等于独立确认焦点环样式或所有AT |

[受控方法](../evidence/session-context-confidence-20261118/controlled-fault-method.json)明确仅在Agent空间15的p1用CDP `Network.setBlockedURLs`阻断带精确profile的QA会话GET，runtime与消息继续读取真实原生服务，没有伪造业务响应。最终无first/second后缀的阻断→重试仍失败→清阻断→恢复是在同一次控制调用中执行。first/second控制条件不完整的结果原样保留，不用它们声明最终失败恢复通过。[浏览器方法与控制诊断](../evidence/session-context-confidence-20261118/browser-method.md)记录工具定位、跨调用阻断/探针假设及清理；它们不是应用故障修复。没有任何资料可恢复的持续首次失败等组合仍主要AUTO。

[独立视觉复核](../evidence/session-context-confidence-20261118/browser-ux-review.md)实际查看14张最终图并结合JSON审查可发现性、密度和恢复。1280同任务详情使正文440.11→167.23→440.11px；390展开详情时正文仅90.23px，适合短时核对后收起，不能描述为舒适长文阅读空间。1024失败态正文191.91px、恢复后258.91px，说明状态反馈有可见空间代价；输入和恢复动作可达，不以净高替代任务或真人收益。

## 限定关闭与保留项

- **DF-02限定关闭**：冷初载未知不假空、首次受控传输失败有终态、已有路径保留、真实恢复后续写；项目空/失败、原生缺字段、身份/abort及来源冲突的广泛组合主要AUTO。源码推导不改变cwd/发送/root，项目容器不冒充BOT关联或授权。
- **DF-01限定关闭指定动作**：390的新建/文件/标题再生均实测40px。发送、导航、工具条和所有菜单未逐项验，不称全应用触控合规或实体手机通过。
- **DF-03限定关闭同对象取消旅程**：接受放弃后DOM焦点回可见入口并可Tab继续；拒绝放弃、unknown入口、身份/导航和隐藏入口不抢焦点等主要AUTO。焦点环、全Tab顺序、读屏与软键盘不作通过声明。
- **DF-04开放**：跨owner项目详情准确保留工作区项目，但空聊天仍写“发送第一条消息后，对话会归入这个项目”。[实际记录](../evidence/session-context-confidence-20261118/project-cross-owner-details.json)与当前create仅使用chatProfile/cwd的接线不能证明该承诺；本轮未发送。下一轮须按“在项目里与其他BOT继续工作”核对原生归属、返回会话可发现性与文案，不只改一句，也不把无projectID的create当显式绑定。
- **DF-05开放**：[重试仍失败](../evidence/session-context-confidence-20261118/failure-retry-still-blocked.json)和[恢复](../evidence/session-context-confidence-20261118/recovery-390.json)焦点为BODY，按钮卸载后未自动归位；后续续稿来自显式回到输入。DF-03只关闭管理取消，不推广到重试或全键盘链。
- 错误区仍可显示原始英文`Failed to fetch`，中文状态与重试可恢复，不称所有错误均已给出完整易懂诊断。极长名称、多行异常、所有设备/zoom与实体Mac触控板未全面验证。
- CW-01B可信提问/材料分层继续开放；本轮不猜附件、不重写历史材料。真人理解度、用时与满意度没有研究结论。

## 历史、数据与工具边界

[上一轮短窗口讨论](discussion-focus-20261118.md)的原失败与限定结果保留，本轮不改写旧报告。当前[交接核对](../evidence/session-context-confidence-20261118/post-browser-verification.json)记录浏览器后219源码SHA无漂移，三份QA文件与[前照](../evidence/session-context-confidence-20261118/qa-files-before.json)一致；原生消息[前](../evidence/session-context-confidence-20261118/native-rows-before.json)/[后](../evidence/session-context-confidence-20261118/native-rows-after.json)均为同6个row ID。

[清理记录](../evidence/session-context-confidence-20261118/browser-cleanup.json)列普通/项目/目录QA草稿清空、当前稿为空，受控阻断已解除，没有发送消息、文件保存或改名提交。旧QA会话和文件保留，既有服务未改变；本轮只读既有文件，不把SHA核对外推为所有用户文件全盘审计。ego-browser v2.2.1空间15以`finish({keep:[]})`成功结束，没有新增服务；具体工具条件和控制失误见浏览器方法。

可运行代码与依赖见[应用README](../../../README.md)、[架构](../../ARCHITECTURE.md)；完整设计/功能/需求/测试链见[文档索引](../../README.md)；方法与工具边界见[工具入口](../../../../tools/README.md)、[浏览器指南](../../../../tools/guides/browser-verification.md)。本轮不新增业务真源或工具，证据按实际层级登记。
