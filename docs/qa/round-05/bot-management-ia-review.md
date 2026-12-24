---
_id: 01MA13XNBYRH0QB6
---
# 第 5 轮：BOT 管理与连接信息架构审核

日期：2026-11-16。范围：BOT文件/工作目录/技能、定时任务、**统一Hermes原生连接管理**。用户最新澄清：Notion只是普通连接示例，无品牌特例；运行位置/设备管理不在范围。本角色提出信息架构与验收建议，工程角色实现。当前实际界面、AUTO和真实步骤已另记[系统结果](system-test-cases-and-results.md)，本文区分建议与最终交付，不保留历史“全部未执行”结论。

## 设计结论

BOT详情仍是个人页。顶部保留头像、名称、部门与“去聊天”。早期建议把工作目录并入文件；最终实现使用 **概览 / 文件 / 工作空间 / 技能 / 定时任务 / 连接管理** 六个页签，已在真实技能/连接截图核对。将默认工作目录设置与文件编辑分开有助于避免混淆session cwd，接受该结构。第一屏不展开原始配置、命令行或JSON。

“去聊天”继续跳到选中该 BOT 的会话筛选页，不自动开会话。页签与 profile 写入已有路由；刷新及前进后退恢复到同一 BOT 与页签。切页签不是隐式保存动作；任何未保存的文件或配置需要进入现有脏状态保护。

| 页签 | 面向普通用户的内容 | 核心动作与层级 |
| --- | --- | --- |
| 概览 | 简介、部门、模型；“拥有的项目”“参与的项目” | 保留去聊天、打开项目；BOT 标识和完整路径作为次级信息 |
| 文件 | BOT原生配置文件及真实路径 | 列出真实存在的文件，完整读取后编辑；不猜缺失文件，不把profile home等同session cwd；普通工作文件仍从既有文件/项目入口访问 |
| 工作空间 | 当前BOT默认工作目录 | 设置前用原生fs验证目录，失败保留草稿；不要暗示已有session的cwd会随之改变 |
| 技能 | 名称、简短用途、当前启停状态，搜索；点击详情查看完整内容 | “启用/停用”先做清晰可靠；“防止 BOT 修改”若实现必须独立于启停。安装来源/锁定/完整路径放详情，默认不堆在列表 |
| 定时任务 | 任务名、计划、所属 BOT、状态、下次执行、最近结果 | “新建任务”；常用时间用自然语言表单，时区显式显示；详情提供暂停/恢复、立即运行、运行记录。暂停计划与停止当前运行使用不同名称 |
| 连接管理 | 此BOT可用原生连接，状态、用途与已知工具数量；Notion是普通条目 | 按原生能力提供连接/重连/启停/测试/配置，不按品牌硬编码；保存、授权和测试结果分别反馈 |

窄屏页签可横向滚动，但选中项要可见；详情主区纵向滚动。不要为了容纳新功能隐藏原有去聊天或项目入口。使用原生按钮/链接/表单语义；若使用 `role=tablist`，应实现箭头键及对应 tabpanel，而非仅给按钮附加角色。

## 统一的原生连接入口

当前交付从BOT详情“连接管理”进入统一模块并固定BOT，未新增全局左栏入口；这满足本轮统一管理范围。早期提出的全局“连接”入口只是后续可选建议，不是新增验收门槛。若今后增加，应复用同一模块并显式选择BOT，不能另造独立连接状态。Notion与其它条目共享卡片和动作逻辑。

卡片优先显示原生名称、用途、状态与下一步操作；账号名称、授权状态只在该条目确实支持时显示。“已授权但停用”“等待授权”“授权过期”“连接失败”不能统一显示为未连接。需要授权的条目展示“正在等待授权”；只有原生状态确认 active/connected 才显示成功，打开授权页本身不算完成。多账号操作固定原生 connection_id，避免重连或断开错误账号。

原生托管应用连接使用 account owner，多个 BOT 可能共享同一 Hermes 账号连接。选择 BOT 是请求作用域，不应据此声称 SaaS 账号为该 BOT 独占；断开前应说明共享影响。MCP 的 profile 配置归属则保持原生语义。

原生 MCP 条目同样显示在此列表，呈现服务名、启停、连接测试结果与工具数。修改 JSON/命令/环境变量放入该条目的高级详情；缺失的敏感字段保持隐藏，未改动时不以空值覆盖。保存与测试按钮分开，测试失败也不自动删除配置。

