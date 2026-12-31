import { Pet } from './pet'
import { RichInput, type RichInputElement } from './RichInput'
import { Journey } from './journey'
import { runSkinCommand } from './skin'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { looksLikeSlashCommand, parseSlashCommand, REASONING_EFFORT_VALUES, stripAnsi } from '@hermes/shared'
import { desktopRetiredSlashNotice, desktopSlashUnavailableMessage } from '../../vendor/hermes-desktop/lib/desktop-slash-commands'
import { AtSign, Bot, ChevronDown, LoaderCircle, Maximize2, Mic, Minimize2, Send, Slash, Square, WandSparkles, X } from 'lucide-react'
import { AddMenu, AttachmentTray, ComposerHelp } from './ComposerExtras'
import { draftAttachments, LARGE_PASTE_THRESHOLD, pastedTextFile } from './attachments'
import { appendText, browseHistory, exactUrl, pasteLink, type HistoryCursor } from './input-text'
import { canRecord, useDictation } from './useDictation'
import type { BusyMode } from './session-controls'
import type { ChatComposerProps, ComposerCatalog, NativeCompletion, SlashCompletion } from './types'
import { applyCompletion, canonicalCommand, commandName, commandRoute, commandUsage, VIEW_COMMANDS, includeClientActions, inputTrigger, isSkill, isSupported, parseModelCommandArg, formatModelCommand } from './completion'
import { parseReasoningSlash, type ModelCatalog } from './model-service'
import './chat-composer.css'
import './composer-controls.css'

type Menu = { items: NativeCompletion[]; replaceFrom?: number; kind?: 'models' | 'reasoning' }
type ManualMode = 'commands' | 'skills' | null

/** Remount ephemeral discovery state when the actual owner/runtime/directory changes. */
export function ChatComposer(props: ChatComposerProps) {
  return <ScopedComposer key={JSON.stringify([props.context.profile, props.context.sessionId, props.context.cwd])} {...props} />
}

