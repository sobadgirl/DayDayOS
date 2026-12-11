#!/usr/bin/env python3
"""DayDayOS 官网生成脚本。

用法：
    python3 src/build.py            # 生成正式站点到 dist/
    python3 src/build.py --preview  # 生成预览版到 preview/（链接带 index.html，方便离线打开）

只依赖 Python 3 标准库。文案都在本文件的 T 字典里，中文在 T["zh"]，英文在 T["en"]。
生成结果是纯静态文件，可以放到任何静态托管上。
"""
import html
import json
import shutil
import sys
from pathlib import Path

SITE = "https://daydayos.ai"
GITHUB = "https://github.com/sobadgirl/DayDayOS"
GUIDE = GITHUB + "/blob/main/docs/USER-GUIDE.md"
ROOT = Path(__file__).resolve().parent.parent
PREVIEW = "--preview" in sys.argv
OUT = ROOT / ("preview" if PREVIEW else "dist")

# 页面：key -> 相对站点根目录的路径（中文在根目录，英文在 en/ 下）
PAGES = {"home": "", "features": "features/", "download": "download/", "welcome": "welcome/"}

BOTS_A = {
    "zh": [["贴身助理", "日程与提醒"], ["内容运营专员", "选题与排期"], ["内容研究专员", "资料搜集"], ["Dev. 设计师", "交互与视觉"], ["Dev. 全栈工程师", "从架构到上线"], ["Dev. 产品经理", "需求与验收"], ["饮食监督员", "三餐与周报"], ["周报小助手", "汇总进展"], ["会议纪要官", "要点与待办"], ["数据分析师", "报表解读"]],
    "en": [["Personal Assistant", "Schedule and reminders"], ["Content Ops", "Topics and calendar"], ["Content Researcher", "Sources and notes"], ["Dev. Designer", "UX and visuals"], ["Dev. Full-stack", "Architecture to launch"], ["Dev. Product Manager", "Specs and sign-off"], ["Diet Coach", "Meals and weekly recap"], ["Weekly Reporter", "Progress roundup"], ["Meeting Scribe", "Notes and to-dos"], ["Data Analyst", "Reports explained"]],
}
BOTS_B = {
    "zh": [["法务顾问", "合同审阅"], ["财务记账员", "票据与对账"], ["招聘助理", "简历与面试"], ["小红书运营", "笔记与配图"], ["英语陪练", "口语与写作"], ["旅行规划师", "行程与预算"], ["代码审查员", "代码评审"], ["投资研究员", "行业研究"], ["健身教练", "训练计划"], ["客服专员", "自动答疑"]],
    "en": [["Legal Advisor", "Contract review"], ["Bookkeeper", "Receipts and reconciling"], ["Recruiting Assistant", "Resumes and interviews"], ["Social Media Writer", "Posts and visuals"], ["English Coach", "Speaking and writing"], ["Trip Planner", "Itinerary and budget"], ["Code Reviewer", "Pull request reviews"], ["Investment Researcher", "Industry research"], ["Fitness Coach", "Training plans"], ["Support Agent", "Answers FAQs"]],
}

