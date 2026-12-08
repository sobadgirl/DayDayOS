# 质量审核与迭代记录

当前界面增量包括[BOT文档栏目](customer-acceptance/bot-document-tabs-20261121.md)：BOT工作台默认SOUL，记忆、日记与其它根文件分开；六个文件入口统一到唯一`FileWorkspacePanel`。对应BOT-14 / R-BOT-10 / B11与BOT-12 / R-BOT-08 / B09。同日[BOT技能文件工作区](customer-acceptance/skill-file-workspace-20261121.md)保持技能卡片网格和“概述 / Skill / 文件”层级，[快速访问/项目文件混排](customer-acceptance/quick-access-and-project-files-20261121.md)对应NAV-05 / R-NAV-03 / N04及FILE-09 / R-FILE-06 / F09。测试源码已同步，用户明确本轮暂不运行统一测试。

同日[BOT名片预览](customer-acceptance/bot-preview-dialog-20261121.md)对应BOT-13 / R-BOT-09 / B10：目录卡片先打开浅色名片，统一“查看详情”再进入全屏工作台；名片只保留身份、职责、真实运行数据和两个动作，不再平铺管理栏目，也不使用概述页、长页滚动或吸顶。按用户要求，最终统一回归待执行。

上一交付增量[可信发送时材料、原问题与回复分层](customer-acceptance/material-provenance-20261118.md)的CHAT-22 / R-SES-08 / S14限定结论保留。[项目跨BOT讨论](customer-acceptance/project-bot-continuation-20261118.md)、[跨尺寸任务连续性](customer-acceptance/task-continuity-20261118.md)、[长消息阅读](customer-acceptance/message-reading-20261118.md)及更早结果均为对应版本历史，不替代新源验证。

验收入口：[交付结果](customer-acceptance/completion.md)、[需求基线及追加](customer-acceptance/requirements.md)、[场景基线及追加](customer-acceptance/test-matrix.md)、[问题与边界](customer-acceptance/issues.md)。历史BOT目录最终 **67文件797项自动测试、TypeScript与构建通过**；180文件源码与生产预览一致，相关原生操作和指定宽窄屏体验当时已验收。各角色证据均限于其实际查看的版本。

下方第1–8轮及专题文档作为历史记录保留，BOT目录的[最终核验](evidence/bot-directory/final-verification.json)也是历史版本。当前结论以[交付报告](customer-acceptance/completion.md)所指最新增量为准。

## 产出入口

- [项目启动与范围](../../README.md)
- [功能清单](../FEATURES.md)、[架构](../ARCHITECTURE.md)、[使用指南](../USER-GUIDE.md)
- [系统测试计划](TEST-PLAN.md)、[执行结果](RESULTS.md)、[问题清单](ISSUES.md)、[整体目标核对](GOAL-AUDIT.md)
- 历史第8轮：[需求与旅程](round-08/requirements-and-journeys.md)、[问题登记](round-08/issue-register.md)、[布局规范](round-08/layout-spec.md)、[浏览器报告](round-08/browser-verification.md)；[最终JSON](evidence/round-08-vitest.json)、[构建](evidence/round-08/build.log)、[源码清单](evidence/round-08-source-manifest.json)
- 历史[第 5 轮系统用例与局部结果](round-05/system-test-cases-and-results.md)、[浏览器继续点](BROWSER-HANDOFF.md)
- 第7轮：[消息展示与历史](round-07/message-rendering-and-history.md)、[原生输入组件](round-07/chat-composer-engineering.md)、[模型与 App 独立核对](round-07/model-and-composer-review.md)、[独立 UX 审核](round-07/independent-ux-review.md)
- [第7轮真实浏览器验收](round-07/browser-verification.md)
- 第7轮历史回归证据：[全量 JSON](evidence/round-07-vitest.json)、[测试日志](evidence/round-07-tests.log)、[构建日志](evidence/round-07-build.log)
- [工作区 Agency Agents 安装](../../../tools/README.md)

## 验收原则

1. 以原始设计与用户最新修正为准；新增 BOT 文件/工作空间/技能、定时任务和统一 Hermes 原生连接管理，Notion 只是普通连接示例，无品牌特例或设备/location 追加需求。
2. 只有 project member 新增持久化业务关系；profile、session、群聊、project、board、文件、任务和连接使用原生真源。
3. BOT 先到个人资料；去聊天选择 BOT 筛选。宽屏列表与聊天并列可收起，窄屏显式切换且保留状态；URL 刷新和前进后退可靠。
4. 文件必须真实写回，群聊共用原生房间，project-board 保持官方一对一。
5. STATIC、AUTO、CONTRACT、LIVE、BROWSER、AT 分层记录；部分步骤通过不覆盖未执行边界，旧版本截图不作为当前证据。
6. 不因测试全绿、达到轮数或浏览器可打开就宣布正式完成；实现状态、自动化、真实任务和视觉结果分别记录，历史缺口不自动视作用户撤销。

## 轮次与证据

