import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, BookOpen, Brain, Pause, Play, RefreshCw, Search, X } from 'lucide-react'
import { gatewayConfigFromEnv } from '../../services/gateway/client'
import './journey.css'

type JourneyProps = {
  profile: string
  sessionId?: string
  identityKey?: string | number
  onClose: () => void
}
type LearningNode = {
  id: string
  label: string
  kind: 'skill' | 'memory'
  memorySource?: 'memory' | 'profile'
  timestamp?: number | null
  category?: string
  useCount?: number
  pinned?: boolean
}
type Graph = { nodes: LearningNode[]; edges: { source: string; target: string }[] }
const kinds = { all: '全部', skill: '技能', memory: '记忆' }
const day = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
const label = (node: LearningNode) => node.label.trim() || (node.kind === 'skill' ? node.id : '未命名记忆')
const date = (node: LearningNode) => node.timestamp && Number.isFinite(new Date(node.timestamp * 1000).getTime())
  ? day.format(node.timestamp * 1000) : '日期未知'

async function read(profile: string, path: 'graph' | 'node', signal: AbortSignal, id?: string) {
  const { wsUrl, ticketPath } = gatewayConfigFromEnv()
  // Hermes treats ?profile=current as a launch-profile alias, even for a named BOT.
  if (!profile.trim() || profile.trim().toLowerCase() === 'current' || wsUrl || ticketPath) throw new Error('请在当前 BOT 所属的 Hermes 同源工作台中查看星图。')
  const query = new URLSearchParams({ profile })
  if (id) query.set('id', id)
  const response = await fetch('/api/learning/' + path + '?' + query, {
    signal, credentials: 'include', cache: 'no-store', mode: 'same-origin', redirect: 'error'
  }).catch(() => { throw new Error('读取失败，请检查当前 Hermes 连接。') })
  if (response.status === 401 || response.status === 403) throw new Error('登录已过期或无权查看这个 BOT 的学习数据。')
  if (response.status === 404) throw new Error(id ? '这条内容已变化，请刷新星图。' : '当前 Hermes 找不到此 BOT 或未提供学习星图。')
  if (!response.ok) throw new Error('读取学习数据失败，请检查 Hermes 连接后重试。')
  return response.json().catch(() => { throw new Error('Hermes 返回的学习数据格式无效。') })
}

function parseGraph(result: Graph): Graph {
  if (!Array.isArray(result?.nodes) || !Array.isArray(result?.edges)) throw new Error('Hermes 返回的星图格式无效。')
  const seen = new Set<string>()
  for (const node of result.nodes) {
    if (typeof node?.id !== 'string' || !node.id || seen.has(node.id) || typeof node.label !== 'string'
      || (node.category != null && typeof node.category !== 'string')
      || (node.timestamp != null && !Number.isFinite(node.timestamp))
      || !['memory', 'skill'].includes(node.kind)) throw new Error('星图节点缺失或重复，请刷新。')
    seen.add(node.id)
  }
  const nodes = [...result.nodes].sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0) || a.id.localeCompare(b.id))
  const edges = result.edges.filter(link => link && link.source !== link.target && seen.has(link.source) && seen.has(link.target))
  return { nodes, edges }
}