T = {
    "zh": {
        "lang": "zh-CN", "og_locale": "zh_CN", "other": "en", "other_label": "English",
        "nav": ["概览", "功能", "下载", "常见问题"], "nav_cta": "开始使用", "nav_aria": "主导航",
        "tagline": "你每天都会打开的 AI 工作台。",
        "meta": {
            "home": ("DayDayOS · 你每天都会打开的 AI 工作台", "DayDayOS 把 AI 助手、日常对话、项目管理与 Notion 般顺滑的文件编辑体验，收拢进你每天都会打开的工作台。为 Hermes Agent 打造，打开就能用，免费使用。"),
            "features": ("功能 · DayDayOS：BOT、对话、项目与文件", "首页启动台、BOT 花名册、单聊群聊与快速访问、沉浸式三栏项目工作区、像 Notion 一样写改本地文件。"),
            "download": ("下载 DayDayOS · 网页版与桌面版", "免费使用 DayDayOS 网页版，几分钟完成安装。macOS 与 Windows 桌面版即将发布。"),
            "welcome": ("欢迎来到 DayDayOS", "三步，开始你的第一天。"),
            "404": ("页面不存在 · DayDayOS", "这一页不见了。"),
        },
        "hero_h1": "你每天都会打开的<br>AI 工作台。",
        "hero_sub": "把 AI 助手、日常对话、项目管理与 Notion 般顺滑的文件编辑体验，收拢进你每天都会打开的工作台。",
        "cta_start": "免费开始使用", "cta_features": "了解功能",
        "hero_alt": "DayDayOS 首页启动台：选择 BOT 与工作目录，一句话开始任务",
        "statement": "<b>DayDayOS 是为 Hermes Agent 打造的日常工作客户端。</b>它不堆功能，而是把上手门槛降到最低，并为每天都要用的场景反复打磨。<b>不用折腾终端命令，也不用手改配置文件，打开就能顺手用起来。</b>",
        "three_h": "为每天的工作而生。",
        "three": [
            ("更低门槛，开箱即用", "挑选 BOT、调整人设与记忆、启停技能、设置定时任务与外部连接，全部可视化点选完成。首页选好目录，一句话就能开始工作。"),
            ("为每天的连续工作而打磨", "项目文件、团队成员和上下文对话放在一起。常用项目固定在左侧快速访问，随时回到昨天的讨论接着干。"),
            ("Notion 般顺滑的文件编辑", "直接按排版效果写作和修改本地文档，/ 插块、@ 引用、行内表格、双链与自动保存，还内置多视图数据库和多种文件预览。"),
        ],
        "bots_eyebrow": "BOT", "bots_h": "一支随叫随到的 AI 团队。", "bots_sub": "写方案、做设计、管日程、盯饮食。每件事，都有一个懂它的 BOT。", "bots_more": "了解 BOT",
        "duo_h": "对话和项目，各就各位。",
        "duo": [
            ("对话", "所有对话，井井有条。", "单聊和群聊按今天、昨天、本周自动分好。把几个 BOT 拉进一个群一起讨论，产出的文件就在右手边。", "chat.webp", "对话工作区：按时间分组的对话清单和右侧产物栏"),
            ("项目", "一个项目，一个主页。", "谁在负责、进度如何、哪里卡住，一眼看清。点一下，就回到上次的对话。", "project.webp", "项目主页：成员分工、进度和继续上次对话"),
        ],
        "imm_eyebrow": "沉浸式工作", "imm_h": "目录、文档、对话，<br>一屏摊开。", "imm_sub": "左边是目录，中间写文档，右边和 BOT 商量。看到哪份文件值得聊，点“加入对话”就行。", "imm_alt": "沉浸式三栏：目录树、实时编辑文档和 BOT 对话",
        "files_eyebrow": "文件", "files_h": "打开什么，都像样。",
        "tiles": [
            ("白板与图表，边写边看。", "Canvas 白板、Excalidraw 手绘、Mermaid 流程图，在同一棵目录树里直接打开编辑。"),
            ("所见即所得。", "隐藏符号，按排版效果写；表格直接在格子里改。"),
            ("笔记变数据库。", "表格、看板、日历、甘特图等 7 种视图，拖一下就改好排期。"),
            ("点开就能看。", "PDF、Word、Excel、PPT、图片、音视频。"),
            ("链接不会断。", "文件移动或改名，所有引用和双链自动更新。"),
            ("停笔就保存。", "BOT 同时改了文件，也会自动合并。"),
        ],
        "chips1": ["/ 插入", "@ 引用", "[[双链]]"], "files_alt": "在 DayDayOS 中打开 Canvas 白板文件",
        "dl_h": "今天就开始。", "dl_sub": "免费使用。选择适合你的方式。", "dl_aria": "选择版本",
        "tab_web": "网页版", "tab_desk": "桌面版",
        "web_p": "在浏览器里打开就能用。", "web_steps": "查看安装步骤",
        "mac_p": "Apple 芯片与 Intel 芯片", "win_p": "Windows 10 与 Windows 11", "soon": "即将发布",
        "dl_fine": "桌面版正在打磨中，发布后会第一时间在这里更新。",
        "faq_h": "常见问题",
        "faq": [
            ("DayDayOS 要钱吗？", "免费使用。"),
            ("需要懂技术吗？", "日常使用不需要，BOT、技能和定时任务都能点选设置。第一次安装需要照着步骤操作几分钟，桌面版发布后会更简单。"),
            ("我的文件和对话存在哪里？", "文件就在你自己电脑的文件夹里。对话保存在你连接的 Hermes 上，DayDayOS 不会另外再存一份。"),
            ("DayDayOS 和 Hermes Agent 是什么关系？", "DayDayOS 是为开源的 Hermes Agent 打造的日常工作界面，不用敲命令就能用上它的 BOT、对话和文件能力，和 Hermes 官方客户端的数据互通。"),
            ("支持哪些系统？", "网页版在 Mac、Windows 和 Linux 上的主流浏览器里都能用。桌面版即将支持 macOS 和 Windows。"),
        ],
        "foot": {"product": "产品", "help": "帮助", "community": "社区", "steps": "安装步骤", "guide": "使用说明", "wechat": "微信交流群", "qr": "扫码加群，备注 DayDayOS", "qr_alt": "DayDayOS 微信交流群二维码"},
        "feat_h1": "DayDayOS 能为你做什么。", "feat_sub": "五个板块，覆盖你一天的工作。",
        "mods": [
            ("首页启动台", "一句话把任务交给对的 BOT。", ["选好 BOT 和工作文件夹再发送，清楚知道它在哪里干活。", "快捷任务、最近项目和最近对话，一键直达。", "有任务卡住时，首页第一时间提醒你。"], "home.webp", "首页启动台"),
            ("BOT 花名册与全屏管理工作台", "每个 BOT，都有自己的样子。", ["按标签筛选，卡片上就能看到技能、对话、项目和定时任务数量。", "人设、记忆和日记分开管理，随时调整。", "技能开关、定时任务和外部连接，都在同一个面板里。"], "bots.webp", "BOT 花名册与标签筛选"),
            ("单聊、群聊与「快速访问」", "所有对话，井井有条。", ["按今天、昨天、本周自动分组，可以搜索、归档，一键重新生成标题。", "多个 BOT 一起群聊，和 Hermes 官方客户端双向同步。", "快速访问：置顶的对话和常用项目，一点就回去。"], "chat.webp", "对话工作区"),
            ("项目工作区与沉浸式三栏协作", "项目里的一切，都在手边。", ["项目主页：成员分工、进度和受阻提醒。", "沉浸式三栏：目录、编辑和对话并排，栏宽随意拖。", "小屏幕上自动切换视图，不丢草稿，也不丢阅读位置。"], "immersive.webp", "沉浸式三栏工作模式"),
            ("像 Notion 一样写改本地文件", "同时支持多视图与多格式预览。", ["所见即所得的 Markdown，/ 插入内容，@ 引用文件，表格直接编辑。", "多视图数据库：表格、看板、画廊、列表、日历、甘特图、图表 7 种视图。", "停笔自动保存；BOT 同时改了文件，也会自动合并。"], "files.webp", "丰富的文件类型支持"),
        ],
        "feat_cta_h": "准备好了吗？",
        "inst_h": "几分钟装好网页版。", "inst_sub": "照着四步做就行。桌面版发布后，下载即用。",
        "inst": [
            ("准备好 Hermes Agent", "先安装并配置好 Hermes Agent，电脑上需要 Node.js 22.12 或更新版本。然后在 ~/.hermes/.env 里设置登录账号和密码，并开启网页访问：", "HERMES_DASHBOARD_BASIC_AUTH_USERNAME=your_username\nHERMES_DASHBOARD_BASIC_AUTH_PASSWORD=your_password\n\nhermes config set webapp.enabled true"),
            ("安装 DayDayOS", "下载 DayDayOS 并安装到 Hermes：", "git clone https://github.com/sobadgirl/DayDayOS.git\ncd DayDayOS\nnpm install\nnpm run plugin -- --install\nhermes plugins enable daydayos"),
            ("重启服务", "让 Hermes 加载 DayDayOS：", "hermes gateway restart"),
            ("打开浏览器，登录使用", "运行下面的命令会自动打开浏览器，用第 1 步设置的账号密码登录即可。", "hermes daydayos webapp"),
        ],
        "copy": "复制", "copied": "已复制", "copy_fail": "请手动复制",
        "w_h1": "欢迎来到 DayDayOS。", "w_sub": "三步，开始你的第一天。",
        "w_steps": [("选一个 BOT", "在首页挑一个 BOT，再选好要工作的文件夹。"), ("说第一句话", "告诉它今天要做什么，比如“帮我整理这周的会议纪要”。"), ("固定常用项目", "把常做的项目固定到左侧，明天打开就能接着干。")],
        "w_guide": "查看使用说明", "w_qr": "加入微信交流群<br>扫码请备注 DayDayOS",
        "nf_h": "这一页不见了。", "nf_link": "回到首页",
        "gh_aria": "在 GitHub 上查看 DayDayOS", "gh_star": "在 GitHub 上 Star", "gh_star_p": "喜欢 DayDayOS？在 GitHub 上点个 Star，第一时间收到更新。", "gh_stars": "Star 数",
    },
    "en": {
        "lang": "en", "og_locale": "en_US", "other": "zh", "other_label": "中文",
        "nav": ["Overview", "Features", "Download", "FAQ"], "nav_cta": "Get started", "nav_aria": "Main",
        "tagline": "The AI workspace you stay with, day by day.",
        "meta": {
            "home": ("DayDayOS · The AI workspace you stay with, day by day", "DayDayOS gathers AI assistants, everyday chats, project management and Notion-smooth file editing into the workspace you open every day. Built for Hermes Agent. Free to use."),
            "features": ("Features · DayDayOS: BOTs, chats, projects and files", "A home launcher, a BOT roster, chats with quick access, a three-column project focus mode and Notion-style editing for local files."),
            "download": ("Get DayDayOS · Web and desktop", "Use DayDayOS on the web for free, set up in minutes. Desktop apps for macOS and Windows are coming soon."),
            "welcome": ("Welcome to DayDayOS", "Three steps to your first day."),
            "404": ("Page not found · DayDayOS", "This page wandered off."),
        },
        "hero_h1": "The AI workspace<br>you stay with, day by day.",
        "hero_sub": "AI assistants, everyday chats, project management and Notion-smooth file editing, gathered into the workspace you open every day.",
        "cta_start": "Get started free", "cta_features": "Explore features",
        "hero_alt": "DayDayOS home launcher: pick a BOT and a folder, then start with one sentence",
        "statement": "<b>DayDayOS is an everyday workspace built for Hermes Agent.</b> Instead of piling on features, it lowers the barrier to getting started and polishes the things you do every day. <b>No terminal commands, no hand-edited config files. Just open it and get to work.</b>",
        "three_h": "Built for every day.",
        "three": [
            ("Easy to start, ready out of the box", "Choose BOTs, tune personas and memory, switch skills, set schedules and connections, all by pointing and clicking. Pick a folder on the home screen and start with one sentence."),
            ("Polished for work that carries on", "Project files, team members and conversations live together. Pin your projects to quick access and pick up yesterday’s discussion any time."),
            ("Notion-smooth file editing", "Write and edit local documents in their finished look, with / blocks, @ mentions, inline tables, backlinks and auto-save, plus databases and rich previews."),
        ],
        "bots_eyebrow": "BOTs", "bots_h": "An AI team, always on call.", "bots_sub": "Drafting, designing, planning your day, even watching what you eat. There’s a BOT for every job.", "bots_more": "Meet the BOTs",
        "duo_h": "Chats and projects, in their place.",
        "duo": [
            ("Chats", "Every conversation, in order.", "One-on-one and group chats, sorted into today, yesterday and this week. Bring several BOTs into one group, with their work right beside the chat.", "chat.webp", "Chat workspace with conversations grouped by time and a side panel of outputs"),
            ("Projects", "One home for every project.", "See who’s on it, how it’s going and what’s stuck. One click takes you back to the last conversation.", "project.webp", "Project home with members, progress and a button to continue the last chat"),
        ],
        "imm_eyebrow": "Focus mode", "imm_h": "Files, writing and chat.<br>One screen.", "imm_sub": "Folders on the left, your document in the middle, your BOT on the right. Found a file worth discussing? Add it to the chat in one click.", "imm_alt": "Three-column focus mode: folder tree, live document editor and BOT chat",
        "files_eyebrow": "Files", "files_h": "Open anything. It just looks right.",
        "tiles": [
            ("Canvases and diagrams, live.", "Canvas boards, Excalidraw sketches and Mermaid charts open and edit right in your folder tree."),
            ("What you see is what you write.", "Markdown without the symbols. Edit tables right in the cells."),
            ("Notes become databases.", "Seven views including table, board, calendar and timeline. Drag to reschedule."),
            ("Preview everything.", "PDF, Word, Excel, PowerPoint, images, audio and video."),
            ("Links that keep up.", "Move or rename a file and every link to it updates itself."),
            ("Saves when you pause.", "If a BOT edits the same file, changes merge automatically."),
        ],
        "chips1": ["/ insert", "@ mention", "[[links]]"], "files_alt": "A Canvas board opened in DayDayOS",
        "dl_h": "Start today.", "dl_sub": "Free to use. Choose how you want to run it.", "dl_aria": "Choose a version",
        "tab_web": "Web", "tab_desk": "Desktop",
        "web_p": "Runs right in your browser.", "web_steps": "See setup steps",
        "mac_p": "Apple silicon and Intel", "win_p": "Windows 10 and 11", "soon": "Coming soon",
        "dl_fine": "The desktop app is on its way. It will appear here the moment it’s ready.",
        "faq_h": "FAQ",
        "faq": [
            ("Is DayDayOS free?", "Yes, it’s free to use."),
            ("Do I need to be technical?", "Not for everyday use. BOTs, skills and schedules are all point and click. First-time setup takes a few minutes of following steps, and the desktop app will make it simpler."),
            ("Where are my files and chats stored?", "Your files stay in folders on your own computer. Chats are kept by the Hermes you connect to; DayDayOS doesn’t keep a second copy."),
            ("How does DayDayOS relate to Hermes Agent?", "DayDayOS is an everyday workspace built for the open-source Hermes Agent. You get its BOTs, chats and files without the command line, and your data stays in sync with the official Hermes apps."),
            ("Which systems are supported?", "The web version works in modern browsers on Mac, Windows and Linux. The desktop app is coming to macOS and Windows."),
        ],
        "foot": {"product": "Product", "help": "Help", "community": "Community", "steps": "Setup guide", "guide": "User guide", "wechat": "WeChat group", "qr": "Scan to join, mention “DayDayOS”", "qr_alt": "QR code for the DayDayOS WeChat group"},
        "feat_h1": "What DayDayOS can do for you.", "feat_sub": "Five spaces that cover your whole workday.",
        "mods": [
            ("Home launcher", "One sentence hands the task to the right BOT.", ["Choose a BOT and a folder before you send, so you always know where the work happens.", "Quick tasks, recent projects and recent chats, one click away.", "If a task gets stuck, the home screen tells you first."], "home.webp", "Home launcher"),
            ("BOT roster and full workspace", "Every BOT has its own character.", ["Filter by tag and see skills, chats, projects and schedules at a glance.", "Manage persona, memory and journal separately, and tune them any time.", "Skills, schedules and connections, all in one panel."], "bots.webp", "BOT roster with tag filters"),
            ("Chats, group chats and quick access", "All your chats in one place.", ["Sorted by today, yesterday and this week. Search, archive or regenerate a title in one click.", "Group chats with several BOTs, synced both ways with the official Hermes apps.", "Quick access: pinned chats and favourite projects, one click away."], "chat.webp", "Chat workspace"),
            ("Project workspaces and focus mode", "Everything in your project, within reach.", ["A home page for each project: who does what, progress and blockers.", "Three-column focus mode: folders, editor and chat side by side, resizable.", "On smaller screens views switch automatically, without losing drafts or your place."], "immersive.webp", "Three-column focus mode"),
            ("Edit local files like Notion", "With multiple views and rich previews.", ["WYSIWYG Markdown with / commands, @ mentions and in-cell table editing.", "Seven database views: table, board, gallery, list, calendar, timeline and chart.", "Saves when you pause, and merges automatically when a BOT edits the same file."], "files.webp", "Rich file type support"),
        ],
        "feat_cta_h": "Ready?",
        "inst_h": "Set up the web version in minutes.", "inst_sub": "Just follow four steps. Once the desktop app is out, it’s a simple download.",
        "inst": [
            ("Get Hermes Agent ready", "Install and set up Hermes Agent first. You’ll need Node.js 22.12 or newer. Then set a username and password in ~/.hermes/.env and turn on web access:", "HERMES_DASHBOARD_BASIC_AUTH_USERNAME=your_username\nHERMES_DASHBOARD_BASIC_AUTH_PASSWORD=your_password\n\nhermes config set webapp.enabled true"),
            ("Install DayDayOS", "Download DayDayOS and add it to Hermes:", "git clone https://github.com/sobadgirl/DayDayOS.git\ncd DayDayOS\nnpm install\nnpm run plugin -- --install\nhermes plugins enable daydayos"),
            ("Restart the service", "Let Hermes load DayDayOS:", "hermes gateway restart"),
            ("Open your browser and sign in", "This command opens your browser. Sign in with the username and password from step 1.", "hermes daydayos webapp"),
        ],
        "copy": "Copy", "copied": "Copied", "copy_fail": "Copy manually",
        "w_h1": "Welcome to DayDayOS.", "w_sub": "Three steps to your first day.",
        "w_steps": [("Pick a BOT", "On the home screen, choose a BOT and the folder to work in."), ("Say hello", "Tell it what you need today, like “Tidy up this week’s meeting notes.”"), ("Pin your projects", "Pin the ones you use most, so tomorrow you can pick up right away.")],
        "w_guide": "Read the user guide", "w_qr": "Join our WeChat group<br>Mention “DayDayOS” when you scan",
        "nf_h": "This page wandered off.", "nf_link": "Back to home",
        "gh_aria": "View DayDayOS on GitHub", "gh_star": "Star on GitHub", "gh_star_p": "Like DayDayOS? Star it on GitHub to follow along.", "gh_stars": "stars",
    },
}

