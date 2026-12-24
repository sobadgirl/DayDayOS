---
_id: 01MA13XNB0B0YD1R
---
# 第 8 轮：产品基线与全站任务矩阵

日期：2026-11-16。此文记录本轮改造前的需求基线和实施期间的验收进展，不是全站体验通过报告。审查基线来自文档与源码；浏览器由主代理执行，下方末节单独列出已提供的真实证据。历史证据仅证明当时路径，不能替代改造后的验收。

方法依据：[全站体验审核方案](../experience-audit-plan.md)、[Product Manager](../../../../tools/agency-agents/product/product-manager.md)、[UX Researcher](../../../../tools/agency-agents/design/design-ux-researcher.md)。角色方法用于把问题转成用户任务、检查证据和减少确认偏差；本次是代理走查，不冒充真人用户研究。

## 需求来源与优先级

优先级为：最新用户说明 → 已明确的历史澄清 → [原始界面设计说明](../../../../界面设计说明.md)和参考图 → [功能说明](../../FEATURES.md)、[使用指南](../../USER-GUIDE.md)等实现文档。实现状态不等于用户认可的范围；旧文档的“未纳入范围”也不等于用户撤销。

| 来源编号 | 明确要求 | 本轮解释边界 |
| --- | --- | --- |
| N1 | 群聊 BOT 筛选必须有合理、清晰的语义 | 明示 BOT 创建或参与的群；筛选结果与文字一致，不把单聊所属关系直接套用 |
| N2 | 群模式的加号不能创建单聊 | 创建对象、按钮名称、表单和原生结果一致；原生不支持时明确解释，不静默降级 |
| N3 | 聊天主标题应为会话标题，BOT 为次级信息 | 时间、消息量等来自真实字段；已加载历史条数不冒充总量 |
| N4 | 聊天与项目、工作目录要有上下文 | 无项目与无 cwd 分开表达；文件浏览路径不冒充会话 cwd |
| N5 | 普通聊天右侧应能查看相关文件 | 与当前会话身份和 cwd 同步，保留真实编辑及未保存保护 |
| N6 | 选择器弹层应与整体界面一致 | 统一弹层、搜索、当前项、空态和键盘操作，而不只修改关闭时外框 |
| N7 | 项目应使用全高、纵向、可折叠分栏 | 去掉浪费高度的大横头；窄屏保留可发现的切换入口，不将几个工作区任意上下堆叠 |
| H1 | BOT 点击进入个人资料；“去聊天”进入已筛该 BOT 的列表 | 不自动选中旧会话；刷新保持筛选和路由 |
| H2 | 聊天时会话筛选与列表仍可快速切换；有状态标记 | 宽屏保持并列；窄屏可切换且不丢会话/草稿，不要求同时挤在一屏 |
| H3 | 群聊复用 native bot group，与官方端同步 | 不自建本地群历史、成员数据库或影子群 |
| H4 | project owner 是原生 profile 对应关系；另加 member | 只有 owner/member，无“管理者”；不强制把已有项目改归 default |
| H5 | 项目与 board 沿用原生一对一；文件真实编辑 | 不引入自定义一对多绑定；保存结果必须可由原生读取验证 |
| H6 | 部门分组复用 Hermes；只自有持久化 project member | 临时输入和面板状态可在内存；原生没有提供的分组状态须诚实说明 |
| H7 | 真实登录、profile、会话和流式，不依赖 Dashboard 板块 | 可调用 Desktop/WebApp 共享接口；不能依赖 Dashboard 页面才能完成任务 |
| H8 | cron 会话不进普通会话；任务内只读查看运行记录 | 区分原生会话记录与运行输出，不提供普通发送框 |
| H9 | slash 输入/选候选只辅助，发送才执行命令 | /model、/reasoning 使用原生会话语义；未知或暂不支持的命令不能偷偷作为普通消息发送 |
| H10 | 会话顶部可重新生成标题 | 失败、取消、会话切换不能覆盖错误对象；实际变更来自原生接口 |
| O1 | 原始说明 3–14 行：聊天、项目文件、任务/看板、BOT 分组 | 保留全部对象，不以当前代码遗漏撤销需求 |
| O2 | 原始说明 18–37 行：所有 BOT 会话、单/群、首页创建与工作位置 | BOT 在创建前可选，既有会话不任意换 BOT |
| O3 | 原始说明 41–51 行：BOT 资料、项目窄列表/文件/相关聊天、看板展示 | 看板原文只明确展示和切换，不据此推导必须实现所有任务 CRUD |
| O4 | 原始说明 53–69 行：目录树、编辑、沉浸三栏、退出恢复 | 项目和普通 cwd 都能工作；折叠/切屏不应卸载编辑器丢稿 |

