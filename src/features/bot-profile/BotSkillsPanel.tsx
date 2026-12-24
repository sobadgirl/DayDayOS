import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, BookOpen, Braces, CheckCircle2, ChevronRight, CloudUpload, LockKeyhole, Power, Search, ShieldCheck } from 'lucide-react'
import { SkillFileWorkspace } from './SkillFileWorkspace'
import { HubPublishDialog } from '../../components/HubPublishDialog'
import { HubVersionPopoverButton, skillPopoverProps } from '../../components/HubVersionBadge'
import type { HubManagedSkillStatus } from '../hub/service'
import type { BotProfileManagementApi, BotSkill } from './types'
import { messageOf, useResource } from './useResource'

const sourceLabels = { agent: '本地 / BOT 创建', bundled: '内置', external: '外部目录', hub: '技能库安装' }
const skillTitle = (name: string) => name.split('/').filter(Boolean).at(-1) || name

function SkillMark({ skill }: { skill: BotSkill }) {
  return <span className="hl-bot-skill-mark" aria-hidden="true"><Braces size={21} /><small>{skillTitle(skill.name).slice(0, 2).toLocaleUpperCase()}</small></span>
}

function SkillDetail({ api, profile, skill, canDiscard, onDirtyChange, hubSkill, hubLoggedIn, hubOffline, onHubRefresh, onPublish }: { api: BotProfileManagementApi; profile: string; skill: BotSkill; canDiscard: () => boolean; onDirtyChange: (dirty: boolean) => void; hubSkill?: HubManagedSkillStatus; hubLoggedIn?: boolean; hubOffline?: boolean; onHubRefresh?: () => Promise<void> | void; onPublish: (skill: BotSkill) => void }) {
  const load = useCallback(() => api.getSkillDocument(profile, skill.name), [api, profile, skill.name])
  const resource = useResource(`${profile}:${skill.name}`, load)
  return <div className="hl-bot-skill-detail">
    <header className="hl-bot-skill-hero">
      <SkillMark skill={skill} />
      <div className="hl-bot-skill-hero-copy">
        <div className="hl-bot-skill-hero-title"><h3>{skillTitle(skill.name)}</h3><span><CheckCircle2 size={13} />已安装</span></div>
        <p className="hl-bot-skill-path">{skill.name}</p>
        <div className="hl-bot-skill-facts">
          <span className={skill.enabled ? 'is-positive' : 'is-muted'}><Power size={12} />{skill.enabled ? '已启用' : '已停用'}</span>
          <span><ShieldCheck size={12} />{skill.locked ? '已保护，BOT不能修改' : '允许BOT修改'}</span>
          {skill.category && <span>{skill.category}</span>}
          {skill.provenance && <span>{sourceLabels[skill.provenance]}</span>}
          {skill.usage !== undefined && <span>活动 {skill.usage} 次</span>}
          {hubSkill && <HubVersionPopoverButton {...skillPopoverProps(profile, hubSkill, { loggedIn: hubLoggedIn, offline: hubOffline, onRefresh: onHubRefresh })} />}
          <button
            type="button"
            className="hb-publish-btn"
            disabled={!hubLoggedIn}
            title={!hubLoggedIn ? '请先在左侧 Hub 页面登录账号' : (hubSkill?.asset_id ? '发布技能新版本到 Hub' : '选择或新建 Hub 并同步此技能')}
            onClick={() => onPublish(skill)}
          >
            <CloudUpload size={11} aria-hidden="true" />
            <span>同步到 Hub</span>
          </button>
        </div>
      </div>
    </header>
    <p className="hl-bot-skill-description">{skill.description || '暂无技能描述。'}</p>
    {resource.loading && <p role="status">正在读取技能内容…</p>}
    {resource.error && <div className="hl-chat-error" role="alert"><span>{resource.error}</span><button type="button" onClick={resource.retry}>重试</button></div>}
    {(resource.value?.document.skillFileFallback || skill.provenance === 'external') && <p role="note">这是外部或链接目录中的技能。文件树显示并编辑的是原始目录，保存会影响该目录的其他使用者；链接目录的保护开关可能受当前 Hermes 版本限制。</p>}
    {resource.value && <SkillFileWorkspace
      key={`${profile}:${skill.name}:${resource.value.document.path}`}
      api={api} profile={profile} skill={skill} document={resource.value.document} initialFile={resource.value.file}
      canDiscard={canDiscard} onDirtyChange={onDirtyChange}
    />}
  </div>
}

