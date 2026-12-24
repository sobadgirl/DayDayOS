---
_id: 01MA13XNB35TFR2R
---
# 第 7 轮真实浏览器验收

使用 ego-browser skill、Ego Lite 0.6.3.14，同一个 TaskSpace 2。真实 Hermes 后端为本机 9120；开发入口 5180，稳定生产构建预览 5181。复用已有登录态，未把登录态存在算成登录/退出流程验收。最终 **43 文件 / 432 项自动化、TypeScript、生产构建通过**；120 个源码文件摘要为 `aa35f14d144a321dc664853f0bf6903219abaf370d50dffac3d6987382ac6d54`。完整信息见 [执行结果](../RESULTS.md) 和 [源码清单](../evidence/round-07-source-manifest.json)。

## 历史展示和按需加载

对用户截图中的原生会话做只读复现。修前 40 个气泡中有 13 个空助手气泡；修后当前页 37 个气泡、空泡 0、思考块 19、工具块 12，Markdown 已渲染。公开思考、工具参数与结果可分别展开和折叠，折叠正文展开后才解析。见 [修前](../evidence/round-07-chat-render-before.json)、[修后](../evidence/round-07-chat-render-after.json)、[截图](../evidence/round-07-chat-render-after.png)和[展开记录](../evidence/round-07-chat-disclosure.json)。

初始只请求原生 `limit=50&offset=0&order=latest`，页面直接停在最新位置。向上到顶才请求 `offset=50`。在本样本中，插入更早记录后原阅读锚点偏移为 **-0.21875px**，没有重复初始请求或页面错误，见 [稳定构建实测](../evidence/round-07-history-live.json)。原生页内保持正常时间线顺序，前端没有反转消息内容或按数据库 ID 重排压缩后的历史。

这证明最新页首屏、上翻分页和该样本滚动保持；不等于对任意长度消息做了性能基准，也没有实现列表虚拟化。群聊继续使用原生 `groups.log` 的既有读取机制，本轮共享显示组件，没有更改群聊日志协议。

## 输入、原生调用和模型

- `/new` 从旧会话进入新会话路由；`@` 列出真实工作目录候选，带空格的文件名插入为 ``@file:`验证 文档.md` ``。本步骤只验证候选与引用文本，未发送该用户文件内容。见 [输入实测](../evidence/round-07-composer-live.json)。
- `/model` 读取 188 个原生配置模型。新建 QA 会话使用 `workbuddy/deepseek-v4.1-flash` / `magpie-local`，真实回复成功。已有会话执行同模型 `session.mutate` 成功，见 [回执](../evidence/round-07-model-mutation.json)。这不代表跨模型或费用确认流程已做 LIVE；这些边界有自动化回归。原生 `custom:magpie-local` 与目录 slug 的别名正确匹配，[当前使用标记](../evidence/round-07-model-current-alias.json)已实测。
- 专用 QA 会话实际调用一次 `terminal`，仅执行 `printf 'HERMES-LITE-R7-TOOL-OK'`，工具结果和最终回复通过当前 UI 显示。见 [最终回执](../evidence/round-07-live-tool-final.json)和[截图](../evidence/round-07-live-tool-final.png)。早期 `live-tool-complete` 在 React 延迟挂载正文前抓取，最终回执覆盖其 marker=false，不作为失败遗留。
- 原生技能菜单展示真实目录，创建的临时无副作用技能 `/hermes-lite-round7-qa` 经 UI 和 native `command.dispatch` 真正发送，返回 `HERMES-LITE-R7-SKILL-OK`。[即时回执](../evidence/round-07-skill-live.json)证明执行和即时短命令显示；其中 observer 使用了错误 CSS/按钮标签，不用于判断流式中间状态。
- 刷新发现技能历史露出展开正文，已保存 [缺陷记录](../evidence/round-07-skill-refresh-before.json)。现已直接复用 Desktop hydration 使用的 `@hermes/shared.skillInvocationText`。最终构建重新打开同一会话，历史行从 814 字符变为 22 字符的 `/hermes-lite-round7-qa`，展开体不再显示、ACK 保留、无空气泡或错误，见 [修后刷新](../evidence/round-07-skill-refresh-after.json)。没有修改提交协议或新增持久化字段。

临时技能按原始 SHA-256 校验后只删除本次创建的文件和空目录，见 [清理记录](../evidence/round-07-skill-cleanup.json)。刷新目录确认该技能已经消失、原有 10 项技能仍在，见 [原生目录复核](../evidence/round-07-skill-catalog-cleaned.json)。保留正常原生 QA 会话及使用记录，未修改既有真实任务、连接凭据或 BOT 默认模型。

## 窄屏和范围

390×844 下 document/body/viewport 均宽 390px，没有横向溢出或空气泡；输入区、命令候选和工具折叠可达。方向键加 Enter 能插入候选并关闭菜单，见 [结构/键盘记录](../evidence/round-07-mobile.json)、[聊天图](../evidence/round-07-chat-mobile.png)与[原菜单图](../evidence/round-07-composer-mobile.png)。审图发现菜单背景过透明、技能描述过长，最终视觉补丁采用实色背景和两行可见说明，完整文本仍保留给辅助技术。[最终结构记录](../evidence/round-07-mobile-final.json)和[修后截图](../evidence/round-07-composer-mobile-final.png)确认纯白背景、两行限制及 390px 无溢出；截图已人工查看。

本轮支持首页/单会话/项目聊天的 `/new`、`/model`、`/stop`、`/help`、原生技能与上下文文件引用。复杂模型 flags/reset、裸 `@BOT` 调度、群聊套用单会话命令仍未支持；未把目录读取等同于每种上下文引用端到端执行。没有宣称完整读屏、全部断点或所有外部服务验收。

定时任务仍按 [第 6 轮实机记录](../RESULTS.md)从普通会话清单排除，并在 BOT 定时任务中查看只读运行详情。本轮不是 BOT 创建或分组管理的交付；它们仍是功能清单中的明确剩余项。

收尾已将保留页面切回开发入口 5180 中用户截图对应的原生会话，确认空气泡 0、19 个思考块、12 个工具块、无页面错误；随后 `finish({keep:['p1']})` 归还 TaskSpace，未关闭用户其他浏览器页面。
