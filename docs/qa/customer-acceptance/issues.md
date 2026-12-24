---
_id: 01MA13XNXYCANB3A
---
# 客户验收问题与历史关闭记录

2026-11-20当前范围见[可信发送时材料](material-provenance-20261118.md)。CW-01B的来源、持久化、刷新恢复与错误终态限定关闭；CW-01C成功模型回答、DF-05与DF-06独立开放，DF-04和DF-01/02/03历史限定关闭保持。旧报告与失败不改写。

| 问题 | 发现与本轮处理 | 当前状态 |
| --- | --- | --- |
| DF-01 移动端头部动作触控尺寸不统一 | 上轮390新建32px、查看文件30px；本轮局部规则修正，并测标题再生 | **指定动作限定关闭**：[实际矩形](../evidence/session-context-confidence-20261118/touch-targets-390.json)新建80×40、文件60×40、标题再生106×40。其他导航/发送/菜单未逐项验，不称全应用触控合规；[原始事实](discussion-focus-20261118.md)保留 |
| DF-02 初载上下文加载与真实空状态混同 | 读取阶段独立、同key保值、null/缺字段/失败区分，项目与目录分别反馈；有效cwd和已有项目不改 | **分层限定关闭**：[冷初载](../evidence/session-context-confidence-20261118/cold-1280-probe.json)与[受控故障轨迹](../evidence/session-context-confidence-20261118/controlled-failure-probe.json)支持未知→真实路径、错误终态与恢复；身份/迟到/原生空值等主要AUTO。GET阻断非后端业务故障，结果见[本轮报告](session-context-confidence-20261118.md) |
| DF-03 管理取消后焦点落BODY | 上轮改名取消接受放弃后focus BODY；本轮由当前同scope可见入口负责回焦 | **同对象接受取消旅程限定关闭**：[回焦](../evidence/session-context-confidence-20261118/rename-cancel-focus.json)到会话操作、[下一Tab](../evidence/session-context-confidence-20261118/rename-next-tab.json)到详情；拒绝放弃/unknown/导航边界主要AUTO，不推广焦点环或重试回焦 |
| DF-04 跨owner项目首发归属承诺缺少支撑 | X09[原始详情](../evidence/session-context-confidence-20261118/project-cross-owner-details.json)中工作区项目/lookup null与空聊绑定承诺冲突，当时未发送；本轮补齐选BOT/保稿/原生首发/离开再发现，不只改文案 | **核心旅程限定关闭**：[J07](project-bot-continuation-20261118.md)与[最终浏览器记录](../evidence/project-bot-continuation-20261118/browser-final.md)支持一次assistant首发、两消息回读、清项目内存后主动目录查询找回同stored ID并续稿；QA对象已清理。两来源区分native关联与目录发现，无projectID的create不冒称绑定。复杂分页/失败主要AUTO，DF-05/06和完整AT不并入关闭 |
| DF-05 重试状态切换后焦点连续性 | [重试仍失败](../evidence/session-context-confidence-20261118/failure-retry-still-blocked.json)、[恢复](../evidence/session-context-confidence-20261118/recovery-390.json)焦点BODY，按钮卸载后未自动归位；后续续稿靠显式回输入 | **开放**：管理取消回焦不推广至重试；后续需核对失败→重试→成功/再失败的可见目标、键盘续接与不抢新焦点 |
| DF-06 项目对话查找Escape关闭未取得通过 | 本轮最终普通模式按键后弹层仍在，[记录](../evidence/project-bot-continuation-20261118/final-escape-normal.json)为closed:false、focus BODY；首批事件探针亦未取得可信交付，根因未定 | **开放**：先核对事件交付再定位普通/沉浸Escape关闭与返回trigger；AUTO通过不覆盖BROWSER。当前[关闭按钮](../evidence/project-bot-continuation-20261118/final-close-390.json)可移除查找层、回标题并保同稿，不冒充Escape或完整AT通过 |
| CW-01A 长用户消息阻挡查看、核验、返回和继续 | 通用开头预览、完整阅读/复制、末尾收起回锚点，失败可恢复且保草稿；R-SES-07 / S13 | **上一轮按限定证据关闭**，见[对应报告](message-reading-20261118.md)；复制失败/实时并发限AUTO，真人成效未研究 |
| CW-01B 原问题与发送时材料缺乏可靠语义分层 | Hermes原生用户行保存版本化材料结构；Lite严格校验后分层，真实行`22837`刷新恢复，错误回复也完成reconciliation，旧/损坏结构回退全文 | **分层限定关闭**：真实用户行的问题、材料、警告与正文区间持久化有LIVE证据，1280/1024及Enter开合有BROWSER/AT局部证据；成功模型回答不并入，见[本轮报告](material-provenance-20261118.md) |
| CW-01C 真实成功回答后的完整材料旅程 | 默认路由为provider`custom`/`codex/gpt-6.1-sol`，真实助手行`22838`返回`model_not_found`、`retryable=false`；未盲目重发 | **开放/外部配置边界**：需先选择当前账号支持的原生模型，再在专用会话验证真实成功回答与来源分层；不得用错误回复或本地fixture替代。证据见[清理前原生行](../evidence/material-provenance-20261118/native-user-row-before-cleanup.json) |
| MR-01 跨尺寸未优先保持当前任务面板 | 双栏正在读聊天缩到1024可能先显示记忆中的editor，需显式点对话；恢复后expanded与草稿仍在 | **上一轮限定关闭**：操作结束后resize直接保持任务面与内容附近并可续写；主动目标优先、初载/resize分开取证。重叠滚轮另列MR-02，见[X07](task-continuity-20261118.md) |
| MR-02 滚轮手势与resize重叠时的任务归属 | 沉浸材料滚轮尚有尾事件时resize，最后事件落到chat，窄屏显示聊天；操作结束后resize可保持文件 | **上一轮配套限定关闭已知compact窗口**：原重叠wheel立即resize实际捕获800视口旧多栏chat尾帧，仍保editor及草稿；[独立复核](../evidence/discussion-focus-20261118/wheel-overlap-review.md)与[本轮记录](discussion-focus-20261118.md)支持。原失败见[历史记录](task-continuity-20261118.md)，不改写为通过；实体触控板、wide到wide和全部时序未验证，不以150ms静止等待当修复 |

