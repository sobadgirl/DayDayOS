# DayDayOS Doctor 在 Windows 中验收 Hermes 命令

2026-12-30 · FEATURE:DOCTOR-01 · [R-DOCTOR-01](customer-acceptance/requirements.md#r-doctor-01) · [DOCTOR-13 至 16](customer-acceptance/test-matrix.md#doctor-13至16)

## 判定标准

[Doctor](../../skills/daydayos-doctor/SKILL.md) 在用户常用的 PowerShell 中先查命令的实际目标，修复后再独立打开新窗口，直接执行 `hermes --version` 和 `hermes doctor`。指向错误、需要临时改 PATH 或无法复验时，停在 Hermes 环节。接受官方 Agent 的 exe 和 cmd 两种启动文件。详见 [PowerShell 操作](../../skills/daydayos-doctor/references/hermes.md#windows-powershell-验收)。

## 本轮证据

基线 `e50ba84` 加工作区原有改动。macOS 26.5.2 arm64，Node.js 22.22.3。独立包 `daydayos-doctor-20261230.zip` 包含 8 个运行文件，SHA-256 为 `921da2cc2a6d45cd6936b9040fc6e1402084cabce0df1b613e17fbe6f4ad7a2a`。

| 层级 | 结果和范围 |
| --- | --- |
| STATIC | 源目录及解压副本的技能格式校验通过，压缩包内容与源码逐一比对。Tree-sitter PowerShell 解析两份运行脚本和一份测试脚本，无语法错误。不能推断 5.1 或 7 的执行结果 |
| CONTRACT | 对照 Hermes Agent v1.1.2 的 `scripts/install.ps1`、`hermes_cli/_launchers.py`，确认用户命令发布目录及两种启动文件。对照 [PowerShell 命令优先级](https://learn.microsoft.com/powershell/module/microsoft.powershell.core/about/about_command_precedence) 和 [环境变量作用域](https://learn.microsoft.com/powershell/module/microsoft.powershell.core/about/about_environment_variables) 区分进程与持久配置 |
| AUTO | 在 DayDayOS 根目录运行 `node --test tests/daydayos-doctor/*.cases.mjs`，15 通过、0 失败、1 跳过。跳过的是 [Windows 命令解析用例](../../tests/daydayos-doctor/windows-command.cases.ps1)。调整隔离环境断言后重跑预检组，2 通过、1 跳过 |
| 对话试用 | 只给解压副本和两个用户问题。安装窗口有版本而新窗口失败时先查 PATH，拒绝提前安装插件。桌面程序抢先且只有 Agent 的 cmd 时保留 cmd，先核实冲突。随后补明了用户 Path 写入范围。未执行这些系统操作 |
| LIVE / BROWSER / AT | 没有 Windows 环境，未执行原生 PowerShell、真实 PATH 修复或完整装机。未改上游、运行中的服务或本机系统设置。网页和客户端未修改 |

## 原生 Windows 复验

先从 DayDayOS 根目录运行隔离用例，分别验证 Windows PowerShell 5.1 与已安装的 PowerShell 7。测试只给本进程设置临时路径，不写用户或系统 PATH，不启动发现的程序。

```powershell
powershell.exe -NoProfile -NonInteractive -File .\tests\daydayos-doctor\windows-command.cases.ps1
pwsh -NoProfile -NonInteractive -File .\tests\daydayos-doctor\windows-command.cases.ps1
```

再用独立测试账户完成 [DOCTOR-15、16](customer-acceptance/test-matrix.md#doctor-13至16)。在常用配置下覆盖正常、仅当前窗口可见、新窗口被用户配置覆盖、拒绝持久更改和修复后重开。核对 [check-hermes.ps1](../../skills/daydayos-doctor/scripts/check-hermes.ps1) 首项及真实命令结果，验证不重复追加、不破坏其他条目，结束后恢复测试账户。只记录判定和版本，不归档实际 PATH 或诊断原文。此前的[独立装机记录](daydayos-doctor-bootstrap-20261228.md)保留当时范围。
