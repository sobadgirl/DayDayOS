---
_id: 01MA4DG6S2TBHC8B
---
# DayDayOS 文档存储与管理层（第一层）

DayDayOS 对项目目录中的 Markdown 文档与文件夹维护一套明文存储协议，确保移动、重命名和引用可追踪。

## 核心规则

1. **文档身份（`_id`）**
   - 每个非排除的 `.md` 文档开头 YAML frontmatter 都有系统属性 `_id`（16 位 Crockford base32，如 `01M9YP2XBD50833N`），一经生成**不要修改或删除**。
   - **标题即文件名**（去掉 `.md`），不要在 frontmatter 里额外存重复的标题字段，也不要把文件系统时间写入文档。
   - 默认排除文件：`README`、`CHANGELOG`、`LICENSE`、`CONTRIBUTING`、`CODE_OF_CONDUCT`、`AGENTS`、`CLAUDE`、`GEMINI`、`SKILL`（不分大小写）以及隐藏目录、`node_modules` 等；这些文件没有 `_id`。

2. **文档与同名文件夹配对**
   - 文档的子文档、附件、图片放在与该文档**同名**的文件夹中（可嵌套），文件夹内通过 `.config.yaml` 的 `属于: "<文档_id>"` 绑定：
     ```yaml
     属于: "01JH8X3K7Q"
     混排: false
     排序: "name_asc" # name_asc|name_desc|mtime_desc|mtime_asc|type|custom
     顺序:
       - "01JH8Y2A1B"
       - "设计稿.png"
     ```
   - **`.config.yaml` 是文件夹级通用隐藏配置**（面向任意文件夹，不是 `.dbase` 专属；避开 macOS `._` AppleDouble 冲突，兼容自动迁移旧 `_config.yaml`）。它与 `.dbase` 专属伴生配置目录 `.xxxx_dbase_config/` 不是同一个东西，两者相互独立、可以共存。
   - 文档与配对文件夹是一对：**移动、重命名、复制或移入回收站时必须一起操作**，否则会破坏配对或造成名称不一致。

3. **标准引用格式**
   - 跨文档引用使用带 `id:` 提示的标准 Markdown 链接，**默认显示完整文件名（含后缀）**：
     ```markdown
     [做官网改版.md](任务/做官网改版.md "id:01JH8X3K7Q")
     [00 课程设计总览.md](<04 课程设计/00 课程设计总览.md> "id:01JH8X3K7Q")
     ```
   - **路径使用原始中文 UTF-8，不要做 URL 百分号转码**（禁止把中文编成 `%E4%B8%AD...` 或把空格编成 `%20`）。
   - 路径含空格或括号时用尖括号 `<...>` 包裹（锚点 `#小节` 放在尖括号内）；仅对 `<`、`>`、`#` 及形如 `%XX` 的字面百分号做最小转义；不要手写破坏 `"id:..."` 提示。
   - **不要把 `[]` 留空**（标准 CommonMark/GFM 中 `[](路径)` 会渲染成空白不可点击）。目标改名时，若显示文字与旧文件名一致（含后缀，或旧版无后缀写法），`doc_store` 会自动同步为新文件名，自定义文字保留不动。
   - **明确不支持 Obsidian `[[...]]` / `![[...]]` 语法**：`doc_store` 只解析、索引、分类（`链接`/`嵌入`）并重写标准 Markdown 超链接 `[文字](路径)` 与图片/嵌入 `![说明](路径)`（含 `![名称](路径.dbase#视图名)`）；`[[...]]` / `![[...]]` 会按普通文本忽略。

4. **缓存与日志（勿当真源）**
   - `.files.jsonl`（每文件夹索引缓存，含 SHA-256 指纹）与 `.files.index.jsonl` 在项目内维护；派生库 `index.sqlite`、`vectors.sqlite`、`logs.sqlite` 放在本机 `~/.daydayos/db/<项目编号>/`（Windows `%LOCALAPPDATA%\DayDayOS\db\<项目编号>\`，`DAYDAYOS_HOME` 可覆盖），每台电脑各一份、不同步，**不要手改**。旧版 `.daydayos/journal.jsonl` / `.daydayos/refs.sqlite` 已被 `logs.sqlite` / `index.sqlite` 取代。

## 优先使用 `doc_store` CLI 操作

当需要移动、重命名、复制、查找引用或对账时，优先调用插件自带的 `doc_store` CLI（与前端使用同一套逻辑，返回 JSON）：

```bash
PYTHONPATH="${HERMES_HOME:-$HOME/.hermes}/plugins/daydayos/dashboard" python3 -m doc_store --root "<项目目录>" <command>
```

常用子命令：
- `status` / `reconcile`：`status` 只读现有缓存、`index.sqlite` 与后台状态，不扫盘；`reconcile` 经与网页共用的 OS 文件锁执行一次完整对账（补 `_id`、算指纹、更新 `.files.jsonl` 与 `index.sqlite`、建全文索引）。
- `index status` / `index log` / `index start` / `index stop` / `index resume`：管理后台文件索引（独立进程 + 全局文件锁）。用本 CLI 改文件会自动记事件并触发，不用手动调用；直接改文件后可用 `index start`。**用户停止过（返回 `stopped`）时不要自行 `index resume`。**
- `search <query> [--content] [--kind file|folder|doc] [--limit N]`：从 `index.sqlite` 查文件名/路径（加 `--content` 或 `@` 满 2 字时同时搜全文正文，不扫盘）。
- `find --id <id>` / `find --name <name>`：按编号或名称查文档。
- `backlinks <path>` / `resolve --from <from> [--path <href>] [--id <id>] [--label <label>]`：查反向引用或解析链接目标。
- `link <from> <to> [--label <text>]`：生成带 `"id:..."` 的标准引用（默认显示完整文件名含后缀、原始中文路径不转码）。
- `move <src> <dst> [--yes]`：预览或执行连同同名文件夹一起移动/重命名，并同步更新引用路径与匹配旧文件名的显示文字。
- `copy <src> <dst>` / `trash <path>` / `subfolder <doc>` / `fix-links [--seal | --decode] [--yes]`（`--decode` 不加 `--yes` 只预览、加 `--yes` 把已转码的本地中文路径批量还原成原始中文 `<...>` 写法）。
- `read (--id <id> | --path <path>)`：读取 Markdown 文档内容、当前版本号（`version`）、YAML 属性与章节大纲（跳过代码围栏）。
- `patch (--id <id> | --path <path>) [--expected-version <ver>] [--actor <name>] (--ops '<json>' | --target <t> --replacement <r> [--all] | --section <h> --replacement <r> | --append <text>)`：对 Markdown 执行受控结构化补丁（校验版本、拒绝修改 `_id`、记录日志），**AI 修改文档正文时优先使用此命令而非整篇覆写**。
- `set-prop (--id <id> | --path <path>) [--expected-version <ver>] <key> [<value-json> | --delete]`：仅修改或删除单个 YAML front matter 属性，不碰正文与其它字段。
