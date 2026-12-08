# 数据库（`.base`）

打开 `.base` 文件即是一个 Notion 式数据库。记录是 Markdown 笔记，字段值在笔记 frontmatter，字段定义和视图在 `.base`。

## 目录

| 位置 | 职责 |
| --- | --- |
| `BaseView.tsx` | 入口：解析、查询、写操作，组装 `BaseSession` |
| `session.ts` | 视图和工具栏唯一依赖的接口；组件不直接发请求 |
| `data/` | 扫描结果与链接解析（`vault.ts`）、读取状态（`useVault.ts`）、笔记写操作（`notes.ts`）、frontmatter 单键改写（`frontmatter.ts`） |
| `model/` | 纯逻辑：字段协议（`schema.ts`）、属性与类型、视图配置、日期、排期、新记录默认值 |
| `fields/` | 字段管理界面 |
| `toolbar/` | 视图页签、筛选、排序、设置 |
| `views/` | 表格、看板、画廊、列表、日历、甘特图；`registry.ts` 登记 |
| `components/` | 单元格、编辑器、卡片、记录侧栏、浮层 |
| `styles/` | 样式，颜色只取 `tokens.css` |

新增一种视图：在 `model/config.ts` 登记布局名，写 `views/XxxView.tsx`，加进 `views/registry.ts` 和 `toolbar/icons.ts`。
新增一种字段类型：在 `model/schema.ts` 登记，再处理 `filterKind`、`PropertyEditor`、`PropertyCell`。

解析、筛选、公式、排序、分组、汇总由 `@type32/obsidian-bases-parser` 完成（版本锁定）。

## Hermes 数据库协议 v1

`filters`、`formulas`、`properties`、`views` 是 Obsidian Bases 的标准键。`schema` 是本应用增加的顶层键，Obsidian 不使用它。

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
- 公式字段写在标准的 `formulas`；创建、修改时间用 `file.ctime`、`file.mtime`。
- 视图类型 `table`、`cards`、`list`、`kanban` 与 Obsidian 一致；`calendar`、`timeline` 及其 `start`、`end`、`scale` 是本应用扩展。
- 汇总（rollup）生成为 `formulas` 里的标准公式，经关联字段取目标记录的属性再聚合。
- 记录模板在 `schema.templates`：`{ name, properties, body }`。
- 视图键 `parent`（表格子项）和 `depends`（甘特依赖）指向一个关联字段，值写在子项或后续任务上。
- 没有 `schema` 的文件只认视图引用到的属性；可在“字段”里从现有记录生成定义。

视图类型另有 `chart`（`chart`: bar|line|donut，`x`、`y`、`measure`）。其他视图键：`subGroupBy`、`hideEmpty`、`freeze`、`wrap`、`openIn`（side|center|full）、`colorRules`。
字段类型另有 `id`（`prefix`）、`button`（`set`、`value`）；关联字段的 `reverse` 指定反向字段。备注在笔记 frontmatter 的 `comments` 键：`[{ at, text }]`。模板可带 `repeat`。

## 写入规则

- 只在沉浸工作区（有 `onChange`）可编辑；其他位置只读，视图改动只影响本次显示。
- `.base` 用解析库按 Obsidian 的版式重写（手写注释会丢失），经实时保存引擎落盘。
- 笔记只改 frontmatter 里对应的键；改后重新解析核对，其他键有变化就放弃。
- 删除记录是移到库根的 `.trash`；删除字段或选项不改笔记里的值。
- 选项改名会逐条改写记录，部分失败会提示。
- 记录侧栏的正文用实时编辑引擎自动保存，只写 frontmatter 之后的部分。
- 记录改名经插件 move，同时更新 Markdown 链接和 `[[ ]]` 双链（含 frontmatter，代码里的不动）。
- 看板、日历、甘特用指针事件拖动。甘特的 `shift` 为 `overlap`（重叠时后移）或 `keep`（保持间隔），`avoidWeekends` 避开周末。与 Notion 的逐项对照见 [NOTION-PARITY.md](NOTION-PARITY.md)。

## 项目之外与嵌入

- 非项目目录：用原生列目录和读文件接口读取（最多 500 篇笔记），没有文件时间，不能改名和删除记录。
- 笔记里的 `![[x.base]]` / `![[x.base#视图]]` 在阅读模式和实时预览里只读嵌入。
- 人员字段的候选是字段选项加上应用里的 BOT。
- Hermes 没有条件写，读改写之间仍有极短窗口。

## 还没有做的

见 [NOTION-PARITY.md](NOTION-PARITY.md) 里标“无”和“部分”的条目；非项目目录里不能改名和删除。