原始说明第 17 行“点击 BOT 直接进入对话”已由 H1 覆盖。原文只明确单聊 BOT 筛选，本轮 N1 补充群筛选规则。历史“仅已有群”已被 N2 提升为需要正确创建流程，不能只据旧实现文档隐藏需求。

## 对象与状态边界

| 对象 | 身份及真实来源 | 关系和必须保留的状态 |
| --- | --- | --- |
| BOT/profile | 原生 profile ID；名称只作展示 | 部门/section 归属；资料 → 拥有/参与项目 → 去聊天；同名不能合并身份 |
| 单聊 | profile + stored session ID；runtime ID 只用于运行协议 | 标题、真实时间/消息数、cwd、运行状态；切换保留正确草稿，迟到响应不串身份 |
| 群聊 | 原生 owner profile + room ID | 创建者与成员不是同一关系；能力/可入席成员由当前连接原生返回；共享群日志 |
| 项目 | owner profile + project ID | owner 唯一、member 多个；成员关系不自动赋予权限/调度能力；原生路径/相关会话/绑定看板 |
| 看板 | 原生 owner 范围内的 board 身份 | 独立或一对一关联项目；选中任务状态来自原生快照 |
| cwd 与浏览目录 | 会话 cwd / BOT 默认 cwd / 项目路径有不同来源 | 打开子文件夹不能暗改会话 cwd；文件 owner 与聊天 BOT 可以不同，必须明确 |
| 文件 | file owner + 原生规范路径 | 原始内容基线、编辑草稿、保存/取消/冲突；同名或跨 owner 不得串写 |
| 定时任务/运行 | profile + job ID；原生 run session/output ID | 创建、暂停、运行、取消和历史各自状态；只读运行查看不进入普通聊天 |
| 连接 | 原生应用连接账号范围或 profile 的 MCP 配置 | Notion 只是普通连接；共享账号与 profile 配置范围要清楚，秘密值不回填明文 |

## 全站用户任务矩阵

下列“现状”只描述审查基线，不宣称完成后仍存在同样问题。基线检查时所有任务的本轮浏览器状态均为 **NOT RUN**；当前进展与新增证据见末节，不改写基线来抹掉问题。

