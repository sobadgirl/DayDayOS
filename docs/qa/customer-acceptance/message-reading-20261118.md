---
_id: 01MA13XNYXX8JGEG
---
# 回到讨论：2026-11-18 长消息阅读与验收

状态：**CW-01A可逆阅读按限定证据关闭**：最终AUTO76文件961/961、typecheck/构建、209文件版本与预览核对通过；已授权QA历史完整复制、代表尺寸及局部键盘旅程完成。**CW-01B可信材料分层继续开放；MR-01跨断点任务面板连续性列为下一优先。** 本轮交付“查看—核验—返回—继续”，不是全设备/全辅助技术或真人理解成效认证。原始研究见[契约与交互提案](../../proposals/context-message-reading.md)。

## 五层目标与范围

| 层次 | 本轮决定 | 可观察的结果 |
| --- | --- | --- |
| 战略 | 用户回来后能找到原消息及后续回复，必要时核验完整依据，再继续讨论 | 用户能指认请求、核查发送时公开内容、找到回复；不能仅以气泡变矮判断成功 |
| 范围 | 通用可逆长用户消息预览、展开/收起、完整公开消息复制和失败反馈 | 短消息直接阅读；长消息明确提示未显示完整，不删除正文或警告 |
| 结构 | 仍是一条原生用户消息及按原顺序出现的后续回复；不猜提问/附件分界 | 原生profile/session/row身份、历史分页与内容不变；不生成附件清单或本地历史记录 |
| 框架 | 在消息原位置查看；阅读长文后能方便收起并回到该消息附近 | 小屏也能找到收起与复制，不跳到最新、不丢正在输入的草稿 |
| 表现 | 清楚区分消息开头预览、完整阅读、复制成功与失败 | 不命名为“提问摘要”，不猜文件数或附加成功；不靠缩小字号制造紧凑 |

**CW-01A：可逆阅读闭环**本轮按下列限定证据关闭。**CW-01B：可靠的原问题/发送时材料语义分层**继续开放：普通`@file`历史未发现可信的公开结构化分界，不能按`--- Attached Context ---`字符串切掉内容，也不能把当前磁盘文件称为当时材料。通用预览改善已有样例，不等于识别任意长消息中真正的问题。

临时提问、项目/沉浸和独立详情均沿用既有会话身份。群聊、助手流式正文、工具输出、技能和图片已有展示边界不因本轮泛化为文件附件。本轮不新增业务持久化，不改发送或文件保存协议，不自动总结、请求模型或打开引用路径。

当前接线为`UserMessageContent`、`MarkdownContent`、`MessageList`与`useMessageReadingScroll`/ChatView/GroupChatView。只对公开`user`正文启用长消息阅读；超过600的`text.length`或12源文行时使用6视觉行开头预览，展开完整Markdown。复制失败提供完整公开源文的只读textarea、选择全部和关闭。展开/收起暂停跟随，回到最新显式恢复；普通/沉浸或刷新之间不承诺展开状态记忆。参数不是语义边界或真人效果指标。

## 验收脚本与失败恢复

新增追踪：**FEATURE:CHAT-21 → R-SES-07 → S13**。新编号不覆盖旧功能或历史结果。

| 子场景 | 用户动作与期望结果 | 失败/恢复及边界 |
| --- | --- | --- |
| S13.1 查看 | 回到含长用户消息的会话；看见有界开头、未显示完整提示和明确展开入口，后续回复容易继续阅读 | 开头不是问题摘要；短消息不增加无用控件；空公开文本/hidden不被原文按钮重新暴露 |
| S13.2 核验 | 展开完整公开消息，找到正文尾部、手写标记、警告和材料中的内容 | 不依赖字符串分界，不推断文件数；Markdown代码/表格/多个引用及问题在最后的样例完整可读 |
| S13.3 复制 | 点击复制完整消息，与授权展示投影逐字核对 | 不复制仅截断预览；失败清楚说明并提供可选择完整公开源文，不假报成功、不清空或收起内容；不回退到被抑制的数据库/API字段 |
| S13.4 返回 | 阅读到长文后半段或末尾，使用可达的收起动作回到原消息附近并找到后续回复 | 不跳最新、不改变输入、不销毁原始内容；焦点不落到隐藏控件 |
| S13.5 继续 | 原输入已有草稿，查看/复制/收起后继续输入；缩放有效空间或切面板仍可操作 | 1280×800、1440×900、有效1024×640及390代表画面；不把尺寸模拟当物理设备或全部缩放认证 |
| S13.6 身份与历史 | 加载旧页、刷新、切会话、同row ID跨profile；持续收到新消息时阅读位置合理 | 展开/复制反馈不得串对象；不改变分页计数、运行身份或消息内容；不承诺跨刷新保存所有阅读状态 |
| S13.7 原生事实 | 读取上一轮已授权QA会话，核对原问题、发送时公开材料及真实回复仍在 | 可用已有原生记录验证，不为阅读UI重复发送；磁盘之后修改不替换历史；LIVE读取和模拟夹具分开 |

