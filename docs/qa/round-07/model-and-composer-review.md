---
_id: 01MA13XNB9SK4TPS
---
# 第 7 轮：模型选择与输入命令独立核对

本轮沿用 [Reality Checker](../../../../tools/agency-agents/testing/testing-reality-checker.md)、[Evidence Collector](../../../../tools/agency-agents/testing/testing-evidence-collector.md)、[Accessibility Auditor](../../../../tools/agency-agents/testing/testing-accessibility-auditor.md) 与 [UI Designer](../../../../tools/agency-agents/design/design-ui-designer.md) 的审计分工。用户已明确“对话框”指 `/` 命令弹出和参数提示；没有因此扩展审批或澄清组件。该部分仅进行了只读核对，没有修改。

## 原生契约

官方源码基准为本机 `~/.hermes/hermes-agent`，没有引用 Dashboard 展示层。

| 功能 | 原生依据 | 本轮采用的范围 |
| --- | --- | --- |
| `/new` | `apps/desktop/src/lib/desktop-slash-commands.ts:204`，`apps/desktop/src/app/session/hooks/use-prompt-actions/slash.ts:649` | 本地新草稿操作，保留当前会话；不把命令文字发送给模型。 |
| `/model` 目录 | `apps/shared/src/gateway-contract.generated.ts:815`，`apps/desktop/src/lib/model-options.ts:146`，`gateway/session_config.py:224` | `model.options`，明确 profile，已存在会话另带 runtime `session_id`，`explicit_only:true`；展示原生服务商、模型、当前项及不可用标记。 |
| custom服务商当前项 | `apps/desktop/src/lib/model-options.ts:10`，`hermes_cli/inventory.py:659` | 仅“当前使用”标记按原生 slug/name/aliases 匹配，支持 `custom:<key>` 与目录裸slug；不猜测去前缀，不改变发送到后端的目录slug。 |
| 已有会话模型切换 | `apps/desktop/src/api/canonical-protocol.ts:331,471`，`gateway/session_mutations.py:250` | Desktop 的 `config.set(key:model)` 在 canonical 适配层变成 `session.mutate(operation:model)`，不能照抄旧 UI 调用直接写 config。Lite 读取同会话 `session.resume(omit_messages:true)` 的 revision/generation，提交带 request_id 的原生 mutation，仅修改此会话。 |
| 原生切换确认 | `gateway/session_mutation_model.py:339`，`apps/desktop/src/api/canonical-model-confirm.test.tsx` | `confirmation_required` 没有写入模型；展示原生 confirm_message，只有用户明确确认才携带一次性 confirm token。丢失回复时保留原 request_id 与 token 重试。版本冲突不自动循环。 |
| 运行中切换 | `gateway/session_deferred_pick.py:60,159` | `deferred` 只表示已安排，后续可能再次要求确认或拒绝。本轮 composer 在回复生成中暂不允许 `/model`；服务层仍正确识别 deferred，不能宣称已生效。 |
| 未创建会话模型 | `apps/desktop/src/app/session/hooks/use-model-controls.ts`，`canonical-protocol.ts:523` | 只暂存本次选择，实际创建时附 model/provider；不写 BOT 的全局默认配置。 |
| 技能 | `tui_gateway/methods_tools.py:431,1007`，`tui_gateway/command_discovery.py:130–254`，`apps/shared/src/slash.ts` | 原生 catalog + complete.slash + command.dispatch；技能结果的 message 才是模型输入，display 为界面调用原文。quick/plugin 同名项在 canon 中，不能误当技能直接执行。 |
| 未接入命令 | `command.resolve` 的未知错误 4011；`command.dispatch` 的未知错误 4018 | 明确提示未支持，不降级成普通聊天文字。`/model` 参数当前是目录搜索关键词，不实现 reset、全局切换等高级参数。 |
| `@` | `gateway/session_complete_path.py`，`agent/context_references.py`，`apps/desktop/src/plugins/hermes-bots/plugin.tsx:754–895` | 原生文件/目录等上下文引用补全；裸 `@BOT` 需要官方 Bot Mode 额外中间层，不等于后端自动路由。本轮不把裸 BOT 建议伪装成跨 BOT 通讯。 |

## 模型模块交付与验证

独立模块为当时的 `ModelPicker.tsx`、[model-service](../../../src/features/chat-composer/model-service.ts) 和局部样式。模块不保存业务数据，不调用全局 config.set，不修改 App 或聊天组件。

[服务测试](../../../tests/chat-composer-model-service.test.ts) 与当时的 `chat-composer-model-ui.test.tsx` 共 **15 项通过**，覆盖：

