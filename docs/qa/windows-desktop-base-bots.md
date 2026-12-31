# Windows 桌面数据库与助手 AI 服务

2026-12-31 · [需求](customer-acceptance/requirements.md) · [场景](customer-acceptance/test-matrix.md) · [操作说明](../USER-GUIDE.md) · [此前的 Windows 首装记录](windows-desktop-utm-20261230.md)

本轮分别检查已有 Hermes 的 Windows 客户端、助手服务导入与首次安装。前两项的结果不代表全新安装已经通过。

## 早期测试环境（UTM 与迁移前的副本）

- Windows 11 专业版 ARM64 测试账户，使用上轮装有 Hermes 和本机 Qwen 的隔离磁盘副本。原系统盘、EFI 和虚拟 TPM 另行保留。没有导入宿主的个人账号、助手或工作资料。
- 早期排查曾用独立副本和本机控制台确认系统盘能启动。后来通过 Computer Use 操作独立的 QEMU Cocoa 窗口，在 Windows 的测试目录解压客户端。测试机原生插件安装器报告已备份并更新。临时进程已正常关机，控制台已关闭。这些结果只证明准备过程，未计入应用验收。
- 切换后只用 UTM 5.0.9（132）。从正常关机的测试盘连同 EFI、TPM 创建独立副本，保留更改前的系统及配置。使用 UTM 原生窗口和 Computer Use。启动前和实际运行时核对 4 核、4096 MB 和 `virtio-ramfb-gl`，另核对 `QEMU.MemoryLock=false`。宿主为 M2，16 GB 内存，有内存压力，不以此推断实体电脑性能。
- BUILD · 代码快照在独立构建目录完成 TypeScript、Vite 生产构建和插件构建。使用插件随附的独立桌面客户端配置和 Electron 44.9.3，electron-builder 生成 Windows x64 目录包，版本 0.9.0-beta.1，复用测试机已有的 Hermes。通过只读光盘提供该包、最新界面、插件及样本，最后覆盖的两个插件文件与工作区逐字节核对。未向用户的插件目录分发文件。
- 本次 Windows x64 目录包需要已有 Hermes。带内置运行环境的正式安装包仍需独立 Windows 原生构建和干净系统验证。未验收 x64 物理机、签名、网络共享盘或真实付费服务。

## DBASE-WIN-01

Windows 用反斜杠传入绝对路径时，旧实现可能找不到子目录，显示空表。另一条路径可能只留下文件名，读到根目录同名库。修复统一保留相对路径和实际文件名大小写，覆盖数据库查询、打开记录、模板和新增目标目录。

| 文件 | 唯一预期记录 | 状态 |
| --- | --- | --- |
| `课堂 记录.dbase` | 根目录 ROOT-01 | 未开始 |
| `班级 A\课堂 记录.dbase` | 子目录 CLASS-02 | 已完成 |

CONTRACT · 用真实新建模板生成两个库，各有独立编号与伴生配置目录。客户端解析、检索和插件扫描、索引查询均只返回各自的一行，字段错误为空。另核对大小写、反斜杠、混合路径、库外路径、非项目目录和 POSIX 路径。UNC 只验证路径处理，Electron 的网络路径限制仍然有效。

AUTO · 现有数据库相关测试 6 个文件、75 项通过。单独执行 `tests/plugin/test_query_index.py` 11 项通过。宿主负载高时曾有交互和文件启动超时，下列命令在单进程下重跑全部通过。

```sh
npm test -- --dir tests --maxWorkers=1 --pool=threads --testTimeout=120000 --hookTimeout=120000 tests/bases-folders.test.ts tests/bases-notion.test.tsx tests/bases-sources.test.tsx tests/bases-tab-retention.test.tsx tests/relation-database.test.tsx tests/useVault-and-tabs.test.tsx
```

## BOT-AI-01

之前「基本设置」能选已有模型。现在可为当前助手添加服务，或选另一助手的一项服务。切换模型仍需单独确认。该入口不走首次安装的测试对话，也不会写安装完成标志。

CONTRACT + LIVE · 在一次性主目录使用打包固定版 Hermes 1.1.2、原生配置作用域、插件路由和原生 RPC。验证了以下情况。

