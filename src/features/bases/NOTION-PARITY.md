# 与 Notion 数据库的对照

依据 2026-11-29 读取的 Notion 官方帮助页：[属性](https://www.notion.com/help/database-properties)、[视图与筛选排序](https://www.notion.com/help/views-filters-and-sorts)、[依赖与子项](https://www.notion.com/help/tasks-and-dependencies)、[关联与汇总](https://www.notion.com/help/relations-and-rollups)、[模板](https://www.notion.com/help/database-templates)、[时间线](https://www.notion.com/help/timelines)。只对照帮助页写明的行为，没有在 Notion 产品里并排操作。

状态：有 / 部分 / 无。

**不做对齐的范围**（2026-11-29 用户确认）：本应用是本地单用户文件，表单、分享、权限、多人协作及由此衍生的能力（Created by、Last edited by、评论的作者与回复提及）不实现，也不列为差距。

## 属性

| Notion | 状态 | 本实现 |
| --- | --- | --- |
| Text、Number、Select、Multi-Select、Status、Date、Checkbox、URL、Email、Phone | 有 | 数字有千分位、百分比、货币，无进度条 |
| Date 的结束日期、提醒、时区 | 部分 | 结束日期用另一个字段；无提醒和时区 |
| Formula | 部分 | 用 Obsidian Bases 公式语法，不是 Notion 公式语言 |
| Relation | 部分 | 单向或双向（指定反向字段，两边都要是关联字段）；无数量限制；目标按目录划定 |
| Rollup | 有 | 原值、唯一值、各类计数与百分比、合计、平均、中位数、最值、范围、日期最值与跨度 |
| Person | 部分 | 用来把记录指派给 BOT 或自定义名字 |
| Files & media | 有 | 选库内文件或上传 |
| Created / Last edited time | 部分 | 用 `file.ctime` / `file.mtime`，非项目目录没有 |
| ID | 有 | 可设前缀；新记录自动取号，现有记录一键补号 |
| Button | 部分 | 只支持“把某字段设为某值” |
| Place | 无 | |

## 视图与操作

| Notion | 状态 | 本实现 |
| --- | --- | --- |
| Table、Board、Timeline、Calendar、List、Gallery | 有 | |
| Chart | 部分 | 柱状、折线、环形；计数、合计、平均 |
| 新建、改名、复制、删除视图 | 有 | 页签只有图标加文字一种样式 |
| 属性显示与顺序 | 有 | |
| 筛选 | 有 | 条件组可嵌套三层；数据库级条件在源码里改 |
| 多级排序、搜索、分组 | 部分 | 看板可隐藏空分组；无手动拖动分组顺序 |
| 二级分组（Sub-group） | 有 | 表格与看板 |
| 计算（Calculate） | 部分 | 表格底部汇总；时间线无计算 |
| 冻结列、换行开关 | 有 | 冻结偏移按列宽估算 |
| 条件着色 | 部分 | 按单一属性值着整行、卡片；无单元格级和组合条件 |
| 备注 | 有 | 记录级，时间加内容，存在笔记 frontmatter |
| 打开方式 | 有 | 侧边栏、居中弹窗、整页 |
| 时间线刻度 | 部分 | 日、周、月；Notion 从小时到年 |
| 拖动与拉伸 | 有 | 看板、日历、时间线 |

## 子项、依赖、模板

| Notion | 状态 | 本实现 |
| --- | --- | --- |
| 子项 | 部分 | 表格树形与记录内列表；其他视图无子项选项；删除、复制父项不带子项 |
| 依赖顺延：仅重叠、保持间隔、不顺延 | 有 | 多个前置时的取舍规则是本实现自定的 |
| 避开周末 | 有 | 沿移动方向顺延到工作日；Notion 未说明具体算法 |
| 模板 | 部分 | 属性与正文；每天、每周、每月重复（打开数据库时生成，无后台定时）；改模板要重新存；无嵌套模板 |

## 本实现的限制

- 非项目目录不能改名和删除记录（插件按原生项目记录限定写范围，这是有意的安全边界）。
- 重复模板依赖有人打开数据库。
