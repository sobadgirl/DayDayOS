---
_id: 01MA13XNWGCQA7EM
---
# 继续这项工作：2026-11-18 交付与验收

状态：**本轮接线、最终自动化/构建、限定真实操作与代表尺寸验收已完成；讨论信息层级仍有开放项。** 本文是当前增量的权威记录。74文件933/933通过不等于全部客户场景通过；新草稿引用首发、完整辅助技术与真人成效仍未验。[上一轮首页与输入打磨](product-polish-20261118.md)及其失败证据保留。

## 目标、版本与范围

依据[五层交付方案](../../proposals/continue-work.md)，验收“回到旧对话 → 读材料 → 加入当前草稿 → 明确发送 → 检查并修订文件 → 保存回读 → 返回继续”。保持临时提问直接可用、项目可选、六个主导航可达。项目成员仍是唯一新增的持久化业务关系。

源码入口：`App.tsx` / routing / `ConversationDetail`、`FileEditor` / `FileMarkdown`、`features/file-reference` / `FileReferenceButton`、`WorkspacePanels` 及普通/沉浸工作区。无Git元数据，以[204文件SHA-256清单](../evidence/continue-work-20261118/source-manifest.json)标记版本；[独立核验](../evidence/continue-work-20261118/verification-summary.json)确认最终测试起点之后无源码/测试变更，当前dist与5181预览HTML/JS/CSS逐字节一致。清单是构建后快照与时间戳核对，不冒称预先不可变快照。新需求与场景为 R-FILE-04/05、R-UX-03、F07/F08/X06；导航沿用 R-NAV-03 / N04。

## 已归档证据与当前门槛

| 层级 / 门槛 | 本轮实际证据 | 状态与边界 |
| --- | --- | --- |
| STATIC：导航与身份 | 原 `sessions` / `groups` 深链增加可选 `layout=detail`；最近条目始终独立详情，项目标题选择器原位换聊；浏览记忆不被详情覆盖 | 已接线；代码静态结论不等于真实浏览器验收 |
| CONTRACT：文件引用语法 | [原生契约记录](../evidence/continue-work-20261118/file-reference-contract.json)：从未改动原生 parser AST 提取及直接依赖执行，中文/空格/冒号/标点/引号共6/6 | **限定 PASS**；缺少完整原生模块依赖，此检查未调用gateway/权限/文件展开/模型；实际LIVE另列，不把契约6例都算在线通过 |
| AUTO：导航定向 | [通过日志](../evidence/continue-work-20261118/navigation-targeted.log)：3文件、141/141。覆盖详情/浏览返回、跨模块单群、深链、历史及 dirty 取消 | **定向 PASS**；[首次失败日志](../evidence/continue-work-20261118/navigation-first.log)保留，不合计为全量 |
| AUTO：阅读/引用/自适应与 App 接线 | [阅读48项](../evidence/continue-work-20261118/file-reading-targeted.json)、[引用规则32项](../evidence/continue-work-20261118/file-reference-targeted.json)、[App7项](../evidence/continue-work-20261118/app-file-reference-targeted.json)、[目录草稿6文件118项](../evidence/continue-work-20261118/directory-draft-targeted.json)、[最终项目阅读33项](../evidence/continue-work-20261118/project-reading-targeted.json)等 | **定向PASS**，仅支持所测行为；已纳入最终全量，不把子集相加 |
| AUTO：全量、TypeScript、生产构建 | [最终JSON](../evidence/continue-work-20261118/full-final.json)/[日志](../evidence/continue-work-20261118/full-final.log)：**74文件933/933，0失败/跳过**；[独立typecheck](../evidence/continue-work-20261118/typecheck-final.log)及[构建](../evidence/continue-work-20261118/build-final.log)通过 | **PASS**；169嵌套suite不是169文件。保留首次72文件920项及中途失败；bundle>500kB提示不是性能达标证明 |
| LIVE：已有会话引用→明确发送→原生处理 | [发送前草稿/焦点](../evidence/continue-work-20261118/reference-before-send.json)、[刷新后原生历史](../evidence/continue-work-20261118/reference-reloaded.json)：原问题保留、附带正文真实展开，BOT回复`CONTINUE_WORK_20261118` | **限定PASS**：专用旧QA会话完成一次真实发送；项目新草稿只准备引用、没有发送，不外推首发读取或所有权限/symlink分支 |
| LIVE：专用文件UI保存与读回 | [写盘回读](../evidence/continue-work-20261118/file-save-readback.json)：dirty引用明确拒绝，UI保存后磁盘含`CONTINUE_SAVED_20261118` | **限定PASS**：专用完整文本；本轮未重新注入全部保存失败/外部冲突，AUTO及历史证据边界保留，前读非原子事务 |
| BROWSER：导航、笔记本与窄屏 | [真实单群详情与搜索返回](../evidence/continue-work-20261118/navigation-live.json)、[最终尺寸](../evidence/continue-work-20261118/laptop-final.json)、[沉浸往返](../evidence/continue-work-20261118/immersive-laptop.json)、[390与焦点](../evidence/continue-work-20261118/keyboard-and-narrow.json) | **代表场景完成**；1280/1440/有效1024及390无页面横溢出，材料/动作可达；附带正文形成巨大用户消息仍未优化，不记讨论信息层级整体通过 |
| AT：实际键盘/焦点 | 统筹在1024×640以Enter切阅读/源码；引用后目标textarea聚焦、聊天面板可见；[操作结果](../evidence/continue-work-20261118/keyboard-and-narrow.json) | **局部验证**，不是完整读屏/全键盘认证；有效1024尺寸不等于实际浏览器200%缩放全流程 |
| 真人任务成效 | 找回上下文、辨认 BOT/cwd、核实实际产物、次日继续 | **未开展真人研究**，没有改善比例或留存结论 |