| 用例 | 入口、来源 | 用户操作与可观察结果 | 原生/恢复核对 | 源码基线或风险 |
| --- | --- | --- | --- | --- |
| R8-J01 | 登录；H7 | 密码和可用外部登录入口可达，读取失败可重试；错误不被成功样式掩盖 | 登录态由原生建立；登出清身份缓存 | LoginView；改选择器后回归 |
| R8-J02 | 全局导航；H1/H2 | BOT、会话、项目、文件、看板均可打开；刷新/后退不串对象 | URL 保留 filter/profile/session/project/tab/cwd | App/routes；窄屏导航、脏保护交界 |
| R8-J03 | 首页；O2 | 默认 BOT 可改，选项目/目录后发送创建真实会话 | create 的 profile/cwd/model 与选择相符；失败保留草稿 | HomeView；共享 Select 改造影响 |
| R8-J04 | BOT 列表；O1/H6 | 按原生部门识别和查找 BOT；点击进入个人资料 | 同名不同 ID 不合并；无分组有合理归属 | BotsView；空分组/排序见能力缺口 |
| R8-J05 | BOT 资料；H1/H4 | 看 owner 项目和参与项目；“去聊天”只进入该 BOT 筛选列表 | 刷新保持 profile/tab/filter；没有擅自选中的旧会话 | BotProfileView/App |
| R8-J06 | BOT 人格文件；H5/O3 | 打开、编辑、保存或取消；读失败可恢复 | 原生文件内容与保存一致；取消不写；跨 tab 脏保护 | BotFilesPanel/FileEditor |
| R8-J07 | BOT 默认目录；H5/O2 | 查看并更改默认 cwd；无效目录有明确错误且稿不丢 | 新会话用新默认目录；既有会话 cwd 不被暗改 | BotWorkspacePanel |
| R8-J08 | BOT 技能；O3/H9 | 找到已装技能、详情、编辑、启停/保护及错误限制 | 原生状态；symlink fallback 与保护限制清楚；取消不写 | BotSkillsPanel；安装/卸载未提供 |
| R8-J09 | 普通会话列表；H2/H8/O2 | 所有 BOT 最近会话按时间找回，筛 BOT、搜索、加载更多 | 普通列表排除 cron；已加载数/总数不混淆；失败可重试 | SessionsView/useSessionIndex；勿全量拉万条 |
| R8-J10 | 单聊详情；N3/H10 | 第一眼辨认会话标题、BOT、真实时间/消息量；重新生成标题 | 原生改名成功后列表/项目索引同步；迟到不覆盖新会话 | ChatView 当前 BOT 主标题，元信息不足 |
| R8-J11 | 单聊工作位置；N4 | 能回答“在哪个项目/目录工作”；无项目/无目录各有表达 | 原生 cwd/项目关系正确，路径不是字符串包含误判 | App 有 cwd 数据，普通 ChatView 未呈现上下文 |
| R8-J12 | 单聊文件区；N5/H5 | 右侧展开目录、读写文件；换会话随 cwd 更换；收放不丢编辑 | profile+cwd 正确；dirty/冲突保护；文件浏览不改变 cwd | 普通 renderChat 仅 ChatView，尚无文件区 |
| R8-J13 | 单聊历史/发送；H7/H9 | Markdown、思考/工具折叠可用；上翻加载历史不跳；流式/停止/重试可信 | 原生日志与显示一致；空助手消息不成空泡；失败保稿 | ChatView/message rendering/conversation controller |
| R8-J14 | 输入辅助；H9 | / 与技能分组、参数、@路径可选择；选择只插入，发送才执行 | /model、/reasoning 不 global 写；技能短调用持久投影；未知命令报错 | ChatComposer/useSessionCommand；改布局须回归弹层 |
| R8-J15 | 群列表；N1/H3 | 切群后筛 BOT，清楚表示创建/参与；结果身份符合该关系 | 原单聊不残留选中；owner 同名/room 同 ID 不串 | filter 算法含 owner/member，标签未说明 |
| R8-J16 | 群新增；N2/H3 | 群加号打开群创建，选择 owner、可用成员、名称；成功进入真实群 | 原生 capabilities/create；重复点击/未知结果不创建第二群；官方端可见 | 当前标题加号始终 onNewSession；需补真实创建 |
| R8-J17 | 群交流；H3 | 能识别成员、发消息、切走回来；失败显示在正确群 | 官方双向同步；同 owner+room 发送锁；不自动重发未知结果 | GroupChatView/App；历史证据不是新布局验收 |
| R8-J18 | 项目选择；N4/N7/H4/O3 | 窄列选项目，一眼看 owner/成员数；文件与相关聊天同屏 | owner+project 身份稳定；切项目dirty受保护 | 大横头和文件/编辑器上下结构待改 |
| R8-J19 | 项目成员；H4 | 添加/移除参与 BOT；点 BOT 可见其拥有/参与项目 | 仅自有 member 关系改变，owner 原生不变 | project member store；不是权限或自动调度 |
| R8-J20 | 项目聊天；O3/N7 | 项目内下拉切历史或新建，不跳离项目；文件编辑保持 | related sessions 来源原生；新会话用正确 BOT/cwd | ProjectWorkspaceView；新会话下拉选项当前可能无动作 |
| R8-J21 | 项目看板；H5/O3 | 从项目打开唯一绑定看板；无绑定给清楚状态 | 按原生一对一，不伪造多个绑定 | ProjectWorkspaceView/BoardsView |
| R8-J22 | 文件入口；N4/H5 | 能辨认当前 BOT/工作位置；进子目录、返回、搜索当前层、真实编辑 | 根/规范路径、owner 不串；搜索范围有说明 | FilesView 未显式接收 BOT 展示信息 |
| R8-J23 | 文件保护；H5 | 保存/取消/外部变更冲突/切对象/认证失败时有正确反馈 | 冲突不覆写外部版本；失败保稿；取消回最新磁盘版本 | FileEditor/useFileWorkspace；新分栏不可卸载丢稿 |
| R8-J24 | 沉浸；O4/N7 | 项目或普通 cwd 全屏三栏；展开树、选文件、切聊天；退出恢复 | fileOwner/chatProfile 分离；draft/选择/目录保持；断线提示可达 | ImmersiveWorkspaceView；现上下堆响应式需改 |
| R8-J25 | 看板；O1/O3 | 区分独立/项目看板，切换查看原生任务状态，刷新/失败可理解 | 快照与所选 board 一致；不要暗示不可用的编辑动作 | BoardsView 选中详情缺关联项目上下文 |
| R8-J26 | 定时任务；H8/O1 | 创建/编辑/暂停/启用/运行/取消/删除对象明确 | 暂停任务“启用并运行”语义；取消失败不假成功；脏表单受保护 | BotAutomationPanel；未做的高级字段见缺口 |
| R8-J27 | 运行记录；H8 | 最近范围明确；原地只读完整对话或输出，无发送框 | owner/query 正确；cron_output 不一概称脚本；无 resume/submit | CronRunDetails/run-records；保持已修语义 |
| R8-J28 | MCP；H7 | 建立/编辑/启停/测试/授权/删除，错误清楚 | 原生配置；秘密值留空保持；插件托管只读；失败不称已连通 | McpPanel；whole-map 写入边界须保留说明 |
| R8-J29 | 应用连接；H7 | 所有原生应用一视同仁，选择权限并连接/断开 | 账号共享范围说明；停止等待不冒充撤销授权 | HostedConnectorsPanel；无 Notion 专页 |
| R8-J30 | 全站选择器；N6 | 鼠标、键盘、搜索、当前项、空态一致；长名称可读 | Escape 关闭回触发点；选中才提交；禁用不触发 | shared Select 改造中，不等于所有控件已验 |
| R8-J31 | 全高分栏；N7/H2/O4 | 桌面栏内滚动；列表/文件可收放；手机显式切换主面板 | 焦点可回到入口；hidden 非卸载；输入区可达；无水平溢出 | Shared workspace 布局改造中 |

