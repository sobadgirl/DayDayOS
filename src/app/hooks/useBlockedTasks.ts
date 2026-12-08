import { useEffect, useState } from 'react'
import type { BoardItem } from '../../domain/types'
import type { HermesDomainApi } from '../../services/gateway/domain-api'

export type BlockedTask = { key: string; boardId: string; boardName: string; taskId: string; title: string; assignee?: string }
/** One native board's task counts by status. done = done + archived; active = running + review. */
export type BoardProgress = { total: number; done: number; active: number; blocked: number }

const boardLimit = 6
const doneStatuses = new Set(['done', 'archived'])
const activeStatuses = new Set(['running', 'review'])

type Digest = { tasks: BlockedTask[]; progress: Record<string, BoardProgress> }
const emptyDigest: Digest = { tasks: [], progress: {} }

function sameDigest(a: Digest, b: Digest) {
  return a.tasks.length === b.tasks.length && a.tasks.every((task, index) => task.key === b.tasks[index].key)
    && JSON.stringify(a.progress) === JSON.stringify(b.progress)
}

/**
 * 读取前 6 个有任务的 Hermes 原生看板快照，汇总受阻任务和每个看板的进度。
 * “等你处理”与项目进度只来自这里；读取失败的看板静默跳过，不显示也不伪造数字。
 */
export function useBoardDigest(api: Pick<HermesDomainApi, 'getBoard'>, boards: BoardItem[], enabled: boolean) {
  const [digest, setDigest] = useState<Digest>(emptyDigest)
  useEffect(() => {
    if (!enabled) { setDigest(current => current.tasks.length || Object.keys(current.progress).length ? emptyDigest : current); return }
    let canceled = false
    const targets = boards.filter(board => (board.total ?? 1) > 0).slice(0, boardLimit)
    if (!targets.length) { setDigest(current => current.tasks.length || Object.keys(current.progress).length ? emptyDigest : current); return }
    void Promise.allSettled(targets.map(board => Promise.resolve().then(() => api.getBoard(board.slug ?? board.id)).then(snapshot => ({ board, snapshot })))).then(results => {
      if (canceled) return
      const next: Digest = { tasks: [], progress: {} }
      for (const result of results) {
        if (result.status !== 'fulfilled') continue
        const { board, snapshot } = result.value
        const progress: BoardProgress = { total: 0, done: 0, active: 0, blocked: 0 }
        for (const column of snapshot?.columns ?? []) for (const task of column.tasks) {
          const status = task.status ?? column.name
          progress.total++
          if (doneStatuses.has(status)) progress.done++
          else if (activeStatuses.has(status)) progress.active++
          else if (status === 'blocked') {
            progress.blocked++
            next.tasks.push({ key: `${board.id}:${task.id}`, boardId: board.id, boardName: board.name, taskId: task.id, title: task.title || '未命名任务', assignee: task.assignee ?? undefined })
          }
        }
        next.progress[board.id] = progress
      }
      setDigest(current => sameDigest(current, next) ? current : next)
    })
    return () => { canceled = true }
  }, [api, boards, enabled])
  return digest
}

/** 只需要受阻任务的调用方使用。 */
export function useBlockedTasks(api: Pick<HermesDomainApi, 'getBoard'>, boards: BoardItem[], enabled: boolean) {
  return useBoardDigest(api, boards, enabled).tasks
}
