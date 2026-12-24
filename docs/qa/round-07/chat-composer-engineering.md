---
_id: 01MA13XNB5E56HGH
---
# Round 07 — 原生命令输入区阶段记录

本报告覆盖新增 `features/chat-composer` 和首页输入接线。此轮仍在整合与真实页面验收中；下列单元/组件结果不等于全部端到端验收完成。本 agent 未操作浏览器、发送真实会话或修改用户业务数据。

## 接口与职责

- `ChatComposer` 是受控输入组件；草稿由调用方管理。它只提交 `message` 或 `skill` 意图，不创建会话，也不会自行清除尚未被发送方确认的草稿。
- `HermesComposerApi` 对接真实 Gateway request，显式携带 profile 和可选 runtime session ID；不读取 Dashboard，不引入命令、技能或文件业务数据的本地存储。
- `prepareSkillSubmission` 必须在真实 runtime 建立后调用。它重新核验当前技能目录，执行 `command.dispatch` 展开技能，仅接受带正文的 native `skill/send` 返回。返回 `{ text, displayText }`：正文交给原生提交，displayText 用于发送方的即时显示。组件不会把错误或未知命令降级成普通消息。
- `ModelPicker`、`model-service` 由独立 QA/工程子任务提供；当前会话使用原生 revision/generation 围栏的 `session.mutate`。新会话只暂存模型选择，交给 `session.create` 的 model/provider 参数，不改 BOT 默认值。
- HomeView 使用同一输入组件和模型选择器。普通消息保留原有 onStart 四参数；技能/模型选项才使用第五参数。首页生产模式只有共享组件一个发送入口；错误重试保留 skill intent，文本改成其它 slash 后不会通过旧重试按钮绕过解析。
- 主流程把同一组件接到单聊、普通项目与沉浸聊天；群聊仅共用消息呈现组件，继续使用原生群聊自己的输入和发送协议。对外能力清单与使用方法分别见[功能清单](../../FEATURES.md)与[使用指南](../../USER-GUIDE.md)。

## 原生依据

原生根目录：`/Users/bin.chen/.hermes/hermes-agent`。

| 原生源码 | 本次遵循的行为 |
| --- | --- |
| `apps/shared/src/slash.ts` | 复用同一个 slash 判别、name/arg 解析和 dispatch 联合类型；`/usr/local` 与 `run /review` 是正文，多行参数不压平 |
| `tui_gateway/command_discovery.py`、`contracts/tools_commands.py` | 真实 commands.catalog 提供 pairs/canon/skills；complete.slash 提供关键词匹配及 replace_from 参数替换位置；不重新排序原生搜索结果 |
| `apps/desktop/src/app/chat/composer/hooks/use-slash-completions.ts` | 参数补全保留原命令前缀，命令和技能按原生目录区分 |
| `gateway/session_commands.py` | 技能 dispatch 返回待提交内容，调用方再完成正常 prompt 提交；不能选完菜单就把任意命令作为自然语言发送 |
| `tui_gateway/methods_complete.py`、`contracts/profiles_vault_complete_foreign_subagents.py` | complete.path 接受 profile/session_id/cwd/word，返回真实上下文引用与目录候选 |
| `apps/desktop/src/components/assistant-ui/directive-text.tsx` | 文件路径带空格或特殊符号时为引用值选择可用引号，避免路径被分词后引用错误文件 |
| `gateway/session_context_refs.py` | 文件内容由后端按会话固定工作目录解析；输入组件不提前读取和拼接真实文件内容 |
| `apps/desktop/src/plugins/hermes-bots/plugin.tsx` | 裸 @BOT 依赖另外的 roster/mention middleware；不是 complete.path 返回一个名字就自动路由。本轮过滤裸 profile 候选，明确不宣称跨 BOT 调度 |
| `apps/desktop/src/api/canonical-protocol.ts` | Desktop 上层 config.set(model) 被转换成 canonical session.mutate，不能直接把旧 config.set 当成当前 wire 协议 |

## 已提供的交互

1. `/new` 准备新会话；首页仅清草稿和临时模型选择，保留 BOT、项目与目录，不立即创建空会话。
2. `/model [关键词]` 打开原生已配置模型目录。当前会话只切换本会话；回复生成时禁止发起切换并提示先等待或停止。
3. `/help` 展示本界面已接入的原生命令与技能；`/stop` 使用既有停止回调。
4. 技能按钮列出当前作用域的完整原生 catalog；关键词使用 complete.slash。选择只填入调用，不立即执行。原生 quick/plugin 命令与同名技能碰撞时不能当作纯技能展开。
5. `@` 提供原生 context reference 候选，至少文件/文件夹可用；后端返回的 diff/staged 等引用按原生文本传递。路径包含空格会正确加引号。
6. 上下方向键选择、Enter/Tab 插入、Escape 关闭；菜单关闭后 Enter 发送，Shift+Enter 换行。中文输入法合成期间不触发插入或发送。搜索框/输入框关联活动候选，键盘选择滚动至可见区域。
7. profile/runtime/cwd 改变会卸载旧的临时补全状态，忽略旧请求结果；不持久化这些候选。失败保留草稿并显示可重试信息。

## 明确边界

- 只实现上述内建动作和真实技能调用，没有搬完 Desktop 的所有命令。未知或未接入命令明确报错，绝不普通发送。
- `/model reset`、全局/单次覆盖及 `--provider`、`--reasoning`、`--refresh` 等命令行参数尚未提供。输入这些语法会说明限制；菜单覆盖 /model 的原始广泛用法文案并过滤未实现参数建议，避免把它们假装成支持的行为。
- commands.catalog 与 complete.slash 原生契约没有 cwd 字段。未建立 runtime 的草稿页依据所选 profile 发现技能；真实提交建立 runtime 后重新核验，才确认该项目目录中的技能是否存在。不会向这些接口塞入不受支持的 cwd 参数。文件补全接口自身支持 cwd。
- 本轮没有把裸 @BOT 实现为跨 BOT 调度，也没有给原生群聊强接单会话模型/技能命令。群聊仍按它自身的原生发送协议工作。
- 引号种类同时出现在一个待引用路径且无法无歧义包裹时，明确拒绝插入该候选，不产生指向错误文件的引用。

## 验证与独立复核

2026-11-16 19:41:45：`npm run typecheck` 通过；以下 **5 文件 53 项通过**：

```sh
npx vitest run tests/HomeView.test.tsx tests/ChatComposer.test.tsx \
  tests/chat-composer-service.test.ts tests/chat-composer-model-service.test.ts \
  tests/chat-composer-model-ui.test.tsx
```

覆盖真实参数形状/owner/runtime、技能 dispatch 错误与碰撞、保留多行参数、引用路径转义、错误重试、IME、快捷键、迟到请求隔离、模型 flags/reset 拒绝、首页普通四参/技能第五参/模型新会话选项、原生模型确认与重试。测试数据仅存在于测试文件中，生产没有 mock 分支。

QA 独立检查确认技能/canon 碰撞与裸 @profile 边界；其提出的搜索框活动候选可访问性及键盘滚动已修正。另交叉检查消息分页分支时，已将旧 loadOlder 失败/finally 的 pageVersion 围栏建议发给该模块负责人，未直接修改其源码。完整 App 集成、真实网页验收和最新全量数字以主 agent 的阶段记录为准。
