---
_id: 01MA13XNYMBDT243
---
# 编辑器里随手打的 `-` 变成标题：解析取舍与修复（2026-12-02）

对应 FEATURE:FILE-11（实时预览）、FEATURE:CHAT-15（消息 Markdown）。用户在截图里反馈：一段文字下面单独输入一个 `-`，上面那段文字被整行放大成标题（二级标题），`-` 也没了。要求按 Notion 的使用体验系统检查还有哪些写法会误伤普通用户。

## 根因

标准 Markdown（CommonMark）有“下划线式标题”：段落下面紧跟一行 `-` 或 `===` 时，这一段就是二级 / 一级标题。`-` 后面不需要空格，因此“段落 → 换行 → 打一个减号”就命中这条规则。编辑器用 `@lezer/markdown`（`@codemirror/lang-markdown`）解析，默认带这条规则；实时预览按语法树给整段套 `cm-md-h2`，并收起行首标记，于是出现截图里的效果。

同一类问题还有两处，已用同一份解析验证：

| 写法 | 修复前的解析 |
| --- | --- |
| `一段话` + 下一行 `---` | 二级标题（本想画分隔线） |
| 行首四个空格 / 一个制表符 | 缩进代码块（`CodeBlock`），等宽显示 |
| 段落上按两次 Tab（每次 2 空格） | 缩进代码块，正文变成代码 |

聊天与阅读走 Streamdown（remark / micromark），行为一致：`mdast-util-from-markdown` 对这三个样例分别得到 `heading2,list`、`heading2,paragraph`、`paragraph,code`。

## 修复

- 新增 `src/components/markdown-syntax.ts`：主编辑器的 Markdown 解析集中在这里，在 GFM + 双链 + 公式之上关掉两种写法——`remove: ['SetextHeading']`（只有 `#` 算标题）和 `remove: ['IndentedCode']`（缩进是排版，不是代码）。`LiveCodeEditor` 改用它。
- `markdown-live-preview.ts`、`markdown-live-select.ts` 去掉已经不会再出现的 `SetextHeading` 分支。
- 文首 `---` 的 front matter 判定收紧：块里至少要有一行 `键: 值` 才算 front matter，否则文首的分隔线就只是分隔线（原来文档开头一个 `---` 加上后文另一个 `---`，中间内容会整段被当成 front matter、不渲染排版）。聊天侧的 `remark-avoid-accidental-blocks.ts` 用 micromark 的 `disable: { null: ['setextUnderline', 'codeIndented'] }` 做同样的处理，加进 `documentRemarkPlugins`，聊天、用户消息、阅读一致。
- 只改显示，写回磁盘的文本不变；`#` 标题、围栏代码块、列表、任务、表格、公式、双链不受影响。

## 分层证据

| 层 | 结果 | 说明 |
| --- | --- | --- |
| STATIC | 通过 | `npm run typecheck`、`npm run build` 通过（构建只有既有的 `INEFFECTIVE_DYNAMIC_IMPORT` 提示） |
| AUTO：定向 | 40/40 通过 | 新增 `markdown-syntax`（11）与 `remark-avoid-accidental-blocks`（5）；相关回归 `markdown-live-editing`（11）、`markdown-live-wiki`（5）、`markdown-live-select`（4）、`chat-message-renderer`（4） |
| AUTO：全量 | 1157 通过、112 失败、14 跳过 | 同一份代码去掉本轮解析改动后另跑一次：1123 通过、132 失败，失败集合基本相同；唯一差异项 `file-workspace`「moves focus out of a directory hidden by a compact resize」单独运行通过，属既有用例的不稳定。失败集中在 file-reading、file-workspace、task-continuity、connections-*、App.navigation 等既有 UI 漂移（角色名、“编辑文件”按钮、`highlightComments` 导出），与本轮改动无关 |
| BROWSER | 未执行 | 未在真实编辑器里核对手感（输入 `-`、`---`、Tab 缩进、中文输入法） |
| LIVE | 未执行 | 未在真实 Hermes 工作区里核对写盘 |

## 取舍与限制

- 现有的、故意用 `-` / `===` 下划线写标题的文档，现在按原文显示成段落加一行符号；用四个空格缩进的旧式代码块不再按代码排版，改用 ``` 围栏。本应用写出的 Markdown 一直用 `#` 和围栏，受影响的只是外部导入的老文件。
- 仍按标准 Markdown 解析、没有改动的一类：正文里的 `*` 会吞字符（`2*3*4` 显示成 `234`，`a**b**c` 显示成 `abc`）。中文里 `这是*重点*内容` 这种不带空格的斜体很常见，收紧会让真正的斜体失效，因此保持现状；如需再处理，应单独定规则。
- 聊天仍由 Streamdown 解析，块切分用的 `marked` 依旧把 `-` 当下划线（只影响流式切块边界，最终排版以 remark 结果为准）。
