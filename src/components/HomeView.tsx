import { CommandDestination, profilePicker, resumePicker, type CommandPicker } from '../features/chat-composer/CommandDestination'
import { setMessageTimes } from '../features/chat-composer/message-times'
import { ArrowRight, ChevronDown, FolderKanban, FolderOpen, LoaderCircle, MessageSquare, RotateCcw, Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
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
import { desktopBridge } from '../services/desktop'
import { DirectoryPicker, type DirectoryListing } from './DirectoryPicker'
import { Select } from './ui/Select'
import './workspace.css'
import './home-launcher.css'

export type HomeViewProps = {
  bots: Bot[]
  projects: ProjectItem[]
  recentSessions: Array<{ bot: Bot; session: SessionSummary }>
  defaultBot?: Bot | null
  defaultCwd?: string
  resolveDefaultCwd?: (profile: string) => Promise<string>
  browseDirectory?: (owner: string, path?: string) => Promise<DirectoryListing>
  onStart: (profile: Bot, text: string, cwd?: string, project?: ProjectItem, options?: ChatSendOptions) => void | Promise<void>
  onOpenSession: (bot: Bot, session: SessionSummary) => void
  onOpenProject: (project: ProjectItem) => void
  composerApi?: ComposerApi
  request?: ComposerRequest
}

function shortFolderName(path?: string | null): string {
  const cleaned = (path ?? '').trim().replace(/[\\/]+$/, '')
  if (!cleaned) return ''
  const parts = cleaned.split(/[\\/]/)
  return parts[parts.length - 1] || cleaned
}

function formatRelativeTime(timestamp?: number): string {
  if (!timestamp || !Number.isFinite(timestamp)) return ''
  const ms = timestamp > 1e12 ? timestamp : timestamp * 1000
  const diffSec = Math.floor((Date.now() - ms) / 1000)
  if (diffSec < 60) return '刚刚'
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)} 天前`
  const date = new Date(ms)
  return `${date.getMonth() + 1}月${date.getDate()}日`
}

function projectSubtitle(project: ProjectItem, bots: Bot[]): string {
  const desc = (project.description ?? '').trim()
  if (desc && desc !== 'Hermes project') return desc
  const owner = bots.find(bot => bot.id === project.ownerProfile)?.name ?? project.ownerProfile
  const meta: string[] = []
  if (owner) meta.push(`${owner} 负责`)
  if (project.sessions > 0) meta.push(`${project.sessions} 条对话`)
  else if (project.folders > 0) meta.push(`${project.folders} 个文件夹`)
  return meta.join(' · ') || '进入项目空间'
}

export function HomeView({ bots, projects, recentSessions, defaultBot, defaultCwd, resolveDefaultCwd, browseDirectory, onStart, onOpenSession, onOpenProject, composerApi, request }: HomeViewProps) {
  const [profileId, setProfileId] = useState(defaultBot?.id ?? bots[0]?.id ?? '')
  const [projectId, setProjectId] = useState('')
  const [contextMode, setContextMode] = useState<'default' | 'project' | 'directory'>('default')
  const [customCwd, setCustomCwd] = useState('')
  const [contextOpen, setContextOpen] = useState(false)
  const [pickingFolder, setPickingFolder] = useState(false)
  const [openingPicker, setOpeningPicker] = useState(false)
  const [botCwds, setBotCwds] = useState<Record<string, string>>({})
  const [draftTitle, setDraftTitle] = useState('')
  const [picker, setPicker] = useState<CommandPicker>()
  const runViewCommand = (name: string, arg: string) => {
    if (name === '/profile') {
      const target = bots.find(item => item.id === arg)
      if (target) setProfileId(target.id)
      else setPicker(profilePicker(bots, arg, bot => setProfileId(bot.id)))
    } else if (name === '/resume') {
      if (!selectedBot) throw new Error('请先选择 BOT。')
      const choose = (session: SessionSummary) => onOpenSession(selectedBot, session)
      const rows = recentSessions.filter(row => row.bot.id === selectedBot.id).map(row => row.session)
      const match = rows.find(row => row.id === arg)
      if (match) choose(match)
      else setPicker(resumePicker(rows, arg, choose))
    } else if (name === '/timestamps') setTimeNotice(setMessageTimes(arg))
    else throw new Error('请先在会话中执行这个命令。')
  }
  const [timeNotice, setTimeNotice] = useState('')
  const [draft, setDraft] = useState('')
  const [files, setFiles] = useState<DraftAttachment[]>([])
  const [sendError, setSendError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const lastIntent = useRef<ComposerIntent | undefined>(undefined)
  const submittingRef = useRef(false)
  const composingRef = useRef(false)
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const composerCard = useRef<HTMLDivElement>(null)
  const contextRef = useRef<HTMLDivElement>(null)
  const pickButtonRef = useRef<HTMLButtonElement>(null)

  const selectedBot = bots.find(bot => bot.id === profileId) ?? defaultBot ?? bots[0]
  const activeProjects = useMemo(() => projects.filter(project => !project.archived), [projects])
  const selectedProject = contextMode === 'project'
    ? activeProjects.find(project => `${project.ownerProfile ?? ''}:${project.id}` === projectId)
    : undefined
  const roleDefaultCwd = selectedBot
    ? (botCwds[selectedBot.id] ?? (selectedBot.id === defaultBot?.id ? defaultCwd : undefined))
    : undefined
  const cwd = contextMode === 'project'
    ? selectedProject?.primaryPath || undefined
    : contextMode === 'directory'
      ? customCwd.trim() || undefined
      : undefined
  const contextError = contextMode === 'project'
    ? !selectedProject ? '请先选择一个项目。'
      : !cwd ? '这个项目还没有关联文件夹，请先在项目设置中添加，或切换其他工作目录。' : ''
    : contextMode === 'directory' && !cwd ? '请先选择一个文件夹。' : ''
  const destinationLabel = contextMode === 'project'
    ? selectedProject?.name ?? '选择项目'
    : contextMode === 'directory'
      ? shortFolderName(cwd) || '指定文件夹'
      : '工作目录'
  const destinationPath = cwd ?? (contextMode === 'default' ? roleDefaultCwd : undefined)
  const showContextDrawer = contextOpen || Boolean(contextError)
  const command = useSessionCommand({ profile: selectedBot?.id ?? '', scopeKey: 'home', draft, onChange: setDraft, request })
  const greeting = useMemo(() => {
    const hour = new Date().getHours()
    return hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好'
  }, [])

  useEffect(() => {
    setProfileId(current => bots.some(bot => bot.id === current) ? current : defaultBot?.id ?? bots[0]?.id ?? '')
  }, [bots, defaultBot?.id])
  useEffect(() => { setDraftTitle(''); setSendError(''); lastIntent.current = undefined }, [selectedBot?.id])
  useEffect(() => { setSendError('') }, [contextMode, projectId, customCwd])
  useEffect(() => {
    const id = selectedBot?.id
    if (!id || !resolveDefaultCwd || botCwds[id] !== undefined) return
    if (id === defaultBot?.id && defaultCwd) return
    let active = true
    void resolveDefaultCwd(id).then(
      value => {
        if (active && value) setBotCwds(prev => prev[id] === value ? prev : { ...prev, [id]: value })
      },
      () => undefined
    )
    return () => { active = false }
  }, [selectedBot?.id, resolveDefaultCwd, botCwds])
  useEffect(() => {
    if (!contextOpen) return
    const onPointerDown = (event: MouseEvent) => {
      if (pickingFolder) return
      const target = event.target as HTMLElement | null
      if (!target || contextRef.current?.contains(target) || target.closest('[role="listbox"]') || target.closest('.home-context-pill-wrap') || target.closest('.prj-dir-picker')) return
      setContextOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (pickingFolder) return
      if (event.key === 'Escape') setContextOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [contextOpen, pickingFolder])

  const useSuggestion = (text: string) => {
    setDraft(current => current.trim() ? `${current}\n\n${text}` : text)
    composerCard.current?.querySelector<HTMLElement>('.composer-rich, textarea')?.focus()
  }

  const chooseFolder = async () => {
    if (openingPicker || !selectedBot) return
    const desktop = desktopBridge()
    if (!desktop) {
      if (browseDirectory) setPickingFolder(true)
      return
    }
    setOpeningPicker(true)
    try {
      const initial = customCwd || roleDefaultCwd || undefined
      const result = await desktop.pickFolder(initial)
      if (!result.native) {
        if (browseDirectory) setPickingFolder(true)
      } else if (result.path) {
        setCustomCwd(result.path)
        setContextMode('directory')
        setContextOpen(false)
      }
    } catch {
      if (browseDirectory) setPickingFolder(true)
    } finally {
      setOpeningPicker(false)
    }
  }

  const closePicker = () => {
    setPickingFolder(false)
    pickButtonRef.current?.focus()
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
    const body = intent?.kind === 'message' ? intent.body ?? submittedDraft : submittedDraft
    lastIntent.current = intent
    submittingRef.current = true
    setSubmitting(true)
    setSendError('')
    try {
      const options: ChatSendOptions = {
        ...(draftTitle && { title: draftTitle }),
        ...(intent?.kind === 'command' ? { command: true } : {}),
        ...(intent?.kind === 'skill' ? { skill: true } : {}),
        ...(command.draftModel ? { model: command.draftModel } : {}),
        ...(command.draftReasoning ? { reasoning: command.draftReasoning } : {}),
        ...(command.draftSpeed ? { serviceTier: command.draftSpeed } : {}),
        ...(submittedFiles.length ? { attachments: submittedFiles } : {})
      }
      if (Object.keys(options).length) await onStart(selectedBot, body.trim(), cwd, selectedProject, options)
      else await onStart(selectedBot, body.trim(), cwd, selectedProject)
      setDraftTitle('')
      setDraft(current => current === submittedDraft ? '' : current)
      setFiles(current => current.filter(item => !submittedFiles.includes(item)))
    } catch (cause) {
      setSendError(cause instanceof Error ? cause.message : '无法开始对话，请重试。')
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  const hasCustomContext = contextMode !== 'default'
  const contextPill = (
    <div className="home-context-pill-wrap">
      <button
        type="button"
        className={'home-context-trigger' + (hasCustomContext ? ' is-active' : '')}
        aria-expanded={showContextDrawer}
        aria-label="工作目录"
        title={destinationPath || undefined}
        disabled={submitting}
        onClick={() => setContextOpen(open => !open)}
      >
        {contextMode === 'project'
          ? <span className="home-context-dot" style={{ background: selectedProject?.color || 'var(--accent)' }} aria-hidden="true" />
          : <FolderOpen size={13} aria-hidden="true" />}
        <span>{destinationLabel}</span>
        <ChevronDown size={12} className="home-context-chevron" aria-hidden="true" />
      </button>
      {hasCustomContext && (
        <button
          type="button"
          className="home-context-clear"
          aria-label="恢复默认工作目录"
          title="恢复默认工作目录"
          disabled={submitting}
          onClick={() => { setContextMode('default'); setContextOpen(false) }}
        >
          <X size={12} aria-hidden="true" />
        </button>
      )}
    </div>
  )

  return <section className="home-view page-width home-launcher">
    <div className="home-launcher-inner">
      <div className="home-hero"><h1>{greeting}，今天做点什么？</h1></div>

      <div className="home-composer-card" ref={composerCard}>
        <div className="home-composer-toolbar">
          <label className="composer-select">
            <BotAvatar bot={selectedBot ?? { id: 'daydayos', emoji: '✦' }} size={24} showOnline={false} />
            <Select
              disabled={submitting}
              value={profileId}
              onChange={setProfileId}
              aria-label="选择 BOT"
              options={bots.map(bot => ({ value: bot.id, label: bot.name, description: bot.subtitle || bot.description }))}
            />
          </label>
        </div>

        <SessionCommandStatus command={command} />
        {command.draftModel && <p className="composer-command-notice">新会话模型：{command.draftModel.model} · {command.draftModel.provider}</p>}
        {command.draftReasoning && <p className="composer-command-notice">新会话推理强度：{command.draftReasoning}</p>}

        {draftTitle && <p className="composer-command-notice">新会话标题：{draftTitle}</p>}
        {picker && <CommandDestination picker={picker} onClose={() => setPicker(undefined)} />}
        {timeNotice && <p className="composer-command-notice" role="status">{timeNotice}</p>}
        {composerApi ? (
          <ChatComposer
            attachments={files}
            onAttachmentsChange={setFiles}
            footerLeading={contextPill}
            controls={request && selectedBot ? <ComposerSettings request={request} profile={selectedBot.id} command={command} disabled={submitting} /> : undefined}
            value={draft}
            onChange={setDraft}
            onSubmit={submit} onViewCommand={runViewCommand}
            onStop={() => undefined}
            onNewSession={title => { setDraftTitle(title ?? ''); setDraft(''); command.reset(); setSendError(''); lastIntent.current = undefined }}
            onModelCommand={command.runModel}
            onReasoningCommand={command.runReasoning}
            context={{ profile: selectedBot?.id ?? '', newSession: true, cwd }}
            api={composerApi}
            disabled={!selectedBot || command.uncertain}
            submitting={submitting || command.busy}
            ariaLabel="新的工作任务"
            placeholder="说说你想完成什么，或者直接丢一段想法进来…"
          />
        ) : (
          <>
            <textarea
              ref={composerRef}
              aria-label="新的工作任务"
              value={draft}
              disabled={submitting}
              onChange={event => setDraft(event.target.value)}
              onCompositionStart={() => { composingRef.current = true }}
              onCompositionEnd={() => { composingRef.current = false }}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && !composingRef.current) {
                  event.preventDefault()
                  void submit()
                }
              }}
              placeholder="说说你想完成什么…"
              rows={3}
            />
            <div className="home-composer-fallback-footer">
              {contextPill}
              <button
                className="send-button home-send"
                onClick={() => void submit()}
                disabled={!draft.trim() || !selectedBot || submitting}
                aria-label="开始工作"
              >
                {submitting ? <LoaderCircle size={17} className="hl-chat-spinner" /> : <ArrowRight size={17} />}
              </button>
            </div>
          </>
        )}

        {showContextDrawer && (
          <div className="home-context-drawer" ref={contextRef}>
            <div className="home-context-drawer-head">
              <div className="home-context-modes" role="group" aria-label="工作目录类型">
                {([
                  { value: 'default', label: '默认目录' },
                  { value: 'project', label: '关联项目' },
                  { value: 'directory', label: '指定文件夹' }
                ] as const).map(mode => (
                  <button
                    key={mode.value}
                    type="button"
                    aria-pressed={contextMode === mode.value}
                    disabled={submitting}
                    onClick={() => {
                      setContextMode(mode.value)
                      if (mode.value === 'default') setContextOpen(false)
                    }}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
              {!contextError && (
                <button type="button" className="home-context-done" onClick={() => setContextOpen(false)}>完成</button>
              )}
            </div>

            {contextMode === 'default' && (
              <p className="home-context-note">
                {roleDefaultCwd
                  ? <>当前角色默认目录：<code className="home-context-path" title={roleDefaultCwd}>{roleDefaultCwd}</code></>
                  : <>由「{selectedBot?.name ?? '所选角色'}」的默认目录决定</>}
              </p>
            )}
            {contextMode === 'project' && (
              <div className="home-context-field">
                <FolderKanban size={15} aria-hidden="true" />
                <Select
                  aria-label="选择项目"
                  disabled={submitting}
                  value={selectedProject ? projectId : ''}
                  onChange={next => {
                    setProjectId(next)
                    const picked = activeProjects.find(project => `${project.ownerProfile ?? ''}:${project.id}` === next)
                    if (picked?.primaryPath) setContextOpen(false)
                  }}
                  placeholder="选择项目"
                  options={activeProjects.map(project => ({
                    value: `${project.ownerProfile ?? ''}:${project.id}`,
                    label: project.name,
                    description: `${bots.find(bot => bot.id === project.ownerProfile)?.name ?? project.ownerProfile ?? '未指定负责人'} · ${shortFolderName(project.primaryPath) || '未关联文件夹'}`
                  }))}
                />
              </div>
            )}
            {contextMode === 'directory' && (
              <div className="home-context-picker-row" role="group" aria-label="工作目录">
                <div className="home-context-picked">
                  <FolderOpen size={15} aria-hidden="true" />
                  {customCwd
                    ? <code className="home-context-path" title={customCwd}>{customCwd}</code>
                    : <span>尚未选择文件夹</span>}
                </div>
                <button
                  ref={pickButtonRef}
                  type="button"
                  className="home-context-pick-btn"
                  aria-haspopup="dialog"
                  disabled={submitting || openingPicker || !selectedBot || (!desktopBridge() && !browseDirectory)}
                  onClick={() => void chooseFolder()}
                >
                  {openingPicker ? '正在打开…' : customCwd ? '更换文件夹' : '选择文件夹'}
                </button>
              </div>
            )}
            {contextError && <p className="home-context-error">{contextError}</p>}
          </div>
        )}
      </div>

      {pickingFolder && browseDirectory && selectedBot && (
        <DirectoryPicker
          key={selectedBot.id}
          browse={target => browseDirectory(selectedBot.id, target)}
          initial={customCwd || roleDefaultCwd}
          note="选择这次对话要使用的文件夹（不会移动或删除原有文件）"
          onSelect={folder => {
            setCustomCwd(folder)
            setContextMode('directory')
            setContextOpen(false)
            closePicker()
          }}
          onCancel={closePicker}
        />
      )}

      {sendError && (
        <div className="hl-chat-error home-send-error" role="alert">
          <span>{sendError}</span>
          <button
            type="button"
            onClick={() => void submit(lastIntent.current?.text.trim() === draft.trim() ? lastIntent.current : undefined)}
            disabled={submitting || !draft.trim() && !files.length || !selectedBot}
          >
            <RotateCcw size={13} /> 重试
          </button>
        </div>
      )}

      <div className="home-shortcuts">
        {draft.trim() && <span className="home-shortcuts-label">追加：</span>}
        <button type="button" disabled={submitting} onClick={() => useSuggestion('帮我梳理一个新项目的执行计划')}>
          <Sparkles size={13} aria-hidden="true" /><span>梳理一个新项目</span>
        </button>
        <button type="button" disabled={submitting} onClick={() => useSuggestion('帮我检查当前项目的进展和下一步')}>
          <FolderKanban size={13} aria-hidden="true" /><span>检查项目进展</span>
        </button>
        <button type="button" disabled={submitting} onClick={() => useSuggestion('帮我总结最近的工作内容')}>
          <MessageSquare size={13} aria-hidden="true" /><span>总结最近工作</span>
        </button>
      </div>

      <div className="home-lower-grid">
        <section>
          <div className="home-section-head">
            <h2>常用项目</h2>
            {activeProjects.length > 0 && <span>{activeProjects.length}</span>}
          </div>
          {activeProjects.length > 0 ? (
            <div className="home-project-list">
              {activeProjects.slice(0, 4).map(project => (
                <button
                  type="button"
                  key={`${project.ownerProfile ?? ''}:${project.id}`}
                  onClick={() => onOpenProject(project)}
                  title={project.primaryPath || undefined}
                >
                  <span
                    className="home-project-icon"
                    style={{ '--prj-color': project.color || 'var(--accent)' } as CSSProperties}
                    aria-hidden="true"
                  >
                    <FolderKanban size={16} />
                  </span>
                  <span className="home-row-copy">
                    <strong>{project.name}</strong>
                    <small>{projectSubtitle(project, bots)}</small>
                  </span>
                  <ArrowRight size={14} className="home-row-arrow" aria-hidden="true" />
                </button>
              ))}
            </div>
          ) : (
            <p className="home-empty-hint">还没有项目，可以直接在上方开始对话</p>
          )}
        </section>

        <section>
          <div className="home-section-head">
            <h2>最近对话</h2>
            {recentSessions.length > 0 && <span>{recentSessions.length}</span>}
          </div>
          {recentSessions.length > 0 ? (
            <div className="home-session-list">
              {recentSessions.slice(0, 4).map(({ bot, session }) => {
                const when = formatRelativeTime(session.lastActive || session.startedAt)
                return (
                  <button
                    type="button"
                    key={`${bot.id}:${session.id}`}
                    onClick={() => onOpenSession(bot, session)}
                  >
                    <BotAvatar bot={bot} size={34} showOnline={false} />
                    <span className="home-row-copy">
                      <span className="home-row-title-line">
                        <strong>{session.title}</strong>
                        {when && <time>{when}</time>}
                      </span>
                      <small>{bot.name} · {session.preview || '继续对话'}</small>
                    </span>
                    <ArrowRight size={14} className="home-row-arrow" aria-hidden="true" />
                  </button>
                )
              })}
            </div>
          ) : (
            <p className="home-empty-hint">还没有最近对话，在上方输入想法即可开始</p>
          )}
        </section>
      </div>
    </div>
  </section>
}
