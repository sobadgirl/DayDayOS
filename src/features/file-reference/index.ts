import { looksLikeSlashCommand } from '@hermes/shared'
import type { ComposerApi } from '../chat-composer/types'

export type FileReferenceInput = {
  file: {
    ownerProfile: string
    /** The actual path returned by the file workspace, never a display label. */
    path: string
    binary: boolean
    truncated: boolean
    dirty: boolean
  }
  chat: {
    profile: string
    cwd?: string
    /** Persisted session identity. An existing session must first resume its runtime. */
    sessionId?: string
    runtimeSessionId?: string
    /** New drafts only: the cwd is fixed for their eventual create, not a browsing path. */
    cwdIsFixed?: boolean
    draftScope?: string
  }
}

export type ReadyFileReference = {
  status: 'ready'
  identityKey: string
  token: string
  verification: 'native-listing' | 'draft-syntax'
  notice: string
}
export type UnavailableFileReference = {
  status: 'unavailable'
  identityKey: string
  code: 'identity' | 'unsaved' | 'incomplete' | 'path' | 'cwd' | 'outside-cwd' | 'resume' | 'draft-owner' | 'native-unconfirmed'
  message: string
}
export type FileReferenceResult = ReadyFileReference | UnavailableFileReference

/** Compare after awaiting preparation; the host must also fence authentication changes. */
export function fileReferenceIdentity(input: FileReferenceInput): string {
  const { file, chat } = input
  return JSON.stringify([file.ownerProfile, file.path, file.binary, file.truncated, file.dirty,
    chat.profile, chat.sessionId ?? null, chat.runtimeSessionId ?? null, chat.cwd ?? null,
    chat.cwdIsFixed === true, chat.draftScope ?? null])
}

const invalidCharacters = /[\u0000-\u001f\u007f]/

function absolutePath(value: string): string | undefined {
  if (!value.startsWith('/') || value.startsWith('//') || invalidCharacters.test(value)) return
  const parts = value.split('/')
  // Resolving dot segments in the browser could change a symlink-sensitive native path.
  if (parts.some(part => part === '.' || part === '..')) return
  return `/${parts.filter(Boolean).join('/')}`
}

function candidatePath(value: string, cwd: string): string | undefined {
  if (invalidCharacters.test(value)) return
  return absolutePath(value.startsWith('/') ? value : `${cwd}/${value}`)
}

function relativeToCwd(path: string, cwd: string): string {
  return cwd === '/' ? path.slice(1) : path.slice(cwd.length + 1)
}

function fileToken(path: string): string | undefined {
  // Native parsing has no quote escaping. Always quote, including names ending in
  // punctuation or :12 (otherwise parsed as punctuation / a line range).
  for (const quote of ['`', '"', "'"]) {
    if (!path.includes(quote)) return `@file:${quote}${path}${quote}`
  }
}

/**
 * Prepare a native token, without reading file content, sending, creating a session,
 * or mutating any draft. Completion is advisory: Hermes still resolves symlinks,
 * applies its sensitive-path rules, and reads the saved file when the user sends.
 */
export async function prepareFileReference(
  api: Pick<ComposerApi, 'completeReferences'>,
  input: FileReferenceInput,
): Promise<FileReferenceResult> {
  const identityKey = fileReferenceIdentity(input)
  const { file, chat } = input
  const unavailable = (code: UnavailableFileReference['code'], message: string): UnavailableFileReference =>
    ({ status: 'unavailable', identityKey, code, message })
  if (!file.ownerProfile.trim() || !chat.profile.trim()) return unavailable('identity', '请先选择明确的文件和对话 BOT。')
  if (file.dirty) return unavailable('unsaved', '请先保存文件，再加入引用。Hermes 会在发送时读取磁盘上的内容。')
  if (file.binary || file.truncated) return unavailable('incomplete', '当前文件不是完整文本，暂不支持从这里加入引用。请在 Hermes 中处理该文件。')
  const path = absolutePath(file.path)
  if (!path) return unavailable('path', '这个路径无法准确转换成原生文件引用。请在 Hermes 中直接选择文件。')
  const cwd = chat.cwd && absolutePath(chat.cwd)
  if (!cwd) return unavailable('cwd', '尚未确认对话的工作目录，请先选择项目或固定工作目录。')
  if (path === cwd || !path.startsWith(cwd === '/' ? '/' : `${cwd}/`)) {
    return unavailable('outside-cwd', '文件不在当前对话的工作目录内。请在文件所属项目或目录中新建对话，再引用此文件。')
  }
  // 与 `@` 补全及 Desktop 一致，使用相对当前会话 cwd 的路径，避免标签展开为冗长绝对路径。
  const relative = relativeToCwd(path, cwd)
  const token = fileToken(relative)
  if (!token) return unavailable('path', '这个路径无法准确转换成原生文件引用。请在 Hermes 中直接选择文件。')
  const notice = '已加入输入；发送时由 Hermes 读取已保存文件。'
  if (!chat.sessionId && !chat.runtimeSessionId) {
    if (!chat.cwdIsFixed) return unavailable('cwd', '新对话尚未固定工作目录。请先选择项目或工作目录，再加入引用。')
    if (file.ownerProfile !== chat.profile) {
      try {
        const candidates = await api.completeReferences({ profile: chat.profile, cwd }, `@file:${relative}`)
        const matched = candidates.some(item => !item.unavailable && item.text.startsWith('@file:')
          && candidatePath(item.text.slice('@file:'.length), cwd) === path)
        if (matched) return { status: 'ready', identityKey, token, verification: 'native-listing', notice }
      } catch {
        // Fall through to the clear draft-owner message below without leaking raw errors.
      }
      return unavailable('draft-owner', '新对话的 BOT 与文件所属 BOT 不同，尚未核实文件可达。请先切换为文件所属 BOT，或在已有对话中重新选择。')
    }
    return { status: 'ready', identityKey, token, verification: 'draft-syntax', notice }
  }
  if (!chat.runtimeSessionId) return unavailable('resume', '对话正在恢复，尚未确认文件引用。请等待对话加载完成后重试。')
  try {
    const candidates = await api.completeReferences(
      { profile: chat.profile, sessionId: chat.runtimeSessionId, cwd },
      `@file:${path}`,
    )
    // Native listing returns raw relative paths (methods_complete._dir_listing_items).
    // Do not trust display text, a same-named sibling, @folder, or a prefix-only match.
    const matched = candidates.some(item => !item.unavailable && item.text.startsWith('@file:')
      && candidatePath(item.text.slice('@file:'.length), cwd) === path)
    if (matched) return { status: 'ready', identityKey, token, verification: 'native-listing', notice }
  } catch {
    // Raw transport errors may contain local configuration details; do not echo them.
  }
  return unavailable('native-unconfirmed', 'Hermes 未能在当前对话中确认这个文件。请检查工作目录，或在文件所属项目中新建对话后重试。')
}

export function fileReferenceDraftError(draft: string): string | undefined {
  if (looksLikeSlashCommand(draft.trimStart())) return '输入区正在填写命令或技能。请先完成或清除这条输入，再加入文件引用。'
}

/** Preserve the exact existing text. The caller owns the correct conversation draft. */
export function appendFileReference(draft: string, reference: ReadyFileReference): string {
  const error = fileReferenceDraftError(draft)
  if (error) throw new Error(error)
  if (!draft) return `${reference.token} `
  return /\s$/.test(draft) ? `${draft}${reference.token} ` : `${draft} ${reference.token} `
}
