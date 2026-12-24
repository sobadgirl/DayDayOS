---
_id: 01MA13XNZ23M9P48
---
# 在项目中选择 BOT 讨论，再从项目找回：2026-11-18

状态：**已按分层证据限定交付，DF-04核心旅程关闭；DF-05、DF-06、CW-01B开放。** 在专用原生QA项目中，选assistant并保固定目录和原稿，明确首发获得真实回复；换聊、离开刷新后，从原项目主动查找重新发现同一profile/stored ID，读回消息并续稿。追踪 **FEATURE:PROJECT-07 → R-PRJ-04 → J07**，需求来源U16；[五层方案](../../proposals/project-bot-continuation.md)保留基线与取舍。没有真人研究或任务效率数据。

普通与沉浸复用标题入口，区分“项目对话”和“其他BOT在项目目录的对话”。后者仅明确查找后读取其他可读取BOT×原生root分页，最多3并发；候选是原生cwd字符串范围的只读发现，不是新项目绑定。owner/member/授权、已有会话profile、发送/引用/文件root及全局最近八条归组保持。短窗口常态优先读当前讨论、核对BOT/地点并输入，需要找回时才展开目录查询。

## 分层结果

| 层级 | 已确认范围 | 证据与限制 |
| --- | --- | --- |
| STATIC / CONTRACT | cwd_prefix分页/过滤/pin/total、纯根限制、项目关联与目录发现分离 | [原生契约](../evidence/project-bot-continuation-20261118/context-native-contract.md)、[目录实现](../evidence/project-bot-continuation-20261118/directory-implementation.md)；不是realpath/git/授权判断 |
| AUTO 定向 | 多根分页、局部失败/迟到/取消、身份去重、草稿迁移冲突、两布局及导航焦点 | 目录3文件71/71，草稿2文件22/22；首批App57/57、UI5文件68/68、沉浸拒绝ChatView13/13；最终[焦点组合](../evidence/project-bot-continuation-20261118/focus-implementation.md)4文件116/116含App59/ChatView19。集合重叠，不相加为覆盖率 |
| AUTO 全量 / 构建 | 最终源86测试文件1138/1138测试项、typecheck/build通过 | [全量](../evidence/project-bot-continuation-20261118/full-focus-final.json)、[类型](../evidence/project-bot-continuation-20261118/focus-typecheck.log)、[构建](../evidence/project-bot-continuation-20261118/build-focus-final.log)；保留既有大包警告 |
| 版本 / 预览 | 226源SHA一致；相对上一轮7修改/7新增/0删除，5181与dist逐字节一致 | [最终独立核验](../evidence/project-bot-continuation-20261118/verification-focus-final.md)、[浏览器后无漂移](../evidence/project-bot-continuation-20261118/source-after-browser.json)；无Git提交 |
| LIVE | 唯一一次QA首发，两条原生消息；目录查询发现同assistant ID，最终版重新恢复该记录 | [首发回读](../evidence/project-bot-continuation-20261118/first-send-live-receipt.json)、[目录响应](../evidence/project-bot-continuation-20261118/native-directory-live.json)、[删除前两消息](../evidence/project-bot-continuation-20261118/new-qa-messages-before-delete.json)；未为截图重复发送 |
| BROWSER / 局部AT | 普通/沉浸选择、保稿、真实再发现、指定焦点交接、关闭按钮恢复及短窗口任务 | [最终浏览器记录](../evidence/project-bot-continuation-20261118/browser-final.md)；DF-06 Escape未关闭，非完整AT |
| 真人成效 | 尚未开展研究 | 不将测试数、正文高度或少量QA样例当效率提升数据 |

## J07完整任务与边界