e = html.escape


def page_path(lang, key):
    """相对站点根目录的路径，如 'en/features/'。"""
    if key == "404":
        return "404.html"
    return ("en/" if lang == "en" else "") + PAGES[key]


def depth(lang, key):
    return page_path(lang, key).count("/")


def link(from_lang, from_key, to_lang, to_key, anchor=""):
    """从一个页面链接到另一个页面。预览版用相对路径 + index.html，正式版用干净的目录地址。"""
    target = page_path(to_lang, to_key)
    if from_key == "404" and not PREVIEW:
        return "/" + target + anchor
    href = "../" * depth(from_lang, from_key) + target
    if PREVIEW and (target == "" or target.endswith("/")):
        href += "index.html"
    return (href or "./") + anchor


def asset(lang, key, p):
    if key == "404" and not PREVIEW:
        return "/assets/" + p
    return "../" * depth(lang, key) + "assets/" + p


ICONS = {
    "arrow": '<path d="M5 12h14M12 5l7 7-7 7"/>',
    "clock": '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
    "doc": '<path d="M5 4h10l4 4v12H5z"/><path d="M9 12h6M9 16h4"/>',
}
GLOBE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/></svg>'
APPLE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.4 12.6c0-2.3 1.9-3.4 2-3.5-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.2-2.8.8-3.5.8-.7 0-1.8-.8-3-.8-1.5 0-3 .9-3.8 2.3-1.6 2.8-.4 7 1.2 9.3.8 1.1 1.7 2.4 2.9 2.3 1.2 0 1.6-.7 3-.7s1.8.7 3 .7c1.3 0 2.1-1.1 2.8-2.3.9-1.3 1.3-2.6 1.3-2.6s-2.5-1-2.5-3.7zM14.1 5.8c.6-.8 1.1-1.9 1-3-.9 0-2.1.6-2.7 1.4-.6.7-1.1 1.8-1 2.9 1 .1 2.1-.5 2.7-1.3z"/></svg>'
GH = '<svg class="gh-i" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"/></svg>'
STAR = '<svg class="gh-s" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 .25a.75.75 0 0 1 .673.418l1.882 3.815 4.21.612a.75.75 0 0 1 .416 1.279l-3.046 2.97.719 4.192a.751.751 0 0 1-1.088.791L8 12.347l-3.766 1.98a.75.75 0 0 1-1.088-.79l.72-4.194L.818 6.374a.75.75 0 0 1 .416-1.28l4.21-.611L7.327.668A.75.75 0 0 1 8 .25Z"/></svg>'


