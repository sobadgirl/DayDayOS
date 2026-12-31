# Desktop 内置 Hermes 的构建与验收

完整安装包面向没有安装过 Hermes 的新电脑。安装程序带上固定版本的 Hermes、工具、Python 依赖、编译好的 Webapp、DayDayOS 客户端和插件。打开应用后点「立即安装」，在本机准备工作台。已配置的独立 Hermes 和远程工作台沿用原有连接。选择云服务、登录及向模型发消息仍可能联网。AI 账号、模型权重和用户资料不随包分发。

## 本地构建

在 DayDayOS 项目根目录操作。构建机准备 Git、Node.js（建议使用满足依赖要求的 22.22.2+ 或 24.15+ 维护版本）、npm、Python 3.12 以上版本，以及对应平台的原生构建工具。完整构建会下载数 GB 依赖，需为工具缓存、运行包和安装程序预留磁盘空间。首次准备和日常打包可以分开执行。

```sh
npm run runtime:prepare
npm run runtime:verify
npm run desktop -- --build-only
```

只执行第三行时默认进行轻量本机构建（设置 `DAYDAYOS_SKIP_BUNDLED_RUNTIME=1`），跳过 `runtime:prepare` 与运行包复制，并在应用 `Resources` 中写入 `daydayos-external-runtime.json`，启动时复用本机 `~/.hermes`。如需在本机构建带内置 Hermes 的完整包，可传 `npm run desktop -- --with-runtime`（或 `DAYDAYOS_SKIP_BUNDLED_RUNTIME=0 npm run desktop`）。`npm run dist:mac`、`npm run dist:win`、`npm run dist:linux` 及 CI/Release 流程保持不变，始终内置 Hermes 运行包。省略 `--build-only` 会在完成后打开应用。使用 `--isolated-output` 可将此次打包放在 `desktop/release/bundled/`，保留标准目录中的旧包。单独打包 Web、插件和外置客户端无需准备运行包。`npm run plugin` 只组装插件，不加 `--install`。`hermes daydayos --build-only` 仍为已有 Hermes 生成轻量客户端。

| 目标系统与架构 | 项目根目录命令 | 产物在 desktop/release 下 |
| --- | --- | --- |
| Windows x64 或 ARM64 | `npm run dist:win` | 带架构名的 NSIS 安装程序。后台需要固定路径，未生成退出即清理的 portable 包 |
| macOS Apple 芯片 | `npm run dist:mac` | DMG、ZIP |
| Linux x64 | `npm run dist:linux` | AppImage，首次使用本机服务时将运行包复制到持久目录并核验 |

在目标系统上使用同架构的 Node 执行。Mac 不直接生成 Windows 运行包。开发阶段优先在独立用户或虚拟机中安装，避免把登录态、后台和完成标记混在一起。当前流程未配置发行签名或公证。

## 版本控制与复用

- [唯一版本锁](../desktop/hermes-runtime.lock.json)记录官方仓库、版本与完整提交。调整版本需一起核对上游的启动清单、插件 API 和发布许可。现用 1.1.2，提交 `d8778557d325ba4ad5c7da02ec9717c7e7b72e66`。
- [构建脚本](../scripts/runtime.mjs)只获取指定提交的干净副本。可用 `DAYDAYOS_HERMES_SOURCE` 指向已有的本地 Git 仓库作为下载来源，仍会另取固定提交。工作目录里的未提交修改、已安装的虚拟环境、用户配置和凭据不会成为输入。无需安装系统 Hermes。用 `DAYDAYOS_PYTHON` 指定构建用 Python，`DAYDAYOS_RUNTIME_WORKDIR` 指定短路径临时目录和构建缓存。
- [原生组装](../scripts/stage-hermes-runtime.py)调用固定版本的官方桌面工具链、`prepare_native`、前端产物构建器和 `finish_native`。按上游的工具锁、Python 锁和 pnpm 锁安装。安装标记在生成的产物内写入，更新由 DayDayOS 整包负责。保留原许可及第三方声明，禁止复用 Nous 注册的 Google OAuth 客户端。
- [缓存](../scripts/runtime.mjs)位于 `.runtime/current/`，用架构、版本、提交和构建脚本摘要区分。复用前校验清单和目录摘要。校验不通过时重新准备，`npm run runtime:prepare -- --force` 可主动重建。生成成功后才切换缓存。外层摘要用于完整性和缓存一致性检查，不具备发布者签名的作用。
- [打包钩子](../desktop/runtime-after-pack.mjs)将 `agent-payload/` 和 `daydayos-runtime.json` 完整复制到 Electron Resources，复核文件、执行位、相对链接及空目录。[启动时](../desktop/bundled-runtime.mjs)核对程序内锁、平台、清单摘要、CLI、解释器、依赖目录、安装标记和预编译 Webapp。缺件中止本机设置，避免转入网络安装。

## 首次配置与旧安装

