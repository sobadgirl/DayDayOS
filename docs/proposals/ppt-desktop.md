# 在 DayDayOS Desktop 内放映和编辑 PowerPoint

**当前方案，2026-12-29**　Web 和 Desktop 共用 `pptx-react-viewer` 预览和放映。经本机 Hermes 授权核对的 Desktop 按路径直接读文稿，读取不设文件总大小上限。Web 和远程连接超过 100 MiB 需确认，超过 500 MiB 提示改用本机 Desktop。解析和内存限制仍适用。

只有 Desktop 可编辑经核对的本机可写 `.pptx`。点“保存”后由 Desktop 将文稿提交给 Hermes，原件与生成结果分别限 100 MiB。Hermes 更新原文件后，Desktop 再次核对内容。编辑器不提供下载编辑稿的入口。已安装录屏版曾由 Desktop 直接写回，属中间版本。见[使用指南](../USER-GUIDE.md#查看-powerpoint-幻灯片)和[本轮验证](../qa/html-full-20261229.md)。

**历史调研，2026-12-29**　下文保留选型时的候选方案。另存副本的设想未采用。当时的查看器测试见[历史记录](../qa/ppt-react-20261229.md)。

调研时仅核对代码、依赖与候选库文档。尚未安装候选库、改动 Desktop 或用真实动画文件试放。当时 Web 和 Desktop 均沿用[静态只读预览](../qa/ppt-large-20261229.md)。

## 能做到什么

| 用户动作 | 可行性与主要限制 |
| --- | --- |
| 从头或从当前页全屏逐张放映 | 可复用现有 `@extend-ai/react-pptx` 0.8.0 的单页模式、全屏和激光笔，补上键鼠翻页、退出及页码恢复。[现用库](https://github.com/extend-hq/react-pptx)能读出转场与动画时间信息，但查看器不播放这些效果。 |
| 按原稿逐次出现、播放动作和切页效果 | 推荐先验证 `pptx-react-viewer`。其[放映说明](https://christophervr.github.io/ooxml/pptx/user/presenting)支持点击推进动画、自动计时和翻页。[功能说明](https://christophervr.github.io/ooxml/pptx/guide/introduction)列出平滑切换（Morph），[兼容说明](https://christophervr.github.io/ooxml/pptx/guide/limitations)列出部分触发组合、路径和文字效果的偏差。无法保证与 PowerPoint 逐帧一致。 |
| 修改文字或移动对象，另存副本 | 候选库的 [React 接口](https://christophervr.github.io/ooxml/pptx/react/getting-started)用 `canEdit` 开启编辑，`onDirtyChange` 跟踪未保存改动，`getContent()` 生成 PPTX 字节。写入文件和冲突处理由 DayDayOS 负责。建议先只允许另存为新 `.pptx`，保留原稿。旧版 `.ppt` 的读取能力不代表可以原格式写回。 |

## 如何留在同一窗口

建议 Web 保留预览。Desktop 通过已有的 [preload](../../desktop/preload.cjs) 与 [desktopBridge()](../../src/services/desktop.ts) 判断是否显示放映和编辑，在当前文件页按需加载组件。放映时隐藏工作区，退出后恢复原页码与焦点。这条路线可以在客户端完成解析和操作，无需启动本机 PowerPoint 或把文件转交第三方服务。Desktop 提供窗口环境，动画效果取决于播放器。

编辑时应从原始文件字节载入，避免把已清理过链接及媒体的旧版预览模型写回。保持宏禁用，拦截文稿主动发起的外部请求和跳转。保存时需核对当前后端、profile、路径及文件版本。远端文件仍需通过有权限的 Hermes 文件接口或官方插件写入，不能把远端路径当成本机路径。写入失败保留未保存状态，回执不明时先核对。

## 建议先验证的三个场景

1. 选一份常用的中文动画 PPTX，逐次点击，比较文字出现次序、动作路径、自动计时、平滑切换及字体换行。回退、重播和退出后应能回到预期页。
2. 改一行文字、移动一张图，另存副本并重新打开。检查未编辑的母版、图表、备注和动画是否保留。失败时原件须完整。
3. 切换后端或 BOT、模拟只读目录和保存中断，确认没有串写、静默覆盖及外部资源请求。单独测量图文密集文件的峰值内存，再决定编辑可接受的文件大小。

优先验证候选库对原稿动画与保存后保真的支持。若测试不达标，仍可独立交付静态逐页放映。
