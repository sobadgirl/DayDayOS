import type { BoardSnapshot } from '../domain/types'
import './page-layout.css'

const columnLabels: Record<string, string> = { triage: '待分流', todo: '待办', scheduled: '已排期', ready: '就绪', running: '进行中', blocked: '受阻', review: '待评审', done: '已完成', archived: '已归档' }
export const columnLabel = (name: string) => columnLabels[name] ?? name

/** 原生看板快照的只读列视图；看板页与项目“看板”页签共用。 */
export function KanbanColumns({ snapshot, label }: { snapshot: BoardSnapshot; label: string }) {
  return <>
    <div className="pl-kanban-columns" aria-label={label}>
      {snapshot.columns.map(column => <section className={'pl-kanban-column' + (column.tasks.length ? '' : ' is-empty') + (column.name === 'blocked' && column.tasks.length ? ' is-blocked' : '')} key={column.name} aria-label={column.name}><header><strong title={column.name}>{columnLabel(column.name)}</strong><span>{column.tasks.length}</span></header><div className="pl-kanban-tasks">{column.tasks.map(task => <article className="pl-kanban-task" key={task.id}><strong>{task.title ?? task.id}</strong>{task.summary && <p>{task.summary}</p>}<small>{task.assignee ?? '未分配'}</small></article>)}{!column.tasks.length && <p className="wl-muted">暂无任务</p>}</div></section>)}
    </div>
    {!snapshot.columns.some(column => column.tasks.length) && <div className="pl-board-empty-note">这个看板还没有任务。</div>}
  </>
}
