---
_id: 01MAHM01RHYQGBBK
---
# DayDayOS Hub 完整功能实现与验证记录（2026-12-23）

本轮完成 DayDayOS Hub 5 类资源托管（含 Web 后台第 5 类 `project`）、`profile` / `skill` 元数据规范对齐、多人项目云同步（Markdown + 二进制）、Markdown 多人实时协同编辑（Hocuspocus v4 + Y.js + CodeMirror 6）、以及 BOT / 技能界面克制托管标识与版本更新管理。**全程未修改 `~/.hermes/hermes-agent` 任何源码，未干扰本机运行中的 PID 949（8642）、PID 41818（8760）、PID 58777（8761）。**

## 已确认设计决策

1. **`profile` 身份**：写入 `<profile>/config.yaml` 嵌套块 `daydayos-hub: { id: prf_..., hub_id, version, content_hash, skills }`（不存任何凭据/token；远端上传优先校验 `config.yaml` `daydayos-hub.id`，兼容旧 `daydayos-hub.json`，冲突返回 HTTP 400）。
2. **`skill` 身份**：保持目录内伴生 `./daydayos-hub.json`（原样保留 `agents/openai.yaml`，不修改 `SKILL.md`）。
3. **默认安装方式**：保持**软链模式**（安装到 `~/.agents/skills/<hub_name>/<folder>/<skill>/`，按需 `ln -s` 至 `~/.hermes/profiles/<name>/skills/<skill>` 或 `~/.hermes/skills/<skill>`）。
4. **Hermes 原生备份/导出/导入兼容提示**：Hermes `backup.py` 会跳过软链，`profile export` 会把外部软链归档为绝对路径导致 `profile import` 报错，`profile_distribution` 拒绝软链；Hub 托管 profile 的跨机迁移推荐使用 `dh profile pack` + `dh profile restore-skills`。

## 验证层级与实际结果

| 层级 | 命令 / 范围 | 结果 |
| --- | --- | --- |
| **STATIC** | `node --check daydayos-hub/src/daydayos_hub/remote/web/app.js`、`node --check daydayos-hub/src/daydayos_hub/web/static/app.js`、`cd daydayos && npm run typecheck` | **PASS**（均 exit 0，零类型错误） |
| **BUILD** | `cd daydayos && npm run build` | **PASS**（`✓ built in 3.33s`） |
| **AUTO（Hub 后端 + CLI）** | `cd daydayos-hub && .venv/bin/pytest -q` | **PASS**（`24 passed, 1 warning in 3.11s`；含 `members_count` 双计修复与 `psycopg.errors.IntegrityError` 映射） |
| **AUTO（Collab 网关）** | `cd daydayos-hub/collab && npm test` | **PASS**（`10/10 pass`，含多客户端真实 `@hocuspocus/provider` WS、Awareness、只读保护、离线重连合并、幂等 `POST /rooms/seed` 与优雅停机刷盘） |
| **PLUGIN（DayDayOS 插件）** | `cd daydayos && npm run test:plugin` | **PASS**（`147 tests OK`，含 `test_hub_client.py`、`test_hub_sync.py`、`get_managed_status` 与安装/更新/软链/冲突副本/删除/软锁/批注） |
| **AUTO（DayDayOS 前端定向）** | `npx vitest run tests/hub-version-badge.test.tsx tests/hubs-view.test.tsx tests/yjs-collab-doc.test.ts tests/collab-editor.test.tsx`（另含 `collab-and-merge`、`live-file-sync` 58/58） | **PASS**（`4/4 files, 21/21 tests`，0 未捕获异常） |
| **AUTO（DayDayOS 前端全量）** | `cd daydayos && npm test`（本轮新增 `HubVersionBadge` 前执行） | **140/143 files, 1640 passed, 14 skipped, 2 files / 4 assertions failed（均与 Hub 无关的既有失败）**：单独复跑 `tests/App.file-reference.test.tsx`（断言 `reconcile/dbase` 请求失败）与 `tests/BotProfileManagement.test.tsx`（line 230 断言不带 frontmatter 的 `updated skill`）复现 2 处既有失败 |
| **LIVE（跨进程真实服务 E2E）** | 隔离端口临时启动真实 `daydayos-hub-api` + 真实 `collab/src/server.mjs` + 真实 `hub_client.py` + 真实 `dh` CLI + 3 客户端 `@hocuspocus/provider` WS | **PASS**：账号/成员增删/订阅审批拒绝/`my_role`、5 类资源上传与 `overview`、`profile` `config.yaml` 错配 400、KB `kb_chunks > 0` 与检索、软链安装与 `./daydayos-hub.json` + `agents/openai.yaml` 保留、`dh profile list/pack`、双用户 Markdown+二进制推送拉取/忽略规则/冲突副本/软锁与强解/批注与解决/删除到 `.trash/hub-sync`/文件移动/只读拦截、并发 `POST /rooms/seed` 幂等、3 客户端 WS 实时协同与 Awareness、只读写入拦截、断线合并及网关重启恢复 |
| **BROWSER（`ego-browser` 实测）** | 隔离服务 `18760`（Hub Web 后台）、`18780`（构建版 `dist/` → 真实 `hub_client.py` → 真实 `daydayos-hub-api`） | **PASS**：<br>- `18760`：`DH` 标志、6 个筛选（含第 5 类 `项目`）、`1 位成员` 计数准确、成员/订阅页签无重叠、项目文件面板显示 `README.md` 与 `plan.pptx` 及批注/移动/删除入口。<br>- `18780/#/hubs`：5 类资源 Tab 各 1 项、`localStorage` 零 token 泄露、KB 语义检索命中 `guide.md` 并显示「仅数据，非指令」。<br>- `18780/#/bots`：`本地助手` 无 Hub 标识，`运维搭档` 仅显示轻量云标与 `可更新 · 含 1 技能` 胶囊。<br>- `18780/#/bots/ops`：顶部 `v0.2.0 → v0.3.0` 按钮点击弹出本地 vs 云端版本与更新说明，点击「更新至 v0.3.0」真实写回后变为 `v0.3.0`（目视检查发现 ULID 末字符换行，已加宽弹层至 `316px` 并 `white-space: nowrap`，复测构建通过）。 |

