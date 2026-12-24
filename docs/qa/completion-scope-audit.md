---
_id: 01MA13XN9WRBQHZ9
---
# 原始规格与交付范围审计

审计基准：根目录[《界面设计说明》](../../../界面设计说明.md)全文、用户后续纠正、当前源码，以及 FEATURES、USER-GUIDE、TEST-PLAN、RESULTS。审计发生在第 3 轮 205 项通过之后、第 4 轮接线之前；以下代码位置记录发现时的行为，后续修复应追加证据，不删除原发现。

使用 Agency Agents 的 Product Manager 和 Reality Checker 角色方法：以用户要求而非自写“非目标”划定范围，逐条区分实现、验证和建议。不采用角色模板中与当前 React/Vite 项目无关的 Laravel 命令、固定评分或没有实际运行的截图结果。本次没有浏览器操作，也没有修改生产源码。

## 发现时结论（第4轮修复前）

**不能把当前工作概括为“仅剩浏览器接入”。** 两个原规格中的工作流仍需补齐：普通项目页里的就地聊天/下拉切换，以及没有绑定 project 的工作目录沉浸入口。目录树目前也只有逐层目录浏览，呈现能力应标为部分实现。根代理已接受三项进入第 4 轮；目录树将复用原生目录读取，懒加载展开/收起，展开时保留已打开文件。

现有自动化通过、三类文档存在以及真实后端适配已实现，都不能证明这些尚缺工作流完成。另一方面，不能把“会话管理”“项目管理”任意扩展成全部对象 CRUD；原文给出的具体行为应作为边界。

## 明确缺口

### SCOPE-01：普通项目工作区没有就地聊天和下拉切换

原文第 45–49 行：

> 点击“项目”后，右侧会有一个小分栏，呈现项目清单。点击具体的项目后，会呈现对应的项目文件。
> 在它的右边，又会出现关于这个项目的所有聊天筛选……最右侧的界面……出现这个项目的聊天历史记录，同样也是能做下拉筛选的。

发现时源码：`ProjectWorkspaceView.tsx` 的 `project-context-panel` 只有项目会话按钮列表，没有 ChatView 或选择会话的下拉。App 的 `onOpenSession={openSession}` 调用导航到 `#/sessions/...`；`shouldShowChat` 对 projects 只接受 `route.immersive`。所以用户在普通项目页选择会话会离开项目页，文件与项目上下文消失。只能额外进入沉浸模式才同时看到聊天。

这属于工作流缺口，不是仅缺截图。应在普通项目工作区保留项目/文件，提供项目内会话下拉与聊天、新建入口。选择会话只更新项目路由中的实际 profile/session；原生 `projects.project_sessions` 继续决定归属。验证须覆盖：选项目→原地切两个会话→保持文件；编辑文件时切会话不误丢草稿；进入/退出沉浸后恢复同一上下文；URL 刷新后正确恢复。

### SCOPE-02：普通工作目录无法进入沉浸模式

原文第 60 行：

> 我们会把某个项目或者某个工作目录铺满全屏。

发现时源码：App 仅在 `ready && route.immersive && selectedProject` 渲染 ImmersiveWorkspaceView；FilesView 没有进入沉浸的回调或按钮；路由只在 projects 中解析和生成 immersive/chatProfile/chatSession。没有 project 的 cwd 不能从文件页进入三栏工作区。

项目沉浸实现不能直接替代工作目录这一分支。应复用工作区与原生文件/会话服务，增加普通目录的沉浸路由与入口。需明确当前 BOT、固定工作目录、会话选择身份、新会话 cwd，以及退出时保留目录/文件；不应为了实现此入口擅自创建 Hermes project 或新增本地业务关系。

### SCOPE-03：目录树呈现仍是部分实现

原文第 61、67 行两次要求“文件目录树”或“左边有目录树”。

发现时 ProjectWorkspaceView 和 ImmersiveWorkspaceView 都直接遍历当前目录 `files.map`，点击文件夹替换当前目录，未提供可展开/收起的层级树。App 的 `openProjectFolder` 同时清除 `route.file`，浏览目录会关闭当前文件。已有父级/根目录返回使文件可达，因此这不是“无法浏览目录”；但不能称之为完整的树形工作区。

