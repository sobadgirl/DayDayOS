import { createContext } from 'react'
import type { NativeCompletion } from '../chat-composer/types'

/*
 * 工作目录文件查找上下文（供 `@` 引用、断链找回、本地图片与 `.dbase` 嵌入共用）。
 * 文本编辑明确不支持 Obsidian `[[...]]` / `![[...]]` 语法，仅支持标准 Markdown 超链接与图片语法。
 */

/** Where workspace files are searched. Provided by the host for each file view; absent means no lookup. */
export type WikiScopeValue = { profile: string; root: string; search: (word: string) => Promise<NativeCompletion[]> }
export const WikiScope = createContext<WikiScopeValue | undefined>(undefined)
