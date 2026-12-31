import type { Bot } from '../../domain/types'
import type { NativeCompletion } from './types'

type BotIdentity = Pick<Bot, 'id' | 'name'>
const reserved = new Set(['all', 'everyone', 'user', 'diff', 'staged'])
const noteLead = '[@mentions resolved from the Bot Mode roster'

/** Desktop uses a friendly ASCII tag when possible. Chinese titles remain searchable. */
function friendlyTags(name: string) {
  const title = name.trim().toLowerCase()
  if (!/[a-z]/.test(title)) return []
  const slug = title.replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
  const collapsed = title.replace(/[^a-z0-9_-]+/g, '')
  return [...new Set([slug, collapsed])].filter(tag =>
    /^[a-z0-9][a-z0-9_-]*$/.test(tag) && !reserved.has(tag) && tag !== 'hermes' && tag !== 'default')
}

/** Resolve collisions against the full roster before filtering by owner or search text. */
function roster(bots: readonly BotIdentity[], profile: string) {
  const ids = new Set(bots.map(bot => bot.id.toLowerCase()))
  const aliases = new Map<string, string | null>()
  const rows = []
  for (const bot of bots) {
    const id = bot.id.toLowerCase()
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id) || reserved.has(id)) continue
    const handle = id === 'default' && !ids.has('hermes') ? 'hermes' : id
    const tags = friendlyTags(bot.name)
    for (const tag of tags) {
      if (!ids.has(tag)) aliases.set(tag, aliases.has(tag) ? null : id)
    }
    if (id !== profile.toLowerCase()) rows.push({ id, handle, tags, name: bot.name })
  }
  return rows.map(row => {
    const tags = row.tags.filter(tag => tag === row.id || aliases.get(tag) === row.id)
    return { ...row, tags, tag: tags.includes(row.tags[0]) ? row.tags[0] : row.handle }
  })
}

export function botCompletions(bots: readonly BotIdentity[], profile: string, word: string): NativeCompletion[] {
  if (!word.startsWith('@')) return []
  const query = word.slice(1).toLowerCase()
  return roster(bots, profile)
    .filter(bot => [bot.id, bot.handle, bot.name, ...bot.tags].some(value => value.toLowerCase().startsWith(query)))
    .slice(0, 8)
    .map(bot => ({ text: `@${bot.tag}`, display: `@${bot.tag}`, kind: 'bot', meta: `BOT · ${bot.name}` }))
}

/** Keep the typed text in the transcript. Only prompt.submit.api_text receives this identity note. */
export function botApiText(bots: readonly BotIdentity[], profile: string, text: string, wireText = text): string | undefined {
  if (!text.includes('@') || text.includes(noteLead)) return
  const prose = text.replace(/```[\s\S]*?```|`[^`\n]*`/g, ' ')
  const targets = new Map<string, string>()
  for (const bot of roster(bots, profile)) {
    for (const tag of [bot.id, bot.handle, ...bot.tags]) targets.set(tag, bot.id)
  }
  const mentions = new Map<string, string>()
  for (const match of prose.matchAll(/(?:^|\s)@([a-z0-9][a-z0-9_-]*)(?![\w@:/\\-]|\.\w)/gi)) {
    const tag = match[1].toLowerCase()
    const id = targets.get(tag)
    if (id && !mentions.has(id)) mentions.set(id, `@${tag} = agent profile "${id}"`)
  }
  if (!mentions.size) return
  return wireText + `\n\n${noteLead} — the user is referring to: ${[...mentions.values()].join('; ')}. ` +
    'If the user wants an agent contacted, compose your own message with the message_agent tool. ' +
    'Never forward the user’s text verbatim. If message_agent is unavailable, say so.]'
}
