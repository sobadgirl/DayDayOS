# Windows 图标与多文件读取反馈

2026-12-30，工作区源码。截图中的旧提示覆盖多种错误，缺少 HTTP 状态码，原电脑根因待复核。

- **STATIC**　Windows ICO 覆盖 16 至 256px 共 17 个尺寸。逐帧解码并按半透明阈值核对居中和边距，48px 图案宽从 38px 增至 44px。electron-builder 配置校验、Windows 资源匹配及复制比对通过。
- **CONTRACT**　只读核对 Hermes 的文件状态与身份接口。服务明确拒绝读取时不访问本机原件，窗口切换后旧请求失效。保存前的读取失败沿用读取提示。
- **AUTO**　19 个测试文件共 373 项通过。覆盖[窗口认证](../../tests/desktop-webapp-auth.test.ts)、[本机文件](../../tests/local-file-ipc.test.ts)、[读取与保存](../../tests/file-access-routing.test.ts)、实时编辑、预览和笔记。中文盘符路径和会话过期使用模拟服务。初测有一项图片测试期望直接展示 IPC 异常，改为验证标准拒绝响应并核对无网络回退后通过。
- **BUILD**　类型检查、Web 生产构建与插件构建通过，插件输出中桌面文件清单及 ICO 与源码逐字节一致。构建保留已有的分包、模块指令警告。
- **LIVE / BROWSER / AT**　当前环境为 macOS，未生成或安装 Windows EXE，未实测 Windows 任务栏、用户文件和原连接。未进行浏览器和人工验收。场景见 [F16](customer-acceptance/test-matrix.md#f16)。
