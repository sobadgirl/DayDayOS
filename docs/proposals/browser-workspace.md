---
_id: 01MAY10PPAM66ZEV
---
# 可视浏览器工作区

> 状态：**用户确认纳入 DayDayOS P2 产品路线；待实施，未接线与验收。**
> 登记：2026-12-28。来源：Hermes 1.x 升级调研后的浏览器能力讨论，用户回复“纳入吧”。
> 关联：[Hermes 1.x 升级评估](hermes-1x-capability-audit-20261228.md) · [产品背景](../PRODUCT.md)

## 1. 产品意图

在沉浸工作区增加与文档、数据库等并列的 Browser 工作标签页。用户与 BOT 共享可见网页，用户可以观察、接手并继续工作，BOT 也能在授权范围内操作同一个网页。不将浏览器做成新的独立业务数据库，不替换项目协作、文档编辑和 .dbase。

例：内容研究 BOT 在浏览器里阅读公开小红书笔记并提取信息；用户核对原文，BOT 将结果写入真实项目文档（写入需遵守现有权限和冲突保护）；另一个 BOT 可在不同会话工作。

## 2. 两层能力分开

| 层级 | 目的 | 原生接入方向 |
| --- | --- | --- |
| 可视 Desktop 浏览器（本次 P2） | 人与 BOT 协同，用户看到实际网页、操作、状态与审批 | 复用 Hermes Desktop 会话绑定的 preview / drive_preview 等正式契约，核对宿主 server request、路由、权限与生命周期；不是网页 iframe |
| 后端独立浏览器（进阶） | 批量抓取、后台例行任务及支持的本地/远端浏览器自动化 | Hermes 原生 browser_exec / CDP；保留现有 backend 与 provider 配置，不把它冒充为当前可视页 |

原生参考：[v1.0 登录支持](https://github.com/NousResearch/hermes-agent/pull/150283)、[v1.1 会话专属页面](https://github.com/NousResearch/hermes-agent/pull/175325)、[v1.1.1 浏览器与 Profile 选择](https://github.com/NousResearch/hermes-agent/releases/tag/v1.1.1)、[v1.1.2 browser runtime](https://github.com/NousResearch/hermes-agent/blob/v1.1.2/tools/AGENTS.md)。

## 3. 拆分实施（待办）

- [ ] **P2-A 契约验证**：固定上游版本，在隔离环境核对官方 Desktop preview / drive_preview 协议和权限，确认 DayDayOS Electron 宿主可以合法复用，不修改 Hermes 上游；记录 Web 能力探测及不支持的降级路径。
- [ ] **P2-B 单会话工作标签**：Browser 与文档/数据库标签并列；打开、地址导航、回退/前进、刷新、关闭，用户读写网页及 BOT 在同页的读、点、输入、滚动能力；操作状态、出错、超时、停止清楚；明确归属当前 machine/backend/profile/session，切页保住工作状态。
- [ ] **P2-C 工作区整合**：从聊天指令打开可视页、回到原项目与会话、来源引用与产物真实写入；先在一条真实、匿名化工作流上走通，不假造抓取或会话状态。
- [ ] **后续（进阶，未承诺开发时间）**：登录及账号许可、每会话页面并行与后台控制、浏览器/Profile 选择、跨机/远端宿主、必要的原生审批与密码库接口；不得默认复制用户 Cookie、凭据或挂起其他会话的页面。

## 4. 权限、边界及验收

- 原生 preview 绑定会话；页面归属和 Cookie/账号隔离是不同问题，后者单独核验。拒绝跨会话误操控、未经授权的登录/支付/发帖/表单提交；密码、验证码、Cookie 不进入聊天、日志、项目文件或 DayDayOS 业务库。
- 用户接手/权限撤回/Stop/关闭页签后，后到交互不得误执行；不支持宿主后端时提供明确提示或安全降级。不将现有 HTML 沙箱改为有同源权限的站点容器。
- 必需验收：用户与 BOT 操作同页、前后台切换、聊天身份切换、失去权限、断网、关闭和取消、跨站导航、外部链接、文件下载、无浏览器宿主时降级。后台、登录、跨机未实际验收前不宣称已支持。
- 遵循根 AGENTS：不触碰任何 Hermes 源码；官方公开协议优先，插件机制仅用于合法扩展。每阶段记录 STATIC / CONTRACT / AUTO / LIVE / BROWSER 等证据，不以效果图或单个测试冒充全功能。

本次只登记规划，暂无应用代码与工具改动，不执行升级、浏览器控制或全量测试。
