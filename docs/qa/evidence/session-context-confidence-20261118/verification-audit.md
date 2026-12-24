---
_id: 01MA13XNKW70ZW16
---
# 最终冻结产物独立核验

结论：**最终源码、AUTO 结果与 5181 预览产物一致**。本记录对应 `index-MJ5JtDNN.js`，已包含直接透传原生 `thread.loading` 的修正。[完整逐项审计数据](verification-audit.json)

## 源码与集成边界

[冻结清单](source-manifest.json) 的 219 条 src/tests/配置文件逐一核对 SHA256 和字节数，全部匹配；当前范围完整枚举无漏项。静态预览请求结束后再次核对源 SHA，仍无漂移。相对[上轮清单](../discussion-focus-20261118/source-manifest.json)为 **10 个修改、3 个新增、0 个删除**。工作区无 `.git`，这是文件快照，不是 commit。

App 静态接线核对：

- effective cwd 只提取原有表达式复用；展示派生没有替换 send/files/reference 的工作目录选择。
- 传给展示函数的是 hook 原始摘要与项目结果，不是用于标题的占位 session。
- runtime 的 cwd、ready、loading 直接透传既有 thread 字段。首版从 ready 推算 loading 的差异已修正。
- 未读到固定项目/目录工作区路径时使用 pending/unavailable 草稿状态，不误称会使用普通 BOT 默认目录。
- selected workspace/index project 与当前聊天 BOT 的目录归属查询分开，lookup 空结果不擦除已有项目入口与 owner。

## 测试、类型检查与构建

[最终全量 JSON](full-tests.json) 的 **82 个文件、1075 个断言**逐项读取：全部 passed，0 个非通过状态、0 条 failureMessages。与[最终日志](full-tests.log)一致；顶层分组套件数量不冒称文件数。

[类型检查](typecheck.log)包含实际 TypeScript 调用且没有诊断，根 Agent 已报告最终执行链成功退出。[构建日志](build.log)含完成标志与本次 JS/CSS 文件名；既有压缩 chunk 超过 500 kB 警告保留。本审计没有重跑测试、类型检查或构建。

## 预览逐字节对应

只请求 `http://127.0.0.1:5181` 的以下静态路径，未访问认证或原生用户数据 API。均为 HTTP 200，响应字节与 dist 完全一致，SHA256 也一致：

| 产物 | 字节数 | 结果 |
| --- | ---: | --- |
| `index.html` | 449 | 完全一致 |
| `assets/index-MJ5JtDNN.js` | 830493 | 完全一致 |
| `assets/index-BUC7Yqdh.css` | 151032 | 完全一致 |

完整 SHA、日志指纹和逐文件变更名单见审计 JSON。

## 历史与验证范围

[首版独立审计](verification-audit-first.md)及其[数据](verification-audit-first.json)保留；其 JS 是旧 `index-BNDwFUUi.js`，不能替代本次最终结果。根 Agent 同时保留了[首版源码清单](source-manifest-first.json)、[首版全量](full-tests-first.json)、[首版类型检查](typecheck-first.log)与[首版构建](build-first.log)。修正完成前尚未开始本轮 BROWSER，没有混版实测。

模块原始 RED 与中间测试问题见[模块交接](context-implementation.md)；新增 App 用例的首次夹具错误见[App 诊断](app-context-diagnosis.md)。这些历史记录没有改写为首次通过。

本审计证明版本、现有 AUTO 结果与预览一致，不等于 BROWSER、LIVE、AT 或实际设备研究完成。冷初载、失败恢复和可读性的浏览器证据由根 Agent 另行归档。
