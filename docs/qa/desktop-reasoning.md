# /reasoning 查询、显示和强度范围

2026-12-31 · 对齐 Desktop 的会话命令。应用使用当前 BOT 的原生配置，现有对话始终绑定真实运行时。新草稿可以直接查询助手默认设置或设置明确的全局强度。

| 输入后明确发送 | 实际效果 |
| --- | --- |
| `/reasoning` | 显示当前思考强度与显示状态。草稿已有临时档位时标出该选择。 |
| `/reasoning hide`、`/reasoning show` | 保存当前 BOT 的显示偏好，并在当前消息列表即时隐藏或恢复 Hermes 已提供的思考内容。正文、工具和进度说明继续可见。 |
| `/reasoning full`、`/reasoning clamp` | 按 Hermes 的回执保存完整或精简显示偏好。历史已返回的内容沿用当前工作区的折叠阅读方式。 |
| `/reasoning high`、`/reasoning high --session` | 已有会话通过带版本和请求 ID 的会话操作设置思考强度。新会话只暂存，首条消息建会话时生效。 |
| `/reasoning --global high` 或 `/reasoning high -g` | 写入当前 BOT 的默认思考强度。该命令可能同时更新当前运行时。其他已有会话的实际强度请打开对应会话查询。 |

`show`、`hide`、`full`、`clamp` 是显示偏好。当前 Hermes 会写入对应 BOT 的配置，`--session` 只能把强度限定在会话。想要模型停止推理时可使用它支持的 `none` 档。模型最终采用的强度取决于其能力。输入时的命令建议只做补全，点发送才执行。

## 协议和核对

只读核对本机 Hermes Desktop 的 `src/lib/reasoning-slash.ts` 与 `src/app/session/hooks/use-prompt-actions/slash.ts`，及原生 `tui_gateway/methods_config.py`、`methods_config_set.py`。查询调用 `config.get`，显隐和明确全局设置调用 `config.set`，键名为 `reasoning`。带 profile 和适用的 session_id。无会话的普通强度通过后续 `session.create` 传递，避免无意修改默认配置。已有会话的普通强度使用带版本及执行代次的 `session.mutate`。

[会话命令](../../src/features/chat-composer/useSessionCommand.ts) 处理设置回执、所有者变化与草稿。[聊天设置](../../src/features/chat-composer/ComposerSettings.tsx) 恢复 Hermes 的显示选择。[消息列表](../../src/features/chat-messages/MessageList.tsx) 只调整会话展示，保留原始消息。未确认写入时保留输入，先发 `/reasoning` 核对。

[命令入口](../../tests/ChatComposer.test.tsx)、[作用范围和失效回执](../../tests/session-command.test.tsx)、[会话设置](../../tests/chat-composer-model-service.test.ts) 和[消息显示切换](../../tests/ChatView.commands.test.tsx) 使用隔离网关检查。与[常驻对话](../../tests/BotModeHomeView.test.tsx)合跑 5 个文件 86 项通过，单独复测常驻对话 10 项通过。类型检查通过。未对用户真实默认强度、显示偏好执行写入。
