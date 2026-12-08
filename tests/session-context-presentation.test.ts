import { describe, expect, it } from 'vitest'
import { deriveSessionContextPresentation as derive, type SessionContextPresentationInput } from '../src/features/session-context/presentation'
import type { ProjectItem, SessionSummary } from '../src/domain/types'

const session = (cwd?: string | null): SessionSummary => ({ id: 'stored', profile: 'owner', title: '原生会话', preview: '', cwd })
const project = (id = 'native', ownerProfile = 'owner'): ProjectItem => ({ id, ownerProfile, name: `项目 ${id}`, description: '', folders: 1, sessions: 0, color: '#fff' })
const input = (values: Partial<SessionContextPresentationInput> = {}): SessionContextPresentationInput => ({ existingSession: true, phase: 'pending', projectPhase: 'idle', ...values })

describe('native context knowledge without changing the operational cwd', () => {
  it('does not describe a cold deep link as a confirmed empty directory or unassociated project', () => {
    const view = derive(input())
    expect(view.directory).toMatchObject({ kind: 'checking', label: '正在核实工作目录…', canOpenFiles: false })
    expect(view.project.kind).toBe('unknown')
    expect(view.project.label).toContain('待工作目录核实')
  })

  it.each(['pending', 'error', 'offline', 'idle'] as const)('keeps a listed path readable during %s', phase => {
    const data = input({ phase, effectiveCwd: '/项目/工作 目录', listedSession: session('/项目/工作 目录') })
    const view = derive(data)
    expect(view.directory.path).toBe('/项目/工作 目录')
    expect(view.directory.canOpenFiles).toBe(true)
    expect(view.directory.note).toBeTruthy()
    expect(view.directory.label).toContain('工作 目录')
    expect(view.directory.kind).not.toBe('empty')
    expect(data.effectiveCwd).toBe('/项目/工作 目录')
  })

  it('keeps a ready runtime path while independent summary metadata is still loading', () => {
    const view = derive(input({ effectiveCwd: '/runtime', runtime: { cwd: '/runtime', ready: true } }))
    expect(view.directory).toMatchObject({ path: '/runtime', kind: 'known', note: '正在核对', canOpenFiles: true })
  })

  it('distinguishes explicit null, omitted cwd, and metadata failure', () => {
    expect(derive(input({ phase: 'ready', session: session(null) })).directory.kind).toBe('empty')
    expect(derive(input({ phase: 'ready', session: session() })).directory.kind).toBe('unreported')
    expect(derive(input({ phase: 'error', error: 'failed' })).directory).toMatchObject({ kind: 'unknown', label: '工作目录暂不可用' })
  })

  it('does not infer an empty directory from runtime readiness without a reported cwd', () => {
    expect(derive(input({ phase: 'idle', runtime: { ready: true } })).directory.kind).toBe('unknown')
    expect(derive(input({ phase: 'ready', session: session(), runtime: { ready: true } })).directory.kind).toBe('unreported')
  })

  it.each(['/fresh', null] as const)('keeps the actual file entry when fresh metadata disagrees: %s', cwd => {
    const view = derive(input({ phase: 'ready', effectiveCwd: '/listed-old', listedSession: session('/listed-old'), session: session(cwd) }))
    expect(view.directory).toMatchObject({ kind: 'conflict', path: '/listed-old', canOpenFiles: true })
    expect(view.directory.note).toContain('待核实')
  })

  it('does not silently select a newly read path if the operational cwd is not available', () => {
    expect(derive(input({ phase: 'ready', session: session('/native') })).directory).toMatchObject({ kind: 'conflict', path: undefined, canOpenFiles: false })
  })

  it('does not turn a confirmed null into an empty-directory message when a runtime path is still active', () => {
    const view = derive(input({ phase: 'ready', session: session(null), effectiveCwd: '/runtime', runtime: { ready: true, cwd: '/runtime' } }))
    expect(view.directory).toMatchObject({ kind: 'conflict', path: '/runtime', canOpenFiles: true })
  })

  it('does not imply that an available runtime path failed when only metadata refresh failed', () => {
    const view = derive(input({ phase: 'error', effectiveCwd: '/runtime', runtime: { ready: true, cwd: '/runtime' } }))
    expect(view.directory).toMatchObject({ kind: 'known', path: '/runtime' })
    expect(view.directory.note).not.toContain('上次')
  })

  it('does not mistake a stale list for a fresh conflict after summary and runtime agree', () => {
    const view = derive(input({ phase: 'ready', effectiveCwd: '/current', session: session('/current'), runtime: { ready: true, cwd: '/current' }, listedSession: session('/old') }))
    expect(view.directory).toMatchObject({ kind: 'known', path: '/current' })
    expect(view.directory.note).toBeUndefined()
  })

  it('keeps a known path when only project lookup fails', () => {
    const view = derive(input({ phase: 'ready', effectiveCwd: '/work', session: session('/work'), projectPhase: 'error', projectError: 'lookup failed' }))
    expect(view.directory.kind).toBe('known')
    expect(view.directory.note).toBeUndefined()
    expect(view.project).toMatchObject({ kind: 'unknown', label: '项目归属暂不可用' })
  })

  it('separates fixed draft directories from the ordinary send-time default policy', () => {
    const fixed = derive(input({ existingSession: false, phase: 'idle', effectiveCwd: '/固定/中文 路径', draft: { kind: 'fixed', cwd: '/固定/中文 路径' } }))
    expect(fixed.directory).toMatchObject({ kind: 'draft-fixed', path: '/固定/中文 路径', canOpenFiles: true })
    expect(fixed.directory.detail).toContain('才创建会话')
    const defaultDraft = derive(input({ existingSession: false, phase: 'idle', draft: { kind: 'default' } }))
    expect(defaultDraft.directory).toMatchObject({ kind: 'draft-default', path: undefined, label: '发送时使用 BOT 默认目录', canOpenFiles: false })
  })

  it('does not fabricate a ready file entry from a fixed draft declaration alone', () => {
    expect(derive(input({ existingSession: false, draft: { kind: 'fixed', cwd: '/declared' } })).directory).toMatchObject({ kind: 'conflict', path: undefined, canOpenFiles: false })
  })

  it.each(['project', 'directory'] as const)('does not turn an unresolved fixed %s workspace into a default-directory draft', workspace => {
    const pending = derive(input({ existingSession: false, draft: { kind: 'workspace-pending', workspace } }))
    expect(pending.directory).toMatchObject({ kind: 'checking', canOpenFiles: false })
    expect(pending.directory.label).toContain('正在读取')
    const unavailable = derive(input({ existingSession: false, draft: { kind: 'workspace-unavailable', workspace } }))
    expect(unavailable.directory).toMatchObject({ kind: 'unknown', canOpenFiles: false })
    expect(unavailable.directory.label).toContain('暂不可用')
    expect(unavailable.directory.label).not.toContain('默认')
  })

  it('keeps an already supplied fixed workspace path even if its metadata is still pending', () => {
    expect(derive(input({ existingSession: false, effectiveCwd: '/known', draft: { kind: 'workspace-pending', workspace: 'directory' } })).directory)
      .toMatchObject({ kind: 'draft-fixed', path: '/known', canOpenFiles: true })
  })
})