def stars(lang):
    """Star 数占位：由 site.js 从 GitHub API 取数后填入，取不到时保持隐藏，只剩图标。"""
    return f'<span class="gh-n" data-stars hidden>{STAR}<span></span><span class="vh"> {T[lang]["gh_stars"]}</span></span>'


WIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 5.5 10.4 4.5v7H3zM11.4 4.3 21 3v8.5h-9.6zM3 12.5h7.4v7L3 18.5zM11.4 12.5H21V21l-9.6-1.3z"/></svg>'


def head(lang, key, extra=""):
    t = T[lang]
    title, desc = t["meta"][key]
    alt_tags = ""
    if key in PAGES:
        for l in ("zh", "en"):
            alt_tags += f'<link rel="alternate" hreflang="{T[l]["lang"]}" href="{SITE}/{page_path(l, key)}">\n'
        alt_tags += f'<link rel="alternate" hreflang="x-default" href="{SITE}/{page_path("zh", key)}">\n'
    canonical = f'<link rel="canonical" href="{SITE}/{page_path(lang, key)}">\n' if key in PAGES else ""
    robots = '<meta name="robots" content="noindex">\n' if key in ("welcome", "404") else ""
    # 只在预览版加：Claude 预览页需要的检索说明，正式站点不带
    search_meta = '<meta name="claude:search" content="DayDayOS 官网预览：苹果官网式版式的中英双语产品网站，含首页、功能页、下载与安装步骤页、安装后欢迎页和 404，品牌橙点缀，展示真实应用截图和滚动的 BOT 头像墙。也可称为产品主页、landing page。">\n' if PREVIEW else ""
    ld = ""
    if key == "home":
        ld = '<script type="application/ld+json">' + json.dumps({
            "@context": "https://schema.org", "@type": "SoftwareApplication", "name": "DayDayOS",
            "applicationCategory": "ProductivityApplication", "operatingSystem": "Web, macOS, Windows",
            "url": SITE + "/" + page_path(lang, "home"), "description": desc,
            "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD"},
        }, ensure_ascii=False) + "</script>\n"
        ld += '<script type="application/ld+json">' + json.dumps({
            "@context": "https://schema.org", "@type": "FAQPage",
            "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in t["faq"]],
        }, ensure_ascii=False) + "</script>\n"
    return f"""<!DOCTYPE html>
<html lang="{t['lang']}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>document.documentElement.classList.add("js")</script>
<title>{e(title)}</title>
<meta name="description" content="{e(desc)}">
{robots}{search_meta}{canonical}{alt_tags}<meta name="theme-color" content="#ffffff">
<link rel="icon" href="{asset(lang, key, 'img/logo.svg')}" type="image/svg+xml">
<meta property="og:type" content="website">
<meta property="og:site_name" content="DayDayOS">
<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(desc)}">
<meta property="og:url" content="{SITE}/{page_path(lang, key) if key in PAGES else ''}">
<meta property="og:image" content="{SITE}/assets/img/og-image.png">
<meta property="og:locale" content="{t['og_locale']}">
<meta name="twitter:card" content="summary_large_image">
{ld}<link rel="stylesheet" href="{asset(lang, key, 'css/site.css')}">
{extra}</head>
"""


