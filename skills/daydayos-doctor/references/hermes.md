# 在目标电脑装好 Hermes Agent

从技能目录运行本机对应的预检。没有 Node、Python、Hermes 也能开始。只看当前系统、架构和工具线索，不启动发现的程序。查不到时先核对现有安装、版本管理器和新终端的 PATH，避免重复安装。

| 系统 | 第一步 | 缺项由你处理 |
| --- | --- | --- |
| macOS | `/bin/sh scripts/preflight.sh` | `xcode-select -p` 失败且需要 Git 或编译工具时，运行 `xcode-select --install`，引导用户在系统窗口完成。复查 Git、curl、codesign。 |
| Linux / WSL | `/bin/sh scripts/preflight.sh` | 核对发行版、图形环境。通过已有包管理器补缺，如 Debian 用 `apt-get install git curl bash tar ca-certificates`，Fedora 用 `dnf install` 配同名包。只装缺项。WSL 与 Windows 分开，Windows 桌面在原生侧构建。 |
| 原生 Windows | `powershell.exe -NoProfile -NonInteractive -File .\scripts\preflight.ps1` | 用系统 PowerShell 和 Git for Windows。缺 Git 可用 `winget install --id Git.Git -e` 或 [Git 安装包](https://git-scm.com/downloads)。商店别名不能证明 Python 可用。脚本受限时用 `Get-Command` 手工核对，不放宽系统策略。 |

## 执行安装

1. 确认安装用户、目标目录、网络、可写空间和权限。先核实可信的 `git --version`。已装 Hermes 直接进入验收。残留或多份安装先定位，不覆盖、不擅自升级。
2. 新机按 [Hermes 官方安装说明](https://hermesagent.com/docs/getting-started/installation)用稳定版。在新建的私有临时目录下载，核实官方来源、下载成功、脚本内容和参数后，**再单独执行**。需要系统授权时让用户在本机完成。

| 系统 | 下载 | 核实后执行 |
| --- | --- | --- |
| macOS / Linux | `curl -fsSL --proto '=https' --proto-redir '=https' -o install.sh https://hermesagent.com/install.sh` | `bash ./install.sh --non-interactive` |
| Windows | `Invoke-WebRequest -UseBasicParsing -Uri https://hermesagent.com/install.ps1 -OutFile .\install.ps1` | `& .\install.ps1 -NonInteractive` |

官方安装器会准备 uv 和托管的 Python、Node 等依赖。优先使用它管理的版本，保留系统 Python。安装失败就定位失败阶段，按该版官方指引补齐依赖并复查，别把运行时安装推给用户。

## 验收通过才继续

- 在同一用户、同一环境核对 `hermes --version`，运行 `hermes doctor`。看实际诊断中的 Python、必需包、配置和启动错误。再确认 `hermes plugins --help` 和 `hermes webapp --status` 能正常识别。Web 服务尚未开启可留到下一步。可选集成缺失单列。核心异常、环境不明或无法检查，停在本步修复并重验。只记录结论，不自动用 `--fix`。
- 首次需要模型时，带用户在本机私密终端运行 `hermes model` 或 [`hermes setup`](https://hermesagent.com/docs/getting-started/quickstart) 完成授权，跳过无关导入。若缺失配置阻碍正常运行，解决后再验收。
- 在实际构建终端确认 `node --version` ≥ 22.12 和 `npm --version`（Windows 用 `npm.cmd`）。若托管版本在这里不可用，优先用现有版本管理器切到合适的 LTS，或代装 [Node.js 官方 LTS](https://nodejs.org/en/download)，更新当前会话后复查。不能用系统 Python 代替 Hermes 的运行时检查。
- 仅当用户指明复用远程服务，才在那台服务器或通过管理员的实际检查结果验收 Hermes。本机只准备所需客户端环境。没有权限时说明缺哪项确认，不另装本机后端。
