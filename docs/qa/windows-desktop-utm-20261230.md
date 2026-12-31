# Windows 11 首次安装验收

此处保留原版 Windows 安装包的结果。新打包方案和 macOS 的证据见[内置运行包验收](desktop-runtime-20261230.md)。新 Windows 没有沿用旧测试结论。

2026-12-30 · [SETUP-01 场景](customer-acceptance/test-matrix.md#setup-01) · [macOS 结果](desktop-setup-20261230.md) · [复测方法](../../../tools/guides/browser-verification.md#windows-虚拟机验收)

**全新安装未通过。** 在这台 Windows 11 ARM64 测试机上，原安装包能安装和启动。普通用户在第 2 步失败后无法靠「重新检查」续装。手动补齐依赖后又发现第 4 步和本地模型识别问题。完成这些处理后，原客户端收到[真实 AI 回复](evidence/windows-setup-20261230/33-real-reply.jpg)，自动进入工作台并保存设置。只重开应用能自动连接，重启电脑还需[点击一次](evidence/windows-setup-20261230/40-cold-start-required.jpg)。

| 顺序 | 影响用户的地方 | 建议先做到 |
| --- | --- | --- |
| 1 | [安装失败后不能继续](evidence/windows-setup-20261230/14-retry-blocked.jpg) | 让「继续安装」接着完成本次安装，保留原用户文件，正确处理权限、工具路径与安装耗时 |
| 2 | [本机后台已启动仍连不上](evidence/windows-setup-20261230/20-first-connection-error.jpg) | 第 4 步自动补齐缺失的 Webapp 组件，验证能实际进入工作台 |
| 3 | [本地模型已保存却要求重连](evidence/windows-setup-20261230/26-current-default.jpg) | 找到已验证的同一服务，默认选中，给出「下一步」 |
| 4 | 重启后还需用户启动后台 | 对已确认的本机安装自动恢复，失败时保留一个清晰入口 |

## 实测范围

从没有安装 Hermes 的 Windows 开始，检查用户能否只靠 DayDayOS 窗口完成本机设置。分别记录安装程序启动、首次打开、安装与连接、选择 AI 服务、点击发送、收到回复和重开。遇到失败先记录原始结果，补装依赖或手工修复后的复测单列。

## 安装介质与环境

- 原始构建为 DayDayOS Desktop `0.9.0-beta.1`，源码基线 `e50ba84` 加构建时工作区改动，Electron 44.9.3。文件名为 `DayDayOS Setup 0.9.0-beta.1.exe`，185,744,720 字节，SHA-256 为 `bf23d1ffbf7e881a1f46d601e078f9959433f71e08dae962dfbc9119dd7cd131`。
- STATIC · 解包 NSIS，校验内层归档，对照 `win-unpacked`、桌面模块、网页和插件入口。应用本体为 x64。从只读光盘回读安装文件，SHA-256 与原包一致。
- CONTRACT · 对照 Hermes Agent 1.1.2 固定提交 `d8778557d325ba4ad5c7da02ec9717c7e7b72e66` 的官方 Windows 安装脚本，SHA-256 为 `7fb084a41f4cae4cbe215204815178b5ebac12482643c7105d1bc43c1439bcec`，与桌面安装器固定值一致。
- 宿主为 Apple 芯片 Mac，macOS 26.5.2。UTM 5.0.9，硬件虚拟化，4 核、6 GiB 内存、80 GiB 动态磁盘，UEFI、TPM 2.0、共享网络。虚拟机禁用宿主共享目录和剪贴板。操作系统使用[微软简体中文 ARM64 原版镜像](https://www.microsoft.com/zh-cn/software-download/windows11arm64)。[Windows 的 x64 仿真](https://learn.microsoft.com/en-us/windows/arm/apps-on-arm-x86-emulation)能帮助检查安装与交互。性能、驱动、x64 原生系统兼容性仍需另测。
- STATIC · 微软镜像版本 26H2，8,852,006,912 字节。按微软公布值检查，合并前及落盘后 SHA-256 均为 `cd573df724862300895d0f5d0836e663756d22cc4e964c752efdc05b4fc09e8b`。UTM 官方发行包通过发布摘要、磁盘校验、开发者签名与 macOS 公证检查。
- 独立光盘提供 UTM 的 Windows 11 ARM64 驱动和本地测试用户设置。Windows 安装和 DayDayOS 安装分开。未把 Mac 上的 Hermes、用户资料、插件或 AI 登录状态带入测试机。
- 示例对话使用本地 llama.cpp 与 Qwen2.5-0.5B-Instruct 的准备介质，服务只允许本机连接。未使用真实个人账号。实际回复及完成标记单列在后文。

## Windows 环境实测

1. 用 UTM 启动 Windows 11 专业版安装程序，选择没有产品密钥、接受[微软许可条款](https://www.microsoft.com/en-us/useterms)并选中空白的虚拟磁盘。未购买许可、未执行激活、未登录微软账号。手工操作至系统安装进度页，随后宿主锁屏。原机安装记录确认系统已重启并创建本地用户，未据此判定进入桌面。
2. 驱动盘实际盘符与应答文件预期不同。原机没有装上虚拟网卡。为保留原状，从同一台 UTM 虚拟机的系统盘制作独立副本，用 Windows PE 的 DISM 给副本添加 UTM 提供的六个 ARM64 驱动，全部成功。只在副本上继续操作。系统报告 `10.0.26300.9457`，Windows 内请求固定版本安装脚本与仓库地址均返回 HTTP 200。
3. 副本用 QEMU 11.2.0 和 Apple 硬件虚拟化启动，首次配置使用 3 核、4 GiB 内存，正式安装 DayDayOS 时使用 4 核、6 GiB 内存。测试机首次在线更新完成后正常重启并登录，保留系统更新和安全防护。沿用同一 UTM 安全固件，配备独立虚拟 TPM、VirtIO 显卡和网卡。在正式安装应用前正常关机并留存还原点。通过仅限本机的 [noVNC](https://github.com/novnc/noVNC/releases/tag/v1.7.0) 查看并操作副本里的 Windows 桌面。用于连入虚拟机的浏览器只显示屏幕画面，产品仍在 Windows 中运行。

## 运行记录

本轮按用户要求直接操作桌面界面。AUTO 未增加或重跑，AT 未测。以下 LIVE 以 Windows 桌面、系统文件和服务回读为准。控制台截图只证明截取当时呈现的内容。

- 用[本地用户 DayDay QA](evidence/windows-setup-20261230/01-local-account.jpg) 完成首次登录。Windows 显示中文，用户目录带空格，重新启动后直接进入[安装前的桌面](evidence/windows-setup-20261230/02-clean-desktop.jpg)。确认没有 `%LOCALAPPDATA%\hermes`、`%USERPROFILE%\.hermes` 和已有引导配置。安装前存下正常关机的虚拟机副本并检查系统盘与 EFI 盘，均无镜像错误。
- 在 Windows 中用 CertUtil 独立计算只读光盘和桌面上两个安装文件的 SHA-256，均与上方原包一致。双击桌面上的安装程序，保留默认“仅为我安装”，再点“下一步”和“安装”。默认路径为 `C:\Users\DayDay QA\AppData\Local\Programs\DayDayOS`，向导显示所需空间 527.5 MB。该介质没有浏览器下载标记，无法据此判定从互联网下载安装时的 SmartScreen 提示。
- 界面问题 · [悬停安装包](evidence/windows-setup-20261230/03-installer-properties.jpg)显示英文的技术说明 `Electron shell for the DayDayOS web client`。来源是 `desktop/package.json` 的 `description`。可改成“DayDayOS 桌面应用”。Windows 属性中的数字版本为 0.9.0.0，安装器显示 0.9.0-beta.1。
- LIVE · 安装器提示成功，生成了桌面快捷方式。保留“运行 DayDayOS”勾选并完成。核对已安装的 `app.asar` 摘要为 `1ae9f8fbe769e531a5baceb4eae06354ed7b4ee62136c566d76a3278a855422a`，与解包值一致，网页与插件入口都存在。验收期间额外一次回车重新打开了安装器，识别现有安装，已取消，未执行覆盖安装。
- LIVE · 首次进入的是“欢迎使用 DayDayOS”，主按钮“立即安装”，旁边是文字入口“连接远程工作台”。未见 Hermes 登录或外部浏览器。打开远程弹窗再点“取消”回到欢迎页，没有提交远程地址。首次启动配置只有桌面端口，无完成标记。
- LIVE · 点击“立即安装”后看到八步，自动完成第 1 步，进入第 2 步。可见“停止安装”，可展开“查看安装详情”。第 2 步约 1 分钟时，额外弹出英文 “Please, wait…” 和 “Cancel”，后自行消失。对应原生安装器的 PortableGit 自解压进程，用户无需再次确认。这里会同时出现两个看似可取消的入口。

## 首次安装与恢复结果

**本机全新安装未通过。** 用户能装好并打开客户端。进入八步向导后，需要额外的 Windows 安装操作。首次失败后，产品提供的重试路径走不下去。

| 用户操作 | 实际结果 | 证据 |
| --- | --- | --- |
| 双击 Windows 安装包，保留默认选项 | 成功，安装目录中的用户名含空格 | [默认范围](evidence/windows-setup-20261230/04-installer-user.jpg) · [路径](evidence/windows-setup-20261230/05-installer-path.jpg) · [完成](evidence/windows-setup-20261230/06-installed.jpg) |
| 打开应用，查看远程选项后取消 | 欢迎页只显示主按钮和远程入口，尚未开始安装 | [欢迎页](evidence/windows-setup-20261230/07-welcome.jpg) · [远程入口](evidence/windows-setup-20261230/08-remote.jpg) |
| 选择「立即安装」 | 才出现八步。第 2 步解压工具另弹英文窗口。安装详情在变化，进度条长期停在约八分之一 | [八步](evidence/windows-setup-20261230/09-eight-steps.jpg) · [额外弹窗](evidence/windows-setup-20261230/10-windows-unpacking.jpg) · [进度](evidence/windows-setup-20261230/11-installing-runtime.jpg) |
| 等待自动安装 | 启动约 13 分钟后，安装失败并提示检查网络。展开详情仍看不到具体原因 | [第 2 步](evidence/windows-setup-20261230/12-install-error.jpg) · [详情](evidence/windows-setup-20261230/13-install-details.jpg) |
| 按指引点「重新检查」 | 回到第 1 步，提示已有文件并要求联系安装人员。没有续装 | [重试结果](evidence/windows-setup-20261230/14-retry-blocked.jpg) |
| 在失败页点「停止安装」 | 返回欢迎页，提示保留已完成的设置。未写入完成标记。此项不代表已验证下载中途取消 | [停止后](evidence/windows-setup-20261230/15-stopped.jpg) |

**已定位的原因**　Hermes 的本次安装回执显示，依赖同步在调用 `scripts/build/windows-deps.ps1` 时以状态 1 退出。首次尝试未保留脚本内层异常，无法断言具体是哪一次权限确认或下载导致退出。重跑同一阶段时观察到[微软安装器的管理员确认](evidence/windows-setup-20261230/16-arm-dependency.jpg)。官方版本在 Windows ARM64 上需要本机编译部分依赖。不能把这个要求外推到原生 x64 电脑。

**为什么点重试也不行**　安装包内 `desktop/hermes.mjs` 的 `installFresh` 将不同子步骤的失败统一上报为网络提示。命令行入口要到后续阶段才发布。第一次尝试已经创建了文件夹，但还没有可执行的 Hermes。再次检查时，`fresh()` 只允许空目录，因而触发“已有文件”的保护。保留未知目录是合理的。建议记录本次安装创建的路径、文件身份、版本和最后成功阶段，仅在身份一致时续装。另将系统授权、下载失败、依赖构建失败和超时分开处理，分别给一个能执行的操作。

## 隔离环境中的人工恢复

后续用原测试账号运行同一份经 SHA-256 校验的官方安装程序，从依赖阶段继续。保留之前的文件，未改动 Hermes 源码，未手工写入 DayDayOS 引导标记。测试用本地模型在 Windows 内启动，健康检查和模型列表均返回 HTTP 200。此处仅证明服务就绪。

- 同阶段重跑时，Windows 提示允许 Microsoft Corporation 发布的 Visual Studio Installer。签名有效。确认后显示[额外下载 4.28 GB](evidence/windows-setup-20261230/17-build-tools-size.jpg)，后续列出 453 个安装包。原桌面版本对每个安装子阶段设有 20 分钟超时，依赖阶段还包括其余工具和编译。此处计时仅用于发现风险，不把首次失败归为超时。

- 人工重试中，微软安装记录显示 Visual Studio Build Tools 安装器正常结束，返回码 0。随后 Rust 工具安装成功，下一次查找外部命令时出现 `CommandNotFoundException`。同版本脚本在这里调用 Git 获取 vcpkg。干净系统没有全局 Git，Hermes 已将 Git 下载到自己的工具目录。安装器按阶段分进程执行，前一阶段的临时 `PATH` 没有传给后续阶段。
- 仅为测试进程补上官方随附 Git 的 `cmd` 目录，再跑同一份官方脚本。确实越过了上次的失败位置，下载 vcpkg 并开始编译 ARM64 依赖。两次重试累计已超过原向导给单个依赖阶段的 20 分钟。未改系统全局环境。建议用固定版本的随附 Git 贯穿安装阶段，并以进度判断下载或构建是否停滞。

- 后台安装回执的开始与完成时间为 13:53:07～14:18:33（美东时间），单次成功的这次依赖同步就用了 25 分 26 秒，且这时已装好微软工具和 Rust。原客户端在 20 分钟后会停止该阶段。首次失败本身发生得更早。随后 `config` 也返回成功。此时独立核对 DayDayOS 配置，仍无完成标记。

- `products` 和 `complete` 随后均报告成功。14:28 回读 Windows 本地命令入口和 Hermes 官方安装完成文件，两者均已生成。此时 DayDayOS 插件还没安装，应用也没有写引导完成版本。回到原窗口，再点「立即安装」。

## 安装好 Hermes 之后

1. 客户端识别到已安装的 Hermes，完成 [第 3 步](evidence/windows-setup-20261230/18-daydayos-plugin.jpg) 并进入 [第 4 步](evidence/windows-setup-20261230/19-start-workspace.jpg)。已验证目标插件目录中新出现 `plugin.yaml` 和 `dashboard/plugin_api.py`。Hermes 以 `default` 启动。该阶段尚未设置任何 AI 服务。
2. [首次连接失败](evidence/windows-setup-20261230/20-first-connection-error.jpg)。点「重新连接」仍失败，主操作变为[复制求助信息](evidence/windows-setup-20261230/21-workspace-retry.jpg)。点击后显示“已复制”。没有给外部人员发送信息。未出现外部登录页。
3. LIVE · 当时本机 `/api/health` 返回 `ok=true`、`auth_required=false`、`version=1.1.2`。直接请求私有插件健康端点返回 401。单凭这两个状态不能认定可正常打开工作台。用相同 Windows 用户核对 `hermes -p default webapp --status`，命令以 0 退出但内容为不可用，指出缺少 Webapp 的 `index.html`。同一用户调用桌面端使用的 `webapp --no-open --skip-build` 以 1 退出。核对 Dashboard 的入口存在，`apps/desktop/dist-webapp/index.html` 不存在。
4. CONTRACT · 当前 `desktop/hermes.mjs` 的 `privateWebappLink` 只接受已经在提供服务的本机地址，获取窗口登录链接时跳过构建。官方安装步骤成功不保证首次私有连接要用的 Webapp 界面已构建。建议在安装引导的本机连接步骤先确认该组件，在确实缺失时调用官方 `hermes -p default webapp --build-only`，再查服务状态并连接。保留地址、来源和窗口身份的校验。已有外网登录配置不应用这条自动处理路径。

5. 在当前用户下通过上述命令补建官方 Webapp。14:34:47 开始，14:49:21 返回 0，耗时 14 分 34 秒。独立回读确认入口从不存在变为存在。未重启后台，未关闭 Windows 防护。由于原页面只剩求助按钮，点「停止安装」回到欢迎页，再点「立即安装」。模型服务和模型目录均重新确认可用，完成版本仍为空。

6. [再进向导，已连接到服务选择页](evidence/windows-setup-20261230/22-connected.jpg)。未出现 Hermes 登录页，没有向用户索取后台账号或密码。[服务列表](evidence/windows-setup-20261230/23-providers.jpg)的前三项是 ChatGPT / Codex、MiniMax、Gemini，完整列表可搜索。未验证这三项的云端授权。

## 已保存的本地模型与服务选择

1. LIVE · 在 Windows 内运行 llama.cpp 和 Qwen2.5-0.5B-Instruct Q4_K_M，模型名为 `qwen-local`，只监听测试机的 `127.0.0.1:18090`。文件 SHA-256 为 `74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db`。未导入外部账号、密钥或 Mac 的配置。选择[本地或自定义服务](evidence/windows-setup-20261230/24-local-model.jpg)，仅填写地址 `http://127.0.0.1:18090/v1`，服务列出一个模型，允许留空名称。
2. [第 6 步提示无法确认保存结果](evidence/windows-setup-20261230/25-verify-unknown.jpg)，点「重新检查」未恢复。回到[已有服务](evidence/windows-setup-20261230/26-current-default.jpg)，底部已经显示 `qwen-local`，当前默认已选中，按钮却是「重新连接」。点后回到添加服务列表。Windows 上独立回读配置，默认模型、服务地址和 `provider: custom` 已保存，DayDayOS 的引导完成版本为空。服务健康检查和模型列表均为 HTTP 200。
3. CONTRACT + LIVE · 在该用户下调用 Hermes 与 `model.options` 相同的模型目录构造函数，只读出服务标识和状态。默认配置对应两条标为当前的记录。占位行 `custom` 的来源为 `configured-current`，认证状态为假。已验证的 `custom:local-(127.0.0.1:18090)` 来源为 `user-config`，包含同一模型。Hermes 的运行时解析器确认了相同的本机地址，凭据就绪检查通过。客户端 `provider-catalog.ts` 的 `savedProvider` 优先返回完全同名的占位行，`modelProvider` 又过滤了含括号的自动命名行。建议核对地址、当前模型、认证状态及唯一归属后匹配实际服务，避免误用不同地址上的同名模型。此处不涉及云端账号权限，未把「运行时就绪」算作对话成功。

4. 用测试用户执行官方 `hermes -p default config set custom_providers.0.name DayDayLocal`，只给这台新虚拟机里唯一的本地服务改名。回到[已有服务列表](evidence/windows-setup-20261230/27-named-provider.jpg)后，才出现第二条可选记录。通过界面选择 DayDayLocal，点「选择模型」→ [设为默认并继续](evidence/windows-setup-20261230/28-choose-model.jpg)。未再输入地址或密钥。
5. 进入[第 6 步](evidence/windows-setup-20261230/29-conversation-preview.jpg)，未点发送，先返回第 5 步。此时[当前默认已选中](evidence/windows-setup-20261230/30-existing-next.jpg)，底部显示 DayDayLocal · qwen-local，点「下一步」可直接进入问候页。回读 `default` 的配置为 `custom:daydaylocal` 与 `qwen-local`。DayDayOS 尚未写完成版本。

## 示例对话的失败和恢复

- [主动点发送](evidence/windows-setup-20261230/31-message-sent.jpg)后，问候出现在右侧，对话区域显示等待状态。[本机模型容量不够时](evidence/windows-setup-20261230/32-message-error.jpg)停在第 6 步，完成标记仍为空。提示建议检查网络，但服务在线，真实错误是这次测试中 llama.cpp 仅提供 32,768 个 token 的上下文，Hermes 1.1.2 至少要求 64,000 个。这里使用的小模型和服务设置属于验收环境，不能据此认定普通用户的云端模型会失败。建议把容量不够的错误导向更换模型，避免误报网络问题。
- 仅增大 `-c` 后运行中的服务仍报告原上限。可参考 [llama.cpp 的单槽上限计算](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/server-context.cpp)和[上下文参数](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)。对这台测试机使用 llama.cpp 的 YaRN 两倍扩展，指定原窗口 32,768 和实际运行窗口 65,536，同时调整加载时的上下文上限。没有修改模型文件。单槽服务的 `/props` 和 `/v1/models` 均回报 65,536。原窗口内首次重试仍从 Hermes 收到 32,768 的拒绝。只就短问候验收，不评价扩展后模型在长文本上的表现。

- 在测试用户下执行 `hermes -p default config set model.context_length 65536`，将实测窗口写入本机测试模型配置，再次主动点击「重新发送」。这次[真实回复出现，向导自动完成](evidence/windows-setup-20261230/33-real-reply.jpg)，随后[自动进入首页](evidence/windows-setup-20261230/34-first-home.jpg)。左下角为“工作台已连接”，助手为 default，模型为 qwen-local，最近对话为空。测试模型的回复含有后端、数据库等字样，超出了“一句话介绍自己”的要求。这里记录的是模型生成内容，未把文案可读性列为通过。
- LIVE · 用 Windows 用户配置独立回读，`mode=local`、目标为回环地址、`onboardingCompletedVersion=1`。全程未手工设置完成标记。通过只读 SQLite 查询核对 Hermes 原生记录，三次手动发送对应三轮隐藏的 `oneshot`，前两轮为 `failed`，模型调用数均为 0。最后一轮 `completed`，模型匹配 `qwen-local`，两条消息、一次模型调用。所有受理均已结束。数据库核对只取统计项和终态，未导出会话标识、消息正文或用户配置。上面的截图仅展示隔离账号的测试问候。
- LIVE · 点击窗口右上角关闭，Windows 进程清单里的四个 DayDayOS 进程全部退出。双击桌面快捷方式启动新进程，[先显示工作台的连接状态](evidence/windows-setup-20261230/35-reopen-connecting.jpg)，随后[回到已连接的首页](evidence/windows-setup-20261230/36-reopened.jpg)。没有再次安装、选模型或登录。完成版本仍为 1。

## 重启电脑后

1. 关闭客户端和测试模型，在没有待处理请求时正常[重启 Windows](evidence/windows-setup-20261230/37-restart-windows.jpg)。本地用户自动进入[桌面](evidence/windows-setup-20261230/38-after-windows-restart.jpg)，完成版本仍为 1。Windows 内检测到应用进程为零，工作台与测试模型的本机健康检查都未收到 HTTP 响应。
2. 单独双击 DayDayOS，跳过八步，[尝试连接](evidence/windows-setup-20261230/39-cold-connecting.jpg)后停在[「启动并连接」](evidence/windows-setup-20261230/40-cold-start-required.jpg)。需要用户点击一次。期间工作台健康检查由不可达变为 503，再到 200，最终[首页显示已连接](evidence/windows-setup-20261230/41-cold-connected.jpg)。没有出现另一个登录页。测试模型此时仍未启动，证明打开工作台和模型可回答是两件事。
3. 只读抽查 [BOT](evidence/windows-setup-20261230/42-bot.jpg)、[对话](evidence/windows-setup-20261230/43-dialog-list.jpg)和[项目](evidence/windows-setup-20261230/44-projects.jpg)。能看到唯一的默认助手，普通对话显示 0 个会话，项目页显示 0 个项目和「新建项目」入口。没有新建业务数据。返回首页并退出。再次核对原生记录，仍是相同的三次受理，重启没有重复发送。
4. CONTRACT · `desktop/setup.mjs` 中的完成版本负责跳过安装。`src/app/App.tsx` 在发现本机工作台停止后要求用户点击启动。目标若为重启后自动打开已连接首页，需要在保存的本机目标及归属已核实的情况下自动恢复服务，并给出失败时的一步操作。没有修改此行为。

## 交付和限制

- 本轮使用原 x64 安装包，未改客户端、Hermes 源码、宿主机的助手或插件。受测 Windows 自身按向导安装了所需插件。没有使用模拟回复、注入登录状态或直接写完成标记。当前工作区可能含构建完成后的代码，测试结论只对应上面的安装文件。
- 已保存「DayDayOS 安装前」和「DayDayOS 测试机」两个独立 UTM 包。后者包含本次测试后的应用和本机模型。两份包的配置可解析，虚拟机标识和网卡地址各不相同，系统盘和 EFI 盘均通过 `qemu-img check`，没有外部基础盘依赖。测试后的系统盘、EFI 和虚拟 TPM 文件与关机时的源文件逐字节一致。宿主锁屏后无法从 UTM 图形界面重新导入验证。原始安装用的 UTM 实例仍占用原磁盘和安装介质，未强制退出。实际验收在带驱动的独立副本完成，测试后正常关机。本机临时显示与证据接收服务都已结束。
- 未覆盖原生 x64 Windows、互联网下载的 SmartScreen 提示、远程服务器登录、各家云端授权与计费、长会话或长期性能。初次安装没有复现原浏览器截图中的「Hermes Webapp 认证」弹窗。本次定位到的缺文件场景可导致本机连接失败，不能据此确定原浏览器弹窗唯一成因。

