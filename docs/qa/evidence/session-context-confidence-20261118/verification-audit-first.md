---
_id: 01MA13XNKHTB0ZYA
---
# 首次冻结产物核验：历史记录

本记录对应 `index-BNDwFUUi.js`，不是本轮最终结论。[首次审计数据](verification-audit-first.json)保留原时间与完整 SHA。

核验当时 219 个源码/测试/配置文件全部匹配冻结清单，相对上一轮为 10 个修改、3 个新增、0 个删除；**82 个测试文件、1075 个逐项断言全部通过**。类型检查日志无诊断，构建完成并保留既有大包警告。5181 的 HTML 449 B、JS 830508 B、CSS 151032 B 与对应 dist 逐字节一致。

随后独立静态审查发现 App 的 `runtime.loading` 使用 `!ready` 派生表达式，而不是 `thread.loading` 原始字段。同 runtime 强制刷新可能保留 ready=true 同时 loading=true，因此派生器会误把正在重核的缓存 runtime 作为已就绪证据。根 Agent 已采纳直接透传 `thread.loading` 的一行修正，并将重新冻结源码、完成最终检查与构建。此时尚未开始本轮浏览器验收，没有混版实测。

原始快照、full/typecheck/build 日志由根 Agent 另保留 first 版本。最终核验必须等待新执行链完成，不能用本记录替代。
