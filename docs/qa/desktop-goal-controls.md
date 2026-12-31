# 新会话目标命令和输入框上方的目标状态

2026-12-30 · DayDayOS `e50ba84` 加当前工作区改动，Node.js 22.22.3。只读核对本机 Hermes `d8778557d3` 的 Desktop 会话命令、目标状态栏、网关命令与会话控制协议。

## 用户操作

在首页或新对话输入 `/goal ping`，选好命令、填写内容后明确发送。应用在所选 BOT 的工作目录创建会话，使用这次创建返回的运行时 ID 执行命令。命令结果显示在对话里。后端要求启动一轮时，用户气泡把 goal 显示为带图标的命令，参数跟在后面。已有对话沿用它自己的运行时。会话恢复期间需等待恢复完成。

输入框上方的目标栏显示状态和已用轮次。展开可查看目标、原因和子目标。可以暂停、恢复、结束等待或清除目标。清除需二次确认。回复进行期间，恢复和立即继续暂时禁用，待回复结束后再操作。

## 接口和身份

- [发送入口](../../src/app/App.tsx) 与 [命令服务](../../src/features/chat-composer/service.ts) 使用原生 `slash.exec`。返回 `exec` 只展示输出，`prefill` 回填待编辑内容，`send` 才通过同一会话提交模型正文。显示文字和发送正文分开处理。网关超时或断开时提示核对状态，避免把同一命令再次分发。
- [后台状态](../../src/app/hooks/useBackgroundWork.ts) 绑定已恢复的 profile、存储 ID 和运行时 ID，通过 `session.control.read` 读取目标。创建后的首次目标命令补读一次。后端通过 `session.control.update` 推送进度和清除结果。未标 profile 的事件仅在会话身份唯一时接收。重连、替换运行时或删除会话时解除旧绑定，迟到的读取结果不会覆盖新事件。
- [目标控制](../../src/features/chat-composer/session-goal.ts) 通过 `session.control` 发送 `goal.pause`、`goal.resume`、`goal.unwait` 或 `goal.clear`，等待原生状态回执。恢复时如果网关返回 `dispatch.type=send`，将网关给出的正文与 `goal_resume` 令牌一起传给同一会话的 `prompt.submit`。状态与目标数据由 Hermes 保存。旧网关未提供结构化状态时，仍可查看斜杠命令输出。
- [目标状态条](../../src/features/chat-composer/ComposerStatusStack.tsx) 和后台进程、子代理共用输入框上方的折叠区域。创建目标后切换会话，返回时按当前 BOT 和运行时显示，清除确认只针对打开时的目标。

## 验证

| 层次 | 本次结果 |
| --- | --- |
| STATIC | `node_modules/.bin/tsc --noEmit --pretty false` 与本次后台状态、状态栏及样式的定向 `git diff --check` 通过。 |
| CONTRACT | 只读核对 Hermes Desktop 的 `use-prompt-actions/slash.ts`、`store/session-control.ts`、`status-stack/session-control-goal.tsx`，及 `tui_gateway/methods_tools.py`、`methods_session_control.py` 中的注册、事件和回执。 |
| AUTO | Vitest 运行 [首次命令](../../tests/App.composer.test.tsx)、[目标状态与操作](../../tests/session-goal.test.tsx)、[后台工作](../../tests/BackgroundWork.test.ts)、[状态栏](../../tests/ComposerStatusStack.test.tsx)、[会话命令](../../tests/ChatView.commands.test.tsx) 5 文件 31 项通过。覆盖创建后按原生指令启动、只读状态不发普通消息、暂停和恢复、令牌、重复点击、替换运行时、错误、旧事件、迟到读取和确认清除。测试隔离了网关与模型。 |
| LIVE / BROWSER / AT | 本记录的自动化未运行真实模型目标循环，未验收真实控制按钮写入、长时间进度更新、重新连接后的真实状态条与用户验收。 |

原生控制协议的主要验收步骤为新对话执行目标，核对当前 BOT 与会话、状态栏里实际轮次和执行结果。暂停后核对 `/goal status`，恢复后检查原生续跑，最后确认清除并重新打开会话核对。目标的轮次上限取自后端快照。
