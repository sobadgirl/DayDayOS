---
_id: 01MA13XN9YM5GBEC
---
# 输入框能力对照：官方 Desktop 与 Lite（2026-11-27）

2026-12-30 · [输入框增补](composer-native-20261230.md)覆盖 @BOT、添加目录、提示菜单与首条目标命令。下表保留各轮检查时间，目标状态条仍待对齐。

对照基准：本机 `~/.hermes/hermes-agent` @ `2bd378ed1b`。

**验证状态：** 仅做了类型检查（通过）。按用户要求，本轮没有写测试、没有跑完测试、没有构建、没有打开浏览器，也没有对真实后端做过任何调用验证。下表的“已接线”只表示代码已按源码里的协议接好。

## 本轮新增（已接线，未验证）

| 能力 | Lite 实现 | 原生接口 |
| --- | --- | --- |
| 模型选择按钮：搜索、按服务商分组、刷新列表 | 输入框下方 | `model.options`、`session.mutate model`（新会话随 `session.create`） |
| 思考开关与思考深度（minimal 到 ultra） | 输入框下方 | `config.get reasoning`、`session.mutate reasoning` |
| 快速 / 极速（模型支持时才出现） | 同一菜单 | `config.get service_tier`、`config.set fast`、`session.create service_tier` |
| 上下文用量与压缩对话（Desktop 放在状态栏） | 输入框下方，仅已有会话 | `session.stats`、`session.mutate compress` |
| “添加”菜单：文件、图片、剪贴板图片、链接、常用提示 | 命令按钮旁 | `image.attach_bytes`、`file.attach`、`prompt.submit attachments` |
| 拖入、粘贴文件；超过 3000 字的粘贴转为文本附件 | 输入框 | 同上 |
| 粘贴链接生成 `@url:`；选中文字后粘贴生成链接 | 输入框 | 无 |
| 回复中打断、引导、排队 | 发送、引导、排队按钮；⌘/Ctrl+Enter 排队 | `config.get busy`、`session.redirect`、`session.steer`、`prompt.submit queued` |
| 排队列表：编辑、移除、引导进回复 | 输入框上方 | `prompt.replace_queued`、`prompt.cancel`、`prompt.steer_queued`、`session.info pending` |
| Esc 停止回复；↑ / ↓ 翻阅已发送内容（仅已加载的消息）；输入 `?` 看帮助 | 输入框 | `session.interrupt` |
| 语音输入（录音后转写，最长 120 秒） | 麦克风按钮 | `POST /api/audio/transcribe` |

## 原来就有

发送与停止、Enter / Shift+Enter、中文输入法保护、`/` 命令与技能补全、`@` 引用补全、`/model` 和 `/reasoning`、按会话保留草稿、放大输入框、系统自带的撤销与重做。

## 未移植

| Desktop 能力 | 原因 |
| --- | --- |
| 屏幕截图附加、HUD 浮窗、可拖出的悬浮输入框、系统级快捷键 | 依赖 Electron。放大输入框可部分替代 |
| 直接选取本机文件夹 | 浏览器拿不到服务器可读的目录路径；用 `@` 引用工作目录里的文件夹 |
| 超过 16 MB 的文件 | 本轮走 WebSocket 内联上传，没有接分段上传接口 |
| 唤醒词、连续语音对话、自动朗读回复 | 工作量大，可另做（朗读接口 `/api/audio/speak` 存在） |
| 富文本指令标签（chip）、`:` 表情补全 | Lite 用原生文本框，换编辑器属于另一项改造 |
| git 分支 / worktree / PR 状态行 | 需要另接 git 能力 |
| 状态堆栈：后台任务与子代理（待办、goal / loop / heartbeat 未做） | 2026-12-21 已补输入框上方折叠状态栏（`ComposerStatusStack`）及侧栏“后台运行”空心标识；STATIC/AUTO/BUILD 通过，浏览器与真实 Hermes 待验 | `process.list`、`process.kill`、`subagent.roster`、`agent.terminal.output`、`terminal.close`、`subagent.*` |
| 审批模式与 YOLO 开关 | Desktop 放在状态栏而非输入框，且会放宽安全控制，未做 |
| 每模型记住思考与速度偏好、Daybreak 开关、插件扩展菜单项 | 未做 |
| `@` 提及其他 BOT | 需要 Bot Mode 的名册中间件，未做 |

## 已知问题与限制

- 完整测试没有在改动后跑过。改动前基线是 1120 通过、62 失败（14 个文件）。
- 中途跑过一部分相关测试：`HomeView.test.tsx` 两条和 `ChatView.commands.test.tsx` 一条会失败，因为它们断言“发送前没有任何请求”，而新按钮打开页面时会读取模型和思考设置（只读）。测试没有更新。
- 排队的消息开始执行时，它的用户气泡要到该轮结束、历史刷新后才出现。
- 首页的附件只在当前页面保留，离开首页会丢失。附件都不会写入浏览器存储。
- `FEATURES.md`、`DESIGN.md`、`ARCHITECTURE.md`、`USER-GUIDE.md`、`TRACEABILITY.md` 本轮没有同步。
