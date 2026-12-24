---
_id: 01MA13XNT4B1SS2J
---
# 最终产物独立核验

核验时间：2026-11-18。结论：当前源码、记录的 AUTO 结果与 5181 预览产物一致。仅校正变更计数口径，不需要重跑测试或构建。[完整审计 JSON](verification-audit.json)

## 版本和变更

[冻结清单](source-manifest.json) 的 216 条文件逐一读取并核对 SHA256 与字节数：全部一致，无缺失。当前 src、tests 及清单指定根配置文件的完整枚举也为 216 条，没有清单漏项。工作区没有 `.git`，这是文件快照，不是 commit。

对照[上轮最终清单](../task-continuity-20261118/source-manifest.json)，实际为 **9 个既有文件修改、4 个新增、0 个删除，共 13 个受影响文件**。交接中的“13 changed、4 new”把总受影响数当成既有修改数；当前审计保留实际路径清单，不据错误口径扩大修改范围。

## AUTO 和构建

- [全量 JSON](full-tests.json) 的 80 个文件结果逐条展开，1026 个断言全部 passed，0 个非通过状态、0 条 failureMessages；与[全量日志](full-tests.log)一致。顶层 `numTotalTestSuites=181` 包含分组套件，不能当成测试文件数。
- [类型检查日志](typecheck.log)包含实际 `tsc -b --pretty false` 调用，无诊断。根 Agent 已报告整条最终执行链成功退出；本审计没有再次执行命令。
- [构建日志](build.log)包含完成标志；既有压缩 chunk 超过 500 kB 的警告保留，不写成零警告构建。

## 预览与 dist

仅以无认证 HTTP 请求读取 `http://127.0.0.1:5181` 的三个静态路径，没有请求原生用户 API。均为 HTTP 200，响应内容与对应 dist 文件逐字节及 SHA256 一致：

| 静态产物 | 字节数 | 核验 |
| --- | ---: | --- |
| `index.html` | 449 | 完全一致 |
| `assets/index-CR7jC6Bb.js` | 822292 | 完全一致 |
| `assets/index-G4abt6pV.css` | 150628 | 完全一致 |

各 SHA256、日志证据指纹和逐文件变更路径都在审计 JSON 中。

## 证据范围

此记录证明源码冻结、已有测试结果和预览版本一致，不替代 BROWSER、LIVE 或 AT。MR-02 原始交叠失败仍见[上轮诊断](../task-continuity-20261118/immersive-wheel-diagnosis.md)，本轮精确修复与 AUTO 边界见[滚轮诊断](workspace-wheel-diagnosis.md)。真实滚轮后不等待静止就缩窄的复验由根 Agent 单独归档；不能仅凭这里的 AUTO 结果关闭原失败或宣称所有实体触控板场景完成。
