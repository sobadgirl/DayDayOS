---
_id: 01MA13XNC06SG9YJ
---
# Round 05 — BOT 文件、工作空间与技能

## 实现与接入

本轮采用已读的 Software Architect、Code Reviewer 与 API Tester 角色方法：先核对本地 Hermes 的实际协议，再按功能拆分服务与界面，并覆盖容易误写和丢失草稿的路径。未操纵浏览器，未修改用户真实 BOT、技能、配置或文件；下面的测试使用仅存在于 tests 的 fixture，不是运行时 mock。

- `src/services/bot-profile-api.ts`：WebApp 原生 HTTP adapter。每个请求明确带当前 BOT 的 `profile`，HTTP401 为登录失效，HTTP403 保留为权限错误，因为原生文件读写也用403表示无文件权限。后端错误正文不直接显示，避免将配置值或凭据投射到错误界面。
- `src/features/bot-profile/types.ts`：功能接口与 BOT 文档/技能类型，展示层不拼协议。
- `BotFilesPanel` / `BotDocumentEditor`：人格、profile 根目录与 memories 中的 Markdown 文件，复用现有 FileEditor。保存前再次读取并比较 baseline；冲突、截断、二进制或不匹配目标拒绝写入。保存失败保留草稿。
- `BotWorkspacePanel`：查看与设置默认工作目录、进入对应文件工作区。仅提交 `terminal.cwd`；检查目录存在且可访问，已有会话仍沿用会话自己的 cwd。
- `BotSkillsPanel`：真实安装列表、搜索、完整 SKILL.md、启停、阻止 Agent 修改、正文编辑。启停与保护是不同操作；保护不禁止用户自己编辑。
- `BotProfileView`：保留概览、owner/member 项目和去聊天，新增文件/工作空间/技能 tab；`extraTabs` 供独立定时任务/原生连接模块组合。受控 tab 只交由父路由 navigate 处理，不重复确认或提前清 dirty；内部文件与技能切换自行确认。
- 迟到读写按组件 profile/选择生命周期隔离；重复提交有同步锁。dirty 通过 `onDirtyChange` 接入主应用导航、退出和刷新保护。主 agent 已接入 URL tab 与 BotProfileView props。

## 核对过的原生协议

原生根目录：`/Users/bin.chen/.hermes/hermes-agent`。

| 能力 | 协议 | 证据 |
| --- | --- | --- |
| profile home | `GET /api/profiles`，按 name 精确取 path | `hermes_cli/web_routers/profiles.py:81` 的投影、`:809` 的路由；不猜本机目录 |
| SOUL | `GET/PUT /api/profiles/{name}/soul`，写入 `{content}` | 同文件`:1005`、`:1020`；原生使用原子写入 |
| 目录与 Markdown | `GET /api/fs/list`、`GET /api/fs/read-text`、`POST /api/fs/write-text` | `hermes_cli/web_routers/files.py:1012`、`:1032`、`:1082` |
| 当前默认目录 | `GET /api/fs/default-cwd?profile=...` | 同文件`:1400` |
| 更新默认目录 | `PUT /api/config?profile=...`，`{config:{terminal:{cwd}}}` | `hermes_cli/web_routers/config_env.py:122`；在 mutation lock 下与磁盘深合并 |
| 技能列表/全文 | `GET /api/skills`、`GET /api/skills/content?name=...` | `hermes_cli/web_routers/skills.py:343`、`:436`；Desktop `src/api/skills.ts:14`、`:23` 使用同协议 |
| 技能启停/保护 | `PUT /api/skills/toggle` `{name,enabled}`；`PUT /api/skills/lock` `{name,locked}` | 后端同文件`:418`、`:395`；Desktop adapter`:33`、`:47` |
| 编辑技能 | `PUT /api/skills/content` `{name,content}`，成功结果 `success:true` | 后端同文件`:472`；沿原生 skill manager 验证与写入，不绕过保护逻辑 |

两个兼容细节已在实现中处理：

1. `tui_gateway/methods_config.py:260` 的 `config.get key=profile` getter 引用启动进程 `_hermes_home`，不能作为次级 BOT 文件根的依据。本模块选择 roster 的精确 path，缺少该 BOT 时直接失败，没有 default fallback。
2. 本地 `fs/list` 对不存在目录、非目录、无权限返回 HTTP200 加 `error` 字段。adapter 检查该字段，不能把空 entries 当合法目录后写 `terminal.cwd`。