建议以真实目录 API 懒加载子目录，保留层级与展开状态，浏览目录时不自动丢弃已打开文件。展开状态只需临时 UI 内存，不能另建业务文件系统。若暂不实现，应在功能清单中准确写“逐层目录浏览”，并明确这是规格呈现上的未完成项；不能靠更换术语宣布已满足。

## 已有范围对应与验证边界

| 原要求 | 发现时实现证据 | 完成度判断 |
| --- | --- | --- |
| BOT 按原生部门分组；后续纠正为先资料，再去聊天筛选 | domain-api 从 `ui_meta['hermes-bots']` 取 sectionId/sectionName；BotsView 按 sectionId 分组；BotProfileView 与 App 路由链路存在 | 代码/AUTO 有证据；真实 profile 和部门配置仍待核验 |
| 全 BOT 会话按时间排序，单/群切换、筛选、标题/身份、清单常驻 | App `allSessions`、SessionsView 左列表和右 children；原生分页适配与状态投影 | 代码/AUTO 有证据；真实发送、流式、恢复仍待 LIVE |
| 首页默认 BOT、可切换 BOT、选目录/项目、回车创建会话；进入聊天后不改原会话 profile | HomeView 与 create/send 接线；初次发送的身份与草稿有回归 | 代码/AUTO 有证据；真实 cwd 与创建仍待核验 |
| owner 唯一、member 关系、BOT 拥有/参与查询 | 原生 project.ownerProfile，加自有 ProjectMemberStore；项目和 BOT 双向入口 | 代码/AUTO 有证据；真实跨页面/标签页和 owner 数据待核验 |
| 查看项目任务，绑定或独立看板、切换状态列 | 项目 linkedBoard 入口、BoardsView 原生快照展示与刷新 | 查看范围已实现；真实原生绑定、任务一致性待核验 |
| 真正编辑文件，与官方桌面同类读写能力 | FileEditor + useFileWorkspace + 原生 read-text/write-text，截断/冲突保护 | 代码/AUTO 有证据；真实写盘/重读尚未执行 |
| 原生 Bot Group，Lite/官方端共用历史与消息 | 原生 groups.list/log/send，无独立前端历史持久化 | 契约接入不等于同步验收；用户明确要求的双端结果仍未证明 |
| 项目沉浸三栏、下拉、新建、退出后回原状态 | ImmersiveWorkspaceView、project 路由分支 | 项目模式代码存在；工作目录分支缺失，目录树仅部分，真实布局待 BROWSER |
| 运行项目、模块文档、系统测试过程/场景/结果 | README/ARCHITECTURE/FEATURES/USER-GUIDE/TEST-PLAN/RESULTS 及日志 | 三类产物已存在；内容必须跟随后续 scope 修复，不以“文档存在”代替全部验收 |

用户最新关于 BOT 资料、常驻列表、路由的纠正优先于设计文档第 17 行的早期“点击 BOT 直接对话”。原生群聊、project-board 一对一、真实文件编辑、原生部门、仅 project member 自有持久化等后续约束也必须继续保持。

## 不应擅自升级为必交的内容

- **会话重命名/归档/删除**：原文第 25 行直接定义“会话管理本质上就是把所有 profile 的对话聚合……加上筛选 profile”。原文没有要求 rename/archive/delete；当前公开说明缺这些入口是准确范围说明，并非仅据自写文档排除要求。
- **看板任务增删改/拖动、创建/绑定编辑器**：原文第 51 行明确“正常去呈现看板……可以切换……看到不同的任务状态……没有什么特殊的地方”，第 5 行说“查看相关的任务”。本次不能据“管理”二字强加完整 CRUD。
- **BOT 设置/部门编辑**：第 41 行使用“比如去聊天，或者进行设置和编辑”，同时第 8 行定义“这里的管理主要是点击之后进行查看”。这是被提及的可选快捷能力，不足以直接判为缺失必交；“去聊天”已实现。应保留未提供设置入口的事实，不伪称完整设置功能。
- **群聊创建/解散/成员编辑、项目创建/删除/owner 迁移、自动 BOT 调度**：原规格未给出这些操作要求；后续明确只扩展 owner/member 关系。它们不是本次审计可以自行追加的发布阻塞。
- **独立 Desktop 安装包**：用户给出 Web App 或 Desktop 两条实现方向，当前 Web App 选择本身不违反要求；不能把 Web 构建描述成已经交付原生 Desktop 包。

