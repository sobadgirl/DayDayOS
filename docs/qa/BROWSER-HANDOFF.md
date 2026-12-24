---
_id: 01MA13XN97D3HQB1
---
# 浏览器验收与后续覆盖清单

第5轮主要真实链路已验，浏览器任务已完成收尾。Ego TaskSpace 2已完成finish并保留5180 BOT资料结果页供用户，原p3标签已释放；p2及旧p1已关闭。本清单是以后继续覆盖的入口，不表示代理仍占用浏览器，也不把所有边界当本次demo交付阻断。

## 当前上下文

- Lite：`http://127.0.0.1:5180/`；官方：`http://127.0.0.1:9120/`。TaskSpace 2初始p1发生一次renderer挂起并关闭，后在同一TaskSpace使用p3完成后续流式/停止/恢复。继续前重新取得实时工具状态，不复用过期定位器。
- 初次旧英文UI来自Vite缓存，定向重启后中文与源码一致；`round-05-bot-filter.png`只作旧版本诊断。
- 当前已有登录态，不等于重新登录/退出/OAuth已测。确需凭据/2FA才交还用户，不记录Cookie/ticket。
- 旧[macOS系统服务故障](evidence/browser-recheck.log)已解决；无需要求用户重复打开浏览器。

## 已有真实结果

1. 单聊专用session创建、发送、完成、原生resume对应正确cwd。另在streaming=true、15行时记录，实际停止并刷新同session，marker仍在、停止按钮消失。创建唯一request_id与submission_id契约已修。
2. 群room `534998b0-db30-4910-8916-d0f19cbc76f3`（default+assistant）官方→Lite与Lite→官方双向marker确认；groups.send thread_id已修。
3. 中文空格测试文件真实保存/hash匹配；二进制/截断禁编辑；冲突时草稿和拒写提示保留，独立磁盘重读仍精确为外部更新。文件宽屏收缩已修后复拍，390文件/聊天logo已恢复32×32，无横溢，菜单Esc关闭。390 BOT六页签换行及workspace表单已审；资料去聊天选择assistant且无选中会话，刷新保持。
4. 原项目成员添加assistant→成员资料参与项目1→移除恢复；项目唯一绑定跳到原生board（blocked1/done12），未改任务。
5. 普通目录沉浸固定cwd进入、未发聊天草稿、展开nested并读child、草稿保留；清稿退出后仍是原目录/文件路由。
6. BOT SOUL全文3725字符编辑取消；84技能列表与嵌套apple/apple-notes全文2380字符canonical路径编辑取消。QA Markdown保存后独立读取71bytes/hash匹配并删除。无效workspace被拒，草稿保留，取消恢复原cwd且未改配置。
7. Cron `e0bdc86d6387`暂停管理创建/改名/空历史/删除。另 `b3a715ef8a32` no_agent本地printf执行成功，原生ok/completed、delivery suppressed、UI历史marker，job及两处自己创建的测试脚本已清理。原生trigger会启用暂停任务，按钮相应显示“启用并运行”。
8. MCP `qa-hermes-lite-20261116`本机无凭据条目创建/停用/删除。原notion只作测试调用，返回连接失败且UI明确呈现，凭据未改；没有把该结果写为外部服务连接成功或OAuth通过。
9. 11,884会话BOT首屏100，轮询仅offset0；手动offset100约392ms后200/11884。首个responseEnd约2235ms不是完整可交互时间。最终32文件333项AUTO及构建通过，详见[RESULTS](RESULTS.md)。

## 仍未覆盖的具体边界

| 场景 | 已有基础 | 后续需要的证据 |
| --- | --- | --- |
| 导航其它组合 | 当前版本资料→去聊天仅筛选assistant、无会话选中、刷新保持已验 | 浏览器前进/后退、多页组合及失效实体路径继续按需验证 |
| 普通项目dirty文件与就地聊天 | 第4轮App/组件AUTO，成员/看板LIVE | 编辑→展开树→切项目会话不离页且保稿；同屏可见操作 |
| 文件取消与认证保稿 | 真实拒写提示留稿、独立磁盘确认未覆盖、AUTO基线检查 | 取消/返回/刷新/真实失效时保稿完整组合 |
| 普通/项目沉浸跨身份与窄屏 | 普通目录进入/树/聊天草稿/退出LIVE；身份AUTO | fileOwner≠chatProfile的实际创建cwd、项目沉浸、390/768滚动可达 |
| 审批/澄清、断线与恢复 | controller/Panel/App AUTO | 可控真实请求批准/拒绝/取消、受控断线和dirty认证失效；不破坏现有账号制造截图 |
| BOT工作目录与技能变更 | 真读取、QA文件写回、无效cwd失败取消、技能编辑取消 | 有效cwd保存并还原、可恢复技能写回/启停；symlink保护能力原生404应明确限制 |
| 任务停止及其它执行方式 | 暂停任务管理和no_agent本地脚本执行/历史LIVE | 可控专用任务运行中停止、模型任务与投递仍未验；不要运行用户日常任务 |
| 外部连接授权与账号关系 | MCP配置管理及连接失败呈现LIVE | 可用真实外部握手/OAuth/回跳、账号重连/别名/共享关系；无条件则明确未测 |
| 其它响应式与辅助技术 | 390聊天/文件/BOT工作空间、桌面聊天/连接/技能/文件及Esc菜单 | 768/短窗口/200%/400%缩放、管理页/沉浸触控、完整键盘和VoiceOver；不凭截图宣称WCAG符合 |

已有通过步骤只在代码变化、新失败或未决风险时重测。测试/构建绿灯与真实证据分别记录，不累加定向子集凑总数。

## 留存与收尾

测试目录 `/private/tmp/hermes-lite-qa-20261116-task2`。Cron、MCP和BOT QA Markdown已删除，成员已移除恢复；专用会话/群聊/临时文件没有宣称全清。只清理明确自己创建的测试资源，不清用户原会话/存储。

接替浏览器时先读ego-browser skill并取得当前TaskSpace状态；优先沿用当前任务。浏览器工作结束按技能收尾。当前第5轮，总轮次上限8；[最终95文件清单](evidence/round-05-source-manifest.json)已独立核对；[5181生产预览](evidence/round-05-preview-smoke.json)真实连接及最新暂停任务说明已验证。本轮不再继续占用浏览器；若日后接续须重新取得任务与保留页的控制权，不能直接沿用旧p3标签。
