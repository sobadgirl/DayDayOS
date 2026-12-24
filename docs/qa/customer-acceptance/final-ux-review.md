---
_id: 01MA13XNXT8D72DQ
---
# 最终独立用户体验验收

日期：2026-11-17。审查者：子 Agent「用户体验专家」。范围严格按 [final-gates.md](final-gates.md) 的 F1–F4；不重开旧有效协议、Desktop 全量 CRUD 或全尺寸组合要求。

本审查者不操作浏览器、不改生产源码。浏览器由主 Agent 在空间 5 的生产预览 5181 集中执行；我使用 `view_image` 亲自查看以下指定截图。截图证明界面呈现；原生写入、刷新恢复和数据清理由主 Agent 的行为记录/读回证明，不互相替代。

## 最终判断

**本轮指定截图的独立视觉验收通过：0 项 P0/P1 阻断，2 项非阻断 P2。** 已实际查看 9 张截图（含 1 张早期设置加载态），F1–F4 所需的最终代表画面齐全。桌面纵向分栏、BOT 组织入口、会话信息层级、390px 的部门/设置/聊天/连接器呈现均未发现确定阻断。此结论限于本轮指定范围，不扩称全产品、全部设备或真人用户测试通过。

两项 P2 为手机会话顶部“+”独占一行，以及连接器页顶层横向栏目中的当前栏目文字位于可视区外。前者影响紧凑程度，后者影响位置辨识；当前任务入口和操作仍可见。记录为后续精修，不要求本轮继续改码或重复验收。

已独立读取修复后自动化 [final-fixed-vitest.json](../evidence/bot-directory/final-fixed-vitest.json)：67 个文件、797 项测试全部通过、0 失败；[final-fixed-build.log](../evidence/bot-directory/final-fixed-build.log) 显示 TypeScript 与 Vite 构建成功。构建中的 chunk 大小提示不影响本轮功能通过，也不等于已完成性能测量。测试与构建只是相应层级的证据，不作为视觉通过理由。

## 逐图验收

| 证据 | 任务与观察 | 确定阻断 | 非阻断/边界 |
| --- | --- | --- | --- |
| [final-bots-wide.png](../evidence/bot-directory/final-bots-wide.png)，1440×900 | F1 BOT 目录：顶部新建 BOT/新建部门/管理部门均明确可见；部门与未分组分开，已归属卡片有移动/移出，未分组有分配；角色、技能数、会话数、默认模型均有明确层级，ROLE 文件路径已不在介绍中 | 未见 | 这是旧临时 B 部清理前画面；主 Agent 已说明随后删除，不能拿截图推断清理未做。单成员部门保留一行属于当前分组结构，不据此新增改版要求。 |
| [final-chat-wide.png](../evidence/bot-directory/final-chat-wide.png)，1920×974 | F2 会话桌面态：会话标题处于主视觉；BOT、开始时间、消息数为次级信息；会话列表保留，消息和命令/技能/引用文件入口清楚；项目关联状态、CWD 与右侧文件区可见 | 未见 | 文件栏较窄，长文件名截断；截图不足以判断悬停完整名称或调整列宽能力，不列阻断。 |
| [final-chat-mobile.png](../evidence/bot-directory/final-chat-mobile.png)，390×844 | F2/F4 手机态：会话列表/当前会话和对话/文件目录/文件内容分两层切换；标题、会话操作、真实收发消息、输入和发送按钮均在视口内，未见横向溢出 | 未见 | 顶部“+”独占一行，属于可进一步紧凑的 P2 密度项；不阻碍本轮任务，不扩改版范围。截图不代表已测试软键盘展开。 |
| [final-department-mobile.png](../evidence/bot-directory/final-department-mobile.png)，390×844 | F1/F4 部门抽屉：名称、成员选择、归属说明清楚；顶部和底部操作固定，成员区域独立滚动；取消/创建入口同时可见 | 未见 | 当前是未填写草稿，截图仍有读取部门提示；不能用截图证明提交成功或按钮状态。主 Agent 实际仅取消，未新增临时部门。 |
| [final-settings-mobile.png](../evidence/bot-directory/final-settings-mobile.png)，390×844 | F1 BOT 设置加载态：已更新名称出现在个人资料抬头，模块标签可横向滚动，当前“基本设置”明确 | 未见 | 这张只覆盖加载态。以下 ready 画面已补齐，表单判断以 ready 为准。 |
| [final-settings-mobile-ready.png](../evidence/bot-directory/final-settings-mobile-ready.png)，390×844 | F1/F4 设置表单：显示名、简介、默认模型及说明完整可见，保存/取消均在视口内；“仅影响之后创建的会话”明确说明修改边界；顶部名称和表单值一致 | 未见 | 未见横向溢出或操作被遮挡。截图覆盖初始视口，不冒称已测软键盘、所有型号。 |
| [final-project-wide.png](../evidence/bot-directory/final-project-wide.png)，1920×974 | F3 普通项目工作区：项目清单、目录、文件内容、项目对话从左至右连续撑满高度；目录名称可读，Owner/成员和项目详情位于目录上方；文件内容与编辑入口、项目关联和聊天输入都清楚 | 未见 | 根路径和文件标题在文件操作场景用于定位，区别于 BOT 介绍中无价值的 ROLE 路径；较长文件名截断不独立列阻断。 |
| [final-project-immersive.png](../evidence/bot-directory/final-project-immersive.png)，1920×974 | F3 沉浸工作区：顶部退出入口明确，保留项目名；目录、文件内容、工作区对话三栏连续，选中的同一 `.gitignore` 文件可见，输入框固定在对话底部 | 未见 | 截图证明普通/沉浸两态的呈现，进入退出时的状态保留和 dirty 取消由动作记录证明。 |
| [final-connectors-mobile-clean.png](../evidence/bot-directory/final-connectors-mobile-clean.png)，390×844 | F4 连接器市场：已连接/连接器市场左右 Tab 同行且当前状态明确；搜索、可添加条目、无需认证标识、配置并添加按钮完整可见；官方应用目录位于同一内容流，可继续向下滚动 | 未见 | P2：个人资料顶部横向栏目当前“连接器”文字位于视区右侧之外，下方市场 Tab 仍能明确当前位置。可在后续让当前栏目自动滚入视区，不扩大本轮范围。 |

