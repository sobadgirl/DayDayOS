---
_id: 01MA13XNZ0CCT4EA
---
# 2026-11-18 首页与输入体验打磨

本轮以“发给谁、在哪里工作、这次按键会做什么”为用户任务。产品、视觉/体验与质量三个独立 Agent 从当前源码和已有证据核对；这是专家走查，不是已完成真人用户研究。

当前代码、定向测试、全量自动测试、构建及受影响的浏览器旅程已完成。此轮建立可靠的工作上下文与输入行为基础，后续产品优先级仍须从用户目标、内容组织、任务连续性和视觉体验共同判断，不能只按缺陷数量清零推进。

## 范围与验收

| 关联功能 / 场景 | 改善目标 | 可观察结果 |
| --- | --- | --- |
| HOME-01/02 · H01/H02 | 首页明确工作上下文 | BOT 默认目录、项目、自定义目录三者互斥；发送前摘要与实际 create 参数一致；切换 BOT 不沿用另一 BOT 默认目录 |
| HOME-02 · H01/H02 | 项目和目录不矛盾 | 选择项目后目录由项目主目录决定；切回默认或自定义不携带旧项目；无可用目录的项目明确提示，不能伪称成功绑定 |
| HOME-01/03 · H01/H02 | 快捷建议不覆盖正在写的任务 | 已有文字时保留内容，不悄悄整段替换；选择建议只填草稿，首次明确发送才创建原生 session |
| CHAT-11/13/14 · C01/C03/C04 | 建议状态不意外发送 | 命令/技能/文件建议正在加载、为空或失败时，Enter 不把不完整输入发出；Escape 可退出建议，再明确发送 |
| CHAT-14、UX-03 · C04/X02 | 键盘返回符合预期 | Shift+Tab 不选候选、不改文本，保留向前移动焦点的浏览器行为；IME 与 Shift+Enter 保持既有语义 |

## 基线：先记录实际问题

2026-11-18 本机执行：

```bash
npm test -- --reporter=default --reporter=json --outputFile=docs/qa/evidence/product-polish-20261118/baseline-vitest.json
```

结果：**68 文件，833 测试；824 通过、9 失败**，耗时 77.89 秒。证据：[JSON](../evidence/product-polish-20261118/baseline-vitest.json)、[完整日志](../evidence/product-polish-20261118/baseline-tests.log)。其中 3 项仍查询旧侧栏 BOT 入口，2 项未找到文件编辑入口，3 项超过 5 秒，1 项命令目录时序断言不符。先定位具体原因；不把超时或查询失败写成已证实的原生数据损坏。

该全量基线发生在本轮改动前，用于比较和定位，不能支持改动后全通过。当前工作区无 `.git`，不提供虚构 commit/PR 版本；最终版本以归档源码摘要和构建证据为准。

随后三个 App 文件定向为 **47/50**，只剩旧侧栏 BOT 按钮查询失败。测试已改用现有“全部 BOT → 指定 BOT 卡片”，取消、草稿、profile 隔离及未写入断言保留；修后 **50/50**。[修前](../evidence/product-polish-20261118/app-before-vitest.json)、[修后](../evidence/product-polish-20261118/app-after-vitest.json)。其余基线失败未在该定向中重现，不据此归因为产品数据丢失。

首次修后全量 **844/846**，保留[首轮 JSON](../evidence/product-polish-20261118/full-first-vitest.json)与[日志](../evidence/product-polish-20261118/full-first-tests.log)。两处测试在弹窗释放背景可访问性、编辑器外部状态订阅就绪前立即查询元素，改成等待实际可访问控件，未修改生产行为或延长超时。最终以 `npm test -- --maxWorkers=4` 限制并发启动压力，**68 文件、846/846 通过、0 失败、0 跳过**；测试总数不等于客户场景覆盖率。

## 分层结果