def nav(lang, key):
    t = T[lang]
    L = lambda k, a="": link(lang, key, lang, k, a)
    n = t["nav"]
    return f"""<header class="nav">
  <a class="brand" href="{L('home')}"><img src="{asset(lang, key, 'img/logo.svg')}" alt="" width="26" height="26">DayDayOS</a>
  <nav class="links" aria-label="{t['nav_aria']}"><a href="{L('home')}">{n[0]}</a><a href="{L('features')}">{n[1]}</a><a href="{L('download')}">{n[2]}</a><a href="{L('home', '#faq')}">{n[3]}</a></nav>
  <div class="nav-r"><a class="gh" href="{GITHUB}" aria-label="{t['gh_aria']}" title="GitHub">{GH}{stars(lang)}</a><a class="lang" href="{link(lang, key, t['other'], key if key in PAGES else 'home')}" hreflang="{T[t['other']]['lang']}">{t['other_label']}</a><a class="btn pri sm" href="{L('download')}">{t['nav_cta']}</a></div>
</header>
"""


def footer(lang, key):
    t, f = T[lang], T[lang]["foot"]
    L = lambda k, a="": link(lang, key, lang, k, a)
    return f"""<footer class="foot">
  <div class="wrap">
    <div class="cols">
      <div><a class="brand" href="{L('home')}"><img src="{asset(lang, key, 'img/logo.svg')}" alt="" width="26" height="26">DayDayOS</a><p>{t['tagline']}</p></div>
      <div><h4>{f['product']}</h4><ul><li><a href="{L('features')}">{t['nav'][1]}</a></li><li><a href="{L('download')}">{t['nav'][2]}</a></li></ul></div>
      <div><h4>{f['help']}</h4><ul><li><a href="{L('download', '#setup')}">{f['steps']}</a></li><li><a href="{GUIDE}">{f['guide']}</a></li><li><a href="{L('home', '#faq')}">{t['nav'][3]}</a></li></ul></div>
      <div><h4>{f['community']}</h4><ul><li><a class="gh-f" href="{GITHUB}">{GH}GitHub</a></li><li><a href="#wechat">{f['wechat']}</a></li></ul></div>
      <div class="qr" id="wechat"><img src="{asset(lang, key, 'img/wechat.webp')}" alt="{f['qr_alt']}" width="96" height="105" loading="lazy"><p>{f['qr']}</p></div>
    </div>
    <div class="bottom"><span>© 2026 DayDayOS · daydayos.ai</span><span class="bottom-r"><a class="gh-f" href="{GITHUB}" aria-label="{t['gh_aria']}">{GH}sobadgirl/DayDayOS</a><a href="{link(lang, key, t['other'], key if key in PAGES else 'home')}">{t['other_label']}</a></span></div>
  </div>
</footer>
<script src="{asset(lang, key, 'js/site.js')}" defer></script>
</body>
</html>
"""