describe('project display and directory attribution have distinct responsibilities', () => {
  it.each(['pending', 'error', 'ready'] as const)('retains a selected cross-owner workspace project during lookup %s', phase => {
    const view = derive(input({ effectiveCwd: '/work', projectPhase: phase, project: phase === 'ready' ? null : undefined, displayedProject: { value: project('workspace', 'different-owner'), source: 'workspace' } }))
    expect(view.project.label).toBe('项目 · 项目 workspace')
    expect(view.project.detail).toContain('当前工作区项目')
    expect(view.project.kind).not.toBe('unassociated')
  })

  it('keeps an index project and explains a different directory result without selecting it', () => {
    const view = derive(input({ projectPhase: 'ready', project: project('lookup', 'peer'), displayedProject: { value: project('existing'), source: 'index' } }))
    expect(view.project.label).toBe('项目 · 项目 existing')
    expect(view.project.note).toContain('不同')
    expect(view.project.detail).toContain('不会自动切换')
  })

  it('keeps an already known lookup project through refresh failure', () => {
    const view = derive(input({ projectPhase: 'error', project: project() }))
    expect(view.project).toMatchObject({ kind: 'stale', label: '项目 · 项目 native', note: '目录关联更新失败' })
  })

  it('only describes the directory as unassociated after a successful null result', () => {
    expect(derive(input({ projectPhase: 'ready', project: null })).project.kind).toBe('unassociated')
    expect(derive(input({ projectPhase: 'pending', project: null })).project).toMatchObject({ kind: 'stale', note: '正在核对' })
    expect(derive(input({ projectPhase: 'error', project: null })).project.kind).toBe('stale')
    expect(derive(input({ projectPhase: 'error' })).project.kind).toBe('unknown')
  })
})
