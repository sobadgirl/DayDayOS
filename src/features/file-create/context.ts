import { createContext } from 'react'
import type { FileItem } from '../../domain/types'

export type CreateKind = 'document' | 'base' | 'folder'

/** version 在新建完成后增加，让展开的子目录重读。 */
export const FileCreateContext = createContext<{
  request: (folder: FileItem, kind: CreateKind) => void
  canCreateFolder?: boolean
  version: number
} | null>(null)
