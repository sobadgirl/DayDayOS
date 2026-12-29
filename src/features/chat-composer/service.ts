import { loadModelCatalog } from './model-service'
import { looksLikeSlashCommand, parseCommandDispatch, parseSlashCommand } from '@hermes/shared'
import {
  type CommandsCatalogLike,
  desktopRetiredSlashNotice,
  desktopSlashUnavailableMessage,
  desktopSubcommandUnavailableMessage,
  isDesktopSlashCommand,
  rememberDesktopCommandsCatalog,
  resolveDesktopCommand,
} from '../../vendor/hermes-desktop/lib/desktop-slash-commands'
import type { CommandOutcome, ComposerApi, ComposerCatalog, ComposerContext, ComposerRequest, NativeCompletion, PreparedSkillSubmission, SlashCompletion } from './types'

function ownerParams(context: ComposerContext, cwd = false): Record<string, unknown> {
  if (!context.profile.trim()) throw new Error('请选择明确的 BOT。')
  return { profile: context.profile, ...(context.sessionId ? { session_id: context.sessionId } : {}), ...(cwd && context.cwd ? { cwd: context.cwd } : {}) }
}
const entries = (value: unknown): NativeCompletion[] => Array.isArray(value)
  ? value.filter((row): row is NativeCompletion => Boolean(row && typeof row === 'object' && typeof row.text === 'string' && row.text)) : []

const REFERENCE_STARTERS: NativeCompletion[] = [
  { text: '@diff', display: '@diff', meta: 'git diff' },
  { text: '@staged', display: '@staged', meta: 'staged diff' },
  { text: '@file:', display: '@file:', meta: '引用文件' },
  { text: '@folder:', display: '@folder:', meta: '引用文件夹' },
  { text: '@url:', display: '@url:', meta: '抓取链接' },
  { text: '@git:', display: '@git:', meta: 'git log' },
]

function filterReferences(items: NativeCompletion[]): NativeCompletion[] {
  // Bare @profile requires Bot Mode's separate roster middleware. It is not a file
  // reference or an instruction to route this message to another BOT.
  return items.filter(row => /^@[\w-]+:/.test(row.text) || /^@(diff|staged)$/.test(row.text))
}

function starterFallback(word: string): NativeCompletion[] {
  const trimmed = word.trim()
  if (!trimmed.startsWith('@')) return []
  const query = trimmed.slice(1).toLowerCase()
  if (!query) return REFERENCE_STARTERS
  if (query.includes(':') || query.includes('/')) return []
  return REFERENCE_STARTERS.filter(item => item.text.slice(1).replace(/:$/, '').toLowerCase().startsWith(query))
}

async function fetchPluginReferences(context: ComposerContext, word: string): Promise<NativeCompletion[] | null> {
  if (!context.cwd || typeof fetch !== 'function') return null
  try {
    const response = await fetch('/api/plugins/daydayos/references/complete', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ owner: context.profile, cwd: context.cwd, word, limit: 30 }),
    })
    if (!response.ok) return null
    const data = await response.json() as { items?: unknown }
    return filterReferences(entries(data.items))
  } catch {
    return null
  }
}

/** The same discovery/dispatch protocols as Desktop; no static skill or command inventory. */
export class HermesComposerApi implements ComposerApi {
  constructor(private readonly request: ComposerRequest) {}

  async models(context: ComposerContext) {
    ownerParams(context)
    return loadModelCatalog(this.request, context.profile, context.sessionId)
  }

