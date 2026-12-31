<div align="center">

<img src="./public/favicon.svg" width="72" height="72" alt="DayDayOS Logo" />

# DayDayOS

### The AI workspace you stay with, day by day.

**把 AI 助手、日常对话、项目管理与 Notion 般顺滑的文件编辑体验，收拢进你每天都会打开的工作台。**

<p>
  <a href="https://github.com/sobadgirl/DayDayOS/stargazers"><img src="https://img.shields.io/github/stars/sobadgirl/DayDayOS?style=flat&logo=github" alt="GitHub stars" /></a>
  <a href="https://github.com/NousResearch/hermes-agent"><img src="https://img.shields.io/badge/built%20for-Hermes%20Agent-6f42c1" alt="Built for Hermes Agent" /></a>
  <a href="https://daydayos.ai"><img src="https://img.shields.io/badge/website-daydayos.ai-ea580c" alt="Website" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-PolyForm%20Noncommercial-blue" alt="License: PolyForm Noncommercial 1.0.0" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D22.12-339933?logo=node.js&logoColor=white" alt="Node >= 22.12" />
</p>

<p><strong>简体中文</strong> · <a href="./README.en.md">English</a> · <a href="https://daydayos.ai">官网</a></p>

<p><sub>喜欢这个方向的话，欢迎点亮右上角 ⭐ <strong>Star</strong> 关注后续更新 · <a href="#核心功能亮点">查看截图</a> · <a href="#安装与启动">安装与启动</a> · <a href="#交流与反馈">交流群</a></sub></p>

</div>

---

## DayDayOS 是什么？

