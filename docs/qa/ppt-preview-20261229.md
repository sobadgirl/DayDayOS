# PowerPoint 只读预览验证

本页是首轮历史记录。下文的文字大纲、渲染失败时的文字回退及 30 MiB 上限均已取消。后续见[大文件预览](ppt-large-20261229.md)及[当前版本验证](ppt-react-20261229.md)。

2026-12-29 · FEATURE:FILE-36 · [R-FILE-09](customer-acceptance/requirements.md#r-file-09) · [F12](customer-acceptance/test-matrix.md#f12)

DayDayOS 基线 `cf31b5f` 加本轮工作区变更。查看器使用 `@extend-ai/react-pptx` 0.8.0。入口和操作见[使用指南](../USER-GUIDE.md#查看-powerpoint-幻灯片)。2026-11-30 的[样例验证](customer-acceptance/file-types-20261130.md)只检查了 PPTX 的文字大纲。

## 本轮证据

| 层级 | 实际结果 |
| --- | --- |
| STATIC | `npm run typecheck` 与修改文件格式检查通过。初次使用的 `findLast` 超出项目 ES2022 目标，改用反向查找后通过。见[源码与产物摘要](evidence/ppt-20261229/checksums.txt)。 |
| CONTRACT | 只读核对本机 Hermes `hermes_cli/web_routers/files.py` 的 `fs_download`。复用原始文件下载、profile 和凭据，未增加后端端点。模拟验证 403、超限和跨 profile 中止。 |
| AUTO | [查看器](../../tests/ppt-viewer.test.tsx)、[全屏与激光笔](../../tests/laser-pointer-and-fullscreen.test.tsx)、[文件工作区](../../tests/file-workspace.test.tsx)、[路由](../../tests/routes.test.ts)共 122 项通过。含真实 WASM 解析与 React 挂载、重排页序、外链清理、加密及超限提示、解析失败回退。全量 1735 通过、33 失败、14 跳过，见下文。 |
| BUILD | `npm run build` 与 Vite `--base=./` 相对路径构建均通过。确认独立 Worker、12,468,837 字节 WASM、按需加载的渲染模块及第三方许可文件。未安装插件或打包 Desktop。 |
| LIVE | 在已登录的 `default` 文件入口，浏览器经 `/api/fs/download` 获取专用样例（HTTP 200）。未登录的直接请求返回 401。没有发送消息、创建项目或修改 Hermes。 |
| BROWSER | ego-browser 2.3.1 指南，专用空间已关闭。文件页与目录沉浸模式的代表操作已验，见下文。未在真实项目、会话或其他浏览器逐一复验。 |
| AT | 未执行辅助技术验收。 |

## 浏览器实测

开发地址 `http://127.0.0.1:5180/#/files`，构建检查地址 `http://127.0.0.1:5193/#/files`，Vite 默认代理 `http://127.0.0.1:9120`。使用临时目录中的样例副本。旧版 PPT 由仓库的两页 `20-汇报.pptx` 经 LibreOffice 导出，另一个 PPTX 样例加入了 `14-风景.png` 和带颜色的中文标题。预览本身无需 LibreOffice。

- F12.1　两种格式均显示两页中文内容。构建版确认图片解码为 640×360，文字、颜色、相对位置及缩略图可见。[桌面截图](evidence/ppt-20261229/desktop.png)取自 1920×974 视口，预览区 1434×846。操作中切至 390×844，预览区 380×561，自动收起缩略图、等宽显示两页。[窄屏截图](evidence/ppt-20261229/narrow.png)来自首轮构建。两图均只截取预览区。
- F12.2　实测缩略图跳页、上一页和下一页、缩略图收放、放大、适合宽度及全屏。目录沉浸模式中，激光笔开启后首次 Esc 关闭指示层并保持全屏，再按 Esc 退出全屏，查看器仍在。
- F12.3　实测切换幻灯片与大纲。只保留第一页 XML 的残缺 PPTX 自动回退并提示，随后打开旧 PPT 正常。资源上限、密码及异常解压用自动测试覆盖。
- F12.4　浏览器切换不同文件正常。跨 profile 同路径与迟到响应使用隔离测试验证，未切换真实账号。

最终构建入口为 `index-DKC2HhrV.js`。首轮后完善了缩放和翻页按钮提示、重复页引用及解压限制。最终版复测了两种格式、图片、大纲与失败回退。临时 preview 已停止，保留原开发服务。

## 全量测试的既有失败

[测试与构建摘要](evidence/ppt-20261229/test-summary.txt)保留两次全量结果及 33 项失败名称。按 4 个 worker 执行，最终 9 个文件失败，涉及登录、BOT、会话管理、连接及引用草稿。对照使用同一工作区的隔离副本，恢复本轮修改前的二进制查看器、文件登记、全屏分派、依赖声明与 Vite 配置，保留其他未提交实现并共用已安装依赖。单独复跑这 9 个文件，55 通过、33 失败，失败用例名称排序后与本轮完全一致。未将全量标记为通过。

## 范围

每个演示文件上限 30 MiB。文件只读，文字大纲仅适用于 `.pptx`。缺少字体或复杂版式可能导致换行、形状和图表与 PowerPoint 不同。静态预览不覆盖动画、转场、宏、编辑和另存。
