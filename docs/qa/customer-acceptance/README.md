# 客户验收记录

**最新增量：2026-12-16 `.dbase` 数据库。** [实现结果](dbase-results.md)。

**增量：2026-12-16 文档存储与管理层（第一层）。** [实现结果](document-storage-layer-results.md)：核心库、插件接口、命令行、前端接线与文件树/换序/复制回收/引用面板已实现，AUTO 通过；已在本机真实 Hermes 与浏览器里用隔离 QA 项目验收主要路径（LIVE/BROWSER 部分通过，[第五节](document-storage-layer-results.md#五真实-hermes-与浏览器验收2026-12-16)），辅助技术与真人试用未做，`.dbase`、正文链接状态标记、编辑页内子文档区、自动改动回退未做。需求 R-DOC-01～09 与场景 DOC-S01～08 已追加到[需求基线](requirements.md)与[场景矩阵](test-matrix.md)，状态为 AUTO 加部分 LIVE/BROWSER，不是客户验收通过。

**当前增量：2026-11-21 BOT文档分栏与唯一共享文件工作区。** [BOT文档栏目](bot-document-tabs-20261121.md)对应FEATURE:BOT-14 / R-BOT-10 / B11：工作台默认SOUL，记忆、日记与其它根文件分开；`MEMORY.md`/`USER.md`优先，nested记忆属于profile-local，日记只收合法日期文件。六个文件入口统一到FEATURE:BOT-12 / R-BOT-08 / B09使用的`FileWorkspacePanel`。测试源码已同步，按用户要求统一AUTO/TYPE/BUILD/LIVE/BROWSER/AT待后续执行。

同日[技能记录](skill-file-workspace-20261121.md)保持技能卡片网格与“概述 / Skill / 文件”层级；[快速访问与项目文件记录](quick-access-and-project-files-20261121.md)对应NAV-05 / R-NAV-03 / N04及FILE-09 / R-FILE-06 / F09。

同日[BOT名片预览记录](bot-preview-dialog-20261121.md)对应FEATURE:BOT-13 / R-BOT-09 / B10：目录卡片先打开浅色名片，统一“查看详情”再进入全屏工作台；名片展示身份、职责和真实状态数据，管理栏目由工作台Tab承载，不保留概述页、长页滚动或吸顶。按用户要求，最终统一回归待执行。

**上一交付增量：2026-11-20 可信发送时材料、原问题与回复分层。** [对应报告](material-provenance-20261118.md)保留FEATURE:CHAT-22 / R-SES-08 / S14的限定结论；CW-01C成功模型回答与DF-05/DF-06仍独立开放。

**此前增量：2026-11-18跨尺寸任务连续性。** [本轮报告](task-continuity-20261118.md)按操作结束后的代表旅程限定关闭MR-01，保留当时MR-02滚轮/resize重叠原失败；新增FEATURE:UX-06 / R-UX-04 / X07，真人成效未研究。

此前[项目跨BOT讨论](project-bot-continuation-20261118.md)、[长消息阅读](message-reading-20261118.md)分别限定关闭DF-04与CW-01A；原测试和浏览器证据保留，不替代本轮执行。

上一增量[继续这项工作](continue-work-20261118.md)保留74文件933/933、构建/版本核对及限定真实操作证据。它不证明本轮源码通过，新会话首发等原未验边界不变。

**以下为2026-11-17历史入口。** 当时67文件797项通过、TypeScript与构建成功、独立UX亲验9图。只支持对应版本；当前结果由上述新报告及交付入口维护。

- [最终检查与F1–F4结果](final-gates.md)：当前结论、权威证据和数据收尾。
- [问题收口](issues.md)：已修问题、2项非阻断P2和外部边界。
- [需求基线及追加](requirements.md)：44项历史基线及NAV、FILE、BOT技能等后续需求。
- [完整场景索引](test-matrix.md)：80项历史基线及N04/F07/F08/F09/B09/X06；早期状态是建立时快照，当前结果以final-gates为准，不表示每项均做过LIVE。
- [最终独立体验报告](final-ux-review.md)：9图实际观察与视觉结论。
- [设置协议与并发说明](bot-settings-review.md)：原生CAS/非原子边界和模块测试。
- [最终全量JSON](../evidence/bot-directory/final-fixed-vitest.json)、[生产构建](../evidence/bot-directory/final-fixed-build.log)。

最终交付清单见[交付结果](completion.md)及[RESULTS](../RESULTS.md)。外部OAuth、完整辅助技术认证、独立Desktop包及全原生CRUD未被冒称已验收；有效历史证据、原始失败和历史报告保留。
