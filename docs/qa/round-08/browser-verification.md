---
_id: 01MA13XNATCWDSDG
---
# 第 8 轮：真实任务走查与交付记录

日期：2026-11-16。主代理使用已登录的 ego-browser TaskSpace 2，对本机 Hermes 与 Lite 执行实际操作。工程、产品/QA、布局三个子 Agent 分别交叉复核需求、测试和截图。这里的“通过”仅指表中明确的样本与步骤，不等于 31 条旅程的全部状态、所有外部授权或 Desktop 全功能都已通过。

本轮从[需求与旅程矩阵](requirements-and-journeys.md)提取可观察结果，按[问题登记](issue-register.md)修复共同根因，再回到真实页面复测。布局规则见[布局规范](layout-spec.md)。没有自建群历史、项目绑定或文件数据库；新增群创建走原生接口，会话项目归属读取 `projects.for_cwd`，唯一自有业务关系仍为 project member。

## 最终工程版本

- 全量：**53 文件、571 项通过**，零失败、零 pending。见[日志](../evidence/round-08-tests.log)、[完整 JSON](../evidence/round-08-vitest.json)、[独立统计](../evidence/round-08-test-summary.json)。采用 `--maxWorkers=4`，没有放宽断言。
- 首次默认高并发运行有 6 项超时失败，完整保留[首次日志](../evidence/round-08-tests-first.log)及[首次 JSON](../evidence/round-08-vitest-first.json)。降低并发后跑完整套件，不能用“可能争用”直接把失败改记通过。
- TypeScript 与生产构建通过：[构建日志](../evidence/round-08/build.log)。当前 JS 为 `index-D-O_wsJL.js`；构建提示 bundle 超过 500 kB，本轮没有据此声称性能已达标。
- 147 个非秘密源码、测试及配置文件已逐项核对 SHA，见[源码清单](../evidence/round-08-source-manifest.json)。[独立构建核对](../evidence/round-08-build-verification.json)确认当前预览 HTML/JS/CSS 与 dist 一致；预览目录保留的旧 assets 没被当前 HTML 引用。

## 真实闭环与证据

| 用户任务 | 实际操作及观察 | 证据与范围 |
| --- | --- | --- |
| 首页开始普通聊天 | 为 default 指定专用临时目录，发送禁止工具及外部动作的验收消息；Hermes 回复 `R8 界面验收连接成功。` | [生产预览读取](../evidence/round-08/preview-build-smoke.json)记录同一原生会话的标题、开始时间、2 条消息、cwd、回复和文件。不是模拟回复 |
| 会话主视觉与工作位置 | 主要标题为真实会话标题，BOT/时间/消息数次级；当前临时目录无项目，明确显示“未关联项目” | [普通会话宽屏](../evidence/round-08/conversation-wide.png)、[手机最终图](../evidence/round-08/conversation-mobile-chat-final.png)。未知原生字段不以本地历史长度伪造 |
| 同会话真实文件读写 | 打开 `体验验收.md`，编辑后点保存；UI 显示已保存，磁盘读取内容与 UI 相同，刷新后文件 URL 与正文仍正确 | [磁盘核对](../evidence/round-08/file-disk-verification.json)、[预览读取](../evidence/round-08/preview-build-smoke.json)。只写专用临时文件，未写用户项目代码 |
| 文件 dirty 保护 | 编辑专用文件后点击“项目”，取消离开确认；URL 和草稿不变。390px 切对话/文件内容后草稿仍在，最后取消编辑恢复磁盘内容 | [导航保护](../evidence/round-08/dirty-guard.json)、[窄屏恢复](../evidence/round-08/responsive-final.json)。重连/401 保稿由自动化覆盖，本轮未故意中断真实用户后端 |
| 会话切换跟随 cwd | 从第 8 轮临时目录会话切到第 7 轮会话，目录变为 `/Users/bin.chen/hermes-agent`，原文件选择清除；切回并打开测试文件，目录和内容正确 | [跨会话记录](../evidence/round-08/cwd-switch.json) |
| 群模式新增与持久化 | 从群模式加号进入新建群聊，default 为创建者，default/assistant 为两位成员；原生创建成功，刷新后仍可打开 | [表单](../evidence/round-08/group-create-form.png)、[创建回执投影](../evidence/round-08/group-created.json)。没有转为创建单聊 |
| 群筛选与对话 | 筛选“贴身助理”后只显示其参与的两个群；向新群发验收消息，陈斌.mini 回复，刷新后两条消息仍在 | [群原生往返](../evidence/round-08/group-native-roundtrip.json)。本轮没有同时打开官方 Desktop 核对双端同步；第 5 轮证据仅作历史 |
| 项目全高分栏与沉浸 | 打开原生项目 `.gitignore` 只读，查看 owner/member/看板；输入未发送草稿，进入再退出沉浸，文件与草稿保持 | [1440 项目](../evidence/round-08/project-1440.png)、[沉浸图](../evidence/round-08/immersive-1440.png)、[沉浸记录](../evidence/round-08/project-immersive.json)、[退出记录](../evidence/round-08/project-board-restore.json)。旧项目图早于成员概要文案补丁，当前概要以成员往返记录为准 |
| 项目成员与 BOT 参与关系 | 为原本 0 成员的项目临时加入贴身助理，打开其 BOT 资料，看到参与项目为 1；移除后恢复 0，Owner 始终是陈斌.mini | [成员往返](../evidence/round-08/project-member-roundtrip.json)。仅修改并恢复自有 member 关系，未修改原生 owner 或权限 |
| 项目跳看板 | 实测发现看板反向字段缺省时被误标“独立”；修复后按原生 project.boardSlug 精确核对，选中看板显示关联项目 | [错误时记录](../evidence/round-08/project-board-restore.json)、[修后记录](../evidence/round-08/project-member-roundtrip.json)、[修后图](../evidence/round-08/board-final.png)。多 owner 候选不猜选第一个 |
| BOT 资料与管理入口 | 打开 default 文件、工作空间、84 个技能、3 个定时任务与 MCP 配置；“去聊天”进入 `#/sessions?profile=default`，不自动打开旧会话 | [只读页面记录](../evidence/round-08/bot-panels-readonly.json)。首次文件等待超过 12 秒，切回后读取成功；不把首次超时抹去，也不把只读当写入通过 |
| 文件所属 BOT | 从贴身助理资料的工作空间进入文件页，URL profile=assistant，界面明确“文件所属 BOT · 贴身助理” | [文件 owner](../evidence/round-08/files-owner.json)、[文件页](../evidence/round-08/files-wide.png) |
| 定时任务运行记录 | 打开已有脚本任务的运行记录及输出详情；保留 automation 路由，显示只读，无聊天输入框 | [只读详情](../evidence/round-08/cron-readonly.json)。未启用、执行或修改用户的真实定时计划 |
| 自定义选择器 | MCP 添加表单中展开“连接方式”，用 ArrowDown/Enter 选择本机命令，焦点回触发器，再取消，不保存 | [键盘记录](../evidence/round-08/select-keyboard.json)、[表单图](../evidence/round-08/bot-mcp-form.png)。可见 select 元素数为 0；群筛选另实测了搜索与点击 |
| 输入辅助 | 输入 `/model ` 即出现原生模型选项，未出现额外 dialog；最后清空草稿，没有发送或切换模型 | [内联补全](../evidence/round-08/composer-inline.json)。发送后的 mutation 是既有自动化/历史验收范围，不因本轮只打开候选而重复宣称实测 |
| 生产预览 | 5181 读取最终 dist 资源，连接同一 Hermes，恢复验收会话与文件 | [生产预览](../evidence/round-08/preview-build-smoke.json)。本机预览不等于正式部署 |

