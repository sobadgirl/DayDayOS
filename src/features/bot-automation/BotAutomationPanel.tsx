import { useEffect, useRef, useState } from 'react'
import { ChevronRight, Clock, Pencil, Play, Plus, RefreshCw, Square, Trash2, X } from 'lucide-react'
import { cronService, CronSavedError, CronCreateUncertainError } from './service'
import type { CronDraft, CronJob, CronRun, DeliveryTarget } from './types'
import { CronRunDetails } from './CronRunDetails'
import { CronModal } from './CronModal'
import { CronJobForm } from './CronJobForm'
import { DEFAULT_SCHEDULE, describeSchedule, formatTime, rawSchedule } from './schedule'
import './automation.css'
export type BotAutomationPanelProps = { profile: string; profileName?: string; onDirtyChange?: (dirty: boolean) => void }
const errorText = (cause: unknown) => cause instanceof Error ? cause.message : '操作未完成，请重试。'
const emptyDraft = (): CronDraft => ({ name: '', prompt: '', schedule: DEFAULT_SCHEDULE, deliver: 'local', workdir: '', timezone: '', paused: true, script: '', no_agent: false })
// Native trigger force-resumes a paused job before claiming its manual run.
const resumesOnTrigger = (job: CronJob) => !job.enabled || job.state === 'paused'
const jobTitle = (job: CronJob) => job.name || job.id
const jobSummary = (job: CronJob) => job.prompt || (job.no_agent ? '脚本任务' : '未提供任务内容')
const statusOf = (job: CronJob) => job.live_execution ? { key: 'running', label: '执行中' } : job.enabled && job.state !== 'paused' ? { key: 'on', label: '已启用' } : { key: 'off', label: '已暂停' }
const nextRunText = (job: CronJob) => resumesOnTrigger(job) ? '已暂停' : job.next_run_at ? `下次 ${formatTime(job.next_run_at)}` : '未安排下次执行'

function RunHistoryRow({ run, onOpen }: { run: CronRun; onOpen: (button: HTMLButtonElement) => void }) {
  const output = run.source === 'cron_output' || run.id.startsWith('cron_output:')
  const preview = run.preview?.trim() || (output ? run.title?.trim() : '')
  const title = output || run.title?.trim() === preview ? '' : run.title?.trim()
  const date = typeof run.started_at === 'number' && Number.isFinite(run.started_at) && run.started_at > 0 ? new Date(run.started_at * 1000) : null
  const validDate = date && Number.isFinite(date.getTime()) ? date : null
  return <li className="cron-history-row">
    <button type="button" aria-label="查看运行详情" onClick={event => onOpen(event.currentTarget)}>
      <span className="cron-history-head">{validDate ? <time dateTime={validDate.toISOString()}>{validDate.toLocaleString('zh-CN', { hour12: false, timeZoneName: 'short' })}</time> : <span>未提供运行时间</span>}<span className="cron-history-kind">{output ? '运行输出' : '运行对话'}</span></span>
      {title && <span className="cron-history-title">{title}</span>}
      {preview && <span className="cron-history-preview">{preview}</span>}
      <ChevronRight className="cron-history-chevron" size={16} aria-hidden />
    </button>
  </li>
}

