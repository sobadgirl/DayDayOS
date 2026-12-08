# 文内批注

语法、存储、增删改规则和呈现都来自 Obsidian 插件 [kylemcd/obsidian-document-comments](https://github.com/kylemcd/obsidian-document-comments)（MIT）。整个仓库作为依赖 `document-comments` 装进来（`package.json` 固定到提交号），本目录只做适配，不改它的代码。同一份笔记在装了该插件的 Obsidian 和本应用里通用。

| 文件 | 适配什么 |
| --- | --- |
| `upstream.ts` | 对上游的全部引用 |
| `obsidian/` | 它 `import "obsidian"` 用到的少量接口和 DOM 辅助方法 |
| `editor.ts` | 按它 `main.ts` 的方式组装 CodeMirror 扩展；提供同名命令 |
| `compact.ts` | 编辑区窄于 1000px 时关掉卡片列：行尾显示数量，点数量或高亮才弹出面板（面板里是上游的卡片） |
| `reading.ts` | 阅读模式剔除标记、用它的后处理器高亮 |
| `doc-comments.css` | 把它用的 Obsidian 样式变量接到本应用 token |

命令：`add-comment`（⌘⇧M / Ctrl+Shift+M、工具栏或选区右键菜单的“评论”）、`toggle-comments`、`toggle-resolved`、`repair-table-comments`（暂无界面入口）。作者固定写 `me`。

## 与 Obsidian 里的差别

- 选区盖住整段加粗、链接等格式时，本应用先把选区扩到格式标记外，避免格式失效。

- 阅读模式只高亮和悬停预览，没有批注卡片，也不能在阅读模式新增。
- 没有“全部批注”侧栏、移动端弹窗、设置页和作者配色。
- 批注正文按纯文本显示，不渲染 Markdown。
- 实时预览的表格用本应用自己的表格组件：单元格只加下划线，卡片位置可能不贴行。
- 空间不够（含记录侧栏正文）时的收起呈现是本应用做的（参考 Notion），Obsidian 插件没有。面板里不含上游的草稿输入框，新增批注仍用右侧浮动输入框。

## 升级

1. 把 `package.json` 里 `document-comments` 的提交号换掉，`npm install`。
2. `npm run typecheck && npm run build`：上游改了路径、签名或用到新的 `obsidian` 接口会在这里报错。
3. `npm run test:comments-upstream`（上游自带的非 DOM 测试）和 `npx vitest run tests/doc-comments`。
4. 在界面里确认卡片和高亮。
