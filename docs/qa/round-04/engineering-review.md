---
_id: 01MA13XNCFGJCXGM
---
# 第 4 轮工程实现与接线复核

本轮仅补原始界面规格中的普通目录沉浸和嵌套目录树，再只读核对主流程App接线。没有新增后端数据体系、没有改Hermes源码，也没有操作真实消息或文件。

## 本轮工程交付

- `routing/routes.ts`：files路由支持`immersive`、`chatProfile`、`chatSession`及`cwd`。`profile`仍为文件owner；`chatProfile`为聊天BOT；`cwd`为进入沉浸时固定的会话工作目录，`path`为当前浏览目录。中文、空格和特殊字符可往返；仅`immersive=1`开启。
- `components/FileTree.tsx`及`file-tree.css`：普通嵌套列表与button，支持目录懒加载、展开/收起、错误重试、并发请求去重、上下文缓存隔离。展开不触发文件选择或onOpenFolder；缺少loadFolder时保留原来的目录导航。
- FileTree公开接口：`files: FileItem[]`、`contextKey: string`、`onOpenFile(file)`、可选`onOpenFolder(file)`、可选`loadFolder(path): Promise<FileItem[]>`。contextKey由调用方包含原生owner和目录/项目身份；切换上下文会重建缓存，旧响应不进入新树。

## 测试证据

- 工程执行：`npm test -- tests/FileTree.test.tsx tests/routes.test.ts`，2文件58项全通过（目录树8项、路由50项）；`npm run typecheck`通过。
- 已读取主流程最新`docs/qa/evidence/round-04-app.log`：App.navigation和App.lifecycle共19项通过，覆盖项目内切会话、普通目录沉浸及实际create参数、沉浸深链恢复、退出沉浸、认证生命周期，以及文件owner与聊天BOT不同的cwd回归。
- 目录树专门覆盖：同目录未完成时反复折叠/展开只发一次请求；嵌套路径；原生读取失败重试；owner/root切换清缓存；旧owner迟到响应不串数据；文件编辑草稿在展开时不受影响；原始导航兼容。
- 此处全部是fixture驱动的真实组件/hooks/adapter运行。没有把测试通过等同于登录后的真实双端体验。

## 接线复核结果

- files普通入口进入沉浸时将当前`fileWorkspace.path`写入`cwd`和`path`，聊天默认使用该文件owner。显式cwd路径优先用于create，浏览别的子目录不会改变已固定的cwd。
- 普通项目聊天通过`chatProfile/chatSession`切换；`route.profile`、`projectId`和`file`保持不变。文件dirty guard比较文件身份而不比较聊天身份，所以项目内切会话不会要求放弃文件草稿；FileEditor仍按文件owner挂载。
- FileTree的loadFolder分别绑定项目owner或files owner，未使用聊天BOT作为文件读身份。树的contextKey包含owner/项目/目录；文件夹展开只读取子目录，点子文件仍走原来的dirty guard。
- 沉浸退出只清`immersive`，保留聊天和文件选择；项目模式、普通文件模式都具有稳定URL。deep-link可恢复会话并保留沉浸状态；断线重连入口在沉浸布局可见。

## R4-ENG-01 / P2：不带cwd/path的合法深链将会话建在聊天BOT的默认目录

- 触发URL：`#/files?profile=default&immersive=1&chatProfile=designer`。routes允许cwd/path缺省，文件owner与聊天BOT可独立。
- 审核时证据：`App.tsx:352–354`文件区用`fileProfile=default`解析出其默认工作目录；`:248`新建会话缺少cwd/path时却回退`getWorkspacePath(chatProfile)`，用designer的默认目录。
- 实际复现：隔离App中default默认目录为`/default/workspace`，designer为`/designer/workspace`；页面标题和文件列表确实显示前者，首次发送实际调用`createSession('designer', {cwd:'/designer/workspace'})`。错误在工作目录，不是BOT身份。
- 验证方式：复用了真实App和既有transport fixture，断言上述坏结果的临时复现1/1通过；临时文件已移除，未修改App。已即时通知主流程。
- 修复建议：files模式缺省cwd时等待并使用文件owner的工作目录，或以已确认的fileWorkspace目录为源；继续让chatProfile仅决定执行BOT。保留入口的认证epoch检查。
- 修复：主流程已将files新建cwd依次取`route.cwd / route.path / 已解析fileWorkspace.path / getWorkspacePath(fileProfile)`，聊天BOT不再决定文件目录；目录尚未解析时沉浸输入框禁发。工程已只读核对这两处接线，认证epoch检查保留。
- 回归：主流程已新增`App.navigation.test.tsx`的“uses the file owner directory when an immersive deep link chooses a different chat profile”，断言BOT=designer、cwd=/default/workspace且不读取designer默认目录。最新2文件19项定向测试包含此回归并全部通过；本P2已修复并回归通过。

## 限定边界

本轮新增范围未发现明确P0/P1。目录树缓存只驻留组件内；真实文件变更后如何主动刷新整棵已展开树并未扩展成新需求。文件写入仍受既有截断/冲突保护，原生后端缺少原子CAS的边界不变。真实认证、原生流式和多端同步的E2E验证依旧由主流程单独记录。
