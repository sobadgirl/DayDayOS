---
_id: 01MAP4ZWY4C93RNK
---
# DayDayOS 1.0 发布前双视角用户体验审查报告

- **审查日期**：2026-12-24
- **审查对象**：DayDayOS（`http://127.0.0.1:5180/` Vite 开发服务，代理至 `127.0.0.1:9120` 网关）
- **审查方式**：`ego-browser` 全站多视口实机走查 + 135 张原始截图 + 13 批次双视角独立子审查 + 24 张标注图 + 关键缺陷只读源码根因核验
- **双视角角色**：
  - **小陈（普通小白用户）**：非技术背景，不熟悉 Hermes / profile / cwd / MCP / YAML / ULID / dbase / cron 等概念
  - **林总监（资深 UX 专家）**：从信息架构、Nielsen 可用性原则、微文案、可点击暗示、渐进披露、使用连贯度、审美细节、响应式与容错防呆等维度评估
- **核心目标**：判断产品是否具备正式发布 1.0 版本的条件，并给出可落地的修复与优化路线图。

> **性质说明**：本次为**纯只读体验审查**，未修改 `daydayos/src/` 或 `~/.hermes/hermes-agent` 任何代码。

---

## 一、总体评估与 1.0 发布结论

### 发布结论：**暂不建议直接发布 1.0（No-Go → 修复 8 项 P0 与核心 P1 后有条件放行 Go）**

DayDayOS 的**视觉底子与内容排版能力已经达到 1.0 水准**（暖米白 + 陶橙品牌色系、Markdown 实时排版、HTML/PDF 查看器、克制温暖的安全承诺文案，且全站走查零 HTTP 4xx/5xx 资源报错）。  
但目前存在 **8 项明确阻断发布的 P0 缺陷**（串文件编辑弹窗、跨路由/Tab 弹窗滞留、`.dbase` 看板/画廊裸露 `[[...]]` 与 `null`、BOT 工作台窄井破框、花名册 46 张卡片会话计数全卡转圈、1024×640 沉浸区三栏崩坏、390×844 手机 Hub 退出按钮被裁切），以及一批影响信任感与安全感的 P1 问题（回收站双实心橙撞色、侧栏重复会话双高亮、上下文用量算数差 27.9k、连接管理空态互相踢皮球、满屏开发术语与本机绝对路径）。

### 六维体验评分（1–10 分，13 批次算术均分）

| 体验维度 | 平均分 | 简要判断 |
| :--- | :---: | :--- |
| **界面美观度** | **6.9 / 10** | **最强项**：暖奶油底色、陶橙主色、圆角卡片、Markdown 排版、HTML/PDF 预览质感出色；主要扣分在溢出破框、原生滚动条、残影横线与零散脏数据。 |
| **操作按钮** | **5.5 / 10** | 主 CTA 醒目，但无标签孤立小图标多、回收站双橙撞色、连接页控件不统一、`⋯` 与右键菜单缺少关键动作或防呆层级。 |
| **使用连贯度** | **5.4 / 10** | 跨路由弹窗滞留、引用文件芯片跨文件残留且无 `×`、连接页互相踢皮球、会话计数长期转圈、主标题字段跨视图丢失。 |
| **功能布局** | **5.3 / 10** | 三栏骨架清晰，但 `1920` 工作台窄井浪费留白、`1440` 左栏过宽挤残表格、`1024` 沉浸区崩坏、`390` 手机顶栏占屏近半且横向溢出。 |
| **提示语文案** | **5.2 / 10** | 安全安抚文案写得好，但全站裸露 `Hermes`/`profile`/`MCP`/`ULID`/`cron`/`providers.json` 与绝对路径，并存在事实错误提示与术语混用。 |
| **新手上手度** | **4.8 / 10** | **最弱项**：小白在首屏工作位置、BOT 工作台英文与路径、空群创建、隐藏点文件、`.dbase` 工具栏图标及 `Hub` 定位处频繁卡壳。 |
| **综合均分** | **5.5 / 10** | **视觉已接近 1.0，但可用性、防呆与新手友好度尚未达到公开发布门槛。** |

#### 分模块评分明细

| 批次 | 覆盖范围 | 提示语 | 操作按钮 | 功能布局 | 连贯度 | 美观度 | 新手上手 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| A | 首页、下拉与命令菜单、侧栏、404 | 5.0 | 5.5 | 5.0 | 5.5 | 7.5 | 4.5 |
| B | BOT 花名册、标签/新建、工作台主Tab | 4.5 | 4.5 | 4.0 | 4.5 | 6.5 | 4.0 |
| BC1 | BOT 预览名片、定时任务、连接管理 | 4.5 | 5.5 | 4.5 | 5.5 | 6.5 | 4.0 |
| BC2 | 文件菜单、双折叠表、公式 README | 5.5 | 6.0 | 6.5 | 5.5 | 6.5 | 5.5 |
| C | 对话列表、单聊、群聊、上下文弹层 | 5.5 | 5.5 | 6.0 | 5.5 | 7.0 | 4.5 |
| D | 项目清单、项目主页/文件、Hub | 5.5 | 5.5 | 6.5 | 5.0 | 7.5 | 5.0 |
| E | 沉浸区、编辑/阅读/源码、回收站 | 5.5 | 5.5 | 6.0 | 6.0 | 7.0 | 5.5 |
| F | 多格式查看器、SourceEditPrompt | 5.5 | 5.5 | 5.5 | 5.0 | 7.0 | 5.0 |
| G1 | 看板与 `1280×800` / `1024×640` | 6.0 | 6.5 | 5.5 | 6.0 | 7.8 | 5.0 |
| G2 | `390×844` 手机端全模块 | 5.0 | 5.0 | 3.5 | 5.5 | 6.5 | 4.5 |
| H1 | `.dbase` 看板/画廊/公式/筛选/设置 | 4.5 | 5.5 | 5.0 | 4.5 | 5.5 | 4.0 |
| H2 | 目录选择器、音视频、标签右键、手机抽屉 | 5.5 | 5.5 | 5.0 | 5.5 | 6.5 | 5.0 |
| X | 补采复核（回收站/花名册/沉浸三栏） | 5.5 | 5.0 | 5.5 | 5.5 | 7.8 | 5.5 |

