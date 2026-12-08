// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { useBlockedTasks } from '../src/app/hooks/useBlockedTasks'
import { BoardsView } from '../src/components/BoardsView'
import type { BoardItem, BoardSnapshot } from '../src/domain/types'

const board = (id: string, total = 2): BoardItem => ({ id, slug: id, name: '看板 ' + id, description: '', color: 'var(--accent)', projectCount: 1, total })
function Probe({ api, boards, enabled = true }: { api: { getBoard: (slug?: string) => Promise<BoardSnapshot> }; boards: BoardItem[]; enabled?: boolean }) {
  const tasks = useBlockedTasks(api, boards, enabled)
  return <ul>{tasks.map(task => <li key={task.key}>{task.boardName}:{task.title}</li>)}</ul>
}
afterEach(cleanup)

it('collects only blocked tasks from native boards and ignores boards that fail to read', async () => {
  const getBoard = vi.fn(async (slug?: string) => {
    if (slug === 'broken') throw new Error('offline')
    return { columns: [{ name: 'todo', tasks: [{ id: 't1', title: '普通任务' }] }, { name: 'blocked', tasks: [{ id: 't2', title: '受阻任务', assignee: 'dev' }] }] }
  })
  render(<Probe api={{ getBoard }} boards={[board('a'), board('broken')]} />)
  expect(await screen.findByText('看板 a:受阻任务')).toBeTruthy()
  expect(screen.queryByText(/普通任务/)).toBeNull()
  expect(getBoard).toHaveBeenCalledTimes(2)
})

it('does not read boards while disconnected or when a board has no tasks', async () => {
  const getBoard = vi.fn(async () => ({ columns: [] }))
  render(<Probe api={{ getBoard }} boards={[board('a')]} enabled={false} />)
  render(<Probe api={{ getBoard }} boards={[board('empty', 0)]} />)
  await waitFor(() => expect(getBoard).not.toHaveBeenCalled())
})

it('shows localized column names while keeping the native status name as the accessible label', () => {
  const snapshot: BoardSnapshot = { columns: [{ name: 'blocked', tasks: [{ id: 't', title: '卡住了' }] }, { name: 'triage', tasks: [] }] }
  render(<BoardsView boards={[board('a')]} snapshot={snapshot} selectedBoard="a" onSelectBoard={vi.fn()} onRefresh={vi.fn()} />)
  expect(screen.getByRole('region', { name: 'blocked' }).textContent).toContain('受阻')
  expect(screen.getByRole('region', { name: 'triage' }).textContent).toContain('待分流')
})