def frame(src, alt, extra_cls="", hero=False, lazy=True):
    idattr = ' id="heroShot"' if hero else ""
    lz = ' loading="lazy"' if lazy else ""
    return f'<div class="frame{extra_cls}"{idattr}><div class="bar"><i></i><i></i><i></i></div><img src="{src}" alt="{e(alt)}" width="2400" height="1200"{lz}></div>'


def download_block(lang, key, with_h=True):
    t = T[lang]
    a = lambda p: asset(lang, key, p)
    steps_href = "#setup" if key == "download" else link(lang, key, lang, "download", "#setup")
    start_href = "#setup" if key == "download" else link(lang, key, lang, "download", "#setup")
    return f"""<section class="band alt" id="get">
    <div class="wrap">
      <div class="txt rise"><{'h1' if not with_h else 'h2'}>{t['dl_h']}</{'h1' if not with_h else 'h2'}><p class="sub">{t['dl_sub']}</p></div>
      <div class="seg" role="tablist" aria-label="{t['dl_aria']}"><button class="tab" role="tab" id="tabWeb" aria-selected="true" aria-controls="pWeb">{t['tab_web']}</button><button class="tab" role="tab" id="tabDesk" aria-selected="false" aria-controls="pDesk">{t['tab_desk']}</button></div>
      <div class="pane panes one" id="pWeb" role="tabpanel" aria-labelledby="tabWeb"><div class="opt">{GLOBE}<h3>{t['tab_web']}</h3><p>{t['web_p']}</p><a class="btn pri" href="{start_href}">{t['cta_start']}</a><p class="more"><a href="{steps_href}">{t['web_steps']}</a></p></div></div>
      <div class="pane panes" id="pDesk" role="tabpanel" aria-labelledby="tabDesk" hidden>
        <div class="opt">{APPLE}<h3>macOS</h3><p>{t['mac_p']}</p><span class="btn soon">{t['soon']}</span></div>
        <div class="opt">{WIN}<h3>Windows</h3><p>{t['win_p']}</p><span class="btn soon">{t['soon']}</span></div>
      </div>
      <p class="fine">{t['dl_fine']}</p>
      <div class="star-cta rise"><p>{t['gh_star_p']}</p><a class="btn ghost" href="{GITHUB}">{GH}{t['gh_star']}{stars(lang)}</a></div>
    </div>
  </section>
"""