如果某条目或能力不可用，显示后端原因与可用的恢复入口；不能用品牌相同推断两个来源是同一配置/账号。页面不添加运行位置/设备/SSH 管理，不为 Notion 写额外授权实现，也不自建 OAuth、凭据存储或连接业务真源。

## 与原生代码的对照

以下均来自 `~/.hermes/hermes-agent/apps/desktop` 或其原生桥接/契约；没有复制 Dashboard 展示层。

| 原生依据 | 核实到的事实 | 对 Lite 的约束 |
| --- | --- | --- |
| [CapabilitiesView](/Users/bin.chen/.hermes/hermes-agent/apps/desktop/src/app/capabilities/index.tsx:34) | 原生能力页有 skills/plugins/connectors/toolsets；`fixedProfile` 和 `fixedConnection` 将整页固定到指定 BOT/设备；跨后端时不把当前 socket 的 reload 发到别处 | 简化展示仍须保留身份范围；不能只用 profile 名缓存不同设备的数据。Lite六页签是本项目的信息架构，并非声称官方存在相同布局 |
| [BOT 高级配置](/Users/bin.chen/.hermes/hermes-agent/apps/desktop/src/plugins/hermes-bots/profile-config.tsx:523) | `profiles.describe/configure`；只写 dirty 分区；返回 `applied` 可逐分区失败，model 还可能有 `confirm_required` | 保存不能仅以 HTTP/RPC 返回即全成功；不能用未加载的空技能/MCP 列表覆盖配置；模型确认沿用原生结果，不擅自确认 |
| [Profile SOUL API](/Users/bin.chen/.hermes/hermes-agent/apps/desktop/src/api/profiles.ts:82) 与 [SOUL 编辑器](/Users/bin.chen/.hermes/hermes-agent/apps/desktop/src/app/profiles/index.tsx:266) | 明确按 profile 读取/更新 SOUL；不存在和读取失败是不同状态；官方页显示实际 profile 路径 | 配置文件与工作文件分范围；没有文件时可以展示缺失，不能将失败展示成空白文档并允许覆盖 |
| [浏览器默认工作目录桥接](/Users/bin.chen/.hermes/hermes-agent/apps/desktop/src/lib/browser-desktop-bridge.ts:154) | `/api/fs/default-cwd` 带目标 profile；目录由后端给出 | BOT 工作目录使用真实返回值；与本轮既有 fileOwner/chatProfile/cwd 隔离保持一致 |
| [Skills API](/Users/bin.chen/.hermes/hermes-agent/apps/desktop/src/api/skills.ts:14) | GET `/api/skills`；GET `/api/skills/content?name=` 返回完整 SKILL.md；PUT toggle `{name,enabled}`；PUT lock `{name,locked}`，均按 capability scope | “停用”和“锁定”不同；锁定仅阻止 BOT 修改，用户本人仍可编辑。详情/启停是最小直接原生能力，不需要本地技能状态仓库 |
| [Cron API](/Users/bin.chen/.hermes/hermes-agent/apps/desktop/src/api/cron.ts:24) | 定时任务按 profile 存储；省略 list 的 profile 原生默认 all；运行记录补 connection owner；trigger 等待整个执行结果，cancel 独立且需要后续观察状态 | BOT 内列表必须显式指定 BOT；点击运行记录仍按原 owner 打开；立即运行期间显示执行中，不把请求已发出当完成。暂停定时不等于取消运行 |
| [BOT 定时表单](/Users/bin.chen/.hermes/hermes-agent/apps/desktop/src/plugins/hermes-bots/cron.tsx:632) | 原生提供一次、每小时、每日、工作日、每周、每月、间隔和高级计划；创建过程检查任务标题/指令并保留目标 BOT | 使用友好频率选择有原生先例；高级表达式不是小白的默认入口；实际 schedule 仍由已核实契约产生 |
| [原生托管连接操作](/Users/bin.chen/.hermes/hermes-agent/apps/desktop/src/app/capabilities/connectors/data/hosted-actions.ts:61) 与 [契约](/Users/bin.chen/.hermes/hermes-agent/apps/shared/src/gateway-contract.generated.ts:1195) | connect/reconnect 从原生返回的 target.connectUrl 打开授权；重连保留账号 connection_id；connected、enabled、connection_status 分别存在；Notion 可作为普通连接条目出现 | 只按原生能力选择操作；区分发起授权、完成授权和 BOT 是否启用，不能将打开链接视为连接成功，不写品牌特例 |
| [MCP API](/Users/bin.chen/.hermes/hermes-agent/apps/desktop/src/api/mcp.ts:27) | test 真正握手取工具；saveMcpServers **替换整个 map**；OAuth 在首次 await 前固定 connection/profile；启停和目录安装另有原生端点 | 未读完配置时禁止全量保存；单项编辑不能删掉其它服务；测试、保存、授权状态分开；授权跳转回来仍属于发起时 BOT |
| [ConnectorsTab](/Users/bin.chen/.hermes/hermes-agent/apps/desktop/src/app/capabilities/connectors/connectors-tab.tsx:46) | 将 hosted accounts、local MCP、plugin servers 合并展示，但底层状态/操作各自区分 | 可以统一叫“工具连接”，不能用同一种假设处理全部来源；当前未实现的来源清楚标范围 |

