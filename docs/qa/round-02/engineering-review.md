---
_id: 01MA13XNCVGKKHES
---
# 第 2 轮工程与原生协议审核

沿用第1轮 Code Reviewer、Software Architect、API Tester 方法。本轮只审查新增审批/澄清、会话回执与恢复并发，并补主流程发现的项目窗口和连接票据错误分类。未操作真实用户消息、文件、审批或登录凭据。

## 基线与本轮验证

- 修复前：`pending-requests.test.ts` 的7项新增测试、`conversations.test.ts` 的13项测试，共20项通过。
- 修复后：`npm test -- tests/pending-requests.test.ts tests/conversations.test.ts tests/PendingRequestsPanel.test.tsx tests/domain-api.test.ts tests/gateway-client.test.ts`，5个文件70项全部通过。
- 修复后：`npm run typecheck` 通过。
- 以上是隔离fixture驱动的实际controller/组件/adapter测试，并非登录后端到端体验。没有把通过契约测试表述为真实多端同步已经验收。

## 确认问题与修复

### R2-ENG-01 / P1：重复hydrate会重新开启正在提交的审批

- 触发：用户点击允许，`approval.respond`尚未完成；另一个resume或重复事件携带相同prompt。
- 审核时：`canonical()`无条件构造`sending:false`覆盖同key记录。用户可再次点击；旧请求失败也可能覆盖新的generation卡片。
- 修复：`usePendingRequests.ts:62`对同代次prompt幂等；旧代次不替换新代次；异步成功/失败只更新自己持有的sending记录。未知owner卡片在提交中获得owner时保留身份和禁用状态。
- 验证：重复snapshot+event期间仍只发一次RPC；旧请求失败不修改更新代次；未知owner归属补全期间不重复提交。

### R2-ENG-02 / P1：snapshot与settled/request事件竞争导致复活或丢失待审批项

- 触发A：原生settled事件先到，resume返回的旧snapshot后到；触发B：snapshot已经捕获，后续live request先于响应到达。
- 审核时：settled只在已有卡片时记录；hydrate空列表会清除live request。A会复活已经解决的审批，B会丢掉仍等待用户的审批。
- 原生证据：`gateway/session_pending_controls.py:53`的snapshot和respond会发布`kind.settled`，消息含prompt ID和generation；它们与请求响应存在正常到达竞争。
- 修复：`usePendingRequests.ts:107`即使无卡片也记带owner/session/prompt/generation的settlement；hydrate不会用更早snapshot的缺席删掉live事件。
- 验证：settled先于snapshot、未知owner先settled后绑定、live request先于空snapshot均覆盖。

### R2-ENG-03 / P1：无profile的settled会清除两个不同profile的同ID审批

- 审核时：匹配条件`!event.profile || !item.profile || event.profile === item.profile`将无归属事件视为匹配全部owner；也未比对generation。
- 修复：`usePendingRequests.ts:109`只有唯一owner时才补归属；已知两个owner的模糊事件不清除双方；settled必须匹配代次。同一请求的回答仍携带精确profile/session/prompt/generation。
- 原生证据：`gateway/session_pending_controls.py`以generation约束prompt；`gateway/session_events.py:17`也明确隔离相同persisted ID的跨profile事件回放。
- 验证：两个profile同session/prompt ID，模糊settled不清任一；明确profile仅清自身；旧代次settled不清新代次。

### R2-ENG-04 / P1：澄清多选被编码成一个含换行的答案

- 审核时：多选使用`join('\n')`编码；重连带回的已锁定答案也可以编辑，且更新不会进入现有组件state。
- 原生证据：`apps/desktop/src/store/clarify.ts:211`、`:285`使用JSON数组字符串；`tools/clarify_tool.py:36`只把有效JSON列表拆成多选，否则当作一个字符串答案。`contracts/server_requests.py:45`说明replay的`answers`是服务端已经接受的锁定值。
- 修复：`PendingRequestsPanel.tsx:6`解析/编码原生JSON多选，保留自定义文字中的换行；重连答案合并并只读，未提交草稿保留；全取消选择后提交禁用。
- 验证：两个选择+自定义文字的精确wire值、清空选择、从另一个原生客户端恢复锁定答案而保留本地未提交文字。

