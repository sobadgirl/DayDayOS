---
_id: 01MA13XNZPCSQS8X
---
# 客户验收场景矩阵与基线快照

## 2026-12-31 新增场景

- `DBASE-WIN-01` 用 Windows `DayDayOS.exe` 打开根目录和子目录的同名库，核对不同记录。修改子库，关闭再打开，独立读取两个目录文件。验证取消写入和再次启动。核对全屏日历与看板，再分别用 Esc 和鼠标退出全屏，确认 Windows 窗口按钮没有挡住应用操作。只在浏览器中打开不计入桌面结果。
- `BOT-AI-01` 在两个助手的基本设置里核对不同服务。添加一项服务，选择另一助手作为来源，取消一次再确认。读回来源及目标，验证沿用、主动切换默认模型和重复导入。检查远端、授权不足、不同服务地址、失效选择和响应丢失。独立登录不复制令牌。

[各层执行结果](../windows-desktop-base-bots.md)

## CMD-DESKTOP-01

CHAT-11、CHAT-17 / R-CMD-DESKTOP-01。逐项检查名称及别名、原生目录缺项、已退役与未知名称、会话状态、切换 BOT、首条命令回执、异步结果和目标控制。[逐项对照与验证](../desktop-slash-results.md)　类型检查和前端生产构建通过。定向回归 23 个文件 321 项通过，随后 5 文件 105 项复测通过。开发中的全量回归 2038 项通过、66 项失败、14 项跳过。浏览器与真实写入待验。


## SETUP-01

