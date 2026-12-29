---
_id: 01MA13XP0H447MJ8
---
# 更多文件类型的预览与编辑（调研与方案，2026-11-30）

下文保留当时的候选方案。PowerPoint 查看器已更新，当前范围见[使用指南](../USER-GUIDE.md#查看-powerpoint-幻灯片)和[验证记录](../qa/ppt-react-20261229.md)。

状态：**已按“全部一次做完”实现**，见 [记录](../qa/customer-acceptance/file-types-20261130.md)；与下文的差异以记录为准。版本与许可证来自当日 `npm view`，库的实际效果未试装验证。

## 现状

| 类型 | 现在 |
| --- | --- |
| `.md` `.markdown` | CodeMirror 所见即所得、源码 |
| `.txt`、代码、JSON、YAML 等 | CodeMirror 源码（代码类点“编辑”先确认） |
| `.base` | 自研数据库视图、源码 |
| `.html` `.svg` | 渲染预览、源码 |
| `.png/.jpg/.gif/.webp/.bmp`、`.pdf` | 只预览 |
| `.csv`、Office、画板、音视频 | 当纯文本或“二进制文件” |

官方 Desktop 的文件预览只有文本、图片、PDF、HTML，没有表格和 Office 组件可对齐，以下属于本应用的增补。

## 后端约束

- 文本读取超过 512KB 会截断（现按只读处理）；文本写入上限 8MB。
- 二进制可用 `/api/fs/read-data-url` 读取、`/api/files/upload` 覆盖写入（受 Hermes 写入策略限制）。上传接口直接覆盖目标，编辑二进制文件需要先自行核对磁盘是否变化，且无法像文本那样做三方合并。

## 清单

### 第一批：文本格式，可无损保存，建议先做

| 类型 | 阅读 | 编辑 | 工具（版本 / 许可证） | 说明 |
| --- | --- | --- | --- | --- |
| `.csv` `.tsv` | 表格 | **所见即所得** | `papaparse` 5.7.1 MIT 解析；表格用 `@glideapps/glide-data-grid` 6.0.3 MIT 或 `react-data-grid` 7.0.0-beta MIT | 只改动过的单元格，尽量保留分隔符、引号和换行风格；超过 512KB 需改用二进制接口读全量 |
| `.canvas`（Obsidian 画布） | 画布 | **所见即所得** | `@xyflow/react` 13.0.3 MIT + [JSON Canvas 1.0](https://jsoncanvas.org/) | 与 Obsidian 同格式；没找到现成的 React 编辑器，需自己做适配 |
| `.excalidraw` | 手绘画板 | **所见即所得** | `@excalidraw/excalidraw` 0.18.1 MIT | 体积大（解包约 47MB），按需加载；Obsidian 插件的 `.excalidraw.md` 是另一种写法，不在首批 |
| `.mmd` `.mermaid` | 流程图 | 源码 + 实时预览 | `mermaid` 12.4.0 MIT | 不是拖拽编辑；也可顺带支持 Markdown 里的 mermaid 代码块 |
| `.json` | 树形 | 树形/表格编辑 | `vanilla-jsoneditor` 3.13.1 ISC | 会重排格式；带注释的 JSON 只走源码 |
| 音频、视频、更多图片 | 播放/查看 | 否 | 浏览器原生 | mp3、wav、m4a、mp4、webm、avif、ico；受后端媒体读取上限限制 |

YAML、TOML 的表单化编辑会丢注释，建议保持源码。

### 第二批：二进制文件，只做预览

| 类型 | 工具 | 说明 |
| --- | --- | --- |
| `.xlsx` | `exceljs` 4.4.0 MIT 读取 + 同一套表格 | 只读单元格值；样式、图表不保证。`xlsx`（SheetJS）npm 上停在 0.18.5 旧版，不建议用 |
| `.docx` | `docx-preview` 0.4.1 Apache-2.0 | 版式接近但不完全一致 |
| `.pptx` | `pptx-preview` 1.0.7 ISC | 还原度有限，维护较少 |
| `.zip` | `fflate` 0.8.3 MIT | 只列目录 |

### 暂不建议：Office 文件在线编辑

- **Excel**：`@univerjs/presets` 1.6.2（Apache-2.0）功能最全，但 xlsx 导入导出是否需要商业版，检索到的说法互相矛盾，需另行确认；`@fortune-sheet/react` 1.0.4（MIT）约一年未更新。
- **Word**：`superdoc` 2.36.0 为 AGPL-3.0；EigenPal docx-editor 的批注和修订在商业包里，项目是否仍在维护也有矛盾说法。
- 共同风险：读入再写回可能丢样式、图表、批注。没有往返测试前不应覆盖原文件。
- 需要改 Office 文件时，建议让 AI 处理，或用本机 Office 打开。

## 交互规则（建议，需确认）

- 沿用“阅读 / 编辑 / 源码”。
- 有可视化编辑器的类型（csv、canvas、excalidraw、json 树）：“编辑”是所见即所得，**不弹提醒**；“源码”可进入 CodeMirror，改源码时按现有规则弹提醒。
- JSON 是否仍要提醒由用户决定（改错值同样会让程序出错）。
- 默认仍是“阅读”。
- 结构：在现有 `FileEditor` / `LiveFileSession` 外加一张“类型 → 阅读组件、编辑组件”的登记表，读写继续走同一个实时同步引擎。

## 建议顺序

1. 登记表结构 + CSV/TSV + 音视频与图片扩展。
2. `.canvas` + Mermaid。
3. Excalidraw + JSON 树。
4. Office 预览。

## 检索来源

- [Univer 表格组件对比](https://univer.ai/blog/10-best-spreadsheet-components-for-developers/)、[open-xlsx-editor](https://github.com/janderson12345/open-xlsx-editor)、[CasualOffice sheets](https://github.com/CasualOffice/sheets)
- [EigenPal docx-editor](https://www.docx-editor.dev/)、[docx4j-editor](https://github.com/plutext/docx4j-editor)
- [JSON Canvas](https://jsoncanvas.org/)

## 追加：Office 套件与 AI 支持（2026-11-30，读项目页面，未试装验证）

| 套件 | 许可证 | AI 支持 | 嵌入与部署 | 限制 |
| --- | --- | --- | --- | --- |
| [OfficeCLI](https://github.com/iOfficeAI/OfficeCLI) | Apache-2.0 | 为 AI 设计的命令行，内置 MCP、技能安装 | 单个二进制；`view <file> html` 生成网页，`watch` 起本地实时预览 | 页面只说明 Excel 预览可改单元格和拖图表，Word/PPT 无手工编辑说明；是否保格式未说明，需实测。本机已装 1.0.149 |
| [ONLYOFFICE Docs](https://github.com/ONLYOFFICE/DocumentServer) | AGPL-3.0 | 10.0 带 AI 工具（社区版是否内置，页面说法矛盾），另有 Apache-2.0 的 MCP server | 需自己跑 Docker 服务 | 完整所见即所得编辑；社区版建议 20 人内；资源需求未查 |
| [Univer](https://github.com/dream-num/univer) | 核心 Apache-2.0 | AI SDK 为商业授权 | 前端 SDK | xlsx/docx 导入导出不在开源包内 |
| [MR Office](https://github.com/XinaTian/MROffice) | AGPL-3.0（需保留署名） | 有 MCP | React 组件 | Word/Excel/PPT 文件处理依赖其托管服务或桌面应用，文件会经第三方 |

建议：首选 OfficeCLI。Lite 经现有 Hermes 插件后端调用它生成 HTML 预览（沙箱 iframe 显示）；修改交给 BOT 用 OfficeCLI 完成；需要手工精修时用本机 Office/WPS。BOT 现有 docx/xlsx 技能未使用 OfficeCLI，是否改用需单独决定。要在网页内完整手工编辑时再评估 ONLYOFFICE。

## 决定（2026-11-30，用户）
AI 用的工具与界面组件分开：Lite 只用浏览器端的查看/编辑组件，不接 OfficeCLI 等 AI 工具，也不另起 Office 服务。BOT 如何修改文件由 BOT 自身的工具决定。上一节“建议经插件后端调用 OfficeCLI”作废。
