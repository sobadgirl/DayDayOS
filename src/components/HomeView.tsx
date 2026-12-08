import { ArrowRight, FolderKanban, FolderOpen, LoaderCircle, MessageSquare, RotateCcw, Sparkles, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { looksLikeSlashCommand } from '@hermes/shared'
import { BotAvatar } from './BotAvatar'
import type { Bot, ProjectItem, SessionSummary } from '../domain/types'
import type { ChatSendOptions } from './ChatView'
import { ChatComposer } from '../features/chat-composer/ChatComposer'
import { useSessionCommand } from '../features/chat-composer/useSessionCommand'
import { SessionCommandStatus } from '../features/chat-composer/SessionCommandStatus'
import { ComposerSettings } from '../features/chat-composer/ComposerSettings'
import type { DraftAttachment } from '../features/chat-composer/attachments'
import type { ComposerApi, ComposerIntent, ComposerRequest } from '../features/chat-composer/types'
import { Select } from './ui/Select'
import './workspace.css'
import './home-launcher.css'

export type HomeViewProps = {
  bots: Bot[]
  projects: ProjectItem[]
  recentSessions: Array<{ bot: Bot; session: SessionSummary }>
  defaultBot?: Bot | null
  defaultCwd?: string
  onStart: (profile: Bot, text: string, cwd?: string, project?: ProjectItem, options?: ChatSendOptions) => void | Promise<void>
  onOpenSession: (bot: Bot, session: SessionSummary) => void
  onOpenProject: (project: ProjectItem) => void
  composerApi?: ComposerApi
  request?: ComposerRequest
  /** 原生看板中受阻的任务；为空或读取失败时不显示。 */
  attention?: Array<{ key: string; title: string; detail: string; onOpen: () => void }>
}

export function HomeView({ bots, projects, recentSessions, defaultBot, defaultCwd, onStart, onOpenSession, onOpenProject, composerApi, request, attention = [] }: HomeViewProps) {
  const [profileId, setProfileId] = useState(defaultBot?.id ?? bots[0]?.id ?? '')
  const [projectId, setProjectId] = useState('')
  const [contextMode, setContextMode] = useState<'default' | 'project' | 'directory'>('default')
  const [customCwd, setCustomCwd] = useState('')
  const [draft, setDraft] = useState('')
  const [files, setFiles] = useState<DraftAttachment[]>([])
  const [sendError, setSendError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const lastIntent = useRef<ComposerIntent | undefined>(undefined)
  const submittingRef = useRef(false)
  const composingRef = useRef(false)
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const composerCard = useRef<HTMLDivElement>(null)
  const selectedBot = bots.find(bot => bot.id === profileId) ?? defaultBot ?? bots[0]
  const selectedProject = contextMode === 'project' ? projects.find(project => !project.archived && `${project.ownerProfile ?? ''}:${project.id}` === projectId) : undefined
  const cwd = contextMode === 'project' ? selectedProject?.primaryPath || undefined : contextMode === 'directory' ? customCwd.trim() || undefined : undefined
  const contextError = contextMode === 'project'
    ? !selectedProject ? '请选择一个项目，再开始工作。' : !cwd ? '这个项目还没有主目录。请先在 Hermes 中添加目录，或选择其他工作位置。' : ''
    : contextMode === 'directory' && !cwd ? '请输入工作目录，再开始工作。' : ''
  const destination = contextMode === 'project' ? selectedProject?.name ?? '待选择项目'
    : contextMode === 'directory' ? cwd ?? '待填写目录' : 'BOT 默认目录'
  const destinationPath = cwd ?? (contextMode === 'default' && selectedBot?.id === defaultBot?.id ? defaultCwd : undefined)
  const command = useSessionCommand({ profile: selectedBot?.id ?? '', scopeKey: 'home', draft, onChange: setDraft, request })
  const greeting = useMemo(() => {
    const hour = new Date().getHours()
    return hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好'
  }, [])
  useEffect(() => {
    setProfileId(current => bots.some(bot => bot.id === current) ? current : defaultBot?.id ?? bots[0]?.id ?? '')
  }, [bots, defaultBot?.id])
  useEffect(() => { setSendError(''); lastIntent.current = undefined }, [selectedBot?.id])
  useEffect(() => { setSendError('') }, [contextMode, projectId, customCwd])

  const useSuggestion = (text: string) => {
    setDraft(current => current.trim() ? `${current}\n\n${text}` : text)
    composerCard.current?.querySelector<HTMLElement>('.composer-rich, textarea')?.focus()
  }

  const submit = async (intent?: ComposerIntent) => {
    if (!selectedBot || !draft.trim() && !files.length || submittingRef.current || composingRef.current || command.busy || command.uncertain || command.confirmation) return
    if (contextError) { setSendError(contextError); return }
    // Retry and legacy buttons must never turn a failed slash action into a chat prompt.
    if (composerApi && looksLikeSlashCommand(draft.trim()) && (!intent || intent.text.trim() !== draft.trim())) {
      setSendError('请通过输入框重新确认这条命令或技能。')
      return
    }
    const submittedDraft = draft, submittedFiles = files
    lastIntent.current = intent
    submittingRef.current = true
    setSubmitting(true)
    setSendError('')
    try {
      const options: ChatSendOptions = { ...(intent?.kind === 'skill' ? { skill: true } : {}), ...(command.draftModel ? { model: command.draftModel } : {}), ...(command.draftReasoning ? { reasoning: command.draftReasoning } : {}), ...(command.draftSpeed ? { serviceTier: command.draftSpeed } : {}), ...(submittedFiles.length ? { attachments: submittedFiles } : {}) }
      if (Object.keys(options).length) await onStart(selectedBot, submittedDraft.trim(), cwd, selectedProject, options)
      else await onStart(selectedBot, submittedDraft.trim(), cwd, selectedProject)
      setDraft(current => current === submittedDraft ? '' : current)
      setFiles(current => current.filter(item => !submittedFiles.includes(item)))
    } catch (cause) {
      setSendError(cause instanceof Error ? cause.message : '无法开始会话，请重试。')
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  return <section className="home-view page-width home-launcher">
    <div className="home-hero"><h1>{greeting}，今天做点什么？</h1></div>
    <div className="home-composer-card" ref={composerCard}>
      <div className="home-composer-toolbar"><label className="composer-select"><BotAvatar bot={selectedBot ?? { id: 'daydayos', emoji: '✦' }} showOnline={false} /><Select disabled={submitting} value={profileId} onChange={setProfileId} aria-label="选择 BOT" options={bots.map(bot => ({ value: bot.id, label: bot.name, description: bot.subtitle || bot.description }))} /></label><span className="composer-hint">开始新的会话</span></div>
      <SessionCommandStatus command={command} />
      {command.draftModel && <p className="composer-command-notice">新会话模型：{command.draftModel.model} · {command.draftModel.provider}</p>}
      {command.draftReasoning && <p className="composer-command-notice">新会话推理强度：{command.draftReasoning}</p>}
      {composerApi ? <ChatComposer attachments={files} onAttachmentsChange={setFiles}
        controls={request && selectedBot ? <ComposerSettings request={request} profile={selectedBot.id} command={command} disabled={submitting} /> : undefined}
        value={draft} onChange={setDraft} onSubmit={submit} onStop={() => undefined} onNewSession={() => { setDraft(''); command.reset(); setSendError(''); lastIntent.current = undefined }} onModelCommand={command.runModel} onReasoningCommand={command.runReasoning} context={{ profile: selectedBot?.id ?? '', cwd }} api={composerApi} disabled={!selectedBot || command.uncertain} submitting={submitting || command.busy} ariaLabel="新的工作任务" placeholder="今天帮我做什么？输入 / 查看命令，@ 引用文件…" /> : <textarea ref={composerRef} aria-label="新的工作任务" value={draft} disabled={submitting} onChange={event => setDraft(event.target.value)} onCompositionStart={() => { composingRef.current = true }} onCompositionEnd={() => { composingRef.current = false }} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && !composingRef.current) { event.preventDefault(); void submit() } }} placeholder="今天帮我做什么？" rows={4} />}
      <div className="home-work-context">
        <div className="home-context-heading"><span>工作位置</span><div className="home-context-modes" role="group" aria-label="工作位置类型">
          {([{ value: 'default', label: 'BOT 默认目录' }, { value: 'project', label: '项目目录' }, { value: 'directory', label: '自定义目录' }] as const).map(mode => <button key={mode.value} type="button" aria-pressed={contextMode === mode.value} disabled={submitting} onClick={() => setContextMode(mode.value)}>{mode.label}</button>)}
        </div></div>
        {contextMode === 'project' && <div className="home-context-field"><FolderKanban size={16} /><Select aria-label="选择项目" disabled={submitting} value={selectedProject ? projectId : ''} onChange={setProjectId} placeholder="选择项目" options={projects.filter(project => !project.archived).map(project => ({ value: `${project.ownerProfile ?? ''}:${project.id}`, label: project.name, description: `${bots.find(bot => bot.id === project.ownerProfile)?.name ?? project.ownerProfile ?? '未知负责人'} · ${project.primaryPath || '尚无主目录'}` }))} /></div>}
        {contextMode === 'directory' && <label className="home-context-field"><FolderOpen size={16} /><input aria-label="工作目录" disabled={submitting} value={customCwd} onChange={event => setCustomCwd(event.target.value)} placeholder="输入完整目录路径" /></label>}
        <div className="home-destination" aria-live="polite"><span>{selectedBot?.name ?? '待选择 BOT'}<ArrowRight size={12} aria-hidden="true" /><strong>{destination}</strong></span>{destinationPath && <code title={destinationPath}>{contextMode === 'default' ? `当前参考：${destinationPath}` : destinationPath}</code>}{contextMode === 'default' && <small className="home-context-note">发送时使用该 BOT 的最新默认目录。</small>}{contextError && <small>{contextError}</small>}</div>
        {!composerApi && <button className="send-button home-send" onClick={() => void submit()} disabled={!draft.trim() || !selectedBot || submitting} aria-label="开始工作">{submitting ? <LoaderCircle size={17} className="hl-chat-spinner" /> : <ArrowRight size={17} />}</button>}
      </div>
    </div>
    {attention.length > 0 && <section className="home-attention" aria-label="等你处理">{attention.slice(0, 3).map(item => <div className="home-alert" key={item.key}><span className="home-alert-icon" aria-hidden="true"><TriangleAlert size={16} /></span><div><strong>{item.title}</strong><span>{item.detail}</span></div><button type="button" className="ghost-action" onClick={item.onOpen}>查看</button></div>)}{attention.length > 3 && <p className="muted-caption">另有 {attention.length - 3} 项受阻任务，在看板中查看。</p>}</section>}
    {sendError && <div className="hl-chat-error" role="alert"><span>{sendError}</span><button type="button" onClick={() => void submit(lastIntent.current?.text.trim() === draft.trim() ? lastIntent.current : undefined)} disabled={submitting || !draft.trim() && !files.length || !selectedBot}><RotateCcw size={13} /> 重试</button></div>}
    <div className="home-shortcuts"><span className="home-shortcuts-label">{draft.trim() ? '添加到当前输入' : '从一个想法开始'}</span><button disabled={submitting} onClick={() => useSuggestion('帮我梳理一个新项目的执行计划')}><Sparkles size={14} />梳理一个新项目</button><button disabled={submitting} onClick={() => useSuggestion('帮我检查当前项目的进展和下一步')}><FolderKanban size={14} />检查项目进展</button><button disabled={submitting} onClick={() => useSuggestion('帮我总结最近的工作内容')}><MessageSquare size={14} />总结最近工作</button></div>
    <div className="home-lower-grid"><section><div className="section-title-row"><h2>项目快捷入口</h2><span className="muted-caption">项目</span></div><div className="home-project-list">{projects.slice(0, 4).map(project => <button key={`${project.ownerProfile ?? ''}:${project.id}`} onClick={() => onOpenProject(project)}><span className="project-color" style={{ background: project.color }} /><span><strong>{project.name}</strong><small>{project.primaryPath ?? `${project.folders} 个目录`}</small></span><ArrowRight size={15} /></button>)}</div></section><section><div className="section-title-row"><h2>最近会话</h2><span className="muted-caption">全部 BOT</span></div><div className="home-session-list">{recentSessions.slice(0, 4).map(({ bot, session }) => <button key={`${bot.id}:${session.id}`} onClick={() => onOpenSession(bot, session)}><BotAvatar bot={bot} showOnline={false} /><span><strong>{session.title}</strong><small>{bot.name} · {session.preview || '继续这个会话'}</small></span><ArrowRight size={15} /></button>)}</div></section></div>
  </section>
}
