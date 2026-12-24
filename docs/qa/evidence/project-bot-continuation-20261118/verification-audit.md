---
_id: 01MA13XNRCYRMWE9
---
# 项目跨 BOT 继续：独立版本核验

审计时间：2026-11-18T09:02:02.482348+00:00。结论：PASS（下述工程范围）。

本次独立核验未重跑测试或构建，未使用浏览器、认证或原生用户数据接口；仅读取冻结源文件、已终止日志/测试 JSON，并 GET 预览的 HTML、JS、CSS。工作区无 Git，版本是 SHA256 快照，不是 commit。

| 核对对象 | 实际结果 |
| --- | --- |
| [源码清单](source-manifest.json) | 226/226 条 SHA/字节一致；scope 外漏 0、缺失 0、重复 0、核对后漂移 0 |
| 与[上一轮清单](../session-context-confidence-20261118/source-manifest.json)比较 | 7 修改、7 新增、0 删除 |
| [全量 JSON](full-tests.json) / [日志](full-tests.log) | 86 个真实测试文件；逐项 1130/1130 passed，失败信息 0 |
| [类型检查](typecheck.log) | 日志无诊断；主线提供终态成功回执 |
| [构建](build.log) | 完成标记、HTML 引用资源与构建日志一致；保留既有 >500 kB 警告 |

测试文件数按 `testResults.length` 核对，不使用 Vitest 顶层分组 suite 计数代替。

| 预览路径 | 字节数 | dist 与 HTTP SHA256 |
| --- | ---: | --- |
| `/` | 449 | `56bf24e99b06ea9e1fc89eb16b434030aac376a901e70a8b4cf742279c21dde6`；逐字节一致 |
| `/assets/index-CitDHqiY.js` | 847242 | `22b1d06c6c70d003d78fcbdea8f52709804511d5848d4deca58b2f2e1a075660`；逐字节一致 |
| `/assets/index-Cdqh7oIH.css` | 154367 | `899b7307e81ceb4b6038ee9571bd40d66ef62d9f3c160ca19ea25f1e7432685f`；逐字节一致 |

预览为 `http://127.0.0.1:5181`。三个响应均 HTTP 200，与当前 dist 逐字节一致；静态版本一致不能替代真实接口、任务旅程或无障碍验收。

机器可复核明细及各证据文件 SHA 见 [verification-audit.json](verification-audit.json)。[目录 API/hook 首轮失败](directory-first.log)、[picker 首轮记录](picker-first.log)、[App 首轮记录](app-first.log)仍保留；各根因及修正范围由对应实现记录说明，不将历史改写为通过。

原生临时项目的创建/清理与 UI 新会话首发属于主线另行执行的 LIVE/BROWSER 工作，此审计没有执行，也没有将其计入工程 PASS。
