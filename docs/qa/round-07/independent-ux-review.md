---
_id: 01MA13XNB61RZ70G
---
# 第 7 轮：对话体验范围与独立复核

本轮对应用户新增的真实问题：空白 assistant 气泡、思考与工具记录没有呈现、需要像官方 Desktop 一样展开收起，以及 `/` 命令弹出、参数提示、技能和 `@` 引用输入。当前验收目标是可真实使用的 Demo，不是声明复制 Desktop 全部交互。

角色依据沿用此前的 Reality Checker、Evidence Collector、Accessibility Auditor 与 UI Designer；具体来源和模型协议见 [模型与输入命令核对](model-and-composer-review.md)。本代理只查看代码、测试结果和主代理保存的截图/原始证据，**没有操作浏览器**。

## 本轮实现范围

| 区域 | 已实现的范围 | 明确边界 |
| --- | --- | --- |
| 消息呈现 | 独立 native transcript projection、Markdown、思考折叠、工具输入/结果折叠、空记录过滤、真实运行等待状态 | 使用原生展示投影；不从 opaque provider carrier 恢复隐藏分析。不是新增消息持久化。 |
| 历史读取 | 首屏最近 50 条、滚动/按钮加载更早记录、稳定 ID 与 profile 校验、加载期间保持已有记录 | 不是一次加载全部历史。工具调用与结果可跨页配对；实时流与分页组合另需验证。 |
| 输入辅助 | 原生 catalog/complete.slash；命令与技能入口；参数/用法提示；键盘选择；文件上下文 complete.path | 只展示已接入命令。未知/未支持命令不作为普通 prompt 发送。裸 `@BOT` 不声称完成协作路由。 |
| `/new` | 本地新草稿，保留筛选上下文 | 真正第一次发送才创建后端会话。 |
| `/model` | 原生已配置目录、搜索、会话级 mutation、原生确认、新草稿本次 override | 高级参数与全局配置不在本轮；生成中暂不允许切换；真实 provider 成功必须另有证据。 |
| 原生技能 | command.dispatch 展开后发送；界面显示调用原文；正确 owner/runtime；失败保稿 | 不是把 `/skill` 字符串直接交给模型。插件/quick command 的额外执行面未一并宣称支持。 |
| 隔离与恢复 | profile/runtime 隔离、异步迟到保护、连接身份变化取消后续提交、mutation 同请求重试 | 浏览器刷新后是否恢复本次临时模型选择未承诺；业务事实仍由原生后端保存。 |

## 已独立看过的真实证据

已通过 `view_image` 检查 [桌面对话截图](../evidence/round-07-chat-render-after.png)，并读取 [消息 DOM/请求证据](../evidence/round-07-chat-render-after.json) 与 [展开操作证据](../evidence/round-07-chat-disclosure.json)。

- 截图中的左侧筛选与会话清单仍存在，当前会话高亮；右侧真实消息可读，输入辅助在底部可达。
- 此实际会话 DOM 有 37 个可见气泡，**空气泡 0**，思考块 19、工具块 12，Markdown 粗体 9。截图与结构记录相符；这是当前样本结果，不推断所有历史都零问题。
- 当前思考和工具默认收起。主代理实际展开后，证据记录思考 1191 字符，工具区域 972 字符，包含“输入”和“结果”；本代理没有代称亲自点击。
- 首次原生消息请求只有 `limit=50&offset=0&order=latest&include_compacted=true&inline_images=false`；列表滚动坐标 top + client = height，初次停在最新位置。
- [历史上翻证据](../evidence/round-07-history-live.json)新增offset50请求，旧消息锚点位置差-0.21875px，无错误；此指定会话上翻保持阅读位置通过，不泛化到所有实时并发场景。
- 已独立 `view_image` 检查[真实工具截图](../evidence/round-07-live-tool-final.png)并读取[完成记录](../evidence/round-07-live-tool-final.json)：专用QA会话terminal执行printf，marker与exit_code=0/error=null对应，输入、结果、“已完成”和最终回答均可见；这不是原生技能执行证据。
- [输入辅助证据](../evidence/round-07-composer-live.json)记录 `/new` 同profile新草稿路由及带反引号的含空格 `@file:` 引用插入；没有文件正文展开到模型的证明。
- [模型目录](../evidence/round-07-model-catalog.json)为188项；主代理同模型native mutation后[结果记录](../evidence/round-07-model-mutation.json)无错误、dialog关闭并有成功提示。此结果不等于跨模型/跨服务商切换或费用确认通过。
- [技能即时记录](../evidence/round-07-skill-live.json)确认临时QA技能得到预期ACK；刷新曾暴露展开体，随后直接复用官方 `skillInvocationText` 修复。[修后刷新](../evidence/round-07-skill-refresh-after.json)确认history-22821只显示22字符短命令、expandedBody=false、ACK=true、空泡0且无错误；刷新投影已实测通过。[临时技能](../evidence/round-07-skill-cleanup.json)已按SHA核对删除。即时observer states使用错误CSS/stop标签，仍不据此判断流式过程。
- 已独立审 [390px聊天图](../evidence/round-07-chat-mobile.png)、[原菜单图](../evidence/round-07-composer-mobile.png)并核对[布局/键盘记录](../evidence/round-07-mobile.json)：viewport/document/body均390、无横向溢出/空泡/错误；ArrowDown+Enter插入第二项并关闭菜单。原图的透明底色与长说明确有可读性问题，现已独立审[最终菜单图](../evidence/round-07-composer-mobile-final.png)并核对[最终结构](../evidence/round-07-mobile-final.json)：背景为rgb(255,255,255)，说明限制两行，390px无溢出，修后可读性通过。
- 未观察到截图中字体/正文溢出或明显遮挡；不能据单张桌面截图判定窄屏菜单、完整键盘路线或读屏通过。

