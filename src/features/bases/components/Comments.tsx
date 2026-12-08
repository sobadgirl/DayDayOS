/* 记录备注：存在笔记 frontmatter 的 `comments` 列表里，每条是时间和内容。 */
import { Send, X } from 'lucide-react'
import { useState } from 'react'
import { useBase } from '../session'

type Comment = { at: string; text: string }

const read = (value: unknown): Comment[] => (Array.isArray(value) ? value : []).flatMap((item: Partial<Comment> | string) => typeof item === 'string' ? [{ at: '', text: item }]
  : typeof item?.text === 'string' ? [{ at: String(item.at ?? ''), text: item.text }] : [])

export function Comments({ path }: { path: string }) {
  const { vault, editable, update } = useBase()
  const comments = read(vault.file(path)?.values.comments)
  const [draft, setDraft] = useState('')
  const save = (next: Comment[]) => void update(path, { comments: next.length ? next : undefined })
  const add = () => {
    const text = draft.trim()
    if (!text) return
    const now = new Date()
    const at = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
    setDraft('')
    save([...comments, { at, text }])
  }
  if (!editable && !comments.length) return null
  return <section className="base-comments" aria-label="评论">
    <p className="base-menu-note">评论</p>
    {comments.map((comment, index) => <div key={index}>
      <small>{comment.at}</small><span>{comment.text}</span>
      {editable && <button type="button" className="base-icon-button" aria-label={`删除评论 ${comment.text}`} onClick={() => save(comments.filter((_, at) => at !== index))}><X size={12} /></button>}
    </div>)}
    {editable && <form className="base-panel-add" onSubmit={event => { event.preventDefault(); add() }}>
      <input aria-label="新评论" placeholder="添加评论" value={draft} onChange={event => setDraft(event.target.value)} />
      <button type="submit" className="base-icon-button" aria-label="发表评论" disabled={!draft.trim()}><Send size={14} /></button>
    </form>}
  </section>
}