def home(lang):
    t, k = T[lang], "home"
    a = lambda p: asset(lang, k, p)
    three = "".join(f'<div class="rise"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">{ICONS[ic]}</svg><h3>{h}</h3><p>{p}</p></div>' for (h, p), ic in zip(t["three"], ["arrow", "clock", "doc"]))
    duo = "".join(f'<figure class="rise"><span class="eyebrow">{ey}</span><h3>{h}</h3><p>{p}</p>{frame(a("img/" + img), alt)}</figure>' for ey, h, p, img, alt in t["duo"])
    tl = t["tiles"]
    chips1 = "".join(f"<span>{e(c)}</span>" for c in t["chips1"])
    chips2 = "".join(f"<span>{c}</span>" for c in ["PDF", "DOCX", "XLSX", "PPTX", "MP4"])
    faq = "".join(f"<details><summary>{q}</summary><p>{ans}</p></details>" for q, ans in t["faq"])
    bots_a = e(json.dumps(BOTS_A[lang], ensure_ascii=False))
    bots_b = e(json.dumps(BOTS_B[lang], ensure_ascii=False))
    return head(lang, k) + "<body>\n" + nav(lang, k) + f"""<main>
  <section class="band" style="padding-bottom:0;overflow:hidden">
    <div class="wrap">
      <div class="txt rise in">
        <span class="eyebrow">DayDayOS</span>
        <h1>{t['hero_h1']}</h1>
        <p class="sub">{t['hero_sub']}</p>
        <div class="cta"><a class="btn pri" href="{link(lang, k, lang, 'download', '#setup')}">{t['cta_start']}</a><p class="more"><a href="{link(lang, k, lang, 'features')}">{t['cta_features']}</a></p></div>
      </div>
      {frame(a('img/home.webp'), t['hero_alt'], ' hero-shot', hero=True, lazy=False)}
    </div>
  </section>

  <section class="band">
    <div class="wrap"><p class="statement rise">{t['statement']}</p></div>
  </section>

  <section class="band alt">
    <div class="wrap">
      <h2 class="rise">{t['three_h']}</h2>
      <div class="three">{three}</div>
    </div>
  </section>

  <section class="band">
    <div class="wrap txt rise">
      <span class="eyebrow">{t['bots_eyebrow']}</span>
      <h2>{t['bots_h']}</h2>
      <p class="sub">{t['bots_sub']}</p>
      <p class="more"><a href="{link(lang, k, lang, 'features', '#m2')}">{t['bots_more']}</a></p>
    </div>
    <div class="marquee" style="--dur:90s" data-bots="{bots_a}"><div class="track"></div></div>
    <div class="marquee rev" style="--dur:100s" data-bots="{bots_b}"><div class="track"></div></div>
  </section>

  <section class="band alt">
    <div class="wrap">
      <h2 class="rise">{t['duo_h']}</h2>
      <div class="duo">{duo}</div>
    </div>
  </section>

  <section class="band dark">
    <div class="wrap">
      <div class="txt rise"><span class="eyebrow">{t['imm_eyebrow']}</span><h2>{t['imm_h']}</h2><p class="sub">{t['imm_sub']}</p></div>
      <div class="rise" style="margin-top:64px">{frame(a('img/immersive.webp'), t['imm_alt'])}</div>
    </div>
  </section>

  <section class="band">
    <div class="wrap">
      <div class="txt rise"><span class="eyebrow">{t['files_eyebrow']}</span><h2>{t['files_h']}</h2></div>
      <div class="bento">
        <div class="tile big rise"><h3>{tl[0][0]}</h3><p>{tl[0][1]}</p>{frame(a('img/files.webp'), t['files_alt'])}</div>
        <div class="tile rise"><h3>{tl[1][0]}</h3><p>{tl[1][1]}</p><div class="chips">{chips1}</div></div>
        <div class="tile rise"><h3>{tl[2][0]}</h3><p>{tl[2][1]}</p><div class="views" aria-hidden="true"><i></i><i></i><i></i><i></i></div></div>
        <div class="tile rise"><h3>{tl[3][0]}</h3><p>{tl[3][1]}</p><div class="chips">{chips2}</div></div>
        <div class="tile rise"><h3>{tl[4][0]}</h3><p>{tl[4][1]}</p></div>
        <div class="tile rise"><h3>{tl[5][0]}</h3><p>{tl[5][1]}</p></div>
      </div>
    </div>
  </section>

  {download_block(lang, k)}
  <section class="band" id="faq">
    <div class="wrap">
      <h2 class="rise">{t['faq_h']}</h2>
      <div class="faq">{faq}</div>
    </div>
  </section>
</main>
""" + footer(lang, k)


