---
_id: 01MA13XNTB433GCN
---
# MR-02 已知交叠窗口的独立复核

结论：本次确实触发了原失败的可观察事件顺序，而且文件任务没有被聊天尾帧替换。结合修前 RED、修后 AUTO 与同版本产物核验，足以**限定关闭“跨入 compact 前，旧多栏命中的滚轮尾帧覆盖原任务”这一已知缺口**。不扩展为所有尺寸重排或实体触控板手势均已解决。

## 直接证据

独立逐项读取 [wheel-overlap-attempt-1.json](wheel-overlap-attempt-1.json)。本次操作为真实 `mouse.wheel 1800` 后立即调整至 800，再至 390；方法记录明确没有等待滚轮静止，也没有在 wheel 与 resize 之间插入快照/观察。采样只用事件 capture、独立 ResizeObserver 与 MutationObserver；没有逐 wheel 的几何读取探针。前后快照允许正常测量布局。

| 顺序 | 记录的事实 | 支持的判断 |
| --- | --- | --- |
| before | 1440×900，多栏；文件与聊天都可见，焦点在聊天 textarea，草稿已存在 | 不是依赖文件输入焦点选中任务 |
| seq 3–13 | 11 个 trusted、非 ctrl 的 wheel，viewport 1440×900，`data-compact=false`，路径均含 editor；坐标始终 627/491 | 用户正在滚动材料 |
| seq 14 | trusted wheel，viewport 已为 800×700，`data-compact=false`，路径改为 chat；同坐标，deltaY≈70.833 | 原“尺寸已变、旧多栏仍命中另一面板”的尾帧被真实捕获；不是本次未碰到竞态 |
| seq 15 | 焦点转到 editor，viewport 800，compact 已为 true | 焦点转移发生在尾帧之后，不能反向解释成此前主动点选文件 |
| seq 16 | 属性通知读取到 compact true，tree/chat 为 hidden | 提交后的单面布局保留了 editor，没有被 seq 14 覆盖成 chat |
| seq 17–18 | 独立 RO 依次报告 800、390 | 尺寸变化继续完成 |
| after | 390×844，仅 editor 可见；正文有 TC-08 标题及两段线索，标题距阅读视口顶部约 29.34px；无横向溢出 | 用户仍在材料阅读任务中，正文可达 |

前后 hash 完全相同，聊天草稿仍为“滚动材料后立即缩窄，继续当前任务，不发送。”。最后焦点位于可见“文件预览”区域，没有落在隐藏聊天输入框。事件序列中没有新的 pointer、keyboard 或 touch 操作替换任务。

原失败同样是 11 个 editor wheel 后追加 1 个 chat 尾帧，随后窄屏仅 chat 可见。本次保留了这一关键交叠，却得到 editor 可见的结果；这是与原失败有直接可比性的 BROWSER 复验，而不是只验证“先等手势结束再缩窄”。[原失败诊断](../task-continuity-20261118/immersive-wheel-diagnosis.md)

## 结论的边界

- 事件记录的 `at` 是捕获时刻，`eventTime` 是事件自带时间；二者不等于输入设备的原生手势阶段。独立 RO/MO 的时间不等于 React 内部回调或精确 commit 开始时间，本文不作这种推断。
- 本轮没有在 wheel 和 resize 之间记录阅读块，因而可以确认最终仍能读到 TC-08、任务与草稿保留，不能单靠这份 JSON 宣称 resize 前后同一文字的像素偏移完全相同。
- 本修复不拦截默认滚动。记录证明 chat 尾帧未改写有效任务，不证明该尾帧绝未影响另一旧栏内部的 scrollTop。
- 宽屏到宽屏重排、所有设备与浏览器、实体触控板惯性、软键盘和 AT 不在此结论内。`trusted=true` 表示浏览器真实输入事件，不等于完成实体设备研究。
- 立即继续阅读、明确切换聊天后再缩窄的操作由根 Agent 补充记录；不能从此 JSON 的未执行动作推定结果。

生产范围、11 项修前/修后回归及 39 项组合检查见[实现诊断](workspace-wheel-diagnosis.md)；216 文件冻结与当前预览/构建一致性见[独立产物审计](verification-audit.md)。原始失败与 RED 均保持原状态。
