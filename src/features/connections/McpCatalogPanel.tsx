import { ArrowLeft, Check, ChevronRight, Search } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { mcpCatalogService } from './catalog-service'
import type { McpCatalogEntry, McpCatalogResponse } from './types'
import './mcp-catalog.css'

export type McpCatalogPanelProps = {
  profile: string
  profileName?: string
  refreshVersion?: number
  disabled?: boolean
  onDirtyChange?: (dirty: boolean) => void
  onInstalled?: (entry: McpCatalogEntry) => void | Promise<void>
  onManage?: (name: string) => void
  onCountChange?: (count: number) => void
  onDetailChange?: (open: boolean) => void
}
const PAGE_SIZE = 12
const filters = [{ id: 'all', label: '全部' }, { id: 'available', label: '未安装' }, { id: 'installed', label: '已安装' }] as const
const errorMessage = (error: unknown) => error instanceof Error ? error.message : '操作未完成，请刷新后重试。'
const oauthEntry = (entry: McpCatalogEntry) => entry.auth_type.toLowerCase().includes('oauth')
function authDescription(entry: McpCatalogEntry) {
  if (oauthEntry(entry)) return 'OAuth 授权'
  if (entry.auth_type === 'none') return '无需认证'
  if (entry.required_env.length) return '配置凭据'
  return entry.auth_type || '按原生配置认证'
}
function safeLink(value?: string | null) {
  try { const url = new URL(value ?? ''); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : undefined } catch { return undefined }
}
function InstallationDetails({ entry }: { entry: McpCatalogEntry }) {
  const serviceUrl = safeLink(entry.url), installUrl = safeLink(entry.install_url)
  return <details className="mcp-catalog-install-details"><summary>查看原生安装内容</summary>
    <pre>{JSON.stringify({ transport: entry.transport, command: entry.command, args: entry.args, url: entry.url, install_url: entry.install_url, install_ref: entry.install_ref, bootstrap: entry.bootstrap }, null, 2)}</pre>
    {serviceUrl && <a href={serviceUrl} target="_blank" rel="noopener noreferrer">服务器地址</a>}{installUrl && <a href={installUrl} target="_blank" rel="noopener noreferrer">安装来源</a>}
    {entry.post_install && <p className="plugin-muted">{entry.post_install}</p>}
  </details>
}