---

## 二、值得保留的核心亮点（客观公平）

1. **视觉与品牌气质高级**：暖米白背景、圆角白卡与陶橙主色统一克制，在 `1440`/`1920` 桌面端远超一般开发者工具。
2. **Markdown 实时排版与 HTML/PDF 查看器出彩**：多级列表（`1. → a. → i.`）、悬挂缩进、引用块、复选框美观清晰；HTML 预览支持桌面/手机/全屏切换，PDF 阅读工具栏完整。
3. **诚实克制的安全承诺文案**：「不会移动或删除文件」「关闭页面也会保留」「仅统计已加载消息」以及格式限制说明都非常能建立信任感。
4. **对话细节有巧思**：折叠的「思考过程」汇总句干净利落，首页输入后快捷词标签切换自然。
5. **部分定时规则已人话化**：`每天 03:00` 可读性很好（只需把月度/季度规则也补齐）。
6. **基础工程稳定性良好**：全站走查期间 **0 个 HTTP 4xx/5xx 资源请求报错**。

---

## 三、双视角核心体验对话精选（小陈 ↔ 林总监）

### 1. 首页与侧栏
- **小陈**：「一打开首页挺好看的，像高级笔记本。但左边 `personal-assistant` 和下面 `其他对话` 怎么列出了一模一样的 5 条聊天？还有点『工作位置 → 自定义目录』要我自己手敲 `/Users/...`，没有选择文件夹按钮吗？」
- **林总监**：「侧栏重复是真 Bug（根因在 `App.tsx:523` 与 `quickAccessGroups` 未去重）；另外向上弹出的模型菜单和 `/` 命令菜单都顶破视口上沿被裁掉了，BOT 下拉按 `Esc` 也关不掉。这些都是第一印象的硬伤。」

### 2. BOT 花名册、工作台、定时任务与连接管理
- **小陈**：「46 个助手的卡片颜值很高，但『会话』那一列全在转圈圈。点进技能页，那个黑色『查看详情 >』按钮直接穿出卡片外边了！而且基本设置弹窗切到后面三个 Tab 居然还死死盖在屏幕上，它还跟我说人格文件去『文件』里改，结果是空的！」
- **林总监**：「这一块集中了 3 个 P0：容器锁死在 ~540px 窄井、弹窗只设 `true` 不设 `false`、花名册会话计数缺批量聚合和超时降级。再加上连接管理的『已安装』和『发现』互相踢皮球，以及裸露 `0 3 1 1,4,7,10 *`，非技术用户到这基本会放弃。」

### 3. 单聊与群聊
- **小陈**：「聊起天来画面很舒服，但我点右上角看上下文用量，加起来的数 274.7k 和标题 302.6k 对不上啊！而且列表里 10 条对话有 8 条都叫『未命名会话』，还有一条叫 `ping`。点会话操作菜单还把右边栏盖住了。」
- **林总监**：「数字对不上是最伤信任感的问题（差额 `27.9k` 须解释或对齐口径）；会话详情和操作菜单不互斥、默认自动标题缺失、群聊创建规则反直觉，都需要在 1.0 前理顺。」

### 4. 项目清单与 DayDayOS Hub
- **小陈**：「新建项目时我没点完就切去 Hub，结果那个新建弹窗跟着我跑到 Hub 里还盖着屏幕！而且 Hub 页面上居然有两个长得一模一样的『退出登录』按钮，旁边还有一堆 `providers.json`、`owner`、`private`、`Tokens`，我都不知道 Hub 是干啥的。」
- **林总监**：「跨路由滞留弹窗（`App.tsx:163/1692`）是典型的 P0 状态清理遗漏（注：实测 `Escape` 可以关闭该弹窗，但切路由不会）。另外 Hub 缺一句白话定位说明，且文档里也未同步 Hub。」

### 5. 沉浸工作区、回收站与多格式查看器
- **小陈**：「我明明在改 `03-配置.json`，弹出来的确认框却写着『11-网页.html』，而且最亮的橙色主按钮居然是『仍要编辑』，吓死我了！去回收站看更吓人，『清空回收站』和『关闭』两个按钮一模一样都是亮橙色！」
- **林总监**：「`SourceEditPrompt.tsx:32` 用了 `createPortal` + 常驻隐藏 Tab（`ResidentTabEditors`），导致上一个文件的弹窗串台（P0-01）。回收站双橙撞色是极高危的防呆失误，必须立刻改成红色描边危险按钮放左下角。」

