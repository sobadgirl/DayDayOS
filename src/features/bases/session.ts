/* 一个打开的数据库：视图组件从这里拿数据和操作，不直接碰网络和 `.base` 文本。 */
import { createContext, useContext } from 'react'
import type { Base, BaseView, QueryResult } from '@type32/obsidian-bases-parser'
import type { Changes } from './data/notes'
import type { Vault } from './data/vault'
import type { Change } from './model/config'
import type { FieldType } from './model/schema'
import type { Template } from './model/templates'
import type { Catalog } from './model/properties'

export type BaseSession = {
  base: Base
  view: BaseView
  result: QueryResult
  vault: Vault
  catalog: Catalog
  owner: string
  /** 可以改笔记和 `.base`。为假时视图配置的改动只影响本次显示。 */
  editable: boolean
  /** 能否改名和删除记录（需要项目和插件）。 */
  movable: boolean
  configure: (change: Change) => void
  addField: (name: string, type: FieldType) => void
  /** 选项改名：改定义，并改掉记录里填着旧名的值。 */
  renameOption: (field: string, from: string, to: string) => Promise<void>
  /** 属于这个数据库的全部记录（只按数据库级条件，不管当前视图）。 */
  recordPaths: () => string[]
  update: (path: string, changes: Changes) => Promise<void>
  /** `title` 指定记录名；指定时不打开侧栏（重复模板自动生成时用）。 */
  create: (changes?: Changes, template?: Template, title?: string) => Promise<void>
  /** 上传到库根的“附件”目录，返回要写进字段的链接。 */
  upload: (record: string, file: File) => Promise<string>
  rename: (path: string, name: string) => Promise<void>
  duplicate: (path: string) => Promise<void>
  trash: (path: string) => Promise<void>
  /** 打开记录侧栏。 */
  openRecord: (path: string) => void
  openFile: (path: string) => void
}

export const SessionContext = createContext<BaseSession | null>(null)
export function useBase() {
  const session = useContext(SessionContext)
  if (!session) throw new Error('BaseSession 缺失')
  return session
}
