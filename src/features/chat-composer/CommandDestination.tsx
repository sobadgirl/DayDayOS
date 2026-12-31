import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import type { Bot, SessionSummary } from '../../domain/types'
import './command-destination.css'

export type CommandPicker = {
  title: string
  query: string
  rows: { key: string; label: string; description: string; select: () => void }[]
}

export function profilePicker(bots: Bot[], query: string, choose: (bot: Bot) => void): CommandPicker {
  return {
    title: '选择新对话的 BOT', query,
    rows: bots.map(bot => ({ key: bot.id, label: bot.name, description: bot.id, select: () => choose(bot) }))
  }
}

export function resumePicker(sessions: SessionSummary[], query: string, choose: (session: SessionSummary) => void): CommandPicker {
  return {
    title: '继续已有会话', query,
    rows: sessions.map(session => ({
      key: session.id, label: session.title || '未命名会话', description: session.id, select: () => choose(session)
    }))
  }
}

/** Navigation requires an explicit selection, even when the search yields a single row. */
export function CommandDestination({ picker, onClose }: { picker: CommandPicker; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState(picker.query)
  useEffect(() => {
    const element = dialog.current!
    element.showModal?.()
    return () => element.close?.()
  }, [])
  const words = query.toLowerCase().trim().split(/\s+/)
  const rows = picker.rows.filter(row => words.every(word =>
    `${row.label} ${row.description}`.toLowerCase().includes(word)))
  return <dialog ref={dialog} className="command-destination" aria-label={picker.title} onCancel={onClose}>
    <header><strong>{picker.title}</strong><button type="button" aria-label="关闭选择器" onClick={onClose}><X size={16} /></button></header>
    <input autoFocus type="search" aria-label={picker.title} placeholder="输入名称或 ID 搜索" value={query}
      onChange={event => setQuery(event.target.value)}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.key !== 'Enter' || rows.length !== 1) return
        event.preventDefault()
        onClose()
        rows[0].select()
      }} />
    <div className="command-destination-list">
      {!rows.length && <p role="status">当前列表没有匹配项。</p>}
      {rows.map(row => <button key={row.key} type="button" onClick={() => { onClose(); row.select() }}>
        <strong>{row.label}</strong><small>{row.description}</small>
      </button>)}
    </div>
  </dialog>
}
