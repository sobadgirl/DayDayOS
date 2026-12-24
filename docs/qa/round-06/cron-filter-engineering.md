---
_id: 01MA13XNBCQND3NP
---
# Round 06 — 普通会话排除 cron

本报告负责的工程子任务只修改 `src/services/gateway/domain-api.ts` 的会话列表及对应两份测试；此子任务没有修改 App、路由、项目投影或 cron 运行详情实现，整个第6轮另包含App和运行详情集成。依据用户要求，定时任务记录从 BOT 的定时任务运行记录进入，普通会话清单不再展示它们。运行详情由另一模块提供只读查看，不能将此项表述为与 Desktop 全部交互等同。

## 原生依据与范围

原生源码根目录：`/Users/bin.chen/.hermes/hermes-agent`。

| 证据 | 结论 |
| --- | --- |
| `apps/desktop/src/api/sessions.ts:130`、`:146` | Desktop 通过 `exclude_sources` 分开普通清单与 `source=cron` 任务记录，避免最近的任务挤占普通会话窗口 |
| `apps/desktop/src/app/session/hooks/use-session-list-actions.ts:68` | Desktop 还排除 ACP、Kanban、oneshot 和 messaging 等来源；本次不照搬这些额外排除，因为 Lite 没有对应独立分区，用户此次明确要求只排除 cron |
| `hermes_cli/web_routers/sessions.py:183`、`:208`、`:214` | `/api/sessions` 将相同的 source scope 传给 `list_sessions_rich` 和 `session_count`，过滤发生在 LIMIT/OFFSET 与计数之前 |
| `hermes_cli/web_routers/profiles.py:461`、`:477` | 聚合 `/api/profiles/sessions` 同样支持 `exclude_sources`，各profile使用相同过滤再合并分页 |
| `hermes_state_sessions.py:114`、`:143`、`:1304` | SQL层用真实 `source NOT IN (...)`；置顶回填仍遵守来源过滤，不能把cron pin重新加入 |
| `tui_gateway/contracts/canonical_sessions.py:164`、`gateway/session_listing.py:26` | Canonical stored RPC 仅提供scope、limit、title、include_hidden；没有exclude_sources或offset，仍可能返回cron |
| `hermes_cli/web_routers/cron.py:488`、`:370` | Agent任务对话是 `source='cron'`；`cron_output` 是运行输出文件投影（包含Agent任务与脚本结果），不是普通会话的另一种任务别名；同次运行可同时有对话和输出文件 |
| `agent/session_source.py`、Desktop `lib/session-source.ts` | `automation` 不是定义的cron来源别名；不能按产品词汇、标题、ID前缀或cwd推断任务会话 |
| `tui_gateway/methods_projects.py:321`、`:350` | `projects.project_sessions`复用的项目树已在DB查询前排除cron/kanban/oneshot；Lite不再二次过滤或修改计数 |

## 实现

- `listSessionPage`、`listSessions`、`listAllSessions` 的原生HTTP请求都增加 `exclude_sources=cron`。实际服务器负责普通会话窗口、total与offset，所以大量新任务不会先占一页再被前端滤成空白。
- 不改变其它来源；例如Telegram或自定义`automation`仍保留。标题或ID包含“cron”也不会被误删。
- 只有REST首请求404/405时才沿既有RPC兼容路径读取。RPC无法服务端过滤，adapter精确剔除 `row.source === 'cron'`，但200条容量判断使用**过滤前**窗口。即使200条全是cron，也必须提示可能还有更早记录，不能把过滤后的空数组当作完整空历史。
- 全量RPC辅助接口在原窗口满200时仍拒绝声称完整；渐进接口保留可用记录和明确notice。HTTP认证/服务器失败不静默回退。没有向RPC传它不支持的过滤参数。
- 运行状态合并只更新已有会话，不把live列表里的cron重新加入清单。读取运行记录与可交互session恢复的行为分开，由任务详情模块单独验收。

## 验证

执行：

```sh
npm test -- tests/session-pagination.test.ts tests/domain-api.test.ts
npm run typecheck
```

2026-11-16 19:12:29 的定向结果：**2个文件、39项通过**；类型检查通过。新增6项覆盖：

1. 350条最新cron记录位于101条普通会话之前，服务端过滤后第一页100条、第二页1条，total始终101、offset按100推进。
2. RPC返回满200条cron时，结果虽无可展示会话，仍保留接口上限notice，不给出完整total。
3. RPC保留其它source、缺省source，以及标题/ID包含cron的普通会话。
4. 聚合清单原生过滤及同ID跨profile的运行状态隔离。
5. 聚合接口缺失时，各profile读取仍携带相同来源过滤。
6. RPC全量短窗口过滤正确，满200条cron仍拒绝伪造完整清单。

本agent未操作浏览器或修改真实用户数据。主agent的真实过滤证据独立归档为[来源比较](../evidence/round-06-cron-source-comparison.json)、[普通会话结果](../evidence/round-06-filtered-sessions.json)及[页面截图](../evidence/round-06-filtered-sessions.png)；任务详情的整合与浏览器结果以最终QA记录为准。

## BOT分组文档修正

以前笼统写“原生部门配置”不够准确。Desktop `plugins/hermes-bots/user-sections.ts:12`、`:151`明确：BOT的membership保存在profile `ui_meta['hermes-bots']` 的 `sectionId/sectionName`，而空组与显示顺序属于各Desktop本地插件存储（`bot-sections-v1`，同文件`:38`、`:96`）。Lite目前只按已同步的成员归属显示分组，不会仅凭后端恢复完整空组/排序。

**BOT创建/删除和分组管理尚未实现**。Lite没有创建、重命名、删除、排序分组或移动BOT的入口；本轮文档已将“读取并显示已有归属”和“完整分组管理”分开表述，没有增加本地分组业务存储。
