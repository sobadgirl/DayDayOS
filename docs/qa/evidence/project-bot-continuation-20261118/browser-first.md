---
_id: 01MA13XNPFGWS3GM
---
# 首批真实旅程与发现（修复前版本）

本记录对应 [226 文件源清单](source-manifest.json)、[独立版本审核](verification-audit.md) 的 `index-CitDHqiY.js` / `index-Cdqh7oIH.css`，不是后续焦点修复的最终版本。root 在 ego task space 16、preview 5181 操作；没有生产 mock、替换业务响应或在业务项目发消息。

## 专用对象和实际首发

通过 Hermes 原生 CLI 创建 default profile 项目 `p_bbc65722`，名称 `Hermes Lite 跨BOT验收 20261118`，唯一目录 `/private/tmp/hermes-lite-round08-qa`，无看板。未使用 `--use`。创建前后已有项目与 active ID 不变，见[基线](native-projects-before.json)、[创建回执](native-project-created.json)。这不是 Lite 提供项目创建能力的证据。

在项目的新对话输入唯一首发文本，再从“选择新对话 BOT”选 `assistant`（贴身助理）。文本完整迁移，owner 仍为 default，固定目录未变。只点击一次发送，原生创建会话 `local-3dd6b3496d937753eba33e200ed179da1e0bc284d4249499a78f0ba450461765`；回读 user 88、assistant 89 两条消息，回复为 `PROJECT_BOT_CONTINUATION_20261118`。请求明确要求不调用工具、不读取/写入文件；消息回读未出现工具消息。见[切换状态](draft-bot-switched-1280.json)、[首发与消息回读](first-send-live-receipt.json)、[首发截图](02-first-reply-1280.png)。

## 离开后重新发现

1. 先从标题选择器切到已有 default QA 对话，再“全部项目”，刷新页面，重新点击专用项目卡片。
2. 新进入地址无 `chatProfile` / `chatSession`，选择器仅有 default 项目对话；没有当前 assistant 入口。见[查询前](return-project-before-search.json)。
3. 明确点击“查找其他BOT对话”，新结果出现在“其他BOT在项目目录的对话”。见[查询后](return-project-discovered.json)、[截图](04-discovered-1280.png)。
4. 选择结果后恢复同 profile、同 stored ID 和原有两条消息；填写未发送的续稿，打开同一项目材料。见[恢复](rediscovered-session-before-focus.json)、[文件旁继续](continued-with-file-1280.json)。没有第二次模型发送。

[原生目录回读](native-directory-live.json) 返回 assistant 的这一条记录，`cwd` 精确为 QA 目录，没有 `project` 字段。查询 URL 记录有其他 15 个可读取 profile 的目录查询，以及一次 assistant 只读核验。目录发现不等于给会话新增项目关联。本轮真实数据只有一页，跨页、部分失败、同 ID 跨 profile 和最近八条外的覆盖来自隔离 AUTO，不冒充本轮 LIVE。

## 已有目标草稿的选择

在专用项目为 assistant 与 default 分别保留不同未发送稿，切换到已有 assistant 草稿时实际出现确认。取消后仍是 default 和原稿；接受后恢复 assistant 既有稿，再切回 default 读到原稿。没有覆盖、合并或发送。见[取消](draft-conflict-cancel-first.json)、[恢复目标](draft-conflict-restore-first.json)、[原稿保留](draft-source-retained-first.json)。随后通过输入框分别清空两份 QA 新稿，见[清空状态](qa-drafts-cleared-first.json)；后续 reload 还会清除非持久草稿缓存。

## 小窗口与未关闭的问题

1280×800 普通项目、1024×768 普通与沉浸、390×844 沉浸已观察。普通模式材料和讨论并排；390 时用文件/聊天面板切换。选择器没有页面横向溢出，候选标题、BOT/profile 与目录都在弹层内，关闭按钮可关闭并回到标题入口。截图及 JSON 分别见 [1024 选择器](06-picker-normal-1024.png)、[1024 沉浸](07-immersive-1024.png)、[390 文件](08-immersive-390.png)、[390 选择器](09-picker-immersive-390.png)。这些是仿真 CSS 视口，非实体 Mac/iPhone、软键盘或屏幕阅读器结论。

发现真实中断：选新 BOT 与选另一会话后，ChatView 重挂载使焦点落在 BODY。草稿/身份正确不能代替键盘连续性；[切换前后](draft-bot-switched-1280.json)与[历史恢复](rediscovered-session-before-focus.json)保留失败。本轮随后修复与复验，不把这批结果改写为最终通过。

另有 Escape 观察受限：`picker-escape-1024.json` / `picker-escape-390.json` 记录瞬时焦点，却没有证明弹层关闭；390 后续明确等待弹层移除超时。`page.press`、`keyboard.press` 与原生 CDP Escape 均观察到弹层保留，事件探针没有采到键事件，不能凭此确定应用或工具根因。保留[状态探针](escape-failure-observed.json)、[CDP 对比](escape-cdp-comparison-390.json)、[主 world 探针](escape-main-world-events.json)。关闭按钮有效；最终键盘结论须另记，不将上述瞬时焦点记录标为 Escape PASS。

一次自动化等待使用了错误按钮名“退出沉浸”，实际名称为“退出沉浸模式”；修正定位后观察到已进入沉浸。这是验收脚本定位错误，不记为产品缺陷。

本记录写入时专用会话/项目尚未清理；[旧 QA 消息基线](old-qa-messages-before.json)、[三文件基线](qa-files-before.json)已记录。清理及最终版本另行记录，不能以计划代替回读。