## 连续验收脚本

| 子场景 | 操作与期望 | 当前状态 |
| --- | --- | --- |
| N04.1 | 从首页、BOT、项目、会话浏览点击同一最近单聊/群聊；进入独立详情，无完整列表，profile/session或owner/room不变 | AUTO通过；真实单聊与群聊均hasList=false；未把每种来源都重复实机点击 |
| N04.2 | 详情一次回原筛选/搜索/归档/选中项；直接深链无历史回类型清单；旧深链仍列表 | AUTO通过；实机`q=第8轮`搜索恢复，随后清空；其他筛选组合由AUTO限定 |
| N04.3 | 项目标题选择器换聊、详情打开所属项目、历史/刷新；dirty取消URL/内容不变，文件可达 | AUTO通过；文件入口与沉浸返回实测；所有取消/历史组合未逐一重做LIVE |
| F07.1 | 较长Markdown阅读→源码→编辑；各阅读态恢复滚动，普通/沉浸同文件保稿 | AUTO通过；实机阅读/源码、保存、沉浸往返，返回普通scroll340且草稿相同 |
| F07.2 | 外链显式、本地不跳错、图片不自动请求、完整性保护、长内容不撑宽 | AUTO通过；代表文章/代码/表格画面已审查；全部链接/错误内容未穷举实机 |
| F08.1 | 现有文字→加入当前文件→保原文并追加→目标面板和焦点；无自动发送/创建 | App/规则/草稿AUTO通过；旧QA会话及项目新草稿实机完成准备 |
| F08.2 | 旧runtime精确候选，新草稿同owner固定cwd；特殊路径引用语法 | CONTRACT6/6、AUTO通过；旧QA会话中文路径LIVE发送；新草稿首发未执行 |
| F08.3 | dirty/不完整/越界/缺cwd/跨owner新稿/命令拒绝；迟到结果隔离；普通目录A/B独立草稿 | AUTO通过；dirty拒绝实测；其余故障与身份组合未全部LIVE注入 |
| F08.4 | 明确发送后检查原生展开材料和实际回复 | 旧QA会话LIVE通过，刷新后原生历史含正文及期望标记 |
| F03/F04/F05 | 专用文本保存→原生重读；取消不写；失败/冲突保稿；离开取消保持 | 本轮专用文件保存回读完成；其他失败/冲突/取消为AUTO与历史限定，不整行记LIVE PASS |
| X06.1 | 1280/1440并列，≤1440收目录，手动展开优先 | AUTO通过；最终尺寸/截图确认，沉浸手动目录230px在resize后保留 |
| X06.2 | 有效1024×640工作区<900切面板，隐藏不销毁；不缩字号、动作可达 | AUTO及代表BROWSER完成；1024会话工作区804单面，390来回切文件/聊天草稿相同且发送在视口；AT局部 |
| F06 / N04.4 | 普通/沉浸往返、刷新回原对象和已保存内容 | 指定项目返回scroll/草稿一致，旧会话刷新原生历史真实；隔日真人继续未开展 |

## 原始失败与恢复记录

| 发现 / 原始证据 | 定位、处理与修后结果 |
| --- | --- |
| [导航首轮失败](../evidence/continue-work-20261118/navigation-first.log) | 测试抓取异步项目分组前的近期节点，分组后旧DOM引用已脱离；等待当前分组再操作当前节点。保留详情、路由、身份和浏览返回断言，未增加统一超时；定向141/141。 |
| [App引用首轮6项中1失败](../evidence/continue-work-20261118/app-file-reference-first.json) | 引用已经追加，断言抢在ChatView的requestAnimationFrame聚焦之前检查activeElement；改为等待目标textarea真实聚焦，无生产修改或timeout增加，修后7/7。 |
| 普通目录沉浸新草稿共享（STATIC） | 文件目录A/B和普通新聊原来共用scope，可能把引用带到另一工作。按文件owner+固定directoryChatRoot隔离，并兼容缺cwd旧深链；迁移首发草稿沿相同scope。属于真实缺陷修复，不包装为测试等待问题。 |
| [目录草稿定向97项中1失败](../evidence/continue-work-20261118/directory-draft-first.json) | 既有发送逻辑会trim提交文字，断言误要求引用token末尾空格；改为精确比较trimEnd后的预期，不改生产发送语义。修后6文件118/118，并纳最终933项。 |
| [1280初始会话截图](../evidence/continue-work-20261118/conversation-1280-first.png) | 目录占用使文件正文仅约368px；有文件且视口≤1440时默认收目录为40px，实际容器<900切面板。最终1280正文约603px，204文件版本与全量/构建一致。 |