function NodeDetail({ node, profile, related, select, back }: {
  node: LearningNode; profile: string; related: LearningNode[]; select: (id: string) => void; back: () => void
}) {
  const [content, setContent] = useState<string>()
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    void read(profile, 'node', controller.signal, node.id).then(result => {
      if (controller.signal.aborted) return
      if (result?.ok !== true || result.kind !== node.kind || result.id !== node.id || typeof result.content !== 'string') {
        throw new Error('无法核对这条内容，请刷新星图。')
      }
      setContent(result.content)
    }).catch(cause => { if (!controller.signal.aborted) setError(cause.message) })
    return () => controller.abort()
  }, [profile, node])
  return <>
    <button type="button" className="journey-back" onClick={back}><ArrowLeft size={15} />返回列表</button>
    <h3>{label(node)}</h3>
    <small>{date(node)} · {node.kind === 'skill'
      ? [node.category, '使用 ' + (node.useCount ?? 0) + ' 次', node.pinned ? '已固定' : ''].filter(Boolean).join(' · ')
      : node.memorySource === 'profile' ? 'USER.md' : 'MEMORY.md'}</small>
    <h4>关联条目 · {related.length}</h4>
    {related.map(item => <button type="button" className="journey-row" key={item.id} onClick={() => select(item.id)}>
      {item.kind === 'skill' ? <BookOpen size={15} /> : <Brain size={15} />}{label(item)}
    </button>)}
    <h4>{node.kind === 'skill' ? 'SKILL.md' : '记忆原文'}</h4>
    {error ? <p role="alert">{error}</p> : content !== undefined ? <pre>{content || '（内容为空）'}</pre> : <p role="status">正在读取原文…</p>}
  </>
}

function StarMap({ graph, profile }: { graph: Graph; profile: string }) {
  const [selected, setSelected] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<keyof typeof kinds>('all')
  const [count, setCount] = useState(graph.nodes.length)
  const [playing, setPlaying] = useState(false)
  const [limit, setLimit] = useState(60)
  const locations = useMemo(() => new Map(graph.nodes.map((node, i) => {
    const radius = 200 * Math.sqrt((i + 1) / graph.nodes.length)
    const angle = i * Math.PI * (3 - Math.sqrt(5))
    return [node.id, { x: 225 + Math.cos(angle) * radius, y: 225 + Math.sin(angle) * radius }]
  })), [graph])
  const included = graph.nodes.slice(0, count)
  const visible = new Set(included.map(node => node.id))
  const edges = graph.edges.filter(link => visible.has(link.source) && visible.has(link.target))
  const neighbors = new Set(edges.flatMap(link =>
    link.source === selected ? [link.target] : link.target === selected ? [link.source] : []))
  const focus = included.find(item => item.id === selected)
  const term = query.trim().toLocaleLowerCase()
  const matches = included.filter(node => (filter === 'all' || filter === node.kind) &&
    [label(node), node.category, node.memorySource].some(value => value?.toLocaleLowerCase().includes(term))).reverse()
  const highlighted = new Set(matches.map(node => node.id))
  const select = (id: string) => { setPlaying(false); setSelected(id) }
  const total = graph.nodes.length
  useEffect(() => {
    if (!playing) return
    if (count >= total) { setPlaying(false); return }
    const timeout = setTimeout(() => setCount(Math.min(total, count + Math.ceil(total / 60))), 140)
    return () => clearTimeout(timeout)
  }, [count, playing, total])

  return <div className="journey-workspace">
    <section className="journey-chart" aria-label="技能与记忆关系">
      <div className="journey-summary">
        <span>技能 {included.filter(node => node.kind === 'skill').length}</span>
        <span>记忆 {included.filter(node => node.kind === 'memory').length}</span>
        <span>关联 {edges.length}</span>
      </div>
      <svg viewBox="0 0 450 450" role="group" aria-label="星图，时间从中心向外延伸">
        {[50, 100, 150, 200].map(r => <circle key={r} className="journey-ring" cx="225" cy="225" r={r} />)}
        {edges.map(({ source, target }, i) => {
          const a = locations.get(source)!, b = locations.get(target)!
          return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
            className={selected === source || selected === target ? 'related' : undefined} />
        })}
        {included.map(node => {
          const point = locations.get(node.id)!
          const active = node.id === selected
          const dim = focus ? !active && !neighbors.has(node.id) : !highlighted.has(node.id)
          const radius = active ? 9 : total > 600 ? 3 : 6
          return <g key={node.id} transform={'translate(' + point.x + ',' + point.y + ')'}
            className={'journey-star ' + node.kind + (dim ? ' dim' : '')} role="button"
            aria-label={'查看' + kinds[node.kind] + ' ' + label(node)} aria-pressed={active}
            tabIndex={active || (!selected && node.id === included[0].id) ? 0 : -1}
            onKeyDown={event => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              select(node.id)
            }}
            onClick={() => select(node.id)}>
            <title>{label(node)}</title>
            <circle r={radius + 4} fill="transparent" />
            <circle r={radius} fill="currentColor" />
          </g>
        })}
      </svg>
      <div className="journey-time">
        <button type="button" aria-label={playing ? '暂停回放' : '回放学习历程'} onClick={() => {
          if (!playing && count === total) setCount(1)
          setSelected('')
          setPlaying(!playing)
        }}>{playing ? <Pause size={16} /> : <Play size={16} />}</button>
        <input type="range" aria-label="时间进度" min={1} max={total} value={count} onChange={event => {
          setPlaying(false)
          setSelected('')
          setCount(Number(event.target.value))
        }} />
        <small>{date(included[count - 1])} · {count}/{total}</small>
      </div>
    </section>
    <section className="journey-side" aria-label="学习条目">
      {focus ? <NodeDetail key={focus.id} node={focus} profile={profile} related={included.filter(node => neighbors.has(node.id))}
        select={select} back={() => setSelected('')} /> : <>
        <label className="journey-search"><Search size={15} />
          <input type="search" aria-label="搜索技能与记忆" placeholder="搜索名称或类别" value={query}
            onChange={event => { setQuery(event.target.value); setLimit(60) }} />
        </label>
        <div className="journey-filters">{(Object.keys(kinds) as (keyof typeof kinds)[]).map(kind =>
          <button key={kind} type="button" aria-pressed={filter === kind}
            onClick={() => { setFilter(kind); setLimit(60) }}>{kinds[kind]}</button>)}</div>
        {!matches.length && <p role="status">当前时间范围内没有匹配项。</p>}
        {matches.slice(0, limit).map(node => <button type="button" className={'journey-row ' + node.kind}
          key={node.id} onClick={() => select(node.id)}>
          {node.kind === 'skill' ? <BookOpen size={15} /> : <Brain size={15} />}
          <span>{label(node)}<small>{date(node)} · {node.kind === 'skill' ? node.category : node.memorySource === 'profile' ? 'USER.md' : 'MEMORY.md'}</small></span>
        </button>)}
        {matches.length > limit && <button type="button" onClick={() => setLimit(limit + 60)}>显示更多</button>}
      </>}
    </section>
  </div>
}

