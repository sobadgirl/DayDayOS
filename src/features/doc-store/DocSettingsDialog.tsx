import { useEffect, useRef, useState } from 'react'
import {
  getDocSettings,
  resetDocSettings,
  saveDocSettings,
  type DocSettingsResponse,
  type DocTarget,
  type IndexFtsTypeKey,
  type IndexSettings,
  type VectorKindOrderKey,
  type VectorOverLimitMode,
  type VectorSettings,
  type VectorSortWithin,
  type VectorTypeKey,
} from './service'
import '../session-management/session-management.css'
import './doc-store.css'

export type DocSettingsDialogProps = {
  target: DocTarget
  section: 'index' | 'vector'
  onClose: () => void
  onSaved?: (next: DocSettingsResponse) => void
}

const FTS_TYPE_OPTIONS: { key: IndexFtsTypeKey; label: string }[] = [
  { key: 'md', label: 'MD 文档' },
  { key: 'txt', label: 'TXT' },
  { key: 'word', label: 'Word (.docx)' },
  { key: 'ppt', label: 'PPT (.pptx)' },
  { key: 'pdf', label: 'PDF' },
]

const VECTOR_TYPE_OPTIONS: { key: VectorTypeKey; label: string }[] = [
  { key: 'md', label: 'MD 文档' },
  { key: 'txt', label: 'TXT' },
  { key: 'word', label: 'Word (.docx)' },
  { key: 'ppt', label: 'PPT (.pptx)' },
  { key: 'pdf', label: 'PDF（默认不限页数）' },
  { key: 'image', label: '图片' },
  { key: 'audio', label: '音频' },
  { key: 'video', label: '视频' },
]

const TYPE_ORDER_PRESETS: { key: string; label: string; order: VectorKindOrderKey[] }[] = [
  { key: 'text', label: '文档优先', order: ['text', 'image', 'pdf', 'audio', 'video'] },
  { key: 'image', label: '图片优先', order: ['image', 'text', 'pdf', 'audio', 'video'] },
  { key: 'pdf', label: 'PDF 优先', order: ['pdf', 'text', 'image', 'audio', 'video'] },
  { key: 'video', label: '视频优先', order: ['video', 'audio', 'image', 'text', 'pdf'] },
]

const KIND_ORDER_LABEL: Record<VectorKindOrderKey, string> = {
  text: '文档',
  image: '图片',
  pdf: 'PDF',
  audio: '音频',
  video: '视频',
}

const SORT_WITHIN_OPTIONS: { value: VectorSortWithin; label: string }[] = [
  { value: 'mtime_desc', label: '最近修改优先' },
  { value: 'size_asc', label: '小文件优先' },
  { value: 'path_asc', label: '按路径顺序' },
]

const OVER_LIMIT_OPTIONS: { value: VectorOverLimitMode; label: string }[] = [
  { value: 'skip', label: '跳过' },
  { value: 'truncate', label: '仅索引前 N 分钟' },
  { value: 'unlimited', label: '不限' },
]

const sameOrder = (a: VectorKindOrderKey[], b: VectorKindOrderKey[]) =>
  a.length === b.length && a.every((item, idx) => item === b[idx])

const splitLines = (value: string) =>
  value.split(/\r?\n/).map(line => line.trim()).filter(Boolean)

const toggleInList = <T extends string>(list: T[], key: T, checked: boolean): T[] => {
  if (checked) return list.includes(key) ? list : [...list, key]
  return list.filter(item => item !== key)
}

type IndexDraft = {
  autoRun: boolean
  autoStamp: boolean
  ftsTypes: IndexFtsTypeKey[]
  excludeDirs: string
  extraStampExcludes: string
}

type VectorDraft = {
  autoRun: boolean
  types: VectorTypeKey[]
  typeOrder: VectorKindOrderKey[]
  sortWithin: VectorSortWithin
  maxVideoMinutes: string
  videoOverLimit: VectorOverLimitMode
  maxVideoMB: string
  videoWindowSec: 30 | 60
  maxAudioMinutes: string
  audioOverLimit: VectorOverLimitMode
  maxAudioMB: string
  maxPdfPages: string
  minImagePx: string
  excludeDirs: string
}

