import { useState, type ReactNode } from 'react'

const PAGE = 200

/** 一次最多渲染 PAGE 条，点“显示更多”追加。 */
export function useRowLimit(total: number): { take: <T>(rows: T[], used?: number) => T[]; more: ReactNode } {
  const [limit, setLimit] = useState(PAGE)
  return {
    take: (rows, used = 0) => rows.slice(0, Math.max(0, limit - used)),
    more: total > limit ? <button type="button" className="base-quiet" onClick={() => setLimit(value => value + PAGE)}>显示更多（共 {total} 条）</button> : null,
  }
}
