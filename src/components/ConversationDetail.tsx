import { ArrowLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import './conversation-detail.css'

/** A focused surface for an existing native conversation; browsing stays explicit. */
export function ConversationDetail({ children, onBrowse }: { children: ReactNode; onBrowse: () => void }) {
  return <section className="conversation-detail" aria-label="独立对话详情">
    <div className="conversation-detail-navigation"><button type="button" onClick={onBrowse}><ArrowLeft size={14} aria-hidden="true" />全部对话</button></div>
    <div className="conversation-detail-content">{children}</div>
  </section>
}
