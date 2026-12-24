---
_id: 01MA13XN9TFRPGVA
---
# 输入辅助与发送执行修正

用户要求 `/` 候选区分命令与技能，`/model` 在输入时继续补全模型，选择不能立即改变设置；发送后才执行。此前发送 `/model` 后另开选择器、残留旧选择框及拦截 `/reasoning ultra` 都属于本次修复范围。

## 已实现

- 同一个 `/` 弹层按“快捷命令”和“技能”分组，有标题、图标、数量和分隔线；组内保留原生顺序。键盘使用与视觉顺序一致的索引，可跨组选择，标题不参与选择。参数和文件引用不混入这两个分组。
- 输入 `/model` 立即只读加载原生 `model.options`；继续输入可搜索模型与服务商。选项只填入 `/model <模型> --provider <原生服务商标识>`，确保同名模型不会丢失服务商。点击发送或完成补全后按 Enter 才执行。
- 输入 `/reasoning` 使用原生 `complete.slash` 的推理档位候选；发送 `ultra` 等合法强度才执行 canonical `session.mutate operation=reasoning`，保留 request ID 和 revision/generation 校验。真实模型如何使用强度仍由 Hermes 处理。
- 移除旧 `ModelPicker` 及其专用样式和过时测试。模型和推理设置共享提交控制器；普通流程不再另开选择框，只有后端确实要求确认时显示紧凑确认区。
- 成功清除对应命令，失败保稿。编辑后撤回旧的明确失败或未确认操作；结果不明时保留同一请求供核对，不自动重复变更。已有会话缺少 runtime 时明确要求恢复，不能误当新会话成功。
- 首页和新会话命令只暂存本次模型/推理设置；首条真实消息才把它们交给 `session.create`，不修改 BOT 默认值。没有新增持久化业务数据。

## 验证

最终 **44 个测试文件、460 项全部通过**，TypeScript 和生产构建通过。见 [全量 JSON](evidence/command-flow-vitest.json)、[日志](evidence/command-flow-tests.log)、[构建](evidence/command-flow-build.log)。原始第 7 轮 432 项证据保留为历史，未覆盖改写。最终 [源码清单](evidence/command-flow-source-manifest.json)含 122 文件，摘要 `fccbf4b59f4b8a373043bddf3f5643b1e053540a8be7b54e756814c9ab4671f7`。

真实浏览器继续使用 Ego TaskSpace 2、已登录的 Hermes 原生后端。仅在专用 QA 会话中验证设置，未改变用户截图中 PartnerMM 的会话、BOT 默认值或连接凭据。

| 步骤 | 实际结果 |
| --- | --- |
| 命令/技能分组及跨组键盘 | [记录](evidence/slash-groups-browser.json)：按 ArrowDown 跨组后 Enter 插入准确技能，未执行。宽屏和 390px 图已检查 |
| 输入模型与选择 | [记录](evidence/command-flow-model-insert.json)：读取 188 个原生模型；筛选到两个同名模型后选择当前服务商，输入变为完整命令，**mutation 仍为 0、dialog 为 0**。见[截图](evidence/command-flow-model-menu.png) |
| 发送模型命令 | [记录](evidence/command-flow-model-send.json)：发送后一次原生 model mutation，收到成功、输入清空、无选择弹窗或错误。本次选择当前模型验证发送流程，不声称跨模型费用确认 LIVE |
| 推理强度 | [记录](evidence/command-flow-reasoning.json)：8 个原生档位；选择 ultra 不增加 mutation；第二次 Enter 后一次 reasoning mutation 成功、输入清空，无 prompt.submit 或 config.set。见[结果图](evidence/command-flow-after-send.png) |
| 窄屏与状态切换 | [记录](evidence/command-flow-mobile.json)：390px 无横向溢出，无 dialog；新输入清掉上一命令成功提示。已审[模型图](evidence/command-flow-model-mobile.png)与[推理图](evidence/command-flow-reasoning-mobile.png) |
| 最终生产预览 | [记录](evidence/command-flow-preview-smoke.json)：无效模型保留输入并明确报错，改输 `/reasoning` 后旧错误消失、正常显示原生候选。5181 已更新到最终构建 |

范围仍是会话内设置：模型支持已配置目录中的精确项及 `--provider`；全局、单次覆盖、reset 等复杂语义未完整接入。推理显示模式/global 等也没有伪装成强度设置。通用原生命令 dispatch 可能执行工具，不把所有目录条目无区别开放，也不把未知命令偷偷提交给模型。费用确认和结果不明恢复有自动化覆盖，本次未人为制造真实费用或网络故障。