| 层级 | 状态 | 范围与证据 |
| --- | --- | --- |
| STATIC | PASS（本轮改动范围） | 首页三模式互斥及摘要、快捷追加；共享输入菜单状态和按键分流；当前导航缺口另列 |
| CONTRACT | PASS（静态核对） | [原生默认目录及 create 调用核对](../evidence/product-polish-20261118/home-contract.json)；本轮不新增业务存储、不改 BOT 默认配置、不创建另一套项目归属 |
| AUTO 基线 | FAIL | 824/833，原始失败保留，见上方 |
| AUTO 定向 | PASS | [首页14项](../evidence/product-polish-20261118/home-targeted.log)、[输入及宿主47项](../evidence/product-polish-20261118/composer-targeted.json)、[App旅程50项](../evidence/product-polish-20261118/app-after-vitest.json)，不将这些数字相加冒充全量 |
| AUTO 最终 | PASS | [最终 JSON](../evidence/product-polish-20261118/final-vitest.json)、[最终日志](../evidence/product-polish-20261118/final-tests.log)，68 文件、846 项通过 |
| BUILD | PASS | [构建日志](../evidence/product-polish-20261118/build.log)：`tsc -b && vite build` 通过，bundle 大小提示保留，不等于性能基准通过 |
| 版本一致性 | PASS（当前本机构建） | [核验记录](../evidence/product-polish-20261118/verification.json)及[源码摘要](../evidence/product-polish-20261118/source-manifest.json)：生产源码构建后0变化，preview HTML/JS/CSS 与 dist 逐 SHA 匹配；构建后仅两测试文件调整等待方式，并纳入最终846项 |
| BROWSER | PASS（限定旅程） | 原生后端 `9120` + 生产 preview `5181`；首页模式切换、保稿、空建议 Enter、Shift+Tab 和两尺寸截图，见下方 |
| LIVE 写入 | NOT RUN | 没有发送消息、新建会话或写文件；本轮不新增真实写入闭环声明 |
| AT | NOT RUN | 不宣称完整读屏或辅助技术认证 |

## 浏览器与独立视觉复核

主 Agent 使用 ego-browser 任务空间 10 在 `http://127.0.0.1:5181/#/home` 检查真实原生数据。结束时 `finish keep=[]` 释放任务空间，临时任务文字和自定义路径已清空；没有点击发送、创建会话或保存文件。

Node `22.22.3`、npm `10.9.8`；Hermes 原生契约版本见上述 CONTRACT 证据。生产 preview `5181` 保留供体验，原有 `5180` 服务未改动。本地 preview 不等于正式部署。

- [工作位置记录](../evidence/product-polish-20261118/home-browser-context.json)：选项目后仅出现项目控件，自定义时项目控件隐藏；两模式往返保留原稿与追加建议，摘要相应变化。390 × 844 下无页面横向溢出。
- [输入记录](../evidence/product-polish-20261118/composer-browser.json)：空文件候选时 Enter 保留文字、菜单及 `#/home`；Shift+Tab 保留 `/` 并移动焦点，不插入建议。
- 独立 UX Agent 实际查看[桌面截图](../evidence/product-polish-20261118/home-wide.png)（1920 × 974）和[窄屏截图](../evidence/product-polish-20261118/home-mobile.png)（390 × 844）。当前输入/发送、三个工作位置模式、项目选择及目的地在手机首屏可见；选中态明确，长目录换行；指定画面未见 P0/P1。截图不支持实际写入、真机软键盘或完整 AT 声明。
- 保留两项后续体验问题：窄屏输入框约68px高，多段草稿依赖内部滚动；问候区域约212px，继续已有工作入口在首屏外。后续应考虑输入框有界增高，以及“继续工作”和“开始新工作”的首页优先级，不能只用字号或间距调整替代结构设计。

## 当前仍开放

当前本机原生 `gateway/session_complete_path.py` 在没有 session ID 时返回空候选。首页和新会话不保证仅因选了目录就能获得文件候选；本轮空候选 Enter 保稿覆盖这一交互，不伪造候选。该限制来自源码核对，尚未单独完成该 handler 的 LIVE 验证。

[最近对话独立详情与返回列表](project-navigation.md)尚未完整实现，旧报告缺少专项验收记录；本轮将缺口明确列出，未用删减需求解决不一致。全部外部 OAuth、全设备组合、独立 Desktop 包和正式生产部署继续保持原有边界。

## 下一轮方向

[五层体验工作方案 v1](../../proposals/experience-strategy.md)已经产品、UX 与主 Agent 交叉评审。执行决定采用临时提问与持续工作双路径，下一轮交付“继续这项工作”的完整材料旅程；先兑现全局最近对话独立详情，再连接阅读、引用与结果核验。文件/看板导航降权仅为候选，六入口保持可达。详见方案的执行决定；这是后续方向，不是本轮新增功能通过声明，真人使用假设仍待验证。

## 交付物

- 代码：`src/components/HomeView.tsx`、`home-launcher.css`、共享 `src/features/chat-composer/ChatComposer.tsx` 及对应行为测试；三个既有 App/BOT 测试文件修正当前入口或等待可访问控件，核心断言保留。
- 项目文档：[索引](../../README.md)、[设计](../../DESIGN.md)、[使用说明](../../USER-GUIDE.md)、[功能与测试追踪](../../TRACEABILITY.md)。
- 工具文档：[工具入口](../../../../tools/README.md)及[维护与证据](../../../../tools/guides/maintenance-and-evidence.md)。本轮工具与运行环境由主 Agent 核对。

当前入口的本地 Markdown 目标检查见[链接核验](../evidence/product-polish-20261118/docs-link-check.json)。仅校验文件目标存在，不校验远程链接、锚点、语义一致性或历史所有轮次。