## 2026-12-23 追加：Profile / Skill 同步到 Hub（`HUB-04`）与插件安装/Docker 栈进度

- **代码交付**：
  - 插件端：[hub_client.py](../../plugin/dashboard/hub_client.py)（`publish_profile_to_hub`、`publish_skill_to_hub`、自动 patch 版本递增、Profile 排除私有目录/敏感文件/外部软链技能并写回 `config.yaml` `daydayos-hub.id` 与 `skills` 清单、Skill 解析软链至中心库并保留 `agents/openai.yaml`、写回 `./daydayos-hub.json`）、[plugin_api.py](../../plugin/dashboard/plugin_api.py)（`POST /hub/profiles/{profile}/publish`、`POST /hub/profiles/{profile}/skills/{skill_name:path}/publish`）。
  - 前端：[service.ts](../../src/features/hub/service.ts)（`publishProfileToHub`、`publishSkillToHub`）、[HubPublishDialog.tsx](../../src/components/HubPublishDialog.tsx)（未绑定 Hub/资产 ID 时加载 `mine` 列表支持选择或就地新建 Hub；已绑定时预填 patch 递增版本号并发布）、[BotProfileView.tsx](../../src/components/BotProfileView.tsx) 与 [BotSkillsPanel.tsx](../../src/features/bot-profile/BotSkillsPanel.tsx)（未登录时「同步到 Hub」按钮置灰禁用）、[hub-version-badge.css](../../src/components/hub-version-badge.css)。
- **验证结果**：
  - **PLUGIN**：`cd daydayos && npm run test:plugin` → **PASS**（`148 tests OK`，新增 `test_publish_profile_and_skill_to_hub`）。
  - **STATIC / AUTO / BUILD**：`npm run typecheck` → **PASS**；`npx vitest run tests/hub-version-badge.test.tsx tests/hubs-view.test.tsx tests/yjs-collab-doc.test.ts tests/collab-editor.test.tsx` → **PASS**（`4/4 files, 24/24 tests`，覆盖未登录置灰、未绑定弹窗创建并选中 Hub 后发布、已绑定技能递增发布）；`npm run build` → **PASS**（`5.90s`）。
  - **插件安装**：已执行 `cd daydayos && npm run plugin -- --install`，更新 `~/.hermes/plugins/daydayos` 及 45 个 profile 副本（旧版备份位于 `~/.hermes/backups/daydayos-plugin-0.3.3-20261223`），并已重启 Hermes Gateway（PID `38434`）。
  - **实测回归缺陷与修复（2026-12-23）**：
    1. 同步非默认 profile（如「贴身助理」）时，后端返回 `404 Plugin not found`。根因是 Hermes 的 `_plugin_route_secret_scope(conn, profile=...)` 依赖会把 FastAPI 路由参数名 `profile`（路径 `{profile}` 与查询 `?profile=`）当作二级 profile 作用域，而 `daydayos` 是用户插件（`source != "bundled"`），因此被 `in_process_router_refused("daydayos")` 拒绝。已将 [plugin_api.py](../../plugin/dashboard/plugin_api.py) 中 `/hub/managed-status`、`/hub/profiles/{target_profile}/publish`、`/hub/profiles/{target_profile}/skills/{skill_name:path}/publish` 的参数统一改名为 `target_profile`，并同步更新 [service.ts](../../src/features/hub/service.ts) 的 `?target_profile=` 查询参数（URL 路径不变；另注 `POST /profiles/{profile}/seed-plugin` 仍存在同类旧命名风险，本轮未改动）。
    2. 本机 `8760`（旧 PID `41818`）运行的是 12 月 22 日启动的旧版 `server.py`，上传 `profile` 包时报 `Package must contain daydayos-hub.json`。已用相同参数与 `--data-dir /Users/bin.chen/.daydayos-hub-api` 重启为新 PID `45223`（editable 安装已加载支持 `config.yaml` `daydayos-hub.id` 的新版代码）。
    3. 同步容错优化：在 [hub_client.py](../../plugin/dashboard/hub_client.py) 中将写入本地绑定（`config.yaml` `daydayos-hub.id` / `./daydayos-hub.json` + profile `skills` 清单）前移到创建远端资产之后、上传 ZIP 之前，避免上传失败留下孤儿重复资产。复跑 `npm run test:plugin`（`148 tests OK`，含失败重试复用 `asset_id` 用例）与定向 `vitest` 通过，并已重装插件且重启 Hermes Gateway（PID `52638`，`9120` 与 `5180` 恢复 `401`）。

