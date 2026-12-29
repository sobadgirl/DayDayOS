---
_id: 01MAY10PQS8BJA8Y
---
# Hermes v1.1.2 原生适配与旧项目成员迁移

日期：2026-12-28。用户确认：直接在当前 DayDayOS 同批未提交代码中开展，不新增功能；先适配及迁移原生后台 API/项目分组，项目允许必要微调。用户正在使用应用，本轮不重启 Gateway、不构建/打包 Desktop、不切换运行后端。

## 范围与已改动

- 同步官方稳定标签 v1.1.2（d8778557d325），继续兼容正在运行的 v1.0.0。新增官方纯模块/选段依赖，保留本项目 UI；当前不支持 Electron user-device bridge，不将官方远程执行桥假装已经可用。同步源由显式 HERMES_AGENT_DIR 指向只读 checkout，正式运行无需这份源码。
- 项目共享：原生 agents 显式存在才走新版路径，旧版本仍按原有 per-profile 项目和 ui_meta 成员。新版依原生项目 ID 去重，使用一个附属 BOT 路由但不把它当作官方 founder/owner；原生集合由 projects.get / projects.set_agents 读取与修改。移除及添加清楚说明可见性变化，旧组保持原动作。新写入不再维护旧业务成员副本；旧数据保留供安全迁移和回退。
- 项目分组：各共享 Agent 用官方 projects.project_sessions 得到分组结果再以 profile + session ID 去重；非关联 BOT 的同目录讨论继续保留在原选择器，不混入原生项目分组。快速访问仍使用既有项目固定/排序交互；新版 UI 键 @shared:projectId，旧键读取映射、UI 状态非破坏性兼容复制，不含项目业务数据。项目页使用原生项目成员名单；文件、.dbase、Markdown、协同和看板维持既有真实来源。
- 后端插件项目启动聚合、文件路径核验和计数调用官方 Projects service，支持共享 host store 的 profile scope；不使用旧 per-profile SQL 推断共享。旧/新均按官方 active project 语义。新后端群目录优先 groups.list_all，保留旧兼容。外部官方客户端项目变更在新版本聚焦时刷新。
- 未做后续新功能（Browser、Goal、记忆审核、Inbox 等）。本次不修改任何官方 Hermes 源码，也不更新正式 Hermes、安装插件或构建 Desktop。DayDayOS 独立的文件/索引/Hub 与 UI 个性化不强行删除：这是产品差异化和现有功能，不能从上游共享项目推导为已完全替代。

## 一次性生产迁移步骤（暂未执行）

1. 约定维护窗口，先备份 Hermes profiles、会话及项目数据，保留当前 DayDayOS 代码和正式运行版本；用户确认可以暂停使用后才切换。先在独立复制的数据环境检查官方共享项目旧库迁移 ID/目录及冲突。
2. 使用当前运行版本前端核对是否还有浏览器 localStorage 时代的旧成员（旧版会在合法读写时迁出已知项目）；如仍有浏览器独有记录，在切换前通过旧版执行一次安全同步。脚本只处理 profile.yaml 中的 legacy DayDayOS 成员，不访问用户浏览器。
3. 构建离线 dry-run：新的官方 Python 运行环境及未修改的 v1.1.2 源码，例如 `python scripts/migrate-project-members.py --home /path/to/copied-hermes-home --upstream /path/to/hermes-v1.1.2`。默认只读原库并生成临时 SQLite backup，然后在快照上通过原生 service 迁移，不写原库。输出项目 ID、旧/新 agents 集合、blocked 和 sha256；不输出凭据或原始整份 profile。
4. 逐项核对变更：保留所有已原生附属 Agent，只追加旧 UI 成员；未知/归档项目、失效 BOT 或相同 ID 对应不同根等列为 blocked。不得在旧的自建成员数据上自动持续同步；旧成员之前只是表示参与，迁移后会获得原生项目可见性，必须确认候选名单后再切换。对有冲突的项目停止迁移并人工核对。
5. 上游纯净升级和用户批准维护窗口后，使用实际升级后官方版本重新 dry-run。经核对后才执行 `--apply --expect <sha256> --offline-confirmed --receipt <new-file>`；脚本通过同一官方 projects service 添加成员，创建独占迁移回执和原项目 DB 快照，写后回读。写入非跨项目原子事务；失败保持 pending 回执，核对实际已完成项和备份后再决定恢复。不要删除旧 profile 元数据或再次将旧数据自动并入，以免重授已取消的共享。
6. 确保项目 ID、目录、每 BOT 的已有历史/草稿、快速访问、看板、文件链接、.dbase/协同与旧版本兼容性均真实验证。在用户允许的维护窗口部署 DayDayOS 插件、重启 Gateway 与构建/运行 Desktop；未完成则不宣称上线完成。

