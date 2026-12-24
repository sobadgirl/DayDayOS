import { CheckCircle2, CloudUpload, Loader2, Plus, X } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import {
  createHub,
  fetchHubList,
  notifyHubManagedChange,
  publishProfileToHub,
  publishSkillToHub,
  type HubPublishResult,
  type HubSummary,
} from '../features/hub/service'
import './hub-version-badge.css'

export type HubPublishDialogProps = {
  kind: 'profile' | 'skill'
  profile: string
  skillName?: string
  defaultName?: string
  defaultFolder?: string
  defaultDescription?: string
  boundHubId?: string
  boundAssetId?: string
  boundHubLabel?: string
  localVersion?: string
  onClose: () => void
  onPublished?: (result: HubPublishResult) => Promise<void> | void
}

function suggestNextVersion(localVersion?: string, isBound?: boolean): string {
  if (!isBound) return '0.1.0'
  const clean = (localVersion || '').trim().replace(/^[vV]/, '')
  const match = clean.match(/^(\d+)\.(\d+)\.(\d+)/)
  if (match) return `${Number(match[1])}.${Number(match[2])}.${Number(match[3]) + 1}`
  return clean === '0.1.0' ? '0.1.1' : '0.1.0'
}

function leafName(value?: string): string {
  if (!value) return ''
  const parts = value.replace(/\\/g, '/').split('/').filter(Boolean)
  return parts.at(-1) || value
}

