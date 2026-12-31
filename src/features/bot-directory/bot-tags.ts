import type { Bot } from '../../domain/types'
import type { DepartmentRequest } from './types'

/**
 * BOT 标签只用于筛选和备注，没有业务逻辑。
 * 唯一真源是各 profile 的 profile.yaml：ui_meta['daydayos'].tags = ['xxx', ...]。
 * 页面上的标签列表由所有 BOT 的标签合并而来；没有任何 BOT 带的标签就是不存在。
 */
export const TAG_NAMESPACE = 'daydayos'
const maxTagLength = 20
const CAS_ATTEMPTS = 3

const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

export function normalizeTag(value: string) {
  return value.replace(/\s+/g, ' ').trim().slice(0, maxTagLength)
}

/** 从 profile 的 ui_meta['daydayos'] 读出标签。 */
export function readTags(namespace: unknown): string[] {
  if (!object(namespace) || !Array.isArray(namespace.tags)) return []
  return [...new Set(namespace.tags.flatMap(tag => typeof tag === 'string' && tag.trim() ? [tag.trim()] : []))]
}

/** 合并全部 BOT 的标签，按使用数量排序。 */
export function mergeTags(bots: Bot[]) {
  const counts = new Map<string, number>()
  for (const bot of bots) for (const tag of bot.tags ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-Hans-CN')).map(([tag, count]) => ({ tag, count }))
}

export type TagFailure = { profile: string; message: string }
type ProfileRow = { name: string; ui_meta?: unknown; ui_meta_revisions?: unknown }

async function readProfiles(request: DepartmentRequest, profile?: string): Promise<ProfileRow[]> {
  const result = await request<unknown>('profiles.list', { include_sessions: false, ...(profile ? { profile } : {}) })
  if (!object(result) || !Array.isArray(result.profiles)) throw new Error('Hermes 返回的 BOT 列表无效，请刷新后重试。')
  return result.profiles.filter((row): row is ProfileRow => object(row) && typeof row.name === 'string' && Boolean(row.name))
}

const namespaceOf = (row: ProfileRow) => object(row.ui_meta) ? row.ui_meta[TAG_NAMESPACE] : undefined
const sameTags = (left: string[], right: string[]) => left.length === right.length && left.every((tag, index) => tag === right[index])

function retag(tags: string[], original: string | undefined, name: string, chosen: boolean): string[] {
  if (!chosen) return original ? tags.filter(tag => tag !== original) : tags
  const renamed = tags.map(tag => tag === original ? name : tag)
  return [...new Set(renamed.includes(name) ? renamed : [...renamed, name])]
}

async function writeProfile(request: DepartmentRequest, first: ProfileRow, change: (tags: string[]) => string[]) {
  let row: ProfileRow | undefined = first
  for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
    if (!row) throw new Error('这个 BOT 已不存在或无法访问。')
    const current = readTags(namespaceOf(row))
    const next = change(current)
    if (sameTags(current, next)) return
    const namespace = namespaceOf(row) ?? {}
    const invalidContainer = row.ui_meta !== undefined && row.ui_meta !== null && !object(row.ui_meta)
    if (invalidContainer || !object(namespace) || (namespace.tags != null && !Array.isArray(namespace.tags))) {
      throw new Error('profile.yaml 里的标签资料格式异常，已停止修改以保留原数据。')
    }
    const revision = object(row.ui_meta_revisions) ? row.ui_meta_revisions[TAG_NAMESPACE] ?? 0 : undefined
    if (typeof revision !== 'number') throw new Error('当前 Hermes 未提供版本校验，已停止修改以避免覆盖其他设置。')
    const { tags: _previous, ...rest } = namespace
    const value = next.length ? { ...rest, tags: next } : Object.keys(rest).length ? rest : null
    const id: string = row.name
    let reply: unknown
    try {
      reply = await request('profiles.configure', {
        profile: id, name: id,
        ui_meta: { [TAG_NAMESPACE]: value },
        ui_meta_expected_revisions: { [TAG_NAMESPACE]: revision },
      })
    } catch {
      // 回执丢失时先核对，不自动重发。
      const saved = (await readProfiles(request, id).catch(() => [])).find(item => item.name === id)
      if (saved && sameTags(readTags(namespaceOf(saved)), next)) return
      throw new Error('保存结果未确认，请刷新核对后再操作。')
    }
    const applied = object(reply) && object(reply.applied) ? reply.applied : null
    if (applied?.ui_meta === true && !applied.ui_meta_conflicts) return
    if (!object(applied?.ui_meta_conflicts)) throw new Error('Hermes 未保存标签，请刷新后重试。')
    row = (await readProfiles(request, id)).find(item => item.name === id)
  }
  throw new Error('这个 BOT 的资料正在被其他客户端修改，请稍后重试。')
}

/**
 * 仅更新单个 BOT 的标签（profile.yaml 的 ui_meta['daydayos'].tags），严格隔离不触碰 hermes-bots。
 * 返回空字符串表示成功，否则返回错误信息。
 */
export async function setBotTags(request: DepartmentRequest, profileId: string, tags: string[]): Promise<void> {
  const normalized = [...new Set(tags.map(normalizeTag).filter(Boolean))]
  const rows = await readProfiles(request, profileId)
  const row = rows.find(item => item.name === profileId)
  if (!row) throw new Error('这个 BOT 已不存在或无法访问。')
  await writeProfile(request, row, () => normalized)
}

/**
 * 保存一个标签：members 中的 BOT 带上 name，原来带 original 的其他 BOT 去掉它。
 * members 为空即删除该标签。逐个 profile 写入，返回未成功的 BOT。
 */
export async function applyTag(request: DepartmentRequest, original: string | undefined, name: string, members: string[]): Promise<TagFailure[]> {
  const chosen = new Set(members)
  const failures: TagFailure[] = []
  const rows = await readProfiles(request)
  for (const row of rows) {
    try { await writeProfile(request, row, tags => retag(tags, original, name, chosen.has(row.name))) }
    catch (error) { failures.push({ profile: row.name, message: error instanceof Error ? error.message : '标签未保存。' }) }
  }
  for (const profile of members) {
    if (!rows.some(row => row.name === profile)) failures.push({ profile, message: '这个 BOT 已不存在或无法访问。' })
  }
  return failures
}