管理取消的原focus BODY记录由本轮DF-03限定处理，重试focus BODY仍为DF-05；标题生成/unknown异常主要限AUTO，极长名称与多行异常组合未全部LIVE。真人理解和用时收益未验证。材料在前、问题在末尾时，完整展开必须能找回问题，折叠预览不能假称已概括。已有消息、公开投影及警告不删除，不把当前磁盘内容替换为历史材料。

新会话首发引用、跨owner/symlink/权限的实际发送分支、完整读屏/缩放及真人任务观察尚未执行。以下关闭记录均属2026-11-17历史版本；旧“当前无P0/P1”和“不再开启”不覆盖后续用户要求或新发现。

后续 U9 已改为在 BOT 卡片和分组标题就地编辑。本页下方保留当时的界面、问题与证据，当前 D01–D10 对应的操作见[分组编辑验收](inline-groups.md)。

本页记录该次增量验收关闭时的状态。同日晚间独立发现的开放问题见[系统诊断](../system-diagnosis-20261117.md)。I-01 的记录可确认当时恢复了原生归属。同名部门的选择、跨端变更以及 D10 连续操作还存在的问题见[小功能闭环复核](scenario-closure-review.md)。

更新：2026-11-17。当前无未关闭P0/P1；最终自动化67文件797/797通过、0pending，TypeScript与生产构建通过；独立UX亲验9图、0P0/P1。证据及范围见[最终检查](final-gates.md)、[独立UX](final-ux-review.md)。未测外部条件不写成已通过，也不再把未改历史功能设为本次P1。

## 本轮问题收口