- profile/runtime 明确路由，目录去重，原生不可用项禁选。
- custom别名正确标注当前项，同名模型的其他endpoint不误匹配；mutation仍传原始provider.slug。
- 缺少 revision/generation、返回错误 runtime 时拒绝写入。
- 原生确认前不宣布成功，取消不带 token，确认后才再次请求。
- 模糊网络失败保留同一请求；明确版本拒绝后仅用户重试才读取新版本。
- 导航取消在 fence 读取之后、mutation 之前阻断发送；旧 profile 目录与同 ID 会话的迟到结果不串到新页。
- 新草稿选择只触发本地回调；失败保留可重试选择。
- 搜索、方向键进入候选、确认按钮焦点、取消后恢复搜索、Esc 关闭。

测试只隔离原生传输，不能替代实际服务商切换、真实费用确认、屏幕阅读器与窄屏可见性验收。新增实机证据已分别读取：[模型目录](../evidence/round-07-model-catalog.json)返回188项且无错误；主代理执行同模型原生mutation后，[结果记录](../evidence/round-07-model-mutation.json)显示选择器关闭与成功提示、无错误。该次同模型mutation通过，跨模型/跨服务商切换与费用确认仍 **pending**，浏览器由主代理独占。

## App 集成审核

[App.composer.test.tsx](../../../tests/App.composer.test.tsx) 使用真实 App、路由、ChatView、composer service、ModelPicker 与 conversation controller，隔离启动数据和原生传输。六条业务路径分别验证：

1. `/new` 保留 BOT/filter/query，只进入新草稿，不创建或发送。
2. 已有会话技能按 runtime owner 展开，后端发送展开文字，界面只显示原调用。
3. 技能展开失败保留草稿，不普通发送。
4. 新会话选择模型不写后端配置，发送时 create 附 model/provider。
5. 新会话首个技能失败后保留 created 会话草稿，重试复用 runtime，并要求失败原因可见。
6. 重连改变身份后，迟到的技能展开不能继续提交。

初次六条路径通过后，独立检查发现第 5 条还缺少失败原因可见性：App 先导航到 created，再做 command.dispatch，失败只被已卸载旧 ChatView 接住。新增可见性断言后稳定复现失败，主代理已修复为同连接身份内保留 App 级错误，并增加技能准备阶段的目标会话锁，避免导航后重复发送。修复后六条全部通过；已读取主代理的 [App composer/生命周期/导航回归日志](../evidence/round-07-app-composer.log)，三个文件共 **25 项通过**。没有为增加计数重复运行同一组检查。

## 独立 UX 复核

- composer 的只读复核确认裸 `@BOT` 没有冒充消息路由，尚未支持的 slash 不会普通发送。
- 模型选择为有标题的非模态 dialog，搜索与候选保留键盘入口；确认内容使用后端提供的说明。不存在模型目录时有重试操作，结果未确认时禁止竞争选择。
- 手动命令/技能搜索框缺少候选关联、键盘选项超出可见范围的反馈已由实现者修复；静态确认 aria-controls/aria-activedescendant 与 scrollIntoView 已接入。此处不能替代完整读屏或窄屏验收。
- [输入实机记录](../evidence/round-07-composer-live.json)证明 `/new` 到同profile新草稿、`@file:` 含空格路径正确用反引号插入。引用文件正文实际展开仍待证据，不能以目录或插入成功替代。
- [QA技能即时记录](../evidence/round-07-skill-live.json)确认技能得到预期ACK，但首次短命令显示曾仅为乐观投影。刷新暴露展开体后，工程已复用官方 `@hermes/shared.skillInvocationText` 修复；[修后刷新](../evidence/round-07-skill-refresh-after.json)的history-22821为22字符短命令、expandedBody=false、ACK=true，空泡0且无错误，**刷新投影修后实测通过**。[临时技能](../evidence/round-07-skill-cleanup.json)已按SHA核对删除。即时证据的observer states仍不作为流式判定。
- [custom当前项实机记录](../evidence/round-07-model-current-alias.json)已正确显示原生当前模型的“当前使用”标记。
- 窄屏菜单实测发现的透明底色和长说明已修复。已独立审[最终菜单图](../evidence/round-07-composer-mobile-final.png)，并读取[修后结构记录](../evidence/round-07-mobile-final.json)：白色不透明背景、两行说明限制、390px无横向溢出。完整读屏及其他断点仍未据此标记通过。

最终冻结版本已独立核对[全量JSON](../evidence/round-07-vitest.json)：43文件、432项全部passed，0失败/pending/todo；模型15项与App6项包含在其中，不重复累计。[构建](../evidence/round-07-build.log)中TypeScript与Vite成功，JS bundle 636.78KB、gzip191.33KB，仅有体积提醒。[源码清单](../evidence/round-07-source-manifest.json)120文件已独立逐项重算SHA一致，摘要 `aa35f14d144a321dc664853f0bf6903219abaf370d50dffac3d6987382ac6d54`。本轮发现的菜单与技能刷新缺陷已修复实测，其他LIVE边界仍按[浏览器总报告](browser-verification.md)列明，不宣称正式发布。