“问题放在材料末尾”是必须覆盖的反例：展开后能找到全部问题，折叠预览不得伪称已经概括它。没有可信结构时，部分警告可能位于未显示区域；界面必须说明内容未完整展示，不能报告“无警告”。

## 证据与门槛

| 层级 | 所需证据 | 当前状态 |
| --- | --- | --- |
| STATIC / CONTRACT | 当前实现接线；公开投影/hidden/空display_content边界；不猜附件分界、不新增业务库 | [独立源码审查](../evidence/message-reading-20261118/verification-summary.json)未发现阻断：仅接收投影后的text，空公开内容不回退，旧复制回执与scope隔离；未重新声称原生附件具有结构化分界 |
| AUTO定向：阅读组件 | 长短消息、完整复制、失败保内容、公开投影和异步复制隔离 | [3文件20项通过](../evidence/message-reading-20261118/user-message-reading-targeted.json)，含新增13项；[日志](../evidence/message-reading-20261118/user-message-reading-targeted.log)及[typecheck](../evidence/message-reading-20261118/user-message-reading-typecheck.log)。不等于集成/浏览器通过 |
| AUTO定向：滚动与身份 | 末尾收起锚点、暂停跟随、单群scope、旧页prepend同批次/分批布局变化、复制恢复面板 | [4文件29/29](../evidence/message-reading-20261118/reading-scroll-targeted.json)，含新15项；[日志](../evidence/message-reading-20261118/reading-scroll-targeted.log)及[typecheck](../evidence/message-reading-20261118/reading-scroll-typecheck.log)通过。真实浏览器几何仍单列 |
| AUTO全量 / typecheck / build | 冻结源码后的相称回归、生产构建；原始失败保留 | **PASS**：[最终JSON](../evidence/message-reading-20261118/full-final.json)/[日志](../evidence/message-reading-20261118/full-final.log)为76文件961/961、0失败/跳过；[typecheck](../evidence/message-reading-20261118/typecheck-final.log)、[构建](../evidence/message-reading-20261118/build-final.log)通过。bundle>500kB提醒保留，非性能达标证明 |
| 版本 / 预览 | 无Git环境下源码摘要、修改时间与dist/本地预览一致性 | **PASS**：[209文件冻结快照](../evidence/message-reading-20261118/source-manifest.json)与当前文件哈希逐项一致；[独立核验](../evidence/message-reading-20261118/verification-summary.json)确认5181预览HTML/JS/CSS与dist逐字节一致。新增5文件、修改5文件（含导航测试单行）、无删除；不虚构commit/PR或生产发布 |
| LIVE读取 | 已授权QA历史及完整公开消息核对 | **限定PASS**：[native-copy](../evidence/message-reading-20261118/native-copy.json)记录用户row22835、回复row22836，UI复制后原生粘贴的648字符与本例公开源逐字一致；历史仍保留发送时初始内容，与后来保存的磁盘版本不同。无新消息/模型发送/文件写入 |
| BROWSER | 查看—展开核验—复制—末尾收起—找回复—保稿继续；代表尺寸 | **限定PASS**：[1280文末返回](../evidence/message-reading-20261118/bottom-return.json)、[1440](../evidence/message-reading-20261118/laptop-1440.json)、[1024](../evidence/message-reading-20261118/narrow-1024.json)、[390](../evidence/message-reading-20261118/mobile-390.json)。MR-01仍开放；复制拒绝及真实流式/分页组合未做浏览器故障注入 |
| AT | 代表尺寸的实际键盘、焦点与阅读返回 | **局部PASS**：[键盘展开](../evidence/message-reading-20261118/expanded-keyboard.json)及[390文末收起](../evidence/message-reading-20261118/mobile-390.json)确认Enter操作、顶部焦点返回可见；[交接边界](../evidence/message-reading-20261118/browser-handoff.json)单列未做读屏/全部缩放/软键盘。40px只指阅读控件，发送仍31px，不称全界面触控合规 |
| 真人成效 | 使用者解释请求、当时依据及回复，记录误解/漏看/求助 | **未开展真人研究**；没有用时改善、理解度或留存结论 |

