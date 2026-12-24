---
_id: 01MA13XNPXCCRY6H
---
# 目录对话 API 与显式发现 hook

日期：2026-11-18。此记录仅覆盖 quality_audit 所有的 API、hook 与定向测试；App/UI 接线及最终全量、构建、浏览器由根 Agent 统一验收。

## 实现

- [domain-api.ts](../../../../src/services/gateway/domain-api.ts)：新增 `listDirectorySessionsPage(profile, root, offset, signal)`，原生 cwd_prefix 分页，无 RPC/runtime 读取回退。校验 profile + 非空 stored ID、总数、响应分页参数、存储状态及被映射字段。保留原生 cwd、project 线索、归档/pin 等字段；这不授予项目归属。空根/纯分隔符根显式拒绝。
- [useProjectDirectoryConversations.ts](../../../../src/app/hooks/useProjectDirectoryConversations.ts)：仅 start 后开始，单 scope 最多 3 个请求并行。每个 BOT/根分别保 cursor、失败页与已读行；loadMore 只读各自下一页，retry 只重试失败页。refresh 成功的查询重建第一页及 cursor；失败的查询保旧值。没有自动轮询或窗口 focus 读取，没有累加跨根总数。
- scope 由 API 实例、认证 identity、projectKey、去重排序后的 profiles/roots 定义。变化即新 scope，不自动 start；A→B→A 不接受旧回执。禁用/断线取消已运行和排队请求，同 scope 已读行保留，中断查询可显式 retry。旧 finally 不能恢复旧队列。
- `updateTitle(profile,id,title)` 防请求启动前后产生的迟到旧标题覆盖已确认改名；之后新启动的真实读取仍可更新标题。`removeSessions(profile,ids)` 对原生已确认删除建立当前 scope 内临时墓碑，挡住旧页与刷新复活，不影响其他 profile 的同 ID，不持久化。

## 验证与原失败

1. [首轮日志](directory-first.log) / [首轮 JSON](directory-first.json)：目录 API 的 18 项失败原因是旧代码没有该方法；hook 文件不存在导致其测试文件导入失败、未执行。不能把它描述为 hook 的 11 项行为均已在旧实现上复现。
2. [最终定向日志](directory-targeted.log) / [JSON](directory-targeted.json)：3 文件 71/71 通过，其中新 API 20、hook 12、现有 domain-api 39。覆盖显式启动、并发上限、重叠根/同 ID 不同 BOT、独立分页/失败页重试、刷新保旧值、scope 集合变化/A→B→A/认证变化、断线与禁用取消、改名与删除迟到保护，以及身份/存储/HTTP/分页畸形响应。
3. [类型检查](directory-typecheck.log)：`npm run typecheck` exit 0。

测试文件：[API 行为](../../../../tests/directory-session-api.test.ts)、[发现流程](../../../../tests/project-directory-conversations.test.tsx)。测试使用隔离替身；本阶段没有真实发送、创建会话、文件写盘、浏览器或全量测试。原生契约与限制见 [契约记录](context-native-contract.md)。
