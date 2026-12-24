---
_id: 01MA13XNWC1J5HRQ
---
# BOT 基本设置实现与验收边界

2026-11-17，需求 R-BOT-07。按用户最新顺序先完成源码、协议/组件测试与 App 集成，浏览器集中验收留到代码稳定后。本记录不表示真实保存或视觉验收已经通过。

## 入口与行为

`BotSettingsPanel` 接口为 `profile`、`request`、可选 `identityKey`、`onDirtyChange`、`onSaved(profile)`。由 App 在 BOT 资料的设置标签中接入；本模块未修改 App/路由。显示名、简介和默认模型均从该 profile 的原生资料读取，profile ID 没有编辑入口，`default` 也只改展示资料。

选择模型只修改草稿；保存时重新读取原生目录验证精确 provider/model。模型费用/策略确认先于任何其他字段写入，取消保留草稿。表单支持取消修改、重读、失败重试、防连点、dirty 通知；切换 profile/身份或卸载会中止后续请求与迟到回调。已发出的原生写入无法撤回，因此离开不被描述为原生撤销。

## 原生依据与保留策略

| 字段 | 原生依据 | 本实现策略 |
| --- | --- | --- |
| 显示名 | `~/.hermes/hermes-agent/tui_gateway/methods_profiles.py:605` 的 `_configure_ui_meta`：按 namespace 替换，`ui_meta_expected_revisions` 可做 CAS，冲突拒绝写入 | `profiles.list` 新鲜读取 `hermes-bots` 全 namespace，保留部门、头像等所有未知字段，只改 `title`；精确 name/profile、原生 revision；只有 title 未变的 namespace 冲突才有限重读重试。无 revision 拒绝保存。 |
| 简介 | `methods_profiles.py:399` → `hermes_cli/profiles.py:908` 的 `write_profile_meta`，仅更改传入 description/description_auto，原生原子文件替换；没有客户端可用的字段 CAS | 先比较最初简介与新鲜值，外部更改则拒绝；仅发送 description。没有编辑的简介保持原字符串，不因另存显示名而隐式裁空格。保存后重读。 |
| 默认模型 | `methods_profiles.py:659` 原生费用/策略确认；`hermes_cli/web_routers/profiles.py:124` 校验模型，并在 `_CONFIG_MUTATION_LOCK` 内重新读 config、调用原生模型赋值、保存 | 只发送精确 model/provider，确认后才带 `confirm_expensive_model`；不上传整份 config、不调用 session.mutate。保留非 model 配置；model 块中的旧 endpoint/auth 项可能按原生服务商切换规则清除，这是原生赋值行为，不由 Lite 复制或猜测。 |
| 身份与数据 | `methods_profiles.py:73` 按 name 解析 profile；list 行的 name、metadata revision 与 model.options 为读取真源 | 每次请求同时固定正确 profile/name；只从列表选精确一条。UI 收到公开设置和必要比较值，不收到 namespace 原文、config、密钥、路径或后台异常原文。 |

**并发边界：**简介、默认模型没有 native expected revision，且三种写入不是一个原生事务。Lite 的提交前检查、窄字段写入和提交后读回可以发现已发生/可观察的冲突，不能保证其他客户端恰在读写之间修改同一字段时具有原子 CAS。简介原生写入也不使用 UI metadata 的同一锁；本轮没有修改 Hermes 后端，不能宣传跨客户端全事务保证。

字段独立保存，部分成功不自动回滚。遇到未知回执、读回不符、已保存部分后的失败，保留草稿并锁住再次保存，要求用户显式重新读取核对。明确且未先成功任何字段的拒绝可以人工重试。重读也可能失败；失败不会解除结果不明的锁。

## 自动化证据

- [settings-final-preflight.log](../evidence/bot-directory/settings-final-preflight.log)：2 文件、26 项通过，开始时间 00:51:39；17 项协议、9 项 UI 生命周期。已把“缺少 metadata CAS”提前到任何模型写之前拒绝，避免可预知的部分保存。此前 [25项日志](../evidence/bot-directory/settings-targeted.log)、[追加未编辑简介回归的26项日志](../evidence/bot-directory/settings-targeted-final.log) 保留。
- [settings-typecheck-final.log](../evidence/bot-directory/settings-typecheck-final.log)：最终 TypeScript 检查结果，单独归档；此前检查也保留。
- 协议覆盖 default 不改 ID、全 namespace 保留、CAS 重读/外部 title 冲突、简介/模型冲突前零写、简介清空窄 patch、同名不同 provider、模型确认先后、未知回执防重、部分保存、明确拒绝重试、真实读回不符、缺 profile/CAS/异常 metadata、离开后停止下一字段写入。
- UI 覆盖取消零写、真实字段与 dirty、模型选择不写、重复点击、失败保稿、unknown 锁与显式重读、原生确认取消/再确认、跨 BOT/身份/卸载迟到隔离、父级刷新失败与原生保存成功分别表述。
- 首次 UI 9 项中 2 项失败：共享 Select 的选项可访问名不含测试假设的空格；简介 label 把提示文本混入字段名称。前者修测试选择器，后者修 `aria-labelledby`/`aria-describedby`，重跑 25 项通过，追加回归后最终 26 项通过。
- 独立只读复核 `/root/scope_completion_audit/bot_settings_review` 完成：核对原生协议、字段保留、确认顺序、unknown/partial锁、防连点、dirty及跨身份迟到保护，未发现确定阻断；没有改源、重复测试或操作浏览器。该结论不扩大为真实数据验收。

尚需 App 集成回归（设置标签/路由/未保存离开、目录同步）与最终集中浏览器验证：修改 QA BOT → 新会话使用新默认模型 → 原生回读 → 恢复原资料。不能以组件测试代替这一真实闭环。