**DayDayOS** 是为 **[Hermes Agent](https://github.com/NousResearch/hermes-agent)**（Nous Research 开源的 AI Agent）打造的日常工作客户端，通过 DayDayOS 插件连接本机或远程 Hermes。装好后双击桌面图标即可打开。管理员已提供网页访问时，也可以用浏览器进入工作台。

- **更低门槛，开箱即用**：挑选 BOT、调整人设与记忆、启停技能、设置定时任务与外部连接全部可视化点选完成；首页选好目录即可一句话开始工作。
- **为每天的连续工作而打磨**：把项目文件、团队成员与上下文对话放在一起，常用项目固定在左侧「快速访问」，随时回到昨天的讨论接着干，不再跨窗口来回翻找和复制粘贴。
- **Notion 般顺滑的文件编辑体验**：直接按排版效果写作和修改本地文档，支持 `/` 插块、`@` 引用、标准 Markdown 链接/图片、行内表格与自动写盘，同时内置多视图数据库和白板、图表、PDF 等多种文件预览。

---

## 核心功能亮点

### 1. 首页启动台：一句话把任务交给对的 BOT
- **明确对象与工作目录**：选定 BOT 后，一键切换 **BOT 默认目录 / 项目目录 / 自定义目录**，发送前清楚看到当前执行位置。
- **常用入口随手可达**：内置快捷任务建议、最近项目与最近会话入口；原生看板中有受阻（Blocked）任务时自动在首页提醒。
- **全能输入区**：支持 `/` 唤起原生命令与技能、随时切换模型与思考深度、`@` 引用工作区文件与目录，以及查看当前会话上下文用量分类明细。

<p align="center">
  <img src="assets/screenshots/02-home-launcher.jpg" alt="DayDayOS 首页启动台" width="100%" />
  <br />
  <sub>▲ 首页启动台：选择 BOT 与工作目录直接开启任务，受阻任务自动提醒，常用项目与最近会话一键直达</sub>
</p>

---

### 2. BOT 花名册与全屏管理工作台
- **标签筛选与能力速览**：通过自定义标签快速筛选不同分工的 BOT，每张卡片直接展示真实技能数、会话数、项目数、定时任务（运行中/总数）与连接状态。
- **轻量名片 → 全屏工作台**：点击卡片先查看职责、模型与规模名片，一键“开始聊天”或进入全屏工作台：
  - **人设与记忆**：分栏管理 `SOUL.md`、核心记忆（`MEMORY.md` / `USER.md`）与按日期归档的日记。
  - **技能与文件**：卡片网格浏览已安装技能，支持启停、保护及查看 `README` / `SKILL.md` / 技能真实目录文件。
  - **工作空间与项目**：修改默认工作目录，查看该 BOT 拥有和参与的所有项目。
  - **定时任务与统一连接**：创建、启停、立即触发定时任务并只读回看运行记录；在同一面板管理 MCP 服务与官方连接器市场。

<p align="center">
  <img src="assets/screenshots/03-bot-directory.jpg" alt="DayDayOS BOT 花名册与标签筛选" width="100%" />
  <br />
  <sub>▲ BOT 花名册：支持自定义标签筛选、搜索，卡片总览职责与技能/会话/项目/定时/连接规模，点击直接对话或进入详情</sub>
</p>

---

### 3. 单聊、原生群聊与「快速访问」
- **按时间顺序集中管理全部对话**：对话清单自动按**今天、昨天、本周**及日期分组，支持单聊/群聊切换、按 BOT 筛选、搜索、归档与 AI 重新生成标题。
- **单聊与群聊协作清晰**：支持单聊流式回复、思考过程与工具调用折叠、审批/澄清交互面板、右侧产物与工作区文件栏，以及 Hermes 原生 Bot Group 多 BOT 群聊（与官方客户端双向同步）。
- **找回上下文不费劲**：左侧**快速访问**按已置顶会话与已固定的项目分组，一键回到未完成的讨论；带引用发送的历史消息也会将原问题与发送时材料清晰分层。

<p align="center">
  <img src="assets/screenshots/05-chat-workspace.jpg" alt="DayDayOS 对话界面与产物侧栏" width="100%" />
  <br />
  <sub>▲ 对话工作区：按时间线集中管理全部单聊与群聊，右侧直达本次对话产物与工作区文件，支持一键切入沉浸工作</sub>
</p>

---

### 4. 项目工作区 & 沉浸式三栏协作
- **项目主页与成员分配**：集中呈现项目简介、负责人与参与成员配置（可按项目编排协同 BOT）、会话/文件/任务完成读数、分段进度条与受阻提醒；支持将常用项目固定到左侧快速访问。
- **沉浸式三栏工作区**：左侧目录树 + 中间阅读/实时编辑 + 右侧对话并行展开，栏宽可自由拖动；看到某份文档可以直接点 **加入对话**，自动把文件引用追加到右侧草稿中继续讨论。
- **全高响应自适应**：针对笔记本屏幕与窄窗口优化，宽屏三栏并列，窄屏切换目录 / 文件 / 聊天而不丢失编辑草稿或阅读位置。

<p align="center">
  <img src="assets/screenshots/06-projects-directory.jpg" alt="DayDayOS 项目管理清单" width="100%" />
  <br />
  <sub>▲ 项目清单：集中管理所有项目、负责人与目录，一键固定到左侧「快速访问」</sub>
</p>

<p align="center">
  <img src="assets/screenshots/06-project-overview.jpg" alt="DayDayOS 项目主页与成员分配" width="100%" />
  <br />
  <sub>▲ 项目主页与成员分配：直观查看成员分工、对话与 Tokens 用量，一键「继续上次对话」或进入沉浸工作</sub>
</p>

<p align="center">
  <img src="assets/screenshots/01-hero-immersive.png" alt="DayDayOS 沉浸式三栏工作模式：左侧目录树、中间所见即所得实时文档编辑与批注、右侧 BOT 对话协作" width="100%" />
  <br />
  <sub>▲ 沉浸式工作模式：屏蔽多余界面杂音，专注内容创作 —— 左目录树 · 中 Notion 般所见即所得编辑与批注 · 右侧 AI 协作对话</sub>
</p>

---

### 5. 像 Notion 一样写改本地文件，同时支持多视图与多格式预览
- **Notion 般顺滑的 Markdown 编辑体验**：
  - 隐藏 `#` / `**` 等语法标记，直接按排版效果写作；支持选中浮动工具条、`/` 斜杠命令插块、`@` 引用文件，以及**移动/重命名时自动更新标准 Markdown 链接与图片路径**。
  - 支持 YAML 属性卡片、行内直接编辑表格（支持拖动调整行列、框选复制）、可点击的待办复选框、标准 Markdown 图片与 `![名称](路径.dbase)` 数据库嵌入，以及文内批注（**明确不支持 Obsidian `[[...]]` / `![[...]]` 语法**）。
  - **真实写盘与外部修改合并**：停止输入自动保存，并与后台 Agent 修改文件自动三方合并，冲突处以行内对比逐块处理。
- **文档编号与同名子文件夹（新增；已在隔离测试项目里验收过主要路径，你的真实项目首次打开时会被补编号）**：每篇 Markdown 在后台会被补上一个看不见的 `_id`，让引用在文档改名、移动后仍能找回；文档与它的同名文件夹（放子文档、附件）成对，应用内移动/改名时一起走，在 Finder 里复制出重复编号时会提醒并协助处理。全部是项目目录里的明文文件，AI 可以直接读写，也可以用命令行 `python3 -m doc_store`（见[工具指南](../tools/guides/development-and-contracts.md#文档存储命令行)）查找、移动、复制。文件树里可以调整顺序、把子文档收在文档下、整体复制和移入回收站，编辑器里的“引用”按钮显示反向链接。注意它会在你的项目里给 `.md` 写入 `_id`、生成隐藏的 `.index.jsonl`，详见[使用说明](docs/USER-GUIDE.md)。
- **把本地笔记变成多视图数据库（`.dbase`）**：
  - 数据以纯文本 Markdown + frontmatter 保存在本地项目目录，支持 **表格（含子项与汇总）、看板、画廊、列表、日历、甘特时间线（含依赖顺延与避开周末）、图表** 7 种视图。
  - 看板拖卡片、日历与甘特图改排期都会直接写回对应笔记的 frontmatter。
- **丰富的多格式预览与编辑**：
  - 可编辑：CSV / TSV 表格、`.canvas` 白板、`.excalidraw` 手绘板、`.mmd` Mermaid（左源码右实时图）、JSON 树形编辑、HTML / SVG。
  - 可预览：图片、PDF、音视频流式播放、Word（`.docx`）、Excel（`.xlsx`）、压缩包（`.zip`）目录。
  - Web 和 Desktop 支持[预览和放映 PowerPoint 幻灯片](docs/USER-GUIDE.md#查看-powerpoint-幻灯片)（`.ppt`、`.pptx`）。只有 Desktop 连接本机 Hermes，且能核对本机 `.pptx` 原文件并安全写回时，才可编辑并保存到原路径。100 MiB 以内直接打开，超过 100 MiB 至 500 MiB 需先确认内存占用。

<p align="center">
  <img src="assets/screenshots/08-rich-file-viewers.jpg" alt="丰富的文件类型支持：Canvas 白板、Excalidraw、Mermaid、CSV、PDF 与 Office 预览" width="100%" />
  <br />
  <sub>▲ 丰富的文件类型支持：同一目录树直接打开并编辑 Markdown、Canvas 白板、Excalidraw 手绘、Mermaid、表格与文档预览</sub>
</p>

---



## 安装与启动

拿到完整桌面安装包后，直接安装并打开 **DayDayOS**，点 **立即安装**。新电脑会使用随包提供的 Hermes，无需先安装命令行工具。已有工作台会保留原设置。连接在线 AI 服务时仍需要网络和相应账号或密钥。

### 用 DayDayOS Doctor 从零安装

只有 `daydayos-doctor.zip` 也可以开始。解压后，把完整的 [daydayos-doctor](skills/daydayos-doctor/SKILL.md) 文件夹交给能操作这台电脑的 AI 助手。如果已有源码，直接让它读取 `skills/daydayos-doctor/SKILL.md`。

> 我什么都没装。请帮我装好 DayDayOS 桌面版，带我开始第一段对话。

Doctor 会按操作系统补齐依赖，安装并验收 Hermes Agent。原生 Windows 还要确认在重新打开的 PowerShell 里直接运行 `hermes` 能调用 Agent。通过后才安装 DayDayOS 插件，验证插件已加载后再按需编译。登录和授权由你在本机完成。见[新手指南](docs/USER-GUIDE.md#先让-doctor-帮你)。

### 装好后怎样打开

双击 **DayDayOS**。首次打开先点 **立即安装**，再按八步提示操作。安装期间可点 **停止安装**。应用会检查并连接本机 Hermes。已有 AI 服务时，会选中默认助手当前使用的服务。在底部确认服务和模型，点 **下一步** 沿用，也可以切换或添加服务。首次接入时，按提示选择服务、登录或填写密钥并确认模型。在示例对话中点 **发送**。收到助手回复后自动保存设置并进入工作台。以后双击直接进入工作台。已有工作台地址可点 **连接远程工作台**。见[首次使用说明](docs/USER-GUIDE.md#第一次在这台电脑上使用)。

管理员已提供网页时可以直接打开。若本机工作台要求用桌面版，按页面提示打开 DayDayOS。无需另找 Hermes 登录页。

### 手动安装

以下供安装人员使用。先核对[装机标准与连接决策](docs/proposals/daydayos-connection.md)。已有可用插件时，`hermes daydayos` 可按需编译并打开桌面版。`hermes daydayos webapp` 只打开网页，无法给私有服务的普通浏览器发放桌面窗口授权。

1. **准备环境。** 在后端机器上准备 [Hermes Agent](https://hermesagent.com/docs/getting-started/installation)，按需用 `hermes model` 配置模型。先运行 `hermes doctor`，解决运行时、必需包和配置错误并复验。组装插件或编译桌面需要 Node.js ≥ 22.12 和 npm。只用浏览器访问现有服务的电脑无需构建工具。
2. **取得源码。** 没有源码时运行 `git clone https://github.com/sobadgirl/DayDayOS.git`，然后进入含 `package.json` 的 DayDayOS 目录。全新目录用 `npm ci` 安装依赖。
3. **安装后端插件。** 核对正在使用的 `HERMES_HOME`。在确定可以更新时运行 `npm run plugin -- --install`。已有主插件会移到本机 `backups/daydayos-plugin-*/original`，更新保留自定义技能。其他助手的插件不改动，`~/.agents/skills` 里只添加缺少的技能。首次启用时执行 `hermes plugins enable daydayos`。详见[插件与桌面](skills/daydayos-doctor/references/daydayos.md)。
4. **连接并检查。** 用 `hermes webapp --status` 查看运行地址。尚未开启时可用 `hermes config set webapp.enabled true`。服务未运行时在本机用 `hermes webapp` 启动，已有服务需加载改动时，在允许中断的时间执行 `hermes gateway restart`。从桌面图标打开，确认左下角显示「工作台已连接」且能看到自己的 BOT。另需验收网页时，访问管理员提供的地址或[本机默认页面](http://127.0.0.1:9120/dashboard-plugins/daydayos/app/index.html)。

### 从源码编译桌面端

在目标系统准备 Git、Node.js 和 npm、Python 3.12 以上版本。根目录执行 `npm run desktop -- --build-only` 可生成本机目录包，去掉 `--build-only` 会同时打开应用。首次构建需联网，后续自动检查并复用固定版本的 Hermes。制作安装包用根目录的 `npm run dist:mac`、`npm run dist:win` 或 `npm run dist:linux`。输出在 `desktop/release/`。已有插件的 `hermes daydayos --build-only` 只构建配合原有后台使用的桌面客户端。详见[本地构建与 CI](docs/desktop-runtime.md)和[当前验证结果](docs/qa/desktop-runtime-20261230.md)。

---

## 交流与反馈

欢迎微信扫码交流、加入 **DayDayOS 用户交流群**，添加时请备注：`DayDayOS`。

<p align="center">
  <img src="assets/contact/wechat_qrcode.jpg" alt="DayDayOS 微信交流二维码，添加请备注 DayDayOS" width="240" />
  <br />
  <sub>▲ 微信扫码交流，加入交流群，请备注：<strong>DayDayOS</strong></sub>
</p>

---

## 许可证

DayDayOS 采用 [PolyForm Noncommercial 1.0.0](./LICENSE) 许可证：**个人使用、学习、研究和非营利用途免费**，可以修改和分享，但**不允许用于商业目的**。如需商用授权，请通过上方交流方式联系作者。

`vendor/hermes-shared/` 与 `src/vendor/hermes-desktop/` 是从 [Hermes Agent](https://github.com/NousResearch/hermes-agent) 复制的官方代码，仍按其自带的 MIT 许可证（Copyright (c) 2025 Nous Research）提供，不受上述限制。
