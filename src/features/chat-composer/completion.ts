import { looksLikeSlashCommand, parseSlashCommand } from '@hermes/shared'
import { canonicalDesktopSlashCommand, isDesktopSlashCommand, rememberDesktopCommandsCatalog, resolveDesktopCommand, type CommandsCatalogLike } from '../../vendor/hermes-desktop/lib/desktop-slash-commands'
import type { ComposerCatalog, NativeCompletion } from './types'

export type InputTrigger = { kind: 'slash' | 'reference'; start: number; end: number; text: string }
export function inputTrigger(value: string, caret: number): InputTrigger | null {
  const end = Math.max(0, Math.min(caret, value.length))
  const before = value.slice(0, end)
  const reference = /(?:^|\s)(@[^\s`"']*)$/.exec(before)
  if (reference) return { kind: 'reference', start: end - reference[1].length, end, text: reference[1] }
  const start = before.length - before.trimStart().length
  const text = before.slice(start)
  return looksLikeSlashCommand(text) ? { kind: 'slash', start, end, text } : null
}

export function commandName(text: string): string { return `/${parseSlashCommand(text.startsWith('/') ? text : `/${text}`).name}` }
export function canonicalCommand(catalog: ComposerCatalog, text: string): string {
  const name = commandName(text)
  return canonicalDesktopSlashCommand(catalog.canon[name] ?? name)
}
export function isSkill(catalog: ComposerCatalog, text: string): boolean {
  const name = commandName(text)
  return Object.hasOwn(catalog.skills, name) && !Object.hasOwn(catalog.canon, name)
}
/** Commands this client implements itself; the rest follow Desktop's command table. */
const LOCAL_COMMANDS = ['/new', '/model', '/stop', '/help', '/reasoning']
export type CommandRoute = 'skill' | 'local' | 'backend' | 'unsupported'
export function commandRoute(catalog: ComposerCatalog, text: string, sessionId?: string | null): CommandRoute {
  rememberDesktopCommandsCatalog(catalog as CommandsCatalogLike, sessionId)
  if (isSkill(catalog, text)) return 'skill'
  const canonical = canonicalCommand(catalog, text)
  const listed = catalog.pairs.some(([name]) => canonicalCommand(catalog, name) === canonical)
  if (LOCAL_COMMANDS.includes(canonical)) return canonical !== '/reasoning' || listed ? 'local' : 'unsupported'
  if (!listed) return 'unsupported'
  // A listed command Desktop's table does not know is a quick or plugin command the backend owns.
  const kind = resolveDesktopCommand(canonical)?.surface.kind ?? 'exec'
  if (kind === 'exec' || kind === 'rpc') return 'backend'
  const arg = parseSlashCommand(text.startsWith('/') ? text : `/${text}`).arg
  return kind === 'unavailable' && isDesktopSlashCommand(canonical, arg) ? 'backend' : 'unsupported'
}
export function isSupported(catalog: ComposerCatalog, text: string): boolean {
  return commandRoute(catalog, text) !== 'unsupported'
}
export function commandUsage(catalog: ComposerCatalog, text: string): string {
  if (isSkill(catalog, text)) return `${commandName(text)} [任务说明] · 使用当前 BOT 的原生技能`
  const canonical = canonicalCommand(catalog, text)
  switch (canonical) {
    case '/new': return '/new · 开始新会话，保留当前会话记录'
    case '/model': return '/model <模型> --provider <服务商> · 发送后切换'
    case '/reasoning': return '/reasoning <强度> · 发送后设置当前会话'
    case '/stop': return '/stop · 停止当前回复'
    case '/help': return '/help · 查看此界面支持的原生命令'
  }
  if (commandRoute(catalog, text) !== 'backend') return '此命令尚未接入当前界面，不会作为普通消息发送。'
  const description = catalog.pairs.find(([name]) => canonicalCommand(catalog, name) === canonical)?.[1]
  return description ? `${canonical} · ${description}` : canonical
}

export function unsupportedModelQuery(query: string): boolean {
  try { parseModelCommandArg(query); return false } catch { return true }
}

/** Match Desktop's context-reference quoting, so spaces never change the target. */
export function quoteReference(text: string): string {
  const colon = text.indexOf(':')
  if (colon < 0) return text
  const prefix = text.slice(0, colon + 1)
  const path = text.slice(colon + 1)
  if (!/[\s()[\]{}<>"'`]/.test(path)) return text
  if ((path.startsWith('`') && path.endsWith('`')) || (path.startsWith('"') && path.endsWith('"')) || (path.startsWith("'") && path.endsWith("'"))) return text
  for (const delimiter of ['`', '"', "'"]) if (!path.includes(delimiter)) return `${prefix}${delimiter}${path}${delimiter}`
  throw new Error('这个路径包含无法安全引用的引号，请使用其他文件路径。')
}

export function applyCompletion(value: string, trigger: InputTrigger, item: NativeCompletion, replaceFrom?: number): { value: string; caret: number; keepOpen: boolean } {
  let replacement: string
  let start = trigger.start
  let keepOpen = false
  if (trigger.kind === 'reference') {
    replacement = quoteReference(item.text)
    keepOpen = /^@[\w-]+:$/.test(replacement)
  } else if (replaceFrom !== undefined && replaceFrom > 1 && replaceFrom <= trigger.text.length) {
    start += replaceFrom
    replacement = item.text
  } else {
    replacement = item.text.startsWith('/') ? item.text : `/${item.text}`
  }
  if (!keepOpen && !/\s$/.test(replacement)) replacement += ' '
  return { value: value.slice(0, start) + replacement + value.slice(trigger.end), caret: start + replacement.length, keepOpen }
}

/** Minimal native /model grammar: a model plus one explicit --provider, never global/reset flags. */
export function parseModelCommandArg(query: string): { model: string; provider?: string } {
  const tokens: string[] = []
  let token = '', quote = '', started = false
  for (let i = 0; i < query.length; i++) {
    const char = query[i]
    if (char === '\\' && quote !== "'") {
      if (i + 1 >= query.length) throw new Error('模型参数末尾的转义符不完整。')
      token += query[++i]; started = true
    } else if (quote) {
      if (char === quote) quote = ''; else token += char
    } else if (char === '"' || char === "'") { quote = char; started = true }
    else if (/\s/.test(char)) { if (started) { tokens.push(token); token = ''; started = false } }
    else { token += char; started = true }
  }
  if (quote) throw new Error('模型参数的引号尚未闭合。')
  if (started) tokens.push(token)
  let model: string | undefined, provider: string | undefined
  for (let i = 0; i < tokens.length; i++) {
    const value = tokens[i]
    if (value === '--provider') {
      if (provider !== undefined || !tokens[i + 1] || tokens[i + 1].startsWith('-')) throw new Error('--provider 需要且只能指定一个服务商。')
      provider = tokens[++i]
    } else if (value.startsWith('-') || value.toLowerCase() === 'reset') throw new Error('当前 /model 仅支持模型名称和 --provider；其它参数尚未接入。')
    else if (model !== undefined || !value) throw new Error('请从下拉列表选择完整模型，不要附加未支持的参数。')
    else model = value
  }
  if (!model) throw new Error('请先从输入框上方选择一个模型，再发送命令。')
  return { model, ...(provider ? { provider } : {}) }
}
const commandToken = (value: string) => /^[^\s"'\\]+$/.test(value) ? value : JSON.stringify(value)
export function formatModelCommand(selection: { model: string; provider: string }): string {
  return `/model ${commandToken(selection.model)} --provider ${commandToken(selection.provider)}`
}