### R2-ENG-05 / P1：旧submit回执在force resume后覆盖新一轮状态

- 触发：submit仍未返回，强制resume已得到新execution；旧terminal或失败随后到达。
- 审核时：ensure不增加controller版本；旧回执可把新一轮running设false，失败可回滚到旧历史。新generation的session.info也未使旧回执失效。
- 修复：`useConversations.ts:134`开始新snapshot即使旧回执和history失效；`:242`回执必须符合版本及generation；`:291`新的执行状态stamp也更新版本。
- 验证：旧terminal不停止新resume的generation；旧失败不清新历史；旧terminal不覆盖新session.info；同时保留queued→start的正常状态变化。

### R2-ENG-06 / P2：原生voice-stopped成功被误报为失败并要求重发

- 原生证据：`tui_gateway/methods_prompt.py:760`明确voice stop没有入队；官方`submit-voice-stopped.test.tsx:34`要求无错误、无重试身份、无假消息。
- 修复：`useConversations.ts:244`作为成功停止，移除未入队的乐观消息，不抛失败、不诱导重发。
- 验证：send成功resolve，running/queued为false，消息和错误为空。

### R2-ENG-07 / P1：unknown admission永久停在回复中

- 原生证据：官方`use-prompt-actions/submit.ts:1258`说明unknown已被接收，但不会运行或再发terminal事件，必须显式处理结果不明的记录，不能重放。
- 修复：`useConversations.ts:249`结束本地等待、保留已接受用户消息并显示结果不明；resume带回unknown也显示提示；没有自动重发。
- 验证：unknown回执不会留下永久spinner或空白assistant；恢复unknown不调用submit。
- 剩余边界：Lite尚无原生`prompt.resolve_unknown`的Discard控制，提示到官方客户端核实/处理。此项不冒充完整原生恢复工作流。

### R2-ENG-08 / P1：项目会话候选窗口只有40条

- 此项由主流程指出，工程侧复核并改适配层。
- 原生证据：`tui_gateway/methods_config.py:164`默认`session_limit=5000`。参数限制的是整个profile候选集，40不是单纯当前项目展示40条。
- 修复：`domain-api.ts:482`默认5000；主流程可依全量profile会话数传更大值，列表完全使用原生lanes归属。
- 验证：契约测试断言默认请求5000及正确owner/project参数。App调用与项目展示由主流程另验收。

### R2-ENG-09 / P1：票据服务故障被归类为未登录

- 此项由主流程指出，工程侧补实现与测试。
- 审核时：connect把fetch失败、503、无效JSON等全部捕获，最终抛“未登录”，可能触发App登出分支。
- 修复：`client.ts:61`只有401/403返回`HermesAuthError`及status；429/503/网络/无效票据保留为连接错误。消息不回显响应body、票据或网络异常原文。
- 验证：10项连接测试覆盖401/403、404/429/503、网络失败、无效票据、正常原生WebSocket构造；不建立真实socket。

## 尚需端到端确认的边界

- `ServerRequest.respond()`是原生channel提供的void传输写入，不能宣称本地调用即获得后端业务确认；真实断网/reconnect/open_requests恢复仍需浏览器验收。
- 不自动批准、不把请求或会话持久化到独立存储。相同ID而缺少profile的模糊事件保守拒绝跨owner归并；真实多profile的event路由应继续验证。
- snapshot缺少暴露给本controller的序列水位，因此live prompt的移除依原生settled/reset；如果后端未发撤销或回放缺口，重新连接会清理并从原生快照恢复。未实现本地伪造过期或定时自动回答。
- 本轮没有实际触发真实工具审批、真实多选clarify、真实profile并发流式、后端断网恢复或官方双端同步；这些应出现在主测试报告的未完成项，不能以70项fixture测试替代。
