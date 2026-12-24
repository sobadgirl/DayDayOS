---
_id: 01MA13XNP4BAJ94M
---
# 项目跨 BOT 连续工作的最终复验与清理

执行者 root，2026-11-18，ego-browser task space 16，preview 5181。测试和构建完成后才复验；最终在项目清单确认临时项目已移除，独立最后脚本 `finish({keep:[]})` 成功，空间已关闭。

## 版本和证据沿革

[首批真实旅程](browser-first.md)使用 `index-CitDHqiY.js`，已完成唯一一次真实首发与离开刷新后的发现，但暴露新 BOT/历史选择后 BODY 焦点。后续[焦点修复](focus-implementation.md)单独保留 RED/GREEN 证据。

最终为[226 文件清单](source-focus-final.json)，[独立审核](verification-focus-final.md)确认全量 86 文件 **1138/1138**、类型检查与构建通过；preview HTML、`index-DzTzEsH3.js`、`index-Cdqh7oIH.css` 与 dist 逐字节一致。最终浏览器 [picker 状态](final-picker-1024x640.json)和[结束状态](browser-cleanup-final.json)确认实际加载新资产；[浏览器后哈希](source-after-browser.json)为 226/226 无漂移。

首次尝试最终复验时仅跳转同页 hash，仍加载旧 CitDHqiY：`focus-final-cold.json` / `focus-final-bot-observed.json` 属于该旧资产观察，后者明确记录旧 JS；5000ms 等待新焦点超时。随后真正 reload、显式确认 DzTzEsH3 才开始以下最终复验。不能把该工具导航遗漏算作最终源码失败，也不覆盖旧观察。

## 最终实际动作

| 任务 | 实际结果与证据 |
| --- | --- |
| 新草稿换 BOT（普通 1280×800） | 草稿迁移、项目/目录保持，焦点回新的“选择新对话 BOT”；[状态](final-bot-focus-1280.json)。冷初载不冒充用户切换：[冷加载](final-version-cold.json)。 |
| 新挂载项目主动找回 | [查询前](final-before-discovery.json)无 assistant 当前项，主动目录查询后恢复原 assistant stored ID 与两条消息；焦点回新的“切换项目对话”，见[状态](final-history-focus-1280.json)。未重复模型首发。 |
| 目标 BOT 已有草稿（沉浸 1024×640） | 取消保当前 assistant 稿与入口，接受恢复 default 原有稿并回新 BOT 入口；[取消](final-conflict-cancel.json)、[恢复](final-conflict-restore.json)。源稿未覆盖的交叉回读另见首批同流程记录。 |
| 有效短窗口同时阅读和讨论 | 普通、沉浸 1024×640 都显示材料、原问题/回复与续稿；[普通](final-normal-1024x640.json)、[沉浸](final-immersive-1024x640.json)，截图[普通工作](11-final-work-1024x640.png)、[沉浸工作](12-final-immersive-1024x640.png)。 |
| 390×844 沉浸切历史并继续 | 从新稿选 default 历史再选 assistant 历史，两次都回新标题入口，见[owner](final-immersive-owner-focus-390.json)、[assistant](final-immersive-assistant-focus-390.json)。恢复同 ID，填写未发送续稿；[查找层](13-final-picker-390.png)关闭后[聊天与草稿](14-final-chat-390.png)可见。 |
| 关闭查找后回原任务 | 普通与窄屏关闭按钮都移除弹层、焦点回标题、保留当前材料/会话/草稿；[普通](final-close-normal.json)、[窄屏](final-close-390.json)。 |

原生首发仅在首批版本进行一次，user 88/assistant 89，最终删除前再次读取仍只有这两条：[回读](new-qa-messages-before-delete.json)。本轮没有为截图发送第二条提示、没有修改项目文件。初次核心创建/目录协议在焦点补丁中未改变，最终在新版本重新发现与恢复同一原生记录。[证据核对摘要](acceptance-summary.json)逐项核对16个已记录事实，并保留 Escape `false`；这些不是新增应用测试。

## 保留边界

- **DF-06 开放：Escape 的浏览器关闭未取得通过。** 最终普通模式使用 `page.press` 后等待弹层消失仍失败，[记录](final-escape-normal.json)为 `closed:false`。首批多种按键与事件探针也未采得可信交付，根因未确定。AUTO 普通/真实沉浸 wrapper 的 Escape 通过；不能代替 BROWSER。关闭按钮的成功不冒充 Escape 成功。
- 焦点修复限定明确选择 BOT/历史后回同类入口，不自动聚焦 textarea，不声称所有导航或切换模式均已完成键盘交接。DF-05（上下文重试入口卸载的焦点）仍独立开放。
- 真实目录数据仅一页、少量候选；多根分页、部分失败、同 ID 跨 profile 等由隔离 AUTO 支持。目录范围是原生 cwd 字符串过滤，非 realpath/git 归属验证，不等于项目授权或原生项目绑定。
- 本轮视口包括首批 1280×800、1024×768、390×844，以及最终有效 1024×640；没有本轮 1440、实体设备、系统缩放、软键盘或屏幕阅读器完整验证。没有真人研究或效率提升数据。独立产品观察见[复核](product-browser-review.md)。

## QA 清理与保留

1. 在 assistant 这一个新 QA 会话的“会话操作→删除会话”确认页，核对 profile 和 stored ID 后只提交一次。UI 接受并离开该会话；目录查询 total 0，旧 default QA 六条消息 ID 完全相同：[原生清理回读](native-session-cleanup.json)。
2. 只读打开 assistant 原生 state.db，精确新 ID 的 sessions/messages 行均为 0；三份 QA 文件 bytes/SHA 与基线相同：[只读核验](native-session-and-files-final.json)。
3. 删除临时项目登记前，检查 ID、slug、name、root、单一主目录、无 board、创建回执全字段、已有项目与 active ID 未变，再调用原生 `projects_db.delete_project`。清理后整个 default 项目列表和 active ID 与基线完全相同：[项目清理](native-project-cleanup.json)。守卫不宣称原子条件事务；没有删除材料目录、文件或旧 QA 对话。
4. 测试续稿未发送；首批两份新稿通过输入框清空，最终验收结束后 reload 清除内存草稿，[新稿为空](qa-drafts-after-reload.json)。最终项目清单已无临时项目、无输入稿：[浏览器结束](browser-cleanup-final.json)。没有清除用户的全站浏览器存储或认证。

三类交付继续分别维护：实际 app 与启动条件、从产品到证据的项目文档、工具入口及原生契约/浏览器/维护指南。DF-04 核心旅程可按以上范围关闭，不能把 DF-05、DF-06、CW-01B 或完整 AT 一并标为通过。