/** 详情页的运行记录：打开即读取，读取失败不影响任务操作。version 变化时重新读取。 */
function RunHistory({ profile, job, version, onRefresh }: { profile: string; job: CronJob; version: number; onRefresh: () => void }) {
  const [rows, setRows] = useState<CronRun[] | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState(''), [reload, setReload] = useState(0)
  const [selected, setSelected] = useState<{ profile: string; jobId: string; run: CronRun } | null>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    let live = true; setLoading(true); setError('')
    cronService.runs(profile, job.id)
      .then(next => { if (live) setRows(next) })
      .catch(cause => { if (live) setError(errorText(cause)) })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [profile, job.id, job.last_run_at, job.live_execution?.id, version, reload])
  return <section className="cron-section" aria-label="运行记录">
    <div className="management-heading"><h3>运行记录</h3><button type="button" className="ghost-action" disabled={loading} onClick={() => { onRefresh(); setReload(value => value + 1) }}><RefreshCw size={14} aria-hidden />刷新状态与记录</button></div>
    {loading && <p role="status">正在读取运行记录…</p>}
    {error && <div className="management-error" role="alert">{error}</div>}
    {rows && <>
      {rows.length ? <><div className="cron-history-scroll" role="region" aria-label="最近运行记录" tabIndex={0}><ol className="cron-history">{rows.map(run => <RunHistoryRow key={run.id} run={run} onOpen={button => { opener.current = button; setSelected({ profile: run.profile ?? job.profile ?? profile, jobId: job.id, run }) }} />)}</ol></div>
        <p className="cron-history-range">Hermes 原生最近 20 条运行记录，本次返回 {rows.length} 条。</p></> : !loading && <p>尚无运行记录。</p>}
    </>}
    {selected && <CronRunDetails {...selected} onClose={() => { setSelected(null); opener.current?.focus() }} />}
  </section>
}

