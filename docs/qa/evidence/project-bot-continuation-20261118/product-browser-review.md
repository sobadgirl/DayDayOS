---
_id: 01MA13XNR2MN821A
---
# 项目跨 BOT 继续：独立产品与短窗口复核

2026-11-18，产品角色只读复核。实际用`view_image`查看指定7张截图，并读取下列既有JSON；未打开浏览器、操作应用、执行LIVE或AT。这是对执行者证据的独立解读，不是真人研究。图片与记录对应JS `index-CitDHqiY.js`、CSS `index-Cdqh7oIH.css`的阶段版本；选BOT及选历史后的焦点问题正在修正，本文不代替最终版本验收。

## 产品判断

这组证据支持“当前讨论与材料优先，需要时再查其他BOT”的结构。关闭态没有多出常驻会话清单；查找态能分辨原生项目对话与目录发现，并给出BOT/profile和cwd。1280样例还同时呈现原问题、回复与未发送续稿，所以本轮不只是增加选择器。就这7图未见需要另起布局改动的视觉阻断；完整“选中后继续”仍需修复后的焦点及操作证据。

| 实际查看 | 对当前任务的观察 | 不能由此推出 |
| --- | --- | --- |
| [01 新草稿1280](01-draft-bot-1280.png) | 接收者在聊天身份处可选，项目所属BOT独立可见，材料目录与输入仍在；空态只承诺使用项目目录讨论 | 不能仅凭头像/项目名证明原生绑定或发送成功 |
| [04 发现结果1280](04-discovered-1280.png) | 标题入口按需打开，两个来源标题清楚；候选包含标题、BOT/profile与相同材料目录，未把其他BOT包装成项目owner | 只有一条其他BOT结果，不能替代大量结果、分页和部分失败的可用性验证 |
| [05 恢复后材料与讨论1280](05-resumed-with-file-1280.png) | 材料、同一讨论的请求/回复和续稿同屏；较长标题换行仍可读，owner差异未被摘要截断吞掉 | 截图不证明回复写入，也不证明选择后的自动焦点恢复 |
| [06 普通查找1024](06-picker-normal-1024.png) | 弹层保留两来源、长标题、BOT与路径，当前项有选中标记，输入仍在下方；列表是临时查找空间 | 实际为1024×768，不是有效1024×640；关闭后键盘续写尚不能从开层图判断 |
| [07 沉浸1024](07-immersive-1024.png) | 目录收为窄条，材料与当前讨论并列；请求、回复、owner和续稿可见，没有追加第三份完整会话列表 | 不能据静态图判断普通/沉浸跨挂载的阅读位置或焦点连续 |
| [08 沉浸390材料面](08-immersive-390.png) | 文件/聊天入口可辨，材料正文保持可读而未硬挤多栏 | 此图选中“文件”，聊天隐藏；不能作为390聊天续写通过证据 |
| [09 沉浸390查找](09-picker-immersive-390.png) | 两来源、搜索、关闭、刷新、候选完整身份和目录可读；临时层覆盖消息符合正在查找的任务 | 弹层关闭、实际键盘顺序、软键盘和读屏尚需独立证明，不称全触控或AT通过 |

## 已有记录的支撑与边界

[查找前](return-project-before-search.json)的原项目URL没有chatSession、只有owner项目候选；[查找后](return-project-discovered.json)才出现assistant结果，[原生目录响应](native-directory-live.json)包含同一profile、持久化ID与QA目录。它们与[首发回读](first-send-live-receipt.json)、[重新打开](rediscovered-session-before-focus.json)中的同一ID一致，支持执行者的真实再发现叙述，不能说这些LIVE动作由本复核者执行。[材料与续稿记录](continued-with-file-1280.json)保留相同会话及未发送文字；后续实际再次发送不在本组证据内，也不需要为截图重复调用模型。

[普通1024记录](picker-normal-1024.json)、[沉浸1024记录](immersive-1024.json)均为1024×768；[390材料记录](immersive-390.json)明确editor可见、chat隐藏且草稿仍有值，[390弹层记录](picker-immersive-390.json)为390×844。这组记录均无页面横溢出，但未覆盖1440×900、有效1024×640、物理Mac缩放或软键盘。已有值不等于用户无需重新定位即可继续。