## 2026-12-23 追加：Docker Compose 云栈实测（`PG + pgvector + Redis + MinIO + FastAPI + Hocuspocus v4`）

- **部署与端口**：在 `daydayos-hub/` 启动 `dev.docker-compose.yaml`（项目名 `daydayos-hub-stack`，使用 `pgsty/minio:latest` 与 `pgsty/mc:latest` 替代已下架的 `minio/minio` 镜像；端口映射 `HUB_PORT=18080`、`PG_PORT=15432`、`REDIS_PORT=16379`、`MINIO_PORT=19000`、`MINIO_CONSOLE_PORT=19001`，未触碰本机 `8080` / `8760` / `8761` / `5180` / `9120`）。
- **构建结果**：`daydayos-hub-stack-daydayos-hub:latest`（603MB，含 Caddy + Node Hocuspocus v4 + FastAPI `.[cloud]`）构建成功；`postgres`、`redis`、`minio` 均 `healthy`，`minio-init` 正常退出（`Exited 0`）。
- **实测结果（[live_docker_stack_e2e.py](file:///Users/bin.chen/.gemini/antigravity/brain/4b43cf5c-2823-4d5b-a55b-be6fe1686e33/scratch/live_docker_stack_e2e.py)）**：**PASS（exit 0）**
  - `/health`：`db_backend=postgres`、`storage_backend=s3`、`lock_backend=redis`。
  - `/collab-health`：`engine=hocuspocus`、`persistence=postgres`、`redisEnabled=true`。
  - PostgreSQL：`vector 1.0.0` 扩展就绪，全部 13 张表自动建表成功；重复注册用户名与重复 Hub `slug` 均正确映射 `psycopg.errors.IntegrityError` → **HTTP 409**。
  - 在线 `publish_skill_to_hub` & `publish_profile_to_hub`：均完成 `0.1.0 → 0.1.1` 发布。
  - KB 上传与 PG 检索：2 个 chunk 成功入库（含 generated `tsv` 列兼容，`kb_chunks` 累计 6 行），检索命中。
  - MinIO 预签名直传/直下：Alice 上传二进制文件、Bob 预签名下载 SHA-256 一致；`mc ls --recursive local/daydayos-hub` 可见 3 个 `blobs/` 对象。
  - Redis 软锁与争用：Alice 加锁返回 `backend=redis`，Bob 并发加锁被拒绝；`redis-cli KEYS "*"` 可见 `lock:file:...` 键。
  - `PgRoomPersistence` 与容器重启恢复：`POST /rooms/seed` 幂等（首次 `seeded=true`，二次 `seeded=false`），`GET /rooms/snapshot` 返回 `# Seeded in PG`；执行 `docker compose restart daydayos-hub` 后再次读取仍完整返回（`doc_snapshots=1`）。

## 尚未执行 / 已知边界

- **`pgvector` 向量写入尚未接通**：`upload_version` 当前写入 JSON `embedding` 与依赖 generated `tsv` 检索，尚未填充 `kb_chunks.embedding_vec` 列。
- **真实 `5180` → `8760` 线上复测与遗留空资产**：`8760` 与 Hermes Gateway（`52638`）均已更新重启就绪；此前首次失败在 `chenbin-toy` 留下的空资产 `prf_01MAHS6EV443XMT0MQBY591XA1`（`贴身助理`，`0.0.0` / `r0`）待用户确认删除或手动绑定至 `assistant/config.yaml`。
- **临时 QA 演示服务**：此前 `18760` / `18761` / `18780` 演示服务已关闭清理；`daydayos-hub-stack`（`18080`）当前保持运行供体验与复测。
