# 数据库（`.dbase`）

打开 `.dbase` 文件即是一个 Notion 式数据库。记录是 Markdown 笔记，字段值在笔记 frontmatter，字段定义和视图在数据库文件里（带 `_id` 和视图编号，支持手动排序）。格式与 Notion 对照见 [docs/proposals/dbase.md](../../../docs/proposals/dbase.md)。

> **配置目录区分（2026-12-21 已实现）：** `.config.yaml` 是第一层通用文件夹级隐藏配置，与 `.dbase` 专属伴生目录 `.xxxx_dbase_config/` 不是同一个东西，两者相互独立、可以共存。非隐藏同名文件夹 `xxxx/` 仅作可选数据目录（新建 `.dbase` 时不再强制预建），`.xxxx_dbase_config/` 必有（不含 `.config.yaml`；内含 `meta.json`、`*_order.jsonl`、`templates/*.md`、`templates.json`；缺失补齐、移走找回、始终与 `.dbase` 同目录）。旧 `_config.yaml`、旧 `*_order.jsonl` 与旧 `schema.templates` 均兼容并自动迁移。

## 目录

| 位置 | 职责 |
| --- | --- |
| `BaseView.tsx` | 入口：解析、查询、写操作，组装 `BaseSession` |
| `session.ts` | 视图和工具栏唯一依赖的接口；组件不直接发请求 |
| `data/` | 扫描结果与链接解析（`vault.ts`）、读取状态（`useVault.ts`）、笔记写操作（`notes.ts`）、frontmatter 单键改写（`frontmatter.ts`） |
| `model/` | 纯逻辑：字段协议（`schema.ts`）、属性与类型、视图配置、日期、排期、新记录默认值；派生层（`derive.ts`：公式、系统时间、相对日期、日期分组）、汇总、自动化、手动排序、撤销、CSV、新建内容 |
| `formula/` | Notion 公式语法的解析与求值，不依赖界面 |
| `fields/` | 字段管理界面 |
| `toolbar/` | 视图页签、筛选、排序、设置 |
| `views/` | 表格、看板、画廊、列表、日历、甘特图、图表、动态；`registry.ts` 登记 |
| `components/` | 单元格、编辑器、卡片、记录侧栏、浮层 |
| `styles/` | 样式，颜色只取 `tokens.css` |

新增一种视图：在 `model/config.ts` 登记布局名，写 `views/XxxView.tsx`，加进 `views/registry.ts` 和 `toolbar/icons.ts`。
新增一种字段类型：在 `model/schema.ts` 登记，再处理 `filterKind`、`PropertyEditor`、`PropertyCell`。

解析、筛选、排序、分组与视图布局仍借用 `@type32/obsidian-bases-parser`（版本锁定）。项目内 `.dbase` 的公式计算统一由后端 ANTLR4 引擎执行（只读 `schema.properties` 中 `type: formula` 的表达式）；已弃用 Obsidian 顶层 `formulas:` 与 `formula.<name>` 写法。

## Hermes 数据库协议 v1

`filters`、`properties`、`views` 是 Obsidian Bases 的标准键（旧顶层 `formulas:` 已弃用）。`schema` 是本应用增加的顶层键。

```yaml
schema:
  version: 1
  properties:
    - name: 状态            # 笔记 frontmatter 的键
      type: status
      options:
        - { name: 未开始, color: gray, group: todo }   # todo | doing | done
    - name: 价格
      type: number
      format: yuan          # plain | comma | percent | yuan | dollar
    - name: 项目
      type: relation
      folder: 项目          # 可选；值写成 [[笔记名]] 列表
```

| type | frontmatter 里的值 |
| --- | --- |
| `text` `url` `email` `phone` | 字符串 |
| `number` | 数字 |
| `select` `status` | 一个选项名 |
| `multi_select` | 选项名列表 |
| `date` / `datetime` | `YYYY-MM-DD` / `YYYY-MM-DDTHH:mm` |
| `checkbox` | `true` / `false` |
| `relation` | `[[链接]]` 列表 |
| `person` | 人名列表（候选是字段的 `options`） |
| `files` | `[[附件/文件.png|文件.png]]` 列表；`folder` 限定可选目录；上传放在库根 `附件/` |