### 6. `.dbase` 多维数据库（看板 / 画廊 / 公式 / 筛选）
- **小陈**：「表格视图挺好看的，结果我一切到看板和画廊，卡片标题全变成 `[[文件类型样例/25-关联数据库/项目/客户回访|客户回访]]` 这种代码，空白卡片还直接写着 `null`！我想改个筛选条件，它居然写着『请在源码里修改』！」
- **林总监**：「这是核心数据体验的双重 P0（且违背了 2026-12-22 去除 `[[...]]` 语法的决策）。再叠加筛选弹层向左越界 320px 挡住文件树、设置弹层腰斩『状态』项，普通用户在这里几乎寸步难行。」

### 7. 响应式适配（1280×800 / 1024×640 / 390×844）
- **小陈**：「换成小屏笔记本（1024×640）进沉浸模式，中间正文被挤成一条缝，『文档 ID』竖着一字一行掉下来。手机上（390×844）更离谱，Hub 页右边的『退出登录』直接被裁掉一半，沉浸模式光顶栏就有七层，占了快一半屏幕！」
- **林总监**：「1024 和 390 是两个必须补课的断点：1024 下沉浸模式应默认折叠至少一侧栏；390 下必须做真正的移动优先顶栏收纳与横向防溢出处理。」

---

## 四、8 项 P0 阻断发布缺陷（必须全部修复）

| 编号 | 归并来源 | 模块 | 现象与用户影响 | 已核验源码根因（只读） | 标注图证据 | 修复方案与验收标准 | 工作量 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| **P0-01** | `F-01` | 沉浸模式 / 防误改弹窗 | 编辑 `03-配置.json` 时，`SourceEditPrompt` 弹窗却显示上一个隐藏标签的文件名 `11-网页.html`（`.html`），严重误导用户以为在改错误文件。 | `daydayos/src/components/SourceEditPrompt.tsx:32` 使用 `createPortal(..., document.body)` + 无条件 `showModal()`，导致常驻隐藏 Tab（`ResidentTabEditors`）把旧弹窗泄漏到当前视图。 | [16-source-edit-prompt-p0-annotated.png](annotated/16-source-edit-prompt-p0-annotated.png) | 仅在当前激活 Tab 内挂载/打开弹窗，切 Tab 时卸载或关闭；**验收**：在多标签间切换并触发源码编辑确认时，文件名与当前激活标签 100% 一致。 | S |
| **P0-02** | `D-01` + `B-02` | 项目 / BOT 工作台 | 跨路由或跨 Tab 后模态弹窗未关闭：`ProjectCreateDialog` 在切到 `#/hubs` 后仍遮挡屏幕；BOT `基本设置` 切到定时任务/连接管理/发现后仍覆盖页面（注：`Escape` 可关闭 `ProjectCreateDialog`）。 | `daydayos/src/app/App.tsx:163, 1692` 仅在断连/登出/手动关闭时重置 `creatingProject`；`daydayos/src/components/BotProfileView.tsx:69-71` 仅在 `activeTab === 'settings'` 时 `setSettingsOpen(true)`，切走时从未置 `false`。 | [14-project-modal-stuck-annotated.png](annotated/14-project-modal-stuck-annotated.png)<br>[07-bot-settings-error-annotated.png](annotated/07-bot-settings-error-annotated.png) | 在路由变化和 Tab 变化时统一自动关闭弹窗（或将弹窗状态绑定到路由/Tab 生命周期）；**验收**：打开任意弹窗后切换路由/Tab，弹窗立即关闭、无残留遮罩。 | S |
| **P0-03** | `H-01` + `H-03` | `.dbase` 数据库 | 看板与画廊视图选错主标题字段（用了 `项目` 而非 `名称`），且直接裸露原始 `[[文件类型样例/25-关联数据库/项目/客户回访\|客户回访]]` Wiki 链接源码（违背 2026-12-22 去除 `[[...]]` 决策）。 | 关联字段渲染与主列推断未与表格视图对齐，直接输出原始字符串。 | [19-dbase-kanban-p0-annotated.png](annotated/19-dbase-kanban-p0-annotated.png) | 看板/画廊统一沿用表格的主标题字段（`名称`）；所有关联值渲染为可读短名称芯片（去掉 `[[...]]` 与路径前缀）；**验收**：看板与画廊卡片均显示可读名称，无源码字符。 | M |
| **P0-04** | `H-02` + `H-04` | `.dbase` 数据库 | 看板与画廊的空值卡片直接显示字面量 `null`。 | 空值渲染未做兜底格式化。 | [19-dbase-kanban-p0-annotated.png](annotated/19-dbase-kanban-p0-annotated.png) | 统一空值格式化 helper（显示 `未命名` 或 `—` 浅灰占位，严禁出现 `null`/`undefined`）；**验收**：所有视图均无裸露 `null`。 | S |
| **P0-05** | `B-01` + `B-06` | BOT 工作台 / 技能 | `1920×974` 下工作台主内容区被锁死在 ~540px 窄井中，浪费大量两侧留白；两列技能卡片底行按钮总宽超卡，黑色 `查看详情 >` 被截断成 `查看详` 或直接捅出卡片外。 | 固定窄容器宽度 + 卡片底部 3 按钮缺少 `flex-wrap`/`min-w-0`。 | [06-bot-skills-overflow-annotated.png](annotated/06-bot-skills-overflow-annotated.png) | 放宽工作台主容器至 `max-width: 1120px`（`padding: 0 32px`）；技能卡底行最多保留 2 个轻量操作（其余收进 `⋯` 或详情页）并加防溢出样式；**验收**：`1280`/`1440`/`1920` 下无破框、无截字。 | M |
| **P0-06** | `B-03` + `BC-04` + `X-04` | BOT 花名册 / 名片 | 46 张 BOT 卡片的「会话」数量全部长期处于 spinner 转圈态（2.6s 后仍 `spinners: 46`）；名片弹窗中 `普通会话` 滞留 `读取中`。 | 逐卡慢查询或缺少批量聚合与超时降级。 | [05-bots-directory-annotated.png](annotated/05-bots-directory-annotated.png) | 后端提供花名册会话计数批量聚合/缓存接口；前端加载用浅灰骨架占位，超 3–5s 降级为 `—` 或可重试提示；**验收**：进入花名册 1.5s 内显示真实数字，无满屏转圈。 | M |
| **P0-07** | `G-01` | 小屏 `1024×640` 沉浸区 | `1024×640` 下三栏同时展开，中间正文区被压缩到仅 ~170px：`文档 ID` 竖向逐字换行、`源码` 被裁切、`已解决` 消失、正文无法阅读。 | 缺少窄桌面断点下的默认折叠规则或最小栏宽约束。 | [21-small1024-immersive-p0-annotated.png](annotated/21-small1024-immersive-p0-annotated.png) | 在 `<1200px` 视口下默认折叠左侧文件树或右侧对话栏（改为滑出抽屉），确保中央文档区 `min-width >= 560px`；**验收**：`1024×640` 下正文完整可读、工具栏无裁切。 | M |
| **P0-08** | `M-01` | 手机 `390×844` Hub | 手机端 Hub 账户栏横向溢出，右侧 `退出登录` 按钮被裁切出视口右边界。 | 账户栏横向 `flex` 未换行或缺少移动布局适配。 | [22-mobile390-hubs-p0-annotated.png](annotated/22-mobile390-hubs-p0-annotated.png) | 窄屏下改为上下堆叠或允许操作按钮换行至第二行，检查全站 `390px` 下 `scrollWidth <= innerWidth`；**验收**：所有按钮完整可见且触控热区 `>= 40px`。 | S |

