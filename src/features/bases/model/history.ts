/* 撤销与重做：只记应用里对记录属性的修改，关掉数据库后清空。 */
import type { Changes } from '../data/notes'

export type Step = { path: string; before: Changes; after: Changes }
export type History = { undo: Step[][]; redo: Step[][] }

const LIMIT = 100
export const newHistory = (): History => ({ undo: [], redo: [] })
export function record(history: History, steps: Step[]) {
  if (!steps.length) return
  history.undo.push(steps)
  if (history.undo.length > LIMIT) history.undo.shift()
  history.redo = []
}
