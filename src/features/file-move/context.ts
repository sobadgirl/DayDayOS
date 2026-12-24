import { createContext } from 'react'
import type { FileItem } from '../../domain/types'

/** rename：只改名；into：拖放到的目标文件夹。两者都没有时由用户填写新位置。 */
export type MoveOptions = { rename?: boolean; into?: string }

/** 只在项目文件树里提供；version 在移动完成后增加，让展开的子目录重读。 */
export const FileMoveContext = createContext<{
  request: (file: FileItem, options?: MoveOptions) => void
  rename?: (sourcePath: string, nextFileName: string) => Promise<void>
  /** 目录里的内容在对话框之外被改过（复制、回收、改顺序）：让目录与树重读。 */
  changed?: () => void
  version: number
} | null>(null)