export function BotSkillsPanel({ api, profile, canDiscard, onDirtyChange, hubSkills, hubLoggedIn, hubOffline, onHubRefresh }: {
  api: BotProfileManagementApi; profile: string; canDiscard: () => boolean; onDirtyChange: (dirty: boolean) => void
  hubSkills?: Record<string, HubManagedSkillStatus>; hubLoggedIn?: boolean; hubOffline?: boolean; onHubRefresh?: () => Promise<void> | void
}) {
  const load = useCallback(() => api.listSkills(profile), [api, profile])
  const resource = useResource(profile, load)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [selectedName, select] = useState<string>()
  const [overrides, setOverrides] = useState<Record<string, Partial<BotSkill>>>({})
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const [publishTarget, setPublishTarget] = useState<BotSkill | null>(null)
  const mounted = useRef(false)
  const busy = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const skills = (resource.value ?? []).map(skill => ({ ...skill, ...overrides[skill.name] }))
  const selected = skills.find(skill => skill.name === selectedName)
  const categories = [...new Set(skills.map(skill => skill.category).filter(Boolean))].sort((left, right) => left.localeCompare(right, 'zh-CN'))
  const filtered = skills.filter(skill => (category === 'all' || skill.category === category)
    && `${skill.name} ${skill.description} ${skill.category}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
  const changeFlag = async (skill: BotSkill, flag: 'enabled' | 'locked') => {
    if (busy.current) return
    busy.current = true; setPending(skill.name); setError('')
    try {
      if (flag === 'enabled') await api.setSkillEnabled(profile, skill.name, !skill.enabled)
      else await api.setSkillLocked(profile, skill.name, !skill.locked)
      if (mounted.current) setOverrides(current => ({ ...current, [skill.name]: { ...current[skill.name], [flag]: !skill[flag] } }))
    } catch (cause) { if (mounted.current) setError(messageOf(cause)) }
    finally { busy.current = false; if (mounted.current) setPending('') }
  }
  const openDetail = (name: string) => {
    if (canDiscard()) select(name)
  }
  const closeDetail = () => {
    if (canDiscard()) select(undefined)
  }
  const flagActions = (skill: BotSkill) => <div className="hl-bot-skill-actions">
    <button type="button" aria-label={`${skill.enabled ? '停用' : '启用'}技能 ${skill.name}`} aria-pressed={skill.enabled} disabled={Boolean(pending)} onClick={() => void changeFlag(skill, 'enabled')}><Power size={13} />{skill.enabled ? '已启用' : '已停用'}</button>
    <button type="button" aria-label={`${skill.locked ? '取消保护' : '保护'}技能 ${skill.name}`} aria-pressed={skill.locked} disabled={Boolean(pending)} onClick={() => void changeFlag(skill, 'locked')}><LockKeyhole size={13} />{skill.locked ? '已保护' : '允许BOT修改'}</button>
  </div>
  return <section className="hl-bot-management" aria-label="BOT 技能">
    <div className="hl-bot-panel-heading"><div><h2>技能 <small>{skills.length}</small></h2><p>启用决定 BOT 是否使用技能；保护仅阻止 BOT 修改，仍可由你编辑。</p></div></div>
    <label className="hl-bot-skill-search"><Search size={16} /><input aria-label="搜索技能" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索名称、描述或分类" /></label>
    {!selected && <nav className="hl-bot-skill-filters" aria-label="按技能分类筛选"><button type="button" aria-pressed={category === 'all'} onClick={() => setCategory('all')}>全部</button>{categories.map(item => <button type="button" key={item} aria-pressed={category === item} onClick={() => setCategory(item)}>{item}</button>)}</nav>}
    {(error || resource.error) && <div className="hl-chat-error" role="alert"><span>{error || resource.error}</span>{resource.error && <button type="button" onClick={resource.retry}>重试</button>}</div>}
    {resource.loading
      ? <p role="status">正在读取技能…</p>
      : selected
        ? <div className="hl-bot-detail-grid hl-bot-skills-grid">
            <aside className="hl-bot-skill-detail-nav">
              <button type="button" className="ghost-action hl-bot-skill-back" onClick={closeDetail}><ArrowLeft size={14} />全部技能</button>
              <div className="hl-bot-skill-list" aria-label="技能清单">{filtered.map(skill => <article key={skill.name} className={selected.name === skill.name ? 'selected' : ''}>
                <button type="button" className="hl-bot-skill-select" aria-label={`查看技能 ${skill.name}`} aria-pressed={selected.name === skill.name} onClick={() => { if (selected.name !== skill.name) openDetail(skill.name) }}><strong>{skillTitle(skill.name)}</strong><small>{skill.description || skill.category || '暂无描述'}</small></button>
                {flagActions(skill)}
              </article>)}{!filtered.length && <p>没有匹配的技能。</p>}</div>
            </aside>
            <SkillDetail key={`${profile}:${selected.name}`} api={api} profile={profile} skill={selected} canDiscard={canDiscard} onDirtyChange={onDirtyChange} hubSkill={hubSkills?.[selected.name]} hubLoggedIn={hubLoggedIn} hubOffline={hubOffline} onHubRefresh={onHubRefresh} onPublish={setPublishTarget} />
          </div>
        : <div className="hl-bot-skill-cards" aria-label="技能清单">
            {filtered.map(skill => <article key={skill.name} className="hl-bot-skill-card">
              <header>
                <SkillMark skill={skill} />
                <div className="hl-bot-skill-card-title"><strong>{skillTitle(skill.name)}</strong><small>{skill.name}</small></div>
                <span className={'hl-bot-skill-card-status' + (skill.enabled ? ' is-positive' : '')}>{skill.enabled ? '已启用' : '已停用'}</span>
              </header>
              <p>{skill.description || '暂无技能描述。'}</p>
              <div className="hl-bot-skill-card-meta">
                <span><BookOpen size={13} />{skill.category || '未分类'}</span>
                {skill.provenance && <span>{sourceLabels[skill.provenance]}</span>}
                {skill.usage !== undefined && <span>{skill.usage} 次使用</span>}
                {hubSkills?.[skill.name] && <HubVersionPopoverButton {...skillPopoverProps(profile, hubSkills[skill.name], { loggedIn: hubLoggedIn, offline: hubOffline, onRefresh: onHubRefresh })} compact />}
              </div>
              <footer>
                {flagActions(skill)}
                <button
                  type="button"
                  className="hb-skill-publish-btn"
                  aria-label={`同步技能 ${skill.name} 到 Hub`}
                  disabled={!hubLoggedIn}
                  title={!hubLoggedIn ? '请先在左侧 Hub 页面登录账号' : (hubSkills?.[skill.name]?.asset_id ? '发布技能新版本到 Hub' : '选择或新建 Hub 并同步此技能')}
                  onClick={() => setPublishTarget(skill)}
                >
                  <CloudUpload size={12} aria-hidden="true" />
                  <span>同步到 Hub</span>
                </button>
                <button type="button" className="hl-bot-skill-details" aria-label={`查看技能 ${skill.name}`} onClick={() => openDetail(skill.name)}>查看详情<ChevronRight size={14} /></button>
              </footer>
            </article>)}{!filtered.length && <p className="hl-bot-skill-empty">{skills.length ? '没有匹配的技能。' : '这个 BOT 暂无已安装技能。'}</p>}
          </div>}
    {publishTarget && <HubPublishDialog
      kind="skill"
      profile={profile}
      skillName={publishTarget.name}
      defaultFolder={hubSkills?.[publishTarget.name]?.folder || publishTarget.category || ''}
      defaultDescription={publishTarget.description || ''}
      boundHubId={hubSkills?.[publishTarget.name]?.hub_id || undefined}
      boundAssetId={hubSkills?.[publishTarget.name]?.asset_id || undefined}
      boundHubLabel={hubSkills?.[publishTarget.name]?.hub_display_name || hubSkills?.[publishTarget.name]?.hub_slug || hubSkills?.[publishTarget.name]?.hub_id || undefined}
      localVersion={hubSkills?.[publishTarget.name]?.local_version || undefined}
      onClose={() => setPublishTarget(null)}
      onPublished={() => onHubRefresh?.()}
    />}
  </section>
}