[换BOT记录](draft-bot-switched-1280.json)与[重新选历史记录](rediscovered-session-before-focus.json)的焦点均为BODY，属于已观察到的续写断点，待最终修复结果，不能写成已恢复。Escape诊断中的[未关闭状态](escape-failure-observed.json)没有按键事件记录，[主世界记录](escape-main-world-events.json)事件值为null；[另一调用比较](escape-cdp-comparison-390.json)仍有弹层。这些材料不足以判定成功或产品根因，须由执行者核对事件交付和最终行为；本文不把截图上的关闭按钮代替键盘关闭证据。

## 首批阶段待补的证据

优先补修复后“选择新BOT→直接续稿”和“从目录结果打开原会话→读回/续稿”的焦点与动作链；关闭/取消查找不丢当前对象和输入。短窗口补齐约定的有效1024×640样例，确认长标题下查询入口、候选、关闭和恢复输入可达。大量结果/分页/失败/同ID跨profile继续按实际AUTO或BROWSER分别归属，不以本组少量候选外推。DF-05、CW-01B、真人任务效率和完整AT均未在本复核中关闭。

## 最终版本补充复核

随后实际查看[11 普通工作区1024×640](11-final-work-1024x640.png)、[12 沉浸1024×640](12-final-immersive-1024x640.png)、[14 最终聊天390](14-final-chat-390.png)，本复核累计看10张图。最终JS为`index-DzTzEsH3.js`，CSS仍为`index-Cdqh7oIH.css`；[独立最终工程审计](verification-focus-final.md)与首批1130项版本分别保留，不混写。

- 有效1024×640已补：普通与沉浸都能同时读材料、当前请求及回复，并看到未发送续稿，查找结束后没有留下额外会话清单。标题很长而换行，但BOT与材料owner仍分别可辨。两份[普通](final-normal-1024x640.json)/[沉浸](final-immersive-1024x640.json)记录保相同会话、文件及续稿，无页面横溢出。讨论可用高度仍受多行标题限制；本样例完成任务不代表任意长度材料/回复均同屏。
- 390最终图已由首批“文件面”补成“聊天面”：长标题、聊天BOT、项目owner、请求、回复和续稿均可辨。[关闭后的记录](final-close-390.json)保相同assistant会话、文件路径与`FINAL_CONTINUE_390`草稿，焦点回“切换项目对话”，支持限定关闭按钮恢复路径。
- [普通新BOT选择](final-bot-focus-1280.json)回“选择新对话 BOT”，[普通历史选择](final-history-focus-1280.json)回“切换项目对话”；沉浸1024×640[冲突取消](final-conflict-cancel.json)保assistant原稿，[确认恢复](final-conflict-restore.json)显示default已有稿且焦点在BOT选择入口。390[选owner历史](final-immersive-owner-focus-390.json)/[再选assistant历史](final-immersive-assistant-focus-390.json)都在可见聊天面回到标题入口。这些是执行者JSON中的DOM焦点结果；不是自动聚焦textarea，也不推广至所有导航。进入沉浸本身的记录仍为BODY，未被上述特定选择动作的修复覆盖。
- **DF-06开放：项目对话查找Escape关闭未取得通过。** 核对当前问题ID未占用后登记此新编号；[最终Escape记录](final-escape-normal.json)明确`closed:false`，弹层仍在、焦点BODY。[关闭按钮记录](final-close-normal.json)能回标题并保同会话/材料/稿，但不等于Escape成功。事件交付与产品根因仍未确定，不以AUTO通过覆盖此结果，不称完整键盘或AT通过。

最终产品判断：在已观察的普通/沉浸与短窗口样例中，真实再发现后可核对原问题/回复并继续输入，按需目录发现没有变成常驻信息负担；显式BOT/历史选择的焦点断点已有相应操作记录支持修复。DF-04核心旅程可由主线按原生首发/重新进入查询证据限定判定；本复核不自行宣称执行过这些动作。1440×900、真实Mac缩放、软键盘、读屏、全部错误组合与真人成效仍未在本组复核内验证。后续主线[最终记录](browser-final.md)已完成新QA会话/项目清理与space16交接，独立只读核对的[数据记录](native-session-and-files-final.json)和[项目恢复基线](native-project-cleanup.json)一致；不把该清理动作归为本复核者执行。
