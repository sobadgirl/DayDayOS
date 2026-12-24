---
_id: 01MA13XNCAXHQRE5
---
# 第 5 轮：原生会话列表渐进加载

日期：2026-11-16。起因由主代理在真实浏览器发现：一个 BOT 有 11,884 条会话，原先启动及每 10 秒刷新调用完整分页列表，首屏等待约 40 秒以上。本角色没有自行测量该时长；本次实现针对已确认的调用路径，实际速度改善由主代理重新构建后测量。

## 实现范围

- `HermesDomainApi.listSessionPage(profile, offset = 0, signal?)` 每次只请求一页原生 `/api/sessions`，limit 为 100，返回 `{ sessions, total?, nextOffset?, notice? }`。原生置顶记录在 LIMIT/OFFSET 之后追加，因此页内按 id 去重，但游标始终按 100 推进。
- 原有 `listSessions` 完整分页语义保持不变；已有全量分页与兼容上限测试继续运行。没有修改本轮主代理的 `createSession` 唯一 request_id 或 `submit` 唯一 submission_id 修复。
- 仅首页 404/405 才读取原生 stored 兼容接口；达到 200 条时返回可用记录并明确容量提示，不伪造总数或“全部加载”。后续页缺接口报错，不重放兼容首页。401/403/500 保留错误。
- 新 `useSessionIndex` 以 profile 分开记录已加载页；各 BOT 第一页独立发布，不等最慢 BOT。只在明确加载更多时读取下一页；轮询和窗口重新聚焦仅刷新最近一页，合并已有历史。
- 每 profile 同时最多一个请求；失败保留已加载行和游标。AbortController 加 epoch/identityKey 验证，防止退出、后端/身份变化、profile 移除或迟到响应污染现有列表。数据只在组件内存中，不建立新的持久化真源。
- SessionsView 的可选 pagination 显示“已加载 x / y”；总数未知时只说已加载。搜索限定已加载记录，兼容上限、读取失败、继续加载各有明确反馈。群聊列表不使用单聊分页提示。

## App 接口

```ts
useSessionIndex(api, {
  profiles: string[],
  enabled: boolean,
  identityKey?: string | number,
  pollIntervalMs?: number, // 0 disables polling and focus refresh
  pollProfiles?: string[],
})
// -> sessionsByProfile, statesByProfile, refresh(profile?), loadMore(profile?), reset()
```

`statesByProfile` 包含 loaded/loading/refreshing/loadingMore、total/nextOffset/notice/error。App 由主代理接线；当前筛选下只有所有 BOT 的 total 已知时才合计总数。任一 nextOffset 存在才展示“加载更多”；页面不必等待所有 BOT 的首屏完成才进入可操作状态。登录 epoch/连接身份应传入 identityKey，登出清理调用 reset 并关闭 enabled。

## 本角色执行的验证

```text
npm test -- tests/session-pagination.test.ts tests/useSessionIndex.test.tsx tests/SessionsView.test.tsx tests/domain-api.test.ts
4 files / 56 tests passed

npm run typecheck
passed
```

新增重点：大列表只读一页；置顶去重与固定游标；兼容容量显式提示；HTTP 错误不退化为空列表；HTTP 取消及迟到实时状态；各 BOT 独立显示；按需下一页；轮询只刷新第一页；并发去重；同名 BOT 换登录身份；相同 session id 跨 profile；移除 profile 后迟到结果；失败保留历史与游标；搜索/计数文案；群聊不混入单聊分页。

这些是 AUTO 证据。主代理另报告 App/生命周期/路由接线定向 71 项通过，统一全量日志由主代理归档。本角色未把组件运行时间当真实首屏性能，也未操作浏览器。

## 后续真实验收与边界

后续已取得并独立读取[真实分页记录](../evidence/round-05-session-pagination.json)：16个BOT首次会话请求均为limit100/offset0；diet-supervisor显示“已加载100 / 11884”，首次 responseEnd 约2235ms；约12秒和21秒轮询仍只有offset0。手动加载更多只请求offset100，耗时约391.8ms，页面显示“已加载200 / 11884”。这证明真实按页读取、显示范围和最近页轮询生效，没有启动全历史读取。responseEnd是该请求相对页面时间的指标，不等同首次可交互时间，不能把它直接宣称为完整首屏性能。

当前可将“真实分页范围/手动下一页/轮询仅第一页”记为PASS；长时间内存、所有慢网络组合及用户向上阅读时的实际体验仍需要相应证据。本轮32文件333项全量AUTO已归档，定向56项保留为当时执行记录，不能相加。

保留已加载历史意味着最近页以外的删除/修改不会立刻被轮询完整核对；本次不宣称全库实时快照。原生 offset 分页也不提供跨请求事务快照，期间新记录会产生重叠，因此按身份去重；不为客户端分页制造额外的服务端保证。未知 total 时重复页检测会提示重试，避免无休止展示“加载更多”。