function CatalogSession({ profile, profileName, refreshVersion = 0, disabled = false, onDirtyChange, onInstalled, onManage, onCountChange, onDetailChange }: McpCatalogPanelProps) {
  const [catalog, setCatalog] = useState<McpCatalogResponse | null>(null)
  const [loading, setLoading] = useState(true), [loadError, setLoadError] = useState(''), [reload, setReload] = useState(0)
  const [query, setQuery] = useState(''), [limit, setLimit] = useState(PAGE_SIZE)
  const [filter, setFilter] = useState<(typeof filters)[number]['id']>('all')
  const [selected, setSelected] = useState<McpCatalogEntry | null>(null), [values, setValues] = useState<Record<string, string>>({})
  const [installing, setInstalling] = useState(false), [background, setBackground] = useState(false), [installError, setInstallError] = useState('')
  const [success, setSuccess] = useState<McpCatalogEntry | null>(null)
  const [uncertainNames, setUncertainNames] = useState<Set<string>>(() => new Set())
  const mounted = useRef(true), installController = useRef<AbortController | null>(null), lock = useRef(false)
  const detail = useRef<HTMLElement>(null), id = useId()
  const countCallback = useRef(onCountChange); countCallback.current = onCountChange
  const detailCallback = useRef(onDetailChange); detailCallback.current = onDetailChange
  const dirtyCallback = useRef(onDirtyChange); dirtyCallback.current = onDirtyChange
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; installController.current?.abort(); dirtyCallback.current?.(false) } }, [])
  // Browsing an entry is not a draft; typed configuration and a running install are.
  const typed = Object.values(values).some(value => value.trim())
  useEffect(() => { dirtyCallback.current?.(typed || installing) }, [typed, installing])
  useEffect(() => { detailCallback.current?.(Boolean(selected)) }, [Boolean(selected)])
  useEffect(() => { if (catalog) countCallback.current?.(catalog.entries.length) }, [catalog])
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setLoadError('')
    void mcpCatalogService.list(profile, controller.signal).then(response => {
      if (!controller.signal.aborted) {
        setCatalog(response)
        setSuccess(previous => previous && !response.entries.some(entry => entry.name === previous.name && entry.installed) ? null : previous)
      }
    }).catch(error => { if (!controller.signal.aborted) setLoadError(errorMessage(error)) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [profile, refreshVersion, reload])
  useEffect(() => {
    if (selected) { detail.current?.scrollIntoView?.({ block: 'nearest' }); (detail.current?.querySelector<HTMLInputElement>('input') ?? detail.current)?.focus() }
  }, [selected?.name])
  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase()
    return (catalog?.entries ?? []).filter(entry => filter === 'all' || entry.installed === (filter === 'installed')).filter(entry => !term || `${entry.name} ${entry.description} ${entry.connector_slug ?? ''}`.toLocaleLowerCase().includes(term))
  }, [catalog, query, filter])
  const uncertain = Boolean(selected && uncertainNames.has(selected.name))
  const current = selected ? catalog?.entries.find(entry => entry.name === selected.name) : undefined
  const refresh = () => setReload(value => value + 1)
  const clear = () => { if (lock.current) return; setSelected(null); setValues({}); setInstallError(''); setBackground(false) }
  const choose = (entry: McpCatalogEntry) => {
    if (lock.current) return
    setSelected(entry); setValues({}); setInstallError(''); setSuccess(null); setBackground(false)
  }
  const manage = (name: string) => { clear(); onManage?.(name) }
  const submit = async () => {
    if (!selected || uncertain || !current || current.installed || disabled || lock.current || loading || loadError) return
    if (selected.required_env.some(field => field.required && !values[field.name]?.trim())) { setInstallError('请填写所有必填配置。'); return }
    const entry = selected, env = { ...values }, controller = new AbortController()
    lock.current = true; installController.current = controller
    setInstalling(true); setInstallError(''); setSuccess(null); setBackground(false)
    try {
      await mcpCatalogService.install(profile, entry, env, controller.signal, () => { if (mounted.current && !controller.signal.aborted) setBackground(true) })
      if (!mounted.current || controller.signal.aborted) return
      setSelected(null); setValues({}); setSuccess(entry); refresh()
      try { await onInstalled?.(entry) } catch { if (mounted.current) setInstallError('MCP 已安装，但“已安装”列表暂未刷新。请到该页点击“刷新”核对。') }
    } catch (error) {
      if (mounted.current && !controller.signal.aborted) {
        if (error && typeof error === 'object' && 'name' in error && error.name === 'AbortError') return
        if (error && typeof error === 'object' && 'uncertain' in error && error.uncertain === true) setUncertainNames(previous => new Set([...previous, entry.name]))
        setInstallError(errorMessage(error)); refresh() // A native failure can still have written partial configuration.
      }
    } finally {
      lock.current = false
      if (mounted.current && !controller.signal.aborted) { setInstalling(false); setBackground(false) }
      if (installController.current === controller) installController.current = null
    }
  }
  const back = () => { if (!typed || window.confirm('已填写的配置尚未提交，确定放弃吗？')) clear() }
  const refreshButton = <button type="button" className="ghost-action" onClick={refresh} disabled={loading || installing}>刷新目录</button>
  const feedback = <>
    {loading && <p role="status" className="plugin-muted">正在读取 MCP 目录…</p>}
    {loadError && <div role="alert" className="management-error">{loadError}<button type="button" className="ghost-action" onClick={refresh} disabled={loading || installing}>重试目录</button></div>}
    {installError && <div role="alert" className="management-error">{installError}</div>}
  </>
  if (selected) {
    const installed = Boolean(current?.installed)
    return <section ref={detail} tabIndex={-1} className="bot-management-panel plugin-detail" aria-label={`MCP 目录条目 ${selected.name}`}>
      <button type="button" className="plugin-back" disabled={installing} onClick={back}><ArrowLeft size={14} />发现</button>
      <header className="plugin-detail-head"><span className="plugin-icon" aria-hidden="true">{selected.name.slice(0, 1).toUpperCase()}</span><div><h2>{selected.name}</h2><span className="plugin-status" data-tone={installed ? 'ok' : 'off'}>{installed ? '已安装' : '未安装'}</span></div>{installed && onManage ? <button type="button" className="primary-action" disabled={installing || disabled} onClick={() => manage(selected.name)}>管理配置</button> : refreshButton}</header>
      <p className="plugin-description">{selected.description}</p>
      {feedback}
      <dl className="plugin-facts"><dt>认证</dt><dd>{authDescription(selected)}</dd><dt>连接方式</dt><dd>{selected.transport}</dd><dt>安装方式</dt><dd>{selected.needs_install ? '在 Hermes 运行机器上安装依赖，可能需要几分钟' : '由 Hermes 保存原生配置'}</dd><dt>来源</dt><dd>{selected.source}</dd></dl>
      <InstallationDetails entry={selected} />
      {!installed && <form className="management-form mcp-catalog-form" aria-label={`添加目录 MCP ${selected.name}`} onSubmit={event => { event.preventDefault(); void submit() }}>
        <h3>安装到 {profileName ?? profile}</h3>
        {oauthEntry(selected) && <p className="plugin-muted">安装完成后，还需要进行 OAuth 授权。</p>}
        {selected.required_env.map((field, index) => <label key={field.name} htmlFor={`${id}-env-${index}`}><span>{field.prompt || field.name}</span><small id={`${id}-help-${index}`}>{field.name} · {field.required ? '必填' : '可选'}；内容仅提交给 Hermes。</small><input id={`${id}-env-${index}`} aria-label={field.prompt || field.name} aria-describedby={`${id}-help-${index}`} type="password" autoComplete="new-password" spellCheck={false} value={values[field.name] ?? ''} required={field.required} disabled={installing || disabled} onChange={event => setValues(previous => ({ ...previous, [field.name]: event.target.value }))} /></label>)}
        {background && <p className="plugin-muted" role="status">Hermes 正在后台安装，完成后会刷新配置。离开页面只停止等待，不会取消原生安装。</p>}
        {uncertain && <p className="plugin-muted" role="status">安装结果尚未确认，已暂停重复添加。请刷新目录，或到“已安装”中核对。刷新目录不会重新提交安装。</p>}
        {!loading && !current && !loadError && <p className="plugin-muted">此条目已不在当前目录中，请返回后刷新目录。</p>}
        <div className="management-actions"><button type="submit" className="primary-action" disabled={installing || uncertain || disabled || loading || Boolean(loadError) || !current}>{installing ? '正在安装…' : uncertain ? '等待确认安装结果' : '安装到 BOT'}</button></div>
      </form>}
      {selected.post_install && installed && <p className="plugin-muted">{selected.post_install}</p>}
    </section>
  }
  return <section className="bot-management-panel mcp-catalog-panel" aria-label={`${profileName ?? profile} 的可添加 MCP`}>
    <div className="plugin-toolbar">
      <label className="plugin-search"><Search size={15} /><input aria-label="搜索 MCP 目录" type="search" placeholder="搜索名称或描述" value={query} onChange={event => { setQuery(event.target.value); setLimit(PAGE_SIZE) }} /></label>
      <div className="plugin-filters" role="group" aria-label="按安装状态筛选">{filters.map(item => <button type="button" key={item.id} aria-pressed={filter === item.id} onClick={() => { setFilter(item.id); setLimit(PAGE_SIZE) }}>{item.label}</button>)}</div>
      {refreshButton}
    </div>
    {feedback}
    {Boolean(catalog?.diagnostics.length) && <div className="mcp-catalog-diagnostics" role="status"><span>有 {catalog!.diagnostics.length} 个目录条目未能读取。</span><button type="button" className="ghost-action" onClick={refresh} disabled={loading || installing}>重试目录条目</button></div>}
    {success && <div className="management-success mcp-catalog-success" role="status"><span>{success.name} 已安装。</span><span>{oauthEntry(success) ? '还需完成 OAuth 授权，然后测试连接。' : '可在“已安装”中测试连接。'}</span>{onManage && <button type="button" className="ghost-action" onClick={() => onManage(success.name)}>{oauthEntry(success) ? '前往授权' : '管理配置'}</button>}</div>}
    {filtered.length > 0 && <div className="plugin-list">{filtered.slice(0, limit).map(entry => <article className="plugin-row" key={entry.name}>
      <button type="button" className="plugin-row-main" aria-label={`查看 ${entry.name}`} onClick={() => choose(entry)}><span className="plugin-icon" aria-hidden="true">{entry.name.slice(0, 1).toUpperCase()}</span><span className="plugin-row-copy"><strong>{entry.name}</strong><small>{entry.description}</small></span><span className="plugin-tag">{authDescription(entry)}</span>{entry.installed ? <span className="plugin-status" data-tone="ok"><Check size={13} />{entry.enabled ? '已安装' : '已停用'}</span> : uncertainNames.has(entry.name) ? <span className="plugin-status" data-tone="bad">结果待确认</span> : null}<ChevronRight size={15} /></button>
    </article>)}</div>}
    {!loading && !loadError && catalog && !filtered.length && <p className="plugin-muted">{query.trim() || filter !== 'all' ? '没有匹配的 MCP，请调整搜索或筛选。' : 'Hermes 当前没有返回可添加的 MCP 目录。'}</p>}
    {filtered.length > limit && <div className="mcp-catalog-more"><button type="button" className="ghost-action" onClick={() => setLimit(value => value + PAGE_SIZE)}>查看更多（还有 {filtered.length - limit} 个）</button></div>}
  </section>
}

/** Switching profile unmounts all credential inputs and aborts outstanding reads/polling. */
export function McpCatalogPanel(props: McpCatalogPanelProps) { return <CatalogSession key={props.profile} {...props} /> }