## 最小可追踪验收清单

以下编号仅属本报告，使用 `R5-BOT-*` 与 `R5-CONN-*`，不冒用TEST或FEATURE编号；表格列出验收要求，不是全量通过状态。当前AUTO、真实文件写回/技能全文/无效cwd取消、任务管理与执行、MCP管理与失败测试已经执行；未测边界及证据见[系统用例](system-test-cases-and-results.md#本轮用例与结果)。

| 编号 | 检查重点 | 必要证据 |
| --- | --- | --- |
| R5-BOT-01 | BOT 详情默认概览；切页签、刷新、返回保持 BOT 身份；去聊天仍到筛选；小屏去聊天及所有 tabs 可达 | AUTO 路由/组件 + BROWSER 截图和实际操作 |
| R5-BOT-02 | 配置目录与默认工作目录名称/路径准确；同名文件跨 BOT 不串；晚到列表/内容不覆盖当前 BOT | CONTRACT + AUTO 时序 + LIVE 只读核对 |
| R5-BOT-03 | 真实配置文件编辑与工作文件编辑有同等 dirty/保存失败/截断保护；切 BOT/页签/全局导航均不无提示丢稿 | AUTO 回归 + BROWSER 可丢弃测试文件 |
| R5-BOT-04 | 技能列表/全文/启停指向当前 BOT；失败保留原状态并能重试；启停不会改变 lock，lock 不误显示为不可用 | CONTRACT + AUTO + LIVE 可恢复操作；测试后还原 |
| R5-BOT-05 | 定时任务显示实际 owner/时区/下一次执行；暂停与取消分开；运行未结束不报成功；切 BOT 后旧结果不写新页 | CONTRACT + AUTO 时序；实际运行仅测试任务，清理/恢复需记录 |
| R5-CONN-01 | 原生连接统一呈现；Notion 与其它条目使用同一交互，不存在品牌特例；详情固定BOT范围；若以后增全局入口则保持一致；connected/启停/过期状态不混淆，不把未知显示为已连接 | CONTRACT + AUTO + LIVE 可用连接核对 |
| R5-CONN-02 | MCP 编辑只修改所选服务并保留其余服务；读取失败禁止用空 map 全量覆盖；保存失败保留编辑内容 | AUTO 失败/并发回归 + 专用可恢复配置的 LIVE 核对 |
| R5-CONN-03 | 支持多账号的连接重连/断开精确固定 connection_id；所有连接授权正确固定 profile；期间切 BOT 的后续回调不影响新 BOT；错误可恢复且不泄露凭据 | CONTRACT + AUTO 时序；实际 OAuth/测试待可用服务 |
| R5-CONN-04 | 不能操作的宿主能力显示具体限制；连接失败、空列表、无权限分别反馈，重试不会改变资源 owner | AUTO + BROWSER 受控失败 |

## 与本轮旧截图的关系

首张 `round-05-bot-filter.png` 的英文文案与本地受审源码不同，详见 [独立截图审核](independent-ux-review.md#r5-qa-01首图与当前源码不一致须先确认验收版本)。该发现仍保留；本设计文档没有将旧运行界面视为当前版本的视觉结果。新增管理模块也须先确认实际加载版本，再采集截图及交互证据。
