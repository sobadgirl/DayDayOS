import { textWithAttachments } from './attachments'
import { runProfileArchive } from './profile-archive'
import { isDesktopSessionAction, runDesktopSessionAction } from './desktop-actions'
import { isDesktopExtra, runDesktopExtra } from './desktop-extras'
import type { Bot } from '../../domain/types'
import { botCompletions } from './bot-mentions'
import { loadModelCatalog } from './model-service'
import { gatewayFailureKind, looksLikeSlashCommand, parseCommandDispatch, parseSlashCommand } from '@hermes/shared'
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
  // The roster supplies canonical handles and display names, including in new drafts.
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
  constructor(
    readonly request: ComposerRequest,
    private readonly bots: readonly Pick<Bot, 'id' | 'name'>[] = [],
    readonly browseDirectory?: ComposerApi['browseDirectory']
  ) {}

  async models(context: ComposerContext) {
    ownerParams(context)
    return loadModelCatalog(this.request, context.profile, context.sessionId)
  }

  async catalog(context: ComposerContext): Promise<ComposerCatalog> {
    const result = await this.request<Partial<ComposerCatalog>>('commands.catalog', ownerParams(context))
    if (!Array.isArray(result.pairs)) throw new Error('暂时无法读取命令列表，请重试。')
    const retired = result.retired && typeof result.retired === 'object' && !Array.isArray(result.retired)
      ? Object.fromEntries(Object.entries(result.retired).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
      : undefined
    const mapped: ComposerCatalog = {
      pairs: result.pairs.filter((row): row is [string, string] => Array.isArray(row) && typeof row[0] === 'string' && typeof row[1] === 'string'),
      canon: result.canon ?? {}, commands: result.commands ?? {}, sub: result.sub ?? {}, skills: result.skills ?? {},
      ...(retired && Object.keys(retired).length ? { retired } : {}),
      // Discovery errors can contain local configuration values. Expose the limitation, not raw payloads.
      ...(result.warning ? { warning: '暂时无法读取部分命令或技能，请重试。' } : {})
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
    const bots = botCompletions(this.bots, context.profile, word)
    try {
      return [...bots, ...await this.pathReferences(context, word)]
    } catch (error) {
      if (bots.length) return bots
      throw error
    }
  }

  private async pathReferences(context: ComposerContext, word: string): Promise<NativeCompletion[]> {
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
    if (!context.sessionId) throw new Error('请等待会话恢复完成后再执行这个命令。')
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
      return { kind: 'send', notice, prepared: { text: message, displayText: display || command, ...(dispatch.type === 'send' && dispatch.goalResume && { goalResume: dispatch.goalResume }) } }
    }
    const show = (result: unknown): CommandOutcome => {
      const output = result && typeof result === 'object' ? result as { output?: string; warning?: string; message?: string } : {}
      const body = output.output || output.message || `/${name}: no output`
      return { kind: 'output', text: output.warning ? `warning: ${output.warning}\n${body}` : body }
    }

    const spec = resolveDesktopCommand(name)
    const canonical = spec?.name ?? `/${name}`
    const request: ComposerRequest = (method, params) => {
      if (context.isCurrent && !context.isCurrent()) throw new Error('会话已切换，后续操作已取消。')
      return this.request(method, params)
    }
    if (canonical === '/backup') return runProfileArchive(context, arg)
    if (isDesktopSessionAction(canonical)) return runDesktopSessionAction(request, context, canonical, arg, this.request)
    if (isDesktopExtra(canonical, arg)) return runDesktopExtra(request, context, canonical, arg)
    if (canonical === '/title') {
      if (!arg) {
        const value = await request<{ title?: string; session_key?: string }>('session.title', ownerParams(context))
        return { kind: 'output', text: [value.title?.trim() || '当前会话尚未命名。', value.session_key].filter(Boolean).join('\n') }
      }
      const result = await request<{ title?: string; pending?: boolean }>('session.title', { ...ownerParams(context), title: arg })
      const title = result.title?.trim()
      if (!title) throw new Error('Hermes 未返回更新后的会话标题，请核对会话。')
      return { kind: 'output', text: result.pending ? `标题将在保存后更新为「${title}」。` : `已将会话改名为「${title}」。`, title }
    }
    if (canonical === '/btw' || canonical === '/bg') {
      if (!arg) throw new Error(`请在 ${canonical} 后输入${canonical === '/btw' ? '问题' : '后台任务'}。`)
      const method = canonical === '/btw' ? 'prompt.btw' : 'prompt.background'
      const receipt = await request<{ task_id?: string }>(method, {
        ...ownerParams(context),
        text: context.staged ? textWithAttachments(arg, context.staged) : arg,
        ...(context.staged?.images.length && { attachments: context.staged.images }),
      })
      if (!receipt.task_id) throw new Error('任务回执缺少编号，请核对会话后再操作。')
      return { kind: 'output', text: `${canonical === '/btw' ? '正在回答旁支问题' : '后台任务已启动'} · ${receipt.task_id}
${arg}` }
    }
    const surface = spec?.surface
    if (surface?.kind === 'rpc' && surface.rpc && surface.buildParams) {
      try {
        return show(await this.request<unknown>(surface.rpc, { ...ownerParams(context), ...surface.buildParams({ arg, command, name, sessionId: context.sessionId }) }))
      } catch (error) {
        // Older gateways lack the dedicated RPC; Desktop falls back to the slash worker.
        if (!/method not found|unknown method/i.test(error instanceof Error ? error.message : String(error))) throw error
      }
    }
    let result: unknown
    try {
      result = await this.request<unknown>('slash.exec', { ...ownerParams(context), command: command.replace(/^\/+/, '') })
    } catch (execError) {
      // A lost reply can follow a successful goal mutation. Never replay it.
      if (gatewayFailureKind(execError)) throw new Error('命令执行结果尚未确认，请先核对会话状态。')
      try {
        result = await this.request<unknown>('command.dispatch', { ...ownerParams(context), name, arg })
        if (!parseCommandDispatch(result)) throw new Error('invalid response: command.dispatch')
      } catch (error) {
        // The fallback knows no such command. Preserve the original worker error.
        if (/not a quick\/plugin\/(?:bundle\/)?skill command/i.test(error instanceof Error ? error.message : '')) throw execError
        throw error
      }
    }
    const dispatch = parseCommandDispatch(result)
    return dispatch ? handle(dispatch) : show(result)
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
      throw new Error('当前对话无法使用这个技能，请重新选择。')
    }
    const dispatch = parseCommandDispatch(await this.request<unknown>('command.dispatch', {
      ...ownerParams(context), name: parsed.name, arg: parsed.arg
    }))
    if (!dispatch || (dispatch.type !== 'skill' && dispatch.type !== 'send') || !dispatch.message?.trim()) {
      throw new Error('暂时无法使用这个技能，消息未发送。')
    }
    return { text: dispatch.message, displayText: dispatch.display?.trim() || text.trim() }
  }
}
