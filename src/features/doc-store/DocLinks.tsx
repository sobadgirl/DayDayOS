import { useCallback, useEffect, useRef, useState } from 'react'
import { relativePath } from '../file-links/file-links'
import { docBacklinks, docJournal, docOutgoing, fixStaleLinks, type DocTarget, type JournalRecord, type OutgoingLink } from './service'
import '../session-management/session-management.css'
import '../file-move/file-move.css'
import './doc-store.css'

const time = (value: number) => new Date(value).toLocaleString('zh-CN', { hour12: false })
const cleanRoot = (root: string) => root.replace(/\/+$/, '')
const normalizePath = (value: string) => value.replace(/\\/g, '/').replace(/\/+$/, '')
const display = (root: string, path: string) => {
  const base = cleanRoot(root)
  return base && path.startsWith(`${base}/`) ? relativePath(`${base}/x`, path) : path
}

const NON_PATH_KEYS = new Set(['操作', '结果', '原因', 'id', 'docId', '_id', 'action', 'source', 'outcome', 'error', 'actor', 'day', 'task', '时间', 'at', 'seq', 'run_id', 'times'])
const PATH_KEYS = new Set(['路径', 'path', 'old_path', '从', '到', '文档', '文件夹', '目标', '来源', 'from', 'to', 'document', 'folder', 'target', 'paths'])
const NOTE_KEYS = new Set(['备注', 'note'])
const isLikelyRelativePath = (value: string) =>
  Boolean(value) && value !== '.' && !/^[a-z]+:\/\//i.test(value) && !value.includes('，') && (value.includes('/') || /\.[A-Za-z0-9_-]{1,10}$/.test(value))

function recordPaths(record: JournalRecord): string[] {
  const paths: string[] = []
  for (const [key, value] of Object.entries(record)) {
    if (NON_PATH_KEYS.has(key)) continue
    const items = typeof value === 'string'
      ? [value]
      : Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string')
        : []
    for (const item of items) {
      const trimmed = item.trim()
      if (!trimmed || trimmed === '.') continue
      if (trimmed.startsWith('/') || PATH_KEYS.has(key) || (NOTE_KEYS.has(key) && isLikelyRelativePath(trimmed))) {
        paths.push(trimmed)
      }
    }
  }
  return paths
}

/** 自动改动记录的一行说明：操作名加涉及的路径（同时兼容旧绝对路径和 logs.sqlite 相对路径）。 */
export function describeRecord(record: JournalRecord, root: string) {
  const paths = recordPaths(record)
  return `${record.操作}${paths.length ? `：${paths.slice(0, 2).map(path => display(root, path)).join(' → ')}` : ''}`
}

/** 与 `path` 有关的记录：兼容绝对路径与相对 POSIX 路径，命中精确路径或其子路径。 */
export function recordsAbout(records: JournalRecord[], path: string, root?: string) {
  const target = normalizePath(path.trim())
  if (!target) return []
  const base = root ? normalizePath(root.trim()) : ''
  const exact = new Set<string>([target])
  let relOnly: string | undefined
  if (base && target.startsWith(`${base}/`)) {
    exact.add(target.slice(base.length + 1))
  } else if (base && !target.startsWith('/')) {
    exact.add(`${base}/${target}`)
  } else if (!base && !target.startsWith('/')) {
    relOnly = target
  }
  return records.filter(record => recordPaths(record).some(raw => {
    const value = normalizePath(raw)
    if (!value) return false
    for (const candidate of exact) {
      if (value === candidate || value.startsWith(`${candidate}/`)) return true
    }
    if (relOnly && (value.endsWith(`/${relOnly}`) || value.includes(`/${relOnly}/`))) return true
    return false
  }))
}

const STATE_TEXT: Record<OutgoingLink['状态'], string> = {
  正常: '正常', 路径过期: '路径过期（按编号找到了它）', 未验证: '在项目外，未核对', 有歧义: '有多个候选', 断开: '找不到目标',
}

type Props = { target: DocTarget; root: string; path: string; onOpen?: (path: string) => void }

