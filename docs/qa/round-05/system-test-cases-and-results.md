---
_id: 01MA13XNCBX5404T
---
# 第 5 轮系统用例与局部执行结果

2026-11-16。本文汇总 QA 角色已核验的实现/截图/原生记录，供主代理整合最终 RESULTS。**不是全量发布通过声明。** 主代理独占真实浏览器；本角色没有直接操作浏览器。新增管理模块仍通过 Hermes 原生接口，不为 Notion 创建品牌特例，project member 仍是唯一自有持久化业务关系。

## 验收对象与证据来源

- 应用：`http://127.0.0.1:5180`；主代理使用Ego TaskSpace 2，初始p1挂起后关闭并改用p3继续，已有真实登录态。初次旧Vite缓存已重启处理。
- 独立打开10张截图：旧`bot-filter`只作诊断；`chat-connected`、`file-saved`、`connections`为1920×974；`files-wide`和`bot-skills`为1908×962；`files-mobile`修前、`chat-mobile`和`files-mobile-fixed`以及`bot-mobile`为390×844，完整文件名均以`round-05-`开头。
- 独立读取本表各链接的操作JSON，包括单聊/流式/停止/刷新、双向群聊、文件、项目成员/看板、普通目录沉浸、分页、BOT文件/技能/workspace、Cron管理/执行、MCP管理/失败探测及移动布局。没有以图片代替保存或同步证据。
- 已核对`round-05-vitest.json`32文件333项全部通过，`round-05-build.log`构建通过；Cron最终文案已包含在本次回归/构建；95文件清单逐项哈希一致，[生产bundle预览](../evidence/round-05-preview-smoke.json)已真实连接及显示最新暂停任务说明，不累加定向子集。
- 修后文件宽屏与手机logo截图已单独打开；旧图不作为最新源码的视觉通过证据。新增页面未拍到的尺寸和状态仍不外推。

## 本轮用例与结果

| 用例 | 验收步骤/预期 | 当前结果与证据 | 尚需验证 |
| --- | --- | --- | --- |
| R5-SYS-01 / BOT-02、NAV-01 | BOT → 资料 → 去聊天，选定 profile 但不自动选会话；主导航正确 | PASS（指定路径）。旧图排除；[当前导航](../evidence/round-05-bot-chat-navigation.json)资料去聊天后筛选assistant、hasChat=false、空态可见，刷新保持 | 其它前进/后退组合不外推 |
| R5-SYS-02 / CHAT-01、CHAT-02、HOME-02 | 明确cwd新建、发送、原生恢复；流式中停止后刷新保留session/内容 | PASS（指定步骤）。[聊天图](../evidence/round-05-chat-connected.png)与[原生记录](../evidence/round-05-chat-native.json)一致；[流式](../evidence/round-05-chat-stream.json)15行时streaming=true，实际停止保留39行片段；[刷新](../evidence/round-05-chat-reload.json)同route、marker仍在且stop=false | 真实审批、失败重试、长历史上翻和全部停止竞态未覆盖 |
| R5-SYS-03 / SES-06/07/08 | 大列表首屏按 BOT 独立分页；显式加载更多；轮询只刷新最近页；显示已加载范围 | PASS（AUTO与真实指定场景）。[分页JSON](../evidence/round-05-session-pagination.json)：初始100/11884，所有BOT初始offset0；diet responseEnd≈2235ms，后续轮询仍offset0；手动offset100耗时≈392ms、显示200/11884；见[性能报告](session-index-performance-review.md) | responseEnd并非完整可交互耗时；长期内存、网络边界与阅读旧历史体验仍须对应证据 |
| R5-SYS-04 / GRP-02 | 官方客户端发标识消息→Lite可见；Lite 发标识消息→官方同一房间可见 | PASS（LIVE 双向同步记录）。主代理在官方 UI 建立 default+assistant 专用群，实际双向发送；[同步 JSON](../evidence/round-05-group-sync.json) 同时记录 officialToLite/liteToOfficial=true、两种 marker 和 Lite 双 BOT 回复。根代理补原生 groups.send 必填 thread_id=eventId，报告 domain-api 25 项通过 | 本角色无两端截图；不延伸到群聊停止、长历史、断网未知回执或移动端通过 |
| R5-SYS-05 / FILE-03 | 专用中文空格文件编辑保存，独立重新读取内容与 hash | PASS（限定该文件写回）。[保存图](../evidence/round-05-file-saved.png) 与[原生 JSON](../evidence/round-05-file-native.json)对应，92 bytes，expectedMatch=true，并记录 SHA-256 | 其它编码/权限/关闭路径不因单文件成功自动通过 |
| R5-SYS-06 / FILE-06 | 外部更新后保存拒绝覆盖，用户草稿保留 | PASS（指定拒写步骤）。[草稿/提示](../evidence/round-05-file-conflict.json)加[独立磁盘复核](../evidence/round-05-file-conflict-disk.json)：仍精确为外部更新且有SHA，旧草稿未覆盖 | 完整取消/重新打开/合并路径未覆盖 |
| R5-SYS-07 / FILE-04 | 二进制与截断文件不能作为完整文本覆盖编辑 | PASS（限定主代理记录的浏览器可编辑状态）。[只读 JSON](../evidence/round-05-file-readonly.json) 两类均 editable=false，且有明确提示；既有 AUTO 覆盖禁写 | 不代表所有 MIME/编码边界或未知字段均已真实测完 |
| R5-SYS-08 / FILE-08 | 宽屏文件页合理宽度；手机不溢出，保存与沉浸入口可达 | PARTIAL：宽屏1908内容约972px，收缩修复；[手机文件修后](../evidence/round-05-files-mobile-fixed.png)及[聊天](../evidence/round-05-chat-mobile.png)logo正常；[布局JSON](../evidence/round-05-mobile-layout.json)390无溢出、logo32×32、菜单Esc关闭 | 手机打开编辑器后长路径/保存、其它断点/缩放仍未覆盖 |
| R5-SYS-09 / PRJ-03/06、BOARD-01/02 | 成员双向投影、一对一看板；项目文件/聊天并存且保稿 | PARTIAL：[成员](../evidence/round-05-project-member.json)添加assistant→资料参与1→移除恢复；[看板](../evidence/round-05-board-navigation.json)原生绑定board显示blocked1/done12，这些指定操作PASS。项目dirty切聊已有AUTO | 项目就地编辑/切聊实际操作和视觉仍未覆盖 |
| R5-SYS-10 / IMM-02/03/04/05、FILE-07 | 目录沉浸固定cwd、展开树不丢草稿、退出恢复，身份/连接提示正确 | PARTIAL：[沉浸JSON](../evidence/round-05-immersive.json)真实测试cwd进入、未发草稿、展开nested/读child、草稿保留，退出仍原文件路由，指定步骤PASS | 跨owner/chatProfile真实创建、项目沉浸、窄屏、断线/认证dirty组合未覆盖 |
| R5-SYS-11 / BOT-MGMT-01..04 | 原生文件/workspace/技能，跨身份/dirty/失败隔离 | PARTIAL：SOUL全文3725字符取消、workspace路径/84技能；[嵌套技能](../evidence/round-05-skill-detail.json)2380字符编辑取消，[截图](../evidence/round-05-bot-skills.png)canonical路径；[QA文件写回](../evidence/round-05-bot-file-save.json)71bytes/hash匹配并删除；[无效cwd](../evidence/round-05-bot-workspace.json)拒绝留稿取消 | 有效cwd修改/还原、技能真实写入/启停/保护、手机[workspace表单](../evidence/round-05-bot-mobile.png)已审，其它管理详情仍未覆盖；App三类管理dirty联动已有AUTO |
| R5-SYS-12 / AUTO-01..03 | 任务管理、执行、停止和历史，保持owner/执行字段 | PARTIAL：[暂停管理](../evidence/round-05-cron-lifecycle.json)创建/改名/空历史/删除PASS；另[执行](../evidence/round-05-cron-execution.json)no_agent本地printf→last_status ok、completed、delivery suppressed、UI历史marker→删除，指定执行PASS。原生trigger会启用暂停任务，按钮已明确“启用并运行”并说明恢复原定时计划，生产预览已核对 | 运行中停止、模型任务、外部投递和未知回执未覆盖；未把no_agent结果外推为全部任务方式 |
| R5-SYS-13 / CONN-01..04 | 统一原生连接/MCP，owner固定、失败明确、秘密不泄漏 | PARTIAL：[QA创建](../evidence/round-05-mcp-created.json)/[删除](../evidence/round-05-mcp-deleted.json)指定管理PASS；[连接图](../evidence/round-05-connections.png)普通MCP与官方不可用说明；[真实探测](../evidence/round-05-mcp-probe.json)notion连接失败正确呈现，未改凭据 | 外部成功握手/OAuth/回跳、已有配置编辑、多账号操作未覆盖；Notion无特例、共享account不按BOT假独占 |
| R5-SYS-14 / A11Y、AUTH | 窄屏导航、键盘/读屏、登录恢复/退出 | PARTIAL：390无横溢、菜单Esc关闭有记录，BOT六页签/workspace表单截图已审；已有真实登录态可访问 | 新登录/退出/认证恢复、外部授权、完整键盘/读屏未覆盖，不能由截图推定 |