## 状态、尺寸与证据要求

每条任务选择至少一个正常状态和相关风险状态，不机械做全部笛卡尔积。重点组合：群模式+空列表+新增、跨 owner+迟到响应、dirty+切文件/路由/身份、运行中+窄屏、长路径+短窗口、断线+原生写入结果未知。

| 维度 | 必查代表状态 | 证据要求 |
| --- | --- | --- |
| 数据 | 未选、空、加载、失败、长列表/长名称 | 入口与主对象可理解；不把读取失败当空数据 |
| 交互 | 发送中、草稿、文件dirty、原生冲突、失联未知 | 防重复、保稿、可恢复，不产生假成功 |
| 路由 | 切 mode/profile/project/session；刷新/前进后退 | 对象与上下文不串；旧响应无权覆盖新页面 |
| 布局 | 普通桌面、窄桌面、短窗口、390px、放大 | 同一任务可完成；主输入不被工具条/抽屉挤掉 |
| 无障碍 | 仅键盘、焦点可见、选择器/分栏展开状态、读屏名称 | 操作有名称和状态；当前/禁用/错误不只靠颜色 |
| 真实数据 | 原生只读核对与专用写入对象 | 截图只证布局，点击证交互，原生读取证数据；互不替代 |

## 防止旧测试自证实现

先固定上述可观察预期，再查看现有测试。例：原测试断言群加号调用 onNewSession，即使通过也属于错误预期；应从 N2 重写为群创建。例：已有 CSS 测试或“移动可见”不证明 N7 的全高可切换布局。例：用当前已加载消息数展示“总消息”不能靠快照测试变成正确产品语义。

为每个修复登记关联用例、改造前证据、独立验证人、源码版本和当前 LIVE 状态；未执行保持 NOT RUN。能力缺口与明确缺陷分开推进，不以“已有测试全部通过”关闭用户问题。问题清单见 [issue-register.md](issue-register.md)。

## 本轮最终实现与证据核对

**AUTO：53 文件 / 571 项全部通过；TypeScript 与生产构建通过。** 已独立逐文件/断言核对 [JSON](../evidence/round-08-vitest.json)，并逐项重算 [源码清单](../evidence/round-08-source-manifest.json)147文件一致，摘要 `6608f814fa8d5d39597ef61b02d40900f96924e5be011f4aeae38405d32070a6`。构建JS 681.40KB（gzip206.06KB），大bundle提醒不是失败。完整失败保留、时序边界和预览比对见 [RESULTS](../RESULTS.md)；[浏览器总报告](browser-verification.md)由主代理记录实际操作。

