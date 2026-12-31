import { hyphenatedSlashName, looksLikeSlashCommand, parseSlashCommand } from '@hermes/shared'
import { desktopRetiredSlashNotice, canonicalDesktopSlashCommand, isDesktopSlashCommand, rememberDesktopCommandsCatalog, resolveDesktopCommand, type CommandsCatalogLike } from '../../vendor/hermes-desktop/lib/desktop-slash-commands'
import { isDesktopSessionAction } from './desktop-actions'
import { isDesktopExtra } from './desktop-extras'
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
// Desktop-only surfaces must not depend on commands.catalog listing a CLI spelling.
const CLIENT_ACTIONS = [
  { text: '/pet', meta: '查看桌宠与已安装的宠物' },
  { text: '/journey', meta: '查看当前 BOT 的记忆与技能关系' },
  { text: '/skin', meta: '主题 · list / next / 名称' },
  { text: '/help', meta: '显示可用命令和技能' },
  { text: '/new', meta: '开始新会话' },
  { text: '/stop', meta: '中断回复并停止本会话的后台任务' },
  { text: '/palette', meta: '打开命令搜索' },
  { text: '/resume', meta: '按标题或 ID 继续会话' },
  { text: '/profile', meta: '选择新对话使用的 BOT' },
  { text: '/timestamps', meta: '消息时间 · on / off / status' },
  { text: '/branch', meta: '从最近一次回复创建分支' },
  { text: '/title', meta: '查看或修改当前会话标题' },
  { text: '/btw', meta: '在当前会话旁边提问' },
  { text: '/bg', meta: '在后台执行任务' },
  { text: '/steer', meta: '引导当前回复' },
  { text: '/queue', meta: '排队发送下一条消息' },
  { text: '/status', meta: '查看会话 ID、模型和用量' },
  { text: '/compress', meta: '压缩当前会话，可附保留重点' },
  { text: '/config', meta: '查看当前配置概要' },
  { text: '/save', meta: '将对话保存到本机 · md / html / json' },
  { text: '/agents', meta: '列出子助手和后台进程' },
  { text: '/history', meta: '查看本次对话记录' },
  { text: '/rollback', meta: '列出或比较文件检查点，恢复前需要确认' },
  { text: '/undo', meta: '回退用户轮次，恢复原输入' },
  { text: '/retry', meta: '再次提交上一轮请求' },
  { text: '/wake status', meta: '查看唤醒词监听状态' },
  { text: '/browser', meta: '查看浏览器连接 · status / connect / disconnect' },
  { text: '/memory', meta: '查看待确认的记忆' },
  { text: '/handoff', meta: '把当前会话交给消息平台' },
  { text: '/yolo', meta: '查看或设置本会话的审批方式' },
  { text: '/backup', meta: '导入或导出 BOT 档案' },
]

/** Preserve native ordering and profile-specific skill ownership. */
export function includeClientActions(catalog: ComposerCatalog, items: NativeCompletion[], query: string): NativeCompletion[] {
  const prefix = hyphenatedSlashName(query)
  if (prefix.includes(' ')) return items
  const extra = CLIENT_ACTIONS.filter(({ text }) =>
    isSupported(catalog, text) &&
    hyphenatedSlashName(text).startsWith(prefix) && !isSkill(catalog, text) &&
    !items.some(item => canonicalCommand(catalog, item.text) === text)
  )
  return extra.length ? [...items, ...extra] : items
}

export const VIEW_COMMANDS = new Set(['/resume', '/profile', '/timestamps', '/branch'])
const LOCAL_COMMANDS = ['/pet', '/hatch', '/skin', '/journey', '/new', '/stop', '/help', '/palette', '/model', '/reasoning', '/steer', '/queue']
export type CommandRoute = 'skill' | 'local' | 'backend' | 'unsupported'
export function commandRoute(catalog: ComposerCatalog, text: string, sessionId?: string | null): CommandRoute {
  rememberDesktopCommandsCatalog(catalog as CommandsCatalogLike, sessionId)
  if (desktopRetiredSlashNotice(text, sessionId)) return 'unsupported'
  if (isSkill(catalog, text)) return 'skill'
  const canonical = canonicalCommand(catalog, text)
  const listed = catalog.pairs.some(([name]) => canonicalCommand(catalog, name) === canonical)
  if (LOCAL_COMMANDS.includes(canonical)) return canonical !== '/reasoning' || listed ? 'local' : 'unsupported'
  if (VIEW_COMMANDS.has(canonical)) return 'local'
  const arg = parseSlashCommand(text).arg
  const spec = resolveDesktopCommand(canonical)
  if (isDesktopSessionAction(canonical) || isDesktopExtra(canonical, arg)) return 'backend'
  if (canonical === '/status' && spec?.surface.kind === 'rpc') return 'backend'
  if (['/bg', '/btw', '/title', '/backup'].includes(canonical)) return 'backend'
  if (!listed) return 'unsupported'
  // Catalog-only quick and plugin commands are dispatched by their owner.
  const kind = spec?.surface.kind ?? 'exec'
  if (kind === 'exec' || kind === 'rpc') return 'backend'
  return kind === 'unavailable' && isDesktopSlashCommand(canonical, arg) ? 'backend' : 'unsupported'
}
export function isSupported(catalog: ComposerCatalog, text: string): boolean {
  return commandRoute(catalog, text) !== 'unsupported'
}
export function commandUsage(catalog: ComposerCatalog, text: string): string {
  if (isSkill(catalog, text)) return `${commandName(text)} [任务说明] · 使用当前 BOT 的原生技能`
  const canonical = canonicalCommand(catalog, text)
  const action = CLIENT_ACTIONS.find(item => item.text === canonical)
  if (action) return action.meta
  switch (canonical) {
    case '/new': return '/new [标题] · 开始新会话，保留当前会话记录'
    case '/model': return '/model <模型> --provider <服务商> · 发送后切换'
    case '/reasoning': return '/reasoning [强度 | show | hide | full | clamp] · 省略参数查询，--global 修改助手默认强度'
    case '/stop': return '/stop · 中断回复并停止本会话的后台任务'
    case '/help': return '/help · 查看可用命令'
  }
  if (commandRoute(catalog, text) === 'unsupported') return '此命令尚未接入当前界面，不会作为普通消息发送。'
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