const toIndexDraft = (s: IndexSettings): IndexDraft => ({
  autoRun: s.autoRun,
  autoStamp: s.autoStamp,
  ftsTypes: [...s.ftsTypes],
  excludeDirs: s.excludeDirs.join('\n'),
  extraStampExcludes: s.extraStampExcludes.join('\n'),
})

const toVectorDraft = (s: VectorSettings): VectorDraft => ({
  autoRun: s.autoRun,
  types: [...s.types],
  typeOrder: [...s.typeOrder],
  sortWithin: s.sortWithin,
  maxVideoMinutes: s.maxVideoMinutes === null ? '' : String(s.maxVideoMinutes),
  videoOverLimit: s.videoOverLimit,
  maxVideoMB: s.maxVideoMB === null ? '' : String(s.maxVideoMB),
  videoWindowSec: s.videoWindowSec,
  maxAudioMinutes: s.maxAudioMinutes === null ? '' : String(s.maxAudioMinutes),
  audioOverLimit: s.audioOverLimit,
  maxAudioMB: s.maxAudioMB === null ? '' : String(s.maxAudioMB),
  maxPdfPages: s.maxPdfPages === null ? '' : String(s.maxPdfPages),
  minImagePx: String(s.minImagePx),
  excludeDirs: s.excludeDirs.join('\n'),
})

function parseNullablePositive(raw: string, label: string, integer = false): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = raw.trim()
  if (!trimmed) return { ok: true, value: null }
  const n = Number(trimmed)
  if (!Number.isFinite(n) || n <= 0 || (integer && !Number.isInteger(n))) {
    return { ok: false, error: integer ? `${label}需为正整数，或留空表示不限。` : `${label}需大于 0，或留空表示不限。` }
  }
  return { ok: true, value: n }
}

