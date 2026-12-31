# BOT 宠物面板验收

在单聊输入框提交 `/pet`、`/pet status` 或 `/pet list` 查看当前 BOT 的宠物。列表别名支持 gallery、browse 和 all。直接输入 `/pet scale 0.5` 会先预览 0.5 倍，点击「保存缩放」后才写入。可在面板停用，或选择已安装的宠物重新启用。启用和缩放设置归当前 BOT，可能影响其他连接此 BOT 的客户端。

## 原生接口

* [宠物面板](../../src/features/chat-composer/pet.tsx)及[展示样式](../../src/features/chat-composer/pet.css)通过当前工作台已有的登录网关发送请求。每次都指定当前 profile，切换 BOT、会话或关闭时卸载面板，失效回复无法继续发起选中后的读取。
* `pet.info` 返回已启用的宠物、PNG 或 WebP 图集、帧尺寸、动作序列、循环时间及当前缩放。按 idle 的原生帧数逐帧裁切。系统选择减少动态效果时只展示静止帧。图像无效时显示错误信息。
* 用户先看到联网提示，点「查看本机宠物」后才请求 `pet.gallery`，传入 `localOnly: true`。官方 `tui_gateway/methods_session.py` 仍会调用 manifest.prefetch 更新索引。目录只提供 installed 为真的条目。切换前再次确认，因为 `pet.select` 在本机条目已失效时可能重新下载。成功后重读 `pet.info` 以核对展示。停用仅调用 `pet.disable`，未调用删除。
* `pet.scale` 接受 0.1 至 3 的倍率，以实际回复为准。丢失操作回执后提示核对，不自动重复请求。依据为 `tui_gateway/contracts/projects_pets.py`、`tui_gateway/server.py` 的图集字段及 `agent/pet/constants.py` 的范围。本次只读核对官方仓库。
* 展示范围为命令弹窗。跨窗口悬浮、漫游、联网市场和多步孵化器尚未接入。`/pet hatch` 会说明原生生成器的要求。

## 测试

AUTO · 2026-12-31 定向 3/3 通过，npm run typecheck 通过。第一次测试有一项断言使用了过时提示词，修正断言后全项通过。

`npm test -- --pool=threads --maxWorkers=1 tests/desktop-pet.test.tsx`。[隔离测试](../../tests/desktop-pet.test.tsx)覆盖初次打开只读、缩放回执、本地过滤、取消切换、启用后读取、停用后读取、账号数据边界和异常图源。测试使用隔离的网关替身，不下载真实宠物，不修改本机配置。真实网关写入及高像素密度屏幕动画仍待验收。