function AutomationSession({ profile, profileName, onDirtyChange }: BotAutomationPanelProps) {
  const [jobs, setJobs] = useState<CronJob[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState(''), [notice, setNotice] = useState('')
  const [targets, setTargets] = useState<DeliveryTarget[]>([]), [targetError, setTargetError] = useState('')
  const [editor, setEditor] = useState<CronJob | 'new' | null>(null), [draft, setDraft] = useState<CronDraft>(emptyDraft)
  const [saving, setSaving] = useState(false), [pending, setPending] = useState<Record<string, string>>({}), [jobErrors, setJobErrors] = useState<Record<string, string>>({}), [confirmId, setConfirmId] = useState(''), [openId, setOpenId] = useState(''), [runVersion, setRunVersion] = useState(0)
  const dirtyCallback = useRef(onDirtyChange); dirtyCallback.current = onDirtyChange
  useEffect(() => { dirtyCallback.current?.(Boolean(editor)) }, [editor])
  useEffect(() => () => dirtyCallback.current?.(false), [])
  const mounted = useRef(true), lock = useRef(false), generation = useRef(0)
  // 按任务加锁；touched 记录整表读取期间单独更新过的任务，避免迟到的清单覆盖它们。
  const locks = useRef(new Set<string>()), touched = useRef(new Set<string>())
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; generation.current++ } }, [])
  const refresh = async () => { const seq = ++generation.current; touched.current.clear(); setLoading(true); try { const rows = await cronService.list(profile); if (mounted.current && seq === generation.current) { setJobs(old => rows.flatMap(row => touched.current.has(row.id) ? old.filter(item => item.id === row.id) : [row])); setJobErrors({}); setError('') } } catch (cause) { if (mounted.current && seq === generation.current) setError(errorText(cause)) } finally { if (mounted.current && seq === generation.current) setLoading(false) } }
  const loadTargets = async () => { try { const rows = await cronService.targets(profile); if (mounted.current) { setTargets(rows); setTargetError('') } } catch (cause) { if (mounted.current) setTargetError(errorText(cause)) } }
  useEffect(() => { void refresh(); void loadTargets() }, [profile])
  const reloadJob = async (id: string) => {
    const next = await cronService.get(profile, id)
    if (!mounted.current) return
    touched.current.add(id)
    setJobs(old => old.some(item => item.id === id) ? old.map(item => item.id === id ? next : item) : [next, ...old])
  }
  const setJobError = (id: string, message: string) => setJobErrors(old => ({ ...old, [id]: message }))
  /** 单个任务的操作：只锁定、只重读这一个任务，其它卡片不受影响。 */
  const actOn = async (id: string, kind: string, task: () => Promise<unknown>) => {
    if (locks.current.has(id)) return
    locks.current.add(id); setPending(old => ({ ...old, [id]: kind })); setJobError(id, ''); setNotice('')
    let failure = ''
    try { await task() } catch (cause) { failure = errorText(cause) }
    if (mounted.current && !(kind === 'delete' && !failure)) {
      try { await reloadJob(id) } catch { failure ||= '无法读取这个任务的最新状态，请刷新核对。' }
    }
    locks.current.delete(id)
    if (!mounted.current) return
    setPending(old => { const next = { ...old }; delete next[id]; return next })
    setJobError(id, failure)
    if (kind === 'run') setRunVersion(value => value + 1)
    return !failure
  }
  const edit = (job?: CronJob) => { setEditor(job ?? 'new'); setDraft(job ? { name: job.name ?? '', prompt: job.prompt ?? '', schedule: rawSchedule(job), deliver: job.deliver ?? 'local', workdir: job.workdir ?? '', timezone: job.timezone ?? '', catch_up: job.catch_up ?? null, script: job.script ?? '', no_agent: job.no_agent ?? false } : emptyDraft()); setNotice(''); setError('') }
  const open = (id: string) => { setOpenId(id); setConfirmId(''); setNotice(''); setError('') }
  const save = () => {
    const hasSkills = editor && editor !== 'new' && (editor.skill || editor.skills?.length)
    if (!draft.schedule.trim() || (!draft.prompt.trim() && !draft.script?.trim() && !hasSkills)) { setError('请填写执行时间，以及任务内容或脚本路径。'); return }
    if (draft.no_agent && !draft.script?.trim()) { setError('仅脚本模式需要填写脚本路径。'); return }
    const payload = { ...draft, name: draft.name.trim(), schedule: draft.schedule.trim(), workdir: draft.workdir.trim(), timezone: draft.timezone?.trim() ?? '', script: draft.script?.trim() ?? '' }
    const updates: Partial<CronDraft> = { ...payload }; delete updates.paused
    if (editor && editor !== 'new') {
      if (draft.schedule === rawSchedule(editor)) delete updates.schedule
      if (draft.prompt === (editor.prompt ?? '')) delete updates.prompt
      if ((draft.script ?? '') === (editor.script ?? '')) delete updates.script
      if (draft.no_agent === (editor.no_agent ?? false)) delete updates.no_agent
    }
    if (lock.current) return; lock.current = true; setSaving(true); setError(''); setNotice('')
    void (async () => {
      try {
        // 创建完成后直接进入这条任务的详情。
        const saved = editor === 'new' ? await cronService.create(profile, payload) : await cronService.update(profile, editor!.id, updates)
        const id = editor === 'new' ? saved?.id : editor!.id
        if (!mounted.current) return
        setEditor(null); setNotice(editor === 'new' ? '定时任务已创建。' : '定时任务已更新。')
        if (!id) { await refresh(); return }
        try { await reloadJob(id) } catch { await refresh() }
        if (mounted.current && editor === 'new') setOpenId(id)
      } catch (cause) {
        if (!mounted.current) return
        if (cause instanceof CronSavedError || cause instanceof CronCreateUncertainError) { setEditor(null); await refresh() }
        setError(errorText(cause))
      } finally { lock.current = false; if (mounted.current) setSaving(false) }
    })()
  }
  const toggle = (job: CronJob) => void actOn(job.id, 'toggle', () => cronService.action(profile, job.id, resumesOnTrigger(job) ? 'resume' : 'pause'))
  const run = (job: CronJob) => void actOn(job.id, 'run', () => cronService.action(profile, job.id, 'trigger')).then(ok => { if (ok && mounted.current) setNotice('本次执行已返回，请查看运行记录。') })
  const remove = (job: CronJob) => void actOn(job.id, 'delete', () => cronService.remove(profile, job.id)).then(ok => {
    if (!ok || !mounted.current) return
    touched.current.add(job.id); setJobs(old => old.filter(item => item.id !== job.id)); setConfirmId(''); setOpenId(''); setNotice('定时任务已删除。')
  })
  const stop = (job: CronJob) => { void cronService.action(profile, job.id, 'cancel').then(async result => { if (!mounted.current) return; setNotice('cancelled' in result && result.cancelled ? '停止请求已送达，等待执行结束。' : '当前没有可停止的执行。'); await reloadJob(job.id) }).catch(cause => mounted.current && setJobError(job.id, errorText(cause))) }
  const job = jobs.find(item => item.id === openId)

  const toggleSwitch = (item: CronJob) => {
    const on = !resumesOnTrigger(item)
    return <button type="button" role="switch" aria-checked={on} aria-label={on ? '暂停任务' : '启用任务'} title={on ? '暂停任务' : '启用任务'} className="cron-switch" aria-busy={pending[item.id] === 'toggle'} disabled={Boolean(pending[item.id])} onClick={() => toggle(item)}><span aria-hidden /></button>
  }

  const renderList = () => <>
    <div className="management-heading">
      <div><h2>定时任务</h2><p>让 {profileName ?? profile} 按计划自动执行。任务由 Hermes 调度，关闭页面也会保留。</p></div>
      <div className="management-actions"><button type="button" className="ghost-action" disabled={loading} onClick={() => void refresh()}><RefreshCw size={14} aria-hidden />刷新任务</button><button type="button" className="primary-action" onClick={() => edit()}><Plus size={14} aria-hidden />创建定时任务</button></div>
    </div>
    {!loading && !error && !jobs.length && <div className="cron-empty"><Clock size={28} aria-hidden /><p>这个 BOT 还没有定时任务。</p><button type="button" className="ghost-action" onClick={() => edit()}>新建第一个任务</button></div>}
    {jobs.length > 0 && <ul className="cron-grid">{jobs.map(item => { const status = statusOf(item); return <li key={item.id} className="cron-card">
      <button type="button" className="cron-card-main" onClick={() => open(item.id)}>
        <strong className="cron-card-title">{jobTitle(item)}</strong>
        <span className="cron-card-summary">{jobSummary(item)}</span>
        <span className="cron-card-schedule"><Clock size={13} aria-hidden />{describeSchedule(item)}</span>
        {item.last_error && <span className="cron-card-failed">最近执行出错</span>}
      </button>
      {jobErrors[item.id] && <p className="cron-card-failed cron-card-alert" role="alert">{jobErrors[item.id]}</p>}
      <div className="cron-card-foot"><span className="cron-status"><span className={`cron-dot ${status.key}`} aria-hidden />{status.label}{!resumesOnTrigger(item) && ` · ${nextRunText(item)}`}</span>{toggleSwitch(item)}</div>
    </li> })}</ul>}
  </>

  const renderDetail = (item: CronJob) => {
    const status = statusOf(item), paused = resumesOnTrigger(item), running = Boolean(item.live_execution) || pending[item.id] === 'run', locked = Boolean(pending[item.id])
    const facts: [string, string][] = [
      ['重复', describeSchedule(item)],
      ['下次执行', paused ? '已暂停，不会自动执行' : formatTime(item.next_run_at) || '未安排'],
      ['最近执行', formatTime(item.last_run_at) || '尚未运行'],
      ['结果发送到', !item.deliver || item.deliver === 'local' ? '仅保存运行结果' : targets.find(target => target.id === item.deliver)?.name ?? item.deliver],
      ...(item.timezone ? [['时区', item.timezone] as [string, string]] : []),
      ...(item.catch_up != null ? [['错过执行时', item.catch_up ? '恢复后补跑一次' : '跳过'] as [string, string]] : []),
      ...(item.workdir ? [['工作目录', item.workdir] as [string, string]] : []),
      ...(item.script ? [['脚本', `${item.script}${item.no_agent ? '（只运行脚本）' : ''}`] as [string, string]] : []),
      ...(item.model ? [['模型', item.model] as [string, string]] : [])
    ]
    return <>
      <div className="management-heading cron-detail-heading">
        <div className="cron-detail-title"><h2 id="cron-detail-title">{jobTitle(item)}</h2><span className="cron-status"><span className={`cron-dot ${status.key}`} aria-hidden />{status.label}</span>{toggleSwitch(item)}</div>
        <button type="button" className="icon-button cron-close" aria-label="关闭任务详情" onClick={() => open('')}><X size={18} /></button>
        <div className="management-actions">
          <button type="button" className="primary-action" disabled={locked || Boolean(item.live_execution)} onClick={() => run(item)}><Play size={14} aria-hidden />{paused ? '启用并运行' : '立即运行'}</button>
          {running && <button type="button" className="ghost-action" onClick={() => stop(item)}><Square size={14} aria-hidden />停止执行</button>}
          <button type="button" className="ghost-action" disabled={locked} onClick={() => edit(item)}><Pencil size={14} aria-hidden />编辑任务</button>
          <button type="button" className="ghost-action" disabled={locked} onClick={() => setConfirmId(item.id)}><Trash2 size={14} aria-hidden />删除任务</button>
        </div>
      </div>
      {paused && <p className="cron-hint">启用并运行会解除暂停，并恢复原有定时计划。执行后如需保持暂停，请再关闭启用开关。</p>}
      {pending[item.id] === 'run' && <p role="status">任务正在执行，接口会等待结果；需要时可点击停止执行。</p>}
      {confirmId === item.id && <div className="management-confirm" role="alertdialog" aria-label="确认删除定时任务"><p>确定删除“{jobTitle(item)}”？这会删除 Hermes 中的定时任务。</p><div className="management-actions"><button type="button" className="ghost-action cron-danger" disabled={locked} onClick={() => remove(item)}>确认删除任务</button><button type="button" className="ghost-action" disabled={locked} onClick={() => setConfirmId('')}>保留任务</button></div></div>}
      {jobErrors[item.id] && <div className="management-error" role="alert">{jobErrors[item.id]}</div>}
      {item.last_error && <p className="management-error">最近一次执行出错：{item.last_error}</p>}
      <section className="cron-section" aria-label="任务内容"><h3>任务内容</h3><p className="cron-prompt">{jobSummary(item)}</p></section>
      <section className="cron-section" aria-label="执行计划"><h3>执行计划</h3><dl className="cron-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></section>
      <RunHistory key={item.id} profile={profile} job={item} version={runVersion} onRefresh={() => void refresh()} />
    </>
  }

  return <section className="bot-management-panel cron-panel" aria-label={`${profileName ?? profile} 的定时任务`}>
    {loading && !jobs.length && <p role="status">正在读取任务…</p>}{error && !editor && !job && <div className="management-error" role="alert">{error}</div>}{notice && !job && <p className="management-success" role="status">{notice}</p>}
    {renderList()}
    {job && <CronModal labelledBy="cron-detail-title" wide onClose={() => open('')}><div className="cron-detail">
      {error && !editor && <div className="management-error" role="alert">{error}</div>}{notice && <p className="management-success" role="status">{notice}</p>}
      {renderDetail(job)}
    </div></CronModal>}
    {editor && <CronJobForm title={editor === 'new' ? '新建任务' : `编辑 ${jobTitle(editor)}`} creating={editor === 'new'} busy={saving} draft={draft} targets={targets} targetError={targetError} error={error}
      onChange={patch => setDraft(old => ({ ...old, ...patch }))} onRetryTargets={() => void loadTargets()} onSubmit={save} onCancel={() => { setEditor(null); setError('') }} />}
  </section>
}
export function BotAutomationPanel(props: BotAutomationPanelProps) { return <AutomationSession key={props.profile} {...props} /> }
