import { Select } from '../../components/ui/Select'
import { ArrowLeft, ChevronRight, Search } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { mcpService, parseEnvironment } from './mcp-service'
import { canAuthenticate, statusOf, validateRestOAuthUrl } from './mcp-status'
import type { McpConfig, McpCreate, McpOAuthPoll, McpOAuthStart, McpProbe, McpRuntimeRow, McpServer, McpServersStatusResult, NativeRpcRequest } from './types'
import '../bot-automation/automation.css'
import { HostedConnectorsPanel } from './HostedConnectorsPanel'
export type McpPanelProps = { profile: string; profileName?: string; request?: NativeRpcRequest; onDirtyChange?: (dirty: boolean) => void; activeTab?: 'connected' | 'catalog'; onTabChange?: (tab: 'connected' | 'catalog') => void; focusTarget?: { name: string; revision: number } }
type Draft = { name: string; transport: 'http' | 'stdio'; url: string; command: string; args: string; env: string; clearEnv: boolean; clearArgs: boolean; auth: 'none' | 'header' | 'oauth'; token: string }
type OAuthFlowState = { mode: 'rest' | 'rpc'; name: string; id: string; url: string }
const blank = (): Draft => ({ name: '', transport: 'http', url: '', command: '', args: '', env: '', clearEnv: false, clearArgs: false, auth: 'none', token: '' })
const message = (e: unknown) => e instanceof Error ? e.message : '操作未完成，请重试。'
type McpSessionProps = McpPanelProps & { refreshVersion?: number; createNonce?: number; onConfigurationChange?: () => void; onBusyChange?: (busy: boolean) => void; externalDisabled?: boolean; focusTarget?: { name: string; revision: number }; onCountChange?: (count: number) => void; onDetailChange?: (open: boolean) => void }
const transportText = (server: McpServer) => server.url ? '远程 URL' : server.command ? '本机命令' : server.transport
const authText = (server: McpServer) => server.auth === 'oauth' ? 'OAuth' : server.auth === 'header' ? '密钥认证' : '无认证 / 环境变量'
const addressText = (server: McpServer) => server.url ? safeServerAddress(server.url) : server.command ? '已配置本机启动命令' : server.transport
function McpSession({ profile, profileName, request, onDirtyChange, refreshVersion = 0, createNonce = 0, onConfigurationChange, onBusyChange, externalDisabled = false, focusTarget, onCountChange, onDetailChange }: McpSessionProps) {
  const [servers, setServers] = useState<McpServer[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState('')
  const [editor, setEditor] = useState<{ name: string; baseline: McpConfig } | 'new' | null>(null), [draft, setDraft] = useState<Draft>(blank)
  const [confirm, setConfirm] = useState<McpServer | null>(null), [probes, setProbes] = useState<Record<string, McpProbe>>({}), [runtimeRows, setRuntimeRows] = useState<Record<string, McpRuntimeRow>>({})
  const [selected, setSelected] = useState<string | null>(null), [query, setQuery] = useState('')
  const [keyServer, setKeyServer] = useState(''), [secret, setSecret] = useState(''), [envKey, setEnvKey] = useState('')
  const [oauth, setOauth] = useState<OAuthFlowState | null>(null)
  const dirtyCallback = useRef(onDirtyChange); dirtyCallback.current = onDirtyChange
  const changedCallback = useRef(onConfigurationChange); changedCallback.current = onConfigurationChange
  const busyCallback = useRef(onBusyChange); busyCallback.current = onBusyChange
  const countCallback = useRef(onCountChange); countCallback.current = onCountChange
  const detailCallback = useRef(onDetailChange); detailCallback.current = onDetailChange
  const detail = useRef<HTMLElement>(null)
  const focusedRevision = useRef<number | undefined>(undefined), createHandled = useRef(createNonce)
  useEffect(() => {
    if (createNonce > createHandled.current && !externalDisabled && !lock.current) {
      createHandled.current = createNonce; setSelected(null); setKeyServer(''); setConfirm(null); setDraft(blank()); setEditor('new')
    }
  }, [createNonce, externalDisabled])
  useEffect(() => { busyCallback.current?.(Boolean(busy)); return () => busyCallback.current?.(false) }, [busy])
  useEffect(() => {
    if (!focusTarget || loading || focusedRevision.current === focusTarget.revision) return
    if (servers.some(server => server.name === focusTarget.name)) setSelected(focusTarget.name)
  }, [focusTarget, loading, servers])
  const current = servers.find(server => server.name === selected)
  useEffect(() => {
    if (!focusTarget || focusedRevision.current === focusTarget.revision || current?.name !== focusTarget.name) return
    focusedRevision.current = focusTarget.revision; detail.current?.scrollIntoView?.({ block: 'nearest' }); detail.current?.focus()
  }, [focusTarget, current?.name])
  useEffect(() => { detailCallback.current?.(Boolean(current)) }, [Boolean(current)])
  useEffect(() => { if (!loading && !error) countCallback.current?.(servers.length) }, [servers, loading, error])
  useEffect(() => { if (!loading && !error && keyServer && !servers.some(server => server.name === keyServer)) { setKeyServer(''); setSecret(''); setEnvKey('') } }, [servers, loading, error, keyServer])
  useEffect(() => { dirtyCallback.current?.(Boolean(editor || keyServer)) }, [editor, keyServer])
  useEffect(() => () => dirtyCallback.current?.(false), [])
  const mounted = useRef(true), lock = useRef(false), generation = useRef(0), oauthRef = useRef<OAuthFlowState | null>(null)
  const cancelFlowSilent = (flow: OAuthFlowState) => {
    if (flow.mode === 'rest') void mcpService.cancelOAuth(profile, flow.id).catch(() => undefined)
    else if (request) void request('mcp.servers.oauth.cancel', { profile, name: flow.name, session_id: flow.id }).catch(() => undefined)
  }
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; generation.current++; const flow = oauthRef.current; if (flow) cancelFlowSilent(flow) } }, [])
  const refresh = async (notify = false) => {
    const seq = ++generation.current
    setLoading(true)
    try {
      const [rows, statusResult] = await Promise.all([
        mcpService.list(profile),
        request ? request<McpServersStatusResult>('mcp.servers.status', { profile }).catch(() => null) : Promise.resolve(null),
      ])
      if (mounted.current && seq === generation.current) {
        setServers(rows)
        if (statusResult && Array.isArray(statusResult.servers)) {
          setRuntimeRows(Object.fromEntries(statusResult.servers.map(row => [row.name, row])))
        }
        setError('')
      }
    } catch (e) { if (mounted.current && seq === generation.current) setError(message(e)) }
    finally { if (mounted.current && seq === generation.current) { setLoading(false); if (notify) changedCallback.current?.() } }
  }
  useEffect(() => { void refresh() }, [profile, refreshVersion])
  const act = async (key: string, task: () => Promise<unknown>, success: string, close = false) => { if (lock.current || externalDisabled) return; lock.current = true; setBusy(key); setError(''); setNotice(''); try { await task(); if (!mounted.current) return; if (close) { setEditor(null); setDraft(blank()); setConfirm(null); setKeyServer(''); setSecret(''); setEnvKey('') } setNotice(success); await refresh(true) } catch (e) { if (mounted.current) setError(message(e)) } finally { lock.current = false; if (mounted.current) setBusy('') } }
  const forget = (name: string) => setProbes(previous => { const next = { ...previous }; delete next[name]; return next })
  const probeOne = async (name: string) => { const result = await mcpService.test(profile, name); if (mounted.current) setProbes(previous => ({ ...previous, [name]: result })) }
  const testAll = () => void act('test-all', async () => {
    for (const server of servers.filter(item => item.enabled)) {
      if (!mounted.current) return
      try { await probeOne(server.name) } catch { if (mounted.current) setProbes(previous => ({ ...previous, [server.name]: { ok: false, tools: [] } })) }
    }
  }, '检查完成，结果见各条目状态。')
  const toggle = (server: McpServer) => void act(`toggle:${server.name}`, async () => { await mcpService.enabled(profile, server.name, !server.enabled); forget(server.name) }, '启用状态已保存，新会话会读取新配置。')
  const open = (name: string | null) => { setSelected(name); setConfirm(null); setError(''); setNotice('') }
  const edit = (server: McpServer) => void act(`edit:${server.name}`, async () => { const baseline = await mcpService.readEntry(profile, server.name); if (!mounted.current) return; setDraft({ ...blank(), name: server.name, transport: baseline.url ? 'http' : 'stdio', url: '', command: '', args: '', auth: baseline.auth === 'oauth' ? 'oauth' : baseline.headers ? 'header' : 'none' }); setEditor({ name: server.name, baseline }) }, '')
  const set = (key: keyof Draft, value: string | boolean) => setDraft(d => ({ ...d, [key]: value }))
  const save = () => {
    try {
      const name = draft.name.trim(); if (!name) throw new Error('请填写 MCP 名称。')
      const original = editor && editor !== 'new' ? editor.baseline : undefined
      const urlInput = draft.url.trim() || (original?.url ? String(original.url) : '')
      const commandInput = draft.command.trim() || (original?.command ? String(original.command) : '')
      if (draft.transport === 'http') { const url = new URL(urlInput); if (!['http:', 'https:'].includes(url.protocol)) throw new Error('MCP 地址必须使用 HTTP 或 HTTPS。') }
      else if (!commandInput) throw new Error('请填写启动命令。')
      const env = parseEnvironment(draft.env), args = draft.args.split('\n').filter(line => line.trim())
      if (editor === 'new') {
        if (draft.transport === 'http' && draft.auth === 'header' && !draft.token.trim()) throw new Error('请填写 Bearer Token。')
        const input: McpCreate = draft.transport === 'http' ? { name, url: draft.url.trim(), auth: draft.auth, ...(draft.auth === 'header' ? { bearer_token: draft.token } : {}) } : { name, command: draft.command.trim(), args, env }
        void act('save', () => mcpService.create(profile, input), 'MCP 已添加。配置会用于后续会话；可测试连接。', true)
      } else if (editor) {
        const next = { ...editor.baseline }
        // Hidden credentials and unedited advanced fields retain their original values.
        if (draft.transport === 'http') { next.url = urlInput; delete next.command; delete next.args; delete next.env }
        else { next.command = commandInput; if (draft.args.trim() || draft.clearArgs) next.args = args; delete next.url; delete next.headers; delete next.auth; if (draft.clearEnv) delete next.env; if (draft.env.trim()) next.env = env }
        void act('save', async () => { await mcpService.updateEntry(profile, editor.name, editor.baseline, next); forget(editor.name) }, 'MCP 配置已更新，新会话会读取新配置。', true)
      }
    } catch (e) { setError(e instanceof TypeError ? '请填写有效的 MCP 地址。' : message(e)) }
  }
  const startOAuth = (name: string) => {
    void act(`oauth:${name}`, async () => {
      // Aligned with official Desktop: prefer REST flow (works in browser + local without native callback bridge),
      // and fall back to WS RPC only if the REST endpoint is missing on older backends.
      try {
        const flow = await mcpService.startOAuth(profile, name)
        if (!mounted.current) { if (flow.flow_id) void mcpService.cancelOAuth(profile, flow.flow_id).catch(() => undefined); return }
        if (flow.status === 'approved') { forget(name); return }
        if (flow.status === 'error') throw new Error(flow.error || 'OAuth 授权启动失败，请重试。')
        const url = validateRestOAuthUrl(flow.authorization_url)
        if (!flow.flow_id) throw new Error('Hermes 没有返回有效的授权会话。')
        const active: OAuthFlowState = { mode: 'rest', name, id: flow.flow_id, url }
        oauthRef.current = active
        setOauth(active)
        return
      } catch (err) {
        const httpStatus = (err as { status?: number })?.status
        if (!request || (httpStatus !== 404 && httpStatus !== 405)) {
          throw err instanceof Error ? err : new Error('无法开始授权，请检查 Hermes 连接后重试。')
        }
      }
      let result: McpOAuthStart
      try { result = await request<McpOAuthStart>('mcp.servers.oauth.start', { profile, name }) } catch { throw new Error('无法开始授权，请检查 Hermes 连接后重试。') }
      if (!mounted.current) { if (result.session_id) void request('mcp.servers.oauth.cancel', { profile, name, session_id: result.session_id }).catch(() => undefined); return }
      let url: string
      try {
        if (!result.ok || !result.session_id) throw new Error()
        url = validateRestOAuthUrl(result.auth_url)
      } catch {
        if (result.session_id) void request('mcp.servers.oauth.cancel', { profile, name, session_id: result.session_id }).catch(() => undefined)
        throw new Error('Hermes 没有返回有效的授权链接。')
      }
      const flow: OAuthFlowState = { mode: 'rpc', name, id: result.session_id, url }
      oauthRef.current = flow
      setOauth(flow)
    }, '请打开授权页面，完成后在这里查看结果。')
  }
  useEffect(() => {
    if (!oauth) return
    let cancelled = false, timer: ReturnType<typeof setTimeout>
    const finishApproved = () => {
      forget(oauth.name)
      oauthRef.current = null
      setOauth(null)
      setNotice('授权已完成，正在重新检查连接…')
      void probeOne(oauth.name).catch(() => undefined)
      void refresh(true)
    }
    const poll = async () => {
      try {
        if (oauth.mode === 'rest') {
          const result = await mcpService.pollOAuth(profile, oauth.id)
          if (cancelled || !mounted.current) return
          if (result.status === 'approved') { finishApproved(); return }
          if (result.status === 'error') {
            oauthRef.current = null
            setOauth(null)
            setError(result.error || '授权未完成，请重新开始授权。')
            return
          }
          timer = setTimeout(() => void poll(), 1500)
          return
        }
        if (!request) return
        const result = await request<McpOAuthPoll>('mcp.servers.oauth.poll', { profile, name: oauth.name, session_id: oauth.id })
        if (cancelled || !mounted.current) return
        if (result.ok && result.status === 'approved') finishApproved()
        else if (!result.ok || result.status === 'error') { oauthRef.current = null; setOauth(null); setError(result.error_message || '授权未完成，请重新开始授权。') }
        else timer = setTimeout(() => void poll(), 1500)
      } catch {
        if (!cancelled && mounted.current) {
          setError('授权状态暂时无法读取，请检查连接；可取消后重试。')
          timer = setTimeout(() => void poll(), 4000)
        }
      }
    }
    void poll()
    return () => { cancelled = true; clearTimeout(timer) }
  }, [oauth, request, profile])
  const cancelOAuth = () => {
    if (!oauth) return
    const flow = oauth
    void act('cancel-oauth', async () => {
      try {
        if (flow.mode === 'rest') await mcpService.cancelOAuth(profile, flow.id)
        else if (request) {
          const result = await request<{ ok: boolean }>('mcp.servers.oauth.cancel', { profile, name: flow.name, session_id: flow.id })
          if (!result.ok) throw new Error()
        }
      } catch { throw new Error('无法确认授权已取消，请检查连接后重试。') }
      oauthRef.current = null
      if (mounted.current) setOauth(null)
    }, '授权已取消。')
  }
  const locked = externalDisabled || Boolean(busy)
  const editing = Boolean(editor || keyServer)
  const editingHere = Boolean(current && (editor && editor !== 'new' && editor.name === current.name || keyServer === current.name))
  const editorForm = editor && <form className="management-form" aria-label={editor === 'new' ? '添加 MCP' : '编辑 MCP'} onSubmit={event => { event.preventDefault(); save() }}>
      <label>MCP 名称<input value={draft.name} onChange={e => set('name', e.target.value)} disabled={editor !== 'new' || Boolean(busy)} required /></label>
      <label>连接方式<Select aria-label="连接方式" value={draft.transport} onChange={value => set('transport', value)} disabled={externalDisabled || Boolean(busy)} options={[{ value: 'http', label: '远程 URL' }, { value: 'stdio', label: '本机命令', description: '在 Hermes 所在机器运行' }]} /></label>
      {draft.transport === 'http' ? <><label>服务器 URL<input value={draft.url} onChange={e => set('url', e.target.value)} required={editor === 'new' || !editor?.baseline.url} disabled={externalDisabled || Boolean(busy)} placeholder={editor === 'new' ? 'https://example.com/mcp' : '留空保留原有地址（含原有认证参数）'} /></label>{editor === 'new' ? <><label>认证方式<Select aria-label="认证方式" value={draft.auth} onChange={value => set('auth', value)} disabled={externalDisabled || Boolean(busy)} options={[{ value: 'none', label: '无认证' }, { value: 'header', label: 'Bearer Token' }, { value: 'oauth', label: 'OAuth 授权' }]} /></label>{draft.auth === 'header' && <label>Bearer Token<input type="password" autoComplete="new-password" value={draft.token} onChange={e => set('token', e.target.value)} disabled={externalDisabled || Boolean(busy)} required /></label>}</> : <p>现有认证和高级配置会保留。需要更新密钥时，请使用列表中的“更新凭据”。</p>}</> : <><label>启动命令<input value={draft.command} onChange={e => set('command', e.target.value)} required={editor === 'new' || !editor?.baseline.command} disabled={externalDisabled || Boolean(busy)} placeholder={editor === 'new' ? 'npx' : '留空保留原有命令'} /></label><label>{editor === 'new' ? '参数（每行一个）' : '替换参数（每行一个，留空保留）'}<textarea value={draft.args} onChange={e => set('args', e.target.value)} disabled={externalDisabled || Boolean(busy)} /></label>{editor !== 'new' && <label className="inline-check"><input type="checkbox" checked={draft.clearArgs} onChange={e => set('clearArgs', e.target.checked)} />清除原有参数</label>}<label>{editor === 'new' ? '环境变量（每行 KEY=VALUE，可选）' : '替换环境变量（留空保留原值）'}<textarea className="management-secret" autoComplete="off" spellCheck={false} value={draft.env} onChange={e => set('env', e.target.value)} disabled={externalDisabled || Boolean(busy)} /></label>{editor !== 'new' && <label className="inline-check"><input type="checkbox" checked={draft.clearEnv} onChange={e => set('clearEnv', e.target.checked)} />清除原有环境变量</label>}</>}
      <div className="management-actions"><button type="submit" className="primary-action" disabled={externalDisabled || Boolean(busy)}>保存 MCP</button><button type="button" className="ghost-action" disabled={externalDisabled || Boolean(busy)} onClick={() => { setEditor(null); setDraft(blank()) }}>取消编辑</button></div>
    </form>
  const status = (server: McpServer) => {
    const probe = probes[server.name]
    const kind = statusOf(server, probe, runtimeRows[server.name])
    if (kind === 'needs-auth') return { kind, tone: 'warn', text: '待认证' }
    if (kind === 'error') return { kind, tone: 'bad', text: '连接失败' }
    if (kind === 'off') return { kind, tone: 'off', text: '已停用' }
    if (kind === 'ok' && probe?.ok) return { kind, tone: 'ok', text: `连接正常 · ${probe.tools.length} 个工具` }
    if (kind === 'ok') return { kind, tone: 'ok', text: '已连接' }
    return { kind, tone: 'on', text: '已启用' }
  }
  const term = query.trim().toLocaleLowerCase()
  const visible = servers.filter(server => !term || `${server.name} ${server.plugin ?? ''}`.toLocaleLowerCase().includes(term))
  const needsAttention = (server: McpServer) => {
    const kind = statusOf(server, probes[server.name], runtimeRows[server.name])
    return kind === 'needs-auth' || kind === 'error'
  }
  const groups = [
    { title: '需要处理', rows: visible.filter(needsAttention) },
    { title: '已启用', rows: visible.filter(server => !needsAttention(server) && server.enabled && server.source !== 'plugin') },
    { title: '插件提供', rows: visible.filter(server => !needsAttention(server) && server.enabled && server.source === 'plugin') },
    { title: '已停用', rows: visible.filter(server => !needsAttention(server) && !server.enabled) }
  ].filter(group => group.rows.length)
  const switchButton = (server: McpServer) => <button type="button" role="switch" aria-checked={server.enabled} aria-label={`${server.enabled ? '停用' : '启用'} ${server.name}`} className="plugin-switch" disabled={locked} onClick={() => toggle(server)}><span /></button>
  const feedback = <>{loading && <p role="status" className="plugin-muted">正在读取工具连接…</p>}{error && <div role="alert" className="management-error">{error}</div>}{notice && <p role="status" className="management-success">{notice}</p>}
    {oauth && <div className="management-confirm"><p>正在为 {oauth.name} 等待授权。</p><a href={oauth.url} target="_blank" rel="noopener noreferrer">打开授权页面</a><button type="button" disabled={locked} onClick={cancelOAuth}>取消授权</button></div>}</>
  if (current) {
    const probe = probes[current.name], runtime = runtimeRows[current.name], state = status(current), own = current.source !== 'plugin'
    const authRecommended = canAuthenticate(current, state.kind)
    const detailError = (probe && !probe.ok ? probe.error : undefined) ?? (runtime?.status === 'failed' || runtime?.needs_auth ? runtime.error ?? undefined : undefined)
    return <section ref={detail} tabIndex={-1} className="bot-management-panel plugin-detail" aria-label={`MCP ${current.name}`}>
      <button type="button" className="plugin-back" disabled={editingHere} title={editingHere ? '请先保存或取消正在编辑的内容' : undefined} onClick={() => open(null)}><ArrowLeft size={14} />已安装</button>
      <header className="plugin-detail-head"><span className="plugin-icon" aria-hidden="true">{current.name.slice(0, 1).toUpperCase()}</span><div><h2>{current.name}</h2><span className="plugin-status" data-tone={state.tone}>{state.text}</span></div>{own && switchButton(current)}</header>
      {feedback}
      {state.kind === 'needs-auth' && (
        <div role="status" className="management-confirm">
          <p>{detailError ? `需要完成 OAuth 授权：${detailError}` : '此 MCP 需要先完成 OAuth 授权，授权后即可恢复可用工具。'}</p>
          {own && current.url && <button type="button" className="primary-action" disabled={locked || Boolean(oauth)} onClick={() => startOAuth(current.name)}>去授权</button>}
        </div>
      )}
      <dl className="plugin-facts"><dt>连接方式</dt><dd>{transportText(current)}</dd><dt>地址</dt><dd>{addressText(current)}</dd><dt>认证</dt><dd>{authText(current)}</dd><dt>来源</dt><dd>{own ? 'BOT 配置' : `插件 ${current.plugin ?? ''}`}</dd></dl>
      <div className="plugin-actions" role="group" aria-label="可执行操作">
        <button type="button" disabled={locked} onClick={() => void act(`test:${current.name}`, () => probeOne(current.name), '连接测试已返回。')}><strong>{busy === `test:${current.name}` ? '正在测试…' : '测试连接'}</strong><small>连接服务器并读取可用工具</small></button>
        {own && current.url && (authRecommended || current.auth !== 'header') && <button type="button" disabled={locked || Boolean(oauth)} onClick={() => startOAuth(current.name)}><strong>{state.kind === 'needs-auth' ? '去 OAuth 授权' : 'OAuth 授权'}</strong><small>在浏览器中完成登录授权</small></button>}
        {own && <>
          <button type="button" disabled={locked || !request || editing} onClick={() => { setKeyServer(current.name); setSecret(''); setEnvKey('') }}><strong>更新凭据</strong><small>写入新的密钥，原值不回显</small></button>
          <button type="button" disabled={locked || editing} onClick={() => edit(current)}><strong>编辑配置</strong><small>修改地址、命令或环境变量</small></button>
          <button type="button" className="is-danger" disabled={locked || editing} onClick={() => setConfirm(current)}><strong>删除</strong><small>从这个 BOT 移除该 MCP</small></button>
        </>}
      </div>
      {!own && <p className="plugin-muted">插件提供的 MCP 请在原生插件设置中维护。</p>}
      {keyServer === current.name && request && <form className="management-form" aria-label={`更新 ${current.name} 凭据`} onSubmit={e => { e.preventDefault(); if (!secret.trim()) { setError('请输入新凭据。'); return } void act('credential', async () => { try { const result = await request<{ ok: boolean }>('mcp.servers.set_api_key', { profile, name: current.name, value: secret, ...(envKey.trim() ? { env_var: envKey.trim() } : {}) }); if (!result.ok) throw new Error(); forget(current.name) } catch { throw new Error('凭据未能更新，请检查连接和变量名后重试。') } }, '凭据已更新，原始值不会回显。', true) }}><label>新 API Key<input type="password" autoComplete="new-password" required value={secret} onChange={e => setSecret(e.target.value)} disabled={externalDisabled || Boolean(busy)} /></label>{!current.url && <label>环境变量名<input required value={envKey} onChange={e => setEnvKey(e.target.value)} placeholder="SERVICE_API_KEY" disabled={externalDisabled || Boolean(busy)} /></label>}<div className="management-actions"><button type="submit" disabled={externalDisabled || Boolean(busy)}>保存凭据</button><button type="button" disabled={externalDisabled || Boolean(busy)} onClick={() => { setKeyServer(''); setSecret('') }}>取消更新凭据</button></div></form>}
      {confirm?.name === current.name && <div role="alertdialog" aria-label="确认删除 MCP" className="management-confirm"><p>确定从 Hermes 删除“{current.name}”的 MCP 配置？</p><button type="button" disabled={locked} onClick={() => void act(`delete:${current.name}`, async () => { await mcpService.remove(profile, current.name); forget(current.name); if (mounted.current) setSelected(null) }, 'MCP 配置已删除。', true)}>确认删除 MCP</button><button type="button" disabled={locked} onClick={() => setConfirm(null)}>保留 MCP</button></div>}
      {editingHere && editorForm}
      {probe && <div className="plugin-tools" role="status">{probe.ok ? <><h3>可用工具 {probe.tools.length}</h3><ul>{probe.tools.map(tool => <li key={tool.name}><code>{tool.name}</code>{tool.description && <span>{tool.description}</span>}</li>)}</ul></> : <p>{probe.error || '连接失败，请检查服务器、命令或认证配置。'}</p>}</div>}
    </section>
  }
  return <section className="bot-management-panel" aria-label={`${profileName ?? profile} 的工具连接`}>
    <div className="plugin-toolbar">
      <label className="plugin-search"><Search size={15} /><input type="search" aria-label="搜索已安装的 MCP" placeholder="搜索已安装的 MCP" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <button type="button" className="ghost-action" disabled={loading || locked} onClick={() => void refresh(true)}>刷新</button>
      <button type="button" className="ghost-action" disabled={loading || locked || !servers.some(server => server.enabled)} onClick={testAll}>{busy === 'test-all' ? '正在检查…' : '检查连接'}</button>
      <button type="button" className="primary-action" disabled={locked || editing} onClick={() => { setDraft(blank()); setEditor('new') }}>添加自定义 MCP</button>
    </div>
    {feedback}
    {editorForm}
    {!loading && !error && !servers.length && <p className="plugin-muted">暂未连接外部工具。点击右上角“添加自定义 MCP”即可接入 HTTP / OAuth 或本机命令服务。</p>}
    {Boolean(servers.length && !visible.length) && <p className="plugin-muted">没有匹配的 MCP。</p>}
    {groups.map(group => <div className="plugin-group" key={group.title}><h3>{group.title}<span>{group.rows.length}</span></h3><div className="plugin-list">{group.rows.map(server => {
      const state = status(server)
      return <article className="plugin-row" aria-label={`MCP ${server.name}`} key={server.name}>
        <button type="button" className="plugin-row-main" aria-label={`查看 ${server.name}`} onClick={() => open(server.name)}><span className="plugin-icon" aria-hidden="true">{server.name.slice(0, 1).toUpperCase()}</span><span className="plugin-row-copy"><strong>{server.name}</strong><small>{server.description ? `${server.description} · ` : ''}{transportText(server)} · {addressText(server)}{server.source === 'plugin' ? ` · 来自插件 ${server.plugin}` : ''}</small></span><span className="plugin-status" data-tone={state.tone}>{state.text}</span><ChevronRight size={15} /></button>
        {server.source !== 'plugin' && switchButton(server)}
      </article>
    })}</div></div>)}
  </section>
}
export function safeServerAddress(value: string): string {
  try { const url = new URL(value); return `${url.protocol}//${url.host}${url.pathname !== '/' ? '/…' : ''}${url.search ? '?…' : ''}` } catch { return '已配置服务器地址' }
}
function ConnectionManagement(props: McpPanelProps) {
  const [localTab, setLocalTab] = useState<'connected' | 'catalog'>('connected')
  const tab = props.activeTab ?? localTab
  const [focusedTab, setFocusedTab] = useState<'connected' | 'catalog'>(tab)
  const tabId = useId()
  const [installedCount, setInstalledCount] = useState<number>(), [catalogCount, setCatalogCount] = useState<number>()
  const [serverOpen, setServerOpen] = useState(false)
  const [createNonce, setCreateNonce] = useState(0)
  const tabs = [{ id: 'connected' as const, label: '已安装', count: installedCount }, { id: 'catalog' as const, label: '发现', count: catalogCount }]
  const selectTab = useCallback((next: 'connected' | 'catalog') => {
    if (props.activeTab === undefined) setLocalTab(next)
    setFocusedTab(next)
    props.onTabChange?.(next)
  }, [props.activeTab, props.onTabChange])
  useEffect(() => setFocusedTab(tab), [tab])
  const [mcpDirty, setMcpDirty] = useState(false), [hostedDirty, setHostedDirty] = useState(false), [mcpBusy, setMcpBusy] = useState(false)
  const callback = useRef(props.onDirtyChange); callback.current = props.onDirtyChange
  const reportMcp = useCallback((dirty: boolean) => setMcpDirty(dirty), []), reportHosted = useCallback((dirty: boolean) => setHostedDirty(dirty), [])
  const reportBusy = useCallback((busy: boolean) => setMcpBusy(busy), [])
  useEffect(() => { callback.current?.(mcpDirty || hostedDirty) }, [mcpDirty, hostedDirty])
  useEffect(() => () => callback.current?.(false), [])
  return <div className="management-layout" aria-label="连接管理">
    <nav className="connection-management-tabs" role="tablist" aria-label="连接管理栏目" onKeyDown={event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
      event.preventDefault()
      const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length
      buttons[next]?.focus()
    }}>{tabs.map(item => <button type="button" role="tab" key={item.id} id={`${tabId}-${item.id}`} aria-controls={`${tabId}-panel`} aria-selected={tab === item.id} tabIndex={focusedTab === item.id ? 0 : -1} onFocus={() => setFocusedTab(item.id)} onClick={() => selectTab(item.id)}>{item.label}{item.count !== undefined && <span aria-hidden="true">{item.count}</span>}</button>)}</nav>
    <div id={`${tabId}-panel`} className="connection-management-tabpanel" role="tabpanel" aria-labelledby={`${tabId}-${tab}`} tabIndex={0}>
      <div hidden={tab !== 'connected'}>
        <McpSession {...props} onDirtyChange={reportMcp} onBusyChange={reportBusy} createNonce={createNonce} onCountChange={setInstalledCount} onDetailChange={setServerOpen} />
      </div>
      <div hidden={tab !== 'catalog'}>
        {(mcpDirty || mcpBusy) && <div className="connection-management-draft-note"><span>“已安装”中有未完成的配置或操作，处理后可继续编辑。</span><button type="button" className="ghost-action" onClick={() => selectTab('connected')}>返回已安装</button></div>}
        <section className="bot-management-panel" aria-label="自定义 MCP 服务">
          <div className="management-heading">
            <div><h2>自定义 MCP 服务</h2><p>Hermes v1.0 已移除内置 MCP 目录。可直接添加 HTTP / Bearer / OAuth 或本机 stdio 类型的自定义 MCP 服务。</p></div>
            <button type="button" className="primary-action" disabled={mcpDirty || mcpBusy} onClick={() => { selectTab('connected'); setCreateNonce(value => value + 1) }}>添加自定义 MCP</button>
          </div>
        </section>
      </div>
      {props.request && <div hidden={tab === 'connected' && serverOpen}><HostedConnectorsPanel profile={props.profile} request={props.request} mode={tab} onDirtyChange={reportHosted} onCountChange={setCatalogCount} /></div>}
    </div>
  </div>
}
export function McpPanel(props: McpPanelProps) { return <ConnectionManagement key={props.profile} {...props} /> }