可对照固定提交的[官方 Desktop 启动选择](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/apps/desktop/electron/main.ts#L4661-L4679)、[macOS 与 Linux 初始化阶段](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/scripts/install.sh#L1237-L1251)和 [Windows 初始化阶段](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/scripts/install.ps1#L1526-L1539)。这里的 `config` 是官方安装脚本的一个阶段。桌面包使用前面的构建步骤准备好其余运行文件。

1. 完整包直接使用官方预构建的运行环境。首次确认安装时，只在空目录或核实过的未完成安装中运行同一提交的 `install.sh --stage config` 或 `install.ps1 -Stage config`。安装脚本从 Git 原始对象提取并核对 SHA-256。它从包内示例创建 `config.yaml`、`.env` 和标准目录。首次写入使用上游配置版本，避免仅用 `config set` 从空白开始丢失版本标记。
2. 后续使用 `hermes -p default config set` 配置回环端口。DayDayOS 放置自有插件，调用 `plugins enable daydayos`、启用回环 Webapp，再用 `gateway ensure --no-replace --json` 启动。官方桌面运行包已经提供程序、依赖和网页，这里不执行源码安装器的下载、检出、虚拟环境和编译阶段，不注册系统服务。主进程等待可用的 Webapp，再核对监听地址与健康状态。内置运行包或 Windows 本机安装启动时，网关最多等待 360 秒。监听就绪后单独核实本机身份。Windows 的配置查询、状态检查和申请窗口登录链接各允许 120 秒，其余平台的内置运行包各允许 60 秒。链接只在主进程使用。超时仍可手动重连，应用不会自动重放登录链接交换、服务保存或问候消息。
3. 已有独立安装继续用原有启动器。旧插件如果会在加载时改写其他助手，已运行服务可以直接连接。安装向导在服务停止时先请求「备份并更新」，确认后只替换主插件。原目录保存在 Hermes 数据根下的 `backups/daydayos-plugin-*/original`。恢复需先停止对应后台，核对备份、当前目录和后续修改后再换回，避免让旧插件重新覆盖同名技能。
4. 用户资料始终归原有 Hermes 数据目录。完成标记不替代资料，检测到旧数据时不允许用空配置补写。新插件仅响应新建助手时的显式添加请求，不在加载时遍历其他助手。维护命令 `npm run plugin -- --install` 也保留原主插件和已有技能，不更新其他助手的插件。

### 哪些文件由谁创建

| 位置或动作 | 负责方与时机 |
| --- | --- |
| 应用资源内的运行包和版本清单 | 构建时用 Hermes 的桌面构建工具准备程序和依赖。DayDayOS 携带配置脚本并记录版本和摘要。升级通过更新桌面包交付 |
| 用户目录里的 `config.yaml`、`.env` 和标准目录 | 点「立即安装」并确认能安全初始化后，由官方安装器的配置阶段生成。已有安装跳过这一步 |
| 本机端口、Webapp 开关、插件启用状态 | 由 Hermes CLI 按默认助手设置。模型选择由原生接口保存 |
| 用户目录的 `plugins/daydayos` | DayDayOS 放入自己打包的插件。需更新旧插件时先征得确认，备份原件。不会把运行包复制到原有 Hermes 源码目录 |
| 自带技能、记忆和会话 | 由 Hermes 自身管理。[原生技能同步](https://github.com/NousResearch/hermes-agent/blob/d8778557d325ba4ad5c7da02ec9717c7e7b72e66/tools/skills_sync.py#L400-L475)会补充内置技能，对同名自建或已改动的技能有保留判断。原生启动会有正常写入 |
| `.daydayos-managed.json` 和桌面设置 | DayDayOS 分开记录本次安装的归属和引导完成状态。前者用于识别目录，后者仅在真实对话验证成功后保存 |

与官方 Desktop 一样，能使用随包程序时直接从应用目录启动。DayDayOS 使用明确的程序路径，不额外向系统 PATH 注册全局 `hermes` 命令。原有命令和用户独立安装保持原样。需要确认脚本细节时查看[初始化调用](../desktop/bundled-runtime.mjs)、[插件保护](../desktop/plugin-install.mjs)与[启动命令](../desktop/hermes.mjs)。

## CI 和发布

[CI](../.github/workflows/ci.yml)检查版本和应用测试。[Runtime](../.github/workflows/runtime.yml)按原生架构生成缓存并提供短期压缩包。[Build](../.github/workflows/build.yml)手动选择目标，默认 Windows x64，复用相同的准备和打包命令，仅上传内部产物。[Release](../.github/workflows/release.yml)只由版本标签触发，需标签提交在主分支历史中，验证和各平台构建通过后才发布。未推送的本地修改不会出现在远端 Actions。

测试 Windows 时，在 GitHub Actions 的 Build 选择对应架构。下载 `daydayos-desktop-windows-x64` 或 `daydayos-desktop-windows-arm64`，解压后只将安装程序送入干净的测试机。确认系统架构与应用架构，区分 ARM 上仿真的 x64 和真实 x64 设备。运行包归档只给构建人员复用。使用来自可信构建的同平台归档时，将其中两项解到空白的 `.runtime/current/`，运行 `npm run runtime:verify`，确认一致后打包。

## 怎样判断安装成功

1. 新机器只安装 DayDayOS。点「立即安装」前不创建 Hermes 配置。禁用外网后，核对前四步是否无需另装 Git、Python、Node 或下载 Webapp。确认实际 Gateway 来自安装目录，身份和插件健康检查都成功。
2. 第五步用本机模型仅填写地址，保存后检查当前服务与模型。再次打开未完成的向导，应预选同一服务，点「下一步」不改写设置。空目录、已有服务与同地址歧义分别验证。
3. 第六步停留时不发送。点「发送」后核对同一服务的真实回复和完成标记。退出应用，停止测试后台，再次打开。只有已完成并关联本机安装标识的工作台能自动恢复。另查停止后继续、已有独立后台和远程地址。
4. [验收记录](qa/desktop-runtime-20261230.md)按平台列出实际结果。源码检查、目录包、安装程序和用户机器上的冷启动分别记录。
