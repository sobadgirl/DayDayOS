import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { LoaderCircle, RefreshCw, X } from 'lucide-react'
import { Select } from '../../components/ui/Select'
import type { ModelCatalog, NativeModelRequest } from '../chat-composer/model-service'
import { createBotAttempt, CreateBotError, loadCreateBotModels, type CreatedBot } from './create-bot-service'
import './create-bot.css'

export type CreateBotDialogProps = {
  request: NativeModelRequest
  onCreated: (profileId: string) => Promise<void> | void
  onClose: () => void
  onDirtyChange?: (dirty: boolean) => void
  identityKey?: string | number
}
const modelKey = (option: { provider: string; model: string }) => JSON.stringify([option.provider, option.model])

export function CreateBotDialog(props: CreateBotDialogProps) {
  return <CreateBotForm key={props.identityKey ?? 0} {...props} />
}

function CreateBotForm({ request, onCreated, onClose, onDirtyChange }: CreateBotDialogProps) {
  const uid = useId(), nameInput = useRef<HTMLInputElement>(null), dialog = useRef<HTMLDivElement>(null), overlay = useRef<HTMLDivElement>(null)
  const [name, setName] = useState(''), [displayName, setDisplayName] = useState(''), [description, setDescription] = useState('')
  const [catalog, setCatalog] = useState<ModelCatalog>(), [selection, setSelection] = useState(''), [modelChanged, setModelChanged] = useState(false)
  const [loading, setLoading] = useState(true), [catalogError, setCatalogError] = useState(''), [error, setError] = useState('')
  const [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false), [found, setFound] = useState<string>()
  const [result, setResult] = useState<CreatedBot>(), [verification, setVerification] = useState('')
  const alive = useRef(true), locked = useRef(false), work = useRef<AbortController | null>(null), read = useRef<AbortController | null>(null)
  const intent = useRef<ReturnType<typeof createBotAttempt> | null>(null)
  const callbacks = useRef({ onCreated, onClose, onDirtyChange }); callbacks.current = { onCreated, onClose, onDirtyChange }
  const dirty = Boolean(name || displayName || description || modelChanged)
  const fixed = busy || uncertain || Boolean(result)
  useEffect(() => {
    alive.current = true
    const previous = document.activeElement as HTMLElement | null
    const hidden = [...document.body.children].filter((node): node is HTMLElement => node instanceof HTMLElement && node !== overlay.current)
      .map(node => ({ node, inert: node.inert, ariaHidden: node.getAttribute('aria-hidden') }))
    for (const { node } of hidden) { node.inert = true; node.setAttribute('aria-hidden', 'true') }
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    nameInput.current?.focus()
    return () => {
      alive.current = false; work.current?.abort(); read.current?.abort(); callbacks.current.onDirtyChange?.(false)
      document.body.style.overflow = overflow
      for (const { node, inert, ariaHidden } of hidden) { node.inert = inert; if (ariaHidden === null) node.removeAttribute('aria-hidden'); else node.setAttribute('aria-hidden', ariaHidden) }
      if (previous?.isConnected && !previous.matches(':disabled')) previous.focus()
    }
  }, [])
  useEffect(() => { callbacks.current.onDirtyChange?.(!result && (busy || dirty)) }, [busy, dirty, result])

  const refreshModels = async () => {
    read.current?.abort()
    const controller = new AbortController(); read.current = controller
    setLoading(true); setCatalogError('')
    try {
      const next = await loadCreateBotModels(request, controller.signal)
      if (!alive.current || controller.signal.aborted) return
      setCatalog(next)
      setSelection(current => next.options.some(option => modelKey(option) === current && !option.unavailable) ? current
        : next.options.find(option => option.current && !option.unavailable) ? modelKey(next.options.find(option => option.current && !option.unavailable)!) : '')
    } catch (cause) { if (alive.current && !controller.signal.aborted) setCatalogError(cause instanceof Error ? cause.message : '模型目录读取失败。') }
    finally { if (alive.current && !controller.signal.aborted) setLoading(false) }
  }
  useEffect(() => { void refreshModels(); return () => read.current?.abort() }, [request])

  const close = () => {
    if (locked.current) return
    if (!result && dirty && !window.confirm(uncertain ? '创建结果尚未确认。关闭后请先在 BOT 列表核对，避免重复创建。确定关闭吗？' : '有未保存的 BOT 创建草稿。确定放弃并关闭吗？')) return
    callbacks.current.onClose()
  }
  const openCreated = async (profileId: string) => {
    try { await callbacks.current.onCreated(profileId) }
    catch { if (alive.current) setError('BOT 已存在，但列表刷新或页面跳转未完成。可以再次打开，不会重复创建。') }
  }
  const submit = async () => {
    if (locked.current || uncertain || result || loading || catalogError) return
    const model = catalog?.options.find(option => modelKey(option) === selection && !option.unavailable)
    if (!model) { setError('请选择一个可用的默认模型。'); return }
    let attempt: ReturnType<typeof createBotAttempt>
    try { attempt = createBotAttempt(request, { name, displayName, description, model }) }
    catch (cause) { setError(cause instanceof Error ? cause.message : '请检查创建信息。'); return }
    intent.current = attempt
    const controller = new AbortController(); work.current = controller
    locked.current = true; setBusy(true); setError('')
    try {
      const next = await attempt.run(controller.signal)
      if (!alive.current || controller.signal.aborted) return
      setResult(next)
      callbacks.current.onDirtyChange?.(false)
      if (!next.warning) await openCreated(next.profileId)
    } catch (cause) {
      if (!alive.current || controller.signal.aborted) return
      setUncertain(cause instanceof CreateBotError && cause.uncertain)
      setError(cause instanceof Error ? cause.message : 'BOT 创建未完成，请检查连接。')
    } finally { if (alive.current && !controller.signal.aborted) { locked.current = false; setBusy(false) } }
  }
  const verify = async () => {
    if (locked.current || !intent.current) return
    const controller = new AbortController(); work.current = controller
    locked.current = true; setBusy(true); setVerification('')
    try {
      const next = await intent.current.verify(controller.signal)
      if (!alive.current || controller.signal.aborted) return
      setFound(next.found ? next.profileId : undefined)
      setVerification(next.found ? '已发现同名 BOT。请打开个人资料核对身份和设置；不会再次创建或覆盖它。' : '列表中尚未发现这个 BOT。请求可能仍在处理中，请稍后再次核对。')
    } catch (cause) { if (alive.current && !controller.signal.aborted) setVerification(cause instanceof Error ? cause.message : '核对失败，请重试。') }
    finally { if (alive.current && !controller.signal.aborted) { locked.current = false; setBusy(false) } }
  }

  return createPortal(<div ref={overlay} className="bd-create-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) close() }}>
    <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby={`${uid}-title`} aria-describedby={`${uid}-description`} className="bd-create-dialog" onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.keyCode === 229 || event.defaultPrevented) return
      if (event.key === 'Escape') { event.stopPropagation(); close() }
      if (event.key === 'Tab') {
        const elements = [...(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex="0"]') ?? [])]
        const first = elements[0], last = elements.at(-1)
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
      }
    }}>
      <header><div><h2 id={`${uid}-title`}>新建 BOT</h2><p id={`${uid}-description`}>创建一个新的工作伙伴，设置名称、职责和默认模型。</p></div><button type="button" className="icon-button" aria-label="关闭新建 BOT" disabled={busy} onClick={close}><X size={18} /></button></header>
      <form onSubmit={event => { event.preventDefault(); void submit() }}>
        <label>BOT 标识<input ref={nameInput} aria-label="BOT 标识" value={name} onChange={event => { setName(event.target.value); setError('') }} placeholder="例如 product-designer" maxLength={64} disabled={fixed} autoComplete="off" spellCheck={false} /><small>英文、数字、短横线或下划线，创建后用于识别这个 BOT。</small></label>
        <label>显示名称<input aria-label="显示名称" value={displayName} onChange={event => setDisplayName(event.target.value)} placeholder="例如 产品设计师" disabled={fixed} maxLength={120} /><small>可使用中文；留空则使用 BOT 标识。</small></label>
        <label>简短说明<textarea aria-label="简短说明" value={description} onChange={event => setDescription(event.target.value)} placeholder="这个 BOT 主要负责什么？" rows={3} disabled={fixed} maxLength={1000} /></label>
        <label><span>默认模型</span><Select aria-label="新 BOT 默认模型" value={selection} onChange={value => { setSelection(value); setModelChanged(true) }} options={(catalog?.options ?? []).map(option => ({ value: modelKey(option), label: option.model, description: `${option.providerName}${option.unavailable ? ' · 当前不可用' : ''}`, disabled: option.unavailable }))} searchable disabled={fixed || loading} placeholder={loading ? '正在读取模型…' : '请选择可用模型'} /></label>
        {loading && <p role="status"><LoaderCircle size={14} className="hl-chat-spinner" />正在读取可用模型…</p>}
        {catalogError && <p role="alert" className="bd-create-error">{catalogError}</p>}
        {!loading && !catalogError && catalog && !catalog.options.some(option => !option.unavailable) && <p role="status" className="bd-create-note">当前没有已授权的可用模型。请先在 Hermes 中配置模型服务，再刷新。</p>}
        {!fixed && <button type="button" className="ghost-action" disabled={loading} onClick={() => void refreshModels()}><RefreshCw size={14} />刷新模型目录</button>}
        <p className="bd-create-note">新 BOT 沿用默认 BOT 的技能与工具，并使用现有模型服务。不会复制历史会话或消息渠道；职责按这里填写的说明设置。</p>
        {error && <p role="alert" className="bd-create-error">{error}</p>}
        {result?.warning && <p role="alert" className="bd-create-error">{result.warning}</p>}
        {verification && <p role="status">{verification}</p>}
        <footer>
          {result ? <button type="button" className="primary-action" disabled={busy} onClick={() => void openCreated(result.profileId)}>打开新 BOT 个人资料</button>
            : uncertain ? <><button type="button" className="primary-action" disabled={busy} onClick={() => void verify()}>{busy ? '正在核对…' : '核对创建结果'}</button>{found && <button type="button" className="ghost-action" disabled={busy} onClick={() => void openCreated(found)}>打开已有 BOT 核对</button>}</>
              : <button type="submit" className="primary-action" disabled={busy || loading || Boolean(catalogError) || !selection}>{busy ? '正在创建…' : '创建 BOT'}</button>}
          <button type="button" className="ghost-action" disabled={busy} onClick={close}>{result ? '关闭' : '取消'}</button>
        </footer>
      </form>
    </div>
  </div>, document.body)
}