证据由执行者存入`qa/evidence/message-reading-20261118/`，不以截图证明写入，不用上一轮事实充当本轮通过。

## 连续任务的实际结果

| 子场景 | 实际完成 | 未执行 / 不能外推的部分 |
| --- | --- | --- |
| S13.1–2 查看与核验 | 在1280目标尺寸重新载入后查看长消息预览；键盘展开后查到当时初始材料，原请求和实际回复均可核对 | 问题在末尾、手写标记、复杂代码/表格、hidden与空display_content由AUTO覆盖；没有把这个QA样例等同任意消息都已理解 |
| S13.3 完整复制 | UI复制→原生快捷键粘贴到空QA输入，648字符逐字/哈希一致；之后恢复样例草稿，未发送 | 本例公开源来自未隐藏的content；显式display_content和空投影边界由AUTO/静态覆盖。剪贴板拒绝/缺失及源文选择恢复只有AUTO，无真实拒绝注入 |
| S13.4 返回 | 1280从展开长文末尾收起，顶部按钮获得焦点、回复同屏，草稿完全相同；1024/390也完成文末返回 | 不承诺刷新或普通/沉浸跨挂载保持展开；没有保证每种极长内容和所有窗口都相同像素位置 |
| S13.5 继续 | 1024聊天→文件→聊天保expanded和草稿，显式收起才折叠；390键盘展开/末尾收起后草稿保留、输入和发送可达；结束清空QA草稿 | 1440缩至1024时可能先显示此前文件面板，需再点对话（MR-01）；恢复后内容保留不等于跨尺寸自动维持当前注意力 |
| S13.6 身份与历史 | 单群scope、同row跨身份、旧页prepend与阅读同批次/分批、自动跟随和复制回执均有集成AUTO；本例刷新仍取原生历史 | 本轮未向原生服务制造新流式回复、旧页并发或群聊发送；不把模拟计时/几何当真实实时组合 |
| S13.7 原生事实 | 现有6个原生row保持不变；专用文件SHA与上一轮一致；历史初始内容没有被较新的磁盘内容替换 | 本轮没有新建session、发送消息或写文件；不新增写盘/模型能力通过声明 |

## 画面、尺寸与开放问题

| 画面 | 能支持的结论 | 证据 |
| --- | --- | --- |
| 1280×800初载预览与末尾返回 | 目标尺寸重新载入后的预览，以及展开核验后主动收起、找回复和保稿；不是单纯压低气泡 | [预览](../evidence/message-reading-20261118/laptop-preview-1280.png)、[展开末尾](../evidence/message-reading-20261118/expanded-bottom-1280.png)、[返回](../evidence/message-reading-20261118/returned-1280.png) |
| 1440×900双栏 | 聊天420px、目录40px、文件724px；明确回到最新后解除阅读暂停，无页面横溢出 | [画面](../evidence/message-reading-20261118/laptop-preview-1440.png)、[记录](../evidence/message-reading-20261118/laptop-1440.json) |
| 有效1024×640单面 | 实际工作区804px；聊天/文件切换保内容，文末收起焦点返回，输入/发送可达 | [返回画面](../evidence/message-reading-20261118/returned-1024.png)、[记录](../evidence/message-reading-20261118/narrow-1024.json) |
| 390×844代表视口 | Enter展开和文末收起，顶部阅读按钮焦点可见，无横溢；阅读动作40px，发送31px | [文末](../evidence/message-reading-20261118/mobile-expanded-bottom-390.png)、[返回](../evidence/message-reading-20261118/mobile-returned-390.png)、[记录](../evidence/message-reading-20261118/mobile-390.json) |

`laptop-initial-1280.png`是从1920初载后缩窗，不能证明目标尺寸初载定位；`mobile-390.png`保留此前阅读位置，不能证明缩窗后自动看到最新。上表的目标尺寸预览与主动返回图分别支持不同动作，不混用为“跨尺寸无中断”。布局测量等待容器稳定，不只信任请求的视口尺寸。