/** 编辑器工具栏里的“引用”：谁引用了这篇文档、这篇里的链接现在指向哪里、与它有关的自动改动。 */
export function DocLinks({ target, root, path, onOpen }: Props) {
  const [open, setOpen] = useState(false)
  return <div role="group" aria-label="文档引用">
    <button type="button" title="谁引用了这篇文档，这篇里的链接现在指向哪里" onClick={() => setOpen(true)}>引用</button>
    {open && <DocLinksDialog target={target} root={root} path={path} onOpen={onOpen} onClose={() => setOpen(false)} />}
  </div>
}

function DocLinksDialog({ target, root, path, onOpen, onClose }: Props & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [data, setData] = useState<{ backlinks: string[]; outgoing: OutgoingLink[]; records: JournalRecord[] }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    setBusy(true)
    try {
      const [backlinks, outgoing, records] = await Promise.all([docBacklinks(target, path), docOutgoing(target, path), docJournal(target, 200)])
      setData({ backlinks, outgoing, records: recordsAbout(records, path, root).slice(-10).reverse() })
      setError('')
    } catch (cause) { setError(cause instanceof Error ? cause.message : '没有取得引用信息。') }
    finally { setBusy(false) }
  }, [target, path])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    if (typeof node.showModal === 'function') { if (!node.open) node.showModal() }
    else node.setAttribute('open', '')
  }, [])

  const stale = data?.outgoing.filter(link => link.状态 === '路径过期').length ?? 0
  const update = async () => {
    setBusy(true); setError(''); setNotice('')
    try { await fixStaleLinks(target, [path]); setNotice('已更新本文里过期的链接路径。'); await load() }
    catch (cause) { setError(cause instanceof Error ? cause.message : '没有更新。') }
    finally { setBusy(false) }
  }
  const openDoc = (next: string) => { onClose(); onOpen?.(next) }

  return <dialog ref={dialog} className="sm-dialog sm-native fm-dialog" aria-label="文档引用" onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
    <div>
      <header><h2>引用</h2></header>
      {!data && !error && <p role="status" className="fm-note">正在读取…</p>}
      {data && <>
        <section className="doc-sync-item">
          <p><strong>被 {data.backlinks.length} 篇文档引用</strong></p>
          {data.backlinks.length > 0 && <ul className="fm-list">{data.backlinks.map(item => <li key={item}>{onOpen
            ? <button type="button" className="doc-link-open" onClick={() => openDoc(item)}>{display(root, item)}</button> : <code>{display(root, item)}</code>}</li>)}</ul>}
        </section>
        <section className="doc-sync-item">
          <p><strong>本文里的 {data.outgoing.length} 个链接</strong></p>
          {data.outgoing.length > 0 && <ul className="fm-list">{data.outgoing.map((link, index) => <li key={`${link.写法}-${index}`}>
            <code>{link.写法}</code> <span className={link.状态 === '正常' ? 'doc-link-ok' : 'doc-link-bad'}>{STATE_TEXT[link.状态]}</span>
            {link.状态 === '路径过期' && link.路径 && <> → <code>{display(root, link.路径)}</code></>}
            {link.候选 && <> {link.候选.map(item => display(root, item)).join('、')}</>}</li>)}</ul>}
          {stale > 0 && <>
            <p className="fm-note">更新会修正过期路径（显示文字与旧文件名一致时一并同步，自定义文字与编号保留），并且会修改本文件；改动记在自动改动里。</p>
            <button type="button" className="ghost-action" disabled={busy} onClick={() => void update()}>更新本文里 {stale} 个过期路径</button>
          </>}
        </section>
        <section className="doc-sync-item">
          <p><strong>与本文有关的自动改动</strong></p>
          {data.records.length === 0 ? <p className="fm-note">还没有记录。</p>
            : <ul className="fm-list">{data.records.map((record, index) => <li key={index}>{time(record.时间)} {describeRecord(record, root)}</li>)}</ul>}
          <p className="fm-note">这里只能查看；需要撤销请手动改回，或用版本管理恢复。</p>
        </section>
      </>}
      {notice && <p role="status" className="fm-note">{notice}</p>}
      {error && <p role="alert" className="sm-error">{error}</p>}
      <footer><button type="button" className="ghost-action" disabled={busy} onClick={onClose}>关闭</button></footer>
    </div>
  </dialog>
}