## 布局实测

普通会话的 1280×720、900×700、390×844 记录见[尺寸 JSON](../evidence/round-08/conversation-dimensions.json)。宽屏各栏顶底对齐；窄屏只展示当前工作面板，文件编辑组件保持挂载。1440×900 项目/沉浸图经另一 Agent 只读审阅，未发现输入或保存操作被页面整体滚动藏住。最终补拍[项目 Owner/成员概要](../evidence/round-08/project-final.png)、[390 项目聊天](../evidence/round-08/project-mobile-chat.png)及[项目移动数据](../evidence/round-08/project-mobile.json)：切聊天面板后原文件仍挂载、无页面横溢出、发送入口在视口内。该次截图时项目会话清单仍在读取，不以这张图证明历史列表已完成加载。

初次图片发现两个问题，均修改后重测：手机两层菜单都叫“对话”时难区分，外层改“当前会话”；折叠主导航 BOT 列出现局部横滚，修后 `clientWidth=scrollWidth=44`。最终[390 手机图](../evidence/round-08/conversation-mobile-chat-final.png)、[1280×600 短窗口图](../evidence/round-08/conversation-compact-final.png)和[最终数据](../evidence/round-08/responsive-final.json)证明这两个样本无页面横向溢出，发送按钮处于视口内，切面板后文件草稿一致。

这不是完整移动辅助技术验收；未实际覆盖所有缩放比例、全部触屏点击区域和读屏组合。当前部分小图标触控目标仍可继续优化。看板的横向列滚动属于看板内容区，不将其与页面横向溢出混淆。

## 本轮未扩大的结论

- 官方应用连接在当前原生环境返回不提供，界面有说明；没有执行新的外部 OAuth，也没有更改现有 Notion/MCP 凭据。
- BOT 文件/技能写入、全部 cron CRUD、跨模型费用确认、海量历史的每种网络状态，本轮没有重复全部 LIVE 操作；现有协议和恢复路径仍有自动化覆盖，历史记录保留其时间边界。
- 群未知结果的同请求重试、断线迟到不导航、会话 metadata-only cwd 重连保稿及慢连接恢复，均有独立集成回归；不冒称在真实服务上执行过故障注入。
- BOT 完整创建/分组管理、群解散/成员编辑、项目/看板全量 CRUD、技能安装卸载与独立 Desktop 包仍列在能力缺口，不以布局改造结案这些后续能力。

## 验收数据与交付入口

开发体验入口为 `http://127.0.0.1:5180/`，构建预览为 `http://127.0.0.1:5181/`。两者连接同一本机 Hermes；project member 是按浏览器来源保存的自有关系，两个端口的本地存储不相互共享。

本轮保留一条专用单聊 `local-33d8761a8ee7f495b9f2e22f526100e0b661d3218ab1a9830376206ab4217cff`、一个专用群 `acbe3c6f-2324-426b-a31f-6b68b4fd0fc5`，以及临时文件 `/private/tmp/hermes-lite-round08-qa/体验验收.md`，供用户继续查看。项目中临时添加的成员已移除，未发送布局草稿已清空，文件保护测试草稿已取消。