| 场景 | 实际结果 | 尚未外推的范围 |
| --- | --- | --- |
| J07.1 选接收者 | 普通1280×800新稿明确选BOT，目录/项目保留，焦点回新的同类[选择入口](../evidence/project-bot-continuation-20261118/final-bot-focus-1280.json)；已有聊不提供换profile | 不自动聚焦textarea，不称所有导航/模式切换焦点均已交接 |
| J07.2 保输入与冲突 | 空目标迁稿；沉浸1024×640目标有稿时[取消](../evidence/project-bot-continuation-20261118/final-conflict-cancel.json)保assistant当前稿、[接受](../evidence/project-bot-continuation-20261118/final-conflict-restore.json)恢复default已有稿并回BOT入口。导航拒绝/迟到/登录隔离另有AUTO | 草稿仅当前页面内存，不承诺刷新永久保存；不能从该样例推定全部取消/认证分支LIVE |
| J07.3 原生首发 | 专用default项目材料根`/private/tmp/hermes-lite-round08-qa`，assistant明确发送一次，原生user 88/assistant 89回读，实际cwd/profile一致 | create仍为profile+cwd，不传project ID，不宣称跨owner原生绑定/授权 |
| J07.4 离开再找回 | 首批换到owner聊后离开刷新，[查找前](../evidence/project-bot-continuation-20261118/return-project-before-search.json)原项目URL无chatSession且无assistant项；主动查找后发现同原生ID。最终版再次[无当前项进入](../evidence/project-bot-continuation-20261118/final-before-discovery.json)，[选择恢复](../evidence/project-bot-continuation-20261118/final-history-focus-1280.json)后读回两消息并续稿 | 不是当前项补入、最近八条或原深链证明发现；本轮继续仅输入未发送稿，不做不必要第二次模型调用 |
| J07.5 来源/分页/失败 | 真实一页少量候选区分来源；其他BOT查询只读、明确启动。AUTO覆盖第二页、pin含归档回填、重叠根/同ID跨profile、失败重试、路径边界与纯根不可查 | 多根total不合算唯一数，不把搜索已加载当完整检索；复杂分页/失败主要AUTO，不冒充本轮LIVE遍历 |
| J07.6 短窗口继续 | 最终[普通1024×640](../evidence/project-bot-continuation-20261118/11-final-work-1024x640.png)、[沉浸1024×640](../evidence/project-bot-continuation-20261118/12-final-immersive-1024x640.png)同屏读材料/请求/回复并保续稿；[390聊天](../evidence/project-bot-continuation-20261118/14-final-chat-390.png)保身份、正文与输入。按需查找不留下常驻列表 | 本轮无1440×900、物理Mac、系统缩放、软键盘或读屏；首批1024实际为768高，不能混作640；少量候选不证明全部密度组合 |

[独立产品复核](../evidence/project-bot-continuation-20261118/product-browser-review.md)实际查看10张图并核JSON，支持主任务信息优先和限定小窗口路径；复核者未亲历LIVE/AT。最终普通及390[关闭按钮](../evidence/project-bot-continuation-20261118/final-close-390.json)移除查找层、回标题入口并保同稿；390跨profile历史选择分别回[owner标题](../evidence/project-bot-continuation-20261118/final-immersive-owner-focus-390.json)和[assistant标题](../evidence/project-bot-continuation-20261118/final-immersive-assistant-focus-390.json)。这些结果不等于Escape通过。

## 开放问题与不变边界

- **DF-06：项目对话查找Escape关闭未取得通过。** [最终普通记录](../evidence/project-bot-continuation-20261118/final-escape-normal.json)明确`closed:false`、弹层仍在、焦点BODY；事件交付与产品根因未确定。AUTO可关闭不能覆盖BROWSER，关闭按钮可用也不冒充Escape成功。
- **DF-05：上下文重试状态切换后的焦点**仍开放；本轮只修明确BOT/历史选择后回同类入口，不推广所有导航、模式进入或重试。
- **CW-01B：原问题与发送时材料的可靠语义分层**仍开放，未按文本标记猜附件或自动总结。
- 目录发现只按原生保存cwd匹配。默认请求排除cron/归档，原生pin回填归档项保真实标识；纯文件系统根不可查而非假空。读取授权以原生响应为准，不以member关系授予能力；不新增持久化业务绑定。