function ScopedComposer({ value, onChange, onSubmit, onStop, onNewSession, onViewCommand, onCommandEffect, queued = [], onModelCommand, onReasoningCommand, onSystemNotice, context, api, disabled = false, submitting = false, isStreaming = false, workspace = false, expandable = false, ariaLabel = '输入消息', placeholder = '输入消息（Enter 发送，Shift+Enter 换行，/ 命令，@ 引用，? 帮助）', attachments = [], onAttachmentsChange, history = [], onBusySend, busyMode, awaitingInput = false, controls, footerLeading, leadingTool, transcribe, onOpenReference }: ChatComposerProps) {
  const id = useId()
  const textarea = useRef<RichInputElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const wasExpanded = useRef(false)
  // The height the box leaves behind, so the messages underneath do not jump. Null while inline.
  const [expandedFrom, setExpandedFrom] = useState<number | null>(null)
  const expanded = expandedFrom !== null
  const suggestions = useRef<HTMLUListElement>(null)
  const composing = useRef(false)
  const [petArg, setPetArg] = useState<string>()
  const [journeyOpen, setJourneyOpen] = useState(false)
  const [localNotice, setLocalNotice] = useState('')
  const mounted = useRef(true)
  const busy = useRef(false)
  const modelCache = useRef<Promise<ModelCatalog> | null>(null)
  const [executing, setExecuting] = useState(false)
  const [caret, setCaret] = useState(value.length)
  const [catalog, setCatalog] = useState<ComposerCatalog>()
  const [catalogError, setCatalogError] = useState('')
  const [catalogRevision, setCatalogRevision] = useState(-1)
  const [revision, setRevision] = useState(0)
  const [manual, setManual] = useState<ManualMode>(null)
  const [query, setQuery] = useState('')
  const [suppressed, setSuppressed] = useState<string | null>(null)
  const [menu, setMenu] = useState<Menu>({ items: [] })
  const [loading, setLoading] = useState(false)
  const [menuError, setMenuError] = useState('')
  const [error, setError] = useState('')
  const [active, setActive] = useState(0)
  const trigger = useMemo(() => inputTrigger(value, caret), [value, caret])
  const open = Boolean(manual || (trigger && suppressed !== value))
  const queryText = manual ? `/${query}` : trigger?.text ?? ''
  const reference = !manual && trigger?.kind === 'reference'
  const argumentCommand = !manual && !reference && catalog && trigger && isSupported(catalog, trigger.text) ? canonicalCommand(catalog, trigger.text) : ''
  const modelMode = argumentCommand === '/model'
  const reasoningMode = argumentCommand === '/reasoning'
  const blocked = disabled || submitting || executing
  const [dragging, setDragging] = useState(false)
  const historyCursor = useRef<HistoryCursor | null>(null)
  const latestValue = useRef(value)
  latestValue.current = value
  const hasPayload = Boolean(value.trim() || attachments.length)
  // A waiting card or a file cannot be steered into the running turn.
  const busyAction: BusyMode = attachments.length || awaitingInput ? 'queue' : busyMode ?? 'queue'
  const canCorrect = Boolean(isStreaming && onBusySend && !attachments.length && !awaitingInput && value.trim() && !looksLikeSlashCommand(value.trim()))
  const dictation = useDictation(context.profile, text => update(appendText(latestValue.current, text), appendText(latestValue.current, text).length), setError, transcribe)

  const addFiles = (files: File[]) => {
    if (!onAttachmentsChange) return
    const { accepted, rejected } = draftAttachments(files, attachments.length)
    setError(rejected.join('；'))
    if (accepted.length) onAttachmentsChange([...attachments, ...accepted])
  }
  const insertAtEnd = (text: string) => { const next = appendText(latestValue.current, text); update(next, next.length) }
  const insertUrl = (url: string) => {
    const base = value && !/(\s|@url:)$/.test(value) ? `${value} ` : value
    const next = pasteLink(base, base.length, base.length, url)
    update(next.value, next.caret)
  }

  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  // The same DOM node moves to the browser's top layer, so the draft, caret and menus are never remounted.
  useLayoutEffect(() => {
    if (expanded === wasExpanded.current) return
    wasExpanded.current = expanded
    if (expanded) box.current?.showPopover?.()
    textarea.current?.focus({ preventScroll: true })
  }, [expanded])
  const expand = () => setExpandedFrom(box.current?.offsetHeight ?? 0)
  const collapse = () => setExpandedFrom(null)
  useEffect(() => {
    let current = true
    setCatalog(undefined); setCatalogError(''); modelCache.current = null
    void api.catalog(context).then(result => { if (current) { setCatalog(result); setCatalogRevision(revision) } }).catch(() => { if (current) setCatalogError('暂时无法读取助手的命令和技能。') })
    return () => { current = false }
  }, [api, context.profile, context.sessionId, context.cwd, revision])

  useEffect(() => {
    let current = true
    setMenu({ items: [] }); setActive(0); setMenuError('')
    if (!open || (!reference && (!catalog || catalogRevision !== revision))) { setLoading(false); modelCache.current = null; return }
    setLoading(true)
    const request: Promise<SlashCompletion> = modelMode
      ? (modelCache.current ??= api.models(context)).then(result => {
          const arg = parseSlashCommand(queryText).arg
          const terms = arg.replace(/--provider(?:=)?/g, ' ').replace(/["']/g, '').trim().toLowerCase().split(/\s+/).filter(Boolean)
          return { items: result.options.filter(item => terms.every(term => `${item.model} ${item.provider} ${item.providerName}`.toLowerCase().includes(term)))
            .map(item => ({ text: formatModelCommand(item), display: item.model, meta: `${item.providerName} · ${item.provider}${item.unavailable ? ' · 暂不可用' : ''}`, current: item.current, unavailable: item.unavailable })) }
        })
      : manual && !query && catalog
      ? Promise.resolve({ items: catalog.pairs.map(([text, meta]) => ({ text, meta })) })
      : reference
      ? api.completeReferences(context, queryText).then(items => ({ items }))
      : api.completeSlash(context, reasoningMode && !parseSlashCommand(queryText).arg ? `${queryText.trim()} ` : queryText)
    void request.then(result => {
      if (!current) return
      if (modelMode) { setMenu({ items: result.items, kind: 'models' }); return }
      if (reasoningMode) {
        const scope = parseSlashCommand(queryText).arg.match(/(?:^|\s)(--global|-g|global|--session|-s|session)(?=\s|$)/i)?.[1]
        const items = result.items.flatMap(item => {
          const option = item.text.startsWith('/') ? parseSlashCommand(item.text).arg.trim() : item.text.trim()
          if (!REASONING_EFFORT_VALUES.some(value => value === option)
            && !['show', 'hide', 'full', 'clamp', '--global', '--session'].includes(option)) return []
          if (scope && option.startsWith('--')) return []
          const arg = scope ? `${scope} ${option}` : option
          return [{ ...item, text: `/reasoning ${arg}`, display: arg }]
        })
        setMenu({ items, kind: 'reasoning' }); return
      }
      const parameter = !reference && result.replace_from !== undefined && result.replace_from > 1
      let items = result.items
      if (!reference && catalog) {
        const invocation = manual ? '' : queryText
        items = items.filter(item => {
          if (parameter && canonicalCommand(catalog, invocation) === '/wake') return item.text.replace(/^\/wake\s+/, '') === 'status'
          return isSupported(catalog, parameter ? invocation : item.text)
        })
        if (manual === 'skills') items = items.filter(item => isSkill(catalog, item.text))
        else if (!parameter) items = includeClientActions(catalog, items, queryText)
      }
      setMenu({ items, replaceFrom: result.replace_from })
    }).catch(() => { if (current) setMenuError(modelMode ? '暂时无法读取模型列表，请重试。' : '暂时无法显示输入建议，请重试。') }).finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [api, context.profile, context.sessionId, context.cwd, catalog, open, queryText, reference, manual, query, revision, modelMode, reasoningMode, catalogRevision])

  const close = () => { setManual(null); setSuppressed(value); setMenu({ items: [] }) }
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return
      event.preventDefault()
      close()
      textarea.current?.focus()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, value])
  const update = (next: string, position: number, keepOpen = false) => {
    onChange(next); setCaret(position); setError(''); setManual(null); setQuery(''); setSuppressed(keepOpen ? null : next)
    requestAnimationFrame(() => { if (mounted.current) { textarea.current?.focus(); textarea.current?.setSelectionRange(position, position) } })
  }
  const choose = (item: NativeCompletion) => {
    if (item.unavailable) return
    try {
      const argumentRoot = catalog && ['/model', '/reasoning'].includes(canonicalCommand(catalog, item.text)) && !parseSlashCommand(item.text).arg
      if (manual) {
        const existing = value.trim()
        const prefix = item.text.startsWith('/') ? item.text : `/${item.text}`
        const next = `${prefix} ${looksLikeSlashCommand(existing) ? parseSlashCommand(existing).arg : existing}`
        update(next, next.length, Boolean(argumentRoot))
      } else if (trigger) {
        const next = applyCompletion(value, trigger, item, menu.replaceFrom)
        update(next.value, next.caret, next.keepOpen || Boolean(argumentRoot))
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : '无法插入引用。') }
  }
  const execute = async (mode?: BusyMode) => {
    if (blocked || busy.current || composing.current || !hasPayload) return
    const text = value.trim()
    historyCursor.current = null
    dictation.cancel()
    setLocalNotice('')
    busy.current = true; setExecuting(true); setError(''); close()
    try {
      if (!looksLikeSlashCommand(text)) {
        if (isStreaming) {
          if (!onBusySend) throw new Error('请等待当前回复结束，或先停止回复。')
          collapse()
          await onBusySend(text, attachments.length || awaitingInput ? 'queue' : mode ?? busyMode ?? 'queue')
        } else {
          collapse()
          await onSubmit({ kind: 'message', text })
        }
      } else {
        if (!catalog) throw new Error('命令列表还未加载完成，请稍后重试。')
        const parsed = parseSlashCommand(text)
        const retired = desktopRetiredSlashNotice(text, context.sessionId)
        if (retired) {
          if (onSystemNotice && context.sessionId) onSystemNotice(retired, commandName(text))
          else setLocalNotice(retired)
          onChange('')
          return
        }
        if (isSkill(catalog, text)) {
          if (isStreaming) throw new Error('请等待当前回复结束，或先停止回复。')
          collapse()
          await onSubmit({ kind: 'skill', text, command: parsed.name, arg: parsed.arg })
        } else {
          switch (canonicalCommand(catalog, text)) {
            case '/pet':
            case '/hatch':
              setPetArg(canonicalCommand(catalog, text) === '/hatch' ? 'hatch ' + parsed.arg : parsed.arg)
              onChange('')
              break
            case '/journey':
              setJourneyOpen(true)
              onChange('')
              break
            case '/skin': {
              const notice = runSkinCommand(parsed.arg, context.profile)
              if (onSystemNotice && context.sessionId) onSystemNotice(notice, '/skin')
              else setLocalNotice(notice)
              onChange('')
              break
            }
            case '/new':
              if (attachments.length) throw new Error('请先处理当前附件，再开始新会话。')
              if (parsed.arg) await onNewSession(parsed.arg)
              else await onNewSession()
              break
            case '/model':
              if (isStreaming) throw new Error('请等待回复完成或停止后再切换模型。')
              parseModelCommandArg(parsed.arg)
              await onModelCommand(parsed.arg); modelCache.current = null; break
            case '/reasoning': {
              if (!isSupported(catalog, text)) throw new Error('当前助手不支持 /reasoning 命令。')
              const reasoning = parseReasoningSlash(parsed.arg)
              if (isStreaming && reasoning.kind === 'effort') throw new Error('请等待回复完成或停止后再调整思考强度。')
              if (!onReasoningCommand) throw new Error('当前页面尚未接入思考设置。')
              await onReasoningCommand(reasoning.text); break
            }
            case '/stop':
              if (parsed.arg) throw new Error('/stop 不接受参数。')
              if (onViewCommand && context.sessionId) {
                const report = await onViewCommand('/stop', '')
                if (mounted.current) {
                  if (report) onSystemNotice?.(report, '/stop')
                  onChange('')
                }
              } else {
                if (!isStreaming) throw new Error('当前没有正在生成的回复。')
                onStop()
              }
              break
            case '/queue':
            case '/steer': {
              const action = canonicalCommand(catalog, text) === '/steer' ? 'steer' : 'queue'
              if (!parsed.arg && !attachments.length) {
                if (action === 'steer') throw new Error('请在 /steer 后输入要补充的内容。')
                if (!context.sessionId) throw new Error('当前还没有会话，队列为空。')
                const list = queued.map((entry, index) => {
                  const preview = entry.text.trim().replace(/\s+/g, ' ').slice(0, 120)
                  return String(index + 1) + '. ' + (entry.steering ? '引导 · ' : '') + (preview || '附件')
                })
                const summary = ['等待发送的消息：' + queued.length + ' 条', ...list].join('\n')
                if (onSystemNotice) onSystemNotice(summary, '/queue')
                else setLocalNotice(summary)
                onChange('')
                break
              }
              if (action === 'steer' && attachments.length) throw new Error('引导回复只接受文字。请移除附件或使用 /queue。')
              collapse()
              if (isStreaming) {
                if (!onBusySend) throw new Error('当前会话无法排队，请等待回复完成后重试。')
                await onBusySend(parsed.arg, awaitingInput ? 'queue' : action)
              } else {
                await onSubmit({ kind: 'message', text, body: parsed.arg })
              }
              break
            }
            case '/palette':
              if (parsed.arg) throw new Error('/palette 不接受参数。')
              onChange('')
              setManual('commands'); setQuery(''); break
            case '/help':
              setManual('commands'); setQuery(parsed.arg.replace(/^\//, '')); break
            default: {
              const canonical = canonicalCommand(catalog, text)
              if (VIEW_COMMANDS.has(canonical)) {
                if (['/branch', '/resume', '/profile'].includes(canonical) && attachments.length) throw new Error('请先处理当前草稿里的附件，再切换对话。')
                if (!onViewCommand) throw new Error(`请在单聊中使用 ${canonical}。`)
                const message = await onViewCommand(canonical, parsed.arg)
                if (!mounted.current) return
                if (message) onSystemNotice?.(message, canonical)
                onChange('')
                break
              }
              if (attachments.length && ['/undo', '/retry', '/compress', '/save'].includes(canonical)) {
                throw new Error(`请先移除附件再执行 ${canonical}，以免遗漏附件。`)
              }
              if (isStreaming && ['/undo', '/retry', '/compress', '/rollback'].includes(canonical)) throw new Error('请等待当前回复结束，或先停止回复。')
              if (context.newSession && ['/undo', '/retry', '/compress', '/rollback', '/history', '/save', '/browser', '/yolo', '/handoff', '/backup', '/wake'].includes(canonical)) throw new Error('请先打开已有会话，再执行这个命令。')
              if (['/btw', '/bg'].includes(canonical) && !parsed.arg) throw new Error(`请在 ${canonical} 后输入内容。`)
              if (canonical === '/title' && !parsed.arg && context.newSession) throw new Error('这段对话还没有标题。可以用 /new 标题 命名新会话。')
              if (canonical === '/wake' && parsed.arg.trim().toLowerCase() !== 'status') {
                throw new Error('请用 /wake status 查看唤醒状态。连续监听和启停需要官方 Desktop 的语音监听器。')
              }
              if (commandRoute(catalog, text) !== 'backend') throw new Error(desktopSlashUnavailableMessage(canonical) ?? (catalog.pairs.some(([name]) => canonicalCommand(catalog, name) === canonical)
                ? `${canonical} 需要官方 Desktop 的专用界面。命令菜单会列出本机可用的操作，不会作为普通消息发送。`
                : `当前命令目录里没有 ${commandName(text)}。请用 /help 查找命令，不会作为普通消息发送。`))
              if ((attachments.length && ['/btw', '/bg'].includes(canonical)) || (!context.sessionId && context.newSession && !isStreaming)) {
                collapse()
                await onSubmit({ kind: 'command', text })
                break
              }
              const outcome = await api.runCommand({ ...context, isCurrent: () => mounted.current }, text)
              if (!mounted.current) return
              await onCommandEffect?.(outcome, canonical)
              if (!mounted.current) return
              const emitNotice = (notice: string) => {
                onSystemNotice?.(stripAnsi(notice), commandName(text))
              }
              if (outcome.kind === 'output') { emitNotice(outcome.text); onChange('') }
              else if (outcome.kind === 'prefill') { if (outcome.notice) emitNotice(outcome.notice); update(outcome.message, outcome.message.length) }
              else {
                if (outcome.notice) emitNotice(outcome.notice)
                if (isStreaming) throw new Error('请等待当前回复结束，再重新执行这个命令。')
                collapse()
                try {
                  await onSubmit({ kind: 'prepared', text, prepared: outcome.prepared })
                } catch (cause) {
                  if (mounted.current && canonical === '/retry') update(outcome.prepared.displayText, outcome.prepared.displayText.length)
                  throw cause
                }
              }
            }
          }
        }
      }
    } catch (cause) { if (mounted.current) setError(cause instanceof Error ? cause.message : '操作失败，请重试。') }
    finally { busy.current = false; if (mounted.current) setExecuting(false) }
  }

  const startManual = (mode: ManualMode) => { setManual(manual === mode ? null : mode); setQuery(''); setError('') }
  const groups = useMemo(() => {
    const sections = reference || menu.kind || (menu.replaceFrom ?? 0) > 1 || !catalog
      ? [{ key: 'suggestions', label: '', items: menu.items }]
      : [
        { key: 'commands', label: '快捷命令', items: menu.items.filter(item => !isSkill(catalog, item.text)) },
        { key: 'skills', label: '技能', items: menu.items.filter(item => isSkill(catalog, item.text)) }
      ]
    let start = 0
    return sections.filter(group => group.items.length).map(group => {
      const indexed = { ...group, start }
      start += group.items.length
      return indexed
    })
  }, [catalog, menu, reference])
  // Display, keyboard selection and active-descendant IDs share one grouped order.
  const options = useMemo(() => groups.flatMap(group => group.items), [groups])
  const suggestionError = menuError || (reference ? '' : catalogError)
  const menuLoading = loading || (!reference && ((!catalog && !catalogError) || (Boolean(catalog) && catalogRevision !== revision)))
  // Match Desktop's argStageEmpty: once a supported slash command is in its argument stage with no matching subcommands, hide the empty popover.
  const argStageEmpty = Boolean(!manual && !reference && !modelMode && !reasoningMode && catalog && trigger && isSupported(catalog, trigger.text) && /\s/.test(trigger.text.trimStart()) && !menuLoading && !options.length && !suggestionError)
  const showMenu = open && !argStageEmpty
  const selected = !menuLoading && !suggestionError ? options[active] : undefined
  const menuNote = menuLoading ? '补全加载中 · Enter 不会发送 · Esc 关闭'
    : suggestionError ? '补全暂不可用 · Enter 不会发送 · Esc 关闭'
    : !selected ? '没有可选建议 · Enter 不会发送 · Esc 关闭'
    : selected.unavailable ? '此项暂不可用 · ↑ ↓ 选择其他项 · Esc 关闭'
    : '↑ ↓ 选择 · Enter 补全 · Esc 关闭 · 点击发送执行'
  useEffect(() => {
    if (showMenu) suggestions.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [showMenu, active, menu])
  const renderOption = (item: NativeCompletion, index: number) => {
    const usage = catalog && !reference && !menu.kind ? commandUsage(catalog, (menu.replaceFrom ?? 0) > 1 ? queryText : item.text) : undefined
    const showUsage = Boolean(usage && usage.trim() !== (item.meta ?? '').trim())
    return <li role="presentation" key={`${item.text}-${index}`}><button type="button" id={`${id}-option-${index}`} role="option" aria-selected={index === active} onMouseEnter={() => setActive(index)} onMouseDown={event => event.preventDefault()} onClick={() => choose(item)} disabled={item.unavailable}>{reference && item.kind === 'bot' && <Bot size={15} aria-hidden="true" />}<span><strong>{item.display || (reference ? item.text : item.text.startsWith('/') || (menu.replaceFrom ?? 0) > 1 ? item.text : `/${item.text}`)}</strong>{item.meta && <small>{item.meta}</small>}{item.current && <em className="native-composer-current">当前模型</em>}</span>{showUsage && <small>{usage}</small>}</button></li>
  }
  const tools = <div className="native-composer-tools" aria-label="输入辅助">
      <AddMenu context={context} browseDirectory={api.browseDirectory} disabled={blocked} canAttach={Boolean(onAttachmentsChange)} onFiles={addFiles} onError={setError}
        onInsert={insertAtEnd} onUrl={insertUrl} />
      <button type="button" disabled={blocked} onClick={() => startManual('commands')} aria-expanded={manual === 'commands'} title="命令"><Slash size={14} /><span className="tool-label">命令</span></button>
      <button type="button" disabled={blocked} onClick={() => startManual('skills')} aria-expanded={manual === 'skills'} title="技能"><WandSparkles size={14} /><span className="tool-label">技能</span></button>
      <button type="button" title="提及 BOT 或引用文件" disabled={blocked} onClick={() => { const pos = textarea.current?.selectionStart ?? value.length; const prefix = value.slice(0, pos); const insertion = `${prefix && !/\s$/.test(prefix) ? ' ' : ''}@`; update(prefix + insertion + value.slice(pos), pos + insertion.length, true) }}><AtSign size={14} /><span className="tool-label">BOT 和文件</span></button>
    </div>
  const stopButton = <button type="button" className="send-button stop" aria-label="停止回复" onClick={onStop} disabled={disabled}><Square size={15} fill="currentColor" /></button>
  const busyLabel = busyAction === 'interrupt' ? '打断并发送' : busyAction === 'steer' ? '引导回复' : '排队发送'
  const sendButton = isStreaming && !(onBusySend && hasPayload) ? stopButton : <>
    {canCorrect && busyAction !== 'steer' && <button type="button" className="composer-busy" disabled={blocked} title="把这段话补充给正在进行的回复" onClick={() => void execute('steer')}>引导</button>}
    {isStreaming && busyAction !== 'queue' && <button type="button" className="composer-busy" disabled={blocked} title="当前回复结束后发送（⌘/Ctrl + Enter）" onClick={() => void execute('queue')}>排队</button>}
    {isStreaming && stopButton}
    <button type="button" className="send-button" aria-label={isStreaming ? busyLabel : '发送'} title={isStreaming ? busyLabel : undefined} disabled={blocked || !hasPayload} onClick={() => void execute()}>{executing || submitting ? <LoaderCircle size={16} /> : <Send size={16} />}</button>
  </>
  const micLabel = dictation.state === 'recording' ? '结束录音并转写' : dictation.state === 'transcribing' ? '正在转写语音' : dictation.state === 'starting' ? '取消录音' : '语音输入'
  const actions = <span className="composer-actions">
      {controls && <span className="native-composer-controls">{controls}</span>}
      {canRecord() && <button type="button" className="composer-mic" aria-label={micLabel} title={micLabel} aria-pressed={dictation.state === 'recording'} disabled={blocked || dictation.state === 'transcribing'} onClick={dictation.toggle}>{dictation.state === 'transcribing' ? <LoaderCircle size={15} /> : <Mic size={15} />}</button>}
      {expandable && !expanded && <button type="button" className="composer-expand" aria-label="放大输入框" title="放大输入框" onClick={expand}><Maximize2 size={15} /></button>}
      {sendButton}
    </span>
  return <>
    {expanded && <div aria-hidden="true" style={{ height: expandedFrom }} />}
    <div ref={box} className={`native-composer${expanded ? ' is-expanded' : ''}${dragging ? ' is-dragging' : ''}`}
      onDragOver={event => { if (!onAttachmentsChange || blocked || !event.dataTransfer?.types?.includes('Files')) return; event.preventDefault(); setDragging(true) }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false) }}
      onDrop={event => { setDragging(false); if (!onAttachmentsChange || blocked || !event.dataTransfer?.files?.length) return; event.preventDefault(); addFiles([...event.dataTransfer.files]) }}
      popover={expanded ? 'manual' : undefined} role={expanded ? 'dialog' : undefined} aria-label={expanded ? '放大的输入框' : undefined}
      onKeyDown={event => {
        // An open suggestion menu consumes Escape first.
        if (!expanded || event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return
        event.preventDefault(); collapse()
      }}
      onMouseDown={event => {
        // A press on the blurred backdrop targets this element but lands outside its rectangle.
        if (!expanded || event.target !== event.currentTarget) return
        const area = event.currentTarget.getBoundingClientRect()
        if (event.clientX >= area.left && event.clientX <= area.right && event.clientY >= area.top && event.clientY <= area.bottom) return
        event.preventDefault(); collapse()
      }}>
    {expanded && <header className="composer-expanded-head"><strong>{ariaLabel}</strong><button type="button" className="composer-expand" aria-label="收起输入框" title="收起（Esc）" onClick={collapse}><Minimize2 size={15} /></button></header>}
    {tools}
    {value === '?' && <ComposerHelp running={isStreaming} />}
    {petArg !== undefined && <Pet profile={context.profile} sessionId={context.sessionId} request={api.request} argument={petArg} onClose={() => setPetArg(undefined)} />}
    {journeyOpen && <Journey profile={context.profile} sessionId={context.sessionId} onClose={() => setJourneyOpen(false)} />}
    {localNotice && <p role="status" className="composer-command-notice" style={{ whiteSpace: 'pre-wrap' }}>{localNotice}</p>}
    <AttachmentTray items={attachments} disabled={blocked} onRemove={id => onAttachmentsChange?.(attachments.filter(item => item.id !== id))} />
    {showMenu && <div className={reference ? 'native-composer-menu is-reference' : 'native-composer-menu'}>
      <div className="native-composer-menu-head"><strong>{reference ? '提及 BOT 或引用文件' : modelMode ? '选择模型' : reasoningMode ? '选择思考强度' : manual === 'skills' ? '当前 BOT 的技能' : '命令与技能'}</strong><button type="button" onClick={close} aria-label="关闭输入辅助"><X size={14} /></button></div>
      {manual && <input autoFocus aria-label={manual === 'skills' ? '搜索技能' : '搜索命令'} aria-autocomplete="list" aria-controls={`${id}-options`} aria-activedescendant={selected ? `${id}-option-${active}` : undefined} aria-describedby={`${id}-keyboard-note`} placeholder="输入关键词查找…" value={query} onChange={event => setQuery(event.target.value)} onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }} onBlur={() => { composing.current = false }} onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
        if (event.key === 'Escape') { event.preventDefault(); close(); textarea.current?.focus(); return }
        if (composing.current) return
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setActive(index => options.length ? (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length : 0) }
        if (event.key === 'Enter') { event.preventDefault(); if (selected && !event.shiftKey) choose(selected) }
      }} />}
      {suggestionError && <div role="alert">{suggestionError}<button type="button" onClick={() => setRevision(v => v + 1)}>重试补全</button></div>}
      {menuLoading ? <p role="status">正在查找输入建议…</p> : <ul ref={suggestions} role="listbox" id={`${id}-options`} aria-label="输入建议">
        {groups.map(group => group.label ? <li key={group.key} className="native-composer-group" role="group" aria-label={group.label}>
          <div className="native-composer-group-title" aria-hidden="true">{group.key === 'skills' ? <WandSparkles size={13} /> : <Slash size={13} />}<span>{group.label}</span><small>{group.items.length}</small></div>
          <ul role="presentation">{group.items.map((item, index) => renderOption(item, group.start + index))}</ul>
        </li> : group.items.map((item, index) => renderOption(item, group.start + index)))}
        {!options.length && !suggestionError && <li className="native-composer-empty">没有匹配的{reference ? '引用' : modelMode ? '模型' : reasoningMode ? '思考强度' : '可用命令或技能'}。</li>}
      </ul>}
      <p className="native-composer-hint">{menuNote}</p>
      {!reference && catalog?.warning && <p role="status">{catalog.warning}</p>}
    </div>}
    <div className="composer native-composer-input">
      <div className="native-composer-main">
        {leadingTool}
        <RichInput className={onOpenReference ? 'opens-refs' : ''} onClick={event => {
        const chip = (event.target as Element).closest<HTMLElement>('[data-ref-kind]')
        if (chip) {
          if (event.altKey || event.shiftKey) onOpenReference?.(chip.dataset.refKind!, chip.dataset.refId ?? '', { newTab: true })
          else onOpenReference?.(chip.dataset.refKind!, chip.dataset.refId ?? '')
        }
      }} inputRef={textarea} value={value} disabled={blocked} aria-label={ariaLabel} placeholder={placeholder} aria-autocomplete="list" aria-expanded={showMenu} aria-controls={showMenu ? `${id}-options` : undefined} aria-activedescendant={showMenu && selected ? `${id}-option-${active}` : undefined} onValueChange={(next, position) => { onChange(next); setCaret(position); setSuppressed(null); setError(''); historyCursor.current = null }} onPaste={event => {
        const data = event.clipboardData
        const files = [...(data?.files ?? [])]
        const text = data?.getData('text') ?? ''
        if (files.length && onAttachmentsChange) { addFiles(files); if (!text) event.preventDefault(); return }
        if (onAttachmentsChange && text.length > LARGE_PASTE_THRESHOLD) { event.preventDefault(); addFiles([pastedTextFile(text)]); return }
        const url = exactUrl(text)
        if (url && !value.startsWith('/')) {
          event.preventDefault()
          const next = pasteLink(value, textarea.current!.selectionStart, textarea.current!.selectionEnd, url)
          update(next.value, next.caret)
        }
      }} onCaretChange={setCaret} onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }} onBlur={() => { composing.current = false }} onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
        if (event.key === 'Escape' && showMenu) { event.preventDefault(); close(); return }
        if (composing.current) return
        if (showMenu && options.length && ['ArrowDown', 'ArrowUp'].includes(event.key)) { event.preventDefault(); setActive(index => (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length); return }
        // An open menu owns Enter even before suggestions arrive or when none match.
        // Shift+Tab remains native focus navigation; it never inserts a suggestion.
        if (showMenu && event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); if (selected) choose(selected); return }
        if (showMenu && selected && event.key === 'Tab' && !event.shiftKey) { event.preventDefault(); choose(selected); return }
        if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void execute(isStreaming && (event.metaKey || event.ctrlKey) ? 'queue' : undefined); return }
        // Collapsing the floating box comes first; a parked question is never stopped by Escape.
        if (event.key === 'Escape' && !expanded && isStreaming && !awaitingInput && !disabled) { event.preventDefault(); onStop(); return }
        if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey) {
          const recalled = browseHistory(history, historyCursor.current, event.key === 'ArrowUp' ? 'older' : 'newer', value)
          if (!recalled) return
          event.preventDefault()
          historyCursor.current = recalled.cursor
          // A recalled command stays closed, so Enter sends it instead of completing it.
          update(recalled.text, recalled.text.length)
        }
      }} />
      </div>
      <div className={`native-composer-footer${footerLeading ? ' has-leading' : ''}`}>{footerLeading}{actions}</div>
    </div>
    {error && <p className="native-composer-error" role="alert">{error}</p>}
    </div>
  </>
}