export function DocSettingsDialog({ target, section, onClose, onSaved }: DocSettingsDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [data, setData] = useState<DocSettingsResponse | undefined>(undefined)
  const [indexDraft, setIndexDraft] = useState<IndexDraft | undefined>(undefined)
  const [vectorDraft, setVectorDraft] = useState<VectorDraft | undefined>(undefined)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const title = section === 'index' ? '文件索引设置' : '语义索引设置'
  const hasLocal = Boolean(data?.hasLocalOverride[section])

  const applyResponse = (next: DocSettingsResponse) => {
    setData(next)
    setIndexDraft(toIndexDraft(next.effective.index))
    setVectorDraft(toVectorDraft(next.effective.vector))
  }

  useEffect(() => {
    const node = dialog.current
    if (!node) return
    if (typeof node.showModal === 'function') { if (!node.open) node.showModal() }
    else node.setAttribute('open', '')
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    setNotice('')
    getDocSettings(target, controller.signal)
      .then(next => {
        if (controller.signal.aborted) return
        applyResponse(next)
      })
      .catch(cause => {
        if (controller.signal.aborted) return
        setError(cause instanceof Error ? cause.message : '未能读取索引设置。')
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [target.projectId, target.owner])

  const buildPatch = (): { ok: true; patch: Partial<IndexSettings | VectorSettings> } | { ok: false; error: string } => {
    if (section === 'index') {
      if (!indexDraft) return { ok: false, error: '设置尚未加载完成。' }
      return {
        ok: true,
        patch: {
          autoRun: indexDraft.autoRun,
          autoStamp: indexDraft.autoStamp,
          ftsTypes: indexDraft.ftsTypes,
          excludeDirs: splitLines(indexDraft.excludeDirs),
          extraStampExcludes: splitLines(indexDraft.extraStampExcludes),
        } satisfies IndexSettings,
      }
    }

    if (!vectorDraft) return { ok: false, error: '设置尚未加载完成。' }
    const maxVideoMin = parseNullablePositive(vectorDraft.maxVideoMinutes, '视频时长上限')
    if (!maxVideoMin.ok) return maxVideoMin
    const maxVideoMB = parseNullablePositive(vectorDraft.maxVideoMB, '视频大小上限')
    if (!maxVideoMB.ok) return maxVideoMB
    const maxAudioMin = parseNullablePositive(vectorDraft.maxAudioMinutes, '音频时长上限')
    if (!maxAudioMin.ok) return maxAudioMin
    const maxAudioMB = parseNullablePositive(vectorDraft.maxAudioMB, '音频大小上限')
    if (!maxAudioMB.ok) return maxAudioMB
    const maxPdfPages = parseNullablePositive(vectorDraft.maxPdfPages, 'PDF 页数上限', true)
    if (!maxPdfPages.ok) return maxPdfPages
    const minPxRaw = vectorDraft.minImagePx.trim()
    const minImagePx = minPxRaw === '' ? 0 : Number(minPxRaw)
    if (!Number.isFinite(minImagePx) || minImagePx < 0 || !Number.isInteger(minImagePx)) {
      return { ok: false, error: '图片最小边长需为非负整数。' }
    }
    return {
      ok: true,
      patch: {
        autoRun: vectorDraft.autoRun,
        types: vectorDraft.types,
        typeOrder: vectorDraft.typeOrder,
        sortWithin: vectorDraft.sortWithin,
        maxVideoMinutes: maxVideoMin.value,
        videoOverLimit: vectorDraft.videoOverLimit,
        maxVideoMB: maxVideoMB.value,
        videoWindowSec: vectorDraft.videoWindowSec,
        maxAudioMinutes: maxAudioMin.value,
        audioOverLimit: vectorDraft.audioOverLimit,
        maxAudioMB: maxAudioMB.value,
        maxPdfPages: maxPdfPages.value,
        minImagePx,
        excludeDirs: splitLines(vectorDraft.excludeDirs),
      } satisfies VectorSettings,
    }
  }

  const handleSave = async (targetScope: 'local' | 'project') => {
    const built = buildPatch()
    if (!built.ok) {
      setError(built.error)
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const next = await saveDocSettings(target, section, built.patch, targetScope)
      applyResponse(next)
      onSaved?.(next)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存设置失败。')
    } finally {
      setSaving(false)
    }
  }

  const handleReset = async () => {
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const next = await resetDocSettings(target, section)
      applyResponse(next)
      onSaved?.(next)
      setNotice('已恢复项目默认设置。')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '恢复项目默认失败。')
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog
      ref={dialog}
      className="sm-dialog sm-native doc-settings-dialog"
      aria-label={title}
      onCancel={event => { event.preventDefault(); if (!saving) onClose() }}
    >
      <div className="doc-settings-shell">
        <header className="doc-settings-head">
          <div>
            <h2>{title}</h2>
            {data && (
              <span className={`doc-settings-scope${hasLocal ? ' is-local' : ''}`}>
                {hasLocal ? '当前生效：本机个性化（~/.daydayos）' : '当前生效：项目默认（.daydayos/config.yaml）'}
              </span>
            )}
          </div>
        </header>

        <div className="doc-settings-body">
          {loading && <p role="status" className="doc-settings-note">正在读取设置…</p>}

          {!loading && section === 'index' && indexDraft && (
            <>
              <fieldset className="doc-settings-group">
                <legend>运行行为</legend>
                <label className="doc-settings-check">
                  <input
                    type="checkbox"
                    checked={indexDraft.autoRun}
                    onChange={e => setIndexDraft({ ...indexDraft, autoRun: e.target.checked })}
                  />
                  <span>自动运行文件索引</span>
                </label>
                <label className="doc-settings-check">
                  <input
                    type="checkbox"
                    checked={indexDraft.autoStamp}
                    onChange={e => setIndexDraft({ ...indexDraft, autoStamp: e.target.checked })}
                  />
                  <span>自动补齐文档 _id</span>
                </label>
              </fieldset>

              <fieldset className="doc-settings-group">
                <legend>全文索引类型</legend>
                <div className="doc-settings-check-grid">
                  {FTS_TYPE_OPTIONS.map(opt => (
                    <label key={opt.key} className="doc-settings-check">
                      <input
                        type="checkbox"
                        checked={indexDraft.ftsTypes.includes(opt.key)}
                        onChange={e => setIndexDraft({ ...indexDraft, ftsTypes: toggleInList(indexDraft.ftsTypes, opt.key, e.target.checked) })}
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset className="doc-settings-group">
                <legend>排除规则</legend>
                <label className="doc-settings-field" htmlFor="doc-idx-exclude-dirs">
                  <span>额外排除目录</span>
                  <textarea
                    id="doc-idx-exclude-dirs"
                    rows={3}
                    placeholder="每行一个相对目录名，例如 归档资料"
                    value={indexDraft.excludeDirs}
                    onChange={e => setIndexDraft({ ...indexDraft, excludeDirs: e.target.value })}
                  />
                </label>
                <label className="doc-settings-field" htmlFor="doc-idx-stamp-excludes">
                  <span>额外跳过补号的文件名</span>
                  <textarea
                    id="doc-idx-stamp-excludes"
                    rows={3}
                    placeholder="每行一个文件名，例如 模板.md"
                    value={indexDraft.extraStampExcludes}
                    onChange={e => setIndexDraft({ ...indexDraft, extraStampExcludes: e.target.value })}
                  />
                </label>
                {data?.builtinExcludes && (
                  <details className="doc-settings-builtin">
                    <summary>查看 DayDayOS 内置默认排除清单（自动生效）</summary>
                    <dl className="doc-settings-builtin-grid">
                      <dt>目录</dt>
                      <dd>隐藏目录（`.` 开头）、{data.builtinExcludes.dirs.join('、')}</dd>
                      <dt>文件</dt>
                      <dd>隐藏文件（`.` 开头）、{data.builtinExcludes.files.join('、')}</dd>
                      <dt>后缀</dt>
                      <dd>{data.builtinExcludes.suffixes.join('、')}</dd>
                      <dt>跳过补号</dt>
                      <dd>{data.builtinExcludes.stampStems.join('、')}</dd>
                      <dt>敏感凭据</dt>
                      <dd>{[...data.builtinExcludes.sensitiveParts, ...data.builtinExcludes.sensitiveNames, ...data.builtinExcludes.sensitiveSuffixes, '.env*'].join('、')}</dd>
                    </dl>
                  </details>
                )}
              </fieldset>
            </>
          )}

          {!loading && section === 'vector' && vectorDraft && (
            <>
              <fieldset className="doc-settings-group">
                <legend>运行行为</legend>
                <label className="doc-settings-check">
                  <input
                    type="checkbox"
                    checked={vectorDraft.autoRun}
                    onChange={e => setVectorDraft({ ...vectorDraft, autoRun: e.target.checked })}
                  />
                  <span>打开项目后自动启动语义索引</span>
                </label>
              </fieldset>

              <fieldset className="doc-settings-group">
                <legend>索引文件类型</legend>
                <div className="doc-settings-check-grid">
                  {VECTOR_TYPE_OPTIONS.map(opt => (
                    <label key={opt.key} className="doc-settings-check">
                      <input
                        type="checkbox"
                        checked={vectorDraft.types.includes(opt.key)}
                        onChange={e => setVectorDraft({ ...vectorDraft, types: toggleInList(vectorDraft.types, opt.key, e.target.checked) })}
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset className="doc-settings-group">
                <legend>类型处理顺序</legend>
                <div className="doc-settings-chips">
                  {TYPE_ORDER_PRESETS.map(preset => {
                    const active = sameOrder(vectorDraft.typeOrder, preset.order)
                    return (
                      <button
                        key={preset.key}
                        type="button"
                        className={`doc-settings-chip${active ? ' is-active' : ''}`}
                        aria-pressed={active}
                        onClick={() => setVectorDraft({ ...vectorDraft, typeOrder: [...preset.order] })}
                      >
                        {preset.label}
                      </button>
                    )
                  })}
                </div>
                <p className="doc-settings-hint">当前顺序：{vectorDraft.typeOrder.map(k => KIND_ORDER_LABEL[k]).join(' → ')}</p>

                <div className="doc-settings-subhead">同类型内顺序</div>
                <div className="doc-settings-pills" role="radiogroup" aria-label="同类型内顺序">
                  {SORT_WITHIN_OPTIONS.map(opt => {
                    const active = vectorDraft.sortWithin === opt.value
                    return (
                      <label key={opt.value} className={`doc-settings-pill${active ? ' is-active' : ''}`}>
                        <input
                          type="radio"
                          name="doc-vector-sort-within"
                          value={opt.value}
                          checked={active}
                          onChange={() => setVectorDraft({ ...vectorDraft, sortWithin: opt.value })}
                        />
                        <span>{opt.label}</span>
                      </label>
                    )
                  })}
                </div>
              </fieldset>

              <fieldset className="doc-settings-group">
                <legend>算力限制与跳过规则</legend>
                <div className="doc-settings-rule-block">
                  <div className="doc-settings-subhead">视频</div>
                  <div className="doc-settings-rule-grid">
                    <label className="doc-settings-field" htmlFor="doc-vec-video-min">
                      <span>时长上限（分钟）</span>
                      <input
                        id="doc-vec-video-min"
                        type="number"
                        min={1}
                        step="any"
                        placeholder="不限"
                        value={vectorDraft.maxVideoMinutes}
                        onChange={e => setVectorDraft({ ...vectorDraft, maxVideoMinutes: e.target.value })}
                      />
                    </label>
                    <label className="doc-settings-field" htmlFor="doc-vec-video-over">
                      <span>超限时</span>
                      <select
                        id="doc-vec-video-over"
                        value={vectorDraft.videoOverLimit}
                        onChange={e => setVectorDraft({ ...vectorDraft, videoOverLimit: e.target.value as VectorOverLimitMode })}
                      >
                        {OVER_LIMIT_OPTIONS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                      </select>
                    </label>
                    <label className="doc-settings-field" htmlFor="doc-vec-video-mb">
                      <span>大小上限（MB）</span>
                      <input
                        id="doc-vec-video-mb"
                        type="number"
                        min={1}
                        step="any"
                        placeholder="不限"
                        value={vectorDraft.maxVideoMB}
                        onChange={e => setVectorDraft({ ...vectorDraft, maxVideoMB: e.target.value })}
                      />
                    </label>
                    <label className="doc-settings-field" htmlFor="doc-vec-video-win">
                      <span>切片窗口</span>
                      <select
                        id="doc-vec-video-win"
                        value={vectorDraft.videoWindowSec}
                        onChange={e => setVectorDraft({ ...vectorDraft, videoWindowSec: Number(e.target.value) === 60 ? 60 : 30 })}
                      >
                        <option value={30}>30 秒/段</option>
                        <option value={60}>60 秒/段</option>
                      </select>
                    </label>
                  </div>
                </div>

                <div className="doc-settings-rule-block">
                  <div className="doc-settings-subhead">音频</div>
                  <div className="doc-settings-rule-grid">
                    <label className="doc-settings-field" htmlFor="doc-vec-audio-min">
                      <span>时长上限（分钟）</span>
                      <input
                        id="doc-vec-audio-min"
                        type="number"
                        min={1}
                        step="any"
                        placeholder="不限"
                        value={vectorDraft.maxAudioMinutes}
                        onChange={e => setVectorDraft({ ...vectorDraft, maxAudioMinutes: e.target.value })}
                      />
                    </label>
                    <label className="doc-settings-field" htmlFor="doc-vec-audio-over">
                      <span>超限时</span>
                      <select
                        id="doc-vec-audio-over"
                        value={vectorDraft.audioOverLimit}
                        onChange={e => setVectorDraft({ ...vectorDraft, audioOverLimit: e.target.value as VectorOverLimitMode })}
                      >
                        {OVER_LIMIT_OPTIONS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                      </select>
                    </label>
                    <label className="doc-settings-field" htmlFor="doc-vec-audio-mb">
                      <span>大小上限（MB）</span>
                      <input
                        id="doc-vec-audio-mb"
                        type="number"
                        min={1}
                        step="any"
                        placeholder="不限"
                        value={vectorDraft.maxAudioMB}
                        onChange={e => setVectorDraft({ ...vectorDraft, maxAudioMB: e.target.value })}
                      />
                    </label>
                  </div>
                </div>

                <div className="doc-settings-rule-grid">
                  <label className="doc-settings-field" htmlFor="doc-vec-pdf-pages">
                    <span>PDF 页数上限（可选）</span>
                    <input
                      id="doc-vec-pdf-pages"
                      type="number"
                      min={1}
                      step={1}
                      placeholder="不限"
                      value={vectorDraft.maxPdfPages}
                      onChange={e => setVectorDraft({ ...vectorDraft, maxPdfPages: e.target.value })}
                    />
                  </label>
                  <label className="doc-settings-field" htmlFor="doc-vec-min-img">
                    <span>跳过宽高小于 N px 的小图</span>
                    <input
                      id="doc-vec-min-img"
                      type="number"
                      min={0}
                      step={1}
                      placeholder="128"
                      value={vectorDraft.minImagePx}
                      onChange={e => setVectorDraft({ ...vectorDraft, minImagePx: e.target.value })}
                    />
                  </label>
                </div>

                <label className="doc-settings-field" htmlFor="doc-vec-exclude-dirs">
                  <span>额外排除目录</span>
                  <textarea
                    id="doc-vec-exclude-dirs"
                    rows={3}
                    placeholder="每行一个相对目录名"
                    value={vectorDraft.excludeDirs}
                    onChange={e => setVectorDraft({ ...vectorDraft, excludeDirs: e.target.value })}
                  />
                </label>
                {data?.builtinExcludes && (
                  <details className="doc-settings-builtin">
                    <summary>查看 DayDayOS 内置默认排除清单（自动生效）</summary>
                    <dl className="doc-settings-builtin-grid">
                      <dt>目录</dt>
                      <dd>隐藏目录（`.` 开头）、{data.builtinExcludes.dirs.join('、')}</dd>
                      <dt>文件/后缀</dt>
                      <dd>{[...data.builtinExcludes.files, ...data.builtinExcludes.suffixes].join('、')}</dd>
                      <dt>敏感凭据</dt>
                      <dd>{[...data.builtinExcludes.sensitiveParts, ...data.builtinExcludes.sensitiveNames, ...data.builtinExcludes.sensitiveSuffixes, '.env*'].join('、')}</dd>
                    </dl>
                  </details>
                )}
              </fieldset>

              <p className="doc-settings-hint">取消勾选或调低上限不会删除已算好的向量，只跳过后续计算与搜索展示。</p>
            </>
          )}

          {notice && <p role="status" className="doc-settings-note">{notice}</p>}
          {error && <p role="alert" className="sm-error doc-settings-error">{error}</p>}
        </div>

        <footer className="doc-settings-footer">
          <div className="doc-settings-footer-left">
            {hasLocal && (
              <button type="button" className="ghost-action" disabled={saving || loading} onClick={() => void handleReset()}>
                恢复项目默认
              </button>
            )}
          </div>
          <div className="doc-settings-footer-right">
            <button type="button" className="ghost-action" disabled={saving} onClick={onClose}>
              取消
            </button>
            <button type="button" className="ghost-action" disabled={saving || loading || !data} onClick={() => void handleSave('project')}>
              设为项目默认
            </button>
            <button type="button" className="primary-action" disabled={saving || loading || !data} onClick={() => void handleSave('local')}>
              保存（仅本机）
            </button>
          </div>
        </footer>
      </div>
    </dialog>
  )
}
