---
_id: 01MAEAE8WHCKA1V5
---
# DayDayOS 接入 DayDayOS Hub 与权限模型（定稿简化版）

状态：已按本简化方案完成首期代码接线并通过 AUTO / STATIC / PLUGIN / TYPECHECK / BUILD 验证 ｜ 更新：2026-12-22
关联文档：[本地优先协同方案](local-first-collab-sync.md)、[DayDayOS Hub 远端服务端设计](../../../daydayos-hub/docs/远端服务端设计.md)

## 1. 一句话结论

**砍掉“多用户切换”和“专属 Hub 链接”两套多余概念**，回归最清晰、最标准的模型：

> **DayDayOS 本地只登录一个 `daydayos-hub` 账号（不登录也能 100% 离线使用）→ 通过多个 Hub 区分不同组织/空间 → 每次访问某个项目或资产时，由 `daydayos-hub` 服务端直接按“当前登录用户在该 Hub 里的角色”判定权限。**

## 2. 为什么这样最清晰

| 维度 | 旧草案（专属 Hub 链接） | 现方案（账号 + 多 Hub 角色） |
| --- | --- | --- |
| 本地用户体系 | 容易纠结离线/在线用户绑定 | **无需多用户切换**：当前机器 1 个登录态（或未登录纯离线） |
| 组织/空间隔离 | 靠一堆不同链接区分 | **多 Hub 天然区分**（个人 Hub / 团队 Hub / 公开 Hub） |
| 鉴权凭据 | 额外引入 `dhk_...` 能力链接（有转发泄密风险） | **复用标准登录 `access_token` / `refresh_token`** |
| 权限判定 | 解析链接 → 查作用域 → 再查角色 | 服务端直接查 `(current_user, hub_id)` 的 `hub_members` / `subscriptions` 角色 |
| 审计归属 | 链接被转发后分不清是谁 | 始终准确落在真实登录账号上 |
| 退出/换号影响 | 需处理多链接覆盖 | 仅改变远端权限，**绝不丢任何本地文件** |

## 3. 核心设计

### 3.1 凭据与配置分层（无密钥进项目目录）

| 位置 | 存放内容 | 是否含敏感凭据 |
| --- | --- | --- |
| 本机 `~/.daydayos-hub/providers.json`（`chmod 0600`） | `endpoint`（支持后续多自建服务端）+ 当前登录态 `access_token` / `refresh_token` + 用户摘要 | **是**（仅插件读写，**不进浏览器 `localStorage`、不进日志、不进项目目录**） |
| `<projectRoot>/.daydayos-hub.yaml` | 仅项目绑定信息：`version`、`endpoint`、`hub_id`、`project_id`、`collab_enabled`、`sync_mode`、`ignore` | **否**（可安全分享或提交 Git） |
| 浏览器前端内存 | 脱敏用户信息（`user_id`、`username`）、已接入 Hub 列表与 15 分钟短期房间 `sync-ticket` | 否 |

`.daydayos-hub.yaml` 示例：

```yaml
version: 1
endpoint: https://hub.example.com
hub_id: hub_01J...
project_id: prj_01J...
collab_enabled: true
sync_mode: auto
ignore:
  - "~$*"
  - "*.tmp"
  - ".env*"
  - ".daydayos/**"
```

### 3.2 权限规则（完全复用 `daydayos-hub` 既有 Hub 角色）

| 当前用户在该 Hub 的角色 | 项目浏览与拉取 | Y.js 实时协同 | 文件上传/新建/推送 | 资产管理（Skill/Partner/KB/Template） |
| --- | --- | --- | --- | --- |
| `owner` / `admin` | 允许 | `write` | 允许 | 允许 |
| `contributor` | 允许 | `write` | 允许 | 可发布/更新 |
| `subscriber` / 公开读者 | 允许 | `read`（只读） | 拒绝（`403`） | 仅只读/MCP 检索 |
| 无权限 / 未登录 / 断网 | 降级纯本地 | 离线模式 | 提示无权限或离线 | 仅展示提示，不阻塞本地 |

### 3.3 界面与流程

1. **主导航新增 `Hub` 页**：
   - 未登录时：显示「登录 / 注册 DayDayOS Hub」（填服务地址 + 用户名密码），并明确提示“不登录也可完全离线使用本地项目”。
   - 已登录时：展示当前账号（`@username`）+ **全部可见 Hub**（我拥有的 / 我加入的 / 我订阅的，可直接新建 Hub）。
   - 点开任意 Hub 后查看该 Hub 提供的 **5 类资源**：`Project`、`Partner`、`Skill`、`Knowledge Base`、`Template`。
   - 点 `Project` 可**绑定到已有本地项目**（写 `<projectRoot>/.daydayos-hub.yaml`）。
   - 退出登录：清除本机 `~/.daydayos-hub/` 中的 token，**所有本地项目与文件原封不动**；已绑定项目自动转为离线/无权限态。
2. **项目工作区与沉浸编辑区**：
   - 读取到 `.daydayos-hub.yaml` 时显示轻量状态标签（`离线` / `同步中` / `已同步` / `只读` / `无远端权限`）。
   - 未绑定 `.daydayos-hub.yaml` 时零远端请求，保持今天 100% 离线体验。
3. **Y.js 实时协同与离线落盘**：
   - `daydayos/src/features/collab/yjs-collab-doc.ts` 基于真实 `yjs` + `y-indexeddb` + `@hocuspocus/provider` 实现 `CollabDocAdapter`。
   - 有网且有权限时：插件用本机 token 代换短期 `sync-ticket` 连接 Hocuspocus `/ws`。
   - 断网 / 无权限 / 未登录时：自动降级为本地读写 `.md` + `y-indexeddb` 本地缓存，恢复网络后重连同步。

## 4. 对比上一版需要撤回/调整的准备项

在上一轮暂停前落盘的底层准备中，本简化方案：
- **保留**：`daydayos-hub/src/daydayos_hub/remote/store.py`（SQLite/PG 双后端 `ServerStore`）及 `daydayos/package.json` 已安装的 `yjs`、`y-indexeddb`、`@hocuspocus/provider`。
- **开干时移除**：`hub_access_links` 表（`db_schema.sql`）与 `"link": "lnk"` 前缀（`ids.py`），不再引入专属 Hub 链接。
- **环境说明**：本机 OrbStack/Docker daemon 当前未启动，实跑 `docker compose up` 需先启动 OrbStack。

## 5. 只需最后确认 2 个小点即可开干

1. **自建多服务端**：一期默认按 **1 个 `daydayos-hub` 服务地址** 登录使用（底层配置结构保留 `providers.json` 数组，以后随时支持同时连公司自建 Hub + 官方 Hub），可以吗？
2. **项目绑定与 5 类资产一期范围**：一期先落地 **登录/注册 + 多 Hub 列表 + 5 类资源浏览 + 将远程 Hub Project 绑定到已有本地项目（写 `.daydayos-hub.yaml`）+ Y.js 实时协同桥接 + PG `ServerStore` 接线**；Partner/Skill/Template 一键安装、KB 搜索 UI 及“一键新建本地项目拉取/本地一键发布远程”放到二期，OK 吗？
