---
_id: 01MA13XNZHVYQE4Q
---
# BOT 技能文件工作区与共享文件组件

日期：2026-11-21

## 本轮目标

技能栏目应先以卡片网格帮助用户快速浏览和筛选，点“查看详情”后才进入竖排清单与详情。详情导航对应参考结构，顶层为“概述 / Skill / 文件”：存在 README 时默认显示概述，没有 README 时省略概述；概述和 Skill 只渲染文档，不出现目录树或编辑器。只有切到“文件”后才显示真实目录，并在点击具体文件后进入阅读、编辑和保存。

对应：`FEATURE:BOT-12 / R-BOT-08 / B09`。同时收敛 `FEATURE:BOT-05`、`FEATURE:BOT-07` 与通用文件入口的界面实现。

## 五层判断

| 层级 | 本轮决定 |
| --- | --- |
| 战略 | 用户管理技能时需要处理的不只是一个说明文件，还可能包括引用资料、模板和脚本。目标是让用户从“技能是什么”继续走到“实际由哪些文件组成、要改哪一份”。 |
| 范围 | 默认卡片网格、搜索、分类筛选、启停与保护；查看详情后进入竖排清单和详情。详情顶层为可选的README“概述”、固定“Skill”与“文件”，文件Tab内含真实目录和按点击文件打开的编辑态。 |
| 结构 | 卡片上的“查看详情”是明确进入动作；概述/Skill只渲染文档，不挂载文件树或编辑器。只有切到“文件”后才出现浏览区，点击文件才读取正文；切回文档Tab、切换技能或离开栏目沿用同一条未保存保护。 |
| 框架 | 宽容器保持“竖排技能清单｜详情”，详情内容占满可用宽度；顶层Tab横向排列，不常驻文件侧栏。900像素以下技能清单和详情纵排，文件Tab内部再使用“目录/文件”面板切换。 |
| 表现 | 先以技能名称、路径、描述、来源、启停和保护帮助识别；README存在时默认“概述”，否则只显示“Skill/文件”。目录、当前项和编辑反馈只在文件Tab出现。外部或链接技能继续提示会修改原目录。 |

## 共享组件

`FileWorkspacePanel` 是受控的唯一高层“文件浏览与编辑”组合组件：

- 复用 `FileNavigation`、`FileTree`、`FileEditor`、`WorkspacePanels`。
- 负责搜索、目录/文件面板、当前文件高亮、加载/失败重试、关闭文件、响应式切换和 dirty 回调。
- 不识别项目、技能或 profile 协议；页面提供文件列表、目录加载器、读取/保存回调和身份 context key。
- 全局文件、BOT文档、技能文件、项目、会话与沉浸六个业务入口都组合该组件；业务页不再直接装配`FileTree`/`FileEditor`。
- 项目通过`renderTree`/`treeLead`保留混合文件列表与项目信息；会话与沉浸把共享文件工作区放进各自外层“聊天/文件”分栏；技能使用专用“文档优先、点击文件后进入编辑”的业务外壳。
- `panelState`/`onPanelStateChange`、controlled `query`/`onQueryChange`、`autoShowFile`与`forceCompact`由宿主接入，使路由恢复、外层聊天切换和受约束单工作面复用同一组合契约。

实现入口：

- [`FileWorkspacePanel.tsx`](../../../src/components/FileWorkspacePanel.tsx)
- [`file-workspace-panel.css`](../../../src/components/file-workspace-panel.css)
- [`FileTree.tsx`](../../../src/components/FileTree.tsx)
- [`FileEditor.tsx`](../../../src/components/FileEditor.tsx)

## 技能文件来源

点击技能后，Lite 先调用 Hermes `/api/skills/content` 获取 `SKILL.md`；技能页把文件系统读取返回的 canonical 路径父目录作为当前技能根目录，避免链接型技能的别名路径与解析后路径不一致时被误判越界。根目录和子目录通过 `/api/fs/list` 按 owner 读取，文本文件通过 `/api/fs/read-text` 读取。前端只接受当前 canonical 技能根目录内的路径。

保存边界分开：

- 根目录 `SKILL.md` 使用 Hermes skills content 写入，继续经过原生 frontmatter 校验和技能缓存刷新。
- 技能内普通文本文件使用带当前 profile 的 filesystem 写入；保存前重新读取并比较打开时的 baseline。
- 文本写入不是原子 compare-and-swap；重读后到写入前仍有竞争窗口。
- “已保护”只阻止 Agent 修改，不阻止当前用户从技能工作区编辑。
- 外部目录或链接技能保存的是链接目标的真实文件，界面必须继续明示影响范围。
- 技能市场安装/卸载与原始凭据文件编辑仍不在本轮范围。

实现入口：

- [`SkillFileWorkspace.tsx`](../../../src/features/bot-profile/SkillFileWorkspace.tsx)
- [`BotSkillsPanel.tsx`](../../../src/features/bot-profile/BotSkillsPanel.tsx)
- [`bot-profile-api.ts`](../../../src/services/bot-profile-api.ts)

## 已写代码

- 技能默认列表改为响应式卡片网格；点“查看详情”才进入竖排清单与详情，“全部技能”返回网格。
- 技能详情顶层为“概述 / Skill / 文件”；README存在时默认概述，无README时省略概述。
- 概述和Skill只渲染文档；只有切到文件Tab才挂载真实目录与编辑器，点击文件后才读取正文。
- 文件树支持懒展开、分支失败重试、当前文件高亮和技能根目录隔离。
- BOT SOUL/记忆/日记/文件与全局文件页改为使用同一文件工作区组件。
- 保存失败保留编辑稿；保存前重新读取并拒绝覆盖已变化文件。
- 切换技能、文件、BOT Tab 或退出编辑上下文继续使用既有 dirty guard。
- 窄容器纵排技能清单与详情，文件Tab内部再切换“目录 / 文件”，不把卡片、文档、目录和编辑器同时硬挤在一屏。

## 当前验证状态

按用户要求，本轮写完代码和文档后暂不执行统一测试。当前没有新的 AUTO、TypeScript、BUILD、LIVE、BROWSER 或 AT 通过声明；这些必须由后续集中测试与真实 Hermes 技能目录共同确认。

后续至少需要验证：

1. 默认卡片网格、分类筛选、启停/保护和“查看详情→竖排清单”往返符合预期。
2. 有README时默认显示“概述”，无README时不存在“概述”；README、Skill和文件Tab层级正确。
3. 概述/Skill中不存在文件树或编辑器；只有切到文件Tab后才出现浏览区。
4. 普通技能、分类链接技能和外部技能都能显示真实根目录。
5. 文件Tab内点击文件才进入编辑器；`SKILL.md`仍经过原生校验保存并刷新技能缓存。
6. 支持文件保存前重读、冲突拒写和失败保稿，切换文件/技能/tab的取消与确认分支都不丢当前稿。
7. 1280×800、有效1024×640和390宽度下卡片、顶层Tab、文件工作区和编辑器可达且无页面横向溢出。
