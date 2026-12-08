import type { ProjectItem, SessionSummary } from '../../domain/types'

export type ContextReadPhase = 'idle' | 'pending' | 'ready' | 'error' | 'offline' | 'disabled'
export type SessionContextPresentationInput = {
  existingSession: boolean
  /** Existing operational cwd. Presentation must never select a replacement. */
  effectiveCwd?: string
  session?: SessionSummary
  phase: ContextReadPhase
  error?: string
  project?: ProjectItem | null
  projectPhase: ContextReadPhase
  projectError?: string
  runtime?: { cwd?: string; ready: boolean; loading?: boolean }
  listedSession?: SessionSummary
  draft?: { kind: 'default' } | { kind: 'fixed'; cwd: string } | { kind: 'workspace-pending' | 'workspace-unavailable'; workspace: 'project' | 'directory' }
  displayedProject?: { value: ProjectItem; source: 'workspace' | 'index' }
}
export type SessionContextPresentation = {
  directory: {
    kind: 'unknown' | 'checking' | 'known' | 'stale' | 'empty' | 'unreported' | 'conflict' | 'draft-default' | 'draft-fixed'
    path?: string
    label: string
    detail: string
    note?: string
    /** An existing path can expose the existing entry; this is not authorization. */
    canOpenFiles: boolean
  }
  project: {
    kind: 'unknown' | 'checking' | 'known' | 'stale' | 'unassociated'
    label: string
    detail: string
    note?: string
  }
}

const nonempty = (value: unknown): value is string => typeof value === 'string' && value.length > 0
const shortPath = (path: string) => path.split('/').filter(Boolean).at(-1) || '/'

function directoryPresentation(input: SessionContextPresentationInput): SessionContextPresentation['directory'] {
  const { effectiveCwd, phase, session, runtime } = input
  const path = nonempty(effectiveCwd) ? effectiveCwd : undefined
  const base = { path, canOpenFiles: Boolean(path) }
  const label = path ? `工作目录 · ${shortPath(path)}` : ''
  if (!input.existingSession) {
    if (input.draft?.kind === 'workspace-pending' || input.draft?.kind === 'workspace-unavailable') {
      if (path) return { ...base, kind: 'draft-fixed', label, detail: '保留工作区已经提供的目录；这里不会自动改用 BOT 默认目录。' }
      const place = input.draft.workspace === 'project' ? '项目' : '文件'
      return input.draft.kind === 'workspace-pending'
        ? { ...base, kind: 'checking', label: `正在读取${place}工作目录…`, detail: '工作区目录尚未读到，这不表示将使用 BOT 默认目录。' }
        : { ...base, kind: 'unknown', label: `${place}工作目录暂不可用`, detail: '需要先确认工作区目录；不会自动改用 BOT 默认目录。' }
    }
    if (input.draft?.kind === 'fixed') {
      if (!path || path !== input.draft.cwd) return { ...base, kind: 'conflict', label: label || '工作目录待核实', note: '目录信息待核实', detail: '新对话指定的目录与当前文件入口不一致。当前入口未被更改，请先核对。' }
      return { ...base, kind: 'draft-fixed', label, detail: '新对话已指定这个工作目录；发送第一条消息后才创建会话。' }
    }
    if (path) return { ...base, kind: 'known', label, detail: '这是当前新对话可用的工作目录。' }
    return { ...base, kind: 'draft-default', label: '发送时使用 BOT 默认目录', detail: '尚未创建会话；发送时由 Hermes 读取这个 BOT 的默认工作目录。' }
  }

  const runtimeKnown = Boolean(runtime?.ready && !runtime.loading && nonempty(runtime.cwd))
  const freshSummaryCwd = phase === 'ready' ? session?.cwd : undefined
  const conflicting = runtimeKnown && runtime!.cwd !== path ||
    nonempty(freshSummaryCwd) && freshSummaryCwd !== path || freshSummaryCwd === null && Boolean(path)
  if (conflicting) return { ...base, kind: 'conflict', label: label || '工作目录待核实', note: '目录记录不一致，待核实', detail: '会话中的目录记录与当前文件入口不一致。当前入口保持原目录，请先核对；这里不会自动更改工作位置。' }

  if (path) {
    if (phase === 'offline' || phase === 'disabled') return { ...base, kind: 'stale', label, note: phase === 'offline' ? '连接恢复后再核实' : '暂未核实', detail: '保留上次可用的工作目录；这不表示当前连接、文件权限或内容已经核验。' }
    if (phase === 'error') return { ...base, kind: runtimeKnown ? 'known' : 'stale', label, note: '信息更新失败，保留已有目录', detail: '本次会话信息读取失败。已有目录仍显示在这里，可通过重试信息重新核对。' }
    if (phase === 'pending') return { ...base, kind: 'known', label, note: '正在核对', detail: '保留已有工作目录，正在读取这段会话的信息。' }
    if (phase === 'idle' && !runtimeKnown) return { ...base, kind: 'stale', label, note: '保留上次记录', detail: '这次没有正在进行的目录核对；已有路径保持可读。' }
    if (!runtimeKnown && !nonempty(freshSummaryCwd)) return { ...base, kind: 'stale', label, note: '保留已有目录', detail: '会话没有提供新的工作目录信息；当前文件入口继续使用已有路径。' }
    return { ...base, kind: 'known', label, detail: '这是当前会话可用的工作目录。' }
  }
  if (phase === 'pending') return { ...base, kind: 'checking', label: '正在核实工作目录…', detail: '目录信息仍在读取，尚未确认这段会话是否记录了工作目录。' }
  if (phase === 'error') return { ...base, kind: 'unknown', label: '工作目录暂不可用', detail: '读取失败不代表没有工作目录，请重试会话信息。' }
  if (phase === 'offline' || phase === 'disabled') return { ...base, kind: 'unknown', label: '工作目录尚未核实', detail: phase === 'offline' ? '连接恢复后再读取工作目录。' : '当前未读取会话工作目录。' }
  if (phase === 'ready' && session) {
    if (session.cwd === null) return { ...base, kind: 'empty', label: '此会话未记录工作目录', detail: 'Hermes 已返回这段会话的信息，其中工作目录为空。不会自动改用其它目录。' }
    return { ...base, kind: 'unreported', label: '原生未提供工作目录信息', detail: '会话信息已读取，但没有提供可用的工作目录；这不等于已经确认未设置目录。' }
  }
  return { ...base, kind: 'unknown', label: '工作目录尚未核实', detail: '尚未读到这段会话的工作目录信息。' }
}

