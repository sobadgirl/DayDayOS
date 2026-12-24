---
_id: 01MA13XNADYA4VPK
---
# 模块导航位置恢复

日期：2026-11-16。修复 BOT、项目之间跳转后，点击主导航回到模块首页的问题。

## 根因与实现

`App.selectView` 原先每次构造 `{view}` 的新路由，主动丢失 `botId/botTab`、项目 owner/id、目录、文件和会话。当前 hash 路由虽支持前进后退，但没有各模块最近位置。原始 3 个 App 用户旅程均可复现失败，见 [修复前记录](evidence/navigation-restoration-before.log)。

- 主导航使用 `resumeSection`，恢复对应模块最近一次被离开保护接受的完整路由；首次进入走默认入口，重复点击当前模块不清空状态。
- 点击明确的 BOT、项目、“去聊天”仍走具体目标，不让旧位置覆盖用户的明确选择。新增 **全部 BOT / 全部项目** 作为明确回清单入口，回清单后该位置也成为模块的新位置。
- BOT 列表搜索、连接管理内层 Tab、项目搜索、活动面板与折叠栏加入受控导航状态。项目原有文件、会话和沉浸模式继续由 URL 管理。
- 导航位置记录在 `history.state`；`sessionStorage` 仅保存随机的界面身份版本号，不保存业务对象、编辑内容或密钥。重新载入时校验版本与路由白名单；退出或认证失效清空旧身份位置，新的真实上下文加载成功后只记录当前深链。
- 前进后退只记录被接受的 URL，不用旧历史条目的整份位置表覆盖最近位置。拒绝未保存离开不会更新记忆。多个路由订阅者同步身份清理，避免旧实例复活上一身份的记录。
- 不根据分页或部分读取失败的列表自动判定实体已删除。无法找到 BOT/项目时显示明确提示和返回全部列表的入口，不借另一 BOT 身份打开旧路径。

目录或对象数据仍由 Hermes 读取，没有另存一套后端状态。文件/技能编辑稿沿用离开保护；明确放弃后不恢复旧稿。本次没有新增完整页面保活、滚动位置、树的全部展开节点、BOT 内部人格文档/技能选项或外部授权流程的跨模块持久恢复。

## 回归中发现的连带问题

项目选择原有逻辑在同一事件中先选项目，再调用 `panels.show('tree')`。面板改为受控后，第二次写入旧路由可能覆盖刚选中的项目。回归精确复现 `#/projects/default/project?panel=tree` 错成 `#/projects?panel=tree`，原始失败见 [第一轮定向](evidence/navigation-restoration-targeted-first.log)。

现在 App 始终传入项目面板状态，选择项目/文件时一次提交实体及面板；异步文件加载也不覆盖已经恢复的详情面板。

## 验证

- 原始三个失败场景在修复后通过：BOT 关联项目往返、BOT 一级栏目恢复、项目 owner 跳 BOT 后恢复完整项目上下文。
- [相关定向](evidence/navigation-restoration-targeted.log)：9 文件、176 项通过，含项目搜索/折叠/详情恢复、原文件和布局组件。
- [最终定向](evidence/navigation-restoration-final-targeted.log)：登录与多订阅者隔离补充后，3 文件、62 项通过，包括深链加载后只记当前位置、不恢复旧身份其他模块。
- 最终全量：**55 文件、634 项全部通过**。解析 [JSON](evidence/navigation-restoration/vitest-final.json)确认 success=true、failed=0、所有文件 passed，见 [完整日志](evidence/navigation-restoration/tests-final.log)。使用单 worker，未放宽超时或断言。
- TypeScript 与 Vite 生产构建通过，见 [构建日志](evidence/navigation-restoration/build-final.log)；5181 预览 HTML/JS/CSS 与 dist 字节及哈希一致，见 [产物验证](evidence/navigation-restoration/preview-build.json)。原有单包体积提醒仍存在，不作为构建失败或性能通过结论。

沿用用户“浏览器由我处理”的安排，本次未操作浏览器；复现与复验使用真实 App/路由/组件的自动测试，传输替身仅存在测试中。没有把 jsdom 的结果描述为实际浏览器视觉验收。
