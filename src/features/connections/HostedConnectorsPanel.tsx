import { ChevronDown, ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { hostedService, organizationLocks, safeAuthorizationUrl, type HostedAccount, type HostedCatalogEntry, type HostedConnector, type HostedOperation, type HostedPolicy } from './hosted-service'
import type { NativeRpcRequest } from './types'
export type HostedConnectorsPanelProps = { profile: string; request: NativeRpcRequest; mode?: 'connected' | 'catalog'; onDirtyChange?: (dirty: boolean) => void; onCountChange?: (count: number) => void }
const stateText: Record<string, string> = { active: '已连接', connected: '已连接', pending: '等待授权', initiated: '等待授权', failed: '连接失败', expired: '授权已过期', revoked: '授权已撤销', inactive: '未启用', skipped: '已跳过', not_connected: '未连接' }
export function HostedConnectorsPanel({ profile, request, mode = 'connected', onDirtyChange, onCountChange }: HostedConnectorsPanelProps) {
  const api = useMemo(() => hostedService(request, profile), [request, profile])
  const [rows, setRows] = useState<HostedConnector[]>([]), [catalog, setCatalog] = useState<HostedCatalogEntry[]>([]), [accounts, setAccounts] = useState<HostedAccount[]>([]), [policy, setPolicy] = useState<HostedPolicy | null>(null)
  const [loading, setLoading] = useState(true), [available, setAvailable] = useState<boolean | null>(null), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [query, setQuery] = useState(''), [limit, setLimit] = useState(12)
  const [operation, setOperation] = useState<HostedOperation | null>(null), [confirm, setConfirm] = useState<HostedAccount | null>(null), [rename, setRename] = useState<HostedAccount | null>(null), [alias, setAlias] = useState('')
  const [expanded, setExpanded] = useState('')
  const mounted = useRef(true), lock = useRef(false), seq = useRef(0), dirtyCallback = useRef(onDirtyChange), countCallback = useRef(onCountChange)
  dirtyCallback.current = onDirtyChange; countCallback.current = onCountChange
  useEffect(() => { if (!loading) countCallback.current?.(available === false ? 0 : catalog.length) }, [loading, available, catalog.length])
  useEffect(() => { dirtyCallback.current?.(Boolean(rename && alias !== (rename.alias ?? ''))) }, [rename, alias])
  // Switching the page tab changes only this projection. In-flight authorization,
  // account edits and their dirty guard remain owned by this single mounted component.
  useEffect(() => { setQuery(''); setLimit(12); setExpanded('') }, [mode])
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; seq.current++; dirtyCallback.current?.(false) } }, [])
  const refresh = async () => {
    const turn = ++seq.current; setLoading(true); setError('')
    try {
      // The directory is a separate native read, including a public catalog for identities
      // that have not connected an account yet. A failed inventory must not erase it.
      const listing = api.list().then(result => {
        if (typeof result.available !== 'boolean' || !Array.isArray(result.connectors)) throw new Error('Hermes 返回的连接状态无效，请刷新。')
        return result
      })
      const results = await Promise.allSettled([
        listing,
        api.catalog().then(result => { if (!Array.isArray(result.connectors)) throw new Error('Hermes 返回的应用目录无效，请刷新。'); return result }),
        api.accounts().then(result => { if (!Array.isArray(result.accounts)) throw new Error('Hermes 返回的授权账号无效，请刷新。'); return result }),
        // Like Desktop, do not ask for account policy before an identity has listed apps.
        listing.then(result => result.available && result.connectors.length > 0 ? api.policy() : null)
      ])
      if (!mounted.current || turn !== seq.current) return
      const [inventory, directory, linked, rules] = results
      if (inventory.status === 'fulfilled' && !inventory.value.available) {
        setAvailable(false); setRows([]); setCatalog([]); setAccounts([]); setPolicy(null)
        return
      }
      setAvailable(inventory.status === 'fulfilled' ? true : null)
      setRows(inventory.status === 'fulfilled' ? inventory.value.connectors : [])
      setCatalog(directory.status === 'fulfilled' ? directory.value.connectors : [])
      setAccounts(linked.status === 'fulfilled' ? linked.value.accounts : [])
      setPolicy(rules.status === 'fulfilled' ? rules.value : null)
      const errors = results.flatMap(result => result.status === 'rejected' ? [result.reason instanceof Error ? result.reason.message : '部分连接数据未能读取，请刷新。'] : [])
      setError([...new Set(errors)].join(' '))
    } catch (e) { if (mounted.current && turn === seq.current) setError(e instanceof Error ? e.message : '应用连接读取失败，请重试。') }
    finally { if (mounted.current && turn === seq.current) setLoading(false) }
  }
  useEffect(() => { void refresh() }, [api])
  const act = async (work: () => Promise<unknown>, success = '') => { if (lock.current) return; lock.current = true; setBusy(true); setError(''); setNotice(''); try { await work(); if (!mounted.current) return; setNotice(success); await refresh() } catch (e) { if (mounted.current) setError(e instanceof Error ? e.message : '操作未完成，请重试。') } finally { lock.current = false; if (mounted.current) setBusy(false) } }
  const start = (slug: string, account?: HostedAccount) => void act(async () => { const result = await api.connect(slug, Boolean(account), account); if (mounted.current) setOperation(result) }, '授权已开始，请按下方原生链接完成。')
  useEffect(() => {
    if (!operation || operation.settled) return
    let stopped = false, timer: ReturnType<typeof setTimeout>
    const poll = async () => { try { const result = await api.status(operation.op_id); if (stopped || !mounted.current) return; setOperation(current => current?.op_id === result.op_id && result.seq >= current.seq ? { ...result, targets: result.targets.map(target => ({ ...target, connect_url: target.connect_url ?? current.targets.find(old => old.name === target.name)?.connect_url })) } : current); if (result.settled) { setNotice('授权流程已结束，连接状态以 Hermes 返回为准。'); void refresh() } else timer = setTimeout(() => void poll(), 1800) } catch (e) { if (!stopped && mounted.current) { setError(e instanceof Error ? e.message : '授权状态读取失败。'); timer = setTimeout(() => void poll(), 4000) } } }
    void poll(); return () => { stopped = true; clearTimeout(timer) }
  }, [api, operation?.op_id, operation?.settled])
  const slugs = [...new Set([...rows.map(row => row.connector), ...catalog.map(entry => entry.slug), ...accounts.map(account => account.connector)])]
  const matches = slugs.map(slug => ({ slug, row: rows.find(row => row.connector === slug), entry: catalog.find(entry => entry.slug === slug), accounts: accounts.filter(account => account.connector === slug) }))
    .filter(item => mode === 'catalog' ? Boolean(item.entry) : item.row?.connected === true || item.accounts.some(account => !account.disabled))
    .filter(item => `${item.entry?.name ?? item.slug} ${item.entry?.description ?? ''}`.toLowerCase().includes(query.trim().toLowerCase())).sort((a, b) => Number(Boolean(b.row?.connected)) - Number(Boolean(a.row?.connected)))
  const writesUnavailable = loading || available !== true
  return <section className="bot-management-panel" aria-label="官方应用连接"><div className="management-heading"><div><h2>{mode === 'catalog' ? '官方应用目录' : '已授权应用账号'}</h2><p>使用当前 BOT 对应的 Hermes 账号授权。相同账号下的 BOT 可能共享连接，断开账号会影响它们的访问。</p></div><button type="button" className="ghost-action" disabled={loading || busy} onClick={() => void refresh()}>刷新应用连接</button></div>
    {loading && <p role="status">正在读取官方连接目录…</p>}{error && <p role="alert" className="management-error">{error}</p>}{notice && <p role="status" className="management-success">{notice}</p>}
    {!loading && available === false && <p>当前 Hermes 未启用账号托管的应用连接。仍可在“已安装”中添加自定义 MCP 或插件连接。</p>}
    {operation && <div className="management-confirm"><h3>连接授权</h3>{operation.targets.map(target => { const url = safeAuthorizationUrl(target.connect_url); return <p key={target.name}>{target.name} · {stateText[target.state] ?? target.state} {url && !operation.settled && <a href={url} target="_blank" rel="noopener noreferrer">打开 {target.name} 授权页面</a>}</p> })}{!operation.settled && <div className="management-actions"><button type="button" disabled={busy} onClick={() => void act(async () => { await api.wake(operation.op_id); const value = await api.status(operation.op_id); if (mounted.current) setOperation(value) }, '已向 Hermes 重新查询授权状态。')}>我已完成授权</button><button type="button" disabled={busy} onClick={() => void act(async () => { await api.stopWaiting(operation.op_id); if (mounted.current) setOperation(null) }, '已停止等待。已有授权账号不会在这里自动删除。')}>停止等待</button></div>}</div>}
    {available !== false && (available === true || matches.length > 0) && <><label className="plugin-search"><input type="search" aria-label="搜索应用连接" value={query} onChange={e => { setQuery(e.target.value); setLimit(12) }} placeholder="搜索应用连接" /></label><div className="plugin-list">{matches.slice(0, limit).map(({ slug, row, entry, accounts: linked }) => {
      const name = entry?.name ?? slug
      const connected = Boolean(row?.connected || linked.some(account => !account.disabled && ['active', 'connected'].includes(account.status)))
      const state = available === null ? { tone: 'off', text: '连接状态未能读取' } : organizationLocks(policy, slug) ? { tone: 'bad', text: '组织限制' } : row?.enabled === false ? { tone: 'off', text: '已停用' } : connected ? { tone: 'ok', text: '已连接' } : linked.some(account => !account.disabled) ? { tone: 'bad', text: '待恢复授权' } : { tone: 'off', text: '未连接' }
      const isOpen = mode === 'connected' && (expanded === slug || rename?.connector === slug || confirm?.connector === slug)
      const summary = <><span className="plugin-icon" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span><span className="plugin-row-copy"><strong>{name}</strong><small>{entry?.description}</small></span><span className="plugin-status" data-tone={state.tone}>{state.text}</span></>
      return <article className="plugin-entry" key={slug}><div className="plugin-row">
        {mode === 'connected' ? <button type="button" className="plugin-row-main" aria-expanded={isOpen} aria-label={`管理 ${name}`} onClick={() => setExpanded(current => current === slug ? '' : slug)}>{summary}{isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button> : <><div className="plugin-row-main">{summary}</div><button type="button" className="ghost-action" disabled={writesUnavailable || busy || Boolean(operation && !operation.settled) || organizationLocks(policy, slug)} onClick={() => start(slug)}>连接账号</button></>}
      </div>
      {isOpen && <div className="plugin-expanded"><div className="management-actions"><button type="button" className="ghost-action" disabled={writesUnavailable || busy || !policy?.layers.some(layer => layer.kind === 'member') || organizationLocks(policy, slug)} onClick={() => void act(async () => { const fresh = await api.policy(); const revision = fresh.layers.find(layer => layer.kind === 'member')?.revision; if (!revision) throw new Error('当前账号的连接权限为只读。'); await api.setEnabled(slug, row?.enabled === false, revision) }, '应用启用状态已保存。')}>{row?.enabled === false ? '启用应用' : '停用应用'}</button></div>
      {linked.map(account => <div className="management-card" key={account.connection_id}><strong>{account.alias || account.label || account.connection_id}</strong><p>{stateText[account.status] ?? account.status}{account.disabled ? ' · 已被重新授权替代' : ''}</p><div className="management-actions">{!account.disabled && <button type="button" className="ghost-action" disabled={writesUnavailable || busy || Boolean(operation && !operation.settled)} onClick={() => start(slug, account)}>重新授权</button>}<button type="button" className="ghost-action" disabled={writesUnavailable || busy || Boolean(rename)} onClick={() => { setRename(account); setAlias(account.alias ?? '') }}>修改账号别名</button><button type="button" className="ghost-action" disabled={writesUnavailable || busy || Boolean(rename)} onClick={() => setConfirm(account)}>断开账号</button></div>
        {rename?.connection_id === account.connection_id && <form className="management-form" onSubmit={e => { e.preventDefault(); if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(alias)) { setError('别名需为 1–32 位小写字母、数字或短横线，且首位为字母或数字。'); return } void act(async () => { await api.rename(account.connection_id, alias); if (mounted.current) setRename(null) }, '账号别名已更新。') }}><label>账号别名<input value={alias} onChange={e => setAlias(e.target.value)} disabled={busy} required /></label><div className="management-actions"><button type="submit" disabled={writesUnavailable || busy}>保存别名</button><button type="button" disabled={busy} onClick={() => { setRename(null); setAlias('') }}>取消别名编辑</button></div></form>}
        {confirm?.connection_id === account.connection_id && <div role="alertdialog" aria-label="确认断开应用账号" className="management-confirm"><p>确定断开 {account.alias || account.label || slug}？共享此 Hermes 账号的 BOT 将无法继续使用这个连接。</p><button type="button" disabled={writesUnavailable || busy} onClick={() => void act(async () => { await api.remove(account.connection_id); if (mounted.current) setConfirm(null) }, '账号已断开。')}>确认断开账号</button><button type="button" disabled={busy} onClick={() => setConfirm(null)}>保留账号</button></div>}
      </div>)}
      </div>}
    </article> })}</div>{!loading && !error && !matches.length && <p>{mode === 'connected' ? query.trim() ? '没有符合条件的已连接应用。' : '尚未连接官方应用，可在“发现”中选择并授权。' : query.trim() ? '没有符合条件的官方应用连接。' : 'Hermes 当前没有返回可授权的官方应用目录。'}</p>}{matches.length > limit && <button type="button" className="ghost-action" onClick={() => setLimit(count => count + 12)}>显示更多连接（还剩 {matches.length - limit} 个）</button>}</>}
  </section>
}
