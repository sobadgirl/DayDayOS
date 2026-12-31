# 聊天输入框与新对话命令

当前命令实现见[逐项对照与验证](desktop-slash-results.md)。下文保留首轮结果。


2026-12-30 · CHAT-11、CHAT-14 · R-CMD-01、R-CMD-02 · C04、C05

## 操作与边界

- 输入 `@` 后，按当前连接中的账号、显示名或唯一别名前缀查找，当前 BOT 不参与。与 Desktop 一样，先显示最多八个匹配 BOT，再提供文件与指令候选。选中只补全。当前会话负责回答，能否再联系对方取决于 Hermes 的 `message_agent` 工具和会话权限。普通提及、原生群聊分别沿用各自的发送入口。
- 「添加」可选择文件和照片、链接、文件夹、剪贴板图片和常用提示。本机桌面用系统目录对话框，浏览器和远端使用 BOT 目录。常用提示的标题和说明由内容决定高度，菜单脱离工具栏的固定高度规则。
- 在首页、新单聊或工作区发送 `/goal ping`，创建所选 BOT 的会话后执行命令。后端的说明先进入记录，启动消息只发一次。斜杠命令气泡显示命令名与参数。查询状态返回文本时只显示结果。目标控制条的后续实现见[目标栏操作](desktop-goal-controls.md)。

## 验证

- STATIC / CONTRACT　只读核对本机官方 Desktop 的 Bot Mode 提及、prompt actions、目录引用和目标命令处理，以及 Hermes 的会话参数与 goal 命令实现。改动在客户端。旧网关明确拒绝 `api_text` 时，兼容提交会把身份说明写入消息正文。
- AUTO　[提及匹配](../../tests/bot-mentions.test.ts)、[菜单与目录](../../tests/composer-add-menu.test.tsx)、[建议服务](../../tests/chat-composer-service.test.ts)、[输入交互](../../tests/ChatComposer.test.tsx)、[App 会话集成](../../tests/App.composer.test.tsx)、[提交参数](../../tests/domain-api.test.ts)。隔离测试覆盖按中文搜索、别名冲突、当前 BOT 排除、附件、技能展开、只补全、回执不明、取消和迟到回调、路径空格、命令输出和首轮发送。
- AUTO 定向复验　12 个输入、会话、菜单与网关相关文件共 213 项通过。并行运行时一次 /new 选项等待超时，单工作进程复跑同组全部通过。
- AUTO 全量　`npm test -- --maxWorkers=5 --testTimeout=20000` 共 2044 通过、89 失败、14 跳过。失败包括工作台连接与首次设置、导航与 BOT 管理、模型与推理错误文案、文件引用插入的空格与换行差异。见 [App 文件引用](../../tests/App.file-reference.test.tsx)、[模型协议](../../tests/chat-composer-model-service.test.ts) 和[连接生命周期](../../tests/App.lifecycle.test.tsx)。当前工作区同时包含其它未提交修改，未单独建立修改前基线。
- BUILD　`npm run build` 通过，包含 TypeScript 检查和 Vite 构建。构建器提示模块级指令和动态导入拆包问题。
- BROWSER　沙箱阻止本机服务监听与浏览器 CLI 连接。经授权配置了 ego-browser MCP，当前会话尚未加载。常用提示重叠、窄栏候选滚动及 macOS 目录对话框仍需按[操作指南](../../../tools/guides/browser-verification.md#聊天输入框)实测。
- LIVE / AT　未向实际 BOT 发送任务，未确认目标轮次、跨 BOT 投送或用户验收。状态栏、桌面重新打包和安装未验收。
