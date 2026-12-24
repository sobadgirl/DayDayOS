---
_id: 01MA13XNTMZ5RPF1
---
# MR-02：跨入单面布局之前的滚轮尾帧

状态：生产实现与定向 AUTO 已完成；BROWSER 已实际捕获原交叠顺序并通过，已知“跨入 compact 前的旧栏尾帧覆盖任务”缺口可限定关闭。[独立事件复核](wheel-overlap-review.md)说明证据与边界，原 RED 不改写。

## 复现和修复范围

上轮 [原始失败和事件诊断](../task-continuity-20261118/immersive-wheel-diagnosis.md) 已证明滚轮尾帧实际命中 chat 并覆盖 editor 任务。原失败截图和 JSON 保留，没有改写成测试噪声。

本轮只封闭一个明确窗口：工作区实际宽度已小于 compact 阈值，但 React 还在呈现原多栏时，落到另一旧栏的 wheel 不应替换已有合法任务。处理事件时读取容器几何、当次身份及可用面板；在现有 `setInteraction(previous => …)` 更新队列内，根据前一合法候选判断。这样也涵盖文件 wheel 尚未 commit、随后在同一 React batch 中缩窄并收到 chat 尾帧的顺序。不新增任务状态 ref 或持久化记录。

点击、键盘、触摸开始、明确 show、已提交身份/路由仍优先。隐藏、显式收起或不可用面板不能因事件复活；实际零宽容器的 wheel 不记为任务。宽屏中新的合法 wheel 继续正常选择面板。没有 150ms 等待、去抖、全局手势锁或 `preventDefault`，没有重发/转发滚轮。

## AUTO 证据

- [修前日志](workspace-wheel-first.log) / [修前逐断言 JSON](workspace-wheel-first.json)：新文件 11 项，3 通过、8 失败。
- 8 个失败为：尾帧先于 RO、同批次的两种 RO/wheel 顺序、pointer/keyboard/touch 新意图后旧栏尾帧、明确 show 后尾帧、不可用面板以后恢复时错误复活。失败均保留原断言；没有延长 timeout 或重复点击。
- [修后定向日志](workspace-wheel-targeted.log) / [修后逐断言 JSON](workspace-wheel-targeted.json)：`workspace-wheel-transition` 11 项、`WorkspacePanels` 6 项、`workspace-continuity` 22 项，共 3 文件 39/39。
- [类型检查](workspace-wheel-typecheck.log)：`npm run typecheck` exit 0。

回归另确认：compact 提交后的隐藏栏事件不切面；放宽后无需等待/点击即可从文件改为滚轮读聊天；A→B→A 不恢复旧任务；显式收起后尾帧不复活文件。原草稿节点和值保持。

## 本轮 BROWSER 当前结果

[无静止等待的原操作复验](wheel-overlap-attempt-1.json)先记录 11 个 1440 宽度的 editor wheel，随后确有一个 viewport 已为 800、data-compact 仍为 false 的 trusted chat 尾帧（同坐标，deltaY≈70.833）。之后 DOM 进入 compact，chat 隐藏，最终 390 宽度仅 editor 可见，材料 TC-08 可读、原草稿和 hash 保持。此次真实触发了已知窗口，并未被尾帧改写任务；支持限定关闭本修复针对的缺口。

复验没有在 wheel 与 resize 之间等待静止或插入观察；采样采用事件 capture、独立 RO/MO，不将其通知时间冒称 React 内部提交时刻。详见[独立复核](wheel-overlap-review.md)。

## 尚未证明的边界

这不是原生手势开始/结束识别器，不宣称已解决所有宽屏到宽屏重排、真实触控板惯性、OS 缩放或设备组合。程序也不拦截原生默认滚动，因此定向测试证明任务选择不被覆盖，不证明浏览器尾帧绝不会滚动另一旧栏的内容。

本次无静止等待的 BROWSER 已捕获 viewport/data-compact/命中面板及其后 RO 宽度与可见任务；不是仅“滚轮结束后再缩放”通过。立即继续材料和明确切回聊天的后续动作另行记录，不由当前序列推定。原生滚动结束事件也不能作为无条件锁释放：CSSOM View 草案说明没有发生位移时不产生 scrollend，且完成条件涵盖手势和待处理滚动。这里未采用这类锁。[规范依据](https://drafts.csswg.org/cssom-view/#scrolling)
