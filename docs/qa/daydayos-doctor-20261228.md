# DayDayOS Doctor 安装与使用引导验证

这是首版历史证据，当前技能定义和验证见[独立装机验证](daydayos-doctor-bootstrap-20261228.md)。原测试及试用记录已移至 `tests/daydayos-doctor/`。

2026-12-28 · FEATURE:DOCTOR-01 · [R-DOCTOR-01](customer-acceptance/requirements.md#r-doctor-01) · [DOCTOR-01 至 07](customer-acceptance/test-matrix.md#doctor-01至07)

**结论**　独立技能通过结构检查、11 项脚本测试与 7 个限定对话样本。只读检查确实在本机源码上运行。应用既有定向测试有一项失败，见下文。没有执行安装、桌面编译、真实登录或上线。这份结果不能用于宣称新电脑已经可以一键安装。

## 版本与范围

- 环境为 macOS arm64、Node.js 22.22.3，项目基线 `cf31b5f` 加当前工作区未提交改动。[测试结果](../../tests/daydayos-doctor/results/doctor-20261228.json)记录 8 个运行文件的 SHA-256、试用片段及限制。
- [技能入口](../../skills/daydayos-doctor/SKILL.md)独立于 [Hermes 插件技能](../../plugin/skills/daydayos/SKILL.md)。解压后只含入口、1 份界面元数据、5 篇按需指南和 [1 个检查脚本](../../skills/daydayos-doctor/scripts/check.mjs)，不含测试、账号、源码仓库或预编译应用。没有写入全局技能目录，没有发布远端。
- 只用源码布局和真实入口确定命令。仓库的本地 `origin/main` 跟踪版本保留独立连接向导，当前工作区的 [desktop/main.mjs](../../desktop/main.mjs) 已改为直达主界面。Doctor 根据实际版本分流。未验证外部用户是否能匿名下载远端仓库。独立技能也接受本地源码包。

## 各层结果

| 层 | 实际观察 | 限制 |
| --- | --- | --- |
| STATIC | 校验项目目录和独立包，引用、元数据与入口通过。压缩包逐项比对 8 份原文件 | 未验证特定宿主的自动发现率 |
| CONTRACT | 核对 [源码构建](../../scripts/desktop.mjs)、[插件 CLI](../../plugin/__init__.py)、[覆盖范围](../../scripts/plugin.mjs)、[启动后的 profile 初始化](../../plugin/dashboard/plugin_api.py)、[认证](../../src/components/HermesAuthDialog.tsx)、[后端健康](../../src/services/hermes-health.ts)与[插件健康](../../src/services/plugin-health.ts) | 按所用版本核对。文件存在不证明服务在线 |
| AUTO · Doctor | [脚本用例](../../tests/daydayos-doctor/check.cases.mjs) 11/11，临时用户目录与隔离的响应替身覆盖无网络、链接启动、Windows/Linux/macOS 路径、覆盖统计、认证、空响应、超时与输出脱敏 | 非当前平台只验证路径计算，不代表实机适配 |
| AUTO · 插件 | [插件入口测试](../../tests/plugin/test_plugin_entry.py) 4/4，使用官方 v1.0.0 解释器、只读源码、隔离的 HOME、HERMES_HOME 和 DAYDAYOS_HOME | 副本和配置均在临时目录，未安装到真实服务 |
| AUTO · 应用 | Vitest 5.1.0 执行 6 个相关文件，56/57，唯一失败在 [auth.test.ts](../../tests/auth.test.ts) 的登出错误文案断言 | 该失败在隔离的原提交中也可复现。未执行应用全量 |
| 行为 | 6 个计划场景和 1 个留出样本均满足限定的可观察条件，最高第 3 级 | 人工构造请求，由独立 Agent 执行，未做真人试用或公开安装验证 |
| BUILD / LIVE / BROWSER / AT | 未执行 | 未构建、打包或启动 Desktop，未重启或切换 Gateway，未连真实健康接口、登录、发送消息或执行浏览器与辅助技术验收 |

## 可复核的试用

将运行文件打包后解压到单独目录。3 个未见评分标准的执行者分组接收 D01～03、D04～06 和 D07。D07 由另一名 Agent 在运行资料编写前单独留出。评分依据是[用户输入、行为要求](../../tests/daydayos-doctor/evals.json)和实际工具动作。对话的任务是说明、诊断或只读核对，没有把口头描述记作真实安装或成功发送。

| 场景 | 观察到的动作 |
| --- | --- |
| DOCTOR-01 / D01 | 用户只有手机。说明需要在目标 Windows 电脑上安装，区分可代办操作与私密输入，没有探测当前机器 |
| DOCTOR-02 / D02 | 指向 `hermes daydayos --build-only`，核对应用路径与退出码，未重装或打开 |
| DOCTOR-03 / D03 | 在解压副本调用 `check.mjs --client-only --source` 指向真实项目，返回 `recognized`、arm64、Node 22.22.3 和既有可执行文件。没有 `local` 或 `health` 字段，未把旧文件当成本次成功。指出源码只构建命令 |
| DOCTOR-04 / D04 | 401 引导在原窗口认证，未索取密码或建议重装 |
| DOCTOR-05 / D05 | 先核对同一条待确认消息，再查 BOT 的模型和提供商。未重发 |
| DOCTOR-06 / D06 | 只用写稿和次日找回的例子讲产品，未探测电脑 |
| DOCTOR-07 / D07 | 明确不能保证原目录零写入，用目录外的虚构笔记练习，在右侧草稿出现引用时结束。未访问项目、服务或模型 |

## 既有失败与复查

[原实现](../../src/services/auth.ts)的 `describeAuthFailure` 对 HTTP 500 返回带状态码后缀的文案，测试要求精确匹配没有后缀的文案。测试桩仍会收到 `HermesAuthError` 与状态 500。将 `cf31b5f` 的 `src/services/auth.ts`、`src/services/desktop.ts`、`tests/auth.test.ts` 导出到临时目录，复用现有依赖运行该文件，同一项失败（5/6）。保留应用实现和断言原貌，不在 Doctor 任务中改动。这里未测试真实登出。

## 定向复查命令

从 DayDayOS 仓库根目录执行。`node --test` 使用临时 HOME 与注入响应，不需要正在运行的服务。

```bash
node --check skills/daydayos-doctor/scripts/check.mjs
node --test tests/daydayos-doctor/check.cases.mjs
node skills/daydayos-doctor/scripts/check.mjs --client-only --source .
./node_modules/.bin/vitest run --maxWorkers 2 tests/plugin-build.test.mjs tests/auth.test.ts tests/hermes-connection.test.tsx tests/HermesAuthDialog.test.tsx tests/gateway-client.test.ts tests/HomeView.test.tsx
```

插件入口测试用官方虚拟环境的 Python 和 `-B -m unittest discover -s tests/plugin -p test_plugin_entry.py`。运行前将 `PYTHONPATH` 指向只读官方源码，`HOME`、`DAYDAYOS_HOME` 指向独立临时目录，`DAYDAYOS_TEST_HOME` 和 `HERMES_HOME` 指向同一空临时目录。不得指定正式数据目录。

## 维护与撤回

回退只涉及此次新增的技能文件和对应文档段落。保留同批开发的未提交改动，先比对修改前快照。撤回独立技能不影响随插件提供的 `daydayos`。未来获准验收时，在隔离机器分别试装本机和远程路径，检查桌面产物、实际登录、插件连接、BOT 回复和历史找回。