- 从一个命名助手导入另一个和从默认助手导入。独立内置密钥在服务端保存。默认助手中原先仅隐式继承、在显式模型列表不可见的服务，用户确认后能在目标助手列表找到。
- 无密钥本机服务保存后原模型不变。再次打开可使用已有连接。确认切换后通过 `profiles.list`、`model.options` 和 `setup.runtime_check` 核对目标、模型和认证状态。来源文件及目标已有记忆没有变化。
- 已共享的账号使用原生授权，独立账号引导重新登录。不复制独立 OAuth 令牌。已存在不同密钥、自定义转发地址、链接文件、已过期的选择、同一个助手和不具备本机管理权限的请求均应拒绝。界面只接收候选项和状态。响应丢失后先核对。
- 仅私有本机、可管理两个助手的工作台支持导入。需要匹配版本的插件。远程连接仍可用模型选择器切换已有模型。

AUTO · `npm run typecheck` 通过。已有 `BotSettingsPanel.test.tsx` 与 `bot-settings-service.test.ts` 共 27 项通过。它们没有直接覆盖新增导入交互。未新增测试脚本。以下既有用例仍失败，保留原断言。

| 文件 | 本轮结果 |
| --- | --- |
| `BotProfileManagement.test.tsx` | 单独复跑 14/15，技能正文断言未计入保存时保留的 YAML 头 |
| `DesktopSetup.test.tsx` | 0/8，旧测试桥接替身没有当前入口调用的 `setup.required()` |
| `setup-provider.test.ts` | 有 3 个失败，包含原断言期望直接就绪、实际先展示已有服务的情况 |

## 早期 Windows 实际操作

