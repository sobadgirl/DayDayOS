---
_id: 01MA13XNNTA021BV
---
# 项目中选择 BOT 与重新发现：App 接线

2026-11-18。App、草稿迁移和普通/沉浸接线由统筹实现；目录 API/hook 与选择器分别由独立 Agent 实现。记录对应最终全量之前的冻结源，真实首发/浏览器另行登记。

## 改变的用户行为

项目新草稿在现有身份位置选择 BOT，固定项目目录和文件 owner 不变。已有会话不显示该选择控件。“新建项目对话”沿用当前聊天 BOT；首次进入项目仍默认 owner。使用不同 BOT 时不新增成员、授权或项目绑定。

`prepareNewDraftRecipientChange` 只操作页面内草稿，按profile和项目scope定位两端。目标空时，在导航接受后迁移源文本；目标已有稿时明确确认恢复目标，源稿仍留原BOT。两端revision与认证generation均需保持，取消或迟到不能覆盖新编辑。现有首发迁移、命令/技能确认与会话runtime身份规则不变。

项目title选择器的目录来源只查其他真实BOT与原生root，显式动作才启动。App把读取行按原生profile+stored ID接入选择和资料fallback，不改变原生项目列表/owner计数/全局最近归组。新首发只在发现已经启动时刷新该来源；确认改名/删除同步当前查询缓存，避免旧页复活。离开重入后的发现不依赖当前selected项或私有绑定。

普通与沉浸共用`chatIntegration`和`projectHistory`。独立审查发现沉浸`visibleHistory.onSelect`未传回拒绝值；已返回原accepted结果，让dirty拒绝时选择器保持打开。此修正保留原路由守卫与面板目标。

## 定向结果与原失败

- [草稿检查](draft-targeted.json)与[日志](draft-targeted.log)：2文件22/22，包括新增4项空目标迁移、已有目标保两稿、两端编辑迟到和登录隔离；原有18项草稿行为仍通过。
- [App首轮](app-first.json)与[日志](app-first.log)：57项中56通过，四项新增旅程均通过。唯一失败是旧测试明确要求从其他BOT聊天点新建后强制回owner，与本轮采纳的“保持当前接收者，可显式更换”冲突。没有把它称为夹具时序或生产bug；保留失败证据。
- 更新该旧测试为聊天BOT保持designer、项目owner仍default、新稿可选BOT；并新增返回原会话后旧稿保留、已有会话无换BOT控件的断言。其他隔离和零创建断言保留。最终[App57/57](app-targeted.json)与[日志](app-targeted.log)通过。
- 新App旅程覆盖：选BOT时文件编辑稿与固定目录保持、普通/沉浸入口一致；已有目标稿取消/接受不覆盖；首发后换另一会话、卸载App、清原chatSession路由，目标不在最近八条或owner历史，通过目录第二页重新发现并恢复相同profile/stored ID；另一root失败时已成功的同ID不同BOT候选仍可准确打开。
- 沉浸包装器的拒绝回执由UX真实组件接线回归验证，见[picker实现记录](picker-implementation.md)。完整最终结果见[全量](full-tests.json)、[类型检查](typecheck.log)与[构建](build.log)：86文件1130/1130；重叠定向不相加为覆盖率。

以上测试使用隔离替身，不能当作实际创建、消息回读或浏览器操作。测试中第二页会话不在初始100条和最近八条，阻止“当前项临时显示”冒充项目内可发现性。
