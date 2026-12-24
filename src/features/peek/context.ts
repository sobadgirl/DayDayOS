import { createContext } from 'react'

/** 已经在文件弹窗里时，再点链接就在原弹窗里换内容，不叠新弹窗。 */
export const PeekContext = createContext<((path: string, options?: { newTab?: boolean }) => void) | null>(null)
