# 学习星图验收

在单聊输入框明确提交 `/journey`、`/learning` 或 `/memory-graph`，打开当前 BOT 的学习星图。无需先创建会话。关闭弹窗后返回输入框。星图按 BOT 归属，数据来自该 BOT 使用或学习过的技能、长期记忆和用户偏好。用途是沿关联浏览内容，时间回放展示当前图中各条记录的时间次序。

## 原生协议与身份

| 证据 | 核对结果 |
| --- | --- |
| CONTRACT · 官方 Desktop | `apps/desktop/src/app/session/hooks/use-prompt-actions/slash.ts` 的 journey 动作打开 Starmap。图和条目原文请求见 `apps/desktop/src/api/skills.ts`。 |
| CONTRACT · Hermes WebApp | `hermes_cli/web_routers/status.py` 按 profile 作用域执行 `GET /api/learning/graph?profile=…` 与 `GET /api/learning/node?profile=…&id=…`。未知 BOT 返回 404。每次请求沿用登录凭据，限定同源、禁用重定向和 HTTP 缓存。 |
| CONTRACT · 图数据 | `agent/learning_graph.py` 已生成技能之间的声明关系以及词汇匹配推断的记忆与技能关联。客户端直接读取节点和边，去掉无效端点，按节点 timestamp 从中心向外排列。日期是 Hermes 的记录时间，可能来自最近使用时间或文件修改时间。 |
| CONTRACT · 内容 | `agent/learning_mutations.py` 的只读 node_detail 按原生 ID 返回 SKILL.md 或记忆片段。选择节点时才取原文，核对返回的 ID、种类和成功标识，以纯文本显示。丢失、过期或无权限时显示提示，可刷新。 |
| STATIC · 身份与生命周期 | [面板](../../src/features/chat-composer/journey.tsx)通过 profile、runtime 和可选身份键隔离每次查看。切换或关闭时终止读取，丢弃迟到的图及原文。空 profile、Hermes 的进程别名 current、显式配置的独立 WebSocket 或票据地址均停止读取。同源请求失败后不回退默认 BOT。 |
| STATIC · 展示 | [样式](../../src/features/chat-composer/journey.css)随主题变化。宽屏左图右列表，窄屏上图下列表。支持分类、搜索、时间滑杆、回放、沿关联继续查看、查看原文、刷新、关闭。 |

## 验证记录

AUTO · 2026-12-31 定向 5/5 通过。首次 forks 启动超时，第一次 threads 运行暴露 jsdom 缺少 showModal 的问题。修复原生对话框降级显示后 5/5 通过。并发构建期间另一次执行有两个用例超时，最后一次完整重跑 5/5，耗时 26.91 秒。该组件加入后的项目类型检查通过。

定向执行 `npm test -- --pool=threads --maxWorkers=1 tests/desktop-journey.test.tsx`。组件测试使用隔离的接口响应与 DOM 环境，验证交互和权限边界。[测试源码](../../tests/desktop-journey.test.tsx)

| 用例 | 预期 |
| --- | --- |
| J01 | 仅使用指定 BOT 读取原生关系及选中节点，特殊字符正确编码，原文中的 HTML 只显示为文字。 |
| J02 | 筛选和搜索只影响检查范围，时间滑杆在第二个节点出现前隐藏连线，播放结束后恢复完整关系。 |
| J03 | 切换 BOT、运行时或账号时，旧图和旧原文请求被中止，迟到结果不会回填。 |
| J04 | 403 后保留错误和刷新入口。节点详情与所选 ID 不符时拒绝展示正文。 |
| J05 | 缺少真实 profile 时阻断请求。区分无数据、重复节点和读取失败。 |

本轮开放只读浏览。官方的档案分享码、节点编辑和删除仍需额外接入。未针对真实 BOT 读取私有记忆或逐设备验收窄屏布局。
