---
_id: 01MA13XNHHGFE70H
---
# 阅读位置连续性：定向证据与边界

最终 AUTO：`reading-position-targeted.log/json`，7 文件 81/81 通过，其中新 `task-continuity-scroll.test.tsx` 17 项。`reading-position-typecheck.log` 无类型诊断。没有执行浏览器或全量测试。

## 真实实现

- 共享纯布局 helper `reading-layout-anchor.ts` 选取当前可见的最内层段落、列表项、源码行等 DOM 块，保存其视口偏移；长块在文本未改变时保持块内相对进度。它不把整篇 Markdown 当一块，不推断消息材料边界，也不承诺字级精确位置。块正文变化时不用旧比例。
- `useMessageReadingScroll` 观察当前已挂载消息区域的有效宽高。原本跟随最新才在尺寸变化后贴底；阅读状态恢复块附近。隐藏/零尺寸不覆盖旧锚点；先发生 scroll、后发生 ResizeObserver 时，先用旧锚点协调布局，再接收新的用户位置。用户 wheel/touch/滚动键发生在新尺寸时先协调旧位置，随后真实滚动可以成为新位置。
- `ChatView`、`GroupChatView` 对程序追底/旧页补偿同步记录位置；布局滚动直接退出，不触发旧页加载或把普通手动阅读重新判为跟随。既有显式展开/收起锚点和待定 prepend 基准保持协同。身份变化清空旧锚点。
- `FileEditor` 的阅读模式按实际 Markdown 块恢复，源码模式给原文逐行加内联 span；CRLF 和末尾换行的 DOM textContent 与原文一致。草稿和保存通道没有改动。
- 编辑 textarea 保持草稿和选区；初次隐藏挂载在首次有效显示时恢复共享选区，后续尺寸变化不重设新选区。只有当前焦点所在的 textarea 会用临时、aria-hidden、不可聚焦、纯文本镜像测量活动选区端，调整其内部滚动使 caret 可达；不移动焦点、不改 value/selection、不保存、不记录原文。无法取得有效几何时不声称精确位置。
- 工作面板的真实操作意图由另一路 WorkspacePanels 变更负责。本模块的程序滚动不发送面板选择或导航操作。

## 保留的失败与修正

1. `reading-position-first.log/json`：新增前 11 项，9 失败 / 2 通过；失败对应原实现缺少尺寸重排后的消息/文件块恢复及最新位置保持。之后 3 文件 34/34 通过保留在 `reading-position-second.log/json`。
2. 扩大集成首轮 `reading-position-integration-first.log/json`：75 通过 / 5 失败。4 项既有 scroll fixture 只提供高度，宽度为 jsdom 默认 0，新零尺寸保护因此拒绝把它当可见区域；仅补 fixture 的正 clientWidth，保留行为断言。另 1 项新测试错误地要求 textarea DOM value 保留 CRLF；原生 textarea DOM 会归一化为 LF。改为验证 source 的完整 CRLF textContent、编辑文本、取消后原文不变且不保存，没有更改生产文本转换。
3. `reading-position-integration-second.log/json`：80 通过 / 1 失败。群聊 fixture 首次有效量测已执行默认贴底，却随后仅触发 scroll 而未改变位置来模拟用户上翻。补真实 wheel 意图和 scrollTop=0，保留“不被新消息拖回底部”的原断言。
4. `reading-position-typecheck-first.log`：FileEditor 联合 DOM 类型的 keydown listener 参数不满足 EventListener 重载；已改为 Event 参数并在确定的 keydown 注册点读取 KeyboardEvent.key。最终类型检查通过。

现有共享文件状态、Markdown/源码切换、跨普通/沉浸的草稿与选区定向检查也在最终 81 项中通过。位置与 caret 的真实浏览器几何、软键盘和辅助技术结果须引用各自证据，不能用 jsdom 的几何替身冒充 LIVE/BROWSER/AT。
