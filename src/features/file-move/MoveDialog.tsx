import { useEffect, useRef, useState } from 'react'
import { relativePath } from '../file-links/file-links'
import { applyMove, previewMove, type MoveCompanion, type MovePlan, type MoveResult } from './service'
import '../session-management/session-management.css'
import './file-move.css'

export type MoveDialogProps = {
  projectId: string
  owner: string
  /** 项目目录（绝对路径）。 */
  roots: string[]
  source: string
  /** 只改名，位置不变。 */
  rename?: boolean
  /** 拖放到的目标文件夹：带着它打开时直接预览，仍需确认。 */
  into?: string
  /** 打开的文件还有未处理的修改时给出原因，禁止移动。 */
  blocked?: string
  onMoved: (result: MoveResult) => void
  onClose: () => void
}

/** 同名文件夹（子文档、附件）一起移动的说明。 */
const companionNote = (companion: MoveCompanion, shown: (path: string) => string) =>
  `同名${companion.source.endsWith('.md') ? '文档' : '文件夹'} ${shown(companion.source)} 会一起移到 ${shown(companion.target)}。`

export function MoveDialog({ projectId, owner, roots, source, rename, into, blocked, onMoved, onClose }: MoveDialogProps) {
  const root = roots.map(path => path.replace(/\/+$/, '')).filter(path => source.startsWith(`${path}/`)).sort((a, b) => b.length - a.length)[0] ?? ''
  const current = source.slice(root.length + 1)
  const slash = current.lastIndexOf('/')
  const folder = current.slice(0, slash + 1)
  const name = current.slice(slash + 1)
  const dropped = into === undefined ? undefined : into === root || into.startsWith(`${root}/`) ? [into.slice(root.length + 1), name].filter(Boolean).join('/') : ''
  const [draft, setDraft] = useState(dropped ?? (rename ? name : current))
  const [plan, setPlan] = useState<MovePlan>()
  const [result, setResult] = useState<MoveResult>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const node = dialog.current
    if (!node) return
    if (typeof node.showModal === 'function') { if (!node.open) node.showModal() }
    else node.setAttribute('open', '')
  }, [])

  const typed = draft.trim().replace(/\/+$/, '')
  const clean = rename ? `${folder}${typed}` : typed
  const request = { projectId, owner, source, target: `${root}/${clean}` }
  const invalid = !root || !typed || clean === current || typed.startsWith('/') || rename && typed.includes('/') || clean.split('/').some(part => !part || part === '.' || part === '..')
  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError('')
    try { await action() }
    catch (cause) { setPlan(undefined); setError(cause instanceof Error ? cause.message : '操作未完成。') }
    finally { setBusy(false) }
  }
  const submit = () => {
    if (busy || invalid || blocked || result) return
    void run(async () => {
      if (!plan) { setPlan(await previewMove(request)); return }
      const done = await applyMove(request, plan.token)
      onMoved(done)
      if (done.failed.length) setResult(done)
      else onClose()
    })
  }
  const shown = (path: string) => relativePath(`${root}/x`, path)
  const previewed = useRef(false)
  useEffect(() => {
    if (previewed.current || into === undefined || invalid || blocked) return
    previewed.current = true
    void run(async () => { setPlan(await previewMove(request)) })
    // 只在拖放打开时预览一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const title = rename ? '重命名' : into === undefined ? '移动' : '确认移动'
  const links = plan?.files.reduce((sum, file) => sum + file.changes.length, 0) ?? 0

  return <dialog ref={dialog} className="sm-dialog sm-native fm-dialog" aria-label={title} onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
    <form onSubmit={event => { event.preventDefault(); submit() }}>
      <header><h2>{title}</h2></header>
      {result
        ? <div role="alert">
          <p>文件已移动，但有 {result.failed.length} 个文件的链接没有更新（已更新 {result.updated.length} 个）：</p>
          <ul className="fm-list">{result.failed.map(item => <li key={item.path}><code>{shown(item.path)}</code> {item.reason}</li>)}</ul>
        </div>
        : <>
          <p className="fm-note">当前位置：<code>{current}</code></p>
          <label className="sm-title-field">{rename ? '新名称' : '新位置（相对项目目录）'}<input aria-label={rename ? '新名称' : '新位置'} value={draft} disabled={busy} onChange={event => { setDraft(event.target.value); setPlan(undefined); setError('') }} /></label>
          {plan && <div className="fm-plan">
            {plan.companion && <p className="fm-note">{companionNote(plan.companion, shown)}</p>}
            <p>{links ? `将同时修改 ${plan.files.length} 个文件里的 ${links} 处链接：` : '没有需要修改的链接。'}</p>
            {links > 0 && <ul className="fm-list">{plan.files.map(file => <li key={file.path}><code>{shown(file.path)}</code>
              <ul>{file.changes.map((change, index) => <li key={index}>{change.before} → {change.after}</li>)}</ul></li>)}</ul>}
            {plan.truncated && <p className="sm-error">Markdown 文件太多，只检查了一部分，其余链接不会更新。</p>}
            {plan.skipped.length > 0 && <p className="sm-error">未检查：{plan.skipped.map(item => `${shown(item.path)}（${item.reason}）`).join('、')}</p>}
          </div>}
        </>}
      {blocked && <p role="alert" className="sm-error">{blocked}</p>}
      {error && <p role="alert" className="sm-error">{error}</p>}
      <footer>
        {!result && <button type="submit" className="primary-action" disabled={busy || invalid || Boolean(blocked)}>{busy ? '正在处理…' : plan ? '确认移动' : '预览'}</button>}
        <button type="button" className="ghost-action" disabled={busy} onClick={onClose}>{result ? '关闭' : '取消'}</button>
      </footer>
    </form>
  </dialog>
}