function ScopedJourney({ profile, onClose }: JourneyProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [revision, setRevision] = useState(0)
  const [graph, setGraph] = useState<Graph>()
  const [error, setError] = useState('')
  useEffect(() => {
    const element = dialog.current!
    if (element.showModal) element.showModal()
    else element.open = true
    return () => element.close?.()
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    void read(profile, 'graph', controller.signal).then(parseGraph).then(data => {
      if (!controller.signal.aborted) setGraph(data)
    }).catch(cause => { if (!controller.signal.aborted) setError(cause.message) })
    return () => controller.abort()
  }, [profile, revision])
  return <dialog ref={dialog} className="journey" onCancel={onClose} aria-label="学习星图">
    <header><div><strong>学习星图</strong><small>{profile}</small></div>
      <button type="button" aria-label="刷新星图" onClick={() => { setGraph(undefined); setError(''); setRevision(v => v + 1) }}>
        <RefreshCw size={16} />
      </button>
      <button type="button" aria-label="关闭星图" onClick={onClose}><X size={17} /></button>
    </header>
    {error ? <p role="alert">{error}</p> : !graph ? <p role="status">正在读取技能和记忆…</p>
      : !graph.nodes.length ? <p role="status">这个 BOT 还没有记录学到的技能或记忆。</p>
      : <StarMap graph={graph} profile={profile} />}
  </dialog>
}

/** A graph belongs to a BOT. Conversation and account switches discard all selection and in-flight detail. */
export function Journey(props: JourneyProps) {
  return <ScopedJourney key={JSON.stringify([props.identityKey, props.profile, props.sessionId])} {...props} />
}
