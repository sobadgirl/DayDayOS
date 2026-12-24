---
_id: 01MA13XNW4J082PB
---
# BOT 文档栏目与统一文件工作区

日期：2026-11-21

对应：`FEATURE:BOT-14 / R-BOT-10 / B11`。共享实现继续关联 `FEATURE:BOT-12 / R-BOT-08 / B09`。

## 本轮范围

BOT 全屏工作台默认进入 **SOUL**，并把原本混在一个文件栏目中的内容拆成：

| 栏目 | 范围 | 默认与排序 |
| --- | --- | --- |
| SOUL | 只对应原生 roster 返回的 profile home 中的 `SOUL.md` | 只有一个文件并自动选中；通过 SOUL 专用读取/保存协议区分“尚未创建”和“内容为空” |
| 记忆 | `memories/` 下可见的 Markdown，包含 `MEMORY.md`、`USER.md` 与最多三层嵌套的 profile 本地记忆文档 | `MEMORY.md`、`USER.md` 优先，再按相对路径自然排序；依次选择 `MEMORY.md`、`USER.md`、第一份其它文档 |
| 日记 | `journal/` 的直接子文件，只接受合法日期命名的 `YYYY-MM-DD.md` | 从新到旧排列，默认选择最新日期 |
| 文件 | profile home 根层其它 `.md`，排除 `SOUL.md` | 按名称自然排序，默认选择第一份 |

Hermes 核心识别 `SOUL.md`、`memories/MEMORY.md` 与 `memories/USER.md`。`memories/user/*.md`、其它嵌套 Markdown 和 `journal/YYYY-MM-DD.md` 是 profile 本地组织约定，不是 Hermes 自动维护的独立日记服务。界面文案不得把这些 profile-local 文档描述成另一套原生记忆库。

所有栏目忽略隐藏项、非 Markdown 与 `.lock`/`.bak`，并排除原生列表明确标记为符号链接的目录或文件。若原生响应未提供链接元数据，前端不能另行承诺通用符号链接识别。日记不会递归包含子目录，也不会因打开页面而创建当天文件。实际 profile home 始终来自 `GET /api/profiles` 的 roster 路径，不以 BOT 名称猜目录。

记忆栏目的嵌套相对路径会生成可展开的目录树；目录节点只由文档清单派生用于浏览，不对应新的磁盘目录或业务记录。

## 数据与保存边界

- SOUL 使用 `GET /api/profiles/{name}/soul` 与 `PUT /api/profiles/{name}/soul`。读取结果保留 `exists`，缺失文件显示为可编辑的未创建状态，不能混同空文件。
- 记忆、日记与其它根 Markdown 使用当前 profile 的 `/api/fs/read-text` 和 `/api/fs/write-text`。
- 保存前重新读取并比较 canonical path、完整性和编辑 baseline；发现外部变化时保留草稿并拒绝覆盖。
- 写前重读不是原子 compare-and-swap。原生写入也没有提供跨客户端事务保证。
- `MEMORY.md` 与 `USER.md` 的普通文本保存仍会写入真实 profile 文件，但不经过 memory tool 的分隔符、配额、威胁扫描或审批流程；已开始会话的系统提示快照也不会因本次保存自动刷新。

## 统一文件工作区

`FileWorkspacePanel` 是 Web 客户端中文件浏览与编辑的唯一高层组合入口。最终业务调用点：

- [`FilesView.tsx`](../../../src/components/FilesView.tsx)：全局文件页；
- [`BotFilesPanel.tsx`](../../../src/features/bot-profile/BotFilesPanel.tsx)：BOT 的 SOUL、记忆、日记与其它文件栏目；
- [`SkillFileWorkspace.tsx`](../../../src/features/bot-profile/SkillFileWorkspace.tsx)：技能详情的文件 Tab；
- [`ProjectWorkspaceView.tsx`](../../../src/components/ProjectWorkspaceView.tsx)：普通项目文件工作区；
- [`ConversationWorkspace.tsx`](../../../src/components/ConversationWorkspace.tsx)：单聊内嵌文件工作区；
- [`ImmersiveWorkspaceView.tsx`](../../../src/components/ImmersiveWorkspaceView.tsx)：项目与普通目录沉浸文件工作区。

业务页面只负责真实 owner、root、路由、读取和保存来源，不再直接装配 `FileTree` 或 `FileEditor`。`FileTree` 与 `FileEditor` 保留为 `FileWorkspacePanel` 内部复用的底层 primitive。

最终共享契约除了目录、搜索、选中、宽窄面板和 dirty handoff，还包括：

- `treeLead`：在当前可滚动目录主体内加入项目身份或说明；
- `renderTree`：用调用方提供的列表替换标准嵌套树，同时继续使用共享搜索、选中和编辑器流程；
- controlled `query` / `onQueryChange` 与 `panelState` / `onPanelStateChange`：由宿主恢复路由级搜索和面板位置；
- `autoShowFile`：外层聊天或详情面板活跃时，允许路由文件保持休眠；
- `forceCompact`：在已经受约束的宿主面板内固定使用“目录 / 文件”单工作面；
- `treeVisible`、`loadFolder`、`onOpenFile`、`onOpenFolder`、`onNavigatePath`、`onSaveFile`、`onDirtyChange` 与关闭回调：由业务上下文注入并保持 owner/root 隔离。

本轮只统一组合边界，不把项目、会话、技能或 BOT 协议塞进通用组件，也不新增业务真源、持久化文件草稿或权限关系。

## 当前验证状态

相关界面、路由、API 与测试源码已按当前结构同步，但用户要求本轮不运行测试。当前没有新的 AUTO、TypeScript、BUILD、LIVE、BROWSER 或 AT 通过声明。

后续统一验证至少应覆盖：

1. 新 BOT 地址和刷新默认进入 SOUL；
2. 四个 BOT 文档栏目独立加载、排序和默认选择正确；
3. `MEMORY.md`/`USER.md` 优先、嵌套记忆相对路径不冲突，日记只收合法日期文件；
4. SOUL `exists:false`、保存、取消、读取失败、外部变化和跨 BOT 迟到响应；
5. 六个 `FileWorkspacePanel` 入口在真实 owner/root 下均能浏览、编辑并保稿；
6. 项目混合列表、会话内嵌工作区与沉浸三栏在宽窄尺寸下仍保持正确的面板状态、搜索和文件身份。