| 轮次 | 工作 | 结果 |
| --- | --- | --- |
| 01 | 建需求/功能/测试清单，独立审核与首批修复 | 保留初始发现与角色报告 |
| 02 | 主流程接线、原生协议、文件/草稿/认证复核 | 20 文件 198 项通过，构建通过 |
| 03 | 复现认证/创建生命周期、草稿版本、审批代次及群聊防重 | 21 文件 205 项通过，构建通过 |
| 04 | 补项目就地聊天、普通目录沉浸、目录树及 owner/cwd 隔离 | 22 文件 238 项通过，构建通过；当时真实浏览器尚未接入 |
| 05 | 真实单聊/双端群聊/文件验收；修原生发送契约、大列表性能、文件页宽度；追加 BOT 管理、任务与原生连接 | 32文件333项AUTO及构建通过；主要LIVE步骤和文件宽屏/手机标识修后已复核；审批、认证恢复、部分管理写入/外部授权、窄屏组合与辅助技术另列未覆盖 |
| 06 | 普通会话原生排除cron，BOT任务内只读查看运行对话与输出 | 指定profile从11884条过滤为6/6；15条运行对话及3100字符输出实机通过。阶段全量34文件353项；后续微调已纳入第7轮全量，旧证据不改写 |
| 07 | 消息展示投影、空泡修复、思考/工具折叠、最新50条历史分页、原生命令/技能/引用与会话级模型选择 | **最终43文件432项AUTO与构建PASS，120源码文件冻结**。真实展示、工具printf、上翻锚点、输入辅助、同模型mutation、QA技能及修后刷新投影/窄屏菜单有证据；跨模型/费用确认/引用正文/完整辅助技术继续单列 |
| 08（当前） | 全站用户任务审计；群创建/筛选；会话元信息与右侧文件；统一选择器、全高折叠布局；重连保稿/看板关联修复 | **53文件571项AUTO、TypeScript/构建PASS，147源码文件独立核对**；原生群创建/回复持久化、普通会话文件/dirty、项目成员/沉浸及修后布局有指定证据，双端群同步/OAuth/完整辅助技术未扩大宣称 |

前几轮报告：[第 1 轮工程](round-01/engineering-review.md)、[产品](round-01/product-ux-review.md)、[QA/设计](round-01/qa-design-review.md)；[第 2 轮工程](round-02/engineering-review.md)、[产品](round-02/product-review.md)、[UX/QA](round-02/ux-qa-review.md)；[第 3 轮工程](round-03/engineering-review.md)、[测试证据](round-03/test-evidence-review.md)；[第 4 轮范围](completion-scope-audit.md)、[工程](round-04/engineering-review.md)、[工作区 UI](round-04/workspace-ui-review.md)。

第 5 轮：[范围与真实发现](round-05/scope-and-live-findings.md)、[独立截图审核](round-05/independent-ux-review.md)、[会话性能](round-05/session-index-performance-review.md)、[BOT 管理工程](round-05/bot-profile-engineering.md)、[任务与连接工程](round-05/automation-connections-review.md)、[信息架构建议](round-05/bot-management-ia-review.md)。

第6轮：[会话来源过滤](round-06/cron-filter-engineering.md)、[Section与只读任务入口核对](round-06/section-and-cron-review.md)。BOT创建/删除、分组管理入口仍未补齐；原生section成员归属不等于空组和排序的完整管理。

此前 macOS 系统服务限制在 Full Access 后已解决，历史故障日志继续保留，不再作为当前blocked状态。第5轮的[95文件源码清单](evidence/round-05-source-manifest.json)、[生产预览smoke](evidence/round-05-preview-smoke.json)与当时保留BOT资料页的交接仅描述历史版本。第7轮[浏览器总报告](round-07/browser-verification.md)描述历史；当前第8轮由主代理统一验收，具体步骤和剩余边界以[最新执行结果](RESULTS.md)及本轮旅程矩阵为准，不把已有登录态、目录读取或AUTO全绿等同全部实机通过。

## 当前优先级与保留范围

1. 原生写入与对象正确：群创建的 owner/成员、同请求幂等、未知结果确认；普通会话的真实 cwd/文件身份与未保存保护。
2. 高频任务可完成：项目/会话/文件/沉浸全高分栏、窄屏切换、会话标题和工作上下文、真实项目看板关联。
3. 跨页面一致：共享选择器、主导航收放、BOT 栏目键盘、错误/空态/重试、布局返回焦点。
4. 逐项补剩余证据：本轮群官方端双向核对、真实断线/认证组合、外部 OAuth/共享账号修改、完整键盘/读屏/缩放。代码可用性与外部服务是否可授权分开判定。

BOT 创建/删除、完整分组管理、群解散/成员编辑、项目/看板 CRUD、全量 Desktop 命令语义、跨设备 project member 同步与独立 Desktop 包仍是明确缺口；新建群聊和重新生成标题已实现，不能再写成全部未提供。详见 [功能清单](../FEATURES.md) 和本轮问题登记，不能把历史范围说明当作用户撤销。