## 验证与已知限制

- 初始当前工作树有 157 个未提交文件变更；用户明确确认同批处理。先保存隔离副本用于识别基线失败，仅将通过的 vendor 修改回写当前代码，然后直接在当前工作目录继续，未回退、提交或 stash 用户修改。
- 原始隔离基线：typecheck 通过；全量测试 152 文件中 136 passed / 15 failed / 1 skipped，1700 passed / 48 failed / 14 skipped。历史失败需单独核对 timeout、选择器或实现，不计为本轮新回归，不能宣称现有所有场景通过。保留原始日志。
- 上游固定 tag 同步：46 个文件 0 差异；初步共享代码类型检查通过，8 文件 75 个定向用例通过（gateway、chat-composer、projection、renderer、pagination、session-command）。
- 后续项目测试/两版本真实官方 service 的隔离数据库验证见下方追加记录。不会因测试成功自动部署。
- `projects.set_agents` 是完整集合替换且未提供原子 CAS；单客户端串行、写前重读、写后回读与未知结果不自动重试。正式多人并发修改仍应在维护窗口核对。原生跨机器同步不是本轮范围。旧 UI 键存在相互矛盾的多份状态时不自动覆盖。
- 原生项目共享的实际 Gateway、认证、浏览器布局、Desktop 安装及系统权限未在线全量验收；用户当前使用中的应用和正式数据保持不变。


### 2026-12-28 当前代码阶段最终定向证据

| 类型 | 实际结果 |
| --- | --- |
| STATIC / CONTRACT | 官方 v1.1.2 固定提交 `d8778557d325ba4ad5c7da02ec9717c7e7b72e66`；46 份 vendor 0 差异；源代码中识别 53 个原 v1.0.0 已使用的已知 RPC，无被 v1.1.2 删除项，新接入 groups.list_all、projects.set_agents。源码红线：本机 v1.0.0 HEAD `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`、Git status 空。 |
| TYPE | 当前项目 `npm run typecheck` PASS（无 Desktop 构建）。 |
| AUTO | 14 文件 / 120 项定向通过（native-projects、project-members、project-pins、project-management、project-directory-conversations、board-project-context、gateway-client、chat-composer-service/model-service、chat-message-projection 两文件、chat-message-renderer、session-pagination、session-command）。首次新增 pin 测试使用了错误的 Map 读取方式，修正后重新执行全组通过；首次 share 确认遗漏 confirmLabel，补齐后 typecheck 通过。 |
| CONTRACT / 隔离 Python | 使用原始/最新 Hermes 源码与既有 Python 3.11 环境、独立 HERMES_HOME 和 DAYDAYOS_HOME，旧版 sessions_api 5 通过/1 native sharing 用例跳过，新版 6 通过；plugin_api 旧版及新版各 21 项通过；新版一次性原生迁移测试 1 项通过（原库字节不变、snapshot plan、实际隔离 apply、回读、拒绝重复）。初次新版本旧测试 fixture 缺 folder label、错误 active_id，改为官方真实旧 schema 后两版本通过。 |
| 真实数据只读预检 | 2026-12-28 使用实际 Hermes 项目 DB 的读取快照运行默认 dry-run（没有 --apply）：4 个项目需要追加原生共享，共 26 条旧成员关系，0 个 blocked。无生产写入，仅候选；维护窗口仍须重新生成和审核。 |
| 未执行 | 不执行 Desktop 构建/打包、插件安装、正式 Gateway 重启、正式 Hermes 升级、真实数据 apply、正式运行的端到端 BROWSER/LIVE。原始全量基线 48 失败，后续须重验/归因，不宣称全量通过。 |

三个交付物：代码位于 `src/`、`plugin/dashboard/`、`scripts/migrate-project-members.py`；产品/设计/架构/功能/说明/追踪已同步；工具入口及 maintenance guide 已新增迁移与禁止运行中的服务重启规则。当前未提交、未推送，不回退用户既有改动。
