import { useCallback } from 'react'
import { useTabHold } from '../file-tabs/tab-retention'

/** 笔记、附件和伴生配置的写入不经过 .dbase 文本编辑器。每个请求独立持有标签，直到完成或失败。 */
export function useBaseWrite() {
  const hold = useTabHold()
  return useCallback(async <T>(task: () => Promise<T>) => {
    const release = hold()
    try { return await task() } finally { release() }
  }, [hold])
}
