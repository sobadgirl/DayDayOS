import type { FileContent, FileItem } from '../domain/types'
import type { BotDocument, BotDocumentSection, BotProfileManagementApi, BotSkill } from '../features/bot-profile/types'
import { HermesAuthError } from './auth'
import { previewTooLarge, textWriteTooLarge } from '../domain/file-limits'
import { readTextUrl } from './file-text'
import { readDesktopText } from './local-file'
import { postWriteText } from './write-text'

type DirectoryEntry = {
  name: string
  path?: string
  isDirectory?: boolean
  is_dir?: boolean
  isSymlink?: boolean
  is_symlink?: boolean
  type?: string
  size?: number
}
type DirectoryResult = { entries: DirectoryEntry[]; error?: string }
const join = (root: string, name: string) => `${root.replace(/\/$/, '')}/${name}`
const fileContent = (path: string, text: string, exists?: boolean): FileContent => ({
  path, text, truncated: false, binary: false, ...(exists === undefined ? {} : { exists }),
})
const memoryOrder = new Map([['MEMORY.md', 0], ['USER.md', 1]])
const naturalOrder = (left: string, right: string) => left.localeCompare(right, 'zh-CN', { numeric: true })
const folderEntry = (entry: DirectoryEntry) => Boolean(
  entry.isDirectory || entry.is_dir || entry.type === 'directory' || entry.type === 'dir'
)
const symlinkEntry = (entry: DirectoryEntry) => Boolean(
  entry.isSymlink || entry.is_symlink || entry.type?.toLowerCase() === 'symlink'
)
const visibleEntry = (entry: DirectoryEntry) => !entry.name.startsWith('.') && !/\.(?:lock|bak)(?:\.|$)/i.test(entry.name)
const markdownEntry = (entry: DirectoryEntry) => !folderEntry(entry) && visibleEntry(entry) && /\.md$/i.test(entry.name)
const compareMemoryDocuments = (left: BotDocument, right: BotDocument) =>
  (memoryOrder.get(left.label) ?? 2) - (memoryOrder.get(right.label) ?? 2)
  || naturalOrder(left.label, right.label)
const journalName = /^(\d{4})-(\d{2})-(\d{2})\.md$/i
function isJournalDocument(name: string) {
  const match = journalName.exec(name)
  if (!match) return false
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  return date.getUTCFullYear() === Number(match[1])
    && date.getUTCMonth() === Number(match[2]) - 1
    && date.getUTCDate() === Number(match[3])
}
class BotProfileHttpError extends Error {
  constructor(public readonly status: number) { super(`Hermes 操作失败（HTTP ${status}），请重试。`) }
}

/** WebApp endpoints used by the official Desktop. No Dashboard UI or local business store. */
export class HermesBotProfileApi implements BotProfileManagementApi {
  private async request<T>(profile: string, path: string, method = 'GET', body?: unknown): Promise<T> {
    if (!profile.trim()) throw new Error('请选择要管理的 BOT。')
    const url = new URL(path, 'http://hermes.local')
    url.searchParams.set('profile', profile)
    const response = await fetch(`${url.pathname}${url.search}`, {
      method, credentials: 'include',
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    })
    if (response.status === 413 && path.startsWith('/api/fs/read-text')) throw Object.assign(new Error(previewTooLarge), { status: 413 })
    return this.read<T>(response)
  }

  private async write(profile: string, path: string, content: string) {
    if (!profile.trim()) throw new Error('请选择要管理的 BOT。')
    return this.read<{ path?: string; byteSize?: number }>(await postWriteText(path, content, profile))
  }

  private async read<T>(response: Response): Promise<T> {
    if (response.status === 413) throw Object.assign(new Error(textWriteTooLarge), { status: 413 })
    if (response.status === 401) throw new HermesAuthError('Hermes 登录状态已失效，请重新登录。', response.status)
    if (response.status === 403) throw new Error('Hermes 拒绝了这个操作，请检查当前 BOT 的访问权限（HTTP 403）。')
    // Backend errors can contain config values. Never echo their raw payload into this settings surface.
    if (!response.ok) throw new BotProfileHttpError(response.status)
    return response.json() as Promise<T>
  }

  private async directory(profile: string, path: string): Promise<DirectoryEntry[]> {
    const result = await this.request<DirectoryResult>(profile, `/api/fs/list?path=${encodeURIComponent(path)}`)
    // The native local filesystem reports ENOENT / EACCES in a 200 response.
    if (result.error) throw new Error('无法读取这个目录，请确认路径存在并且可以访问。')
    if (!Array.isArray(result.entries)) throw new Error('Hermes 没有返回有效的目录清单。')
    return result.entries
  }