- 准备阶段确认 Windows 测试卷上已有 `C:\DD31\app31`、两份数据库样本目录、独立 Node 和插件安装完成记录。此前的准备脚本只找了旧的虚拟环境路径，未找到包管理器的 Python。改用 Hermes 安装器公开的运行命令查找当前解释器。桌面端结果要另行验证。
- UTM 进程参数包含 `-accel hvf`、`-m 4096`、4 核和 `virtio-ramfb-gl`，并启用了 Venus 与 Neptune。宿主启动了 QEMURenderServer。这些证据只覆盖虚拟硬件。
- Computer Use 在 UTM 原生窗口能看到启动、诊断和 Windows 恢复界面，能用键盘选择菜单、读取系统卷、用鼠标点击重启。恢复环境的驱动清单显示原先只有 `viogpudo.inf 22.7.38.43`，它是[仅支持显示的驱动](https://github.com/utmapp/viogpu-wddm)。Windows 进入自动修复，恢复日志中的联网失败不足以解释启动故障。
- 使用 [UTM 官方驱动介质 0.1.276](https://github.com/utmapp/viogpu-wddm/releases/tag/v0.6)，整盘 SHA-256 与官方发布摘要一致。在已备份的副本中，通过 [DISM 离线驱动维护](https://learn.microsoft.com/en-us/windows-hardware/manufacture/desktop/add-and-remove-drivers-to-an-offline-windows-image?view=windows-11) 添加 ARM64 `viogpu3d.inf 100.6.101.58000`，回读确认后移除旧的仅显示驱动。没有关闭签名检查。再次启动仍进入自动修复。驱动入库不能证明 Windows 桌面已启用 GPU。

## 停止 UTM 测试（2026-12-31）

按用户要求从 Windows 恢复菜单关机，确认两台虚拟机都已停止后退出 UTM，将应用移入废纸篓。Windows 11 ARM 中文安装 ISO 已从临时目录单独保存，逐字节比对一致。安装前和已有测试机的系统盘仍在，原虚拟机和更换驱动前后的副本也已另存，核对了磁盘文件、EFI 和虚拟 TPM。最新测试副本仍有自动修复故障。

截至停止 UTM 测试时，Windows 桌面的 GPU 加速、打开和修改数据库、跨助手导入 AI 服务以及新版完整安装流程均未完成实机验收。后续另用 Parallels 重新安装系统。

## Parallels 复测（2026-12-31）

- 用之前核验过的简体中文微软 ARM64 ISO 和 Parallels 配套驱动全新安装 Windows 11 专业版。使用单独的本地测试账户，未迁入旧虚拟机或个人账号。Parallels Desktop 27.0.0（58628），4 核、4096 MB、TPM、安全启动，保留系统防护，关闭主机目录、共享用户文件夹及剪贴板共享。
- Windows 报告系统版本 10.0.26300，显示设备为 Parallels Display Adapter (WDDM)，驱动 20.18.2700.58628，设备状态 OK，错误码 0。设备识别结果和应用内的实际操作分别记录。
- BUILD · 使用 Electron 44.9.3 的 DayDayOS 0.9.0-beta.1 Windows x64 独立客户端目录包。核对桌面模块和插件源文件，重新以 `vite build --base=./` 构建当前工作区的界面。Windows 依赖以项目固定的 Hermes 1.1.2 提交为准，按官方锁文件逐项核对。仅使用本地测试资料，测试光盘采用 UDF，逐项复核长文件名。
- 测试分开记录三件事。Windows 本身的安装、已有 Hermes 环境下的客户端操作、内置运行包的全新首次安装。前两项不能替代第三项。

### 安装与还原

LIVE · 虚拟机 `DayDayOS Windows 11` 已进入本地用户 `DayDayQA` 的中文桌面，资源管理器和 Parallels Tools 正常工作。安装应用前已成功创建 `Windows 11 ARM - before DayDayOS` 快照，快照时测试光盘已断开。还原会丢弃快照之后的改动，本轮没有执行还原。未登录微软账户或购买激活许可。

为单独检查 Desktop，先给这台测试机准备独立的 Hermes 主目录。Windows 使用 Python 3.14.9 x64、固定的上游提交 `d8778557d325ba4ad5c7da02ec9717c7e7b72e66`、配套的 Webapp 和锁定的 Windows 依赖。程序和样本放在 Windows 的 `C:\DD31`，未挂载个人项目。此步骤属于验收环境准备，普通用户无需手工照做。

Windows 离线安装 115 个依赖，调用上游的 `write_launchers`、`install.ps1 -Stage config` 和 `write_install_stamp.py`。导出源码没有 Git 元数据，生成安装元数据前报告 `vunknown`，生成后回读 `v1.1.2` 和固定提交。未编辑上游源文件。为本地模型安装经 Windows 验签有效的微软 ARM64 Visual C++ 运行库，安装器返回 0。

### Windows 客户端首次检查

AT · 在 Parallels 原生窗口用 Computer Use 运行 `C:\DD31\app31\DayDayOS.exe`，核对了 Windows 进程路径。Parallels 日志记录到该进程的 D3D11 和 D3D12 调用。欢迎页显示「立即安装」和远程入口，点击后才出现 8 步和「停止安装」。首次操作和点「重新检查」均在第 1 步报「暂时无法读取这台电脑上的 Hermes 设置」。

LIVE · 同一 CLI 首次读取 Webapp 设置成功，用时 85.754 秒。第二轮依次查询版本、Webapp 配置和运行状态，用时 2.896、12.784、6.859 秒，确认配置是仅本机的 9120 端口，尚未启用。原独立客户端只给本机设置查询 15 秒，连接时只有 12 秒。首次报错没有留下逐命令耗时记录，不能据此断定每次失败都由同一个调用造成。

修订版对 Windows 冷启动采用[较长且可取消的等待](../ARCHITECTURE.md#桌面首次设置)，不自动重试写操作。使用 electron-builder 复建 x64 目录包，解包核对主进程脚本和前端入口，备份测试机原有文件，校验替换后的 EXE、ASAR 和插件附带的桌面连接模块。

AUTO · `node --check desktop/hermes.mjs` 通过。现有 `desktop-local-connect`、`desktop-setup`、`desktop-setup-local`、`desktop-webapp-auth` 四组共 93/95 通过。两项失败位于 `desktop-setup-local.test.ts:132`，darwin 和 win32 的下载替身均期待只有平台参数，现有调用还传入另外两个参数。没有修改测试断言。

在隔离目录用此次调整前的桌面模块复跑 `desktop-setup-local`，同两项失败，37/39 通过。首次检查超时调整前后都能复现这两项失败。

### 插件启用与测试项目

AT · 用修订后的 EXE 再次选择「立即安装」，第 1、2 步打勾。第 3 步已经复制完插件，正在执行 `hermes -p default plugins enable daydayos`。Windows 弹出 Microsoft Corporation 签名的 Visual Studio Installer 授权框。等待达到 600 秒后，桌面端报「DayDayOS 插件安装未完成」。第 3 步自动启用未通过。

STATIC · 固定版的 `hermes_cli/plugins_admission.py` 委托包管理器同步依赖。`pm/native_build.py` 判断宿主为 Windows ARM64 且源码内有 `scripts/build/windows-deps.ps1` 时准备编译工具。x64 客户端和 x64 Python 没有改变宿主架构。此判断针对本次源码版环境，不能推断所有预编译运行包都会弹出该对话框。

LIVE · 在 Windows 逐项比对已安装插件和目录包的 `plugin_api.py`、`provider_import.py`、`app/index.html`，SHA-256 一致。先在独立样本副本上调用已安装插件的索引查询，两份同名库各返回对应的一条记录，字段错误均为 0。原始测试目录保留给 Desktop 打开。用 Hermes 原生项目接口创建 `Base QA`，绑定 `C:\DD31\Books`，成员为 `default` 和新建的 `qa31`，并记录原始文件摘要。

为继续单独验收数据库，给这台全新的 QA 机准备「已启用插件」的环境。中断后，包管理器的 ARM64 Python、uv 已写入工具目录，但依赖环境还未发布，后续启动出现 `no dependency environment is committed`。确认配置与备份一致，把未完成的工具和命令入口保留到 `C:\DD31\PM-attempt`，再用上游 `write_launchers` 恢复初始 x64 入口。确认没有既有启用或禁用项后，使用 `hermes -p default config set plugins.enabled '[daydayos]'`。解析并比对写入前后的配置，仅多了一项 DayDayOS。旧的授权框没有响应取消，正常重启 Windows。此处是隔离环境的人工准备，未改动客户端完成标志，也没有将这个操作作为用户安装流程。

### 从桌面继续设置

AT + LIVE · Windows 重启后从桌面快捷方式打开 DayDayOS，仍显示欢迎页。点击「立即安装」，前三步通过。客户端在第 4 步自行打开仅本机的 Webapp 并执行 `gateway ensure`。约 05:23:32 开始启动网关，05:25:34 网关挂载 DayDayOS 插件路由，随后本机健康检查返回 200。未登录的独立请求访问插件返回 401，桌面端通过本机认证进入第 5 步，没有要求用户登录另一个页面。

列表前 3 项分别为 ChatGPT / Codex、MiniMax、Gemini。本次选择「本地或自定义服务」，只填测试机自己的本地模型服务地址，密钥和模型名称留空。第 6 步自动识别出 `qwen-local`。明示预览内容和「发送」按钮，点击后切换到「正在等助手回复」。本机模型为 Qwen2.5-0.5B-Instruct，未用云端账号。

前两次发送未完成。日志显示 Hermes 读到的模型上下文为 32,768，低于所需的 64,000。第 6 步却提示检查网络，未准确指出原因。只对测试机内的本地模型服务配置 65,536 的上下文，重启后分别从该服务与 Hermes 的元数据查询确认容量。第一次重试时服务已更新，网关仍报旧容量。没有验证缓存失效时间，不能据此推断是哪一层缓存。

AT + LIVE · 返回第 5 步发现当前服务已选中，底部显示 `qwen-local` 和「下一步」。保留默认选项，下一步进入示例对话，点击「发送」后自动进入首页，显示「工作台已连接」和当前模型。本地推理输出 67 个 token，总用时约 18.9 秒。没有手动写入引导完成标志，没有验证长文本效果。

### DBASE-WIN-01 在 Parallels 上的操作

AT · 在 Windows 首页进入「Base QA → 沉浸工作」。双击根目录数据库，表格只显示一条「根目录 ROOT-01 · 未开始」。打开「班级 A」中的同名数据库，表格只显示一条「子目录 CLASS-02 · 已完成」。从文件树右键选「在新标签打开」，两个同名标签并存，来回切换后路径、选中项及内容匹配。

AT + LIVE · 打开子库的状态选项，按 Esc 取消，单独读取两份 Markdown，SHA-256 均未变。随后在子库把「已完成」改为「进行中」。点击记录标题，详情中的相对路径为 `班级 A/课堂 记录/子目录 CLASS-02.md`，正文及编号属于子库，状态为「进行中」。正常关闭客户端，确认 Windows 中 DayDayOS 进程数为 0 后检查原文件。

| 记录 | 文档编号（前后相同） | 原始与取消后 SHA-256 前 16 位 | 客户端退出后 SHA-256 前 16 位 | 退出后状态 |
| --- | --- | --- | --- | --- |
| ROOT-01 | `01MB5DRHRPW5G654` | `dc6f537b16ccd80a` | `dc6f537b16ccd80a` | 未开始 |
| CLASS-02 | `01MB5DRHSAXTF5BK` | `ab83ee6a01939810` | `98ee84e8aed9a5de` | 进行中 |

AT + LIVE · 关闭后，自动化双击快捷方式未稳定启动进程。核对快捷方式的目标，通过 Windows「运行」打开同一 `C:\DD31\app31\DayDayOS.exe`。直接显示首页和「正在连接工作台」，随后自动转为「工作台已连接」，没有再次要求安装或登录。重新进入项目，两个同名标签都已恢复。子库仍是「进行中」，根库仍是「未开始」。子库看板只在「进行中」有一条记录，全屏日历在 2026-12-31 显示该条。独立查询也确认共享项目存在，根记录未变，子记录已改。**DBASE-WIN-01 的本地文件打开、切换、取消、写入和重开通过。**

### 窗口遮挡与首次对话提示

AT · 全屏日历正常渲染，Windows 的最小化、最大化和关闭按钮覆盖了右上角「退出全屏」。Esc 能退回原表格。已将全屏阅读器放在窗口按钮下方。这里的全屏指 DayDayOS 内的数据库全屏查看。

LIVE · 测试机有三份安装示例对话回执。前两次均失败且没有回复，客户端收到的是「对话过长」提示。第三次状态为完成，模型为 `qwen-local`，有非空回复且调用次数为 1。修订后识别容量下限报错和本次回执中的对话过长提示，引导选择其他服务。原因不确定时仅提示重发。未重新触发失败来检查修订后提示的屏幕呈现。

AUTO + BUILD · TypeScript 检查和 Vite 生产构建通过。现有 `laser-pointer-and-fullscreen`、`html-preview` 和 `bases-notion` 三个文件合计 72 项通过，与前面的数据库用例有重合。组件测试不覆盖 Windows 系统的窗口按钮。

### BOT-AI-01 在 Parallels 上的操作

AT · 选择「BOT → qa31 → 查看详情 → 基本设置」，有「添加 AI 服务」「从其他助手导入」和默认模型选择。点击导入，选择「首页助手」可以看到安装时的 `qwen-local`，但它被标成了「无法导入」。此时来源已选择该模型，目标没有默认模型。未确认写入。

LIVE · 实际的首次设置把无密钥本机地址写入 Hermes 的 `custom_providers` 列表。DayDayOS 插件原先只识别 `providers` 和直接配置，现已补上列表读取。测试机在备份后仅替换了 DayDayOS 相关文件，使用官方命令停止和恢复独立网关，确认状态为 `ready`。不修改 Hermes 源码。

CONTRACT + LIVE · 在 Windows 的隔离主目录只使用这个不带密钥的本机服务，通过插件读取候选和 Hermes 原生保存接口，结果依次为允许导入、接收方有该模型且保持原默认值、再次读取时可复用。来源配置逐字节不变。此处没有修改实际的 `qa31` 助手，也未用这项检查代替桌面操作。

### 全屏修订版的构建核对

BUILD + LIVE · 重新打包 Windows x64 目录版，与在 Windows 上安装的客户端分别核对。EXE、ASAR、界面入口、桌面连接模块与 DayDayOS 服务导入模块的完整 SHA-256 一致。客户端主界面和安装时随附的插件界面各核对 1,259 份资源。以下为摘要前 16 位。

| 内容 | SHA-256 前 16 位 |
| --- | --- |
| DayDayOS.exe | `3e096a5d61e326a4` |
| resources/app.asar | `452707989c66177f` |
| resources/web/index.html | `4ac62fb47125065e` |
| resources/plugin/desktop/hermes.mjs | `96be5eb2b2e3d4fc` |
| resources/plugin/dashboard/provider_import.py | `0b58554853ffaacf` |

修订前的资源保存在测试机 `C:\DD31\before-fullscreen`。本地模型在重启 Windows 后可用 `C:\DD31\AI\StartLocalAI.cmd` 启动。没有设置开机自启。该命令仅用于重复这个测试环境。

更新后复查本机工作台健康检查为 HTTP 200，模型服务健康检查为 `ok`。ROOT-01 和 CLASS-02 的文档编号、状态与 SHA-256 仍与上表中的退出后结果一致。

### 原生窗口复测

AT · 解除宿主锁屏、断开测试光盘后，通过 Windows「运行」启动修订版 Desktop。重新进入 `Base QA` 时，两份同名数据库和子库「进行中」的记录均已恢复。全屏日历的「退出全屏」完整显示在系统窗口按钮下方，用鼠标点击后返回同一日历。在表格中也确认了 Esc 能退出全屏。全程使用 Parallels 原生窗口。

AT + LIVE · 在 `qa31` 中选择「从其他助手导入 → 首页助手 → 本机 AI 服务」。首次返回，没有写入。第二次确认后点「暂不更换模型」，目标仅增加一条本机连接，默认模型仍为空。第三次显示「使用已有连接」，点选后按「设为默认模型」。磁盘显示目标助手已选择 `qwen-local`，连接仍只有一条，来源配置和目标人设的 SHA-256 前 16 位分别保持为 `fccd11eacf08bd22`、`36c1f5a2e92cd1d0`。

AT + CONTRACT · 此时旧界面提示「暂时无法读取 AI 服务设置」，点「重新检查」仍报错。固定版本的 Hermes 在网关侧核对请求的助手身份，成功回执允许省略助手名。原客户端强制要求命名助手的回执带名字，导致已经保存却显示失败。[修订后的检查](../../src/features/setup/provider.ts)兼容省略字段的回执，并要求该助手的原生服务目录确认当前选项。回执明确指向其他助手时仍拒绝。

### 助手模型核对修订版

BUILD + LIVE · 再次完成 TypeScript 检查、Vite 生产构建和 Windows x64 目录打包。旧版已备份到 `C:\DD31\before-model-verification`。在 Windows 上逐一校验两套各 1,259 份资源。断开两张测试光盘后，界面入口和随包插件的界面入口 SHA-256 前 16 位均为 `1750786eb5de8a23`，其余四项与全屏修订版相同。根库和子库的文件摘要仍与上表相同。

LIVE · 以测试用户在 `qa31` 的原生作用域执行运行检查，得到成功、模型相符、无试用路由，响应没有 `profile`。原生目录中唯一匹配的服务同时为已选中、已认证、用户定义、含所选模型。再次读取目标配置摘要为 `a275304b7c862de6`，与保存后相同，来源和人设均未变。此次只读检查没有发出对话。

AUTO · 复跑 `BotSettingsPanel`、`bot-settings-service` 和 `setup-provider` 共 47/50。前两组 27/27。最后一组仍有 3 项失败，分别涉及已有服务先展示选择、无法在这里授权时返回服务列表，以及自定义端点的测试目录缺少当前服务。未修改测试或放宽服务归属核对。

AT · 助手模型核对修订版安装时宿主再次锁屏，无法重开客户端确认文案和返回基本设置的操作。复测时先从 `qa31` 选择同一来源并使用已有连接，验证读取已保存的默认模型能正常返回基本设置，核对连接数仍为一条。再用新的隔离助手做首次设为默认。修订版的构建与接口结果单列，不算这两项界面通过。Base 的读写和重开在全屏修订前已实测。全屏修订后又实测了重开、鼠标与 Esc 退出全屏。最后的助手模型核对修订没有再改数据库代码。

验收结束后，两张光盘均已断开，DayDayOS 已正常退出。Parallels 报告专用虚拟机 `DayDayOS Windows 11` 已挂起。下次恢复该虚拟机，从 Windows 桌面打开 DayDayOS 即可继续，保留安装前快照。