| 原ID | 当前状态与证据 |
| --- | --- |
| I-01 部门闭环/残留 | 已关闭。原生部门操作与AUTO保留；旧B部门已UI删除，assistant/content-ops/content-research恢复无section，[RPC回读](../evidence/bot-directory/final-rpc-profile-readback.json)确认。 |
| I-02 BOT创建 | 已关闭。真实创建QA BOT进入资料并聊天；随后原生清理，[原16个BOT名单](../evidence/bot-directory/final-profile-cleanup.json)恢复。Lite仍无BOT删除入口。 |
| I-03 目录信息/视觉 | 已关闭。指标/角色/部门入口有最终图；空display_name遮蔽title已修metadata.title优先，补6项回归，包含于最终797项。 |
| I-04 导航与dirty | 已关闭。BOT↔项目恢复文件、市场Tab恢复、项目内存稿离开取消完成；当前App隔离与迟到导航回归通过。 |
| I-05 连接Tab/微软残留 | 已关闭。Airtable未提交表单往返保稿/取消、市场恢复及配置定位已验；微软先取消再确认删除，[仅剩原notion](../evidence/bot-directory/final-mcp-cleanup.json)。 |
| I-06 登录 | 旧边界保留，非本次缺陷。认证AUTO与已登录入口有效；不冒称全部外部登录/过期/退出在线验证。 |
| I-07 BOT文件/技能 | 历史证据有效，非本次未关闭P1。相关核心代码未变，不重复要求全部技能保护/启停/cwd写入。 |
| I-08 unknown admission | 已披露边界。提示官方端核对，不自动重发；未新增Lite丢弃入口。 |
| I-09 cron | 历史创建/修改/本地运行/删除及只读记录有效；未穷举停止/外部投递，非本次新增阻断。 |
| I-10 原生群同步 | 官方双向同步、原生创建/回复刷新历史有效；本次未重跑两端互发，不重新标失败。 |
| I-11 项目工作流 | 当轮已关闭。文件恢复、dirty取消、沉浸进出已验；用户.gitignore只改内存后取消，未写盘。项目聊天/成员/看板旧证据保留。 |
| I-12 窄屏/键盘 | 本轮代表验收关闭，完整AT仍为边界。9图含390px设置ready、连接器、部门与会话；保留控件/焦点AUTO。 |
| I-13 冻结证据 | 已关闭。[最终JSON](../evidence/bot-directory/final-fixed-vitest.json)、[构建](../evidence/bot-directory/final-fixed-build.log)已归档；局部数字不相加，旧失败不改写。 |
| I-14 托管连接/OAuth | 原生外部边界。未启用、账号/组织权限不足时显示实际限制；MCP成功不冒充OAuth通过，不阻止本次已实现范围关闭。 |
| I-15 会话/BOT设置 | 已关闭。真实资料保存/回读、回复、改名、归档/恢复/删除完成；[恢复](../evidence/bot-directory/final-session-restored.json)及[删除后两列表均0](../evidence/bot-directory/final-session-deleted.json)确认。模型费用/并发有AUTO，不冒称在线遍历全部模型。 |
| I-16 空部门/排序 | 原生存储边界，不建自有数据库；有成员部门管理已交付。 |
| I-17 看板owner误述 | 当前定义已纠正：项目按profile拥有，看板按原生boardSlug关系展示。早期报告保留，不虚构board owner。 |

## 已修缺陷与历史记录

- 删除旧深链永久loading/上下文错误只藏在title：三个聊天宿主已修，App集成及最终全量通过；[7/8失败](../evidence/bot-directory/app-management-verified.json)与[修后8/8](../evidence/bot-directory/app-management-pass.json)保留。
- BOT空display_name未呈现metadata.title：最终实测发现，适配修复+6项回归，修后界面与原生回读一致。
- metrics空技能名/重刷并发、项目双navigate、部门加载态误显示内部ID等均已修，原始失败与修后证据保留，不重复列当前问题。
- 用户功能文档已按真实入口更正；当前结论由本目录README、final-gates与RESULTS串联，历史报告不改写。

## 数据与浏览器收尾

[最终目录](../evidence/bot-directory/final-directory-cleanup.json)reload为原16张卡，本轮QA BOT/部门标识全无；QA会话、QA BOT、微软测试MCP、旧B部门归属均已清理。此前hard stop已结束，主代理按指引使用空间5验收并正常finish，保留p1，无控制阻碍。第8轮获准保留对象不是本轮残留。

## 非阻断后续项

独立UX的2项P2：390px会话“+”独占一行；连接器顶部当前栏目文字需横滚查看。任务入口可达，留后续精修，不再为本轮改代码或新增验收。

完整外部OAuth/托管账号、全读屏/全部设备、独立Desktop包及全原生CRUD不在通过声明内，见[需求边界](requirements.md)。这些说明不撤销原需求，也不扩大本次范围。**本次增量关闭，不开启新审查轮。**