PASS只限定表中列出的步骤与数据；其它边界仍pending。定向56项、后续domain-api25项及管理子集均为各自执行记录，不能相加；全量数只取最终JSON。未执行外部授权/读屏不自动成为本次可用demo的代码阻断，也不得标成通过。

## 可复现问题与处理

| 编号 | 发现 | 状态 |
| --- | --- | --- |
| R5-QA-01 | 首图是旧运行版本，不能用它审核当前源码导航 | 主代理确认 Vite 缓存并定向重启；后续中文图匹配。旧图保留为诊断证据 |
| R5-LIVE-01 | 全量会话读取使大 BOT 首屏与轮询过重 | 已有真实初始/轮询/手动下一页记录，按页行为验证通过；不扩大为全部性能指标通过 |
| R5-LIVE-02/03 | 提交缺 admission identity；固定标题意外复用旧会话和 cwd | 主代理修复；新建真实会话和原生恢复内容已匹配 |
| 群聊发送契约 | groups.send 缺 thread_id，被真实原生接口拒绝 | 主代理修复为 eventId，并通过官方/Lite双向真实验证；25 项 domain-api 回归由主代理执行 |
| R5-QA-02 | 1920 文件页面宽度约 466px、过度留白 | 限定范围CSS修复，1908修后图已扩大到约972px；此桌面收缩项复测通过 |
| R5-QA-03 | 390手机标识被拉宽且内部星标/轨道消失 | 已限定文字容器并固定logo32px；独立审手机聊天/文件修后图及layout JSON，该缺陷复测PASS |

## 后续覆盖与交付范围

本轮主要demo链路及明确UI缺陷已取得证据。后续精确清单见[浏览器继续点](../BROWSER-HANDOFF.md)：项目dirty切聊、手机编辑/管理/沉浸、审批/认证异常、有效cwd及技能修改、任务停止、外部授权与辅助技术。最终构建/95文件源码清单与预览已归档并核对，浏览器任务已收尾保留5180 BOT资料结果页给用户；本报告不宣称正式发布或未执行边界通过。
