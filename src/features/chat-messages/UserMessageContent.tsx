import { useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { AlertTriangle, Check, ChevronDown, ChevronUp, Copy, FileText } from 'lucide-react'
import type { ContextReferenceItem, MessageContextReferences } from '../../domain/types'
import { MarkdownContent } from './MarkdownContent'
import { imageHintsToRefs, UserText } from './UserRefText'

export type MessageReadingChange = { phase: 'before' | 'after'; anchor: HTMLElement }
type Props = {
  text: string
  contextReferences?: MessageContextReferences
  onReadingChange?: (event: MessageReadingChange) => void
}
type CopyState = 'idle' | 'copying' | 'copied' | 'failed'

// Initial reading parameters, not a claim about where a question or attachment ends.
const LONG_MESSAGE_CHARACTERS = 600
const LONG_MESSAGE_LINES = 12
function openingPreview(text: string) {
  const opening = text.split(/\r\n?|\n/, LONG_MESSAGE_LINES).join('\n').slice(0, LONG_MESSAGE_CHARACTERS)
  // Do not leave a half surrogate at the visual excerpt boundary.
  return /[\uD800-\uDBFF]$/.test(opening) ? opening.slice(0, -1) : opening
}

const referenceLabel = (item: ContextReferenceItem) => {
  const base = item.target || item.raw
  if (!item.lineStart) return base
  return `${base}:${item.lineStart}${item.lineEnd && item.lineEnd !== item.lineStart ? `-${item.lineEnd}` : ''}`
}

const referenceState = (item: ContextReferenceItem) =>
  item.status === 'attached' ? '已附加'
    : item.status === 'blocked' ? '已拒绝'
      : item.status === 'not_expanded' ? '未展开'
        : '需注意'

// Matches official Hermes Desktop hydration: strip the backend-appended
// `--- Attached Context ---` block (and optional `--- Context Warnings ---`)
// so a normal sent message with @file/@folder refs renders just like a normal
// bubble with inline chips. Guarded by the exact producer block header
// (`<emoji> <ref> (N tokens)`) so handwritten mentions stay literal.
const HERMES_ATTACHED_MARKER_RE = /\r?\n\r?\n--- Attached Context ---\r?\n\r?\n(?=(?:📄|📁|🌐|📌|🧾) [^\n]*\(\d+ tokens\))/
const HERMES_WARNINGS_MARKER_RE = /(?:^|\r?\n\r?\n)--- Context Warnings ---[\s\S]*$/
const HERMES_CONTEXT_REF_RE = /@(?:file|folder|url|image|tool|terminal):(?:"[^"\n]+"|'[^'\n]+'|`[^`\n]+`|\S+)/g

export function stripHermesAttachedContext(text: string): string {
  const marker = HERMES_ATTACHED_MARKER_RE.exec(text)
  if (!marker || marker.index === undefined) return text
  const visibleText = text.slice(0, marker.index).replace(HERMES_WARNINGS_MARKER_RE, '').trim()
  const attachedContext = text.slice(marker.index + marker[0].length)
  const refs = [...new Set(Array.from(attachedContext.matchAll(HERMES_CONTEXT_REF_RE)).map(match => match[0]))]
  const missing = refs.filter(ref => !visibleText.includes(ref))
  return [missing.join('\n'), visibleText].filter(Boolean).join('\n\n') || visibleText
}

export function UserMessageContent({ text, contextReferences, onReadingChange }: Props) {
  const displayText = useMemo(
    () => (contextReferences ? text : stripHermesAttachedContext(text)),
    [contextReferences, text],
  )
  const contentId = useId()
  const toggleRef = useRef<HTMLButtonElement>(null)
  const materialToggleRef = useRef<HTMLButtonElement>(null)
  const copyButtonRef = useRef<HTMLButtonElement>(null)
  const sourceRef = useRef<HTMLTextAreaElement>(null)
  const copyRequest = useRef(0)
  const pendingLayout = useRef<{ anchor: HTMLElement; focus: boolean } | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [copyState, setCopyState] = useState<CopyState>('idle')
  const [sourceVisible, setSourceVisible] = useState(false)
  const [fullPublicTextVisible, setFullPublicTextVisible] = useState(false)
  const [materialsOpen, setMaterialsOpen] = useState(
    Boolean(contextReferences?.warnings.length && !contextReferences.items.some(item => item.status === 'attached'))
  )
  const [layoutRevision, setLayoutRevision] = useState(0)
  const isLong = displayText.length > LONG_MESSAGE_CHARACTERS || displayText.split(/\r\n?|\n/, LONG_MESSAGE_LINES + 1).length > LONG_MESSAGE_LINES
  const attachedCount = contextReferences?.items.filter(item => item.status === 'attached').length ?? 0
  const attentionCount = contextReferences?.items.filter(item => item.status !== 'attached').length ?? 0

  useLayoutEffect(() => {
    // A clipboard reply belongs to the exact public text and mounted native row.
    copyRequest.current += 1
    setCopyState('idle')
    setSourceVisible(false)
    setFullPublicTextVisible(false)
    return () => { copyRequest.current += 1 }
  }, [text])

  useLayoutEffect(() => {
    const pending = pendingLayout.current
    if (!pending) return
    pendingLayout.current = null
    if (pending.focus) pending.anchor.focus({ preventScroll: true })
    onReadingChange?.({ phase: 'after', anchor: pending.anchor })
  }, [layoutRevision, onReadingChange])

  function changeReading(update: () => void, focus = false, preferredAnchor?: HTMLElement | null) {
    const anchor = preferredAnchor ?? toggleRef.current
    if (anchor) {
      onReadingChange?.({ phase: 'before', anchor })
      pendingLayout.current = { anchor, focus }
    }
    update()
    setLayoutRevision(revision => revision + 1)
  }

  function toggleReading() {
    changeReading(() => setExpanded(value => !value), true)
  }

  function toggleMaterials() {
    changeReading(() => setMaterialsOpen(value => !value), false, materialToggleRef.current)
  }

  async function copyOriginal() {
    const request = ++copyRequest.current
    setCopyState('copying')
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable')
      // Only the already-authorized public projection, never hidden native carriers.
      await navigator.clipboard.writeText(text)
      if (request !== copyRequest.current) return
      if (sourceVisible) changeReading(
        () => { setCopyState('copied'); setSourceVisible(false) },
        Boolean(contextReferences),
        contextReferences ? copyButtonRef.current : undefined
      )
      else setCopyState('copied')
    } catch {
      if (request !== copyRequest.current) return
      changeReading(
        () => { setCopyState('failed'); setSourceVisible(true) },
        false,
        contextReferences ? copyButtonRef.current : undefined
      )
    }
  }

  if (contextReferences && (contextReferences.items.length || contextReferences.warnings.length)) {
    const question = text.slice(contextReferences.questionStart, contextReferences.questionEnd)
    return <div className="user-message-reading user-message-structured" data-reading-state={materialsOpen ? 'materials' : 'summary'}>
      <div className="user-message-reading-actions">
        <span className="user-message-question-label">问题</span>
        <button ref={copyButtonRef} type="button" className="user-message-copy" aria-label="复制完整原文" title="复制完整公开原文，保留 Markdown 格式" disabled={copyState === 'copying'} onClick={() => void copyOriginal()}>
          {copyState === 'copied' ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
          <span>{copyState === 'copied' ? '已复制' : copyState === 'copying' ? '复制中' : '复制完整原文'}</span>
        </button>
      </div>
      <UserText text={question} />
      <div className="user-context-block">
        <button ref={materialToggleRef} type="button" className="user-context-toggle" aria-expanded={materialsOpen} aria-controls={`${contentId}-context`} onClick={toggleMaterials}>
          <FileText size={14} aria-hidden />
          <strong>发送时材料 · {contextReferences.items.length} 项</strong>
          <span>{attachedCount ? `已附加 ${attachedCount}` : '未附加正文'}</span>
          {attentionCount > 0 && <span className="needs-attention"><AlertTriangle size={12} aria-hidden />提示 {attentionCount}</span>}
          {materialsOpen ? <ChevronUp size={13} aria-hidden /> : <ChevronDown size={13} aria-hidden />}
        </button>
        {materialsOpen && <div id={`${contentId}-context`} className="user-context-content">
          {contextReferences.warnings.length > 0 && <ul className="user-context-warnings" aria-label="发送时材料提示">
            {contextReferences.warnings.map((warning, index) => <li key={index}><AlertTriangle size={13} aria-hidden /><span>{warning}</span></li>)}
          </ul>}
          {contextReferences.items.map((item, index) => {
            const content = typeof item.contentStart === 'number' && typeof item.contentEnd === 'number'
              ? text.slice(item.contentStart, item.contentEnd)
              : ''
            const summary = <>
              <span className={`user-context-state ${item.status}`}>{referenceState(item)}</span>
              <span>{referenceLabel(item)}</span>
              {item.tokenEstimate ? <span className="user-context-tokens">约 {item.tokenEstimate} tokens</span> : null}
            </>
            return content
              ? <details className="user-context-item" key={`${item.raw}-${index}`}>
                <summary>{summary}</summary>
                <div className="user-context-material"><MarkdownContent text={content} /></div>
              </details>
              : <div className="user-context-item unavailable" key={`${item.raw}-${index}`}>
                <div className="user-context-item-summary">{summary}</div>
              </div>
          })}
          {attachedCount > 0 && <p className="user-context-snapshot-note">这里是发送时记录，不代表磁盘文件的当前版本。</p>}
        </div>}
      </div>
      <span className="sr-only" role="status">{copyState === 'copied' ? '已复制完整原文' : copyState === 'copying' ? '正在复制完整原文' : ''}</span>
      {sourceVisible && <CopyRecovery text={text} sourceRef={sourceRef} onClose={() => changeReading(() => { setSourceVisible(false); setCopyState('idle') }, true, copyButtonRef.current)} />}
      <button type="button" className="user-message-full-source-toggle" aria-expanded={fullPublicTextVisible} aria-controls={`${contentId}-full`} onClick={() => setFullPublicTextVisible(value => !value)}>
        {fullPublicTextVisible ? <ChevronUp size={13} aria-hidden /> : <ChevronDown size={13} aria-hidden />}
        {fullPublicTextVisible ? '收起完整公开原文' : '查看完整公开原文'}
      </button>
      {fullPublicTextVisible && <div id={`${contentId}-full`} className="user-message-full-source"><UserText text={text} /></div>}
    </div>
  }

  if (!isLong) return <UserText text={displayText} />

  return <div className="user-message-reading" data-reading-state={expanded ? 'expanded' : 'preview'}>
    <div className="user-message-reading-actions">
      <button ref={toggleRef} type="button" className="user-message-toggle" aria-expanded={expanded} aria-controls={contentId} aria-label={expanded ? '收起完整消息' : '展开完整消息'} onClick={toggleReading}>
        <span>{expanded ? '完整消息' : '消息开头预览'}</span>
        <span className="user-message-toggle-verb">{expanded ? '收起' : '展开'}</span>
        {expanded ? <ChevronUp size={13} aria-hidden /> : <ChevronDown size={13} aria-hidden />}
      </button>
      <button type="button" className="user-message-copy" aria-label="复制完整原文" title="复制完整公开原文，保留 Markdown 格式" disabled={copyState === 'copying'} onClick={() => void copyOriginal()}>
        {copyState === 'copied' ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
        <span>{copyState === 'copied' ? '已复制' : copyState === 'copying' ? '复制中' : '复制'}</span>
      </button>
    </div>
    <div id={contentId}>
      {expanded ? <UserText text={displayText} /> : <div className="user-message-opening" aria-label="消息开头预览">{openingPreview(imageHintsToRefs(displayText))}</div>}
    </div>
    <span className="sr-only" role="status">{copyState === 'copied' ? '已复制完整原文' : copyState === 'copying' ? '正在复制完整原文' : ''}</span>
    {sourceVisible && <CopyRecovery text={text} sourceRef={sourceRef} onClose={() => changeReading(() => { setSourceVisible(false); setCopyState('idle') }, true)} />}
    {expanded && <button type="button" className="user-message-collapse-bottom" aria-controls={contentId} aria-expanded onClick={toggleReading}><ChevronUp size={14} aria-hidden />收起完整消息</button>}
  </div>
}

function CopyRecovery({ text, sourceRef, onClose }: {
  text: string
  sourceRef: RefObject<HTMLTextAreaElement | null>
  onClose: () => void
}) {
  return <div className="user-message-source-recovery">
    <p role="alert">无法自动复制。可以选择下方完整原文后手动复制。</p>
    <textarea ref={sourceRef} aria-label="完整公开原文" readOnly value={text} rows={7} spellCheck={false} />
    <div className="user-message-source-actions">
      <button type="button" onClick={() => { sourceRef.current?.focus({ preventScroll: true }); sourceRef.current?.select() }}>选择全部原文</button>
      <button type="button" onClick={onClose}>关闭原文</button>
    </div>
  </div>
}
