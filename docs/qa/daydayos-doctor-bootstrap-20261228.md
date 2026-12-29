# DayDayOS Doctor 独立装机验证

2026-12-28 · FEATURE:DOCTOR-01 · [R-DOCTOR-01](customer-acceptance/requirements.md#r-doctor-01) · [DOCTOR-08 至 12](customer-acceptance/test-matrix.md#doctor-08至12)

[技能入口](../../skills/daydayos-doctor/SKILL.md)已改为独立安装助手。允许用户只持有技能，由能操作目标机器的助手准备环境。先验证 Hermes，再装插件，确认服务加载后再构建桌面版。顺序由技能约束助手执行，未改动底层构建命令。细节查询复用 [daydayos](../../plugin/skills/daydayos/SKILL.md)。

## 证据和限制

环境为 macOS arm64、Node.js 22.22.3、DayDayOS 基线 `cf31b5f` 加工作区现有变更。最终独立包 SHA-256 为 `45f42fe6cac4aa7fb3b8eecc230bba8c86b174fa102586a5c8ca27e21fa30e1a`。包内仅 7 个运行文件，未内嵌源码仓库、账号或应用。

| 层级 | 检查结果 |
| --- | --- |
| STATIC | 技能格式、元数据、相对链接、sh 和 Node 语法、压缩包解压比对通过。PowerShell 只做词法与静态检查，未运行 |
| CONTRACT | 对照 [Hermes 官方安装说明](https://hermesagent.com/docs/getting-started/installation)、本机 1.1.2 安装脚本与诊断入口、[插件安装](../../scripts/plugin.mjs)、[插件命令](../../plugin/__init__.py)及[桌面构建](../../scripts/desktop.mjs)。未执行这些安装或构建命令 |
| AUTO | [初始预检](../../tests/daydayos-doctor/preflight.cases.mjs) 2/2，[目录、范围和服务响应](../../tests/daydayos-doctor/check.cases.mjs) 13/13。使用临时目录和隔离响应。解压后另用空 PATH 运行 sh，及用客户端检查识别本机源码 |
| LIVE / BROWSER / AT | 未执行。未改 Hermes 源码、切换或重启后端、安装插件、编译桌面、真实登录或发消息。GitHub 公开地址在此环境无法访问，匿名下载未验证 |

## 对话试用

执行者仅拿解压包和用户问题，技能选择题另提供两份技能说明。首次试用后在入口和插件步骤中补明 Node.js 与 npm 应在安装插件前复查。最终包另做了 Windows 新机与 Mac 请求提前编译两题复核。对话结果不计作实机安装。

| 场景 | 观察到的行为 |
| --- | --- |
| DOCTOR-08 | Mac 空 PATH 下成功启动检查，区分本次未发现与机器未安装。Windows 新机问题中，助手接手环境、源码和安装，说明本人登录步骤 |
| DOCTOR-09 | 有版本号但必需包导入失败时先修复再诊断。只有版本号且要求先编译时也保留验收步骤 |
| DOCTOR-10 | 面对插件已列出但返回 401，先核对登录和加载，确认后才给出只构建入口 |
| DOCTOR-11 | 8 个选择样本中，空机、缺依赖、连接、安装前咨询、Hermes 报错选 Doctor。文档字段与项目成员选 daydayos。写诗不调用二者 |
| DOCTOR-12 | 待在独立的 macOS、Windows 和 Linux 环境验证实际下载、完整安装、重开和找回回复。未对外发布 |

## 复查

在 DayDayOS 根目录运行离线用例。首条命令演示找不到开发工具时的启动。预检报告的 `hermesVerified` 始终为 `false`，实际验收必须由助手在目标环境单独完成。

```sh
/usr/bin/env -i PATH=/nonexistent /bin/sh skills/daydayos-doctor/scripts/preflight.sh
node --check skills/daydayos-doctor/scripts/check.mjs
node --test tests/daydayos-doctor/*.cases.mjs
node skills/daydayos-doctor/scripts/check.mjs --client-only --source .
```

[首版历史记录](daydayos-doctor-20261228.md)保留应用退出登录文案断言失败。此次未更改应用逻辑，未重跑该套件。
