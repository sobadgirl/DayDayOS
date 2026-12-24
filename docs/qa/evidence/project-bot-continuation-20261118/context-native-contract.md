---
_id: 01MA13XNPQP4HQ8Q
---
# 项目目录对话发现：原生契约

日期：2026-11-18。证据层：STATIC / CONTRACT（本机原生源码与现有原生测试只读核对）。本文件不代表 LIVE 请求、真实发送或 BROWSER 验收；没有读取数据库内容或凭据。原生源码根为 `/Users/bin.chen/.hermes/hermes-agent`。

## 可以读取什么

`hermes_cli/web_routers/sessions.py:183–242` 的 `GET /api/sessions` 接受 `profile`、`cwd_prefix`、`limit`（不超过 100）、`offset`、`min_messages`、`archived`、`order`、`exclude_sources`。目录过滤同时传入原生列表与计数；过滤发生在 SQL 分页前。响应逐行标注实际 profile。本轮采用单 BOT、单项目根的普通会话查询，固定 `limit=100&min_messages=0&archived=exclude&order=recent&exclude_sources=cron`。

`hermes_state_sessions.py:87–95` 以目录自身或带分隔符的子目录匹配，转义 SQL LIKE 的 `%`、`_`，因此 `/a` 不会因字符串前缀误含 `/ab`。这是原生保存的 cwd 字符串筛选，不是权限验证、realpath/symlink 等价判定或 Git worktree 的完整项目归属算法。普通空格、中文和通配字符作为原始参数交给 URLSearchParams 与原生 SQL。

纯文件系统根 `/` 的原生子目录匹配会生成 `//%`，不能据其空结果宣称无对话。本轮 API 明确拒绝纯正/反斜杠根并要求具体项目目录，不用无过滤扫描补救；Windows 具体盘符/目录路径不被此检查改写。项目没有原生根目录时不可查，不回退聊天 BOT 的默认目录。

`hermes_state_sessions.py:1303–1324,1425–1449` 保持同一 cwd/source 过滤进行 pinned 回填。原生固定会话可以例外带出归档行；应保留 `archived` 标记，不能前端剔除后仍沿用总数。回填可令一页超过 100 条并在多页重复，因此 cursor 按请求大小加 100，不按响应行数。多根、嵌套根及不同 BOT 的总数不能相加为唯一会话数；去重身份是 profile + 原生 stored ID。计数与空页矛盾时本轮显式报告该查询未完成，不宣称空。

## 目录候选不是跨 owner 项目绑定

- `gateway/session_policy.py:15–19` 的创建字段没有 project ID；`gateway/session_local.py:284–305,334` 按 actor/authority profile 创建。Lite 的 [创建调用](../../../../src/services/gateway/domain-api.ts) 仍提交聊天 profile + cwd。
- `tui_gateway/methods_projects.py:27–37,123–130` 的 `projects.for_cwd` 查询 profile 自己的 projects.db；`hermes_cli/projects_db.py:462–477` 按最长目录归属。assistant 查询返回 null 不能抹掉 default 已知工作区项目，也不能解释为该磁盘目录不可用。
- `tui_gateway/methods_config.py:152–165` 的 `projects.project_sessions` 只读取指定 profile 的数据库；`project_tree.py:36–43` 给每行标记请求 profile。default 项目 owner 历史不会仅因 assistant cwd 相同而自动纳入 assistant 会话。
- `hermes_cli/web_routers/profiles.py:674–750` 的跨 profile tree 按目录 mergeKey 合并 explicit/auto 投影，explicit 标签/ID优先，行仍属于原 profile；分组标题不表示统一 owner。该接口 `hydrate=False`，受 session_limit 窗口限制，没有 offset，合并器也未将所有 profile 的 sessionIds 合并，不能替代本轮分页发现。

原生 `tests/hermes_cli/test_profiles_sidebar_scope.py:145–245` 覆盖目录分组和独立 profile 范围；`tests/hermes_state/test_hermes_state.py:1456–1493` 覆盖目录边界与字面通配字符（这些是已有测试源码证据，本轮没有运行它们）。

## 权限、失败与只读边界

本轮目录方法只有原生 REST GET，不 resume/create、不改 cwd、不写项目关系，不额外读取 runtime 状态。每个 profile 的读取受实际认证约束；本地存在 BOT 不等于接口授权。`tests/gateway/test_native_http_auth.py:112–139` 明确记录 profile grant 对其他 profile/all 聚合的拒绝行为。

`gateway/session_controls.py:567–578` 的 stored RPC 只有最多 200 条窗口，没有 cwd_prefix/offset，不能作为失败目录查询的兼容成功。HTTP 401/403/404/405/503、损坏存储、畸形分页和错 profile/缺 stored ID 都必须暴露为查询失败，保留其他成功来源与重试入口。

## 原可发现性断点

当前项目标题选择器可临时保留路由指向的会话，即使 owner 原生历史没有它；离开/换聊后这个临时条目不等于可重新发现的历史。全局最近只取有限窗口，并按聊天 profile 的原生项目登记归组。原生记录没有因此丢失，缺口在原项目内重新找到该段讨论。新增目录候选读取针对这个缺口，不新增持久化业务映射。

本轮工程验证与边界见 [实现记录](directory-implementation.md)。