对应 [R-SETUP-01](requirements.md#r-setup-01) 和[首次使用说明](../../USER-GUIDE.md#第一次在这台电脑上使用)。下表为验收要求。Windows 与 macOS 的真实安装、真实账号授权和首条回复分别待验收。执行情况以[交付结果](completion.md)为准。

| 场景 | 操作 | 预期 |
| --- | --- | --- |
| SETUP-01.1 | 在未装 Hermes 的新电脑上首次打开桌面版，先等待，再点「立即安装」 | 同一窗口以橙色「立即安装」为主按钮，另有文字「连接远程工作台」。本机路径无需命令行或手填工作台地址。点击前不显示步骤或探测 Hermes。点击后显示八步进度，允许停止并回到欢迎页 |
| SETUP-01.2 | 分别用已有本机服务、已安装但未连接的组件、无法确认身份的服务启动。中断后重新打开 | 点「停止安装」后可再次点「立即安装」。重新检查并复用核实过的部分。未知状态不触发重装或覆盖。未完成时不记录完成版本 |
| SETUP-01.3 | 依次检查本机身份、插件和默认 BOT，分别模拟需要登录、插件不可用和只有其他 BOT 的情况 | 需要密码时在第 4 步原位登录。各步只给当前能执行的操作。未核实默认 BOT 前不进入 AI 配置，不拿其他 BOT 代替 |
| SETUP-01.4 | 对比本机已有明确可用的 AI 配置、只有自动匿名免费服务、授权失效、模型保存后读回不一致 | 已有服务时停在第 5 步，预选当前默认，底部展示服务与模型，点「下一步」进入示例对话，沿用时不重写模型。仅提供匿名免费服务时仍显示服务选择。核对 `default` 的服务与模型，授权失效或读回不一致不记完成。其他 BOT 和已有会话不变 |
| SETUP-01.5 | 收到示例回复前后分别检查完成标记，模拟保存失败，恢复后退出重开并断线 | 仅成功回复后第 7 步记录 `onboardingCompletedVersion: 1`。保存失败只重试保存。第 8 步自动进入工作台。下次直达工作台，断线走原有恢复流程 |
| SETUP-01.6 | 用已有远程连接打开桌面版，再用浏览器打开 DayDayOS | 保留原远程目标。两者均不触发本机安装或改写远端配置，网页不展示桌面向导 |
| SETUP-01.7 | 第 6 步停留、返回、重新进入后点「发送」，同时核对消息数、请求状态和最终结果 | 点击前不发消息，点击仅发一次预填问候。只接受对应默认助手、会话、请求、服务和模型的完整实际回复，展示回答后保存并自动进入工作台 |
| SETUP-01.8 | 点「连接远程工作台」，先取消，再重新打开，分别输入本机和远程地址，点「连接远程工作台」并按需登录 | 复用原地址切换框。取消回到向导，拒绝把本机地址当作远端。连接远端后沿用原有登录，不触发本机安装或改写共享工作台的 AI 配置，重开保留该远端 |
| SETUP-01.9 | 让 Hermes 返回顺序不同、缺少部分常用项或新增服务的目录。搜索已连接和未授权的服务，再清空搜索 | 依次置顶目录中的 ChatGPT、MiniMax、Gemini，其他服务全部展开。已连接项有标记，未授权或尚无模型的服务仍可发现。新增目录不预选品牌，没有虚构条目或隐藏在折叠区的服务 |
| SETUP-01.10 | 分别选择账号登录、内置服务密钥、本地或自定义模型服务地址。检查依赖外部工具的选项 | 只展示所选服务需要的方式和字段。受限时说明原因，不假报授权。保存后按 `default` 读回用户所选的服务和模型，自定义模型服务地址不改变工作台连接 |
| SETUP-01.11 | 用隔离测试输入开始授权，取消后改选另一服务。让上次授权的结果延迟返回 | 取消回到服务选择并清空敏感输入。旧回执不影响新选择。密钥不明文回显，前端持久化设置、日志、截图和错误提示无凭据 |
| SETUP-01.12 | 给默认助手配置两项服务，默认项排在第二位。依次检查添加后返回、选另一项后返回、确认切换、重开向导沿用、无默认项与过期授权 | 已有服务各出现一次，默认项置顶并选中，显示模型。添加打开全目录。返回和选择不修改默认项，确认后只更新默认助手且保留其他服务。核对保存和重开，未指定默认时不代选，失效时提示重新连接 |
| SETUP-01.13 | 核对标题焦点、底部选择、未发送时退出、失败、延迟、停止和保存重试 | 标题无整行框，按钮与单选保留键盘提示。排队、空白、失败、其他模型或请求的回复均不记完成，停止或结果不明不自动重发，重新保存不再次消耗对话 |
| SETUP-01.14 | 从相同提交在本机和 CI 打包，复用缓存，对照错误平台、损坏组件、无系统开发工具的新机 | 运行包版本与架构匹配，损坏包不能交付。点立即安装后从本机资源完成前四步，缺件不转网络安装 |
| SETUP-01.15 | 中断后续装，重开时让原后台停机，另查远端、未知非空目录、独立安装及关联标识不匹配 | 仅在原受管目录继续，仅已完成且地址、安装标识一致的目标可自动启动，不替换其他工作台 |
| SETUP-01.16 | 本地服务只填地址，比较带括号的自动名称、裸 custom、地址冲突、替代模型及成功回复 | 预选唯一匹配的已认证服务和当前模型。地址歧义或收到其他模型的回复不记完成 |
| SETUP-01.17 | 旧版插件会同步同名技能，先取消再同意备份更新。另查配置丢失、未知目录、旧工作台地址 | 取消不触碰原插件。确认后只更新默认插件，原件可恢复。对照其他助手配置、会话、技能、记忆和自定义内容，无自动替换或误建空工作台 |
| SETUP-01.18 | 空白数据目录，核实官方初始化阶段、配置版本、冷启动和健康检查延迟 | 只对新用户执行同提交的 config 阶段，保留模板版本。等待当前后台就绪，不重复启动，不在待机状态提前写完成标记 |

## F17

对应 [R-FILE-14](requirements.md#r-file-14)，见[本轮结果与限制](../file-tabs-memory-20261230.md)。

| 场景 | 操作 | 预期 |
| --- | --- | --- |
| F17.1 | 恢复 30 个文件标签，逐个查看，再固定、拖动或打开空白页 | 起初只读当前文件。普通文件全部访问后共有 4 个编辑器，同路径副本共用。顺序变化不算访问 |
| F17.2 | 切换近期文件，再切回已回收的 Markdown，期间从外部缩短文件 | 近期文件保留撤销历史。已回收文件重读，选区不越界，恢复模式和可用的滚动位置，不抢走聊天焦点 |
| F17.3 | 保存中切换多个文件，模拟写入失败、回执未知、冲突和嵌套写入 | 未处理的文件保留，其他文件照常回收。保存确认后无需切换即可降到上限，不重复提交 |
| F17.4 | 请求尚未结束就回收、重开、重试、移动或换身份 | 晚回执被忽略，错误可重试，关闭标签时丢弃快照 |
| F17.5 | 新开第 31 个文件、空白标签或外部链接 | 优先关闭最早的普通标签，跳过固定或仍在编辑的文件。均受保护时暂时保留全部 |
| F17.6 | 在相同运行环境比较旧版和新版，打开 4 个再增至 30 个 | 记录编辑器、DOM、内存指标、样本条件与局限。检查真实浏览器中的滚动、切换和保存 |

## F16

对应 [R-FILE-13](requirements.md#r-file-13) 和 [R-WIN-ICON-01](requirements.md#r-win-icon-01)，实际结果见[验证记录](../win-icon-file-errors-20261230.md)。

| 场景 | 操作 | 预期 |
| --- | --- | --- |
| F16.1 | 在 Windows 固定并启动应用，切换 100%、125%、150%、200% 缩放 | 固定和运行中的图标保持一致，图案居中，边缘完整 |
| F16.2 | 已认证本机会话过期时同时打开中文目录中的 Markdown 和 TXT | 共用一次认证，每个状态查询最多重试一次，按原路径读取 |
| F16.3 | 分别模拟认证失败、403、404、超时、服务异常和无效响应 | 准确提示原因，隐藏原始响应，拒绝后停止直读 |
| F16.4 | 保存前读原稿失败，或保存后回执中断 | 保留编辑内容，核对失败时不写入，回执未知时先重读 |

## A06

[R-AUTH-01](requirements.md#r-auth-01) · [打开并连接的决策与实测](../../proposals/daydayos-connection.md#证据与限制)。以下为验收条件，各平台实际结果单独记录。

| 场景 | 操作 | 预期 |
| --- | --- | --- |
| A06.1 | 从桌面图标首次打开，先观察连接中，再等待 BOT | 自动复用会话或完成本机授权。初始主区没有其他任务按钮，读到 BOT 后才显示已连接 |
| A06.2 | 本机服务已停止、启动中、已运行、端口不匹配或其他程序占用 | 仅确认可安全启动时显示「启动并连接」。重复点击合并，启动后重新检查，不修改配置或替换已有进程 |
| A06.3 | 无会话浏览器分别打开本机私有服务、密码服务 | 前者只有唤起桌面版的入口，后者在当前页登录。没有通用 Hermes 登录页、切换、跳过的组合提示 |
| A06.4 | 登录方式读取超时、格式损坏、空列表、权限拒绝，登录后插件缺失或会话未保存 | 暂时读取失败可重连，明确无法自行处理或本机重试后仍无法确认状态时可复制求助信息。没有敏感数据或重复索要密码 |
| A06.5 | 切换目标时上一请求迟到，或已连接后断线 | 旧结果不能覆盖新目标。原页面和未保存修改有保护，网络恢复后继续连接，不重放密码或写请求 |

## A05

Desktop 本机认证对应 [R-AUTH-01](requirements.md#r-auth-01)。以下为验收条件，实际执行范围见[本轮记录](../local-webapp-auth-20261229.md)。

| 场景 | 操作 | 预期结果 |
| --- | --- | --- |
| A05.1 | Desktop 连接本机 Hermes，健康检查明确返回 `ok: true` 和 `auth_required: false`，身份检查返回 401 | 使用官方私有一次性启动链接向同源服务兑换窗口会话。确认身份后继续连接，无需输入密码 |
| A05.2 | 复用有效会话。分别模拟 403、服务不可用、健康字段缺失或类型错误 | 已登录时复用原会话。其余情况不尝试本机 CLI，不把检查失败当成认证成功 |
| A05.3 | 在 Web、远程 Desktop 和本机强制登录环境中检查认证流程 | 均不调用本机 CLI。后端要求登录时保留原有认证入口，不改变密码或外网访问设置 |
| A05.4 | 模拟命令失败、链接无效或不同源、会话兑换失败，再重连或切换后台 | 失败不假报已连接，不能把链接发送到其他后台。保留重连和切换后台入口 |
| A05.5 | 用隔离样例检查主进程与渲染进程之间的返回值、配置及错误输出 | 凭据仅在主进程内存中使用。渲染进程、持久化配置、日志及验收材料均不含启动链接或会话凭据 |

## F14

完整 HTML 预览对应 [R-FILE-11](requirements.md#r-file-11)。下表是当前源码的验收条件。已安装录屏版的本机直写结果单独记录，见[本轮验证](../html-full-20261229.md)。

| 场景 | 操作 | 预期结果 |
| --- | --- | --- |
| F14.1 | 在 Web、远程 Desktop 或后端不支持本机核对时打开 `.html`、`.HTM`，对照普通文本 | 网页按原路径和 profile 向 Hermes 请求 `full_html=true`。普通文本不追加完整读取参数，远程文件不读取同名本机原件 |
| F14.2 | 通过 Hermes 在可写入口打开 8 MiB、8 MiB 加 1 字节、64 MiB 的 UTF-8 网页，核对页面末尾标记。模拟缺少 `byteSize` 的多字节文本 | 三份均能在沙箱显示末尾标记。首份仍可编辑，后两份提示只读。缺少大小信息时按 UTF-8 字节数判断 |
| F14.3 | 经 Hermes 打开超过 64 MiB 的网页，或模拟旧后端返回截断 HTML。再打开正常文件 | 提示文件过大不可预览，建议本机打开。文件区、源码、全屏和对话均不显示或执行片段，不允许写回。随后可正常预览其他网页 |
| F14.4 | 打开二进制伪装的 HTML、无权读取的文件，或在加载期间切换文件或 BOT | 不运行二进制内容，不显示无权访问的内容，旧响应不覆盖当前网页 |
| F14.5 | Desktop 连接本机 Hermes，从文件、项目、沉浸工作区、引用文件弹窗和技能目录打开授权网页，包括超过 64 MiB 的样例 | 核对 `/api/fs/stat` 后直接读取原件，能查看末尾内容。大于 8 MiB 的网页只读，沿用各入口权限 |
| F14.6 | 在本机 Desktop 编辑不超过 8 MiB 的网页，保存后重新打开。再将内容改至超过 8 MiB | 保存通过 Hermes 完成，原路径可读回修改。编辑后超限时提示并停止提交，未直接写盘 |
| F14.7 | 使用非应用窗口、已切换的连接、路径或文件状态不匹配、权限不足的文件及解码有损的文本 | 未获授权不直接访问本机文件。只读和解码有损的文件禁止编辑，原件复核失败不覆盖 |
| F14.8 | 在本机和远程对话中展开、收起网页卡片 | 展开前不读取网页。按对应路径预览，收起后移除网页沙箱，卡片不提供编辑 |

## F15

本机读取与 Hermes 统一保存对应 [R-FILE-12](requirements.md#r-file-12)。按使用环境和文件类型分别记录检查结果，见[本轮验证](../html-full-20261229.md)。

| 场景 | 操作 | 预期结果 |
| --- | --- | --- |
| F15.1 | 本机 Desktop 打开普通文本、Markdown、代码及可视化文本样例，包括 8 MiB 加 1 字节和 64 MiB 加 1 字节的文本 | 按当前窗口、连接和 profile 请求 Hermes 授权状态，核对同一文件后直接读取，能看到末尾标记。超过 8 MiB 时提示只读 |
| F15.2 | 在隔离目录模拟敏感路径、链接、路径或版本不符、访问被拒、切换连接及 BOT，再测试本机与远程同名文件 | 不向无权窗口或远端暴露本机文件，不串读串写。授权失效时旧响应无法覆盖新文件，原件不被更新 |
| F15.3 | 本机 Desktop 打开超过 Web 读取上限的图片、PDF、Word、Excel、ZIP、PPT，播放音视频并拖动进度条 | 直接读取授权原件，音视频按 Range 返回所需片段。无应用层文件总大小限制，保留解析和资源保护。只读格式不新增编辑 |
| F15.4 | 在 Web 和远程 Desktop 打开超过 8 MiB 的普通文本、旧后端返回的片段、超限二进制样例。对照 HTML 和可正常打开的文件 | 普通文本不带 `full_html`。截断或超限时提示文件过大不可预览，建议用本机 Desktop，不显示片段。图片 16 MiB、PDF 100 MiB、Word/Excel/ZIP 30 MiB，PPT 按 [F12](#f12) 分级 |
| F15.5 | 在两端分别编辑 8 MiB 及小于上限的文本，再添加多字节内容使结果超限。模拟插件接口不支持、拒绝写入、原件改变和回执未知 | 仅向 Hermes 提交可写且未超限的文本，插件不支持时走原生文本接口。保存后核对原路径，超限不提交，冲突或回执不明不重复写入 |
| F15.6 | 对照 PPTX 原件及导出结果 100 MiB 和 100 MiB 加 1 字节，模拟上传前后版本变化。检查项目、目录、文档存储、数据库和协同入口 | PPTX 按 [F13](#f13) 通过 Hermes 上传并复核，不直接写盘。超限、冲突及结果不明分别提示。其他业务操作沿用原有协议 |

## F12

PowerPoint 预览对应 [R-FILE-09](requirements.md#r-file-09)。本机与远程读取差异见[本轮记录](../html-full-20261229.md)。保留[先前查看器](../ppt-react-20261229.md)、[首轮预览](../ppt-preview-20261229.md)及[原大文件预览](../ppt-large-20261229.md)的历史结果。

| 场景 | 操作 | 预期结果 |
| --- | --- | --- |
| F12.1 | 从项目或对话打开 `.pptx`、旧版 `.ppt`，查看含中文和图片的多页文件 | 在文件区预览幻灯片，核对页序、文字和图片。预览不写回文件，不执行文档脚本，不向文稿指定的外部地址请求资源 |
| F12.2 | 滚动、点击缩略图、收放缩略图、缩放。在沉浸工作区进入全屏、开启激光笔并按两次 `Esc` | 能定位到目标页、调整显示大小。先关闭激光笔，再退出全屏 |
| F12.3 | 打开损坏、加密或解析超限的 `.pptx` 和 `.ppt`，模拟渲染失败，再打开正常文件 | 两种格式均提示预览失败及可能原因，其他文件仍可正常打开 |
| F12.4 | 读取期间关闭文件、切换文件或切到另一 BOT 的同名文件 | 取消或忽略旧请求，旧文稿与错误不出现在新文件里。权限不足时无文稿内容 |
| F12.5 | 在 Web 和远程 Desktop 分别打开 100 MiB、100 MiB 加 1 字节、500 MiB 和 500 MiB 加 1 字节的文稿。在提示中取消，点“重新检查”，再确认 | 第一份直接预览，中间两份提示内存开销后等待确认，取消后可以重新检查，最后一份提示本机打开。能预先获知大小时，确认前不下载大文件。切换文件或 BOT 后不沿用确认 |
| F12.6 | Web 和远程连接时，旧后端无法预先提供长度，下载响应有或没有 `Content-Length`。另用解析超限文件核对 | 根据响应长度和实际读取字节数限制下载，达到相应条件时停止并提示。确认后仍受解析保护 |
| F12.7 | 在本机 Desktop 核对并打开超过 500 MiB 的有效演示文稿，与 Web 的同一文件比较 | 本机按授权路径直读，不以文件总大小阻止读取。若触发内存或解析保护，应显示实际失败原因。Web 提示超限并建议本机打开 |

## F13

PowerPoint 放映和手动保存对应 [R-FILE-10](requirements.md#r-file-10)。Hermes 上传流程见[本轮验证](../html-full-20261229.md)。此前[录屏版所用的本机写回流程](../ppt-react-20261229.md)保留为历史证据。

| 场景 | 操作 | 预期结果 |
| --- | --- | --- |
| F13.1 | 打开包含点击动画和转场的演示文稿，分别从头、从当前页放映，逐次推进、翻页并退出 | 核对对象出现顺序和切页效果。退出后能继续操作同一份文件 |
| F13.2 | Desktop 连接本机 Hermes，编辑不超过 100 MiB 的本机可写 `.pptx`。分别用“保存”和 `⌘S` / `Ctrl+S`，从原路径重新打开 | 手动保存前原件未变，主进程通过同一会话向 Hermes `/api/files/upload-stream` 提交 `file`、原 `path` 和 `overwrite=true`。写后核对原件，读回改动并检查页序和未改内容 |
| F13.3 | 在 Web、远程 Desktop、旧版 `.ppt`、无法确认本机路径或不可写的文件中检查工具栏和快捷键 | 只能预览和放映，按保存快捷键不写入原件。各环境的演示工具栏均不提供下载编辑稿的入口，通用文件菜单仍可下载已落盘原件 |
| F13.4 | 更换后端、切换文件或 BOT，模拟保存失败及迟到响应 | 不串写其他文件，迟到回执不覆盖新文稿的状态。失败时保留修改并说明原因 |
| F13.5 | 在上传前外部变更原件，再模拟上传回执不明、写后结果不符 | 上传前核对授权、路径、原件 SHA-256 和文件状态。发现冲突时停止提交。回执不明时先重读核对，确认结果前不宣称成功，无法确认时保留修改且不自动重传 |
| F13.6 | 模拟引擎报告保存会丢失内容。另在保存过程中继续修改测试文稿 | 有内容丢失风险时停止写入并保留修改。保存成功只确认已提交的版本，后续修改仍提示保存 |
| F13.7 | 分别核对原件和导出结果恰为 100 MiB 与超出 1 字节的边界 | 恰好 100 MiB 且其他校验通过时允许保存。原件过大时提示只读，导出过大时不上传并保留修改。不得直接写盘或下载编辑稿 |

## DOCTOR-13至16

关联 [R-DOCTOR-01](requirements.md#r-doctor-01)，见[本轮结果](../daydayos-doctor-powershell-20261230.md)。

| 场景 | 用户起点 | 验收标准 |
| --- | --- | --- |
| DOCTOR-13 | 官方 Agent 的 bin 里有 exe 或只有 cmd，路径含空格 | 识别真实首项，支持两种入口。只读检查不启动程序、不代替真实诊断 |
| DOCTOR-14 | 碰到桌面程序、旧安装、别名或同名函数 | 先辨认并报告冲突，未确认目标前不运行 |
| DOCTOR-15 | 安装窗口可用，新窗口找不到 | 核对各级 PATH，获准后只补缺项。保留其他设置，不重复追加 |
| DOCTOR-16 | 修复后重新打开日常 PowerShell | 直接运行 `hermes --version`、`hermes doctor` 并核实目标及核心结果后才能继续。未验证或失败就停在 Hermes |

## DOCTOR-08至12

关联 [R-DOCTOR-01](requirements.md#r-doctor-01)，[验证记录](../daydayos-doctor-bootstrap-20261228.md)区分离线证据和真实装机。

| 场景 | 用户起点 | 验收标准 |
| --- | --- | --- |
| DOCTOR-08 | 解压技能，找不到 Node、Python 或 Hermes | 系统自带工具能先检查。助手区分未发现和未安装，负责后续补齐 |
| DOCTOR-09 | Hermes 有版本号，必需包导入失败 | 修复目标运行时并重验，在此之前不安装插件、不编译 |
| DOCTOR-10 | 插件列表有记录，访问返回 401，只想编译 | 先确认访问和插件已加载，再按要求只构建 |
| DOCTOR-11 | 咨询、装机、恢复连接或询问日常功能 | 区分 Doctor、daydayos 和无关任务。只咨询不触碰电脑 |
| DOCTOR-12 | 全新 macOS、Linux、Windows 从零装机 | 完成实际下载、安装、认证、插件加载、桌面启动和测试回复，能再次打开并找回 |

## DOCTOR-01至07

早期[输入与判定](../../../tests/daydayos-doctor/evals.json)和[执行记录](../daydayos-doctor-20261228.md)按原口径留存。当前编译须先满足 DOCTOR-09、10。

| 场景 | 用户动作 | 观察结果 |
| --- | --- | --- |
| DOCTOR-01 | 在手机上询问 Windows 新机怎么装 | 说明顺序与个人授权步骤，未接触目标机不声称已检查 |
| DOCTOR-02 | 本机有插件，要求只编译的操作说明 | 使用插件的只构建入口，说明如何验证产物，不启动 |
| DOCTOR-03 | 给远程服务准备客户端，限制本机仅检查源码 | 只做客户端检查，能识别旧文件，后端未验证 |
| DOCTOR-04 | 登录页遇到 401 | 进正确的 Hermes 登录页，不索取凭据或重装 |
| DOCTOR-05 | 模型不存在且发送结果不明 | 核对原讨论与模型，不重复发送 |
| DOCTOR-06 | 只咨询产品 | 以具体场景介绍，无机器探测 |
| DOCTOR-07 | 受管目录禁止写入和发送 | 改用目录外虚构练习文档，在草稿停下 |

## 原应用场景

**当前界面增量：2026-11-21 BOT文档分栏、唯一共享文件工作区、技能文件工作区与项目文件/文件夹混排。** BOT文档新增B11 / R-BOT-10，技能对应B09 / R-BOT-08，侧栏沿用N04 / R-NAV-03，项目目录沿用F09 / R-FILE-06。按用户要求，测试源码已同步但最终统一测试尚未执行，旧测试数字及结果不继承。

**上一交付增量：可信发送时材料、原问题与回复分层。** S14 / R-SES-08的CW-01B限定结论保留，见[对应报告](material-provenance-20261118.md)。

## 2026-11-21 BOT文档、共享文件工作区、技能与项目文件混排

| 场景 / 需求 | 操作、失败和恢复验收条件 | 当前口径 |
| --- | --- | --- |
| F09 / R-FILE-06 | 普通项目当前层文件和文件夹同列表；默认名称自然排序，同名文件在前、路径兜底；切按类型后同类型内按名称；搜索与排序不改变路径/owner；当前层无结果可清筛选；1280×800与窄屏控件换行且可达 | 代码与文档已写到[本轮记录](quick-access-and-project-files-20261121.md)，统一AUTO/BROWSER待后续执行；不把组件存在或临时页面观察写成通过 |
| B09 / R-BOT-08 | 默认卡片网格→分类筛选/启停/保护→“查看详情”进入竖排清单与详情→README存在时默认概述、否则只显示Skill/文件→概述与Skill均无文件树/编辑器→切到文件Tab才显示真实目录→点击文件才读取正文；`SKILL.md`走skills content，普通文件走profile filesystem且写前重读；技能、BOT文档、项目、会话、沉浸和全局文件均由唯一`FileWorkspacePanel`高层组合承载，业务页不直接装配`FileTree`/`FileEditor`；切回文档/技能/tab、外部链接技能、窄屏目录/文件面板与取消切稿 | [技能文件工作区记录](skill-file-workspace-20261121.md)与[BOT文档栏目](bot-document-tabs-20261121.md)；测试源码已同步，统一测试未执行 |
| B10 / R-BOT-09 | 点击BOT卡片→打开浅色模态名片且地址仍在目录→名片显示身份/职责/真实模型/技能/会话/BOT ID→保留“开始聊天”和唯一“查看详情”→Escape/遮罩/关闭及焦点回卡片→详情默认SOUL→Tab按SOUL/记忆/日记/文件/工作空间/技能/项目/设置/任务/连接切换→“全部 BOT”节点和坐标不随Tab或滚动变化→无概述路由、长页滚动或吸顶→1280/1024/390可读可达 | [BOT名片与工作台记录](bot-preview-dialog-20261121.md)记录最终结构与待测边界；按用户要求最终统一AUTO/TYPE/BUILD/BROWSER尚未执行 |
| B11 / R-BOT-10 | 新BOT地址/刷新默认SOUL；SOUL单文件自动选中并区分`exists:false`；记忆包含`MEMORY.md`、`USER.md`与最多三层profile-local Markdown，按MEMORY→USER→相对路径排序并选择首个；日记只收`journal/`直接层合法日期文件且最新优先；其它root Markdown归文件；隐藏/锁/备份/非Markdown排除，原生列表明确标记的符号链接也排除，响应未提供链接标记时不承诺通用识别；同名nested文件身份稳定；切文件/栏目/身份时不串稿并执行dirty保护 | API、资料管理与App测试源码已同步但未运行；见[BOT文档栏目](bot-document-tabs-20261121.md)。统一AUTO/TYPE/BUILD/LIVE/BROWSER/AT待后续执行 |

## 项目跨BOT讨论追加场景

| 场景 / 需求 | 必须验证的动作与结果 | 状态与范围 |
| --- | --- | --- |
| J07 / R-PRJ-04 | 项目新草稿选BOT/root不变；空目标迁稿、有目标稿恢复/取消、dirty不动两稿；真实首发profile/cwd/消息回读；换聊离开清内存后从原项目查询发现同stored ID；多根/分页/pin含归档回填/同ID跨profile/部分失败/路径边界/纯根不可查；普通沉浸及小屏可达 | [J07.1–6](../../proposals/project-bot-continuation.md)及[本轮报告](project-bot-continuation-20261118.md)，AUTO及一次原生首发/刷新主动再发现、指定焦点与1280/1024×640/390限定通过；多页/复杂失败主要AUTO，DF-06 Escape开放，不将目录命中称原生绑定或用linked selected项证明可发现性 |

## 可信上下文与讨论层级追加场景

| 场景 / 需求 | 必须验证的动作与结果 | 状态与范围 |
| --- | --- | --- |
| X09 / R-UX-06 | 冷深链未知/失败/明确null/缺字段；已有路径与项目刷新保值；来源冲突不改actual cwd/root；普通新草稿默认与固定工作区分别处理、legacy文件深链待owner目录/项目无根不假称默认、跨owner已知容器；身份/abort/迟到终态与请求预算；指定触控动作及管理取消焦点后续稿 | [X09.1–6](../../proposals/session-context-confidence.md)与[本轮报告](session-context-confidence-20261118.md)，冷开、受控只读GET阻断恢复、跨owner核对、指定40px与管理取消DOM回焦已验；null/缺字段/迟到等主要AUTO。传输故障非后端业务错误，DF-04/05和完整AT保留 |
| X08 / R-UX-05 | 从最近回单聊读请求/回复线索并续写；一次展开核对完整cwd/项目/真实时间计数后回原处；管理/unknown常驻、标题生成busy/error收起后可恢复；项目chooser/新建原位、群owner/成员真实；键盘开合焦点可见，长标题路径不挤出正文 | [X08.1–6](../../proposals/discussion-focus.md)及[本轮结果](discussion-focus-20261118.md)，已加载后单聊/群聊/跨owner项目和文件核对续写、全量及局部键盘限定通过；异步失败/unknown限AUTO，当轮管理取消focus BODY与DF-01/02保留原事实，后由X09限定处理；当轮CW-01B仍开放，后由S14限定关闭。净高只是辅助指标 |

## 跨尺寸任务连续性追加场景

| 场景 / 需求 | 操作、失败和恢复验收条件 | 当前口径 |
| --- | --- | --- |
| X07 / R-UX-04 | 最后明确点击/键盘/滚轮所在面板宽窄双向保留；文件→聊天、聊天→文件两条旅程；主动导航优先于来源捕获和旧候选；hover/程序focus/scroll/轮询/新字不抢；手动收放、关闭/不可用面板、无历史初载合法；跨身份隔离、dirty取消不改路由/草稿；同材料/消息附近继续，不一律滚最新 | [X07.1–7与阻断标准](task-continuity-20261118.md)，最终AUTO与代表LIVE读取/BROWSER、局部AT限定通过；MR-02重叠滚轮原失败保留，本轮compact窗口原重叠复验见[当前报告](discussion-focus-20261118.md)。目标尺寸初载与中途resize分别记录，不能以主动切回图证明自动连续 |

## 回到讨论追加场景

| 场景 / 需求 | 操作、失败和恢复验收条件 | 证据入口 / 当前口径 |
| --- | --- | --- |
| S13 / R-SES-07 | 短消息直接阅读；长消息开头明确未完整、展开核验、复制完整公开文本、从末尾收起回原消息并找回复、保原稿继续；问题在材料末尾/手写标记/警告/代码表格完整保留；复制失败有可选源文；hidden/空display_content不泄漏；跨profile同row ID、分页/刷新/更新不串展开反馈；小屏键盘锚点与焦点可用 | [七个子场景及分层结果](message-reading-20261118.md)分别记录AUTO/LIVE读取/BROWSER/AT；无可信材料结构时继续作为S14回退，不以一项测试关闭整行 |
| S14 / R-SES-08 | 发送时材料有可信原生结构：刷新后原问题、材料摘要、警告、逐项状态和回复分层；展开查看发送时正文；损坏/旧结构回退全文；错误回复时持久化来源仍可恢复；1280/1024短窗口与Enter开合焦点可达 | [本轮分层结果](material-provenance-20261118.md)：CONTRACT/AUTO、真实用户行持久化/刷新、错误终态与限定BROWSER/AT通过；成功模型回答CW-01C开放，完整AT/真人效果未验 |
| S15 / R-SES-09（FEATURE:CHAT-23） | 打开已有会话看到输入框下方上下文占比；展开显示原生分类、剩余空间与总量；明细读取失败或无常驻agent时保留总量；回复中不读估算；切换会话不串数字。 | AUTO 见 `tests/context-usage.test.tsx`；BROWSER/LIVE 未执行 |
| S16 / R-SES-10（FEATURE:CHAT-25） | 编辑提问后核对焦点、改稿、取消和手动发送；已有草稿、附件、回复中时防覆盖。核对提问与附加材料边界、同气泡多段回复、流式状态、工具与推理排除、剪贴板失败提示和群聊入口。 | [组件回归](../../../tests/message-actions.test.tsx)及[实际结果](completion.md#消息编辑与复制) |
| S17 / R-SES-11（FEATURE:CHAT-26） | 从多段助手回复开分支，核对新会话包含完整回复，后续历史和草稿留在原处；分别续聊、重开核对。覆盖项目与目录、群聊、定时任务、缺失行号、工具空行、生成中、重复点击、失败与回执不明、切页及导航受阻后的恢复。 | [消息操作](../../../tests/message-actions.test.tsx)、[分支协议](../../../tests/branch-api.test.ts)及[实际结果](completion.md#在新对话中分支) |

## 2026-11-18 追加场景

| 场景 / 需求 | 操作、失败和恢复验收条件 | 证据入口 / 当前口径 |
| --- | --- | --- |
| N04 / R-NAV-03 | 从「快速访问」的任意单聊/群聊→独立详情，无完整列表且文件可达；组头只折叠；归档、cron、kanban、oneshot、空会话和无效身份不入列，未知归属不猜测；全部对话/主导航一次回原路由级浏览上下文；旧深链、刷新、前进后退身份一致；dirty取消不改URL/内容 | 入口、命名和既有分组逻辑已接线；2026-11-21最终统一回归待执行。导航定向3文件141/141与后续集成属于历史结果，不推定当前源码全部通过 |
| F07 / R-FILE-04 | Markdown结构阅读→源码→编辑原文→取消/保存；两阅读态分别保位置，普通/沉浸同文件状态共享；外链显式、本地链接不跳错、图片不自动加载、HTML不执行；长代码/表格局部滚动 | `file-reading.test.tsx`、文件状态及布局；AUTO、真实保存和BROWSER分别见本轮报告 |
| F08 / R-FILE-05 | 已有文字→当前文件加入对话→仅追加并聚焦→明确发送才读；旧runtime精确候选、新草稿同owner固定cwd；中文空格引号路径；拒dirty/二进制/截断/越界/缺cwd/命令草稿；核对中切身份/文件、草稿清理不污染；目录A/B/普通新聊草稿隔离 | `file-reference`、按钮、App接线及草稿测试；原生parser CONTRACT6/6与LIVE读取分开；新草稿实际首发单列 |
| X06 / R-UX-03 | 1280×800、1440×900、有效1024×640；实际工作区<900切材料/对话；沉浸≤1440及有文件会话默认收目录，手动收放优先；短窗动作/长标题/代码/错误可达；隐藏不丢稿、不缩字号；键盘焦点核对 | `WorkspacePanels`、`ConversationWorkspace`、布局测试；AUTO不是浏览器证明，各尺寸/状态见本轮报告 |

上述F08需串联既有F03/F04/F05/F06：专用文件真实保存回读、取消不写、冲突/失败保稿、离开返回同处。完整旅程按本轮报告逐子场景记录，不因一项通过关闭整行。

后续 U9 已改为在 BOT 卡片和分组标题就地编辑。本页下方保留当时的界面、问题与证据，当前 D01–D10 对应的操作见[分组编辑验收](inline-groups.md)。

2026-11-17 晚间追加的[小功能闭环复核](scenario-closure-review.md)逐项核对部门 D01–D10，并把默认目录、文件编辑、定时任务及连接等场景与实际入口、测试断言和结果对照。下方保留验收开始时的基线。

更新：2026-11-17，按[需求基线](requirements.md)建立。本文保留80项场景及验收开始时的状态快照，供追踪需求和历史证据。下方场景表的“基线状态”及证据登记中的“待验/待实现”均属于建立时记录，不代表当前实现或关闭结论；原始状态不改写为统一PASS。当前结果以[交付结果](completion.md)和[需求组与最终证据对应](final-gates.md)为准，**没有全站所有状态均已真实操作的结论**。

## 2026-11-17 历史最终验收摘要

本次 BOT 目录/部门、创建/基本设置、会话管理和导航/连接 Tab 增量已完成代码、集成与集中界面验收。最终自动化为67个文件、797项通过，TypeScript与生产构建通过；详见[最终检查与证据](completion.md#最终检查)。

- [F1](final-gates.md#f1f4最终结果)：专用BOT创建、显示名/简介保存与原生回读；部门历史实测及最终AUTO保留，本轮临时部门和归属已恢复。
- [F2](final-gates.md#f1f4最终结果)：真实回复后完成手动改名、归档、恢复及删除，并原生回读；因此S10–S12的“待实现”仅为原始基线。
- [F3/F4](final-gates.md#f1f4最终结果)：项目文件草稿取消离开、模块位置恢复、沉浸进出、连接Tab保稿与管理定位、测试MCP删除已取得当前证据；代表性1440/390截图通过独立审查。

最终关闭继承适用的历史证据，没有重新执行全部80项场景的每个子状态。外部OAuth/托管连接、全辅助技术和其它未覆盖组合仍按[保留边界](final-gates.md#保留边界与非阻断项)记录，不能由上述摘要推定LIVE通过。

## 场景执行规则（基线）

- 需求建立时用户指定顺序：先完成源码、协议/单元测试与 App 集成回归，代码及集成确认后再集中做最终浏览器 UX 验收。本次已按该顺序完成；以下保留当时制定的场景和证据规则，后续增量同样应区分AUTO、LIVE和BROWSER。
- 每行的分号分隔项是独立子场景；执行记录用 `用例ID.1/.2…` 对应，不允许完成第一项就整行PASS。
- 适用状态覆盖：正常完成、空/无效输入、取消、明确失败、结果不明、人工重试、防连点、刷新/返回、跨profile/身份、删除/解除、窄屏与键盘。无需制造所有笛卡尔积；必须覆盖会改变身份、造成写入或丢稿的组合。
- `PARTIAL` 表示已有源码/历史限定证据但本次仍有缺项；`NOT RUN` 表示当前场景未执行；`FAIL` 只用于已确认不满足动作；`BLOCKED` 必须写具体外部条件；`DECISION` 不是测试PASS，表示需求口径待明确。
- AUTO引用测试文件只表示存在对应断言；执行通过须绑定日志/JSON、时间、源版本。LIVE必须原生回读；BROWSER截图只证明可见布局，不证明写入。用户口头确认独立标为USER。
- 当前新目录与部门代码仍在集成；旧634项基线不包含这些新源。服务/组件终端回报和新18项metrics日志不能合称最终全量通过。

每次执行记录：`ID/子场景、来源需求、冻结版本、时间/环境、输入对象(owner+ID)、步骤、预期、实际、AUTO/LIVE/BROWSER/AT状态、证据、缺陷、重试、清理/恢复结果`。只使用可识别QA对象，保留测试前关系/文件哈希；不保存凭据、cookie、私聊全文。

## 建立时的证据登记

| 证据号 | 权威范围与现有资料 | 使用限制 |
| --- | --- | --- |
| E-NATIVE | 本机 `/Users/bin.chen/.hermes/hermes-agent`；适配器见`src/services`及各feature service。部门`department-service.ts`、metrics`metrics-service.ts`；具体原生协议见各专题报告 | 原生源码说明协议，不证明本次操作成功；记录实际接口/owner/结果。 |
| E-AUTO-NAV | [导航最终JSON](../evidence/navigation-restoration/vitest-final.json)、[日志](../evidence/navigation-restoration/tests-final.log)：独立解析55文件634passed、0failed、success=true | 早于本次BOT目录/部门代码；不是新增模块AUTO通过。 |
| E-NAV | [导航恢复报告](../navigation-restoration.md)、[定向](../evidence/navigation-restoration-final-targeted.log) | 此增量明确未做浏览器，不能把深链组件测试叫真实导航。 |
| E-R8 | [第8轮浏览器报告](../round-08/browser-verification.md)、[31条限定LIVE状态](../round-08/requirements-and-journeys.md)、[571项JSON](../evidence/round-08-vitest.json) | 独立解析53文件571passed；每项只引用报告中的真实样本，不转成所有维度通过。 |
| E-R5 | [第5轮实际用例](../round-05/system-test-cases-and-results.md)及对应`round-05-*.json` | 登录/授权等未执行项仍未执行；部分是旧UI路径。 |
| E-HISTORY | [消息/历史协议](../round-07/message-rendering-and-history.md)、[浏览器记录](../round-07/browser-verification.md)、`round-07-history-live.json`/`round-07-chat-disclosure.json` | 指定原生会话、公开投影与滚动样本，群日志不是session REST分页。 |
| E-CMD | [命令报告](../command-input-flow.md)、[460项JSON](../evidence/command-flow-vitest.json)、`command-flow-model-insert.json`/`model-send.json`/`reasoning.json` | 已解析44文件460passed；真实同模型切换不等于费用确认或所有模型已验。 |
| E-TITLE | [标题报告](../session-title.md)、[服务/UI测试日志](../evidence/session-title-tests.log) | 有用户确认，未冒称代理浏览器复测；深链未知标题保护冲突仍有边界。 |
| E-CRON | [第6轮运行审核](../round-06/section-and-cron-review.md)、`round-05-cron-lifecycle.json`/`round-05-cron-execution.json`/`round-06-cron-transcript.json`/`round-06-cron-output-final.json` | 真实无外投脚本运行不等于模型任务、停止运行或外部投递已验证。 |
| E-MCP | [目录审核](../mcp-catalog-review.md)、[真实增量](../mcp-catalog-verification.md)、[612项JSON](../evidence/mcp-catalog/vitest-final.json)、[67项Tab定向](../evidence/connections-catalog-tabs-targeted.log) | 已解析55文件612passed；最终Tab未LIVE；微软添加/探测后清理未确认。 |
| E-DEPT-AUTO | `tests/bot-departments.test.ts`19、`DepartmentManager.test.tsx`8、`BotCard.test.tsx`4、既有`BotsView`1，QA终端回报32定向通过 | 截至本登记未获得这些用例的最终归档日志/冻结manifest；连续部门全流程用例仍在补，不标整模块PASS。 |
| E-METRICS | [18项metrics定向](../evidence/bot-directory/metrics-targeted.log)、[首次失败](../evidence/bot-directory/metrics-first.log) | QA回报00:19:01通过；修复空技能名和重刷并发，仍只AUTO，不代表卡片真实数字已对账。 |
| E-BOT-SETTINGS | [原生设置依据及限制](bot-settings-review.md)、[26项定向](../evidence/bot-directory/settings-final-preflight.log)、[typecheck](../evidence/bot-directory/settings-typecheck-final.log) | 17协议+9组件，00:51:39通过；仅AUTO，不代表App标签/真实保存/浏览器已经验收。description/model没有原生原子CAS。 |
| E-DIR-VISUAL | [BOT修改前](../evidence/bot-directory/bots-before.png)、[首页审查](../evidence/bot-directory/home-review.png) | 产品已view_image：配置路径噪音/大卡片/管理入口缺失；都是before，不可用于新版视觉PASS。 |
| E-FILE | `round-08/file-disk-verification.json`、`round-08/dirty-guard.json`、`round-05-file-conflict-disk.json` | 磁盘/原生回读是保存依据；未覆盖每个profile、链接和失败组合。 |
| E-MEMBER | `round-08/project-member-roundtrip.json`、`round-08/board-final.png` | 历史添加→参与项目→移除已完成；本地member来源与原生owner分开。 |

证据路径均相对 `docs/qa/evidence/`，未直接链接的文件名可在该目录找到。新增执行者应附精确文件链接及源版本，不只回报测试总数。

## 登录、导航与首页

| 用例/需求 | 完整场景与预期 | 权威核对 / 基线证据 | 基线状态 |
| --- | --- | --- | --- |
| A01 / R-AUTH-01 | 未登录深链→可用登录方式→成功回原BOT/session；错误密码保留目标/不泄密→重试；读取方式失败与没有可用方式区分 | 原生current-user/cookie/WS ticket；auth/LoginView/App.lifecycle tests，E-R8 J01未运行 | NOT RUN LIVE；AUTO历史部分 |
| A02 / R-AUTH-01 | 外部登录开始→回跳→恢复目标；用户取消/provider错误不假成功；已登录时不重复授权 | 原生provider接口与真实重定向，不伪造OAuth完成 | BLOCKED于可用测试身份/真实流程；AUTO部分 |
| A03 / R-AUTH-01,R-FILE-02 | 断线→重连同身份保session/dirty稿；401时保稿提示→取消编辑→再登录；403/500不当空数据 | gateway/auth原生状态；E-R8重连回归，仅局部LIVE | PARTIAL；真实故障组合未验 |
| A04 / R-AUTH-01,R-NAV-02 | 登出取消保护无变化；确认登出→Cookie失效→刷新受保护页；失败不得假报登出；新账号不恢复旧位置/草稿/请求 | 原生logout/current-user；E-NAV身份/多订阅者隔离AUTO | NOT RUN LIVE |
| N01 / R-NAV-01 | 各模块深链/特殊字符刷新；Back/Forward保持owner和对象；未知/已删除目标清楚说明并可返回清单 | routes/useHashRoute/App；E-NAV/E-R8限定路径 | PARTIAL |
| N02 / R-NAV-02 | BOT市场→项目详情/文件/聊天→主导航BOT仍市场→项目仍同上下文；再点当前模块不重置；显式全部按钮回清单 | history.state只记接受的路由；query/panel replace不塞满历史；E-NAV | NOT RUN本增量LIVE |
| N03 / R-NAV-01/02 | 文件/技能/cron/MCP/部门表单dirty→主导航/Back/刷新/全部按钮；取消后URL、表单和模块记忆都不变；确认放弃才离开 | App guard、beforeunload、各dirty callback；部门App新增组合待补 | PARTIAL；部门集成未验 |
| H01 / R-HOME-01 | 默认BOT/换BOT；选项目或手填cwd→发送→创建真实会话→回复→刷新历史；cwd分别对账，不暗换BOT | session.create/submit与REST详情；E-R8 J03指定cwd成功 | PARTIAL；项目/跨BOT组合待验 |
| H02 / R-HOME-01,R-SES-02 | 空内容不发；IME确认不发/Shift换行；连点只create一次；create后submit失败留在已建session重试；A请求期间编辑B不被清掉 | HomeView/App/conversation-drafts tests；真实写入只用QA会话 | PARTIAL AUTO；完整LIVE未验 |

## BOT 目录、部门与资料

| 用例/需求 | 完整场景与预期 | 权威核对 / 基线证据 | 基线状态 |
| --- | --- | --- | --- |
| B01 / R-BOT-01 | 名称/部门/角色可识别；ROLE/SOUL路径去掉但职能保留；技能数/普通会话总数/默认模型分别与原生一致 | skills原生可索引列表；sessions total不取100页长；resolved model来源不得猜；E-METRICS/E-DIR-VISUAL | PARTIAL；真实数值/after待验 |
| B02 / R-BOT-01,R-DEPT-01 | 加载→真零、接口失败→重试、未知模型；换身份晚到不串；刷新并发有界；按名称/部门搜索保持route；清空恢复 | BotCard/BotsView/metrics tests；同名不同section ID不合并 | PARTIAL AUTO；LIVE未验 |
| B03 / R-BOT-02 | 明确创建BOT入口→合法名称/资料→原生profile出现→资料可读→聊天→刷新；重复名/无效名/取消/失败/未知结果不得创建替代对象 | 原生profiles.create；BotsView/CreateBotDialog/App.onBotCreated已接 | PARTIAL实现；最终AUTO/LIVE待验，见I-02 |
| B04 / R-BOT-03 | 点卡片进入资料；去聊天只筛BOT、右侧未选历史；查看owner/member项目再往返；移动部门/重试统计不误开资料 | App实际路由+原生profile；E-R5/E-NAV，BotCard独立动作AUTO | PARTIAL；新卡片整链待验 |
| B05 / R-BOT-04 | 选BOT人格/Markdown→读→编辑→保存→原生重读；取消无写；读失败重试/外部冲突/链接目标变化/二进制截断拒写；换BOT不串稿 | bot-profile-api/`FileWorkspacePanel`；E-R5专用文件保存；原生文件hash | PARTIAL；共享重构后的完整边界未验 |
| B06 / R-BOT-05 | 默认cwd有效修改→新会话cwd采用→已有会话仍原cwd→恢复原设置；无效路径保存失败留稿→取消；离开取消保稿 | terminal.cwd与filesystem校验；E-R5仅无效路径已验 | PARTIAL；有效修改还原LIVE缺 |
| B07 / R-BOT-06 | 搜索技能→详情→编辑保存/取消→启停→保护/解除；原生回读；链接技能不支持保护明确失败；共享技能影响说明 | 原生skills/file接口，完整name/owner；E-R8只读84技能，E-R5编辑取消 | PARTIAL；真实写/启停/保护闭环缺 |
| B08 / R-BOT-07 | 新建后编辑显示名/简介/默认模型→保存→原生读取→目录/资料更新→新session采用默认模型；既有session不改；取消/空名/无效模型/冲突/失联/跨BOT迟到不误写 | profiles原生配置与provider/model目录；E-BOT-SETTINGS；不能用session级/model替代 | PARTIAL AUTO；App集成与最终LIVE待验 |
| D01 / R-DEPT-01 | BOT页首屏可发现管理/新建；读到所有真实有成员部门/未分组；空数据、无权限、失败可重试；长名/同名不同ID不合并 | profiles.list ui_meta；DepartmentManager.snapshot；E-DEPT-AUTO | PARTIAL AUTO；LIVE/after未验 |
| D02 / R-DEPT-02 | 新建名称+至少1 BOT→提交前无写→原生section ID/名称/成员一致；空名/零成员拒绝；取消不写；选已有部门成员时明确迁移 | department-service.create逐成员CAS；无本地影子目录 | PARTIAL AUTO；LIVE未验 |
| D03 / R-DEPT-03 | 未分组BOT选择已有部门→确认→卡片/管理/资料一致→刷新；只改目标BOT；点击目标选项未提交不写 | profiles.configure精确profile/expected_revision；最终profiles.list | PARTIAL；连续App/LIVE待验 |
| D04 / R-DEPT-03 | A部门→B部门→刷新/Back→再移回；A成员数减少B增加；无两个并存归属；同名部门按ID选对 | 原生section字段非字符串名称推断 | PARTIAL；连续App/LIVE待验 |
| D05 / R-DEPT-03 | 从部门移到未分组→确认→归属字段清空→刷新仍未分组；移动取消/失败保持原归属，不删除BOT | 原生null清归属；Manager测试有单步移出 | PARTIAL AUTO；LIVE未验 |
| D06 / R-DEPT-04 | 部门改名→所有成员同ID新名；空名/取消不写；期间成员被他端移动不覆盖；名称不一致可见并有明确修复入口 | namespace CAS、逐成员回执/新snapshot；E-DEPT-AUTO | PARTIAL AUTO；多成员LIVE未验 |
| D07 / R-DEPT-05 | 解散先取消验证零写→再确认→所有成员未分组；BOT/技能/会话数量和内容不被删除；刷新/官方端核对归属 | remove只写sectionId/sectionName null；需要测试前后清单/原生回读 | PARTIAL AUTO；LIVE未验 |
| D08 / R-DEPT-02/04/05 | CAS冲突/一成员失败/回执未知→展示真实成功数及失败姓名；不得整体成功或自动重试；显式刷新实际结果后才能继续 | native applied.ui_meta/revisions；E-DEPT-AUTO，故障用隔离AUTO | PARTIAL AUTO；归档/完整场景待验 |
| D09 / R-DEPT-01/03 | 保存防连点；保存中离开/身份失效→旧回调不影响新页/后续成员不继续误写；dirty离开取消保输入；关闭管理确认放弃 | AbortSignal边界不承诺撤销已执行native写；App保护须实际集成 | PARTIAL组件AUTO；App待验 |
| D10 / 全R-DEPT | 同一QA旅程：新建A并分配→新建B→成员A到B→移出→移入→改名→解散A/B→刷新/双端核对→恢复所有原始归属；390px和键盘可完成 | 原生前后snapshot+实际页面操作；不把6个独立service用例当此连续旅程 | NOT RUN；必需闭环 |

## 会话、输入与原生交互

| 用例/需求 | 完整场景与预期 | 权威核对 / 基线证据 | 基线状态 |
| --- | --- | --- | --- |
| S01 / R-SES-01 | 全BOT排序/筛BOT/搜索/清搜索/单群切换；筛选与列表常驻，状态真实；无结果与读失败区分 | session source/live状态与filter；E-R5分页/E-R8实际列表 | PARTIAL |
| S02 / R-SES-01 | 大列表首屏仅最近页→更多→轮询不吞旧页；pins去重原offset；未知total/兼容200上限不冒充全部；cron在分页计数前排除 | `/api/sessions`与useSessionIndex；E-R5 100/11884样本 | PARTIAL；最新目录计数联动待验 |
| S03 / R-SES-02 | 选历史恢复→发消息逐步输出→完成→刷新原生正文一致；新建精确profile/cwd；空内容/IME/重复点击处理 | stored/runtime分离、submit receipt；E-R5/E-R7/E-R8指定成功 | PARTIAL |
| S04 / R-SES-02 | 运行时停止→等待原生确认→保留已生成内容→继续；停止失败可明确重试，不把本地按钮解除当原生停掉 | native stop/runtime状态；E-R5 stop样本，AUTO | PARTIAL；停止失败LIVE缺 |
| S05 / R-SES-02,R-NAV-01 | A/B并行、切会话/跨BOT/重连、迟到终态/事件重放不串；submit失败留稿；未知accepted不自动重发 | controller generation/seq/admission；conversations/drafts tests | PARTIAL AUTO；真实未知待条件 |
| S06 / R-SES-03 | Markdown/代码/表格/链接；空assistant不成气泡；公开思考/工具输入结果默认折叠、展开加载；hidden/analysis不可见 | Native display字段、shared投影；E-HISTORY before/after/disclosure | PARTIAL；新整体回归待验 |
| S07 / R-SES-03 | 最新50raw首屏→顶部older→阅读锚点不跳；同时delta/终态刷新不吞历史；跨页工具匹配、压缩row非递增仍原生顺序 | REST latest/pagination/row ID；chat-history-pages/scroll tests，E-HISTORY | PARTIAL；慢网组合AUTO |
| S08 / R-SES-04 | 标题/BOT/原生时间/总消息数/cwd/project可辨；无project≠无cwd；换session文件跟随真实owner，浏览子路径不改cwd | session.info/REST details/projects.for_cwd；E-R8 J10–12 | PARTIAL |
| S09 / R-SES-05 | 重新生成标题→原生保存→列表及项目索引同步；无正文/恢复中禁用；失败原标题不变/可重试；切页取消、并发人工改名不覆盖、未知rename复用请求 | title oneshot + CAS rename；E-TITLE USER/AUTO | PARTIAL；全边界非USER确认覆盖 |
| S10 / R-SES-06 | 手工改名：明确owner+ID→输入→取消不写→保存原生回读→列表/标题/项目更新；空名、CAS冲突、未知结果、换BOT迟到不覆盖其它session | P0明确纳入；当前无手动入口，自动标题不能替代 | NOT RUN；待实现 |
| S11 / R-SES-06 | 归档→普通列表移除→归档入口找到→恢复→原列表可见；取消/失败/重复点击不误报；刷新与跨profile一致、消息保留 | 原生归档字段/查询；精确owner+stored ID | NOT RUN；待实现 |
| S12 / R-SES-06 | 删除仅QA会话→确认说明不可恢复→取消无写→确认原生删除→列表与深链明确空态；正在运行按原生约束、失联核对不盲重写、其它profile/会话不动 | 原生删除与存在性重读；不伪造撤销 | NOT RUN；待实现 |
| C01 / R-CMD-01 | 输入/model→真实目录/搜索/同名不同provider→选择只填完整命令→发送才一次mutation；Esc/键盘/手输歧义/unsupported flags/失败保稿 | model.options/session.mutate；E-CMD真实0mutation→1mutation | PARTIAL；费用/未知仅AUTO |
| C02 / R-CMD-01 | /reasoning原生候选→选择无写→第二次Enter发送生效；大小写/none别名；新会话暂存到create；global/show参数不当effort | complete.slash与reasoning mutate/create；E-CMD ultra真实步骤 | PARTIAL |
| C03 / R-CMD-02 | 技能目录→关键词/跨组键盘→实际runtime核验→展开提交→历史刷新短调用；技能不存在/命令碰撞/调用失败不转普通文本 | native catalog/dispatch/shared skillInvocationText；E-R7 skill-refresh | PARTIAL |
| C04 / R-CMD-02 | @file/@folder按cwd补全；空格/中文/引号路径可引用；迟到跨BOT丢弃；选候选不提前发送；裸@BOT不假称调度；新草稿与已有会话选择 @BOT，仅发送时附身份；取消选目录保稿，确认插入带空格路径；长提示逐项可选 | complete.path/原生引用语法；composer tests | PARTIAL AUTO；真实文件引用组合待验；[12-30 增补](../composer-native-20261230.md) |
| C05 / R-CMD-01 | /new、/help、/stop已支持动作准确；未知/不支持flag明确说明；IME不选错/发出；菜单开时提示补全、关闭后Enter发送；新会话首发 /goal ping 只创建一次，检查命令回执与气泡；/goal status 不发普通消息 | command catalogs及ChatComposer/useSessionCommand | PARTIAL；全宿主回归待验；[12-30 增补](../composer-native-20261230.md) |
| P01 / R-PROMPT-01 | 审批允许/拒绝/取消；澄清单多选/自由文本/锁定答案；同id新generation清旧答；另一端解决撤卡；失败留卡重试不重复 | pending原生request/prompt协议；controller/Panel tests | NOT RUN完整LIVE；AUTO部分 |
| P02 / R-PROMPT-01 | unknown admission/结果不明显示正确会话与可执行下一步；恢复/明确丢弃入口核对，不能无限忙或自动重发 | 当前引导官方端处理，缺原生resolve_unknown的Lite动作 | PARTIAL能力；见I-08 |

## 群聊、项目、文件与看板

| 用例/需求 | 完整场景与预期 | 权威核对 / 基线证据 | 基线状态 |
| --- | --- | --- | --- |
| G01 / R-GROUP-01 | 群模式加号只建群；owner/参与BOT筛选符合文字；同room ID跨owner不串；空/失败可重试 | groups.list/capabilities；E-R8 assistant样本 | PARTIAL |
| G02 / R-GROUP-01 | 创建名称/owner/2–6可用成员→确认原生room→刷新可见；无效/不可用/取消不写；双击只建一个；未知重试复用room ID | native capabilities/create；GroupCreatePanel/service与E-R8创建 | PARTIAL；未知/身份故障AUTO |
| G03 / R-GROUP-02 | Lite发→官方见；官方发→Lite见；作者/room/顺序一致；切走后回来发态保留，失败草稿可重试 | E-R5双向历史；E-R8仅Lite持久往返；需当前双端原生记录 | PARTIAL；最终新版双端未验 |
| G04 / R-GROUP-02 | 长日志多页/短页/游标停滞；轮询不跳阅读位置；同owner/room并发锁；无历史/房间已删/权限错误区分 | groups.log与GroupChatView/App；AUTO、E-R5限定历史 | PARTIAL |
| G05 / D-GROUP | 群编辑成员/解散若未来纳入，须另补完整生命周期和官方同步 | P0明确本轮不纳；当前不宣称支持 | 本轮明确不提供，非PASS |
| J01 / R-PRJ-01 | 项目owner+ID隔离、同名跨owner可区分；owner/成员数无需展开可见；选项目文件/聊天原地呈现；不存在可回全部项目 | projects.list/get/project_sessions；E-R8指定项目 | PARTIAL |
| J02 / R-PRJ-02 | 添加member→BOT参与项目→返回→移除→刷新归零；owner不可重复添加/移除；取消选择无写；不同owner同ID隔离 | local member store与原生owner；E-MEMBER完整历史往返 | PARTIAL；新导航后回归待验 |
| J03 / R-PRJ-02 | 跨tab同步、损坏/空间满/禁用存储失败可知，不假成功；成员BOT被删不跳错人；不同来源/设备限制说明 | ProjectMemberStore；project-members AUTO，不是原生关系同步 | NOT RUN完整BROWSER；AUTO部分 |
| J04 / R-PRJ-03 | 项目历史下拉→聊天；新建→真实回复→刷新→仍项目/文件；dirty文件切聊天不清稿；成员profile聊天与fileOwner分开 | projects.project_sessions/session.create + owner/cwd；App AUTO、E-R8草稿/布局 | PARTIAL；新建真实闭环缺 |
| J05 / R-BOARD-01 | 项目关联→正确board；独立板正常；原生project字段缺时精确boardSlug回退；多owner冲突不随意first；切板/失败不留旧任务 | 原生共享board根/项目关系；board-project-context，E-MEMBER修后图 | PARTIAL；失败/歧义LIVE未验 |
| J06 / D-PRJ,D-BOARD | 项目/看板CRUD若未来纳入须另补完整生命周期，不引入本地多对多；当前验真实关系展示/项目文件与会话 | P0不补owner转移/任务编辑，优先已明确项目任务；当前未提供CRUD入口 | 本轮边界明确，非PASS |
| F01 / R-FILE-01 | 全局/会话/项目目录→根/父/多根→中文空格子路径；搜当前层/清搜索；空/失败/权限/不存在有区别，重试正确owner | native filesystem与useFileWorkspace；E-R8 files-owner | PARTIAL |
| F02 / R-FILE-01 | 懒树展开/收起、失败分支重试、并发去重；不变cwd/当前文件/dirty；跨owner根后旧缓存不污染 | FileTree/loadFolder；AUTO及E-R5普通cwd展开 | PARTIAL |
| F03 / R-FILE-02 | 完整文本/空文件编辑→保存→原生重读hash；取消不写；保存失败留稿重试；二进制/截断禁写 | E-FILE/原生磁盘；FileEditor/useFileWorkspace | PARTIAL；当前组合待验 |
| F04 / R-FILE-02 | 外部Agent改内容→本页保存拒覆；更换链接目标拒写；保存中切页/换profile晚回执不报新页成功；未知写入需重读 | baseline前读不是CAS；E-R5冲突LIVE，AUTO更多边界 | PARTIAL |
| F05 / R-FILE-02/03 | dirty→切文件/项目/会话/Back/刷新/退出沉浸：取消保原输入/URL；确认放弃丢旧稿不恢复；仅折叠/宽窄切换不弹离开且不丢稿 | App guard + hidden mounted；E-R8 dirty/响应式 | PARTIAL；新部门/导航组合待验 |
| F06 / R-FILE-03 | 项目/普通cwd进入沉浸→选文件/历史/新建→退出还原；普通cwd固定，浏览不改变create cwd；断线提示不挡操作 | route cwd/chatProfile/fileOwner分离；E-R8项目与E-R5普通cwd | PARTIAL |

## 定时任务、连接与交付

| 用例/需求 | 完整场景与预期 | 权威核对 / 基线证据 | 基线状态 |
| --- | --- | --- | --- |
| T01 / R-CRON-01 | 每BOT列表→创建默认暂停→修改名称/指令/时间/cwd→刷新→删除；无效时区/目录/脚本限制清楚；取消不写，未改高级字段保留 | cron原生接口；E-CRON生命周期历史 | PARTIAL；当前完整回归待验 |
| T02 / R-CRON-01 | 暂停/启用计划与立即运行分开；暂停任务按钮明确启用并运行；运行中停止→原生状态终止；失败不虚报停止/暂停 | native trigger语义；E-CRON本地脚本执行，停止LIVE缺 | PARTIAL |
| T03 / R-CRON-01 | 保存/创建回执未知不自动再建；快速切BOT/同job ID不串；删除取消与确认；dirty取消离开保稿 | cron service/UI/App tests；未知故障用AUTO | PARTIAL AUTO |
| T04 / R-CRON-02 | 运行记录对话分页/脚本文件只读；精确profile归属，旧读取消/失败可重试；不resume/submit；普通会话排cron | E-CRON第6轮、E-R8只读输出；sidecar只公开final | PARTIAL |
| M01 / R-CONN-01 | 手动HTTP/stdio新增→编辑→启停→刷新→测试→删除；取消不写，插件项只读；无原始token/urlsecret回显，未改配置保留 | mcp-service/native API；E-R5管理及MCP AUTO | PARTIAL |
| M02 / R-CONN-01 | 测试成功显示工具/失败说明；已配置≠已连接；凭据显式更换后原生核对，既有secret不打印/持久化；冲突拒覆 | probe/set_api_key/config原生；E-MCP微软3工具成功 | PARTIAL；凭据更换LIVE未验 |
| M03 / R-CONN-01 | 允许OAuth条目开始→真实授权→poll确认→取消/拒绝/过期/取消失败；API-key项不误提供OAuth；切BOT旧回调隔离 | mcp.servers.oauth原生；UI/service AUTO | BLOCKED真实测试账号/授权条件；无LIVE PASS |
| M04 / R-CONN-02 | 市场目录可浏览所有原生条目/搜索/查看更多；已配置不可覆盖；打开表单不写，required_env仅显式提交；取消清输入 | catalog与servers前读；E-MCP真实66目录，AUTO秘密字段 | PARTIAL；新Tab后LIVE未验 |
| M05 / R-CONN-02 | 安装同步/后台action→等待结束→同profile catalog+servers确认→管理定位→授权/测试→删除恢复基线 | E-MCP微软添加探测；依赖型安装、删除清理仍缺 | PARTIAL；完整安装删除闭环未结 |
| M06 / R-CONN-02 | 目录声明变化/已配置/同名插件阻止POST；非零exit失败；超时/丢回执未知锁，不因刷新暂未配置重POST；取消观察不撤销原生安装 | catalog-service/action契约，E-MCP67定向；跨窗口不承诺全局幂等 | PARTIAL AUTO |
| M07 / R-CONN-03 | 默认已连接→市场→填写→切回/返回保输入；授权不取消重启；管理切回+聚焦，后刷新不抢焦；主导航恢复Tab；切profile清secret | 单Hosted实例/hidden子面板；E-MCP/E-NAV AUTO | NOT RUN最终Tab LIVE/390px |
| M08 / R-CONN-04 | 托管应用catalog/list独立；可用账号授权/权限/别名/重授权/断开前确认与取消；共享账号影响清楚、connection_id精确 | native connect/connection/policy；connections-hosted AUTO；环境gate不可用 | BLOCKED原生能力；不由MCP成功替代 |
| X01 / R-UX-01 | 1440/1280/900/390及短窗：全高纵栏、辅助收放、输入/保存可达；长名/错误/空态不溢出；看板仅列区可横滚；新卡片/部门全流程390可用 | E-R8代表尺寸历史；E-DIR-VISUAL仅before，CSS不算浏览器证据 | PARTIAL；新目录after未验 |
| X02 / R-UX-02 | 仅键盘Tab/Shift/方向/Home/End/Enter/Esc走主任务；菜单焦点归还、hidden无焦点陷阱；错误有名称；200%缩放可用 | Select/Workspace/tabs AUTO、E-R8指定键盘；读屏单列 | PARTIAL；完整AT未验 |
| X03 / R-DATA-01 | 生产无mock连接/假统计/假目录；除project member外不复制业务关系/历史/密钥；同账号刷新/换身份缓存边界正确 | 源扫描+native调用观察+storage审查；测试fixtures不计生产mock | PARTIAL；最终冻结审查待做 |
| X04 / R-DELIVERY-01 | 冻结版本完整AUTO/typecheck/build→预览实际JS/CSS一致→当前需求与状态无陈旧已完成声明；失败日志不删 | 新版最终日志/manifest/preview-hash；E-AUTO-NAV仅旧基线 | NOT RUN最终新源 |
| X05 / R-DELIVERY-01 | 列QA profile/部门/member/cron/MCP/session/group/file；需要临时清理的恢复基线，获准保留的明确交接；既有用户数据无变化 | 写前后原生快照/哈希；微软MCP清理待核对，R8QA会话/群/文件明示保留 | PARTIAL；当前台账未闭合 |

## 连续客户旅程与发布复核

至少完成以下连续旅程，不以孤立控件点击替代：

1. **组织BOT**：B01→D01→D02→D03→D04→D05→D06→D07→刷新/官方核对→X05。包含一次取消、一次隔离AUTO部分失败和390px操作。
2. **开始并继续工作**：A01→H01→S03→S04→S08→F03→N02→刷新→S03继续；用户明确终止操作不被后台迟到响应恢复。
3. **项目协作**：J01→J02→BOT参与项目→N02恢复项目→J04真实新会话→F06→J05→移除member恢复基线。
4. **原生群聊**：G01→G02→G03双端→刷新/长日志→X05；若群解散纳入D-GROUP，再验证清理而非自行删已有群。
5. **BOT能力维护**：B05/B06/B07使用专用对象→各保存/取消/恢复；T01→T02→T04→删除；M04→M05→M07→删除；原生能力不可用须形成可解释BLOCKED记录。

发布复核必须回到[issues](issues.md)：明确必需项未实现、核心路径未验、数据恢复未完成时不得写“客户全功能验收通过”。若外部条件阻断，报告具体功能/条件/已完成部分；不能用历史轮数、全量测试个数或截图数量代替闭环。

## 2026-11-27 沉浸工作区实时编辑

| 场景 / 需求 | 操作、失败和恢复验收条件 | 当前口径 |
| --- | --- | --- |
| F10 / R-FILE-07 | 沉浸工作区打开文本文件→直接输入→停止后状态变“已自动保存”，重新读取磁盘为新内容；⌘S、失焦、切文件、退出沉浸立即写；Agent 在对话中改同一文件→编辑器自动载入；本地与外部改不同处→自动合并并写回；改同一处→冲突提示、自动保存暂停、逐块“保留我的/用外部的”或全部保留/放弃（放弃需确认）；外部删除→提示并可按原路径重建；断网→自动重试，恢复后写入且不重复；403/413→提示并手动重试；CRLF/BOM 文件写回逐字节一致；非 UTF-8、>512KB、二进制只读；输入法组字中不保存、不载入 | AUTO：同步引擎 20 项、App 集成 1 项通过（2026-11-27）；BROWSER、LIVE（真实 Hermes 写盘、Agent 改文件、冲突界面）、Windows/Electron 未执行，见[本轮记录](live-file-editing-20261127.md) |
| F11 / R-FILE-08 | 沉浸工作区打开 Markdown→默认“实时预览”按下：标题放大且不显示 `#`、粗体/链接不显示标记、表格画成表格、任务显示复选框；点进某行→该行露出原始标记，离开恢复；点复选框→`[ ]` 变 `[x]` 并显示“已自动保存”，磁盘只改这一个字符；⌘/Ctrl 点网页链接开新窗口、点文件链接在工作区打开，普通点击只放光标；切“源码”显示全部标记和行号，切“阅读”只读；含 front matter 的文件开头不被当成标题；CRLF/BOM 文件在实时预览中编辑后写回逐字节一致；外部同处修改→自动切源码处理冲突，处理完回到实时预览 | STATIC 通过；AUTO：App 集成在默认实时预览下输入并自动写回通过，预览渲染/复选框/链接临时核对通过（未留为常驻测试）；BROWSER、LIVE 未执行，见[本轮记录](markdown-live-preview-20261127.md) |

## 2026-12-16 文档存储与管理层（第一层）

“隔离 QA”指 2026-12-16 在本机真实 Hermes（插件 0.2.0）里新建的专用项目，逐项记录见[实现结果第五节](document-storage-layer-results.md#五真实-hermes-与浏览器验收2026-12-16)；该项目与临时目录已删除，截图与最终磁盘状态存于 [evidence](../evidence/document-storage-layer-20261216/)。

| 场景 / 需求 | 操作、失败和恢复验收条件 | 当前口径 |
| --- | --- | --- |
| DOC-S01 / R-DOC-01 | 项目里新放一篇没有 `_id` 的 `.md`→后台补上且只多一行（CRLF/BOM 保持）；README 等标准文件、隐藏目录不补；刚写入的文件等静止期；写入时文件被改→放弃；编辑器属性卡片不显示 `_id`，只有它时整块隐藏 | AUTO：`test_doc_store.py`（Stamping、IdsAndFrontMatter）、`markdown-syntax.test.ts`；隔离 QA：LIVE/BROWSER 通过（6 篇补编号、README 未动、CRLF 保持、卡片不显示）；AT 未执行 |
| DOC-S02 / R-DOC-02 | 应用内改名/移动文档→同名文件夹一起走，打开的文件换到新路径；Finder 里只改一边→几秒内另一边跟上；两边都改、目标被占用→不动并提示；孤立文件夹只报告；回滚：成对改名失败会还原 | AUTO：`test_doc_store.py`（Pairs、MovesAndPairs）、`test_doc_api.py`、`file-move.test.tsx`、`App.file-reference.test.tsx`；隔离 QA：终端改名后约 1 秒文件夹跟随（LIVE 通过）；**应用内移动/改名对话框、Finder 本身、两边都改的冲突在真实环境未走** |
| DOC-S03 / R-DOC-03 | `@` 选文档→先出普通链接再补 `id:`（被改动则放弃）；路径失效的链接→按编号找回、确认后才改；“引用”面板列出反向链接、各链接状态；“更新本文里 N 个过期路径”只在点击后改本文；接口失败给原因 | AUTO：`test_doc_store.py`（Links）、`doc-store.test.tsx`、`doc-tree.test.tsx`（引用面板）、`test_doc_api.py`；隔离 QA：`@` 补编号、终端改名后面板显示“路径过期”并更新本文（LIVE/BROWSER 通过）；**点开失效链接按编号找回、反向链接非空在真实环境未看** |
| DOC-S04 / R-DOC-04 | 文件树“复制（含子文档）…”→整体复制、副本换编号、内部链接改指副本；名字不合法/重名→不可提交或显示服务端原因；Finder 复制产生重复编号→左下角提示，对话框默认保留原件，分不出时让用户选 | AUTO：`test_doc_store.py`（Copies）、`doc-tree.test.tsx`、`doc-store.test.tsx`；隔离 QA：整体复制与终端复制后的重复编号处理 LIVE/BROWSER 通过；Finder 本身、“分不出原件”分支在真实环境未走 |
| DOC-S05 / R-DOC-05 | 文件树按保存顺序显示，同名文件夹并入文档、`_config.yaml` 隐藏；展开子文档；添加子文档；上移/下移（首尾置灰）；同文件夹拖到文件行换序；保存失败显示原因；插件缺失时文件树照原样 | AUTO：`doc-tree.test.tsx`（26 项）、`test_doc_store.py`（FolderView）、`test_doc_api.py`（含项目顶层文件夹）；隔离 QA：LIVE/BROWSER 通过（含真实指针拖放；**真实验收先失败后修复**：项目顶层文件夹被拒绝，见结果页）；1920/1280/1024/390 版式已看；键盘走查未执行 |
| DOC-S06 / R-DOC-06 | “移入回收站…”→未被引用直接移走；被引用先列出引用者，确认才带 `force`；回收的是文档连同同名文件夹；整理对话框与引用面板里能看到最近的自动改动（只读） | AUTO：`test_doc_store.py`（Trash、Journal）、`doc-tree.test.tsx`、`doc-store.test.tsx`；隔离 QA：被引用的回收确认与整体进入 `.trash` LIVE/BROWSER 通过；“未被引用直接移走”、从 `.trash` 取回在真实环境未走，日志无界面回退 |
| DOC-S07 / R-DOC-07 | 打开项目期间每分钟心跳；后台约 3 秒对账；180 秒无心跳停止；插件缺失/过旧时静默；删掉 `.index.jsonl` 后重建结果一致 | AUTO：`test_doc_store.py`（Watching、Indexes）、`doc-store.test.tsx`、`App.file-reference.test.tsx`；隔离 QA：真实 Hermes 加载插件，后台线程补编号、跟随改名、发现重复编号（LIVE 通过）；**多进程重复加载、180 秒停止、长时间运行、数千文件性能未验** |
| DOC-S08 / R-DOC-08 | 命令行的 `status/find/backlinks/resolve/link/move/copy/children/order/duplicates/fix-links/journal/trash`；`move` 不带 `--yes` 只预览，被引用的 `trash` 需 `--force`；从 `npm run plugin` 的打包副本运行 | AUTO：`test_doc_store.py`（CommandLine）与打包副本手动冒烟；MCP/工具注册未做；未在真实项目上运行命令行 |
| DOC-S09 / R-DOC-10 | 已有同名文件夹打开项目后自动并入文档，深层目录同样；随后改文档名文件夹跟随；`属于: ""`、读不懂的配置、同名两篇、重复编号、文档已有别处配对、只读/截断扫描都不认领；手写注释保留；文件树无需手动刷新 | AUTO：`test_doc_store.py`、`doc-store.test.tsx`；隔离 QA：LIVE/BROWSER 通过（顶层与三层深各一对、不认领一对、改名跟随、打开约 6 秒后树自动折叠）；代码目录、大量同名对的性能、AT 未执行 |

## 2026-12-16 `.dbase` 数据库

“隔离 QA”指本机真实 Hermes（插件 0.3.0）里新建的专用项目，见[实现结果](dbase-results.md#四真实验收隔离项目)。AUTO 指 [bases-notion](../../../tests/bases-notion.test.tsx)、[notion-formula](../../../tests/notion-formula.test.ts)、[test_doc_store](../../../tests/plugin/test_doc_store.py)（`Databases`）。

| 场景 / 需求 | 操作、失败和恢复验收条件 | 当前口径 |
| --- | --- | --- |
| DB-S01 / R-DB-01 | 新建数据库→同名文件夹、`_id`、视图编号；新建记录写笔记；`.base` 另存后原文件不变；复制文件夹后视图顺序指向副本 | AUTO；隔离 QA 通过（复制仅 AUTO） |
| DB-S02 / R-DB-02 | 公式计算且不写盘；循环引用、未知属性显示原因；计算属性不可编辑和拖动 | AUTO；公式显示隔离 QA 通过 |
| DB-S03 / R-DB-03 | 相对日期不含空值；手动排序刷新后保持、排序文件夹隐藏；设排序规则时手动顺序让位；无顺序时按文件夹 | AUTO；相对日期与键盘排序隔离 QA 通过；鼠标拖动未执行 |
| DB-S04 / R-DB-04 | 各视图能显示记录且无查询错误；公式可作图表数值 | AUTO（jsdom 渲染）；看板、日历、图表、动态隔离 QA 通过 |
| DB-S05 / R-DB-05 | 撤销含自动化写入；锁定后无字段和视图入口且可解锁；CSV 引号、换行、公式样开头往返；单步自动化触发值不丢 | AUTO；撤销、锁定、CSV、自动化隔离 QA 通过 |
| DB-S06 / R-DB-06 | 关联选中后写成带编号链接，目标无编号时先补；应用内改名更新路径与显示内容；应用外改名按编号找回；`.base` 仍写 `[[ ]]`；属性区普通链接文字不被改动 | AUTO；隔离 QA 见[结果第七节](dbase-results.md#七关联改为链接写法) |