  private async profileHome(profile: string): Promise<string> {
    // config.get(profile) returns the launch home on some native versions. The roster path is authoritative.
    const roster = await this.request<{ profiles: Array<{ name: string; path: string }> }>(profile, '/api/profiles')
    const home = roster.profiles?.find(row => row.name === profile)?.path
    if (!home) throw new Error('无法确定这个 BOT 的配置目录。')
    return home
  }

  async listDocuments(profile: string, section: BotDocumentSection): Promise<BotDocument[]> {
    const home = await this.profileHome(profile)
    const soul: BotDocument = { id: 'SOUL.md', label: 'SOUL.md', path: join(home, 'SOUL.md'), kind: 'soul' }
    if (section === 'soul') return [soul]

    const entries = await this.directory(profile, home)
    const rootMarkdown = (): BotDocument[] => entries
      .filter(entry => markdownEntry(entry) && !symlinkEntry(entry) && entry.name !== 'SOUL.md')
      .map(entry => ({
        id: entry.name,
        label: entry.name,
        path: entry.path ?? join(home, entry.name),
        kind: 'file' as const,
      }))
      .sort((left, right) => naturalOrder(left.label, right.label))
    const memoryTree = async (root: string, depth = 0, prefix = ''): Promise<BotDocument[]> => {
      const result: BotDocument[] = []
      const items = [...await this.directory(profile, root)].sort((left, right) => naturalOrder(left.name, right.name))
      for (const entry of items) {
        if (!visibleEntry(entry) || symlinkEntry(entry)) continue
        const path = entry.path ?? join(root, entry.name)
        const relative = `${prefix}${entry.name}`
        if (folderEntry(entry)) {
          // Profile-local memory trees are local documents, not a recursive drive.
          if (depth < 3) result.push(...await memoryTree(path, depth + 1, `${relative}/`))
          continue
        }
        if (!/\.md$/i.test(entry.name)) continue
        result.push({
          id: `memories/${relative}`,
          label: relative,
          path,
          kind: 'memory',
        })
      }
      return result
    }
    if (section === 'files') return rootMarkdown()
    if (section === 'memories') {
      const memoriesRoot = entries.find(entry => entry.name === 'memories' && folderEntry(entry) && !symlinkEntry(entry))
      if (!memoriesRoot) return []
      const memories = await memoryTree(join(home, 'memories'))
      return memories.sort(compareMemoryDocuments)
    }
    const journalRoot = entries.find(entry => entry.name === 'journal' && folderEntry(entry) && !symlinkEntry(entry))
    if (!journalRoot) return []
    return (await this.directory(profile, join(home, 'journal')))
      .filter(entry => markdownEntry(entry) && !symlinkEntry(entry) && isJournalDocument(entry.name))
      .map(entry => ({
        id: `journal/${entry.name}`,
        label: entry.name,
        path: entry.path ?? join(join(home, 'journal'), entry.name),
        kind: 'journal' as const,
      }))
      .sort((left, right) => right.label.localeCompare(left.label, 'en', { numeric: true }))
  }

  async readDocument(profile: string, document: BotDocument): Promise<FileContent> {
    if (document.kind === 'soul') {
      const result = await this.request<{ content: string; exists?: boolean }>(profile, `/api/profiles/${encodeURIComponent(profile)}/soul`)
      if (typeof result.content !== 'string') throw new Error('Hermes 没有返回有效的 SOUL 内容。')
      return fileContent(document.path, result.content, result.exists !== false)
    }
    if (document.kind === 'skill' && !document.skillFileFallback) return (await this.getSkillDocument(profile, document.skillName ?? '')).file
    return this.readFileContent(document.path, profile)
  }

  async listFiles(profile: string, path: string): Promise<FileItem[]> {
    const entries = await this.directory(profile, path)
    return entries.map(entry => {
      const folder = folderEntry(entry)
      return {
        name: entry.name,
        path: entry.path ?? join(path, entry.name),
        kind: folder ? 'folder' as const : 'file' as const,
        meta: folder ? '文件夹' : typeof entry.size !== 'number' ? '文件' : entry.size < 1024 ? `${entry.size} B` : `${Math.round(entry.size / 1024)} KB`,
        color: folder ? 'var(--accent)' : 'var(--mute)',
      }
    })
  }

  async readFileContent(path: string, profile: string): Promise<FileContent> {
    const local = await readDesktopText(path, profile)
    if (local) return local
    const result = await this.request<Partial<FileContent>>(profile, readTextUrl(path))
    if (typeof result.text !== 'string') throw new Error('Hermes 没有返回完整的文本信息。')
    return { ...result, path: result.path ?? path, text: result.text, binary: Boolean(result.binary), truncated: Boolean(result.truncated) }
  }

  async writeFile(path: string, content: string, profile: string): Promise<{ path: string; byteSize?: number }> {
    return this.write(profile, path, content)
      .then(result => ({ path: result.path ?? path, byteSize: result.byteSize }))
  }

