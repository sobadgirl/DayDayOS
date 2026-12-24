import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import '../features/session-management/session-management.css'
import './source-edit-prompt.css'

/** 文件类型：扩展名；没有扩展名的文件按文件名。 */
export function sourceType(name: string) {
  const dot = name.lastIndexOf('.')
  return (dot > 0 ? name.slice(dot) : name).toLowerCase()
}
const storageKey = (type: string) => `daydayos:source-edit:${type}`

/** “不再提示”只在本次浏览器会话内有效，每种文件类型各记各的。 */
export function editWithoutAsking(type: string) {
  try { return sessionStorage.getItem(storageKey(type)) === 'edit' } catch { return false }
}
function rememberEdit(type: string) {
  try { sessionStorage.setItem(storageKey(type), 'edit') } catch { /* 存不了就下次再问 */ }
}

/** 代码、配置等文件点“编辑”时先问一句，避免不懂的人直接改（改动会自动写盘）。 */
export function SourceEditPrompt({ name, onView, onEdit }: { name: string; onView: () => void; onEdit: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const type = sourceType(name)
  const [quiet, setQuiet] = useState(false)
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    if (typeof node.showModal === 'function') { if (!node.open) node.showModal() }
    else node.setAttribute('open', '')
  }, [])
  // 挂到 body 上：所在面板被隐藏时弹窗仍然可见，不会让页面卡住。
  return createPortal(<dialog ref={dialog} className="sm-dialog sm-native source-edit-prompt" aria-label="编辑前确认"
    onCancel={event => { event.preventDefault(); event.stopPropagation(); onView() }}>
    <header><h2>{name} 是代码或配置文件</h2></header>
    <p>如果不明白它是什么，请让 AI 帮你编辑，不要自己修改。编辑后的改动会自动保存。</p>
    {/* 只有“仍要编辑”会被记住：记住“仅预览”会让“编辑”按钮点了没反应。 */}
    <label>
      <input type="checkbox" checked={quiet} onChange={event => setQuiet(event.target.checked)} />
      编辑 {type} 文件时不再提示
    </label>
    <footer>
      <button type="button" className="is-secondary-danger" onClick={() => { if (quiet) rememberEdit(type); onEdit() }}>仍要直接编辑</button>
      <button type="button" className="primary-action" autoFocus onClick={onView}>返回安全模式</button>
    </footer>
  </dialog>, document.body)
}
