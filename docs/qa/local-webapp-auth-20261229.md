# 2026-12-29 · Desktop 本机静默认证

对应 [AUTH-01](../FEATURES.md)、[R-AUTH-01](customer-acceptance/requirements.md#r-auth-01) 和 [A05](customer-acceptance/test-matrix.md#a05)。[用户操作与重试](../USER-GUIDE.md#desktop-本机认证)和[实现边界](../ARCHITECTURE.md#desktop-本机静默认证)分别说明使用条件与会话保护。

## 版本与协议

- **STATIC**　基于客户端 `e50ba84` 加本轮工作区改动。Node 22.22.3、npm 10.9.8、Electron 44.9.3。类型检查、主进程语法和差异检查通过。只读核对 Hermes Agent v1.1.2，未改上游源码、密码、Webapp 开关或外网设置。
- **CONTRACT**　[客户端身份检查](../../src/services/auth.ts)和[主进程](../../desktop/webapp-auth.mjs)确认本机服务健康、`auth_required` 严格为 `false` 且 `/api/auth/me` 返回 401。先用 [CLI 状态](../../desktop/hermes.mjs)核对在用地址，再通过 `hermes webapp --no-open --skip-build` 请求私有启动链接，同源兑换 `POST /webapp/window-session`。主进程和当前窗口分别验证 `loopback` 身份。WebSocket 使用 Hermes 原有短期票据。
- **边界**　桌面入口只检测服务。静默认证依赖已提供服务的本机 Webapp、可用的 Hermes CLI、相同的本机地址和端口。服务不可达时保留重连和切换入口。浏览器、远程连接、要求账号登录、身份检查 403 或健康状态不明时，不调用命令行申请凭据。当前在用的 9120 后端只读健康检查返回 `auth_required: true`，仍执行原登录流程。

## 验证结果

| 层级 | 结果与证据 |
| --- | --- |
| AUTO | [定向 8 个文件 117 项通过](evidence/local-webapp-auth-20261229/test-summary.txt)。覆盖并发去重、已有会话复用、布尔值判断、远程与 Web、强制登录、无效链接、兑换失败、连接切换、单次请求授权、保留编辑稿和重连。校正了三处与现有登录入口、插件提示和退出错误文案不符的旧断言。 |
| LIVE | 用独立 HOME、Hermes 配置和安装状态、临时端口、测试插件和临时文件运行真实 Hermes 1.1.2 Gateway。直接核对健康 200、身份 401、窗口会话兑换 200、身份 200、插件健康 200、WebSocket 票据 200。测试结束已停止临时实例。 |
| Electron | [脱敏结果](evidence/local-webapp-auth-20261229/electron.json)来自 macOS arm64 隐藏的测试窗口、真实主进程和生产前端构建。空白应用配置自动连上插件，WebSocket 返回 101，本机测试文件读回一致。仅让隔离会话失效后，窗口重新完成认证并恢复连接。两次从窗口外直接访问代理均为 401。未观察到密码框、登录提示或 Webapp 会话存储键。 |
| Electron 晚启动 | 使用另一份空白窗口配置，先在非默认端口得到健康检查 502，启动临时 Hermes 后在窗口点“重新连接”。同一地址健康检查变为 200，身份从 401 变为 200，WebSocket 101、插件和文件检查成功，窗口外仍为 401。 |
| BUILD | `npm run build`、`npm run plugin` 和独立的 Electron 目录打包通过。使用锁定的本机 Electron 发行包。macOS 临时签名经 `codesign --verify --deep --strict` 验证。主进程、预加载、认证、代理和文件 IPC 等 7 个文件在源码、ASAR 和随包插件中相同，前端入口与构建产物相同。 |
| BROWSER / AT | Web 与远程不触发本机认证由自动化覆盖。本轮未实登远程服务、OAuth 或外部浏览器，未在 Windows 或 Linux 验收，未做人工用户验收。Electron 的窗口实测与打包文件检查分开执行。 |

### 全量回归

在最后一处仅限 Desktop 的晚启动调整前，全量 Vitest 运行有 1918 项通过、23 项失败、14 项跳过。将本次失败的 8 个文件在改动前的 `e50ba84` 源码副本运行，复现相同的 21 项失败，涉及 BOT 管理、文件引用、连接目录和 MCP。另两项涉及会话列表恢复和 Markdown 引用块识别，在当前代码单独复跑两个文件时 72 项全部通过。仍保留全量失败记录，未将其判为全绿。晚启动调整后复跑认证定向集和上述两种 Electron 场景。见[测试命令、计数及失败名称](evidence/local-webapp-auth-20261229/test-summary.txt)。

## 交付

新包位于 `desktop/release/local-auth-20261229/mac-arm64/DayDayOS.app`，未安装或重启现用录屏版。最终 `app.asar` 的 SHA-256 为 `7be45422f787ff28941fbbddf109444d0fe90cc60b6a6017373842b668f1d03e`。仅供本机测试，未做 Apple 公证。操作与证据保留方式见[认证检查](../../../tools/guides/development-and-contracts.md#desktop-本机认证)。
