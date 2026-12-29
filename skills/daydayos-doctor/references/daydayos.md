# Hermes 验收通过后接入 DayDayOS

沿用同一台服务器、用户和 Hermes 根目录。先查 `hermes plugins list`、`hermes daydayos --help` 和服务实际状态。已有可用插件就复用。远程部署只在获准的服务器操作插件。涉及构建时先实测 Node.js ≥ 22.12 和 npm。原生 Windows 下文的 `npm` 可用 `npm.cmd`。

## 1. 缺插件时由你获取并安装

- 优先使用可信的现有 DayDayOS 源码。若手上只有技能，在新的用户可写目录运行 `git clone https://github.com/sobadgirl/DayDayOS.git DayDayOS`。来源无法访问时使用发布方提供的可信完整源码包，保留已有文件。
- 从技能目录运行 `node scripts/check.mjs --local --source "源码根目录"`，核对来源、`source.state`、安装命令与 `local.installImpact`。确认 `HERMES_HOME` 指向实际服务根目录，尤其原生 Windows 的 `%LOCALAPPDATA%\hermes` 与安装脚本默认的 `~/.hermes` 可能不同。必要时仅给本次命令指定绝对路径后重查。
- 安装会替换主插件、部分已有 profile 副本和 `~/.agents/skills` 中的同名目录。加载还可能为其他 BOT 初始化插件。核对链接、未知项、影响范围，获准后先在本机备份需覆盖的内容。无法确认就保留现场。
- 在干净的 DayDayOS 源码根目录执行 `npm ci`，成功后执行 `npm run plugin -- --install`。已有可用依赖时避免重建。仅未启用时执行 `hermes plugins enable daydayos`。逐项检查结果，失败先核对现场，勿重复覆盖。

## 2. 确认目标服务已加载插件

查 `hermes webapp --status`。按需获准后，用 `hermes config set webapp.enabled true` 开启访问。未启动时在用户私密终端用 `hermes webapp`，可能打开一次性登录页。运行中的 Gateway 仅在确需重新加载并获准中断时用 `hermes gateway restart`。

按实际服务地址打开 `/dashboard-plugins/daydayos/app/index.html`，本机默认端口 9120。让用户在「认证 Hermes 后端」完成登录。看到工作台「已连接 Hermes」且能看到目标 BOT，或在已认证环境确认 `/api/plugins/daydayos/health` 返回 `ok: true` 且 `plugin: daydayos`，再进入下一步。仅有安装文件、启用记录或登录页都不足以确认。

可选诊断用 `node scripts/check.mjs --origin "服务根地址"`，只匿名检查指定服务。401/403 先核对登录和权限，502/503/504 先等服务恢复再查。不要据此重装。插件未确认就先解决加载或访问问题。

## 3. 交付用户要的入口

网页用户直接使用已连接的工作台。桌面用户在目标图形系统上优先复用可用应用。需要编译时选一种入口。仅客户端需要源码时也可按第一步获取，用 `node scripts/check.mjs --client-only --source "源码根目录"` 检查，跳过本机插件安装。

| 入口 | 构建并打开 | 只构建 | 产物目录 |
| --- | --- | --- | --- |
| 本机插件 | `hermes daydayos` | `hermes daydayos --build-only` | Hermes 根目录的 `cache/daydayos/desktop/release/` |
| 本机可信源码 | `npm run desktop` | `npm run desktop -- --build-only` | 源码的 `desktop/release/` |

核对本次产物和退出状态。只构建时交付路径，注明未打开。打开后确认连到同一个 Hermes。请用户选一个 BOT，用不含隐私的小任务试一次，再从「对话」找回。连接正常而没有回复时查模型授权。发送结果不明先查看原对话，避免重复发送。
