---
_id: 01MA13XNYVTT5SJC
---
# 可信发送时材料：原问题、材料与回复分层

> **2026-12-09 状态说明**：按照根 `AGENTS.md` “禁止改动任何 Hermes 源码”的红线要求，`~/.hermes/hermes-agent` 已还原为纯正官方上游 `v1.0.0`，下方记载的 `native-context-references.patch`（`context_references_v1` 核心补丁）**已随上游升级一并移除且不再重新打补丁**。未修改上游环境下，DayDayOS 会自动安全退回 CW-01A 长消息折叠与全文复制；本页历史数据与实机证据仅对应当时 `2bd378ed1b8d6bf2192cb26e0a55ff3091e6bd19` 补丁版本，插件可行性边界详见 [Hermes v1.0.0 适配说明](../hermes-v1-0-adaptation-20261209.md)。

完成日期：2026-11-20。对应 **FEATURE:CHAT-22 / R-SES-08 / S14**，并处理开放问题 **CW-01B**。本轮按分层证据限定关闭 CW-01B；真实模型成功回答分支因本机默认路由返回 `model_not_found`，单列 **CW-01C** 继续开放。

## 产品判断

这不是把用户消息做得更短，也不是让 Lite 猜测 `Attached Context` 文本。用户回到一段真实讨论时，需要知道三件事：

1. 我原来问的是什么；
2. BOT 当时实际看到了哪些材料、引用是否完整，以及是否有警告；
3. 之后的回复是什么，界面展示的是发送时快照还是磁盘当前版本。

因此核心成败是**可信来源、可核验内容、可历史恢复**。如果删除材料或按相似字符串切开消息，表面上会更简洁，却会让用户失去判断答案依据的能力。

## 五层体验取舍

| 层 | 本轮决定 |
| --- | --- |
| 战略 | 降低“BOT 到底看到了什么”的不确定性，让用户能核验发送时证据后继续工作。 |
| 范围 | 只处理原生可验证的版本化材料结构；旧消息保留完整公开原文和通用长消息阅读，不从文本猜附件。 |
| 结构 | 原问题为主层；“发送时材料 · N 项”为可展开次层；警告、逐引用状态、快照正文和 token 估计放在材料层；回复保持自然时间顺序。 |
| 框架 | 1280 双栏中问题、材料和错误回复同时可辨；有效 1024×640 中回到最新后问题、摘要、回复和输入可同时到达，展开材料时不挤掉收起入口和输入。 |
| 表现 | 使用明确的“问题 / 已附加 / 未展开 / 已拒绝 / 发送时记录”语义，不缩小正文字号；在窄屏样式下阅读控件至少 40px。 |

本机模型失败不影响“用户行在模型执行前已持久化材料来源”这一事实，因此不能把错误回复伪装成成功回答，也不能因为回答失败抹掉来源证据。

## 原生契约与边界

Hermes 原生用户行 `display_metadata.context_references_v1` 保存版本化来源：

```json
{
  "producer": "hermes.context_references",
  "version": 1,
  "messageLength": 408,
  "questionStart": 0,
  "questionEnd": 147,
  "warnings": [],
  "items": [{
    "raw": "@file:...",
    "kind": "file",
    "target": "...",
    "lineStart": null,
    "lineEnd": null,
    "status": "attached",
    "warning": null,
    "contentStart": 294,
    "contentEnd": 408,
    "tokenEstimate": 107
  }],
  "injectedTokens": 107,
  "expanded": true,
  "blocked": false
}
```

区间使用与 JavaScript 字符串一致的 UTF-16 偏移，并指向同一条已授权的公开展示正文。Lite 严格校验生产者、版本、消息长度、问题区间、材料区间、状态和警告；未知版本、越界或损坏结构回退到旧消息全文阅读。`attached` 必须具有正文区间，其他状态不得伪造正文区间。

契约只保存可恢复的引用与区间，不复制整份文件正文，不新增业务数据库，也不改变 session、消息、文件或权限真源。原生没有可信结构的手写标记、群聊、图片、技能与工具输出仍按各自原有语义处理。

## 已实现行为

- Lite 校验原生 envelope 后，将问题、材料摘要、警告、逐引用状态和发送时正文分层呈现。
- 材料默认收起；有警告但没有正文时自动展开，避免隐藏执行问题。
- 复制仍复制完整公开正文；复制失败提供可选原文，恢复后焦点回到复制入口。
- 乐观用户消息按原生 `userRowId` 绑定；历史 reconciliation 不重复插入同一条用户消息。
- 模型错误回复也触发 reconciliation，使已经持久化的来源结构立即替换乐观文本。
- 1280、1024 和窄屏样式不靠缩小字号；窄屏阅读控件保持 40px。
- 旧消息或旧后端没有可靠结构时，继续使用完整公开原文与 CW-01A 的长消息展开/复制，不降级推断。