---

## 五、高优 P1 问题清单（按主题归类）

### A. 安全感与防误操作
| 编号 | 模块 | 问题摘要 | 标注图/截图证据 | 修复建议 | 工作量 |
| :--- | :--- | :--- | :--- | :--- | :---: |
| `X-01` | 回收站弹窗 | 「清空回收站」与「关闭」同为实心橙色主按钮，极易手滑误清空。 | [17-immersive-trash-annotated.png](annotated/17-immersive-trash-annotated.png) | 「清空回收站」改为红色描边次按钮移至左下角，「关闭」改中性灰描边放右下角，补右上角 `×` 与二次确认。 | S |
| `D-02` / `F-08` | Hub | 页面上出现两处长得一模一样的「退出登录」按钮，易误操作且混淆作用域。 | [15-hubs-view-annotated.png](annotated/15-hubs-view-annotated.png) | 区分账号级与服务级退出（合并为一处或明确写「退出 Hub 账号」），弱化为次级按钮并加确认。 | S |
| `F-02` | 防误改弹窗 | `SourceEditPrompt` 把高风险「仍要编辑」做成橙色主按钮，缺少「让 AI 帮我编辑」。 | [16-source-edit-prompt-p0-annotated.png](annotated/16-source-edit-prompt-p0-annotated.png) | 主按钮改为「返回安全模式 / 让 AI 帮我编辑」，「仍要直接编辑源码」降级为中性/警示次按钮。 | S |
| `A-08` | 侧栏右键 | 快速访问项目右键菜单缺少「取消固定」，只有红色「删除项目…」，且遮挡项目名。 | [01-home-annotated.png](annotated/01-home-annotated.png) | 增加「取消固定」，明确区分「移出列表」与「彻底删除」，弹层锚定在目标下方避免遮字。 | S |
| `BD-02` | 文件菜单 | 文件 `⋯` 更多操作菜单缺少「移入回收站」，高频删除链路不闭环。 | [screenshots/11f3-immersive-file-actions-menu-real.png](screenshots/11f3-immersive-file-actions-menu-real.png) | 在菜单底部增加分隔线 + 红色「移入回收站」（可撤回）。 | S |
| `E-06` | 目录设置 | `目录设置` 弹窗缺少 `×` 关闭按钮，且出现双滚动条。 | `screenshots/11d-immersive-settings.png` | 补齐右上角 `×`、支持 `Esc` 关闭，消除嵌套滚动条。 | S |