首次[72文件920/920](../evidence/continue-work-20261118/full-first.json)也保留；之后因上述实质修复与新增回归，才执行最终74文件933项。不是无新改动重复全量。

## 桌面与小屏实际结果

| 场景 | 观察到的结果 | 证据 |
| --- | --- | --- |
| 普通项目1280×800 | 阅读面约600×563；材料与项目对话并列，文件和动作可达 | [最终图](../evidence/continue-work-20261118/project-1280-final.png)、[尺寸](../evidence/continue-work-20261118/laptop-final.json) |
| 独立会话1440×900 / 1280×800 | 目录40px；聊天420/394px，文件正文724/603px；不缩正文字号 | [1440图](../evidence/continue-work-20261118/conversation-1440-final.png)、[1280图](../evidence/continue-work-20261118/conversation-1280-final.png) |
| 普通会话有效1024×640 | 实际工作区804px，切成单面；正文阅读高380px，面板入口和动作可达 | [最终图](../evidence/continue-work-20261118/conversation-1024-final.png)、[尺寸](../evidence/continue-work-20261118/laptop-final.json) |
| 沉浸1440×900 / 1024×640 | 无主导航后仍有足够空间并列：目录40px、材料980/644px、聊天420/340px；显式展开目录230px跨resize保留 | [1440图](../evidence/continue-work-20261118/immersive-1440.png)、[1024图](../evidence/continue-work-20261118/immersive-1024.png)、[往返数据](../evidence/continue-work-20261118/immersive-laptop.json) |
| 390×844补充检查 | 页面宽390，发送按钮在视口；切文件再回聊天，草稿完全相同；结束清空 | [聊天图](../evidence/continue-work-20261118/conversation-390-chat.png)、[阅读图](../evidence/continue-work-20261118/conversation-390-reading.png)、[操作数据](../evidence/continue-work-20261118/keyboard-and-narrow.json) |

[独立UX复核](../evidence/continue-work-20261118/visual-review.md)实际查看5张项目/会话/沉浸截图，确认材料阅读和空间分配改善，同时保留明确开放问题：刷新后原生`Attached Context`全文成为长用户消息，挤占讨论区，回来时问题与回复不容易定位。当前完整保留原生记录，未作分层折叠；因此“回来立即理解讨论进展”仅部分成立。后续优先核对原生结构化显示字段，再设计可展开的发送时材料，不能靠匹配文本标记有损截断。较长草稿在输入区复核仍有负担。

## 保留边界与交接

- 引用为草稿文字；文件读取发生在用户明确发送时。原生候选是当时目录确认，新草稿语法准备不证明权限、symlink归属或将来的内容。
- 阅读不是所见即所得编辑；本地图片/文档内部链接暂不导航，远程图片不自动加载。完整文本源码可编辑，二进制/截断不可保存。
- 切布局保留当前页内存状态；刷新/关闭不承诺恢复未保存文件或未发送文字。浏览目录不改session cwd。
- 没有新增业务关系、生产mock或自动派发；现有外部OAuth/托管连接、所有设备及完整辅助技术边界沿用明确限制。
- 新会话首次引用读取、跨owner实际发送、symlink/权限拒绝和真实故障注入未执行；已有AUTO/CONTRACT不替代LIVE。
- 1024×640为有效视口模拟，不是实体Mac或实际浏览器缩放认证；390为响应式模拟，未测试手机软键盘、全部触控或读屏。

## 数据与工具交接

[浏览器交接台账](../evidence/continue-work-20261118/browser-handoff.json)记录ego-browser动态指南v2.2.1、空间11已`finish({keep:[]})`，本任务标签页释放。预览5181连接本机Hermes9120，预览不是生产部署或独立Desktop安装包。

保留专用文件`/private/tmp/hermes-lite-round08-qa/继续工作验收-20261118.md`及哈希，便于复核；在此前已明确保留的第8轮QA会话中新增一次验收消息和一次原生回复，原会话继续保留。没有写用户项目文件；项目/窄屏临时草稿及搜索已清空。原始失败、修前截图与工具恢复说明保留，详见台账。

三类交付物：可运行代码与启动条件见[架构](../../ARCHITECTURE.md)和[应用README](../../../README.md)；五层方案、操作说明、功能、需求、测试与结果链已同步，入口见[追踪索引](../../TRACEABILITY.md)；[工具入口](../../../../tools/README.md)及[浏览器指南](../../../../tools/guides/browser-verification.md)已增加本轮笔记本与引用三步验收。没有引入新工具。本轮限定切片可复核，开放体验问题和未执行条件明确保留，不写“客户全功能验收通过”。