- `color`：`gray red orange yellow green blue purple teal`。
- 字段顺序即记录侧栏顺序；单选和状态的选项顺序即看板列、表格分组顺序。
- 显示名写在标准的 `properties.note.<name>.displayName`，不改笔记里的键。
- 公式统一写在 `schema.properties` 中（`type: formula`、`formula:` 使用飞书/Excel `[字段名]` / `[关联].[目标字段]` 语法，支持 `LET` 局部中英文变量、`JOIN`/`UNIQUE`/`COMPACT`/`MAP`/`FILTER`/`REDUCE` 等 57 个大小写不敏感函数；兼容旧 `prop("...")`）。旧顶层 `formulas:` 与 `.map(...).filter(...).join(...)` 已弃用。
- 字段类型 `created_time`、`updated_time` 取文件时间（查询库也可直接读取 `file.ctime`、`file.mtime`）。
- 其他字段键：`decimals`、`display`（number|bar|ring）、`max`、`dateFormat`（full|short|iso|slash|relative）、`hidden`（empty|always）；`format` 另有 euro、pound、yen、hkd。
- `schema.icon` / `description` / `locked` 是库级信息；`schema.automations` 是 `{ name, on: create|change, property, value, actions: [{ set, value }] }` 列表。
- 相对日期筛选写作 `relativeDate(note["日期"], "this_week")`，可带天数。
- 视图类型 `table`、`cards`、`list`、`kanban` 与 Obsidian 一致；`calendar`、`timeline` 及其 `start`、`end`、`scale` 是本应用扩展。
- 汇总（rollup）在“新建字段”中选择后直接生成为 `schema.properties` 的 `type: formula` 字段（使用 `JOIN`/`UNIQUE`/`COMPACT`/`SUM`/`AVG`/`MIN`/`MAX`/`LEN` 与 `[关联].[目标字段]`）。
- 记录模板存放在伴生隐藏目录 `.<stem>_dbase_config/templates/<名称>.md`（干净无 `_id` 与重复字段），重复周期与 `last` 单独存在 `templates.json`（旧 `schema.templates` 在可编辑打开时自动迁移）。
- 数据源在 `schema.sources`：有序列表，支持文件夹路径、glob（`*` / `**`）、显式正则（`re:...`）及 `.dbase` 活引用（按 `_id` 追踪并继承其库级 `filters`）；展开后去重保序，首个文件夹为默认新建数据源，每个文件夹只取直接文件（`file.folder ==`）；多数据源时支持新建选源与记录切换数据源（执行文档移动）。
- 每条记录都是普通 Markdown 单文件，附带子文档或附件走同名子文件夹绑定。
- 视图键 `parent`（表格子项）和 `depends`（甘特依赖）指向一个关联字段，值写在子项或后续任务上。
- 没有 `schema` 的文件只认视图引用到的属性；可在“字段”里从现有记录生成定义。

视图类型另有 `chart`（`chart`: bar|hbar|line|donut|number，`x`、`y`、`measure`、`series`、`chartSort`、`xUnit`、`hideLabels`）和 `feed`。其他视图键：`id`、`subGroupBy`、`groupUnit`（day|week|month|year）、`groupSort`、`hiddenGroups`、`hideEmpty`、`freeze`、`wrap`、`openIn`（side|center|full）、`colorRules`、`preview`（cover|body）、`calendarMode`（week）、`hideWeekends`。
关联值的写法与解析见 [`model/refs.ts`](model/refs.ts) 和[设计](../../../docs/proposals/dbase.md#关联值)。

字段类型另有 `id`（`prefix`）、`button`（一步写 `set`、`value`，多步写 `actions`）；关联字段的 `reverse` 指定反向字段。备注在笔记 frontmatter 的 `comments` 键：`[{ at, text }]`。模板重复周期（`daily`/`weekly`/`monthly`）与 `last` 单独存在 `.<stem>_dbase_config/templates.json`。

## 写入规则

- 只在沉浸工作区（有 `onChange`）可编辑；其他位置只读，视图改动只影响本次显示。
- 数据库文件用解析库按 Obsidian 的版式重写（手写注释会丢失），经实时保存引擎落盘。
- 计算属性和 `_id` 永远不写进笔记；手动排序只写 `.dbase` 伴生隐藏目录 `.<stem>_dbase_config/<视图id>_order.jsonl`，经插件 `docs/view-order`。
- `schema.locked` 时拒绝字段和视图改动（只是应用内的防误改，不是权限）。
- 笔记只改 frontmatter 里对应的键；改后重新解析核对，其他键有变化就放弃。
- 删除记录是移到库根的 `.trash`；删除字段或选项不改笔记里的值。
- 选项改名会逐条改写记录，部分失败会提示。
- 记录侧栏的正文用实时编辑引擎自动保存，只写 frontmatter 之后的部分。
- 记录改名经插件 move，更新标准 Markdown 超链接与图片路径（含 frontmatter 中带 `id:` 的关联链接，代码里的不动；2026-12-22 起不再重写 `[[ ]]` 双链）。
- 看板、日历、甘特用指针事件拖动。甘特的 `shift` 为 `overlap`（重叠时后移）或 `keep`（保持间隔），`avoidWeekends` 避开周末。与 Notion 的逐项对照见 [NOTION-PARITY.md](NOTION-PARITY.md)。

## 项目之外与嵌入

- 非项目目录：用原生列目录和读文件接口读取（最多 500 篇笔记），没有文件时间，不能改名和删除记录。
- 笔记里的 `![名称](相对路径.dbase)`、`![名称](相对路径.dbase#视图名)` 在实时预览与阅读态只读嵌入（2026-12-22 起改为标准 Markdown 写法，不再支持 `![[...]]`）。
- 人员字段的候选是字段选项加上应用里的 BOT。
- Hermes 没有条件写，读改写之间仍有极短窗口。

## 还没有做的

见 [NOTION-PARITY.md](NOTION-PARITY.md) 里标“无”和“部分”的条目；非项目目录里不能改名和删除。
