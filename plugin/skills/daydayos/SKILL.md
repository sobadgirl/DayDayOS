---
name: daydayos
version: 0.3.3
description: DayDayOS（连接 Hermes 原生后端的图形化 Web/桌面工作台）系统总览、界面操作指南、私有文档/数据库协议与元数据扩展规范。
---

# DayDayOS

DayDayOS 是连接 **Hermes 原生后端** 的图形化 Web 与桌面工作台。底层与 Hermes 官方客户端共享同一份 profile、会话、Bot Group、项目、看板、定时任务（cron）与连接数据，**不自建替代消息库或调度器**。

在此基础上，DayDayOS 针对「多 BOT 协作」与「本地项目文档/数据库编辑」补充了一套明文文件协议与轻量元数据约定。

**这是一个 Hub（总控路由）技能。** 正文涵盖 DayDayOS 的定位、核心板块、硬性边界与路由表；具体界面操作与私有协议细节在 `references/` 目录中——**回答或操作具体模块前，请先用 `skill_view("daydayos:daydayos", "references/<file>.md")` 加载对应参考文档**，不要仅凭记忆猜测格式。

## 核心板块（6 大模块）

左侧主导航包含 **首页、BOT、对话、项目、看板、文件**，底部为 **快速访问**（主导航会记住各模块最近打开的位置）：

1. **首页与快速启动**：一句话发起任务；发送前在 **BOT 默认目录 / 项目目录 / 自定义目录** 间三选一；显示 Hermes 看板受阻（`blocked`）任务提醒；侧栏「快速访问」展示已固定项目分组与最近 8 段单聊/群聊。
2. **BOT（目录、名片与全屏工作台）**：卡片目录（支持标签筛选）→ 浅色名片（「开始聊天」或「查看详情」）→ 10 栏全屏工作台（`SOUL / 记忆 / 日记 / 文件 / 工作空间 / 技能 / 项目 / 基本设置 / 定时任务 / 连接管理`）。
3. **对话与群聊**：聚合单聊与原生 Bot Group 群聊（自动排除 `cron` 来源会话），支持 `/` 命令与技能补全、`@` 引用文件/目录/会话、标题菜单与项目「沉浸工作」入口。
4. **项目与沉浸工作区**：文件与文件夹混排、项目详情（「文件 / 对话 / 详情」）、三栏沉浸模式（目录树 + 编辑器 + 对话），以及项目成员（`projectMembers`）管理。
5. **文档存储、`.dbase` 与多类型编辑器**：第一层文档存储（`_id`、同名子文件夹、`.config.yaml`、带 `id:` 的链接、`doc_store` CLI）、第二层 `.dbase` 数据库视图（含伴生隐藏配置目录 `.<stem>_dbase_config/`、`templates/*.md` 与 `templates.json`）、以及 Markdown 实时预览/源码/阅读编辑器。
6. **看板、定时任务与全局文件**：查看原生 Kanban 看板、Hermes Cron 任务及全局文件系统。

## 路由表 — 按任务加载对应参考文档

| 用户想了解或操作… | 加载参考文件 |
|---|---|
| 界面基本操作、入口位置、首页/BOT/对话/项目/看板怎么用 | `references/user-guide.md` |
| 文档 `_id`、同名子文件夹、`.config.yaml`、带 `id:` 链接、`doc_store` CLI | `references/doc-store.md` |
| `.dbase` 私有数据库格式、伴生配置目录 `.<stem>_dbase_config/`、独立模板与 `templates.json`、视图、关联与手动排序 | `references/dbase.md` |
| Markdown 编辑器语法约束、frontmatter 属性卡片、`_` 系统属性、标准 Markdown 链接/图片与 `.dbase` 嵌入（不支持 `[[` 双链） | `references/editors.md` |
| BOT / Profile 标签（`ui_meta['daydayos'].tags`）读取与修改 | `references/profile-tags.md` |
| 项目成员（`projectMembers`）与侧栏固定快速访问（`pinnedProject`） | `references/project-meta.md` |

## 全局硬性边界

- **严禁修改 Hermes 源码**：所有后端能力只走 Hermes 官方插件机制与 `daydayos/plugin/`。
- **命名空间隔离**：读写 `ui_meta['daydayos']` 时，严禁触碰 `ui_meta['hermes-bots']` 或 `sectionName`。
- **缓存非真源**：`.index.jsonl` 与 `.daydayos/journal.jsonl` 属于可重建缓存/日志，不要手改或当作业务真源。
- **项目成员语义**：`projectMembers` 仅表达参与关系（只有 `owner` 与 `member`），不代表自动授权或自动多 Agent 调度。
