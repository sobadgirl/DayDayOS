---
_id: 01MA13XNRNSN2821
---
# 焦点修复版：独立最终版本核验

审计时间：2026-11-18T09:18:46.901459+00:00。结论：PASS（工程版本一致性）。

此次只读核验没有重跑测试/构建、打开浏览器或访问原生用户数据 API。首版 [verification-audit.md](verification-audit.md) 与 [source-manifest.json](source-manifest.json) 保留；它们对应已发现焦点缺陷的 1130 项测试版，不能替代本页的新版本证据。

| 检查 | 实际结果 |
| --- | --- |
| [新源码清单](source-focus-final.json) | 226/226 条 SHA 与字节数匹配；无遗漏、重复、缺失或核对后漂移 |
| 相对首版 | 6 文件修改、0 新增、0 删除，与清单元数据一致 |
| 相对上一轮 | 7 修改、7 新增、0 删除 |
| [全量 JSON](full-focus-final.json) / [日志](full-focus-final.log) | 86 个真实测试文件，逐项 1138/1138 passed；失败信息 0 |
| [类型检查](focus-typecheck.log) | 无诊断；最终构建也重新执行 tsc -b |
| [构建](build-focus-final.log) | 完成；HTML 引用与输出资源一致，保留既有 >500 kB 警告 |

全量采用 JSON reporter，日志仅含报告写入终态；数字来自逐个 testResults/assertionResults 独立统计，不把顶层 grouped suite 数当文件数。主线另提供全部进程 exit 0 回执。

| 5181 静态路径 | 字节数 | dist / preview 共同 SHA256 |
| --- | ---: | --- |
| `/` | 449 | `cf6e403f16f5af0225fc654d766523db7f13649164eb1c445b2840a698031a3a` |
| `/assets/index-DzTzEsH3.js` | 848758 | `8efdf0151a8a531aac27ba3a49e896029eeb7a1154ffb99dd2447ffc4dd789b1` |
| `/assets/index-Cdqh7oIH.css` | 154367 | `899b7307e81ceb4b6038ee9571bd40d66ef62d9f3c160ca19ea25f1e7432685f` |

三条响应均 HTTP 200，与 dist 逐字节一致。源文件在静态请求前后再次比对，无漂移。完整计数、diff 路径和证据 SHA 见 [机器记录](verification-focus-final.json)。

焦点守卫独立静态复核未发现阻断：仅接受的显式选择产生请求；认证身份与完整目标 route 匹配才透传；消费按 token 匹配；请求撤回/组件卸载取消动画帧。源控件确已卸载、目标可用且没有更新的外部焦点时才 preventScroll 交接；导航取消不创建请求。沉浸包装器保留真实导航回执。行为范围及 RED/GREEN 见 [焦点实现记录](focus-implementation.md) 和 [定向结果](focus-final.json)。

以上不替代最终 BROWSER/AT，也不声明临时项目/会话已清理。新版本浏览器复验、一次真实首发的原生身份回读及清理由主线另行记录；本审计未再次发送模型消息。
