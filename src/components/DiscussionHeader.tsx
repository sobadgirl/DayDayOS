import { ArrowLeft, ChevronDown, ChevronsRight, Info, MessageSquarePlus, MoreHorizontal } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { RowMenu, type MenuAction } from './SidebarMenu'
import './project-sidebar.css'
import './discussion-header.css'

type DiscussionHeaderProps = {
  scopeKey: string
  title: ReactNode
  identity: ReactNode
  actions?: ReactNode
  summary?: string
  contextNotice?: ReactNode
  contextStatus?: ReactNode
  detailsLabel?: string
  details: ReactNode
  fileAction?: ReactNode
  onBack?: () => void
  /** Always visible below the header, including while the details are closed. */
  notices?: ReactNode
  /** Compact side columns: one title row whose ⋯ menu replaces the action and context rows. */
  menu?: MenuAction[][]
  /** Collapses the host column; a visible button at the far right. */
  onCollapse?: () => void
  /** Compact new-conversation icon button beside the ⋯ menu. */
  onNewSession?: () => void
}

/** A disclosure changes only presentation; native action owners stay mounted. */
export function DiscussionHeader({ scopeKey, title, identity, actions, summary, contextNotice, contextStatus, detailsLabel = '会话详情', details, fileAction, onBack, notices, menu, onCollapse, onNewSession }: DiscussionHeaderProps) {
  const panelId = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [disclosure, setDisclosure] = useState({ scope: scopeKey, open: false })
  const open = disclosure.scope === scopeKey && disclosure.open
  useLayoutEffect(() => {
    setDisclosure({ scope: scopeKey, open: false })
    if (panel.current?.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true })
  }, [scopeKey])
  const close = () => {
    setDisclosure({ scope: scopeKey, open: false })
    trigger.current?.focus({ preventScroll: true })
  }
  return <>
    <header className={'chat-header discussion-header' + (menu ? ' is-compact' : '')}>
      <div className="discussion-title">
        {onBack && <button type="button" className="discussion-back" onClick={onBack}><ArrowLeft size={15} aria-hidden="true" />返回</button>}
        {title}
        {onNewSession && <button type="button" className="discussion-new-icon" aria-label="新建对话" title="新建对话" onClick={onNewSession}><MessageSquarePlus aria-hidden="true" /></button>}
        {menu && <RowMenu label="对话菜单" title="对话菜单" icon={MoreHorizontal} className="discussion-more" groups={[...menu, [{
          label: open ? `收起${detailsLabel}` : detailsLabel, icon: Info, opensDialog: true,
          onSelect: () => setDisclosure({ scope: scopeKey, open: !open })
        }]]} />}
        {onCollapse && <button type="button" className="discussion-collapse" aria-label="收起对话栏" title="收起对话栏" onClick={onCollapse}><ChevronsRight aria-hidden="true" /></button>}
      </div>
      {identity && <div className="discussion-identity">{identity}</div>}
      {actions && <div className="discussion-actions">{actions}</div>}
      {(!menu || contextNotice || contextStatus) && <div className="discussion-context">
        {!menu && <><button ref={trigger} type="button" className="discussion-details-trigger" aria-expanded={open} aria-controls={panelId}
          onClick={() => open ? close() : setDisclosure({ scope: scopeKey, open: true })}>
          <span className="discussion-details-label">{detailsLabel}</span>
          {summary && <span className="discussion-context-summary" title={summary}>{summary}</span>}
          <ChevronDown size={13} aria-hidden="true" />
        </button>
        {fileAction}</>}
        {contextNotice && <span className="discussion-owner-note">{contextNotice}</span>}
        {contextStatus && <div className="discussion-context-status" role="status">{contextStatus}</div>}
      </div>}
    </header>
    <div id={panelId} ref={panel} className="discussion-details" role="region" aria-label={detailsLabel} hidden={!open}
      onKeyDown={event => {
        if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); close() }
      }}>
      {details}
      <button type="button" className="discussion-close-details" onClick={close}>收起详情</button>
    </div>
    {notices}
  </>
}