## 发现时的下一步

根代理已开始第 4 轮补齐 SCOPE-01/02/03。修复后应由代码、路由/组件集成测试证明，再更新功能/使用/架构文档；真实模型、原生群聊双端、实际文件写回及视觉/辅助技术仍保留待测。浏览器环境阻碍不应遮住仍可完成的规格工作，也不应被描述为已取得体验证据。

上述为发现时记录；修复后的证据见下节。


## 第 4 轮接线后的只读复核

以下为修复后证据，保留上文发现时的缺口记录。三项原规格缺口在当前源码中均已有实际入口及原生服务接线；这只确认代码覆盖，不将尚未执行的真实后端与浏览器体验标为通过。

| 原缺口 | 修复后代码证据 | 当前判断 |
| --- | --- | --- |
| SCOPE-01 普通项目就地聊天 | App 的 isWorkspaceChat 包含普通 projects；workspaceChat 真实接入 ChatView/controller 并传给 ProjectWorkspaceView；selectWorkspaceSession 只改 chatProfile/chatSession，保留 project/path/file；新建使用项目 primaryPath | 代码已补；App 定向证明切会话保留文件和未保存草稿、创建 cwd、沉浸往返；真实发送待 LIVE |
| SCOPE-02 普通目录沉浸 | FilesView 提供入口；files 路由解析/序列化 immersive/cwd/chatProfile/chatSession；App 同时渲染项目或 files 沉浸，使用原生 owner 读文件、固定 cwd 创建会话，退出保留上下文，内置断线重连提示 | 代码已补；App 定向覆盖普通目录创建、深链/重连；真实 cwd/文件/刷新与布局仍待 LIVE/BROWSER |
| SCOPE-03 懒加载目录树 | FileTree 的 toggle/readFolder 通过 loadFolder 读取原生子目录，嵌套列表展开/收起、加载/失败/重试；ProjectWorkspaceView 与 ImmersiveWorkspaceView 都接入 owner 的 api.listFiles；展开不会更新 route.path/file | 代码已补；App 定向覆盖展开时保留未保存文件；FileTree 8项覆盖分支重试、缓存、owner/root切换及旧响应隔离，真实层级与键盘仍待 BROWSER |

附带检查：项目右栏关系折叠后，其摘要仍直接显示 owner 与成员数量（ProjectWorkspaceView 的 project-relations summary）；没有因新增聊天区遮掉用户明确要求的这两项信息。

已读取本轮归档[全量测试输出](evidence/round-04-tests.log)与[结构化结果](evidence/round-04-vitest.json)：**22个测试文件、238项通过**；[TypeScript与生产构建](evidence/round-04-build.log)通过。包含 App.navigation 17项、App.lifecycle 2项、routes 50项、file-workspace 17项、FileTree 8项。此前[App定向日志](evidence/round-04-app.log)的2文件19项是同轮子集，不额外相加。[功能清单](../FEATURES.md)、[使用指南](../USER-GUIDE.md)、[架构](../ARCHITECTURE.md)已同步入口、路由、数据真源与操作说明。

本审计没有发现需要再扩大为CRUD的原规格依据。LIVE/BROWSER仍保留原状态：真实profile/部门、登录与模型流式、官方客户端群聊双端同步、专用文件写回/重读及实际屏幕/键盘体验尚未由本次只读复核证明。

真实体验状态未提升。已读取[浏览器重试日志](evidence/browser-recheck.log)，仍为 macOS 系统服务连接失败、Ego Lite 未启动；这只能证明当前浏览器入口仍不可用，不能作为产品功能失败或成功的证据。
