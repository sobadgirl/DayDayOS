import { createContext } from 'react'
import type { FileItem } from '../../domain/types'

export type CreateKind = 'document' | 'base' | 'folder'

export type FileCreateIO = {
  readFileContent: (path: string, profile?: string) => Promise<unknown>
  writeFile: (path: string, content: string, profile?: string) => Promise<unknown>
}

/** version 在新建完成后增加，让展开的子目录重读。 */
export const FileCreateContext = createContext<{
  request: (folder: FileItem, kind: CreateKind) => void
  canCreateFolder?: boolean
  io?: FileCreateIO
  notifyCreated?: () => void
  version: number
} | null>(null)
