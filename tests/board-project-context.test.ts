import { describe, expect, it } from 'vitest'
import { boardProjectContext } from '../src/components/board-project-context'
import type { BoardItem, ProjectItem } from '../src/domain/types'
const board = (extra: Partial<BoardItem> = {}): BoardItem => ({ id: 'product', slug: 'product', name: '产品看板', description: '', color: '', projectCount: 0, projectId: null, projectName: null, ...extra })
const project = (id: string, ownerProfile = 'default', extra: Partial<ProjectItem> = {}): ProjectItem => ({ id, ownerProfile, name: `项目 ${id}`, description: '', color: '', folders: 1, sessions: 0, boardSlug: 'product', ...extra })

describe('native project/board display context', () => {
  it('recovers a one-way native project binding when board metadata has no reverse project fields', () => {
    expect(boardProjectContext(board(), [project('one')])).toEqual({ kind: 'linked', label: '项目 one' })
  })
  it('matches exact native slug, never a similar slug, display name or folder path', () => {
    expect(boardProjectContext(board(), [project('one', 'default', { boardSlug: 'product-child' }), project('two', 'default', { boardSlug: null, name: '产品看板', primaryPath: '/product' })])).toEqual({ kind: 'independent', label: '独立看板' })
  })
  it('does not select the first owner when multiple profile stores reference the same board', () => {
    const context = boardProjectContext(board(), [project('same-id', 'owner-a'), project('same-id', 'owner-b')])
    expect(context.kind).toBe('ambiguous')
    expect(context.label).toBe('关联项目待确认')
    expect(context.detail).toContain('owner-a')
    expect(context.detail).toContain('owner-b')
  })
  it('does not turn duplicate rows of the same profile/project identity into multiple associations', () => {
    expect(boardProjectContext(board(), [project('one'), project('one')]).kind).toBe('linked')
  })
  it('retains explicit board metadata ahead of a conflicting reverse reference', () => {
    expect(boardProjectContext(board({ projectId: 'official', projectName: '原生关联项目' }), [project('other')])).toEqual({ kind: 'linked', label: '原生关联项目' })
    expect(boardProjectContext(board({ projectId: 'unavailable' }), [project('other')])).toEqual({ kind: 'unresolved', label: '已关联项目，项目名称暂不可用' })
  })
  it('resolves a missing native project name by exact project ID without conflating duplicate IDs under distinct owners', () => {
    expect(boardProjectContext(board({ projectId: 'one' }), [project('one')]).label).toBe('项目 one')
    expect(boardProjectContext(board({ projectId: 'one' }), [project('one', 'a'), project('one', 'b')]).kind).toBe('ambiguous')
  })
})