## 验证

`npm test -- tests/bot-profile-api.test.ts tests/BotProfileManagement.test.tsx tests/BotsView.test.tsx tests/file-workspace.test.tsx`

结果：初次4文件38项通过。随后补充原生路径规范化和分类链接技能兼容回归，最新`bot-profile-api`/`BotProfileManagement`两个文件25项通过（18:49:48），`npm run typecheck`通过。覆盖：

- 次级/中文空格 BOT 与路径编码、精确 home、不回退启动 BOT、不列 config.yaml/.env；
- `terminal.cwd` 最小字段写入与 HTTP200 filesystem error；
- baseline 冲突、二进制、截断、目标错位拒写，SOUL 原子端点与技能三种独立写入；
- 原生 read-text 返回符号链接解析后的路径时正常保存；链接目标改变则拒写；
- 分类链接技能content404仅按精确owner home与完整路径读写，不按basename猜测；不降级其它HTTP错误；toggle与lock限制明确区分；
- 401/403 区分与不显示后端敏感错误正文；
- file/tab dirty 保护、受控路由无双确认、失败草稿重试；
- 迟到 profile 读响应、迟到 workspace 保存结果不污染下一 BOT；
- workspace 双击锁、技能启停/保护/编辑显式 owner；
- extraTabs 与已有概览/去聊天兼容。

## 真实数据和测试准备补充

主agent真实浏览器发现P2：技能清单84条，点击`apple/apple-notes`详情404，短名称`apple-notes`同样404。核对`tools/skills_tool.py:229,278`：清单使用支持symlink的catalog；`tools/skill_manager_tool.py:228,252`中的详情/edit/lock解析却使用`Path.rglob`，不遍历目录符号链接。本机只读目录元数据确认`~/.hermes/skills/apple`是链接目录，未读取配置或技能正文。

Lite修复：保留原生content优先；只有404且是无空段/`.`/`..`/反斜线的分类相对路径，才从该profile roster home定位`skills/<完整名称>/SKILL.md`，通过原生filesystem读取。保留返回的canonical path与完整性标志；保存前原路径重读，比较baseline和canonical target后再调用原生write-text。没有basename回退，也不遍历其它profile。此兼容使用直接文本编辑，不包含skill manager的frontmatter验证。lock仍用原生接口，404明确告知保护未改变，不自写usage sidecar；toggle继续原完整load_name。主agent负责浏览器复测，本文不把fixture通过写成真实技能写回通过。

此前只读检查了 `~/.hermes/profile.yaml` 与 `profiles/*/profile.yaml` 中的 ui_meta 段，共18个 metadata 文件，没有任何 `hermes-bots.sectionId/sectionName`。页面16个 served BOT 全部「未分组」与这批真实元数据一致，并非已确认的 adapter 缺陷。未读取或输出 config、.env 或凭据。

安全原生 E2E 准备：Lite 现有界面没有新建 group/project/board 操作；原生 `groups.capabilities` 提供 `seatable_profiles`，再用 `groups.create` 的独立 room_id/name/members 准备房间。`projects.create` 支持独立 primary_path 与 `use:false`，后者避免改 active project。文件 editor 的 write-text 可以创建/覆盖文本，但父目录须已存在；主 agent 可在独立 `/private/tmp/hermes-lite-e2e-*` 目录准备 fixture。本 agent 本轮未执行这些真实创建。

## 明确边界

- 本agent未使用浏览器；主agent已分项检查真实SOUL读取/编辑取消、工作目录与技能清单，分类技能修复待其复测。真实写回及最终证据以总体验收记录为准，不能由本文fixture结果替代。
- Markdown 文件编辑覆盖 profile 根目录与 memories 直接子文件；原始 config.yaml/.env 不展示。工作目录用结构化字段更新。未实现凭据管理。
- 技能管理目前覆盖已安装技能查看、编辑、启停与保护；没有把第三方技能市场安装/卸载纳入本轮。
- 文件保存前重读不是原子 CAS。Hermes 原生接口没有版本条件写入，重读与写入之间仍有竞争窗口；原生拒写或验证失败时保留草稿。
- 文档、技能与工作空间草稿只在内存中，没有引入新的业务持久化；项目成员仍是唯一自有持久化关系。