### B. 布局、溢出与弹层管理
| 编号 | 模块 | 问题摘要 | 标注图/截图证据 | 修复建议 | 工作量 |
| :--- | :--- | :--- | :--- | :--- | :---: |
| `A-01` | 首页下拉 | BOT 选择下拉按 `Escape` 无法关闭（根因：`Select.tsx:115-119` 仅局部监听 `onKeyDown`）。 | [04-home-bot-dropdown-annotated.png](annotated/04-home-bot-dropdown-annotated.png) | 在打开态挂全局 `document` keydown 监听（对齐 `DraftBotAvatarPicker.tsx`）。 | S |
| `A-02` / `A-03` | 首页弹层 | 模型下拉与 `/` 命令菜单向上弹出顶破视口顶部被裁切，且 `/` 左右双栏重复渲染相同描述。 | [02-home-menus-annotated.png](annotated/02-home-menus-annotated.png) | 弹层加视口碰撞检测与 `max-height` 内滚动；去掉 `/` 菜单重复描述并统一 `×` 关闭。 | M |
| `A-05` | 侧栏收起 | 收起侧栏后滚动条随 `max-width` 居中容器漂移至屏幕 ~79% 处，右侧死白 ~300–388px。 | [03-sidebar-collapsed-annotated.png](annotated/03-sidebar-collapsed-annotated.png) | 将滚动容器提到外层全宽元素，内部内容区再做 `max-width` 居中。 | S |
| `C-01` / `C-08` | 单聊区 | 「会话操作」菜单遮挡右侧栏；且「会话详情」与「会话操作」可同时叠开不互斥。 | [11-sessions-menu-overlap-annotated.png](annotated/11-sessions-menu-overlap-annotated.png) | 统一菜单互斥管理（打开新弹层先收起旧弹层），靠右触发时改为左对齐展开。 | S |
| `H-12` / `H-10` | `.dbase` | 筛选弹层向左越界 320px 挡住文件树；设置弹层底部「状态」选项被腰斩裁切。 | [20-dbase-gallery-filter-annotated.png](annotated/20-dbase-gallery-filter-annotated.png) | 弹层加动态边界翻转（collision detection）与 `overflow-y: auto` 滚动保护。 | M |
| `F-04`/`F-09`/`I-12`/`X-05` | 沉浸模式 | `1440px` 下默认左树占 ~442px（30.8%），展开三栏后中间 `.dbase` 表格被挤截。 | `screenshots/18h2-immersive-conv-picker-real.png` | 调整默认栏宽为左 `240–260px` / 右 `360–380px` / 中 `800–840px`。 | S |
| `E-24`/`G-21`/`M-02` | 沉浸模式 | 桌面端 3–4 层顶栏、手机端 **7 层顶栏占屏 47.6%**（手机对话顶底堆叠占 64%）。 | [23-mobile390-immersive-annotated.png](annotated/23-mobile390-immersive-annotated.png) | 合并冗余工具条，次级操作收进 `⋯` 菜单，手机端单行顶栏 + 底部浮动操作条。 | L |
| `G-13`/`G-23`/`G-24` | 1024/1280 | 窄桌面下首页/看板/卡片多处横向裁切与空列霸屏。 | `screenshots/15b-laptop1280-chat.png` | 看板默认收起或折叠空列，卡片使用 `min-w-0` 弹性栅格。 | M |

