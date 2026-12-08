import { Columns3, FolderKanban, RefreshCw } from 'lucide-react'
import { useEffect } from 'react'
import type { BoardItem, BoardSnapshot, ProjectItem } from '../domain/types'
import { useWorkspacePanels, WorkspacePane, WorkspacePanelTabs } from './WorkspacePanels'
import { boardProjectContext } from './board-project-context'
import { KanbanColumns } from './KanbanColumns'
import './workspace-layout.css'
import './page-layout.css'


type BoardsViewProps = { boards: BoardItem[]; projects?: ProjectItem[]; snapshot?: BoardSnapshot | null; selectedBoard?: string; onSelectBoard: (board: BoardItem) => void; onRefresh: () => void; error?: string; loading?: boolean }

export function BoardsView({ boards, projects = [], snapshot, selectedBoard, onSelectBoard, onRefresh, error, loading }: BoardsViewProps) {
  const panels = useWorkspacePanels(selectedBoard ? 'board' : 'list', {
    continuityKey: selectedBoard, availablePanels: ['board', 'list'],
  })
  const active = boards.find(board => board.id === selectedBoard)
  const relationship = active ? boardProjectContext(active, projects) : undefined
  useEffect(() => { if (selectedBoard) panels.show('board') }, [selectedBoard, panels.show])
  return <section className="page-width wl-workspace pl-boards-view" aria-label="看板工作区">
    <WorkspacePanelTabs panels={panels} items={[{ id: 'list', label: '看板清单' }, { id: 'board', label: '任务看板' }]} />
    <div className="wl-columns">
      <WorkspacePane panels={panels} id="list" label="看板清单" className="pl-board-list" collapsible>
        <div className="wl-scroll">
          {boards.map(board => <button type="button" className={`pl-board-row ${board.id === selectedBoard ? 'is-active' : ''}`} key={board.id} aria-pressed={board.id === selectedBoard} onClick={() => { onSelectBoard(board); panels.show('board') }}>
            <span className="project-color" style={{ background: board.color }} /><span><strong title={board.name}>{board.name}</strong><small>{boardProjectContext(board, projects).label}</small><small>{typeof board.total === 'number' ? `${board.total} 个任务` : '任务数未提供'}{board.current ? ' · 当前' : ''}</small></span>
          </button>)}
          {!boards.length && (loading ? <div className="hl-chat-loading" role="status">正在读取看板…</div> : error ? <div className="hl-chat-error" role="alert"><span>{error}</span><button type="button" onClick={onRefresh}>重试看板清单</button></div> : <div className="empty-panel"><Columns3 size={20} /><p>Hermes 当前没有可用的看板。</p></div>)}
        </div>
      </WorkspacePane>
      <WorkspacePane panels={panels} id="board" label="任务看板" className="pl-board-content" heading={false}>
        <header className="pl-board-heading"><div><h1>{active?.name ?? '看板'}</h1><p title={relationship?.detail}><FolderKanban size={13} />{relationship?.label ?? '选择一个看板查看任务和进展'}</p></div><button type="button" className="ghost-action" onClick={onRefresh} disabled={loading}><RefreshCw size={15} />刷新看板</button></header>
        {relationship?.kind === 'ambiguous' && <p className="pl-board-description" role="note">{relationship.detail}</p>}
        {active?.description && <p className="pl-board-description">{active.description}</p>}
        {error && <div className="hl-chat-error" role="alert"><span>{error}</span><button type="button" onClick={onRefresh}>重试</button></div>}
        {loading ? <div className="hl-chat-loading" role="status">正在读取看板…</div> : snapshot && active ? <>
          <KanbanColumns snapshot={snapshot} label={`${active.name} 任务状态`} />
        </> : !error && <div className="pl-board-empty"><Columns3 size={28} /><p>{active ? '暂未读取到看板内容。' : '从看板清单选择一个看板。'}</p></div>}
      </WorkspacePane>
    </div>
  </section>
}
