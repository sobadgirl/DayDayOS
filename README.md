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

<p><sub>喜欢这个方向的话，欢迎点亮右上角 ⭐ <strong>Star</strong> 关注后续更新 · <a href="#核心功能亮点">查看截图</a> · <a href="#安装与启动">4 步安装</a> · <a href="#交流与反馈">交流群</a></sub></p>

</div>

---

## DayDayOS 是什么？

**DayDayOS** 是为 **[Hermes Agent](https://github.com/NousResearch/hermes-agent)**（Nous Research 开源的 AI Agent）打造的日常工作客户端（以 Hermes 插件形式安装，打开浏览器即可使用），直连本机或远程 Hermes 后端。它的核心不是堆叠功能，而是**大幅降低 Hermes 的上手门槛，并专门针对每天高频使用场景做了大量体验优化**——不用反复折腾终端命令或手改配置文件，打开就能顺手用起来：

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
  - 可预览：图片、PDF、音视频流式播放、Word（`.docx`）、Excel（`.xlsx`）、PPT 大纲（`.pptx`）、压缩包（`.zip`）目录。

<p align="center">
  <img src="assets/screenshots/08-rich-file-viewers.jpg" alt="丰富的文件类型支持：Canvas 白板、Excalidraw、Mermaid、CSV、PDF 与 Office 预览" width="100%" />
  <br />
  <sub>▲ 丰富的文件类型支持：同一目录树直接打开并编辑 Markdown、Canvas 白板、Excalidraw 手绘、Mermaid、表格与文档预览</sub>
</p>

---



## 安装与启动

本项目基于 **Hermes Agent**，请先安装并配置好 Hermes Agent。

### 前置环境

- **Node.js `>= 22.12.0`**（用于本地组装并安装插件）
- **配置 Hermes Web 访问账户名和密码**（`~/.hermes/.env`）：
  ```bash
  HERMES_DASHBOARD_BASIC_AUTH_USERNAME=your_username
  HERMES_DASHBOARD_BASIC_AUTH_PASSWORD=your_password
  ```
- **开启 Hermes Web 访问**（默认地址 `http://127.0.0.1:9120`）：
  ```bash
  hermes config set webapp.enabled true
  ```

### 安装步骤

#### 1. 克隆仓库
```bash
git clone https://github.com/sobadgirl/DayDayOS.git
cd DayDayOS
```

#### 2. 运行命令
```bash
npm install
npm run plugin -- --install
hermes plugins enable daydayos
```

#### 3. 重启 gateway
```bash
hermes gateway restart
```

#### 4. 打开浏览器
运行以下命令自动打开浏览器，或直接访问 `http://127.0.0.1:9120/dashboard-plugins/daydayos/app/index.html`：
```bash
hermes daydayos webapp
```
使用上面配置好的 Hermes 账号密码登录，即可开始使用。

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