### C. 数据信任感与使用连贯度
| 编号 | 模块 | 问题摘要 | 标注图/截图证据 | 修复建议 | 工作量 |
| :--- | :--- | :--- | :--- | :--- | :---: |
| `A-04`/`C-04`/`F-15`/`B-23` | 侧栏导航 | `personal-assistant` 与 `其他对话` 重复显示相同的 5 条对话并出现双橙高亮（根因：`App.tsx:523` + `quickAccessGroups` 未去重）。 | [12-sessions-list-annotated.png](annotated/12-sessions-list-annotated.png) | 在 `quickAccessGroups` 中对 `other` 按 `allPinned` 去重，确保每条会话只出现一次。 | S |
| `C-05` | 上下文弹层 | 各项分项之和 `274.7k` 与标题总量 `302.6k` 对不上（**差额 `27.9k`**），且弹层遮挡回复区。 | [10-sessions-context-annotated.png](annotated/10-sessions-context-annotated.png) | 统一统计口径或显式列出差额来源（如系统缓冲/未归类项），弹层避免盖住当前消息。 | S |
| `F-03` | 文件树 | 打开子目录 `README.md` 时，左侧文件树却错误高亮根目录 `README.md`。 | `screenshots/12b2-immersive-formula-readme.png` | 按完整相对路径而非 basename 匹配激活节点。 | S |
| `E-03`/`E-04`/`F-10`/`BD-07`/`I-13` | 沉浸引用 | 点击「加入对话」按钮跳偏 270px；切文件后右栏输入框仍滞留旧文件绝对路径且无 `×` 移除按钮。 | [18-immersive-join-chat-annotated.png](annotated/18-immersive-join-chat-annotated.png) | 固定按钮槽位并显示「已加入」态；引用芯片只展示短文件名 + 醒目 `×` 按钮，区分手动固定与跟随当前文件。 | S |
| `C-03` / `C-09` | 会话列表 | 10 条会话里 8 条是「未命名会话」，还混入 `ping` 摘要，难以区分历史记录。 | [12-sessions-list-annotated.png](annotated/12-sessions-list-annotated.png) | 自动用首条用户有效提问生成简短标题，过滤纯健康检查测试词，提供悬停时间与关键词搜索。 | M |
| `BC-01`/`BC-02`/`BC-03`/`BC-08` | 连接管理 | 「已安装」与「发现」空态互相踢皮球；搜索框疑回退为原生裸 `<input>` 放大镜越界；切换器无选中态；两卡正文照搬。 | [09-bot-connections-annotated.png](annotated/09-bot-connections-annotated.png) | 无内置目录时统一隐藏空「发现」或直给「+ 添加连接」模板指引；复用全局 Input/Button/Segmented 令牌。 | M |
| `BC-05` / `BC-06` | 定时任务 | 月度/季度任务裸露 `0 3 1 1,4,7,10 *` cron 表达式；卡片缺编辑/删除/立即运行与上次执行结果。 | [08-bot-automation-connections-annotated.png](annotated/08-bot-automation-connections-annotated.png) | 全面人话化 cron 并显示「下次运行」；每卡补 `…` 菜单（编辑/立即试跑/记录/删除）。 | M |
| `I-01` / `I-02` | 目录选择器 | 默认铺满 `.xxx` 隐藏点文件把常用目录挤到下方，且缺搜索、新建文件夹、快捷路径与关闭 `×`。 | [24-dir-picker-annotated.png](annotated/24-dir-picker-annotated.png) | 默认隐藏 `.` 开头目录（加开关），置顶桌面/文稿，补搜索、`+ 新建文件夹` 与 `×`。 | M |
| `E-02`/`F-16`/`I-07`/`BD-08` | 右侧收起栏 | 收起右栏后竖排 3 枚完全相同的紫色 `D` 头像，无法区分哪个对话。 | `screenshots/18f-viewer-audio.png` | 收拢为单个「AI 对话 (3)」按钮+列表，或区分头像与 tooltip。 | S |
| `I-11` / `I-17` | 标签栏 | 顶部标签栏出现孤立 `×`、截断 `22`，右键菜单无目标高亮且盖住标签标题、`关闭左侧` 置灰存疑。 | `screenshots/18i2-tab-context-menu-real.png` | `×` 绑定在标签盒内随标题裁切，切换时 `scrollIntoView`，右键菜单锚定在标签栏底边以下并高亮目标。 | M |
| `B-05` | BOT 基本设置 | 提示语「人格文件可在“文件”中单独编辑」事实错误（实际在 `人设与记忆 → SOUL`）。 | [07-bot-settings-error-annotated.png](annotated/07-bot-settings-error-annotated.png) | 修正为「角色人设与行为准则可在『人设与记忆 → 人设』中编辑」并做成可点击跳转链接。 | S |
| `H-13` | `.dbase` 筛选 | 筛选弹层直接写「另有对所有视图生效的条件，请在源码里修改。」（`FilterMenu.tsx:115`）。 | [20-dbase-gallery-filter-annotated.png](annotated/20-dbase-gallery-filter-annotated.png) | 补齐可视化全局筛选编辑能力，或临时改成可点击的「查看高级规则」并给出温和说明。 | M |
| `A-06` / `A-07` | 首页 / 404 | 自定义目录缺「选择文件夹」按钮；404 页大片空白无「返回首页」且误亮左侧首页导航。 | `screenshots/03-route-404.png` | 复用 `DirectoryPicker` 弹窗；404 页补「返回首页」主按钮并取消侧栏错误高亮。 | S |
| `B-04`/`B-12`/`BC-04` | BOT 卡片 | 点击卡片空白区无预览反馈（仅 `.bd-card-open` 触发）；46 张卡全部挂着禁用的灰麦克风图标。 | [05-bots-directory-annotated.png](annotated/05-bots-directory-annotated.png) | 扩大点击热区至整卡（排除按钮），并隐藏/收起未上线的禁用语音按钮或加清晰「敬请期待」提示。 | S |

---

## 六、1.0 P2/P3 体验打磨要点汇总

- **一致性与视觉细节**：
  - 统一「新建 BOT」弹窗遮罩（去掉偏橙色改为中性灰毛玻璃），调整「取消在左、主操作在右」并把「显示名称」置顶必填（`B-14`）。
  - 隐藏技能分类和手机抽屉中的生硬原生滚动条，补底部渐隐遮罩提示还有更多内容（`B-18`、`I-20`、`I-21`）。
  - 清理技能列表中默认混入的 `.bak` 备份技能（`B-09`），并补充中文用途副标。
  - 修复阅读态 `SOUL` 标题重复及右侧三条神秘短横线（`B-19`、`I-19`）。
  - 美化音频/视频查看器的大面积白框，补充文件元数据、`下载`、`让 AI 转文字/总结` 闭环入口（`I-05`、`I-06`、`I-09`），并为 PPT/Excel/ZIP/超大 CSV 提供「本机打开/下载」按钮。
  - 修正「连接管理」两卡零间距贴合（`BC-12`），在计数为 `0` 时禁用「检查连接」（`BC-13`）。
  - 提升手机抽屉「加载更多」触控热区至 `44px`，并加深遮罩压制背景橙色按钮（`I-22`、`I-24`）。
  - 修复看板与示例数据中的疑似错字（如「绿居华西」vs「旅居花溪」），并在发布前清理测试命名（如 `c73-hyh`、`default`、`ping`、`测试分组`）。
  - 移除 `disableNativeSaveShortcut.ts` 残留隐藏 DOM 节点（虽然视觉上已无卡死 Toast，但避免无障碍读屏器误读）。
- **增强能力（P3）**：
  - BOT 花名册增加排序（最近使用 / 会话最多 / 名称）与状态筛选（`B-21`）。
  - 侧栏收起态状态点与顶栏「同步到 Hub」增加 Tooltip 说明范围（`A-22`、`BC-15`）。
  - 手机端隐藏桌面快捷键文案（如 `Shift+Enter`）。