  async catalog(context: ComposerContext): Promise<ComposerCatalog> {
    const result = await this.request<Partial<ComposerCatalog>>('commands.catalog', ownerParams(context))
    if (!Array.isArray(result.pairs)) throw new Error('Hermes 没有返回有效的命令目录。')
    const retired = result.retired && typeof result.retired === 'object' && !Array.isArray(result.retired)
      ? Object.fromEntries(Object.entries(result.retired).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
      : undefined
    const mapped: ComposerCatalog = {
      pairs: result.pairs.filter((row): row is [string, string] => Array.isArray(row) && typeof row[0] === 'string' && typeof row[1] === 'string'),
      canon: result.canon ?? {}, commands: result.commands ?? {}, sub: result.sub ?? {}, skills: result.skills ?? {},
      ...(retired && Object.keys(retired).length ? { retired } : {}),
      // Discovery errors can contain local configuration values. Expose the limitation, not raw payloads.
      ...(result.warning ? { warning: 'Hermes 的部分命令或技能暂时无法读取，请重试。' } : {})
    }
    rememberDesktopCommandsCatalog(mapped as CommandsCatalogLike, context.sessionId)
    return mapped
  }

  async completeSlash(context: ComposerContext, text: string): Promise<SlashCompletion> {
    const result = await this.request<SlashCompletion>('complete.slash', { ...ownerParams(context), text })
    return { items: entries(result.items), ...(Number.isSafeInteger(result.replace_from) && result.replace_from! >= 0 ? { replace_from: result.replace_from } : {}) }
  }

  async completeReferences(context: ComposerContext, word: string): Promise<NativeCompletion[]> {
    ownerParams(context, true)
    // Hermes' shared gateway returns [] for `complete.path` without a session_id.
    // For new drafts with a fixed cwd, use DayDayOS' own plugin completion API first.
    if (!context.sessionId && context.cwd) {
      const pluginItems = await fetchPluginReferences(context, word)
      if (pluginItems !== null) return pluginItems.length ? pluginItems : starterFallback(word)
    }
    const result = await this.request<{ items?: NativeCompletion[] }>('complete.path', { ...ownerParams(context, true), word })
    const items = filterReferences(entries(result.items))
    return items.length ? items : (!context.sessionId ? starterFallback(word) : [])
  }

  /** Follows Desktop's runExec / runRpc: RPC surface or slash.exec, then command.dispatch. */
  async runCommand(context: ComposerContext, text: string, aliasDepth = 0): Promise<CommandOutcome> {
    if (!context.sessionId) throw new Error('请先发送一条消息创建会话，再执行这个命令。')
    const command = text.trim()
    const retired = desktopRetiredSlashNotice(command, context.sessionId)
    if (retired) return { kind: 'output', text: retired }
    const { name, arg } = parseSlashCommand(command)
    if (!isDesktopSlashCommand(name, arg)) return { kind: 'output', text: desktopSlashUnavailableMessage(name) ?? `/${name} 不能在这里执行。` }
    const blocked = desktopSubcommandUnavailableMessage(name, arg)
    if (blocked) return { kind: 'output', text: blocked }

    const handle = async (dispatch: NonNullable<ReturnType<typeof parseCommandDispatch>>): Promise<CommandOutcome> => {
      if (dispatch.type === 'exec' || dispatch.type === 'plugin') return { kind: 'output', text: dispatch.output ?? '(no output)' }
      if (dispatch.type === 'alias') {
        if (aliasDepth > 3) throw new Error(`/${name} 的别名层级过多。`)
        return this.runCommand(context, `/${dispatch.target}${arg ? ` ${arg}` : ''}`, aliasDepth + 1)
      }
      const notice = 'notice' in dispatch ? dispatch.notice?.trim() : undefined
      const message = ('message' in dispatch ? dispatch.message : '')?.trim() ?? ''
      if (dispatch.type === 'prefill') return { kind: 'prefill', message, notice }
      if (!message) return { kind: 'output', text: `/${name}: empty message` }
      // A skill's message is model-facing scaffolding; the bubble shows the invocation.
      const display = 'display' in dispatch ? dispatch.display?.trim() : undefined
      return { kind: 'send', notice, prepared: { text: message, displayText: display || command } }
    }
    const show = (result: unknown): CommandOutcome => {
      const output = result && typeof result === 'object' ? result as { output?: string; warning?: string; message?: string } : {}
      const body = output.output || output.message || `/${name}: no output`
      return { kind: 'output', text: output.warning ? `warning: ${output.warning}\n${body}` : body }
    }

    const surface = resolveDesktopCommand(name)?.surface
    if (surface?.kind === 'rpc' && surface.rpc && surface.buildParams) {
      try {
        return show(await this.request<unknown>(surface.rpc, { ...ownerParams(context), ...surface.buildParams({ arg, command, name, sessionId: context.sessionId }) }))
      } catch (error) {
        // Older gateways lack the dedicated RPC; Desktop falls back to the slash worker.
        if (!/method not found|unknown method/i.test(error instanceof Error ? error.message : String(error))) throw error
      }
    }
    let execError: unknown
    try {
      const result = await this.request<unknown>('slash.exec', { ...ownerParams(context), command: command.replace(/^\/+/, '') })
      const dispatch = parseCommandDispatch(result)
      return dispatch ? await handle(dispatch) : show(result)
    } catch (error) { execError = error }
    try {
      const dispatch = parseCommandDispatch(await this.request<unknown>('command.dispatch', { ...ownerParams(context), name, arg }))
      if (!dispatch) throw new Error('invalid response: command.dispatch')
      return await handle(dispatch)
    } catch (error) {
      // "not a quick/plugin/skill command" adds nothing; the slash.exec failure is the real one.
      if (/not a quick\/plugin\/(?:bundle\/)?skill command/i.test(error instanceof Error ? error.message : '')) throw execError
      throw error
    }
  }

  async prepareSkillSubmission(context: ComposerContext, text: string): Promise<PreparedSkillSubmission> {
    if (!context.sessionId) throw new Error('请先创建或恢复会话，再调用技能。')
    if (!looksLikeSlashCommand(text.trim())) throw new Error('这不是可执行的技能调用。')
    const parsed = parseSlashCommand(text.trim())
    const catalog = await this.catalog(context)
    const name = `/${parsed.name}`
    // Quick/plugin commands can shadow a skill. Never assume dispatching one of those
    // is a side-effect-free skill expansion, or execute a command the menu never supported.
    if (!Object.hasOwn(catalog.skills, name) || Object.hasOwn(catalog.canon, name)) {
      throw new Error('这个技能不在当前会话的原生技能目录中，请重新选择。')
    }
    const dispatch = parseCommandDispatch(await this.request<unknown>('command.dispatch', {
      ...ownerParams(context), name: parsed.name, arg: parsed.arg
    }))
    if (!dispatch || (dispatch.type !== 'skill' && dispatch.type !== 'send') || !dispatch.message?.trim()) {
      throw new Error('Hermes 没有返回可发送的技能内容，未发送普通消息。')
    }
    return { text: dispatch.message, displayText: dispatch.display?.trim() || text.trim() }
  }
}