原生补丁位于 [native-context-references.patch](../evidence/material-provenance-20261118/native-context-references.patch)，基线 HEAD 为 `2bd378ed1b8d6bf2192cb26e0a55ff3091e6bd19`。补丁已应用到本机真实 Hermes 源码，Gateway 已重启加载；当前没有 commit、branch 或 PR 声明。

## 验证结果

| 层级 | 结果 | 证据与范围 |
| --- | --- | --- |
| STATIC | PASS | Lite 投影、类型、消息列表和状态 hook 已接线；原生展开、持久化、REST 投影均有明确字段。 |
| CONTRACT | PASS，限定本机原生版本 | [原生定向测试日志](../evidence/material-provenance-20261118/native-targeted-final.log)：3 文件、44/44 通过；`git diff --check` 通过。 |
| AUTO | PASS | [Lite 全量日志](../evidence/material-provenance-20261118/lite-full-final.log)：86 文件、1147/1147 通过。覆盖 envelope、null、越界、损坏回退、错误终态 reconciliation 和结构化阅读。 |
| BUILD | PASS | [类型检查](../evidence/material-provenance-20261118/lite-typecheck-final.log)与[生产构建](../evidence/material-provenance-20261118/lite-build-final.log)通过；保留大于 500kB 的 bundle 优化提示。 |
| LIVE persistence | PASS，限定用户行与错误终态 | 专用会话用户行 `22837` 的 `messageLength=408`、`questionEnd=147`、材料正文区间 `294..408`、`status=attached` 已由原生 REST 读取；刷新后 Lite 恢复同一结构。[清理前证据](../evidence/material-provenance-20261118/native-user-row-before-cleanup.json) |
| LIVE model answer | **FAIL / 未完成** | 助手行 `22838` 为 failed turn；错误表层为 provider `custom` / `codex/gpt-6.1-sol` / `model_not_found`、`retryable=false`。没有重发模型请求。 |
| BROWSER | PASS，限定 1280 与 1024 | [1280 摘要](../evidence/material-provenance-20261118/browser-1280-summary.png)、[1280 展开](../evidence/material-provenance-20261118/browser-1280-materials-expanded.png)、[1024 最新态](../evidence/material-provenance-20261118/browser-1024-latest.png)、[1024 展开](../evidence/material-provenance-20261118/browser-1024-materials-expanded.png)。1024 实际 `innerWidth=1024`、`innerHeight=640`、页面 `scrollWidth=1024`，无页面横向溢出。 |
| AT | PARTIAL | 已验证材料按钮用 Enter 展开和收起，焦点保持在名称正确的可见按钮；关闭后输入仍可见。未执行完整 Tab 顺序、VoiceOver、软键盘、200%/400% 缩放或实体设备认证。 |

在 1024 最新态中，问题标签、材料摘要、错误回复和输入框同时可见。展开材料后，收起入口仍在顶部可见，`CW01B-20261120` 证明码可读，输入框可达；回到底部后“回到最新消息”入口出现，这是单栏内容高度超过当前窗口时的预期导航。

## 发现并修复

本轮真实 E2E 发现并修复两个问题：

1. 错误终态原先没有 reconciliation，乐观用户消息在回复失败后不能立即切换为原生结构；
2. 最初投影把 metadata 外层 `context_references_v1` 当作契约本体，且严格校验器误拒原生合法 `null`，导致真实行虽已持久化但界面仍走旧全文。

这两项均有回归测试，最终全量再次通过。原模型错误和首次契约不匹配保留为事实，不改写成成功。

## 清理与剩余边界

- 专用 QA 会话 `local-a64818a09f4aa336f090e3a9eb18805c28e041a67c6e0455b1ebfaa16ba2ac01` 已通过原生删除确认清理；消息读取返回 HTTP 404，界面会话总数由 396 变为 395，专用标题和证明码消失。[清理证据](../evidence/material-provenance-20261118/browser-cleanup.json)、[清理后截图](../evidence/material-provenance-20261118/browser-after-cleanup.png)
- TaskSpace 2 已 `finish({keep: []})`，没有保留页面，也没有清理整个浏览器 profile。
- 专用 fixture 保留在证据目录，便于复核发送内容；它不是生产数据。
- 未验证成功模型回答、默认账号全部可用模型、历史大规模数据性能、所有旧版本兼容、群聊材料语义、完整辅助技术、实体小屏设备或真人认知收益。
- 本机 Ego Lite 提示有可用更新；本轮没有升级。

## 交付状态

CW-01B 的核心产品问题——无可信结构、只能显示整段材料且无法可靠历史恢复——已按本轮证据限定关闭。成功模型回答及后续完整旅程单独记录为 CW-01C，不能据此宣称全场景端到端 PASS。