**MR-01（下一优先）：保持当前任务面板与位置。** 从1440双栏正在阅读聊天缩至1024时，当前activePane可能仍记着最初的文件editor，因此先显示文件，需要点「对话」回聊天。实测expanded和草稿仍在，但用户注意力被中断。后续应让布局转换尊重当前正在处理的任务，并覆盖材料/聊天双向切换及回到原位置；本轮不以“内容没丢”关闭这个问题。CW-01B仍需可信原生材料来源，本轮不猜语义分界。

[独立UX复核](../evidence/message-reading-20261118/visual-review.md)实际查看8张预览、展开末尾及返回截图，并分别核对复制/草稿/焦点记录。所测QA阅读闭环未发现阻断，但不把静态画面当操作证明，也不把模拟视口、40px阅读按钮或内容保留泛化为全设备/全触控及跨尺寸无中断。

## 原始失败、工具与数据交接

实施中发现的失败、根因和修后验证在此追加；未确认的失败不包装成测试时序问题。源码变化后按差异决定是否重做相关检查，不为凑数字重复全量。

目前两组定向没有首轮失败：[组件首次18项终端归档](../evidence/message-reading-20261118/user-message-reading-first.log)早于复制不可用/卸载scope两项补充，最终20项；[阅读集成首次28项](../evidence/message-reading-20261118/reading-scroll-first.json)早于同批次prepend与展开补充，最终29项。组件首次文件明确是终端结果整理，不伪装成重定向原始日志。数字只表示各次范围，不相加为全量。

首轮[76文件960通过/1失败](../evidence/message-reading-20261118/full-first.json)及[原始日志](../evidence/message-reading-20261118/full-first.log)保留。唯一失败位于`App.navigation.test.tsx`的同身份重连文件草稿场景，点击编辑后未取得预期textbox，尚未执行重连。[诊断记录](../evidence/message-reading-20261118/navigation-diagnosis.md)显示：未修改的单文件48/48、临时探针4文件86/86及同case重复24次均未复现；观察未发现按钮脱离、重挂或缺少订阅，**没有确认生产根因**。探针已移除，补丁保留。最后仅把点击后的同步`getByRole`改成默认时限的`await findByRole`等待真实编辑结果，不重复点击、不延长timeout、不弱化草稿/重连/无写入断言；[修后48/48](../evidence/message-reading-20261118/navigation-targeted.json)，随后最终全量961/961。这是测试同步假设的调整，不声称生产缺陷已修；诊断次数不加进全量数量。

浏览器按ego-browser动态指南v2.2.1执行，空间12已`finish({keep:[]})`，本任务空间/标签页关闭；[交接台账](../evidence/message-reading-20261118/browser-handoff.json)记录工具恢复步骤及所有未验条件。现有dev5180和preview5181继续保留，预览连接本机Hermes9120，没有本轮新增服务，也不是生产部署。

[清理读回](../evidence/message-reading-20261118/browser-cleanup.json)确认QA草稿为空、阅读回预览且恢复跟随；原生会话仍为原6行，无模型发送、文件保存或业务对象修改。专用文件`/private/tmp/hermes-lite-round08-qa/继续工作验收-20261118.md`及SHA与上一轮相同，继续保留。UI复制只把已知QA公开文本写入剪贴板，未读取原来无关剪贴板；粘贴用于比较，未发送，之后样例草稿已清空。

未执行：实体Mac、实际浏览器缩放、手机软键盘、读屏、全部键盘路径、真实拒绝剪贴板、原生流式与旧页同时到达组合。失败恢复和并发由AUTO限定证明，不合并成LIVE/BROWSER全覆盖。真人任务观察未开展，不能声明理解时间下降或普通用户认可。

三类交付物：可运行代码与依赖见[应用README](../../../README.md)和[架构](../../ARCHITECTURE.md)，最终构建与版本证据已归档；产品、设计、指南、功能、需求、场景和结果链已同步，入口见[追踪索引](../../TRACEABILITY.md)；统筹已更新[工具入口](../../../../tools/README.md)和[浏览器指南](../../../../tools/guides/browser-verification.md)，明确目标尺寸初载与中途resize分别验、等待容器稳定、按具体控件记录尺寸、切回图不证明无中断。未引入新工具或业务记录。

统筹[文档链接检查](../evidence/message-reading-20261118/docs-links.json)记录检查时30份当前文档/工具文件、917个本地目标均存在；仅验证本地目标存在，不声称锚点或外部网址已验证，也不代替应用测试。本次文档收口未重复运行应用测试或浏览器。