function projectPresentation(input: SessionContextPresentationInput): SessionContextPresentation['project'] {
  const { project, projectPhase: phase, displayedProject } = input
  const value = displayedProject?.value ?? project
  if (value) {
    const origin = displayedProject?.source === 'workspace' ? '当前工作区项目。' : displayedProject ? '保留已有关联记录中的项目。' : 'Hermes 返回的当前目录关联项目。'
    let note: string | undefined
    let detail = origin
    if (phase === 'pending') note = '目录关联正在核对'
    else if (phase === 'error') note = '目录关联更新失败'
    else if (phase === 'offline' || phase === 'disabled' || phase === 'idle') note = '保留已有项目信息'
    else if (displayedProject && project === null) detail += '当前目录没有返回关联项目，已有项目入口保持不变。'
    else if (displayedProject && project && (project.id !== value.id || project.ownerProfile !== value.ownerProfile)) {
      note = '目录关联与当前项目不同'
      detail += '目录查询返回了另一项目，当前项目入口不会自动切换。'
    }
    return { kind: phase === 'error' || phase === 'offline' || phase === 'disabled' ? 'stale' : 'known', label: `项目 · ${value.name}`, detail, note }
  }
  if (project === null) {
    if (phase === 'ready') return { kind: 'unassociated', label: '未关联项目', detail: 'Hermes 已核对此目录，未返回关联项目。' }
    return { kind: 'stale', label: '上次未关联项目', detail: '保留上次查询结果，这次尚未重新核实。', note: phase === 'pending' ? '正在核对' : phase === 'error' ? '关联更新失败' : '暂未核实' }
  }
  if (phase === 'pending') return { kind: 'checking', label: '正在核实项目…', detail: '正在由 Hermes 查询目录的项目归属。' }
  if (phase === 'error') return { kind: 'unknown', label: '项目归属暂不可用', detail: '项目归属读取失败不代表未关联项目，请重试信息。' }
  return { kind: 'unknown', label: nonempty(input.effectiveCwd) ? '项目归属尚未核实' : '项目归属待工作目录核实', detail: '尚未取得可确认的目录项目归属。' }
}

/** Pure presentation of existing projections; no requests, mutation or cwd selection. */
export function deriveSessionContextPresentation(input: SessionContextPresentationInput): SessionContextPresentation {
  return { directory: directoryPresentation(input), project: projectPresentation(input) }
}
