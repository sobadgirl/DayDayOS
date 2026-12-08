/*
 * 笔记的写操作。全部走 Hermes：读写用原生 `/api/fs/*`，改名和移入回收站用 daydayos 插件。
 * 原生写入没有条件写，读和写之间仍有极短窗口，不能当作原子事务。
 */
import { applyMove, previewMove } from '../../file-move/service'
import { bodyOf, frontmatterOf, setFrontmatter, splitNote } from './frontmatter'

export type NoteScope = { projectId: string; owner: string }
export type Changes = Record<string, unknown>

const UNKNOWN = '没有收到写入结果。请点“重新读取”核对后再决定是否重试。'

async function request(url: string, init: RequestInit, unknownOutcome: string) {
  try {
    return await fetch(url, { credentials: 'include', ...init })
  } catch {
    throw new Error(unknownOutcome)
  }
}

async function readNote(owner: string, path: string): Promise<string | null> {
  const response = await request(`/api/fs/read-text?${new URLSearchParams({ path, profile: owner })}`, {}, '无法连接 Hermes，请检查连接后重试。')
  if (response.status === 404) return null
  if (!response.ok) throw new Error('无法读取这篇笔记。')
  const file = await response.json() as { text?: string; truncated?: boolean; binary?: boolean }
  const text = file.text ?? ''
  if (file.truncated || file.binary || text.includes('�')) throw new Error('这篇笔记太大或不是 UTF-8，不能在这里修改。')
  return text
}

async function writeNote(owner: string, path: string, content: string) {
  const response = await request(`/api/fs/write-text?${new URLSearchParams({ profile: owner })}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path, content }) }, UNKNOWN)
  if (!response.ok) throw new Error(response.status >= 500 ? UNKNOWN : `写入失败（HTTP ${response.status}）。`)
}

// 同一篇笔记的读改写排队，避免连续两次编辑互相覆盖。
const queues = new Map<string, Promise<unknown>>()
function enqueue<T>(path: string, task: () => Promise<T>): Promise<T> {
  const next = (queues.get(path) ?? Promise.resolve()).catch(() => undefined).then(task)
  queues.set(path, next)
  return next
}

const apply = (text: string, changes: Changes) => Object.entries(changes).reduce((current, [key, value]) => setFrontmatter(current, key, value), text)

/** 修改属性，返回新的 frontmatter 原文。 */
export const updateProperties = (owner: string, path: string, changes: Changes) => enqueue(path, async () => {
  const text = await readNote(owner, path)
  if (text === null) throw new Error('这篇笔记已被删除或移动。')
  const next = apply(text, changes)
  if (next !== text) await writeNote(owner, path, next)
  return frontmatterOf(next)
})

/** 在 `folder` 里新建笔记，重名时加序号；返回实际路径和 frontmatter。 */
export async function createNote(owner: string, folder: string, name: string, changes: Changes, body = '') {
  for (let index = 1; index <= 100; index++) {
    const path = `${folder}/${index === 1 ? name : `${name} ${index}`}.md`
    const created = await enqueue(path, async () => {
      if (await readNote(owner, path) !== null) return null
      const text = `${apply('', changes)}${body}`
      await writeNote(owner, path, text)
      return { path, frontmatter: frontmatterOf(text) }
    })
    if (created) return created
  }
  throw new Error('同名笔记太多，请换一个名称。')
}

/** 复制一篇笔记（含正文），放在同一目录。 */
export async function duplicateNote(owner: string, path: string) {
  const text = await readNote(owner, path)
  if (text === null) throw new Error('这篇笔记已被删除或移动。')
  const stem = path.replace(/\.md$/i, '')
  for (let index = 1; index <= 100; index++) {
    const target = `${stem} 副本${index === 1 ? '' : ` ${index}`}.md`
    const done = await enqueue(target, async () => {
      if (await readNote(owner, target) !== null) return false
      await writeNote(owner, target, text)
      return true
    })
    if (done) return { path: target, frontmatter: frontmatterOf(text) }
  }
  throw new Error('副本太多，请先整理。')
}

/** 正文（去掉 frontmatter）。 */
export async function readBody(owner: string, path: string) {
  const text = await readNote(owner, path)
  return text === null ? '' : bodyOf(text)
}

/** 给实时编辑引擎用的正文读写通道；写入时保留磁盘上最新的 frontmatter。 */
export function bodyChannel(owner: string, path: string) {
  return {
    read: async () => {
      const text = await readNote(owner, path)
      return text === null ? null : { text: splitNote(text).body }
    },
    write: (body: string) => enqueue(path, async () => {
      const text = await readNote(owner, path)
      if (text === null) throw Object.assign(new Error('这篇笔记已被删除或移动。'), { status: 404 })
      await writeNote(owner, path, `${splitNote(text).head}${body}`)
    }),
  }
}

/** 改名（插件同时更新指向它的相对链接）。 */
export async function renameNote({ projectId, owner }: NoteScope, source: string, target: string) {
  const move = { projectId, owner, source, target }
  const plan = await previewMove(move)
  const result = await applyMove(move, plan.token)
  return result.failed.length ? `已改名，但有 ${result.failed.length} 个文件的链接没有更新。` : ''
}

const dataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result))
  reader.onerror = () => reject(new Error('无法读取这个文件。'))
  reader.readAsDataURL(file)
})

/** 上传附件到 `folder`，不覆盖同名文件；返回实际路径。 */
export async function uploadAttachment(folder: string, file: File) {
  const dot = file.name.lastIndexOf('.')
  const stem = (dot > 0 ? file.name.slice(0, dot) : file.name).replace(/[\\/\[\]|#^]/g, '_'), extension = dot > 0 ? file.name.slice(dot) : ''
  const data_url = await dataUrl(file)
  for (let index = 1; index <= 50; index++) {
    const path = `${folder}/${stem}${index === 1 ? '' : ` ${index}`}${extension}`
    const response = await request('/api/files/upload', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path, data_url, overwrite: false }) }, UNKNOWN)
    if (response.ok) return path
    if (response.status !== 409) throw new Error(response.status === 413 ? '文件太大。' : `上传失败（HTTP ${response.status}）。`)
  }
  throw new Error('同名附件太多。')
}

/** 移到库根目录的 `.trash`，可以手动找回。 */
export async function trashNote({ projectId, owner }: NoteScope, path: string) {
  const response = await request(`/api/plugins/daydayos/projects/${encodeURIComponent(projectId)}/trash`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ owner, path }) }, UNKNOWN)
  if (response.ok) return
  const data = await response.json().catch(() => null) as { detail?: unknown } | null
  throw new Error(typeof data?.detail === 'string' && !/Not Found|No such API/i.test(data.detail) ? data.detail : '删除失败。请确认 daydayos 插件是最新版并已重启 Hermes。')
}