def features(lang):
    t, k = T[lang], "features"
    a = lambda p: asset(lang, k, p)
    mods = ""
    for i, (name, h, pts, img, alt) in enumerate(t["mods"]):
        li = "".join(f"<li>{p}</li>" for p in pts)
        bg = " alt" if i % 2 == 0 else ""
        flip = " flip" if i % 2 else ""
        mods += f"""<section class="band{bg}" id="m{i + 1}">
    <div class="wrap mod{flip}">
      <div class="mod-txt rise"><span class="eyebrow">{name}</span><h2>{h}</h2><ul>{li}</ul></div>
      <div class="rise">{frame(a('img/' + img), alt)}</div>
    </div>
  </section>
"""
    return head(lang, k) + "<body>\n" + nav(lang, k) + f"""<main>
  <section class="band" style="padding-bottom:clamp(48px,6vw,80px)">
    <div class="wrap txt rise in"><span class="eyebrow">{t['nav'][1]}</span><h1>{t['feat_h1']}</h1><p class="sub">{t['feat_sub']}</p></div>
  </section>
  {mods}
  <section class="band">
    <div class="wrap txt rise"><h2>{t['feat_cta_h']}</h2><div class="cta"><a class="btn pri" href="{link(lang, k, lang, 'download', '#setup')}">{t['cta_start']}</a></div></div>
  </section>
</main>
""" + footer(lang, k)


def download(lang):
    t, k = T[lang], "download"
    steps = "".join(
        f'<li class="rise"><h3>{h}</h3><p>{p}</p><div class="code"><pre><code>{e(c)}</code></pre><button class="copy" type="button" data-label="{t["copy"]}" data-done="{t["copied"]}" data-fail="{t["copy_fail"]}">{t["copy"]}</button></div></li>'
        for h, p, c in t["inst"])
    return head(lang, k) + "<body>\n" + nav(lang, k) + "<main>\n  " + download_block(lang, k, with_h=False) + f"""
  <section class="band" id="setup">
    <div class="wrap">
      <div class="txt rise"><h2>{t['inst_h']}</h2><p class="sub">{t['inst_sub']}</p></div>
      <ol class="steps">{steps}</ol>
    </div>
  </section>
</main>
""" + footer(lang, k)


def welcome(lang):
    t, k = T[lang], "welcome"
    steps = "".join(f"<li><b>{i + 1}</b><h2>{h}</h2><p>{p}</p></li>" for i, (h, p) in enumerate(t["w_steps"]))
    return head(lang, k) + f"""<body>
<main class="welcome">
  <div>
    <img class="logo" src="{asset(lang, k, 'img/logo.svg')}" alt="DayDayOS" width="72" height="72">
    <h1>{t['w_h1']}</h1>
    <p class="sub">{t['w_sub']}</p>
    <ol class="wsteps">{steps}</ol>
    <div class="wfoot">
      <span class="wlinks"><a href="{GUIDE}">{t['w_guide']}</a><a href="{GITHUB}">{t['gh_star']}</a></span>
      <div class="wqr"><img src="{asset(lang, k, 'img/wechat.webp')}" alt="{t['foot']['qr_alt']}" width="64" height="70"><span>{t['w_qr']}</span></div>
    </div>
  </div>
</main>
</body>
</html>
"""


def notfound():
    lang, k = "zh", "404"
    t, en = T["zh"], T["en"]
    return head(lang, k) + "<body>\n" + nav(lang, k) + f"""<main class="center-page">
  <div class="txt" style="text-align:center">
    <h1>{t['nf_h']}</h1>
    <p class="sub">{en['nf_h']}</p>
    <p class="more"><a href="{link(lang, k, 'zh', 'home')}">{t['nf_link']}</a><a href="{link(lang, k, 'en', 'home')}" hreflang="en">{en['nf_link']}</a></p>
  </div>
</main>
""" + footer(lang, k)


def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    shutil.copytree(ROOT / "src" / "static", OUT)
    builders = {"home": home, "features": features, "download": download, "welcome": welcome}
    for lang in ("zh", "en"):
        for key, fn in builders.items():
            p = OUT / page_path(lang, key) / "index.html"
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(fn(lang), encoding="utf-8")
    (OUT / "404.html").write_text(notfound(), encoding="utf-8")
    urls = ""
    for key in ("home", "features", "download"):
        for lang in ("zh", "en"):
            alts = "".join(f'<xhtml:link rel="alternate" hreflang="{T[l]["lang"]}" href="{SITE}/{page_path(l, key)}"/>' for l in ("zh", "en"))
            urls += f"  <url><loc>{SITE}/{page_path(lang, key)}</loc>{alts}</url>\n"
    (OUT / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' + urls + "</urlset>\n", encoding="utf-8")
    (OUT / "robots.txt").write_text(f"User-agent: *\nAllow: /\nDisallow: /welcome/\nDisallow: /en/welcome/\n\nSitemap: {SITE}/sitemap.xml\n", encoding="utf-8")
    print("built", OUT)


if __name__ == "__main__":
    main()
