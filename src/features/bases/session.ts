/* 一个打开的数据库：视图组件从这里拿数据和操作，不直接碰网络和 `.dbase` 文本。 */
import { createContext, useContext } from 'react'
import type { Base, BaseView, QueryResult } from '@type32/obsidian-bases-parser'
import type { Changes } from './data/notes'
import type { Vault } from './data/vault'
import type { Change } from './model/config'
import type { DataSources, FieldType, Meta } from './model/schema'
import type { Repeat, Template, TemplateEntry } from './model/templates'
import type { Catalog } from './model/properties'
import type { SourceMatch, SourceWarning } from './model/sources'

export type BaseSession = {
  base: Base
  /** 当前 `.dbase` 文件相对库根的路径。 */
  dbPath: string
  view: BaseView
  result: QueryResult
  vault: Vault
  catalog: Catalog
  owner: string
  /** 公式出错的单元格，键见 `errorKey`。 */
  errors: Map<string, string>
  /** 可以改笔记和 `.dbase`。为假时视图配置的改动只影响本次显示。 */
  editable: boolean
  /** 能否改名和删除记录（需要项目和插件）。 */
  movable: boolean
  /** 改视图或字段；数据库锁定时拒绝。 */
  configure: (change: Change) => void
  locked: boolean
  /** 改图标、说明、锁定状态；锁定时也可用。 */
  setMeta: (change: Meta) => void
  /** 默认关联文件夹（同目录同名文件夹，相对库根路径）。 */
  defaultSourceFolder: string
  /** 展开后去重保序的可用数据源文件夹（第 0 项 = 默认新建数据源）。 */
  sourceFolders: string[]
  /** 数据源展开或源库筛选过程中的警告（不阻塞其他源）。 */
  sourceWarnings: SourceWarning[]
  /** 一条记录命中的数据源归属信息。 */
  sourceOf: (path: string) => SourceMatch | undefined
  /** 修改 `.dbase` 数据源列表（为空时删除 `schema.sources`）；设置时解除与同名文件夹的一一绑定。 */
  setSources?: (sources: DataSources | undefined) => Promise<void>
  /** 读取已缓存的引用 `.dbase` 解析结果（供 relation 目标数据库候选过滤等复用）。 */
  getCachedDb?: (relPath: string) => { base?: Base; error?: string } | undefined
  /** 手动排序可用时提供：把记录放到 `before` 之前（空为末尾），`group` 是分组名。 */
  reorder?: (moved: string, before: string | null, group: string) => Promise<void>
  canUndo: boolean
  canRedo: boolean
  undo: () => Promise<void>
  redo: () => Promise<void>
  /** 逐条新建记录；返回成功条数。 */
  importRecords: (rows: { title?: string; changes: Changes; body?: string }[]) => Promise<number>
  addField: (name: string, type: FieldType, insertAt?: { anchor: string; side: 'left' | 'right' }) => void
  /** 选项改名：改定义，并改掉记录里填着旧名的值。 */
  renameOption: (field: string, from: string, to: string) => Promise<void>
  /** 批量改写当前筛选记录的 frontmatter 属性键名，并同步更新当前 `.dbase` 配置。 */
  renameFieldKey: (from: string, to: string) => Promise<{ updated: number; skipped: number; failed: number }>
  /** 删除字段定义，并可选同步删除本数据库各篇 `.md` 文档 frontmatter 中的同名属性。 */
  deleteField: (name: string, removeFromDocs: boolean) => Promise<{ removed: number; skipped: number; failed: number }>
  /** 属于这个数据库的全部记录（只按数据库级条件，不管当前视图）。 */
  recordPaths: () => string[]
  update: (path: string, changes: Changes) => Promise<void>
  /** 用刚从磁盘读到的单篇 frontmatter 同步内存记录（未变化或写入并发期间忽略，不触发全库重扫）。 */
  syncFrontmatter?: (path: string, frontmatter: string | null, startedAt?: number) => void
  getWriteVersion?: () => number
  /** `title` 指定记录名；指定时不打开侧栏（重复模板自动生成时用）。`targetFolder` 指定创建目录（默认取 `sourceFolders[0]`）。 */
  create: (changes?: Changes, template?: Template, title?: string, targetFolder?: string) => Promise<void>
  /** 伴生配置目录 `.<stem>_dbase_config/templates/` 中的模板（需项目环境）。 */
  templates: TemplateEntry[]
  templatesSupported: boolean
  createFromTemplate: (name: string) => Promise<void>
  createTemplate: (name: string) => Promise<void>
  openTemplateEditor: (name: string) => void
  saveRecordAsTemplate: (recordPath: string, name: string) => Promise<void>
  renameTemplate: (name: string, newName: string) => Promise<void>
  setTemplateRepeat: (name: string, repeat: Repeat | undefined) => Promise<void>
  removeTemplate: (name: string) => Promise<void>
  /** 切换记录的数据源文件夹（实际执行文档移动，连同同名子文件夹与链接一起更新）。 */
  moveToSource: (path: string, targetFolder: string) => Promise<void>
  /** 上传到库根的“附件”目录，返回要写进字段的链接。 */
  upload: (record: string, file: File) => Promise<string>
  rename: (path: string, name: string) => Promise<void>
  duplicate: (path: string) => Promise<void>
  trash: (path: string) => Promise<void>
  /** 打开记录侧栏。 */
  openRecord: (path: string) => void
  openFile: (path: string, options?: { newTab?: boolean }) => void
  /** 记录的显示标题（文件名，不含 `.md`）。 */
  recordName: (path: string) => string
}

export const SessionContext = createContext<BaseSession | null>(null)
export function useBase() {
  const session = useContext(SessionContext)
  if (!session) throw new Error('BaseSession 缺失')
  return session
}