  async saveDocument(profile: string, document: BotDocument, content: string, baseline: FileContent): Promise<void> {
    if (baseline.binary || baseline.truncated) throw new Error('不完整预览或二进制文件不能保存。')
    const latest = await this.readDocument(profile, document)
    // Native filesystem reads may canonicalize a symlink. Bind to that resolved target,
    // not a guessed equality between the directory entry and the returned path.
    if (latest.path !== baseline.path || latest.localScope !== baseline.localScope) throw new Error('保存目标与打开的文件不一致。')
    const existenceChanged = latest.exists !== undefined && baseline.exists !== undefined && latest.exists !== baseline.exists
    if (existenceChanged || latest.binary || latest.truncated || latest.text !== baseline.text) {
      throw new Error('文件已被其它窗口或 Agent 修改，未覆盖原文件。请保留草稿后重新打开并合并。')
    }
    if (document.kind === 'skill' && !document.skillFileFallback) {
      const result = await this.request<{ success: boolean }>(profile, '/api/skills/content', 'PUT', { name: document.skillName, content })
      if (!result.success) throw new Error('Hermes 未保存这个技能，请检查技能内容后重试。')
    } else if (document.kind === 'soul') {
      const result = await this.request<{ ok: boolean }>(profile, `/api/profiles/${encodeURIComponent(profile)}/soul`, 'PUT', { content })
      if (!result.ok) throw new Error('Hermes 未保存人格文件，请重试。')
    } else {
      await this.write(profile, document.path, content)
    }
  }

  async getWorkspace(profile: string): Promise<string> {
    const result = await this.request<{ cwd?: string }>(profile, '/api/fs/default-cwd')
    if (!result.cwd) throw new Error('Hermes 没有返回工作目录。')
    return result.cwd
  }

  async setWorkspace(profile: string, path: string): Promise<void> {
    const cwd = path.trim()
    if (!cwd) throw new Error('请输入工作目录。')
    await this.directory(profile, cwd)
    // Native PUT deep-merges over disk under its mutation lock. Submit only our dirty field.
    const result = await this.request<{ ok: boolean }>(profile, '/api/config', 'PUT', { config: { terminal: { cwd } } })
    if (!result.ok) throw new Error('Hermes 未保存工作目录，请重试。')
  }

  async listSkills(profile: string): Promise<BotSkill[]> {
    const result = await this.request<BotSkill[]>(profile, '/api/skills')
    if (!Array.isArray(result)) throw new Error('Hermes 没有返回有效的技能清单。')
    return result.map(skill => ({ ...skill, locked: Boolean(skill.locked), enabled: skill.enabled !== false }))
  }

  async getSkillDocument(profile: string, name: string): Promise<{ document: BotDocument; file: FileContent }> {
    if (!name) throw new Error('请选择技能。')
    let result: { name: string; content: string; path: string }
    try {
      result = await this.request(profile, `/api/skills/content?name=${encodeURIComponent(name)}`)
    } catch (cause) {
      // The native catalog follows linked category directories, but _find_skill's
      // Path.rglob does not. Only resolve an exact safe category/name below the
      // selected profile's roster home; never guess from a basename or another BOT.
      const parts = name.split('/')
      if (!(cause instanceof BotProfileHttpError) || cause.status !== 404 || parts.length < 2
        || name.includes('\\') || parts.some(part => !part || part === '.' || part === '..')) throw cause
      const home = await this.profileHome(profile)
      const document: BotDocument = {
        id: `skill:${name}`, label: `${name} / SKILL.md`, kind: 'skill',
        path: join(home, `skills/${name}/SKILL.md`), skillName: name, skillFileFallback: true
      }
      const file = await this.readDocument(profile, document)
      return { document, file }
    }
    if (typeof result.content !== 'string' || !result.path) throw new Error('Hermes 没有返回有效的技能文件。')
    return {
      document: { id: `skill:${name}`, label: `${name} / SKILL.md`, kind: 'skill', path: result.path, skillName: name },
      file: fileContent(result.path, result.content)
    }
  }

  async setSkillEnabled(profile: string, name: string, enabled: boolean): Promise<void> {
    const result = await this.request<{ ok: boolean }>(profile, '/api/skills/toggle', 'PUT', { name, enabled })
    if (!result.ok) throw new Error('Hermes 未更新技能状态，请重试。')
  }

  async setSkillLocked(profile: string, name: string, locked: boolean): Promise<void> {
    try {
      const result = await this.request<{ ok: boolean }>(profile, '/api/skills/lock', 'PUT', { name, locked })
      if (!result.ok) throw new Error('Hermes 未更新技能保护，请重试。')
    } catch (cause) {
      if (cause instanceof BotProfileHttpError && cause.status === 404) {
        throw new Error('Hermes 的保护接口无法定位这个技能（链接目录可能受此限制）。保护状态未改变；仍可使用启停和文件编辑。')
      }
      throw cause
    }
  }
}
