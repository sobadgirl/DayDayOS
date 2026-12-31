# Hermes 验收通过后接入 DayDayOS

沿用同一台服务器、用户和 Hermes 根目录。先查 `hermes plugins list`、`hermes daydayos --help` 和服务实际状态。已有可用插件就复用。远程部署只在获准的服务器操作插件。涉及构建时先实测 Node.js ≥ 22.12 和 npm。原生 Windows 下文的 `npm` 可用 `npm.cmd`。

## 1. 缺插件时由你获取并安装

- 优先使用可信的现有 DayDayOS 源码。若手上只有技能，在新的用户可写目录运行 `git clone https://github.com/sobadgirl/DayDayOS.git DayDayOS`。来源无法访问时使用发布方提供的可信完整源码包，保留已有文件。
- 从技能目录运行 `node scripts/check.mjs --local --source "源码根目录"`，核对来源、`source.state`、安装命令与 `local.installImpact`。确认 `HERMES_HOME` 指向实际服务根目录，尤其原生 Windows 的 `%LOCALAPPDATA%\hermes` 与安装脚本默认的 `~/.hermes` 可能不同。必要时仅给本次命令指定绝对路径后重查。
- 当前版本仅更新主插件。安装脚本保留其原有技能，把原插件存入 `backups/daydayos-plugin-*/original`，不再替换其他助手的插件和已有的 `~/.agents/skills` 条目。旧源码的安装命令可能仍批量改写同名技能。核实版本、目标、链接与备份后再执行。
- 在干净的 DayDayOS 源码根目录执行 `npm ci`，成功后执行 `npm run plugin -- --install`。已有可用依赖时避免重建。仅未启用时执行 `hermes plugins enable daydayos`。逐项检查结果，失败先核对现场，勿重复覆盖。

## 2. 确认目标服务已加载插件

由你在后台查 `hermes webapp --status`。按需获准后，用 `hermes config set webapp.enabled true` 开启访问。确认服务已经停止且可安全启动时，用 `hermes webapp --no-open` 启动，保护输出中的私有链接。运行中的 Gateway 仅在确需重新加载并获准中断时用 `hermes gateway restart`。

按实际服务地址在已认证环境核对 `/api/plugins/daydayos/health` 返回 `ok: true` 且 `plugin: daydayos`，或在已有工作台确认「已连接 Hermes」并看到目标 BOT。已安装的桌面版优先直接打开。浏览器遇到本机私有服务的授权提示时，点「打开 DayDayOS 桌面版」。未唤起时双击应用图标。

可选诊断用 `node scripts/check.mjs --origin "服务根地址"`，只匿名检查指定服务。401/403 先核对登录和权限，502/503/504 先等服务恢复再查。不要据此重装。插件未确认就先解决加载或访问问题。

## 3. 交付用户要的入口

已装好的电脑只需告诉用户「双击 DayDayOS」。应用会自动查找、连接并完成允许的本机授权。若卡住，只解释界面当前显示的一步。服务已停止时点「启动并连接」，读取失败时点「重新连接」。需要登录时，由用户在工作台点「登录」并输入 Hermes 用户名和密码，或按唯一指定的外部方式登录。插件缺失、权限受限或无可用登录方式时，点「复制求助信息」供排查。地址调整在左下角连接设置。勿索取密码或启动链接。

需要编译时由你选用下表的入口。仅客户端需要源码时也可按第一步获取，用 `node scripts/check.mjs --client-only --source "源码根目录"` 检查，跳过本机插件安装。

| 入口 | 构建并打开 | 只构建 | 产物目录 |
| --- | --- | --- | --- |
| 本机插件 | `hermes daydayos` | `hermes daydayos --build-only` | Hermes 根目录的 `cache/daydayos/desktop/release/` |
| 本机可信源码 | `npm run desktop` | `npm run desktop -- --build-only` | 源码的 `desktop/release/` |

核对本次产物和退出状态。只构建时交付路径，注明未打开。验收连接时，确认工作台显示「已连接 Hermes」且用户能在 BOT 页看到目标助手。