## 四条最终旅程

| 旅程 | 视觉覆盖 | 行为证据边界 |
| --- | --- | --- |
| F1 BOT 组织与资料 | 目录宽屏、抽屉窄屏、设置完成态已看，无确定视觉阻断 | 主 Agent 报告新建真实 QA BOT、改名保存、原生读回已完成；部门流程复用此前已完成的真实操作，临时 B 归属本轮恢复；不能仅凭卡片判断写回成功 |
| F2 普通会话管理 | 桌面与 390px 会话已看，无确定视觉阻断 | 主 Agent 报告真实发送获得 LITE_FINAL_OK、标题修改、归档、恢复、删除完成；对应原生证据另存，截图仅证明消息和标题呈现 |
| F3 跨模块继续工作 | 普通/沉浸工作区宽屏已看，无确定视觉阻断 | dirty、沉浸进出、模块恢复需动作记录；旧文件核心证据继续有效 |
| F4 连接与窄屏 | 390px 市场/设置/部门/会话代表状态已看，无确定视觉阻断 | 主 Agent 报告 Airtable 表单未提交、内层 Tab 往返保稿、离开主导航取消守住、取消表单、返回恢复市场 Tab；Microsoft Learn 测试连接先取消删除再确认删除，并读回原有 Notion 保留。不把这些操作报告冒称本审查者独立操作过。 |

## 已读取的行为证据

- [final-rpc-profile-readback.json](../evidence/bot-directory/final-rpc-profile-readback.json)：QA BOT 的原生 `meta.title` 为“验收专用 BOT 已更新”，与最终会话/资料截图一致；原生 `display_name` 为空时读取 `meta.title` 的适配已反映在页面中。
- [final-session-restored.json](../evidence/bot-directory/final-session-restored.json)：记录恢复后的同一会话标题、真实双向消息、`archived: false`、消息数 2。归档动作过程仍以主 Agent 操作日志为准。
- [final-session-deleted.json](../evidence/bot-directory/final-session-deleted.json)：删除后正常/已归档列表都为 0，页面返回该 BOT 的会话列表。它不单独证明旧链接恢复行为，旧链接检查由主 Agent 对应日志补充。
- [final-mcp-cleanup.json](../evidence/bot-directory/final-mcp-cleanup.json)：`default` 的连接名称只剩原有 `notion`，测试项已移除、原连接保留。与市场截图中 Microsoft Learn 恢复“配置并添加”状态相符。

## 使用的审查方法

沿用此前已读的工作区 Agency Agents UX Researcher、Evidence Collector 与 Reality Checker 方法：核对实际任务、入口可发现性、清楚反馈和证据边界。当前是代理专家走查，不冒充真人用户研究或完整辅助技术认证。只有能从本轮证据确定的问题才列阻断；历史 NOT RUN 不自动成为当前 bug。