export function HubPublishDialog(props: HubPublishDialogProps) {
  const isBound = Boolean(props.boundHubId && props.boundAssetId)
  const titleId = useId()
  const [hubs, setHubs] = useState<HubSummary[]>([])
  const [hubsLoading, setHubsLoading] = useState(!isBound)
  const [hubsError, setHubsError] = useState('')
  const [selectedHubId, setSelectedHubId] = useState(props.boundHubId || '')
  const [createMode, setCreateMode] = useState(false)
  const [newSlug, setNewSlug] = useState('')
  const [newDisplayName, setNewDisplayName] = useState('')
  const [newVisibility, setNewVisibility] = useState<'private' | 'unlisted' | 'public'>('private')
  const [creatingHub, setCreatingHub] = useState(false)

  const [name, setName] = useState(props.defaultName || (props.kind === 'skill' ? leafName(props.skillName) : props.profile))
  const [folder, setFolder] = useState(props.defaultFolder || '')
  const [description, setDescription] = useState(props.defaultDescription || '')
  const [version, setVersion] = useState(() => suggestNextVersion(props.localVersion, isBound))
  const [changelog, setChangelog] = useState('')

  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<HubPublishResult | null>(null)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting && !creatingHub) {
        event.stopPropagation()
        props.onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [creatingHub, props, submitting])

  useEffect(() => {
    if (isBound) return
    let active = true
    setHubsLoading(true)
    setHubsError('')
    fetchHubList('')
      .then(res => {
        if (!active) return
        if (res.offline) {
          setHubsError(res.error || '当前 Hub 服务离线，暂时无法加载列表。')
          setHubs([])
          return
        }
        const mine = res.mine ?? []
        setHubs(mine)
        if (mine.length === 0) {
          setCreateMode(true)
        } else if (!props.boundHubId || !mine.some(h => h.hub_id === props.boundHubId)) {
          setSelectedHubId(cur => (cur && mine.some(h => h.hub_id === cur) ? cur : mine[0].hub_id))
        }
      })
      .catch(cause => {
        if (!active) return
        setHubsError(cause instanceof Error ? cause.message : '加载 Hub 列表失败。')
      })
      .finally(() => {
        if (active) setHubsLoading(false)
      })
    return () => { active = false }
  }, [isBound, props.boundHubId])

  const handleCreateHub = async () => {
    const slug = newSlug.trim()
    if (!slug) {
      setError('请填写 Hub 标识（slug，如 team-ops）。')
      return
    }
    setCreatingHub(true)
    setError('')
    try {
      const created = await createHub({
        slug,
        display_name: newDisplayName.trim() || slug,
        visibility: newVisibility,
      })
      setHubs(prev => [created, ...prev.filter(h => h.hub_id !== created.hub_id)])
      setSelectedHubId(created.hub_id)
      setCreateMode(false)
      setNewSlug('')
      setNewDisplayName('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '新建 Hub 失败，请重试。')
    } finally {
      setCreatingHub(false)
    }
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (submitting || creatingHub) return
    const targetHubId = isBound ? props.boundHubId! : selectedHubId.trim()
    if (!targetHubId) {
      setError('请先选择或新建一个 Hub。')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      const res = props.kind === 'profile'
        ? await publishProfileToHub(props.profile, {
            hub_id: targetHubId,
            ...(isBound ? {} : { name: name.trim() || props.profile, description: description.trim() }),
            version: version.trim() || undefined,
            changelog: changelog.trim(),
          })
        : await publishSkillToHub(props.profile, props.skillName || '', {
            hub_id: targetHubId,
            folder: folder.trim(),
            ...(isBound ? {} : { description: description.trim() }),
            version: version.trim() || undefined,
            changelog: changelog.trim(),
          })
      setResult(res)
      notifyHubManagedChange()
      await props.onPublished?.(res)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '同步到 Hub 失败，请重试。')
    } finally {
      setSubmitting(false)
    }
  }

  const targetTitle = props.kind === 'profile' ? `同步 BOT「${props.defaultName || props.profile}」到 Hub` : `同步技能「${leafName(props.skillName)}」到 Hub`

  return (
    <div
      className="hb-publish-backdrop"
      role="presentation"
      onMouseDown={event => {
        if (event.target === event.currentTarget && !submitting && !creatingHub) props.onClose()
      }}
    >
      <div className="hb-publish-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="hb-publish-head">
          <h3 id={titleId}><CloudUpload size={15} aria-hidden="true" />{targetTitle}</h3>
          <button
            type="button"
            className="hb-ver-close"
            aria-label="关闭同步对话框"
            disabled={submitting || creatingHub}
            onClick={props.onClose}
          >
            <X size={14} />
          </button>
        </header>

        {result ? (
          <div className="hb-publish-body">
            <div className="hb-publish-success" role="status">
              <CheckCircle2 size={18} aria-hidden="true" />
              <div>
                <strong>{result.created ? '已创建并同步到 Hub' : '已发布新版本到 Hub'}</strong>
                <p>资产 ID：<code>{result.asset_id}</code> · 版本：<code>v{result.version}</code> (r{result.revision})</p>
              </div>
            </div>
            <footer className="hb-publish-actions">
              <button type="button" className="primary-action" onClick={props.onClose}>完成</button>
            </footer>
          </div>
        ) : (
          <form className="hb-publish-body" onSubmit={event => void handleSubmit(event)}>
            {isBound ? (
              <dl className="hb-ver-rows hb-publish-bound">
                <div><dt>目标 Hub</dt><dd>{props.boundHubLabel || props.boundHubId}</dd></div>
                <div><dt>资产 ID</dt><dd><code>{props.boundAssetId}</code></dd></div>
                <div><dt>当前本地版本</dt><dd>{props.localVersion ? `v${props.localVersion}` : '未标记'}</dd></div>
              </dl>
            ) : (
              <section className="hb-publish-section">
                <div className="hb-publish-section-head">
                  <span>选择目标 Hub</span>
                  {!hubsLoading && (
                    <button
                      type="button"
                      className="hb-publish-link"
                      disabled={creatingHub || submitting}
                      onClick={() => { setCreateMode(prev => !prev); setError('') }}
                    >
                      {createMode ? (hubs.length > 0 ? '选择已有 Hub' : '返回列表') : <><Plus size={12} />新建 Hub</>}
                    </button>
                  )}
                </div>

                {hubsLoading ? (
                  <p className="hb-ver-note" role="status"><Loader2 size={12} className="is-spinning" /> 正在读取可用 Hub…</p>
                ) : hubsError ? (
                  <p className="hb-ver-note is-error" role="alert">{hubsError}</p>
                ) : createMode ? (
                  <div className="hb-publish-create-box">
                    <label className="hb-publish-field">
                      <span>Hub 标识（slug）</span>
                      <input
                        value={newSlug}
                        onChange={e => setNewSlug(e.target.value)}
                        placeholder="如 team-ops"
                        autoFocus
                        disabled={creatingHub}
                      />
                    </label>
                    <label className="hb-publish-field">
                      <span>显示名称</span>
                      <input
                        value={newDisplayName}
                        onChange={e => setNewDisplayName(e.target.value)}
                        placeholder="如 运维团队 Hub"
                        disabled={creatingHub}
                      />
                    </label>
                    <label className="hb-publish-field">
                      <span>可见性</span>
                      <select
                        value={newVisibility}
                        onChange={e => setNewVisibility(e.target.value as 'private' | 'unlisted' | 'public')}
                        disabled={creatingHub}
                      >
                        <option value="private">私有（仅成员可见）</option>
                        <option value="unlisted">不公开列表（凭链接/ID 访问）</option>
                        <option value="public">公开（可被发现与订阅）</option>
                      </select>
                    </label>
                    <div className="hb-publish-create-actions">
                      <button type="button" className="primary-action" disabled={creatingHub} onClick={() => void handleCreateHub()}>
                        {creatingHub ? <Loader2 size={12} className="is-spinning" /> : <Plus size={12} />}
                        {creatingHub ? '创建中…' : '创建并选中'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <label className="hb-publish-field">
                    <span className="hb-sr-only">目标 Hub</span>
                    <select
                      aria-label="目标 Hub"
                      value={selectedHubId}
                      onChange={e => setSelectedHubId(e.target.value)}
                      disabled={submitting}
                    >
                      {hubs.map(hub => (
                        <option key={hub.hub_id} value={hub.hub_id}>
                          {hub.display_name || hub.slug}（{hub.slug} · {hub.visibility}）
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </section>
            )}

            {!isBound && props.kind === 'profile' && (
              <label className="hb-publish-field">
                <span>资产名称</span>
                <input value={name} onChange={e => setName(e.target.value)} placeholder={props.profile} disabled={submitting} />
              </label>
            )}

            {props.kind === 'skill' && (
              <label className="hb-publish-field">
                <span>分类目录（folder）</span>
                <input value={folder} onChange={e => setFolder(e.target.value)} placeholder="如 writing 或 ops（可留空）" disabled={submitting} />
              </label>
            )}

            {!isBound && (
              <label className="hb-publish-field">
                <span>简介（可选）</span>
                <input value={description} onChange={e => setDescription(e.target.value)} placeholder="简短说明用途" disabled={submitting} />
              </label>
            )}

            <label className="hb-publish-field">
              <span>版本号</span>
              <input value={version} onChange={e => setVersion(e.target.value)} placeholder="0.1.0" disabled={submitting} />
            </label>

            <label className="hb-publish-field">
              <span>更新说明（可选）</span>
              <textarea
                rows={2}
                value={changelog}
                onChange={e => setChangelog(e.target.value)}
                placeholder="本次变更内容"
                disabled={submitting}
              />
            </label>

            <p className="hb-ver-note">
              {props.kind === 'profile'
                ? '同步时会把资产 ID 写入 config.yaml 的 daydayos-hub.id，并自动排除记忆、会话、密钥及外部软链技能（仅记录技能引用清单）。'
                : '同步时会把资产 ID 写入 ./daydayos-hub.json，保留 agents/openai.yaml，不改动 SKILL.md；若为软链技能则打包其原始目录。'}
            </p>

            {error && <p className="hb-ver-note is-error" role="alert">{error}</p>}

            <footer className="hb-publish-actions">
              <button type="button" className="ghost-action" disabled={submitting || creatingHub} onClick={props.onClose}>取消</button>
              <button
                type="submit"
                className="primary-action"
                disabled={submitting || creatingHub || (!isBound && (createMode || !selectedHubId || hubsLoading || Boolean(hubsError)))}
              >
                {submitting ? <Loader2 size={12} className="is-spinning" /> : <CloudUpload size={12} />}
                {submitting ? '同步中…' : (isBound ? '发布新版本' : '同步到 Hub')}
              </button>
            </footer>
          </form>
        )}
      </div>
    </div>
  )
}
