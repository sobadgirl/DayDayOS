---
_id: 01MA13XNNHWSDDXA
---
# 部门切换的三项隔离复现

2026-11-17，Hermes Lite 0.1.0，Node 22.22.3。用项目本地 Rolldown 在内存中编译当前 DepartmentManager，连同真实 Select 和 department-service 在 JSDOM 渲染。Testing Library 操作界面。传输替身只允许 profiles.list 与 profiles.configure，对写入校验被移动 BOT 的原生元数据版本。以下为 AUTO 结果。复现期间没有向 Hermes 发起业务写入。

## 可复测步骤与观察

准备三个 profile，每人的 ui_meta_revisions['hermes-bots'] 从 1 开始。worker 属于 A，display_name 为空，ui_meta['hermes-bots'].title 为“产品助理”。dev-1 和 dev-2 分别属于 ID 为 b 和 c 的两个“交付部”，各一人。移动表单从 worker 打开，使用 initialAction="move" 和 initialProfile="worker"。profiles.list 返回当前名单的深拷贝，profiles.configure 仅更新指定 profile 的命名空间并递增版本。

| 检查点 | 操作与实际结果 | 修复后应观察到 |
| --- | --- | --- |
| BOT 身份 | 等名单加载完成。抽屉标题为“移动 worker”。目录的适配器对同一行优先取 title，显示“产品助理”。历史原生回读中也有 display_name 为空但 title 有值的 BOT。 | 卡片、移动标题和完成结果使用一致的显示名，提交仍指向原 profile ID。[目录取名](../../../../src/services/gateway/domain-api.ts)第 165–174 行，[抽屉名单取名](../../../../src/features/bot-directory/department-service.ts)第 33 行，[原生样本](../bot-directory/final-rpc-profile-readback.json)第 130–133 行。 |
| 同名目标 | 展开“目标部门”。三个选项的 textContent 依次为“未分组（移出部门）”“交付部1 位成员”“交付部1 位成员”。后两项对应不同 ID，用户看到的名称和人数完全相同。 | 加入能识别具体部门的提示，例如成员名。用两个同名、同人数部门验收，选项可区分，显式确认后仅写所选 ID。旧版 `DepartmentManager.tsx`第 149 行（[现行就地编辑器](../../../../src/features/bot-directory/BotGroupPicker.tsx)）。 |
| 目标在确认前解散 | 在上述选项中选第一个“交付部”（b），此时客户端写入为 0。模拟另一客户端把 dev-1 移出 b 并递增其版本。断言此刻 b 已无成员。点击“确认移动”，抽屉提示“已保存 1 个 BOT 的部门归属。”，记录到一次 worker → b 写入，b 再次出现，唯一成员变成 worker。 | 提交前已消失的目标应提示重新选择，目标变更后该次写入数为 0。测试分别延迟确认和模拟事后刷新，区分提交前变化与原生跨 profile 事务能力。旧版 `DepartmentManager.tsx`第 107–115 行（[现行就地编辑器](../../../../src/features/bot-directory/BotGroupPicker.tsx)），[移动服务](../../../../src/features/bot-directory/department-service.ts)第 88–105、142–145 行。 |

## D04、D10 的证据边界

- **D04 部门 A 与 B 之间移动。** 现有抽屉连续测试用不同名称的部门，覆盖选择不写、确认后单一归属、最后一名成员移出后原组消失。目录测试确认同名不同 ID 会分组显示。两者都没有验证同名同人数时目标可辨，也没有从 App 真实卡片起步做刷新、返回、移回。现存部门协议测试第 53 行还允许将 BOT 直接移到夹具中原先没有成员的目标。[连续抽屉测试](../../../../tests/DepartmentManager.test.tsx) · [同名分组测试](../../../../tests/BotsView.test.tsx) · [部门协议测试](../../../../tests/bot-departments.test.ts)
- **D10 完整往返。** 可查原生起始名单、改名时的 A/B 状态和最终清理后三名 BOT 归属为空，另有抽屉截图和键盘组件断言。找到的证据未按同一 BOT 串齐 A→B→刷新/返回→移回的各步原生读回，也未记录完整旅程在官方端和 390px 键盘下各自的结果。原矩阵有这些验收动作，F1 汇总可追溯其中一部分。[场景矩阵](../../customer-acceptance/test-matrix.md) · [原始名单](../bot-directory/departments-baseline.json) · [中间快照](../bot-directory/departments-renamed.json) · [最终回读](../bot-directory/final-rpc-profile-readback.json) · [F1 验收](../../customer-acceptance/final-gates.md)