P3 文案问题已修复：思考块提示已从固定“展开查看”改为“展开 / 收起”，已在新的真实工具截图核对。手动命令搜索框的候选aria关联及键盘选项可见滚动也已静态确认接入；仍不代称读屏实测。

## 证据状态矩阵

| 用例 | 自动/实现证据 | 真实浏览器状态 |
| --- | --- | --- |
| R7-CHAT-01 空气泡与展示投影 | renderer/projection 定向测试由实现者维护；本代理已读实现 | 当前真实会话通过，截图+JSON已独立核对 |
| R7-CHAT-02 思考与工具展开收起 | 原生 details/summary，输入结果独立区域 | 展开动作通过；JSON已核对。移动端/读屏 pending |
| R7-CHAT-03 真实新工具完成状态 | renderer和原生回执投影 | QA terminal printf完成，marker/输入/结果/完成状态通过；已独立审图 |
| R7-HIST-01 最新页首屏 | native latest50参数与稳定 ID 校验 | 首屏请求与底部位置通过 |
| R7-HIST-02 更早页、保持阅读位置 | controller/ChatView 对应实现与回归由主工程维护 | 指定会话offset50已加载，旧锚点差-0.21875px，通过；实时并发组合未验 |
| R7-CMD-01 `/new` 与筛选上下文 | App 集成测试通过 | 同default/profile的新草稿路由通过；其他query组合由AUTO覆盖 |
| R7-CMD-02 slash 搜索、键盘、用法 | composer 单测由实现者维护；独立只读复核完成 | 当前菜单显示原生候选/用法，ArrowDown+Enter插入通过；完整键盘组合不推定 |
| R7-SKILL-01 runtime 展开、显示调用原文 | App集成及新增刷新投影回归通过 | 技能最终ACK通过；刷新缺陷复用官方helper修复，修后22字符短命令/无展开体/无空泡/错误已确认。临时技能已清理；不据无效observer states判断流式 |
| R7-SKILL-02 首次失败与重连取消 | 独立测试曾复现错误丢失，修后 App 25 项组通过 | 实际网络失败注入未做 |
| R7-MODEL-01 原生目录及本次选择 | 模型 15 项 + App new override 测试通过；current别名回归通过 | 188模型目录读取与呈现通过；真实模型高级边界另列 |
| R7-MODEL-02 原生切换/确认 | canonical 协议、token与同请求重试回归通过 | 同模型mutation通过；跨模型/费用确认/跨provider变更 pending |
| R7-REF-01 原生文件引用 | source/cwd/profile 协议复核完成 | 含空格路径正确引用插入通过；文件正文实际展开 pending |
| R7-ACCESS-01 输入辅助可访问性 | 标签、Esc、模型焦点回归；手动搜索 active descendant/可见滚动已接入 | 390px无溢出、ArrowDown+Enter插入通过；菜单白底/两行说明修后独立审图通过。完整键盘/读屏pending |

此矩阵按证据逐项更新，没有把 pending 批量改成 PASS。第 6 轮 Cron 会话排除和只读运行记录仍保留在第 6 轮。最终冻结版本[全量JSON](../evidence/round-07-vitest.json)已独立核对：43文件/432断言全部passed、0失败/pending/todo；[TypeScript与构建](../evidence/round-07-build.log)通过，JS为636.78KB、gzip191.33KB，大bundle仅优化提醒。[源码清单](../evidence/round-07-source-manifest.json)120项已独立重算SHA一致，摘要 `aa35f14d144a321dc664853f0bf6903219abaf370d50dffac3d6987382ac6d54`。菜单与技能刷新缺陷已修复并实测，其他未验边界见[浏览器总报告](browser-verification.md)；不宣称正式发布或完整辅助技术通过。
