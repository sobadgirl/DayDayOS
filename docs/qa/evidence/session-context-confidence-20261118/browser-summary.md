---
_id: 01MA13XNK30WG13T
---
# 工作上下文：真实任务验收

2026-11-18，最终源码219文件，14张最终截图。代码与集成检查先行，浏览器只验实际呈现、核对与继续操作；[方法与初始控制失败](browser-method.md)、[独立UX看图](browser-ux-review.md)、[最终版本审计](verification-audit.md)各自保留。

## 已观察到的代表任务

| 任务 | 实际结果 | 证据 |
| --- | --- | --- |
| 冷打开后辨认上下文 | 1280×800及390×844的首次状态为“正在核实工作目录…”，随后真实标题/目录与项目归属依次就绪；轨迹未出现把未知当无目录 | [1280轨迹](cold-1280-probe.json)、[390轨迹](cold-390-probe.json)、[390就绪图](cold-390-ready.png) |
| 核对地点后继续原稿 | 1280展开完整QA消息→打开/收起会话详情，完整cwd可见；前后同一首读段offset30.375、scrollTop224及草稿保持，随后追加“已核实” | [展开前](task-before-details.json)、[核对](task-details.json)、[返回](task-after-details.json)、[核对图](task-1280-details.png)、[后续原稿](rename-cancel-focus.json) |
| 取消标题草稿回到入口 | 修改本地QA标题草稿，接受“放弃修改”后关闭，焦点回同一可见“会话操作”；下一Tab到会话详情，原生标题与原聊天草稿继续显示。未点保存 | [回焦](rename-cancel-focus.json)、[下一Tab](rename-next-tab.json)、[截图](rename-cancel-focus.png) |
| 资料读取失败后恢复 | 精确阻断只读摘要GET，真实runtime路径、清单标题及历史仍可用；1280/1024/390分别可见失败、保留目录与重试。明确重试再次失败后解除阻断，真实读取恢复，原稿保留，继续追加“恢复后继续” | [1280失败](controlled-failure-1280.png)、[1024失败](controlled-failure-1024.png)、[390失败](controlled-failure-390.png)、[完整轨迹](controlled-failure-probe.json)、[恢复](recovery-390.json)、[继续](recovery-continued.json) |
| 指定小屏操作尺寸 | 390宽，新建会话80×40、查看文件60×40、重新生成标题106×40 CSS像素；按钮可见、未裁切 | [实际矩形](touch-targets-390.json)、[详情图](details-390.png) |
| 跨owner项目核对 | 项目owner default/陈斌.mini、聊天assistant/贴身助理分别标明；固定项目目录及工作区项目保留。assistant目录查询未返回项目时，在详情解释，不覆盖已知工作区项目。草稿未发送 | [数据](project-cross-owner-details.json)、[1280图](project-cross-owner-1280.png) |
| 固定文件工作区核对 | 文件owner default、聊天assistant分开；详情展示固定QA目录，不替换为聊天BOT默认目录。收起后原稿保留；1024沉浸实际仍足以并列文件/聊天，未强制单栏 | [核对](files-cross-owner-details.json)、[1280图](files-cross-owner-1280.png)、[1024图](files-cross-owner-1024.png) |

## 空间与辅助操作的实际边界

详情是临时核对面：1280配对文件时消息净高440.1→展开167.2→收起440.1；390恢复后379.1→展开90.2→收起379.1。展开时仍能核对完整路径、保输入，但不能称短窗口同时舒适阅读长消息。1024失败时消息净高191.9，恢复后258.9。高度是对应状态下的几何值，不是效率指标；最终1440未打开文件的高度不能用于对比1280配对文件。

故障提示仍含`Failed to fetch`，中文目录状态与明确重试可辨，但错误解释可继续改善。取消改名仅证明DOM焦点回入口与下一Tab顺序；截图没有证明focus ring。资料重试后原按钮卸载，`failure-retry-still-blocked`及`recovery-390`的焦点为BODY，最终续稿通过显式回输入完成，不宣称自动恢复焦点。完整AT、实体Mac、触控板、系统缩放、软键盘和真人成效未验。

跨owner项目详情已陈述真实归属，但空聊天仍有“发送第一条消息后，对话会归入这个项目”的既有承诺；当前创建只携带聊天profile/cwd，本轮没有发送证明该承诺。该问题作为DF-04保留，X09限定结论不涵盖全部项目首发/返回语义。

## 清理与交接

所有本轮QA聊天草稿已清空；标题改动已取消，没有发送、保存文件或提交改名。原生消息6行ID前后相等，三份QA文件SHA相等，219源码无漂移，详见[交接核对](post-browser-verification.json)与[页面清理](browser-cleanup.json)。临时网络阻断在同调用finally解除，空间15以`finish({keep:[]})`关闭。未启动新服务；现有5180开发、5181本地预览与9120原生服务不代表正式部署。

应用README、18份产品/需求/结果文档与分层工具指南已同步；[本地链接检查](docs-links.json)覆盖当前入口及本轮证据，未发现缺失目标。该检查不验证外部网址和Markdown锚点，不替代实现或行为测试。