---

## 七、1.0 文案与术语统一词典（建议直接落地）

| 当前混用 / 工程暴露词 | 建议统一中文表达 | 说明 |
| :--- | :--- | :--- |
| `Hermes` / `已连接 Hermes` | `服务已连接` / `本地服务` | 仅在高级设置或关于页保留引擎名 |
| `BOT` / `Partner` / `profile` | 统一为 **`助手`** 或 **`BOT`**（全文一致） | 避免同一链路交替出现三个称呼 |
| `SOUL` / `SOUL.md` | `人设与准则` | Tooltip 可附 `SOUL.md` |
| `id: default` / `ULID 文档 ID` / `/Users/...` | 收进「技术信息」折叠区并提供复制按钮 | 默认视图不暴露机器编号与绝对路径 |
| `MCP` / `HTTP/Bearer/OAuth/stdio` | `外部连接` / 协议收进「连接方式」折叠项 | 添加连接页先给常用服务模板 |
| `0 3 1 1,4,7,10 *` | `每季度首月（1/4/7/10 月）1 日 03:00` | 补充「下次运行」具体日期 |
| `owner` / `private` | `拥有者` / `私密` | 避免中英括号套括号 |
| `对话` / `开始聊天` / `去聊天` | 全站统一为 **`去聊天`**（或 `对话`） | 相邻三处统一动词与图标 |
| `阅读` / `预览`、`字段` / `属性` | 文档统一 `阅读`，数据库统一 `字段` | 消除同义词来回切换 |
| `请在源码里修改` | 移除或替换为可视化编辑入口 | 面向普通用户禁止出现源码劝退文案 |
| `Tokens` | `用量`（悬停再注明 Token） | 降低非技术用户理解成本 |
| `Hub` | `协同中心（Hub）` 或在文档与页面补一句白话说明 | 同步更新 `PRODUCT.md` / `USER-GUIDE.md` |

---

## 八、发布 1.0 三阶段行动路线图

### Sprint 1：清零 8 项 P0 阻断缺陷（必须完成，预估 2–4 天）
1. 修复 `P0-01`（`SourceEditPrompt` 串文件）、`P0-02`（跨路由/Tab 弹窗滞留）。
2. 修复 `P0-03` & `P0-04`（`.dbase` 看板/画廊主标题、去除 `[[...]]` 与 `null`）。
3. 修复 `P0-05`（BOT 工作台宽容器与技能按钮防溢出）、`P0-06`（花名册会话计数聚合与超时降级）。
4. 修复 `P0-07`（`1024×640` 沉浸模式默认折叠策略）、`P0-08`（`390×844` Hub 账户栏防溢出）。
5. 顺手修掉零成本高危项：`X-01`（回收站双橙撞色）、`B-05`（错误路径提示）、`A-04`（侧栏会话去重）。

### Sprint 2：高风险 P1 收敛与核心体验加固（预估 3–5 天）
1. 安全与弹层：`F-02`、`D-02/F-08`、`A-01`、`A-02/A-03`、`A-05`、`C-01/C-08`、`H-12/H-10`、`E-06`。
2. 沉浸与移动：`F-04/I-12`（默认栏宽）、`E-03/E-04/I-13`（引用芯片与 `×`）、`I-11/I-17`（标签栏与右键）、`E-24/M-02`（合并多层顶栏）。
3. 信任感与连接：`C-05`（上下文 `27.9k` 对账）、`BC-01/02/03/08`（连接管理重写统一）、`BC-05/06`（cron 人话化 + 操作菜单）、`I-01/I-02`（目录选择器隐藏点文件 + 搜索新建）。

### Sprint 3：打磨收尾与发布前全量回归（预估 2–3 天）
1. 落实《1.0 文案与术语统一词典》，清理示例/测试脏数据（`ping`、`c73-hyh`、`.bak`、`绿居华西`）。
2. 完成 **9120 插件包重新构建与安装**（本次审查发现 `5180` dev server 源码新于 `9120` 预构建包 `2026-12-23 11:00`）。
3. 补测本次未覆盖的关键交互链路，并再次跑通 1024 / 1280 / 1440 / 390 四断点回归验收后正式放行 1.0。

---

## 九、24 张标注图总索引