本轮已实现七项主改造及实施中发现的保稿/绑定回归。上方源码基线保留改造前事实，不表示缺陷现在仍在。以下是31条旅程的**当前 LIVE 范围**：PASS仅适用于行内限定路径，PARTIAL表示同旅程仍有未执行部分；AUTO不等于LIVE，不将历史轮次实测计入本轮。

| 旅程 | 当前 LIVE | 本轮证据与明确范围 |
| --- | --- | --- |
| J01 登录 | NOT RUN | 使用已有真实登录态；未执行完整新登录/退出/外部回跳 |
| J02 导航/路由 | PARTIAL | 会话文件刷新、项目→BOT/看板、沉浸进出均有实景；不是所有入口前进后退组合 |
| J03 首页开始工作 | PARTIAL | 主代理在首页选择专用cwd并发送，创建真实QA会话且收到回复；完整步骤见[浏览器报告](browser-verification.md)。未穷举首页全部BOT/项目/命令组合 |
| J04 BOT清单 | PARTIAL | 实际BOT可访问；当前没有完整部门/空组配置样本，不推定分组管理可用 |
| J05 BOT资料与去聊天 | PARTIAL | [项目成员往返](../evidence/round-08/project-member-roundtrip.json)正确显示参与项目；本轮点击default“去聊天”后为`#/sessions?profile=default`，筛选陈斌.mini且没有选中会话标题。未穷举全部BOT |
| J06 BOT文件 | PARTIAL | [只读记录](../evidence/round-08/bot-panels-readonly.json)文件可读且无alerts；首次等待12s超时，切回后成功，首次不算通过；本轮未写用户BOT文件 |
| J07 BOT工作目录 | PARTIAL | 原生默认目录读取、从assistant工作空间进入文件且owner明确：[文件owner](../evidence/round-08/files-owner.json)；有效目录修改/恢复未执行 |
| J08 技能管理 | PARTIAL | [84技能真实列表](../evidence/round-08/bot-panels-readonly.json)；本轮未改写技能或启停/保护 |
| J09 普通会话列表 | PARTIAL | 实际QA会话可找回/刷新；大会话分页和cron过滤保留历史证据，本轮未重新全量网络采样 |
| J10 会话主标题/元信息 | PASS（指定QA会话） | [会话图](../evidence/round-08/conversation-wide.png)及生产预览显示标题、BOT、原生时间/2条消息；标题生成已有用户历史验收，本轮未重新触发生成 |
| J11 项目/cwd上下文 | PASS（指定工作区） | QA会话显示未关联项目与真实cwd；项目工作区保留原生项目和路径，不由浏览目录改cwd |
| J12 会话右侧文件 | PASS（指定读写/刷新） | 真实文件保存后磁盘一致、file URL刷新保留；[取消离开](../evidence/round-08/dirty-guard.json)保稿。未穷举每个owner/cwd |
| J13 历史/发送/停止 | PARTIAL | 本轮真实QA回复已完成；停止、连续历史分页与工具/审批状态不因正常回复通过而重复记LIVE |
| J14 输入辅助 | PARTIAL | [内联候选](../evidence/round-08/composer-inline.json)：输入`/model `即出现原生模型选项，无额外dialog，清稿未执行。命令/技能真实执行证据属于前轮，本轮未重复写入 |
| J15 群筛选 | PASS（assistant样本） | [群往返](../evidence/round-08/group-native-roundtrip.json)：筛assistant只出现两项匹配群；owner或成员关系与说明一致。不同owner组合有AUTO，未全部实测 |
| J16 群创建 | PASS（指定原生群） | [创建](../evidence/round-08/group-created.json)的room原生存在并刷新可见；原生2成员/owner表单。未知结果重试/跨身份主要为AUTO |
| J17 群交流/同步 | PARTIAL | [发送](../evidence/round-08/group-send.json)及[真实BOT回复刷新持久](../evidence/round-08/group-native-roundtrip.json)通过；本轮未打开官方端做双向同步，不推定所有成员均回复 |
| J18 项目选择/上下文 | PASS（指定项目） | 原生项目文件/owner概要可见；[成员记录](../evidence/round-08/project-member-roundtrip.json)证明owner+成员数直接显示；未穷举多根/多owner |
| J19 项目成员 | PASS（指定往返） | 临时加assistant→其资料参与项目1→回项目移除恢复0，owner不变：[记录](../evidence/round-08/project-member-roundtrip.json) |
| J20 项目聊天切换/新建 | PARTIAL | 未发送项目草稿在沉浸进出保留；项目会话下拉/新建已有AUTO，本轮未对项目新会话发模型任务 |
| J21 绑定看板 | PASS（修后样本） | [成员/看板记录](../evidence/round-08/project-member-roundtrip.json)、[修后图](../evidence/round-08/board-final.png)：唯一关联正确，不再标独立 |
| J22 全局文件 | PARTIAL | [assistant文件owner/路径](../evidence/round-08/files-owner.json)与工作空间一致；多根/每条导航分支未全部重跑 |
| J23 文件保护 | PARTIAL | [dirty取消](../evidence/round-08/dirty-guard.json)和[切面板保稿](../evidence/round-08/responsive-final.json)实测；metadata-only cwd重连/401等有AUTO，外部冲突有历史LIVE，本轮未全部重测 |
| J24 沉浸 | PASS（项目进出链路） | [进入](../evidence/round-08/project-immersive.json)、[退出](../evidence/round-08/project-board-restore.json)保留未发送chat draft与原文件；普通cwd沉浸本轮未追加实测 |
| J25 看板展示 | PASS（指定绑定看板） | 原生八状态列与任务可读，修后关联正确；原[错误图](../evidence/round-08/board-wide.png)保留作为问题证据，不用作PASS |
| J26 定时任务 | PARTIAL | [3条真实任务只读](../evidence/round-08/bot-panels-readonly.json)；本轮未创建/运行/取消/删除已有任务 |
| J27 只读运行详情 | PARTIAL | [本轮只读输出](../evidence/round-08/cron-readonly.json)：原生输出146字符、无错误、无聊天输入、仍在automation路由。长对话分页与实时运行未全部重测 |
| J28 MCP | PARTIAL | [表单图](../evidence/round-08/bot-mcp-form.png)和[键盘选择](../evidence/round-08/select-keyboard.json)验证统一Select，取消无写入；未改凭据/OAuth |
| J29 原生应用连接 | 原生能力不可用 | 当前Hermes未提供，UI显示原因；未创建假目录，不以此宣称OAuth通过或把全部外部服务作为demo代码阻断 |
| J30 统一选择器 | PARTIAL | MCP“本机命令”键盘选择/回焦实测，群创建/成员选择真实使用；尚未逐页读屏和所有控件组合 |
| J31 全高/折叠/窄屏 | PASS（代表布局） | [尺寸](../evidence/round-08/conversation-dimensions.json)、[修后响应式](../evidence/round-08/responsive-final.json)：1280/900/390及1280×600可用、输入可达、dirty切面板保留、BOT列宽44等于scrollWidth44；完整设备/缩放/长内容矩阵仍未穷举 |

### 独立审图与一致性边界

已独立审阅 [390最终聊天](../evidence/round-08/conversation-mobile-chat-final.png)、[1280×600最终图](../evidence/round-08/conversation-compact-final.png)和[修后看板](../evidence/round-08/board-final.png)。前两图证实外层“当前会话”与内层“对话”可区分、发送区可达，折叠BOT列没有先前局部横滚。截图不能证明原生保存，真实写入依据主代理核对；新图不抹去旧图暴露的问题。

[生产预览smoke](../evidence/round-08/preview-build-smoke.json)已在加载完成后更新：当前bundle读取真实标题/元信息/cwd/文件，assistant回复为“R8 界面验收连接成功。”且无错误。源码manifest的时序边界见构建一致性记录，不声称包含外部Hermes完整checkout。

群待确认意图只在内存，同身份离开/返回/重连保持；身份失效/退出隔离。原生群解散/成员编辑、BOT完整创建/分组管理、项目/看板编辑等 G 类缺口继续按[问题表](issue-register.md)保留；外部授权、真实断线组合、全部管理写入和完整辅助技术不宣称通过。此次交付是可继续迭代的本机Web demo，不是正式生产发布。
