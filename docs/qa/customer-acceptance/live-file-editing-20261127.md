---
_id: 01MA13XNY2EWN3DG
---
# 沉浸工作区实时编辑：本轮记录（2026-11-27）

对应 FEATURE:FILE-10 / R-FILE-07 / F10。方案由用户于 2026-11-26 确认：只在沉浸工作区启用；冲突时暂停并由用户选择；外部修改定时检查间隔 2 秒；同步引擎补单元测试，界面由用户自行查看。

## 交付内容

- 沉浸工作区（项目与普通目录）文本文件改为 CodeMirror 6 实时编辑：自动写回、外部修改载入与三方合并、冲突逐块处理、删除/移动重建、写入失败重试、回执未知核对。
- CodeMirror 与官方 Desktop `apps/desktop` 同版本：`@codemirror/state` 6.7.6、`view` 6.43.14、`commands` 6.11.1、`language` 6.13.1、`language-data` 6.5.2，语言识别同用 `LanguageDescription.matchFilename`。增补：`@codemirror/merge` 6.13.0、`@codemirror/search` 6.7.3、`@lezer/highlight` 1.2.5、`node-diff3` 4.0.0。
- 跨平台处理：CRLF、混合换行与 BOM 写回逐字节一致；非 UTF-8（解码后含 U+FFFD）的文件只读，普通编辑同样禁止保存。
- 文件读写错误带 HTTP 状态（`domain-api.readFileContent` / `writeFile`），用于区分文件不存在、明确拒绝和回执未知。
- 设计、架构、使用说明、功能清单、需求、场景与追踪已同步。

## 分层证据

| 层 | 结果 | 说明 |
| --- | --- | --- |
| STATIC | 通过 | `npm run typecheck` 通过；`npm run build` 通过，编辑器为独立懒加载包（约 379 KB，gzip 约 122 KB） |
| AUTO：同步引擎 | 20/20 通过 | `tests/live-file-sync.test.ts`：自动保存与最长等待、写前重读、载入外部修改、自动合并、冲突不覆盖与两种解决、回执未知不重发、断网自动重试、未确认写入不误判冲突、403 停止等待手动、删除后重建、输入法组字、卸载前写完、变为不可编辑；三方合并与 CRLF；文本格式往返 |
| AUTO：App 集成 | 通过 | `tests/App.file-reference.test.tsx` 10/10：真实 App 沉浸工作区无“编辑文件/保存文件”，编辑器输入后先重读再写入并显示“已自动保存”，之后加入对话不被拦截、聊天草稿保留 |
| AUTO：全量 | 1114/1177 通过，63 失败 | 失败均不在本轮改动路径上：项目详情改版（11-26）后未更新的项目页测试；会话文件区已只读后仍找“编辑文件”的测试；BOT 分组、名片与目录测试；聊天消息渲染、命令输入、阅读滚动、连接目录与 Markdown 阅读测试；普通文件页与会话工作区的目录导航测试。实时编辑只在沉浸工作区传入，这些用例走的仍是原路径 |
| LIVE | 未执行 | 未对真实 Hermes 后端验证写盘、Agent 改文件后的载入与合并、冲突界面 |
| BROWSER | 未执行 | 按用户要求由用户自行查看 |
| Electron / Windows | 未执行 | `desktop/` 的 Electron 外壳此前只在 macOS（Apple 芯片）确认能启动到登录页 |

## 已知限制

- Hermes `write-text` 无条件写入，写前重读与写入之间仍有极短窗口，不是原子事务。
- 后端没有文件变更推送：外部修改最多约 2 秒后发现（对话中 Agent 工具执行完时立即检查）；每次检查读取整个文件（≤512KB），只检查当前打开的文件。
- 相邻行分别被修改按 diff3 规则算冲突。
- 系统级文件监听（`LiveFileSource.watch`）只预留了接口，尚未在 Electron 主进程实现；即使实现，也只对与应用同机的文件有效。