| 序号 | 标注图 | 对应画面与核心问题 |
| :---: | :--- | :--- |
| 01 | [01-home-annotated.png](annotated/01-home-annotated.png) | 首页启动台（1440×900）— 侧栏重复、目录过重、图标无标签 |
| 02 | [02-home-menus-annotated.png](annotated/02-home-menus-annotated.png) | 首页 `/` 命令菜单（1920×974）— 顶边裁切与双栏重复 |
| 03 | [03-sidebar-collapsed-annotated.png](annotated/03-sidebar-collapsed-annotated.png) | 主导航收起态（1920×974）— 滚动条漂移留白 |
| 04 | [04-home-bot-dropdown-annotated.png](annotated/04-home-bot-dropdown-annotated.png) | 首页 BOT 下拉（1440×900）— Escape 失灵与术语 |
| 05 | [05-bots-directory-annotated.png](annotated/05-bots-directory-annotated.png) | BOT 花名册（1920×974）— 46 卡会话计数转圈 **P0** |
| 06 | [06-bot-skills-overflow-annotated.png](annotated/06-bot-skills-overflow-annotated.png) | BOT 技能网格（1920×974）— 窄井容器致按钮破框 **P0** |
| 07 | [07-bot-settings-error-annotated.png](annotated/07-bot-settings-error-annotated.png) | BOT 基本设置弹窗（1920×974）— 跨 Tab 滞留与错指路径 **P0** |
| 08 | [08-bot-automation-connections-annotated.png](annotated/08-bot-automation-connections-annotated.png) | BOT 定时任务（1440×900）— 裸 cron 表达式与缺操作 |
| 09 | [09-bot-connections-annotated.png](annotated/09-bot-connections-annotated.png) | BOT 连接管理·已安装（1440×900）— 样式失序与踢皮球 |
| 10 | [10-sessions-context-annotated.png](annotated/10-sessions-context-annotated.png) | 上下文用量弹层（1920×974）— 算数差 27.9k 与遮挡回复 |
| 11 | [11-sessions-menu-overlap-annotated.png](annotated/11-sessions-menu-overlap-annotated.png) | 会话操作菜单（1920×974）— 菜单遮挡右侧栏 |
| 12 | [12-sessions-list-annotated.png](annotated/12-sessions-list-annotated.png) | 单聊列表（1920×974）— 满屏未命名与双高亮 |
| 13 | [13-projects-list-annotated.png](annotated/13-projects-list-annotated.png) | 项目清单（1920×974）— 同名混淆、图标拥挤、路径截断 |
| 14 | [14-project-modal-stuck-annotated.png](annotated/14-project-modal-stuck-annotated.png) | 项目文件页（1920×974）— 切路由弹窗滞留 **P0** |
| 15 | [15-hubs-view-annotated.png](annotated/15-hubs-view-annotated.png) | DayDayOS Hub（1920×974）— 双退出登录与术语混乱 |
| 16 | [16-source-edit-prompt-p0-annotated.png](annotated/16-source-edit-prompt-p0-annotated.png) | 防误改确认弹窗（1440×900）— 串文件 **P0** |
| 17 | [17-immersive-trash-annotated.png](annotated/17-immersive-trash-annotated.png) | 沉浸模式回收站弹窗（1440×900）— 双橙撞色高危防呆 |
| 18 | [18-immersive-join-chat-annotated.png](annotated/18-immersive-join-chat-annotated.png) | 沉浸模式「加入对话」（1920×974）— 按钮跳偏与绝对路径 |
| 19 | [19-dbase-kanban-p0-annotated.png](annotated/19-dbase-kanban-p0-annotated.png) | 关联数据库·看板（1440×900）— 裸露 `[[...]]` 与 `null` **P0** |
| 20 | [20-dbase-gallery-filter-annotated.png](annotated/20-dbase-gallery-filter-annotated.png) | 数据库筛选弹层（1440×900）— 越界遮挡与劝退文案 |
| 21 | [21-small1024-immersive-p0-annotated.png](annotated/21-small1024-immersive-p0-annotated.png) | 小屏笔记本沉浸区（1024×640）— 三栏崩坏 **P0** |
| 22 | [22-mobile390-hubs-p0-annotated.png](annotated/22-mobile390-hubs-p0-annotated.png) | 手机端 Hub（390×844）— 退出按钮被裁切 **P0** |
| 23 | [23-mobile390-immersive-annotated.png](annotated/23-mobile390-immersive-annotated.png) | 手机端沉浸区（390×844）— 七层顶栏占屏 47.6% |
| 24 | [24-dir-picker-annotated.png](annotated/24-dir-picker-annotated.png) | 新建项目文件夹选择器（1440×900）— 满屏隐藏目录 |

---

## 十、审查范围、环境差异与未覆盖边界（诚实声明）

- **前后端构建版本差异**：本次实测 `http://127.0.0.1:5180/`（Vite dev server 最新 `src/`，修改时间至 `2026-12-23 23:15`），而 `127.0.0.1:9120` 网关插件包构建时间为 `2026-12-23 11:00`；发布 1.0 前必须重新构建并安装插件包进行实机复验。
- **浏览器插件干扰排除**：全部截图中右侧边缘粉色 `tA` 圆圈为 `ego-browser` 翻译扩展注入；`07b-groups-create-dialog.png` 疑似含扩展自动填充小图标，均已排除在产品缺陷之外。
- **标注图复核说明**：v2 重绘后随机抽检 4 张核心图（`01`、`06`、`21`、`22`）均无乱码、无错框，英文长词已整词换行；仅 `21` 号图 `#2`/`#3` 圆形角标轻微遮挡小型返回箭头图标，不影响阅读理解。
- **本次尚未实测覆盖的状态（发布前建议补测）**：
  1. 登录/登出完整链路（`LoginView` 仅作源码参考）与桌面端连接选择页；
  2. 真实流式回复、审批确认、澄清追问、冲突合并、回收站还原/永久删除等写入态交互；
  3. 真实「已归档」会话列表（原 `06h` 截图重复了 `06g`）；
  4. `26-公式数据库/README.md` 滚动至嵌入式 `.dbase` 区域；
  5. 多列宽表视图、项目卡片 `⋮` 菜单展开态、技能 `文件` Tab、沉浸区对话下拉选择器展开态。
