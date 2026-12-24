---
_id: 01MA13XNJS6DKBR5
---
# App 上下文旅程：首次失败与最终定向

2026-11-18。首次独立 [日志](app-context-first.log)/[JSON](app-context-first.json) 为53项中50通过、3失败；同一时间UX组合 [header-first.json](header-first.json) 包含了该文件，因协调消息与已启动执行交错产生一次重复。两份原始结果均保留，不相加为覆盖率，也未为消除记录而覆写。

三个失败来自新测试未正确隔离已有生命周期：

- 首次摘要失败夹具只拒绝第一轮；runtime running从未提供到false会触发已有摘要刷新，下一轮夹具永久pending，所以找不到错误终态。改为保持摘要失败直到用户明确点击重试，再切换成功的deferred；保留标题结束加载、原稿、详情、原生路径及无创建/发送全部断言。
- legacy文件深链将所有getWorkspacePath都挂起，同时挂住App原有bootstrap默认路径读取，尚未进入文件路由便在登录检查等待。只让bootstrap先返回参考路径，再延迟文件owner的工作区读取，验证该路由不借聊天BOT默认目录。
- 项目无根测试误要求整个App零getWorkspacePath；原有bootstrap已有一次读取。改为记录点击发送前调用数，断言拒绝发送没有新增目录回退调用，仍断言项目错误、草稿保留、零创建。

上述调整没有修改生产源码、延长timeout或放宽业务断言。[最终独立日志](app-context-final.log)/[JSON](app-context-final.json) 为53/53通过。其余新增App用例覆盖冷深链双异步、当前runtime路径与存储摘要不同仍保持实际文件根、仅项目归属失败不吞目录信息；最终全量另行记录。

假数据仅在隔离App测试；本记录不代表真实网络故障或浏览器验收。

## 最终接线复核追加

首版全量82文件1075/1075与构建通过后，独立静态复核发现传给展示推导的runtime.loading由ready/error间接推导，遗漏原生thread在ready=true时再次loading的状态。改为直接透传既有thread.loading，不改变runtime本身或操作路径；首版source/full/typecheck/build均另存`*-first`，新版重新冻结并验证，尚未开始浏览器，因此没有混版BROWSER记录。
