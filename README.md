# DayDayOS

面向普通用户的 Hermes Web 客户端：用 BOT 详情、常驻会话列表、项目工作区、文件和看板重新组织原生能力。BOT 详情中可编辑人格与记忆文件、设置工作目录、管理技能和定时任务，以及使用统一的连接管理。它真实连接 Hermes Desktop/WebApp 使用的后端，不依赖 Dashboard 页面。默认以 Web 应用运行，也可以[从源码在本机构建桌面应用](#桌面应用从源码构建)；不提供安装包分发。

## 当前可用入口

2026-11-20 当前增量：[可信发送时材料、原问题与回复分层](docs/qa/customer-acceptance/material-provenance-20261118.md)。Hermes 原生用户行保存版本化的发送时材料来源；Lite 严格校验后把问题、材料摘要、警告和发送时正文分层，刷新后恢复同一快照，旧/损坏消息继续显示完整公开原文。1280 与有效 1024×640 的摘要/展开和局部键盘已验；本机默认模型路由返回 `model_not_found`，成功模型回答单列开放，具体边界见[当前交付结果](docs/qa/customer-acceptance/completion.md)。

- **BOT**：查看真实技能数、普通会话数与默认模型；新建 BOT；在目录点击组名改名，点击 BOT 卡片上的分组换组，也可以就地新建和解散分组。
- **BOT → 基本设置**：编辑显示名、简介与默认模型。文件、工作空间、技能、定时任务和连接管理各有独立入口。
- **对话**：真实聊天、流式回复和历史分页；顶部“会话操作”可修改标题、归档、恢复或确认删除，列表可切换“已归档”。群模式可新建原生 Bot Group。单聊页的思考与工具调用收在一处可展开区域；右侧栏可开合、可拖动宽度，默认列出本对话产物，项目内会话可浏览项目根目录（只读）；输入框可放大。
- **项目 / 文件 / 看板**：全高工作分栏、真实文件编辑、项目成员与原生看板关联；主导航记住各模块最近位置。
- **连接管理**：并排“已连接 / 连接器市场”，浏览、添加和管理 Hermes 原生连接。

2026-11-26 增量（对话页调整，解析、预览、斜杠命令与 Markdown 渲染改按官方实现）：浏览器验收**未执行**。2026-11-28 已把自动化测试对齐到现有代码（[记录](docs/qa/test-alignment-20261128.md)）。下面的历史结论不覆盖这一增量。

2026-11-17 历史增量完成代码、集成和集中界面验收：自动化 67 个文件、797 项通过，TypeScript 与生产构建通过。这些是历史版本结果；当前结论与保留边界见[交付结果](docs/qa/customer-acceptance/completion.md)和[需求与证据对应](docs/qa/customer-acceptance/final-gates.md)；[验收记录](docs/qa/RESULTS.md)保留历次证据。以上不表示全部外部授权、全部设备或80个场景的每个状态均已真实操作。

## 本机启动

先确保 Hermes WebApp listener 已运行，默认地址为 `http://127.0.0.1:9120`，并可使用你的 Hermes 账号登录。此项目不会自动启动 Hermes 后端。

当前依赖的 Vite 要求 Node `^20.19.0 || >=22.12.0`；本机检查环境为 Node `22.22.3`、npm `10.9.8`。安装依赖和构建前端不需要 Hermes 源码：用到的官方代码已复制进本项目，见[从官方复制的代码](#从官方复制的代码)。运行时仍需要上述 Hermes 后端提供数据。

从仓库根目录执行：

```bash
cd daydayos
npm install
npm run dev
```

默认打开 <http://127.0.0.1:5180>。若端口已占用，Vite 可能自动选择下一端口，以终端实际输出为准。登录后会读取真实 BOT、会话、项目和原生群聊；后端不可用时显示错误，不填充演示数据。

普通会话先读取每个 BOT 最近的100条窗口，较早记录通过“加载更多会话”继续读取；搜索作用于已加载记录。cron任务记录被原生来源过滤，其他来源保留。页面不会为了打开一个 BOT 先遍历全部历史，打开选定普通会话仍直接使用原生 session 恢复。

上游端口不同时，在启动命令中设置：

```bash
VITE_HERMES_API_ORIGIN=http://127.0.0.1:9121 npm run dev
```

也可以把 `.env.example` 复制为 `.env.local`，修改其中的 `VITE_HERMES_API_ORIGIN`。Vite 开发与 preview 配置现在都使用 `loadEnv` 读取环境文件；shell 环境变量优先。修改配置后重启 Vite。

## 桌面应用（从源码构建）

做法与官方 `hermes desktop` 一致：不分发安装包，拿到源码后在自己的机器上构建。需要 Node `>=22.12.0`。

```bash
cd daydayos
npm run desktop
```

这一条命令依次安装缺少的依赖、构建网页、打包并打开应用。首次需要下载 Electron，网络受限时可设置 `ELECTRON_MIRROR`。只构建不打开用 `npm run desktop -- --build-only`。产物在 `desktop/release/`；重新构建前先退出正在运行的应用。

#### 打开时选择连接（2026-11-28，未测试、未验收）

每次打开应用先选 **本机** 或 **远程**，运行中可用菜单“连接 → 切换连接…”（⇧⌘K）返回。流程参照官方 Desktop：

- 本机未安装：提供“安装到本机”，下载官方 `main` 分支的 `install.sh`，按其阶段协议逐步安装到 `~/.hermes/hermes-agent`；也可改连远程。Windows 不支持应用内安装。
- 本机已安装、未启动：点“启动并连接”，调用 `hermes webapp --no-open`，由 Hermes 在后台启动脱离本应用的 gateway；**退出应用不会停止它**。若 `webapp.enabled` 未开启，会先写入 `true`（界面上会先说明）。应用不注册开机自启。
- 本机已运行：直接连接，端口取 `webapp.port`（默认 `9120`）。
- 远程：填写 Web 访问地址，记住上次填写值。切换到另一个后端时清除 Cookie。

登录仍用 Hermes 账号。目标 Hermes 没有配置任何登录方式（例如刚装好、未设置 dashboard 账号）时，连接后无法登录，需先在 Hermes 中配置。

应用自身使用本地端口 `5181`，可用 `HERMES_LITE_PORT` 或应用数据目录（macOS 为 `~/Library/Application Support/DayDayOS/`）`config.json` 的 `port` 修改。设置环境变量 `HERMES_API_ORIGIN` 时跳过选择页直接连接。端口决定浏览器本地存储归属（界面偏好与草稿类状态；尚未迁入 Hermes 的旧项目成员记录也在其中）。

代码在 `desktop/`：`main.mjs` 开窗口和处理连接选择，`hermes.mjs` 检测、安装、启动本机 Hermes，`connect.html`/`connect.js`/`preload.cjs` 是选择页，`server.mjs` 在本机提供页面并把 `/api`、`/auth`、`/login`（含 WebSocket）转发给后端，只接受应用自身来源的请求。Electron 与 electron-builder 版本与官方 Desktop 一致。

范围与限制：本机临时签名，无开发者证书、公证和自动更新；浏览器版保存的项目成员不会带过来；外部身份提供商登录未验证。目前只在 macOS（Apple 芯片）上构建并确认能启动到登录页，Windows、Linux 以及登录后的聊天和文件操作未验证。

## Hermes 插件（2026-11-28，未验收）

```bash
npm run plugin -- --install
```

```bash
hermes plugins enable daydayos
```

第一条类型检查、构建并复制到 `~/.hermes/plugins/daydayos`（不加 `--install` 只生成 `plugin-dist/daydayos`）；第二条只需执行一次。之后：

| 命令 | 作用 |
| --- | --- |
| `hermes desktop-lite` | 需要时构建桌面应用并打开；`--build-only`、`--rebuild` 可选。需要 Node `>=22.12.0` |
| `hermes desktop-lite webapp` | 打开由 gateway 提供的网页版，Hermes 未运行时先在后台启动；`--no-open` 只打印地址。不需要 Node |

网页版地址为 `<Hermes Web 访问地址>/dashboard-plugins/daydayos/app/index.html`，需要 `webapp.enabled: true` 且 Hermes 配有账号密码登录（仅回环、无登录门禁的 Webapp 用一次性链接登录，Lite 不支持）。刚装插件时 gateway 若还没提供页面，执行 `hermes gateway restart`。静态资源不需要登录即可读取，且该路由禁止缓存，远程打开会较慢。

构建产物在 `~/.hermes/cache/daydayos/`，不进 `hermes backup`；插件本身随备份与 `profile export default` 带走。插件隔离模式为 `host` 时 Hermes 不注册插件命令。桌面命令暂不支持 Windows。当前工作区不是 Git 仓库，还不能用 `hermes plugins install <Git 地址>` 分发。

插件同时提供项目内移动/重命名接口（`/api/plugins/daydayos/`）。开发服务器和网页版要用这个功能，都需要后端安装并启用插件；更新插件代码后重启 Hermes。

## 登录与连接

界面复用 Hermes 身份提供商。密码登录请求交给 Hermes；外部身份提供商通过原生登录入口跳转。默认由 Hermes 的 HttpOnly Cookie 维持会话，再获取一次性 WebSocket ticket。Lite 不持久化密码。

Vite 将 `/api`、`/auth`、`/login` 同源代理到上游。`VITE_HERMES_WS_URL`、`VITE_HERMES_TICKET_PATH` 及可选 `VITE_HERMES_AUTH_PARAM` / `VITE_HERMES_AUTH_VALUE` 是代码支持的高级连接覆盖项；普通本机使用不需要配置。`VITE_*` 客户端配置会进入前端产物，不应放入长期秘密。仅配置 WebSocket 地址不会替代文件、会话清单、登录与看板所需的 HTTP 连接。

## 检查与本地预览

```bash
npm run typecheck
npm test
npm run test:plugin
npm run build
npm run preview
```

`test:plugin` 用 Hermes 自带的 Python（`HERMES_AGENT_DIR`，缺省 `~/.hermes/hermes-agent`）跑插件测试。

构建输出为 `dist/`。本地 preview 同样监听 `127.0.0.1:5180` 并提供上述 Hermes 代理；preview 同样读取环境文件，也可在启动它的 shell 覆盖 `VITE_HERMES_API_ORIGIN`。preview 是本机检查入口，不是生产服务器。静态部署 `dist/` 时必须另外提供同源 API、WebSocket 与认证转发。

当前检查与真实体验的边界见 [质量审核](docs/qa/README.md) 和 [问题清单](docs/qa/ISSUES.md)。自动化测试使用隔离 fixture；不代表已在你的真实会话、群聊或文件上完成全部端到端验收。

## 从官方复制的代码

原则：非样式的功能实现参照 Hermes 官方，但代码放在本项目里；官方源码更新或删除都不影响本应用的安装、构建和界面行为。样式保持本项目自己的。

| 位置 | 内容 |
| --- | --- |
| `src/vendor/hermes-desktop/` | Desktop 的 `MEDIA:` 与指令解析、Markdown 预处理、公式、预览链接、产物识别、斜杠命令表 |
| `vendor/hermes-shared/` | 官方共享包中实际用到的模块；`@hermes/shared` 指向这里 |

每个文件头部注明官方来源路径、版本号、整文件还是节选以及本地改动；两个目录各带 MIT 许可证。不要直接手改这些文件，下次同步会覆盖；需要改动时改脚本。

跟进官方更新时，在装有 Hermes 源码的机器上执行（默认读取 `~/.hermes/hermes-agent`，可用 `HERMES_AGENT_DIR` 指定，脚本只读不改那里）：

```bash
npm run sync:hermes -- --check   # 只列出与官方不同的文件，不写入
npm run sync:hermes              # 重新复制
```

官方改名、删除声明或新增了依赖时，脚本会报错并且不写任何文件。同步后运行类型检查、测试和构建，并实际查看聊天与文件预览。脚本只复制代码，不改依赖版本；`react`、`shiki`、`streamdown`、`katex` 等按复制时的 Desktop 版本锁定，需要时对照官方 `apps/desktop/package.json` 手工调整。沉浸工作区实时编辑使用的 CodeMirror（`@codemirror/state`、`view`、`commands`、`language`、`language-data`）同样锁定为官方 Desktop 的版本；`@codemirror/merge`、`@codemirror/search` 与 `node-diff3` 是 Lite 为自动保存和冲突合并增加的依赖。Markdown 实时预览用的 `@codemirror/lang-markdown` 本是 `language-data` 的依赖，按其解析到的同一版本显式锁定。

`::preview` 的内嵌框是本项目自己的实现（官方版本与其应用耦合），页面内按钮不能向 Agent 发消息。

## 功能与文档

- [完整文档索引](docs/README.md)：从项目意图、板块设计、功能清单到说明书、测试追踪和当前结果。
- [工作区交付要求](../AGENTS.md)：能跑的代码、完整项目文档、分层工具文档必须同步维护。
- [使用指南](docs/USER-GUIDE.md)：BOT 文件/工作空间/技能、任务、连接、聊天、项目与看板的入口和限制。
- [功能清单](docs/FEATURES.md)：逐项实现和验证状态。
- [架构说明](docs/ARCHITECTURE.md)：模块、数据真源、原生协议和部署边界。
- [系统测试计划](docs/qa/TEST-PLAN.md)：操作步骤与可观察结果。
- [当前交付结果](docs/qa/customer-acceptance/completion.md)：最终测试、构建、真实体验、数据清理与保留边界。
- [需求与证据对应](docs/qa/customer-acceptance/final-gates.md)：当前需求组的关闭依据及历史证据适用范围。
- [历次验收记录](docs/qa/RESULTS.md)：当前结果摘要与各轮限定证据。
- [可追踪问题](docs/qa/ISSUES.md)：审核发现、修复证据和待验收内容。

唯一新增的持久化业务关系是 **project member**，保存在项目 owner profile 的原生 `ui_meta`（`hermes backup` 与命名 profile 导出会带走；`hermes profile export default` 不带项目和成员）；owner 保持 Hermes 原生 profile-project 关系。BOT 的分组归属、单聊、Bot Group、project、board、task、文件、技能、定时任务和连接都以 Hermes 为真源。创建分组需至少一名成员；Desktop 的空组和排序属于其本地插件存储，Lite 不另外维护一套空分组或顺序。项目成员记录不会自动授予权限或编排任务。

MCP 设置按当前 BOT 保存；官方应用连接沿用 Hermes 的账号授权，同账号 BOT 可能共享连接。Lite 不建立凭据库，也不展示原始 config.yaml/.env。当前不提供 BOT 删除、群成员编辑/解散、项目或看板创建删除、技能市场安装和看板任务编辑；详细边界见功能清单。外部 OAuth 与托管连接受原生能力和账号条件限制。
