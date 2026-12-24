---
_id: 01MA13XNZ5APDK2G
---
# 快速访问命名与项目文件混排

日期：2026-11-21

## 本轮范围

- 侧边栏底部统一命名为「快速访问」，加载、空态、部分失败及可访问区域名称同步更新。
- 普通项目详情取消“文件夹”和“文件”分组，使用一个混合列表。
- 支持按名称和按类型排列；默认按名称。名称使用中文友好的自然排序，同名时文件排在文件夹前。
- 排序控件与当前目录搜索并排，在窄容器中换行保留。

对应需求：`R-NAV-03`、新增 `R-FILE-06`。追踪功能：`FEATURE:NAV-05`、`FEATURE:FILE-09`。场景：`N04`、新增 `F09`。

## 产品判断

「快速访问」解决的是回到未完成工作，而不是复制完整导航。当前以原生最近单聊与群聊为候选，最多八项，按真实项目归属分组；没有确证归属时保留未知状态。完整历史、筛选和归档仍从「对话」进入。更完整的设计见[快速访问方案](../../proposals/quick-access.md)。

项目目录采用单一列表，是因为“文件”和“文件夹”都是当前层可打开的对象。分开浏览没有增加用户能力，却让完整内容被切成两个阅读顺序。排序改变的是展示顺序，不改变目录层级、当前路径或文件身份。

## 实际改动

| 产品行为 | 代码入口 |
| --- | --- |
| 用户可见名称和区域语义统一为「快速访问」 | [`Sidebar.tsx`](../../../src/components/Sidebar.tsx)、[`useRecentConversations.ts`](../../../src/app/hooks/useRecentConversations.ts)、[`App.tsx`](../../../src/app/App.tsx) |
| 主导航固定，快速访问区域在短窗口中独立滚动 | [`project-sidebar.css`](../../../src/components/project-sidebar.css) |
| 文件与文件夹单一混排列表，名称/类型排序 | [`ProjectWorkspaceView.tsx`](../../../src/components/ProjectWorkspaceView.tsx) |
| 搜索与排序控件布局、窄容器换行 | [`project-workspace.css`](../../../src/components/project-workspace.css) |
| 命名、混排、同名优先和两种排序的组件场景 | [`Sidebar.test.tsx`](../../../tests/Sidebar.test.tsx)、[`App.navigation.test.tsx`](../../../tests/App.navigation.test.tsx)、[`file-workspace.test.tsx`](../../../tests/file-workspace.test.tsx) |

## 当前验证状态

本轮最终代码之后，按用户要求暂停统一测试，等待后续集中执行。这里不把实现路径、组件代码或临时浏览器观察写成当前源码的完整 AUTO、LIVE、BUILD 或 BROWSER 通过结论。

开发过程中已有的定向用例可作为后续回归入口，但不能代替最终全量、类型检查、构建、真实后端刷新和 1280×800/窄屏集中验收。

## 规则边界

- 按名称排列时，同名文件优先于文件夹；路径作为最后一个稳定兜底。
- 按类型排列时，类型是主排序键，同一类型内再按名称、同名文件优先和路径排序。因此同名文件与文件夹横跨不同类型时，以“按类型”的主规则为先。
- 类型标签由扩展名和目录类型在界面层分类，不改变 Hermes 文件数据。
- 搜索只作用于当前已读取目录，不声称搜索整棵项目树。
- 排序只改变当前展示；进入文件夹仍导航到该路径，打开文件仍按真实 owner/path 读取。
