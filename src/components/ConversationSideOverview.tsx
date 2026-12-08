import { ChevronRight, FileText, Folder, Link2, X } from 'lucide-react'
import type { SessionArtifact } from '../features/session-artifacts/collect'

type Props = {
  artifacts: SessionArtifact[]
  cwd?: string
  /** Older native pages are not loaded, so the list may be incomplete. */
  partial?: boolean
  /** Absent when the host cannot close the panel (compact tabs). */
  onClose?: () => void
  onOpenFiles: () => void
  onOpenArtifact: (artifact: SessionArtifact) => void
}

const directoryLabel = (path: string, cwd?: string) => {
  const directory = path.slice(0, path.lastIndexOf('/'))
  const root = cwd?.replace(/\/+$/, '')
  if (!root) return directory
  if (directory === root) return ''
  return directory.startsWith(`${root}/`) ? directory.slice(root.length + 1) : directory
}

/** Default side view: the file entry on top, this conversation's artifacts below. */
export function ConversationSideOverview({ artifacts, cwd, partial, onClose, onOpenFiles, onOpenArtifact }: Props) {
  return <div className="conversation-side-overview">
    <header>
      <strong>会话侧栏</strong>
      {onClose && <button type="button" className="icon-button" onClick={onClose} aria-label="关闭侧栏"><X size={16} /></button>}
    </header>
    <button type="button" className="conversation-side-entry" onClick={onOpenFiles}>
      <Folder size={16} /><span>查看文件</span><ChevronRight size={14} />
    </button>
    <section aria-label="对话产物">
      <h3>产物 ({artifacts.length})</h3>
      {artifacts.length ? <ul>
        {artifacts.map(item => {
          if (item.kind === 'link') return <li key={item.path}>
            {/^https?:/i.test(item.path)
              ? <a href={item.path} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" title={item.path}><Link2 size={15} /><span>{item.name}</span></a>
              : <button type="button" disabled title={item.path}><Link2 size={15} /><span>{item.name}</span></button>}
          </li>
          const directory = directoryLabel(item.path, cwd)
          return <li key={item.path}>
            <button type="button" title={item.path} disabled={!cwd || !item.absolute} onClick={() => onOpenArtifact(item)}>
              <FileText size={15} /><span>{item.name}</span>{directory && <small>{directory}</small>}
            </button>
          </li>
        })}
      </ul> : <p className="conversation-side-note">这段对话还没有产物。</p>}
      {partial && <p className="conversation-side-note">仅统计已加载的消息，加载更早消息后会补充。</p>}
    </section>
  </div>
}