## 版本、失败与修复沿革

最终[226源清单](../evidence/project-bot-continuation-20261118/source-focus-final.json)及[机器审计](../evidence/project-bot-continuation-20261118/verification-focus-final.json)定位当前代码。预览HTML449字节，JS `index-DzTzEsH3.js`848758字节、CSS `index-Cdqh7oIH.css`154367字节；浏览器后源无漂移。首批1130项、CitDHqiY及其[独立审计](../evidence/project-bot-continuation-20261118/verification-audit.md)保留为历史。

目录API最初18项因方法不存在失败，hook缺文件未执行；picker最初导入缺组件，不称业务断言失败。App首轮56/57唯一失败要求“其他BOT点新建强制回owner”，与本轮保当前接收者设计冲突；更新旧断言并保owner/原稿/既有聊身份检查，是行为变更校准，不是夹具时序或生产bug。[App记录](../evidence/project-bot-continuation-20261118/app-integration.md)与[UI记录](../evidence/project-bot-continuation-20261118/picker-implementation.md)保留阶段证据。

只读审查发现沉浸包装器丢失拒绝回执，修正并新增取消回归。首批BROWSER又发现选BOT/历史后旧控件卸载导致焦点BODY；[焦点修复](../evidence/project-bot-continuation-20261118/focus-implementation.md)保留RED/GREEN，最终仅在接受的目标route、原控件已卸载且无更新外部焦点时交接。首次最终复验仅改hash仍加载旧CitDHqiY，等待新行为超时；真正reload确认DzTzEsH3后才取得最终结果，详见[浏览器沿革](../evidence/project-bot-continuation-20261118/browser-final.md)，不混版或覆盖旧观察。

## 数据交接与三类交付

本轮创建专用原生QA项目和一个assistant会话，确有写入；唯一首发产生两条消息。随后只在该会话UI确认删除，目录查询total0、旧default QA六条ID不变，[回读](../evidence/project-bot-continuation-20261118/native-session-cleanup.json)保留；原生只读核验新session/messages行均0、三份QA文件bytes/SHA均不变，见[最终数据核验](../evidence/project-bot-continuation-20261118/native-session-and-files-final.json)。未在用户业务项目发送或保存文件。

临时项目经原生ID/完整字段/目录/无board与原列表守卫核对后删除，整个default项目列表及active ID恢复基线，见[项目清理](../evidence/project-bot-continuation-20261118/native-project-cleanup.json)。不删除材料目录/旧QA会话，不宣称守卫为原子事务。未发送草稿已清空，最后[浏览器清单](../evidence/project-bot-continuation-20261118/browser-cleanup-final.json)无临时项目或输入稿，space16执行`finish({keep:[]})`完成；没有清用户全站存储或认证。

1. **可运行代码**：原生API、草稿与普通/沉浸入口已接线，最终工程和限定真实旅程完成；启动/依赖见[应用README](../../../README.md)、[架构](../../ARCHITECTURE.md)。preview不代表生产部署。
2. **完整项目文档**：[文档索引](../../README.md)串联背景、设计、功能、使用、需求、测试与本报告；DF-04限定关闭，DF-05/06/CW-01B和未验条件清楚保留。历史报告和失败不改写。
3. **分层工具文档**：[工具入口](../../../../tools/README.md)、[契约与开发](../../../../tools/guides/development-and-contracts.md)、[浏览器验收](../../../../tools/guides/browser-verification.md)、[维护与证据](../../../../tools/guides/maintenance-and-evidence.md)提供实际工作方法和限制。[相对链接检查](../evidence/project-bot-continuation-20261118/docs-links.json)覆盖选定66份文档，本地目标零缺失；外部链接和文内锚点未检查。
