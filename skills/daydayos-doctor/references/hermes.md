# 在目标电脑装好 Hermes Agent

从技能目录运行本机对应的预检。没有 Node、Python、Hermes 也能开始。只看当前系统、架构和工具线索，不启动发现的程序。查不到时先核对现有安装、版本管理器和新终端的 PATH，避免重复安装。

| 系统 | 第一步 | 缺项由你处理 |
| --- | --- | --- |
| macOS | `/bin/sh scripts/preflight.sh` | `xcode-select -p` 失败且需要 Git 或编译工具时，运行 `xcode-select --install`，引导用户在系统窗口完成。复查 Git、curl、codesign。 |
| Linux / WSL | `/bin/sh scripts/preflight.sh` | 核对发行版、图形环境。通过已有包管理器补缺，如 Debian 用 `apt-get install git curl bash tar ca-certificates`，Fedora 用 `dnf install` 配同名包。只装缺项。WSL 与 Windows 分开，Windows 桌面在原生侧构建。 |
| 原生 Windows | `powershell.exe -NoProfile -NonInteractive -File .\scripts\preflight.ps1` | 用系统 PowerShell 和 Git for Windows。缺 Git 可用 `winget install --id Git.Git -e` 或 [Git 安装包](https://git-scm.com/downloads)。商店别名不能证明 Python 可用。脚本受限时用 `Get-Command` 手工核对，不放宽系统策略。 |

## 执行安装

1. 确认安装用户、目标目录、网络、可写空间和权限。先核实可信的 `git --version`。已有安装先验收，原生 Windows 先检查下方 PowerShell 命令。残留或多份安装先定位，不覆盖、不擅自升级。
2. 新机按 [Hermes 官方安装说明](https://hermesagent.com/docs/getting-started/installation)用稳定版。在新建的私有临时目录下载，核实官方来源、下载成功、脚本内容和参数后，**再单独执行**。需要系统授权时让用户在本机完成。

| 系统 | 下载 | 核实后执行 |
| --- | --- | --- |
| macOS / Linux | `curl -fsSL --proto '=https' --proto-redir '=https' -o install.sh https://hermesagent.com/install.sh` | `bash ./install.sh --non-interactive` |
| Windows | `Invoke-WebRequest -UseBasicParsing -Uri https://hermesagent.com/install.ps1 -OutFile .\install.ps1` | `& .\install.ps1 -NonInteractive` |

官方安装器会准备 uv 和托管的 Python、Node 等依赖。优先使用它管理的版本，保留系统 Python。安装失败就定位失败阶段，按该版官方指引补齐依赖并复查，别把运行时安装推给用户。

## Windows PowerShell 验收

**必须在用户重新打开的日常 PowerShell 中直接用 `hermes` 调到正确的 Agent。** 适用于原生 Windows 上的新装、复用和修复。WSL、完整路径、临时 PATH 或 `-NoProfile` 下能运行，都不能单独作为交付依据。

1. **核对目标。** 默认入口在 `%LOCALAPPDATA%\hermes\bin`。自定义安装按安装记录核对 `HERMES_HOME` 与实际根目录。接受官方 `bin\hermes.exe` 或 `bin\hermes.cmd`。不要按名称或大小写判断，避免误开桌面程序 `Hermes.exe`。
2. **查清输入命令会启动谁。** 在当前用户的 PowerShell 从技能目录运行 [`& .\scripts\check-hermes.ps1`](../scripts/check-hermes.ps1)。可用 `-BinDirectory '已核实的完整 bin 路径'` 指定目标。脚本只检查命令解析与 PATH。若执行策略限制脚本，用 `Get-Command hermes -All -ErrorAction SilentlyContinue | Select-Object CommandType,Name,Path` 在本机核对首项，不降低执行策略。
3. **修复后复验。** 按下表处理，再从开始菜单打开独立的新窗口。使用 Windows Terminal 或 IDE 时，提醒用户先保存工作，必要时重开宿主，避免继承旧环境。重新核对首项为目标 Application（`matched_exe` 或 `matched_cmd`），再直接运行 `hermes --version` 和 `hermes doctor`，逐项核对退出状态、版本归属及下节的核心检查。无法确认时只报告待验证，不装插件、不编译。

| 观察到的情况 | Doctor 的处理 |
| --- | --- |
| 目标目录中两个入口都没有 | 核对路径及安装用户，确实缺失时修复官方 Agent 安装。不要把桌面程序目录加到 PATH。 |
| `shadowed` 或 `other_target` | 先查别名、函数、脚本、旧安装或其他同名程序。不要运行未知目标。保护原配置，获准后只处理冲突项。 |
| `unresolved`，但用户或系统 PATH 已含该目录 | 刷新终端，核实启动配置和 `$env:PATHEXT`。需要临时接通时，先将 `$bin` 设为已核实的目录，再用 `$env:Path = "$bin;$env:Path"`。 |
| 只有当前进程有效，或持久 PATH 缺项 | 核实长期使用的安装目录，排除临时环境和多份安装冲突。获准后代用户只在「用户变量」的 Path 中补入目标 `bin`，读回确认。不要重复添加、使用 `setx PATH` 或改动系统 PATH。 |

用 PowerShell 持久修复时，先留存用户 Path 原值和类型。若该值缺失或为纯文本（`REG_SZ`），只在原用户条目后追加已核实的目录，复查原值未变化后，用 `[Environment]::SetEnvironmentVariable` 写入 `User` 范围。不要把合并了系统路径的 `$env:Path` 写回。遇到 `REG_EXPAND_SZ` 或变量引用时，通过 Windows「编辑帐户的环境变量」逐项新增，保留原引用。

只要求修复命令时，确认新窗口的 Agent 检查通过就结束。下游插件或桌面操作沿用同一环境。

## 验收通过才继续

- 在同一用户、同一环境核对 `hermes --version`，运行 `hermes doctor`。看实际诊断中的 Python、必需包、配置和启动错误。再确认 `hermes plugins --help` 和 `hermes webapp --status` 能正常识别。Web 服务尚未开启可留到下一步。可选集成缺失单列。核心异常、环境不明或无法检查，停在本步修复并重验。只记录结论，不自动用 `--fix`。
- 首次需要模型时，带用户在本机私密终端运行 `hermes model` 或 [`hermes setup`](https://hermesagent.com/docs/getting-started/quickstart) 完成授权，跳过无关导入。若缺失配置阻碍正常运行，解决后再验收。
- 在实际构建终端确认 `node --version` ≥ 22.12 和 `npm --version`（Windows 用 `npm.cmd`）。若托管版本在这里不可用，优先用现有版本管理器切到合适的 LTS，或代装 [Node.js 官方 LTS](https://nodejs.org/en/download)，更新当前会话后复查。不能用系统 Python 代替 Hermes 的运行时检查。
- 仅当用户指明复用远程服务，才在那台服务器或通过管理员的实际检查结果验收 Hermes。本机只准备所需客户端环境。没有权限时说明缺哪项确认，不另装本机后端。
