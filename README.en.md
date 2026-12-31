---
_id: 01MAP4ZE11B2T12S
---
<div align="center">

<img src="./public/favicon.svg" width="72" height="72" alt="DayDayOS Logo" />

# DayDayOS

### The AI workspace you stay with, day by day.

**A clean, workspace-first web client for [Hermes Agent](https://github.com/NousResearch/hermes-agent): your bots, chats, projects and files in one place you open every day.**

<p>
  <a href="https://github.com/sobadgirl/DayDayOS/stargazers"><img src="https://img.shields.io/github/stars/sobadgirl/DayDayOS?style=flat&logo=github" alt="GitHub stars" /></a>
  <a href="https://github.com/NousResearch/hermes-agent"><img src="https://img.shields.io/badge/built%20for-Hermes%20Agent-6f42c1" alt="Built for Hermes Agent" /></a>
  <a href="https://daydayos.ai/en/"><img src="https://img.shields.io/badge/website-daydayos.ai-ea580c" alt="Website" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-PolyForm%20Noncommercial-blue" alt="License: PolyForm Noncommercial 1.0.0" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D22.12-339933?logo=node.js&logoColor=white" alt="Node >= 22.12" />
</p>

<p><a href="./README.md">简体中文</a> · <strong>English</strong> · <a href="https://daydayos.ai/en/">Website</a></p>

<p><sub>If you like where this is going, a ⭐ <strong>Star</strong> helps a lot · <a href="#highlights">Screenshots</a> · <a href="#install">Install in 4 steps</a></sub></p>

</div>

> Note: the interface is currently in Simplified Chinese only.

---

## What is DayDayOS?

**DayDayOS** is a desktop and web client for **Hermes Agent**, the open-source agent by Nous Research. The DayDayOS plugin connects the workspace to a local or remote Hermes service. Open the desktop app on your computer, or use the web address provided by your administrator. Hermes manages profiles, sessions, Bot Groups, projects, Kanban, files, skills, cron and MCP.

The goal is not more features. It is to make Hermes much easier to pick up, and pleasant to use every day:

- **Low barrier, works out of the box.** Pick a bot, edit its persona and memory, toggle skills, schedule cron jobs and connect MCP servers by clicking, not by editing config files.
- **Built for continuous daily work.** Project files, team members and conversations sit side by side. Pin the projects you use most and pick up yesterday's discussion where you left off.
- **Notion-like editing of local files.** Write Markdown as it renders, with `/` blocks, `@` mentions, inline tables, wiki links and autosave, plus multi-view databases and previews for whiteboards, diagrams, PDFs and Office files.

---

<a id="highlights"></a>

## Highlights

### 1. Home launcher: hand a task to the right bot in one sentence
- Choose the bot and where it works (bot default folder, project folder or a custom folder) before you send.
- Suggested tasks, recent projects and recent chats; blocked Kanban tasks surface on the home page.
- A composer with `/` for native commands and skills, model and reasoning switches, `@` file references and a context-usage breakdown.

<p align="center"><img src="assets/screenshots/02-home-launcher.jpg" alt="DayDayOS home launcher" width="100%" /></p>

### 2. Bot roster and full-screen bot workspace
- Filter bots by your own tags. Each card shows real counts of skills, sessions, projects, cron jobs and connections.
- Manage `SOUL.md`, core memory (`MEMORY.md` / `USER.md`) and dated journals; browse, enable and protect skills; set the default working folder; run and review cron jobs; manage MCP servers and connectors.

<p align="center"><img src="assets/screenshots/03-bot-directory.jpg" alt="DayDayOS bot roster" width="100%" /></p>

### 3. Direct chats, native group chats and Quick Access
- All conversations grouped by Today, Yesterday, This week and date, with filters by bot, search, archive and AI-generated titles.
- Streaming replies, collapsible reasoning and tool calls, approval and clarification panels, an artifacts and files side panel, and Hermes-native Bot Group chats that stay in sync with the official client.

<p align="center"><img src="assets/screenshots/05-chat-workspace.jpg" alt="DayDayOS chat workspace" width="100%" /></p>

### 4. Projects and the immersive three-pane workspace
- A project home with owner, members, session, file and task counts, progress and blocked alerts.
- File tree, live editor and chat side by side, with resizable panes. Click **Add to chat** on any document to reference it in your draft.
- On narrow screens, switch between tree, file and chat without losing drafts or scroll position.

<p align="center"><img src="assets/screenshots/01-hero-immersive.png" alt="DayDayOS immersive three-pane workspace" width="100%" /></p>

### 5. Edit local files like Notion, with database views and rich previews
- Markdown without visible syntax: floating toolbar, `/` commands, `@` file references, YAML property cards, editable tables, checkboxes, Obsidian `[[wiki links]]` and `![[embeds]]`, inline comments. Links update when files move.
- Real writes to disk with autosave and three-way merge when an agent edits the same file.
- `.base` databases over plain Markdown + frontmatter, with table, board, gallery, list, calendar, Gantt and chart views. Drag-and-drop writes back to frontmatter.
- Edit CSV/TSV, `.canvas`, `.excalidraw`, Mermaid, JSON, HTML and SVG. Preview images, PDF, audio/video, `.docx`, `.xlsx` and `.zip`.
- Preview and present `.ppt` and `.pptx` files with animations on the web and in Desktop. Only Desktop connected to local Hermes can edit a verified, writable local `.pptx`. Save writes to the original file. Files up to 100 MiB open directly. Larger files up to 500 MiB require confirmation because they may use substantial memory.

<p align="center"><img src="assets/screenshots/08-rich-file-viewers.jpg" alt="DayDayOS file viewers" width="100%" /></p>

---

<a id="install"></a>

## Install

To start on a new computer, extract the full `daydayos-doctor` folder and ask an AI assistant with local access to read [SKILL.md](skills/daydayos-doctor/SKILL.md). Try “Please set up DayDayOS Desktop and help me start my first chat.” Doctor prepares the environment, installs and verifies Hermes Agent, then installs the DayDayOS plugin. On native Windows, verification includes running `hermes --version` and `hermes doctor` in a newly opened, regular PowerShell session. It checks that the server has loaded the plugin before building the desktop app. Complete private sign-in steps on your own device.

### After installation

Double-click **DayDayOS**. Choose **立即安装** to start the eight steps. Choose **停止安装** to stop and keep completed work. Pick an AI service, sign in or enter its API key, then confirm a model for the default assistant. After setup saves your progress, choose **开始使用 DayDayOS** to enter the workspace. Subsequent launches open the workspace directly. If you already have a remote address, choose **连接远程工作台**. Browser users keep their existing sign-in flow.

### Manual setup

For installers, `hermes daydayos` builds and opens the desktop app as needed. The `hermes daydayos webapp` command opens the web client. It cannot grant a desktop session to a browser.

1. Install [Hermes Agent](https://hermesagent.com/docs/getting-started/installation) on the backend machine if needed. Use `hermes model` to configure a provider. Run `hermes doctor` and resolve any runtime, required package or configuration errors before proceeding. Building the plugin or desktop client requires Node.js 22.12 or newer and npm.
2. Run `git clone https://github.com/sobadgirl/DayDayOS.git` if you need the source. Enter the DayDayOS directory and run `npm ci` in a fresh checkout.
3. Verify the gateway's `HERMES_HOME`. During a maintenance window, `npm run plugin -- --install` backs up the main plugin under `backups/daydayos-plugin-*/original` and preserves its skills. Other profile plugins and existing `~/.agents/skills` entries are left in place. Enable the plugin with `hermes plugins enable daydayos` on first use.
4. Check `hermes webapp --status`. If web access is off, use `hermes config set webapp.enabled true`. Use `hermes webapp` locally to start a stopped service. When a running gateway needs to reload changes, schedule the interruption before running `hermes gateway restart`. Open DayDayOS from its desktop icon and verify the connection and bot list. Test the [default local page](http://127.0.0.1:9120/dashboard-plugins/daydayos/app/index.html) separately if needed.

### Desktop builds

Use Git, Node.js with npm, and Python 3.12 or newer on the target system. Run `npm run desktop -- --build-only` at the repository root to build the local app, or omit `--build-only` to open it. Run `npm run dist:mac`, `npm run dist:win` or `npm run dist:linux` for an installer in `desktop/release/`. The first build downloads and verifies a pinned Hermes runtime. A clean installation uses the included runtime, while existing workspaces keep their own backend. See [the build guide](docs/desktop-runtime.md).

---

## Feedback

Issues and ideas are welcome in [GitHub Issues](https://github.com/sobadgirl/DayDayOS/issues). Chinese-speaking users can also join the WeChat group (see the [Chinese README](./README.md#交流与反馈)).

---

## License

DayDayOS is licensed under the [PolyForm Noncommercial License 1.0.0](./LICENSE). You may use, modify and share it for personal use, study, research and other noncommercial purposes. Commercial use is not permitted; open an issue to ask about a commercial license.

Code under `vendor/hermes-shared/` and `src/vendor/hermes-desktop/` is copied from [Hermes Agent](https://github.com/NousResearch/hermes-agent) and stays under its own MIT License (Copyright (c) 2025 Nous Research).
