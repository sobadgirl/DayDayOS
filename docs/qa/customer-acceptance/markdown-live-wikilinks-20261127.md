---
_id: 01MA13XNYT9QWPZK
---
# Markdown 实时预览双链：本轮记录（2026-11-27）

对应 FEATURE:FILE-11，补充[实时预览记录](markdown-live-preview-20261127.md)。用户反馈实时预览里 `[[业务梳理助手 Skill]]` 括号外露、点不开，并要求补上且包含图片嵌入。

原因：双链此前只接在阅读模式（`remark-wiki-link`）；实时预览使用 CodeMirror 的 GFM 语法树，把内层方括号解析成无地址链接，仅被语法高亮着色。

## 交付内容

- `src/components/markdown-live-wiki.ts`：行内语法、拆分规则、图片小部件、打开与状态提示。
- 查找与读图和阅读模式共用 `src/features/wiki-links/wiki-links.tsx`（抽出 `readWikiImage`）。
- `package.json` 显式声明原有的间接依赖 `@lezer/markdown` 1.8.2。

## 分层证据

| 层 | 结果 | 说明 |
| --- | --- | --- |
| STATIC | 通过 | `npm run typecheck`、`npm run build` |
| AUTO：定向 | 5/5 通过 | `markdown-live-wiki.test.ts` |
| AUTO：全量 | 1120/1182 通过，62 失败 | 失败数与上一轮相同，新增 5 项全部通过；`file-reading` 仍是原有的 4 项失败 |
| CONTRACT：临时核对 | 通过 | 直接调用本机 Hermes 的模糊查找函数（补齐模块全局变量后运行），子目录中带空格的笔记名和图片名可以找到；不等于经网关的真实请求 |
| BROWSER | 未执行 | 沿用“界面由用户查看”的约定 |
| LIVE | 未执行 | 未在真实 Hermes 上验证打开与图片读取 |

## 已知限制

- 只在当前项目或会话的工作目录内查找；iCloud 里尚未下载到本机的文件未验证。
- `[[名称#标题]]` 打开文件但不定位到标题（与阅读模式一致）；`![[笔记]]` 不嵌入正文；块引用 `^id` 不支持。
- 表格单元格里的双链只显示名称，不能点击，图片不渲染。
- 图片在当前编辑器内缓存，外部替换同名图片后需重新打开文件。
- 没有输入 `[[` 的文件名补全。
